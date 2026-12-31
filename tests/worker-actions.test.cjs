"use strict";
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { until, atEnd } = require("./helpers.cjs");
const { draw, DASHBOARDS } = require("./page.cjs");
const copy = 'S=/private/tmp/review; cp -R . "$S/copy" && rm -f "$S/copy/.git"';
const script = 'S=/tmp/check; node "$S/db-check.js"; rm -- "$S/db-check.js"';
const runId = "run_demo", root = "/scratch/work";
const state = { v: 2, runId, title: "Review", owner: "Dev", lang: "ko", autonomy: "low", needs: [], decisions: [], log: [], refs: [],
  workers: [{ item: "B3", dispatch: "ctx_0", path: root, tone: "active" }],
  lanes: [{ name: "Checks", countsAsPr: true, items: [{ id: "B3", title: "Verify", status: "active", phases: 2 }] }] };

// A private sync + synthetic Orca on an otherwise empty PATH. Never contact a running client.
async function fixture(t, channel = "canary") {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-wait-")));
  const file = name => path.join(dir, name), write = (n, s) => fs.writeFileSync(file(n), s);
  const since = Date.now() - 180000;
  const data = { workers: [], agents: [], shows: {}, reads: {}, messages: [] };
  function worker(n, command, { terminalOnly = false, personOnly = false, purpose, reason = null } = {}) {
    const handle = "term_00000000-0000-0000-0000-00000000000" + n, dispatchId = "ctx_" + n, taskId = "task_" + n;
    const agentWait = { since: since + n, source: "hook" }, paneKey = "tab:" + n;
    data.workers.push({ terminal: handle, dispatchId, taskId, workspace: "repo::" + root, state: "ready" });
    const toolName = command ? "Bash" : "AskUserQuestion", toolInput = command?.slice(0, 160);
    data.agents.push({ agentWait, address: handle, paneKey, state: "waiting", toolName, toolInput });
    data.shows[dispatchId] = { dispatch: { id: dispatchId, taskId, runId, status: "dispatched", assigneeHandle: handle, assigneePaneKey: paneKey, processIncarnation: "process" + n },
      worker: { state: "ready", dispatchId, agentTerminalHandle: handle, worktreeId: "repo::" + root },
      terminal: { handle, incarnationId: "session" + n, tabId: "tab", leafId: String(n), worktreeId: "repo::" + root, worktreePath: root, connected: true, orphaned: false, agentWait },
      observation: { status: "live", exactWorker: true, agentWait },
      terminalResource: { ownerDispatchId: dispatchId, terminalHandle: handle, ownershipState: "owned", releaseState: n === 2 ? "retained" : "not_requested" } };
    if (!command) return;
    data.reads[dispatchId] = { dispatchId, source: "transcript", sourceExact: true, clipping: [], transcript: { messages: [
      { role: "assistant", timestamp: since, blocks: [{ type: "tool-call", name: toolName, callId: "call_" + n, input: JSON.stringify({ command, description: purpose }) }] }] } };
    const approvalId = "apr_" + String(n).padStart(16, "0");
    const approval = { v: 1, approvalId, worker: { handle, dispatchId, taskId }, summary: { tool: toolName, detail: toolInput, reason }, allowedActions: ["allow", "deny"], personOnly };
    for (const closed of terminalOnly ? [false, true] : [false]) {
      const suffix = closed ? ":closed" : "", key = "approval:" + approvalId + suffix;
      const id = "msg_stop_" + crypto.createHash("sha256").update(JSON.stringify([dispatchId, key])).digest("hex").slice(0, 24);
      data.messages.push({ id, run_id: runId, sequence: data.messages.length + 1, from_handle: handle, created_at: new Date(since + n * 1000).toISOString().replace(/\.\d+Z$/, "Z"), // as Orca 1.4.327 prints it
        subject: closed ? "Worker approval closed" : "Worker is waiting for permission", type: closed ? "status" : "escalation",
        body: (personOnly ? "" : "\x60orchestration approve --dispatch " + dispatchId + " --prompt " + approvalId + " --reason '<reason>'\x60\n")
          + "\x60orchestration deny --dispatch " + dispatchId + " --prompt " + approvalId + " --reason '<what to do instead>'\x60\nOr leave it for the user and carry on with other work.\nWorker's screen:\nExample\nFull output: orchestration worker-read --dispatch " + dispatchId,
        payload: JSON.stringify({ taskId, dispatchId, handle, approval: { ...approval, state: closed ? "answered" : "open", ...(closed && { outcome: { by: "terminal-only", decision: null } }) } }) });
    }
  }
  worker(0);
  worker(1, copy, { terminalOnly: true, purpose: "Test a worktree copy" });
  worker(2, script, { purpose: "Validate the database", reason: "Dangerous rm operation not ruled out" });
  worker(3, "rm -f /tmp/notes.txt", { personOnly: true });
  const save = () => { write("next", JSON.stringify(data)); fs.renameSync(file("next"), file("data")); };
  save();
  write("state.js", "window.HUB_STATE = " + JSON.stringify(state));
  write("calls", "");
  write("orca", "#!" + process.execPath + "\n" + String.raw`
const fs = require("fs"), d = JSON.parse(fs.readFileSync(__dirname + "/data")), args = process.argv.slice(2), op = args[1];
const arg = s => args[args.indexOf(s) + 1], dispatchId = arg("--dispatch"), approvalId = arg("--prompt");
if (["switch", "approve", "deny", "send", "reply"].includes(op)) fs.appendFileSync(__dirname + "/calls", JSON.stringify(args) + "\n");
const result = ({ ps: { worktrees: [{ path: "/scratch/work", agents: d.agents }] }, "worker-list": { workers: d.workers },
  "task-list": { tasks: [] }, "worker-show": d.shows[dispatchId], "worker-read": d.reads[dispatchId], inbox: { messages: d.messages },
  switch: { focus: { handle: arg("--terminal"), navigated: true } }, approve: { approvalId, allowed: "Yes", reason: "not sent to the worker" },
  deny: { approvalId, denied: "Deny" } })[op] || {}; // both as Orca 1.4.327 prints them, also with --full
console.log(JSON.stringify({ ok: true, result: d.receipt && op === "deny" ? d.receipt : result }));
`);
  fs.chmodSync(file("orca"), 0o700);
  for (const n of ["sync.cjs", "dashboard.html"]) fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates", n), file(n));
  const child = spawn(process.execPath, [file("sync.cjs")], { env: { PATH: dir, HOME: dir, VERA_TEST_PID: process.env.VERA_TEST_PID, VERA_CYCLE_MS: "550", VERA_UPDATE_CHECK: "0" } });
  let errors = "";
  child.stderr.on("data", d => errors += d);
  atEnd(t, async () => {
    if (child.exitCode === null && !child.signalCode) { const exit = once(child, "exit"); child.kill("SIGTERM"); await exit; }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const read = () => fs.existsSync(file("live.js")) && JSON.parse(fs.readFileSync(file("live.js"), "utf8").split(" = ")[1].split(";\n")[0]);
  const live = await until("sync to listen", () => { assert.equal(errors, ""); const l = read(); return l?.focus && l; }, 30000);
  const post = (key, action, reason, origin = "null", token = live.focus.token) =>
    fetch("http://127.0.0.1:" + live.focus.port + "/worker-action", { method: "POST", headers: { Origin: origin }, body: JSON.stringify({ token, key, action, reason }) });
  const calls = () => fs.readFileSync(file("calls"), "utf8").trim().split("\n").filter(Boolean).map(s => JSON.parse(s));
  return { dir, data, save, live, read, post, calls };
}

test("simultaneous reviewer prompts and plain input on one path have separate, safe targets", async t => {
  const { live, data, post, calls } = await fixture(t);
  const prompts = live.workers.B3.prompts;
  assert.equal(prompts?.length, 4);
  const [plain, closed, open, human] = prompts;
  assert.equal(plain.permission, false);
  assert.equal(closed.command, copy);
  assert.equal(open.command, script);
  assert.deepEqual(closed.actions, []);
  assert.deepEqual(open.actions, ["allow", "deny"]);
  assert.deepEqual(human.actions, ["deny"]);
  assert.equal((await post(closed.key, "allow", "yes")).ok, false);
  assert.equal((await post(human.key, "allow", "yes")).ok, false);
  for (const [i, p] of [plain, closed].entries()) {
    assert.equal((await post(p.key, "focus")).ok, true);
    assert.ok(calls()[i].includes(data.workers[i].terminal));
  }
  assert.deepEqual(calls().map(c => c[1]), ["switch", "switch"]);
});

// A redraw waits for a text in use two minutes at most. After that it replaced the field, and what they went on to type went nowhere.
test("a field they write an answer or a reason in has the focus again after a redraw, with its caret, and by its to-do", async () => {
  const { draw, DASHBOARDS, ASKS } = require("./page.cjs");
  for (const file of DASHBOARDS) for (const [tag, data] of [["textarea", {}], ["input[data-reason]", { reason: "5".repeat(32) }]]) {
    const p = await draw(file, { state: ASKS.state, live: ASKS.live, now: ASKS.clock, calm: true }), doc = p.ctx.document, went = [];
    const field = text => { const e = { dataset: data, style: {}, textContent: text, selectionStart: 1, selectionEnd: 2, closest: () => null, matches: q => q.split(", ").some(one => one.endsWith(tag) || one === tag.split("[")[0]), focus: () => { doc.activeElement = e; }, setSelectionRange: (...a) => went.push(a) }; return e; };
    const old = field("Go"), drawn = field("Go on"), others = p.app.querySelectorAll;
    p.app.contains = e => e === old; p.app.querySelectorAll = q => q.includes(tag) ? [drawn] : others ? others(q) : [];
    doc.activeElement = old; p.run("lastInput = 5"); p.run("render()");
    assert.equal(doc.activeElement === drawn, true, `${file}: ${tag}`);
    assert.deepEqual([went, p.run("lastInput")], [[[1, 2]], 5], "the page's own focus holds no redraw");
  }
});

test("allow and deny are one-shot, reasoned and tied to exact open requests", async t => {
  const { live, calls, post } = await fixture(t);
  const [, , open, human] = live.workers.B3.prompts;
  assert.equal((await post(open.key, "allow", "  ")).ok, false);
  assert.equal((await post(open.key, "allow", "yes", "https://elsewhere.test")).ok, false);
  assert.equal((await post(open.key, "deny", "no", "null", "wrong")).ok, false);
  assert.deepEqual(calls(), []);
  const sent = await Promise.all([1, 2].map(() => post(open.key, "allow", "scope checked")));
  assert.equal(sent.filter(r => r.ok).length, 1);
  assert.equal((await sent.find(r => r.ok).json()).status, "confirmed");
  assert.equal((await post(open.key, "deny", "too late")).ok, false);
  assert.equal((await (await post(human.key, "deny", "keep notes")).json()).status, "confirmed");
  assert.deepEqual(calls().map(a => a.slice(0, 8)), [["orchestration", "approve", "--dispatch", "ctx_2", "--prompt", "apr_0000000000000002", "--reason", "scope checked"],
    ["orchestration", "deny", "--dispatch", "ctx_3", "--prompt", "apr_0000000000000003", "--reason", "keep notes"]]);
});

test("a denial is confirmed by Orca's whole record too, and never by a receipt for another prompt", async t => {
  const { live, data, save, post } = await fixture(t);
  const [, , open, human] = live.workers.B3.prompts, approvalId = "apr_0000000000000002"; // the prompt of `open`
  const denied = async (p, receipt) => { data.receipt = receipt; save(); return (await (await post(p.key, "deny", "no")).json()).status; };
  assert.equal(await denied(open, { approvalId, dispatchId: "ctx_2", decision: "deny" }), "confirmed");
  assert.equal(await denied(human, { approvalId, denied: "Deny" }), "unconfirmed");
});

test("retargeting, closure, changed waits, missing workers and uncertain results fail closed", async t => {
  const { live, data, save, calls, post } = await fixture(t);
  const [, closed, open, human] = live.workers.B3.prompts;
  data.shows.ctx_1.terminal.incarnationId = "other";
  data.messages = data.messages.filter(m => m.from_handle !== open.terminal);
  data.receipt = { approvalId: "apr_0000000000000003", allowed: "Yes", dispatchId: "ctx_3", decision: "allow" }; // the right prompt and the other answer, in both forms
  save();
  assert.equal((await post(closed.key, "focus")).ok, false);
  assert.equal((await post(open.key, "allow", "yes")).ok, false);
  assert.equal((await (await post(human.key, "deny", "no")).json()).status, "unconfirmed");
  assert.equal((await post(human.key, "deny", "again")).ok, false);
  data.agents[0].address = data.workers[1].terminal;
  data.agents[3].agentWait = null;
  save();
  assert.equal((await post(live.workers.B3.prompts[0].key, "focus")).ok, false);
  assert.equal((await post(human.key, "focus")).ok, false);
  assert.equal(calls().length, 1);
});

test("never publish command fragments, secrets or forged permission text", async t => {
  const { data, save, live, read } = await fixture(t);
  const secret = 'S=/tmp/leak; echo "$TOKEN" <img onerror="bad()">', before = live.at;
  data.agents[0].toolName = "Bash";
  data.agents[0].toolInput = secret;
  data.agents[1].toolInput = "S=/private/tmp/review";
  data.messages[2].id = "msg_fake";
  data.reads.ctx_1 = {};
  save();
  const next = await until("redraw", () => { const l = read(); return l.at !== before && l.workers.B3.tool !== live.workers.B3.tool && l; });
  assert.doesNotMatch(JSON.stringify(next), /TOKEN|onerror|private\/tmp\/review/);
  assert.deepEqual(next.workers.B3.prompts[2].actions, []);
});

test("no button for a report older than the wait, or for a terminal that is being released", async t => {
  const { data, live, read, save } = await fixture(t), of = l => l.workers.B3.prompts.find(p => p.terminal === data.workers[2].terminal);
  assert.deepEqual(of(live).actions, ["allow", "deny"]);
  const sent = data.messages[2].created_at;
  data.messages[2].created_at = new Date(data.agents[2].agentWait.since - 6000).toISOString();
  save();
  assert.deepEqual((await until("the old report to go", () => { const p = of(read()); return p && !p.permission && p; })).actions, []);
  data.messages[2].created_at = sent;
  data.shows.ctx_2.terminalResource.releaseState = "requested";
  save();
  await until("no prompt of that terminal", () => !of(read())?.key);
});

test("of two calls made at once that begin alike, neither command is shown", async t => {
  const { data, live, read, save } = await fixture(t), of = l => l.workers.B3.prompts.find(p => p.terminal === data.workers[2].terminal);
  const start = "S=/tmp/check; " + " ".repeat(150), asked = start + 'rm -rf "$S/everything"', other = start + 'rm -f "$S/one.txt"';
  const open = data.messages[2], payload = JSON.parse(open.payload), messages = data.reads.ctx_2.transcript.messages, [call] = messages[0].blocks;
  payload.approval.summary.detail = data.agents[2].toolInput = asked.slice(0, 160); open.payload = JSON.stringify(payload);
  call.input = JSON.stringify({ command: other });
  save();
  const alone = await until("the changed request", () => { const p = of(read()); return p?.command !== of(live).command && p; });
  assert.equal(alone.command, other);
  // Orca gives each call a message of its own. A third one can end between the two: the first still waits.
  const says = (id, command) => ({ role: "assistant", blocks: [{ ...call, callId: id, input: JSON.stringify({ command }) }] }), result = id => ({ role: "tool", blocks: [{ type: "tool-result", callId: id }] });
  const last = messages[0], shown = p => Boolean(p?.command);
  for (const [what, before, seen] of [["both wait", [says("call_a", asked)], false], ["the first has ended", [says("call_a", asked), result("call_a")], true],
    ["another one ended between them", [says("call_a", asked), says("call_c", "ls"), result("call_c")], false]]) {
    data.reads.ctx_2.transcript.messages = [...before, last];
    save();
    const p = await until(what, () => { const now = of(read()); return now && shown(now) === seen && now; });
    assert.deepEqual([p.permission, p.effects !== undefined, p.actions], [true, seen, ["allow", "deny"]], what);
  }
});

test("a long command needs a matching, complete structured call and an advertised capability", async t => {
  const { data, live, read, save, post, calls } = await fixture(t);
  const command = 'S=/tmp/review; cp -R . "$S/copy" && rm -rf "$S/copy/.git" ' + " ".repeat(110) + '&& rm "$S/check.js"';
  const open = data.messages[2], payload = JSON.parse(open.payload);
  payload.approval.summary.detail = command;
  open.payload = JSON.stringify(payload);
  open.body = "If this is holding up the task, deny it with a reason so the worker continues another way: `orchestration deny --dispatch ctx_2 --prompt apr_0000000000000002 --reason '<what to do instead>'`.\nWorker's screen:\n" + open.body;
  data.agents[2].toolInput = command.slice(0, 160);
  data.reads.ctx_2.transcript.messages[0].blocks[0].input = JSON.stringify({ command });
  data.shows.ctx_0 = {};
  save();
  const changed = await until("new request", () => { const l = read(); return l.at !== live.at && l.workers.B3.prompts.find(p => p.terminal === data.workers[2].terminal); }, 15000);
  assert.equal(changed.command, command);
  assert.deepEqual(changed.actions, ["deny"]);
  assert.equal(changed.effects[1].recursive, true);
  assert.equal((await post(changed.key, "allow", "yes")).ok, false);
  assert.equal((await post(live.workers.B3.prompts[2].key, "deny", "no")).ok, false);
  const plain = read().workers.B3.prompts.find(p => p.terminal === data.workers[0].terminal);
  assert.ok(plain && !plain.key && !plain.permission);
  data.reads.ctx_2.clipping = ["transcript_payload"];
  save();
  await until("clipped input withheld", () => read().workers.B3.prompts.some(p => p.terminal === changed.terminal && !p.command), 10000);
  assert.deepEqual(calls(), []);
});

// The sync refuses such a reason before it asks Orca anything: the option of Orca's command line would take it for a flag.
test("a reason the sync refuses leaves the prompt open, also on the page: the words stay, and the buttons take another try", async t => {
  const { live, calls, post } = await fixture(t);
  const key = live.workers.B3.prompts[2].key;
  assert.equal((await post(key, "deny", "-f is not needed here")).status, 400);
  assert.equal((await (await post(key, "deny", "f is not needed here")).json()).status, "confirmed");
  assert.equal(calls().length, 1);
  for (const file of DASHBOARDS) for (const lang of ["ko", "en"]) {
    let status = 400;
    const p = await draw(file, { state: { ...state, lang }, live: { workers: { B3: { wait: true, waits: [{ wait: { since: 1 }, prompts: [] }] } } }, fetch: () => ({ ok: status === 200, status, json: async () => ({ status: status === 200 ? "confirmed" : undefined }) }) });
    let focused = 0; const field = { value: "-f is\tnot needed", focus() { focused++; } }, button = { disabled: false, dataset: { key, worker: "deny" } };
    const row = { querySelector: q => q === "[data-reason]" ? field : null, querySelectorAll: () => [button] };
    button.closest = () => row;
    p.app.querySelector = q => q === `[data-receipt="${key}"]` ? { closest: () => row } : null;
    p.run("promptStatus")(key).reason = field.value;
    await p.run("workerAction")(button, "deny");
    const s = p.run("promptStatus")(key), sent = () => p.posts.filter(q => /worker-action$/.test(q.url)).map(q => q.body.reason);
    assert.deepEqual([s.done, s.reason, s.message, !!button.disabled, focused], [undefined, "-f is\tnot needed", "refused", false, 1], file);
    assert.match(p.run("WAIT")[lang].refused, lang === "ko" ? /^보내지 않았습니다\. / : /^Not sent: /);
    field.value = "f is not needed"; status = 200;
    await p.run("workerAction")(button, "deny");
    assert.deepEqual([s.done, s.reason, s.message], [true, undefined, "confirmed"], file);
    assert.deepEqual(sent(), ["-f is not needed", "f is not needed"], file);
  }
});
