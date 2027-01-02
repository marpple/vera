"use strict";
// Keeps true: the loop of a hub that is gone for good ends by itself, says so in live.js, and leaves nothing it started; one whose session is
// there never does, however long that is idle (#980). Each loop is started with --start, as a hub starts it, on both copies, beside an `orca` that
// answers what the test says. The clock is the sync's own plus the seconds of pass(), so no test waits for a limit: it waits for a cycle or an exit.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawn } = require("node:child_process");
const { until, atEnd, shownNow } = require("./helpers.cjs");
const { endOwn } = require("./own.cjs");

const COPIES = { Stable: "skills/hub/templates/sync.cjs", Canary: "canary/skills/hub/templates/sync.cjs" };
const GONE_S = 60, SILENT_S = 240, LIMITS = { VERA_LOST_MS: GONE_S * 1000, VERA_SILENT_MS: SILENT_S * 1000 };
const NO_NAP = { VERA_NAP_MS: "1e12" }; // pass() jumps the clock, which a sync takes for a computer that slept
const each = (list, fn) => { const left = [...list]; return Promise.all([1, 2].map(async () => { while (left.length) await fn(left.shift()); })); }; // two at a time: a loop here starts orca some 50 times a second, and with every case at once CI's computer got no page server up in 30 s
const both = (title, fn) => test(title, { concurrency: 2, timeout: 120000 }, async t => { await Promise.all(Object.keys(COPIES).map(name => t.test(name, s => fn(s, COPIES[name])))); });

// A hub folder with a running loop. orca(o): what Orca says from now on, in the forms read from 1.4.328; null: it gives no answer.
// hub: its session is listed, and row: with these fields in place of a live one's. id: its address. closed: the Run names no terminal. terms: the terminals in its
// pane, each as one in which an agent runs. cut: the list was cut short. workers: the state of each and what it runs. fail: the code with which
// a command is refused. run: the run of Orca that answers. hang(name): that command of orca, or `claude`, never ends, takes no SIGTERM and has a process of its own; hung(): those that run.
async function hub(t, file, { env = { ...LIMITS, ...NO_NAP }, state = {}, first = { hub: true } } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-lost-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), repo = path.join(top, "repo"), at = name => path.join(bin, name);
  for (const d of [dir, bin, repo]) fs.mkdirSync(d);
  fs.symlinkSync("/bin/sleep", at("sleep")); // so that its command names this folder
  const put = (to, text, mode = 0o644) => { fs.writeFileSync(to + ".tmp", text, { mode }); fs.renameSync(to + ".tmp", to); };
  const runs = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const pids = () => { try { return fs.readFileSync(at("hung"), "utf8").split(/\s+/).filter(Boolean).map(Number); } catch { return []; } };
  const script = (name, last) => put(at(name), `#!/bin/sh\nf="${bin}/${name === "orca" ? "$2" : name}"\nif [ -f "$f.hang" ]; then trap '' TERM; "${bin}/sleep" 300 & echo "$$ $!" >> "${at("hung")}"; wait; fi\n${last}\n`, 0o755);
  script("orca", `if [ -f "$f.slow" ]; then rm "$f.slow"; touch "$f.asked"; sleep 1; fi\nif [ -s "$f.refused" ]; then cat "$f.refused"; exit 1; fi\n[ -s "$f.json" ] || { echo "error: runtime_unavailable" >&2; exit 1; }\nexec cat "$f.json"`);
  for (const name of ["claude", "gh", "osascript"]) script(name, "echo '{}'");
  put(at("machine.cjs"), `const fs = require("fs"), now = Date.now, exists = fs.existsSync, read = name => { try { return fs.readFileSync(${JSON.stringify(bin + path.sep)} + name, "utf8"); } catch { return ""; } };
Date.now = () => now() + Number(read("ahead")) * 1000;
const cp = require("child_process"), spawn = cp.spawn;
cp.spawn = (...a) => { const kid = spawn(...a); if ([a[0], ...a[1]].includes("claude") && read("moment")) { fs.appendFileSync(${JSON.stringify(at("hung"))}, kid.pid + "\\n"); process.kill(process.pid, "SIGKILL"); } return kid; };
fs.existsSync = file => { if (String(file).endsWith("state.js") && read("throws")) throw new Error(read("throws")); return exists(file); };`);
  let ahead = 0;
  const now = () => Date.now() + ahead * 1000;
  const row = (address, o) => ({ address, paneKey: "tab:" + address, hasLivePty: true, state: "done", stateStartedAt: now(), updatedAt: now(), mainAgent: { state: o?.state || "done", stateStartedAt: now() }, ...o });
  const orca = o => {
    const { id = "term_hub", workers = [], terms = [], fail = {}, run = "o1" } = o || {};
    const says = { ps: { worktrees: [{ path: repo, agents: o?.hub ? [row(id, o.row)] : [] }, ...workers.map((w, k) => ({ path: `/w/n${k + 1}`, agents: [row(`term_n${k + 1}`, { state: w.state, ...(w.tool ? { toolName: "Bash", toolInput: w.tool } : {}) })] }))], truncated: !!o?.cut },
      "run-show": { run: { id: "run_1", coordinator_handle: o?.closed ? null : id } }, "worker-list": { workers: [] }, "task-list": { tasks: [] }, inbox: { messages: [] },
      list: { terminals: terms.map(x => ({ handle: "term_hub", tabId: "tab", leafId: "term_hub", connected: true, ptyId: "pty", agentIdentity: "claude", ...x })), truncated: false } };
    for (const [name, result] of Object.entries(says)) {
      put(at(name + ".json"), o ? JSON.stringify({ result, _meta: { runtimeId: run } }) : "");
      put(at(name + ".refused"), fail[name] ? JSON.stringify({ ok: false, error: { code: fail[name] } }) : "");
    }
  };
  const S = { v: 2, runtime: "orca", runId: "run_1", lang: "en", title: "T", hubWorktree: repo, log: [], needs: [], lanes: [{ name: "L", countsAsPr: true, items: [1, 2, 3, 4].map(n => ({ id: "N" + n, title: "One", status: "active", phases: 1 })) }],
    workers: [1, 2, 3, 4].map(n => ({ item: "N" + n, path: "/w/n" + n, tone: "active" })), decisions: [{ id: "K1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] }], ...state };
  const write = () => put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S)};\n`);
  fs.copyFileSync(path.join(__dirname, "..", file), path.join(dir, "sync.cjs"));
  write();
  orca(first);
  const all = { ...process.env, PATH: [bin, "/usr/bin", "/bin"].join(path.delimiter), NODE_OPTIONS: `--require ${at("machine.cjs")}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: top, VERA_CACHE_DIR: path.join(top, "cache"), ...env };
  const cli = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env: all });
  const live = () => { const ctx = { window: {} }; try { vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); } catch {} return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE || {})); };
  const started = [], h = { started, dir, orca, write, cli, live, runs, put, at, env: all, pid: 0 };
  h.start = () => { const said = cli("--start"); h.pid = Number(fs.readFileSync(path.join(dir, "sync.pid"), "utf8")); started.push({ pid: h.pid, at: Date.now(), words: dir }); return said; };
  atEnd(t, async () => {
    await until("all of it to exit before cleanup", () => !endOwn([...started, ...pids().map(pid => ({ pid, at: Date.now(), words: bin }))]).length);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  h.on = () => assert.ok(runs(h.pid), "the loop ended: " + JSON.stringify(live().ended));
  h.cycle = async () => { const last = live().at; await until("a cycle", () => { h.on(); const is = live().at; return is && is !== last; }); };
  h.next = async () => { await h.cycle(); await h.cycle(); return live(); }; // the second cycle began after this call
  h.pass = async seconds => { put(at("ahead"), String(ahead += seconds)); await h.next(); return h.next(); }; // and two more: the loop looks once more before it ends
  h.says = o => { orca(o); return h.next(); };
  h.ended = async (why, seconds) => { // once the clock is that far ahead
    if (seconds) put(at("ahead"), String(seconds));
    await until("the loop to end", () => !runs(h.pid)).catch(() => {});
    assert.ok(!runs(h.pid), "the loop still runs 30 s after its limit");
    const { ended, walk, focus } = live();
    assert.equal(ended?.why, why);
    assert.ok(Math.abs(Date.now() - Date.parse(ended.at)) < 60000, "and since when: " + ended.at);
    assert.deepEqual([walk, focus, fs.existsSync(path.join(dir, "sync.pid")), fs.existsSync(path.join(dir, "sync.port"))], [undefined, undefined, false, false], "no way to a server that is gone");
  };
  h.lastLook = async () => { put(at("list.slow"), "1"); put(at("ahead"), String(GONE_S + 20)); await until("the last look", () => fs.existsSync(at("list.asked"))); }; // it takes a second
  h.hang = name => put(at(name + ".hang"), "1");
  h.hung = () => pids().filter(runs);
  h.ask = () => { const { port, token } = live().walk; return fetch(`http://127.0.0.1:${port}/talk`, { method: "POST", body: JSON.stringify({ token, do: "ask", ref: "K1", text: "Why ten?" }) }).then(r => r.text()).catch(() => "cut off"); };
  h.start();
  await until("the pages' server", () => live().walk);
  return h;
}

both("once Orca says that the session is gone and no worker works, the loop ends after the limit, says so, and frees its port", async (t, file) => {
  const killed = { terms: [{}] }, again = { hub: true, row: { address: "term_new", paneKey: "tab:term_hub" } };
  const GONE = [["its terminal was closed", { closed: true }], ["its terminal ended, and the tab stays with its row", { closed: true, hub: true, row: { address: undefined, hasLivePty: undefined }, terms: [{ connected: false, ptyId: null }] }],
    ["Orca started again and knows its terminal no more", { run: "o2" }], ["Orca has no such Run", { fail: { "run-show": "run_not_found" } }],
    ["it was killed, and its shell stays with the agent's name", killed], ["the same, and the Run names it no more", { ...killed, closed: true }], ["the same, and its shell has no name", { terms: [{ agentIdentity: undefined }] }],
    ["the same, after Orca started again and listed it", { hub: true, run: "o2" }, { ...killed, run: "o2" }], ["the same, in a tab that nobody opened since", { hub: true, row: { address: undefined }, run: "o2" }, { ...killed, run: "o2" }],
    ["Orca opened it again in its pane, and then it was killed", again, { terms: [{ handle: "term_new" }] }]];
  await each(GONE, async ([why, ...says]) => {
    const h = await hub(t, file), { port } = h.live().walk;
    for (const o of says) await h.says(o);
    assert.equal((await h.pass(GONE_S - 20)).ended, undefined, "not before: " + why);
    await h.ended("gone", GONE_S + 20);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/dashboard.html`), "its port is free");
  });
});

both("a worker at work keeps the loop of a hub that is gone past the shorter limit, and never past the longer", async (t, file) => {
  const work = { workers: [{ state: "working" }] };
  await each([["it stopped", "done", "gone"], ["it waits at a prompt", "waiting", "gone"], ["it works on without a pause", "working", "silent"]], async ([why, state, ended]) => {
    const h = await hub(t, file);
    await h.says(work);
    assert.equal((await h.pass(2 * GONE_S)).ended, undefined, why);
    await h.says({ workers: [{ state }] }); // the shorter limit begins only now
    assert.equal((await h.pass(GONE_S - 20)).ended, undefined, why);
    await h.ended(ended, state === "working" ? SILENT_S + 20 : 3 * GONE_S + 20);
  });
});

// A worker repeats its ask until the hub answers. Orca lists it as working with a fresh time, and for some seconds between two of them with no tool.
both("workers that wait for the hub's answer do not keep its loop, also in the moment between two asks; one that goes on does", async (t, file) => {
  const ASK = { state: "working", tool: "orca orchestration ask --resume msg_1 --timeout-ms 540000" }, h = await hub(t, file), env = { ...LIMITS, ...NO_NAP, VERA_LOST_MS: "200000", VERA_SILENT_MS: "1e9" };
  const four = [ASK, ASK, ASK, { ...ASK, tool: `cd ${"/long".repeat(20)}; ${ASK.tool}` }];
  await h.says({ workers: four });
  for (let k = 0; k < 4; k++) { // at each look another of the four is between two asks
    await h.says({ workers: four.map((w, n) => n === k ? { ...w, tool: "" } : w) });
    if (k < 3) assert.equal((await h.pass(GONE_S / 4)).ended, undefined, "not before the limit");
  }
  await h.ended("gone", GONE_S + 20);
  await Promise.all([["it runs something else", "node --test"], ["it thinks for longer than that moment", ""]].map(async ([why, tool]) => {
    const h = await hub(t, file, { env });
    await h.says({ workers: [ASK] });
    h.orca({ workers: [{ ...ASK, tool }] });
    for (let k = 0; k < 4; k++) assert.equal((await h.pass(130)).ended, undefined, why);
  }));
});

both("a session that is there and idle never counts as lost: the loop goes on past both limits, and takes the page's answer", async (t, file) => {
  const h = await hub(t, file);
  for (let k = 0; k < 2; k++) assert.equal((await h.pass(2 * SILENT_S)).ended, undefined);
  const { port, token } = h.live().walk, r = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", body: JSON.stringify({ token, kind: "decision", ref: "K1", option: "Ten", shownHash: shownNow(h.dir, { kind: "decision", ref: "K1" }) }) });
  assert.ok(r.ok, String(r.status));
  assert.match(h.cli("--feedback"), /"ref": ?"K1"/);
  const THERE = [["the list was cut short", { cut: true }], ["it is in a tab that nobody sees", { closed: true, hub: true, row: { address: undefined } }], ["an Orca that does not say which process lives", { hub: true, row: { hasLivePty: undefined }, terms: [{}] }],
    ["its row has no address, and only its terminal names its pane", { hub: true, row: { address: undefined, paneKey: "tab:moved" }, terms: [{ leafId: "moved" }] }],
    ["the same, started as a worker", { hub: true, row: { address: undefined, parentPaneKey: "tab:other" }, terms: [{}] }]];
  await each(THERE, async ([why, says]) => {
    const h = await hub(t, file);
    await h.says(says);
    for (let k = 0; k < 2; k++) assert.equal((await h.pass((says.cut ? GONE_S : SILENT_S) + 20)).ended, undefined, why); // a list that is cut short for good has an end too
  });
  const broken = await hub(t, file); // and while state.js cannot be read
  broken.put(path.join(broken.dir, "state.js"), "window.HUB_STATE = {");
  for (let k = 0; k < 2; k++) assert.equal((await broken.pass(SILENT_S + 20)).ended, undefined, "state.js cannot be read");
  await broken.says({});
  await broken.ended("silent", 4 * SILENT_S);
  // A session in the hub's worktree, and from the first cycle on no answer about the Run, or a Run that names no hub.
  await Promise.all([{ fail: { "run-show": "runtime_unavailable" } }, { closed: true }].map(async says => { const h = await hub(t, file, { first: { hub: true, ...says } }); for (let k = 0; k < 2; k++) assert.equal((await h.pass(2 * SILENT_S)).ended, undefined, JSON.stringify(says)); }));
});

both("with no answer from Orca the loop ends after the longer limit and not after the shorter, and an answer starts that time again", async (t, file) => {
  const h = await hub(t, file);
  await h.says(null);
  await h.pass(SILENT_S - 40);
  await h.says({ hub: true });
  await h.says(null);
  assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "the time before the answer does not count");
  await h.ended("silent", 3 * SILENT_S);
  // Nothing proves that it is gone, and nothing shows that it lives. That counts on the longer limit alone, and has an end too.
  const chat = { id: "orca_session_id:1", hub: true, row: { hasLivePty: undefined } }, sleeps = { ptyId: null };
  // A terminal that is connected and has the agent's name, and no row: only where its row was seen under the same run of Orca did that session end.
  const UNKNOWN = [["Orca started again, and it is in the middle of its turn", { run: "o2", terms: [{}] }], ["the same, with Codex at a prompt", { run: "o2", terms: [{ agentIdentity: "codex" }] }], ["the same, typed into a plain shell", { run: "o2", terms: [{ agentIdentity: undefined }] }],
    ["Orca opened it again in its pane, where it has not begun", { terms: [{ handle: "term_new" }] }], ["the same, and the Run names no terminal", { closed: true, terms: [{ handle: "term_new" }] }],
    ["the same, in a tab that nobody had opened", { run: "o2", terms: [{ handle: "term_new" }], before: { hub: true, row: { address: undefined }, run: "o2" } }],
    ["the Run names nobody, and nothing of it was ever seen", { closed: true, never: true }], ["no answer about its terminal", { fail: { list: "runtime_unavailable" } }], ["a chat that Orca does not list", { ...chat, hub: false }], ["a chat in which nothing happens", chat], ["Orca put it to sleep", { terms: [sleeps] }],
    ["the same, and its row stays", { hub: true, row: { hasLivePty: undefined }, terms: [sleeps] }], ["the Run cannot be read, and another agent is in its worktree", { hub: true, row: { address: "term_other", paneKey: "tab:other" }, fail: { "run-show": "runtime_unavailable" } }]];
  await each(UNKNOWN, async ([why, says]) => {
    const h = await hub(t, file, { first: says.id ? chat : says.never ? says : { hub: true } });
    if (says.before) await h.says(says.before);
    await h.says(says);
    for (let k = 0; k < 2; k++) assert.equal((await h.pass(GONE_S + 20)).ended, undefined, "no proof: " + why);
    if (says === chat) { await h.says(chat); assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "it did something, and the time runs from there"); }
    await h.ended("silent", 2 * GONE_S + 40 + 2 * SILENT_S);
  });
});

both("without the variables the limits are 30 minutes and 6 hours", async (t, file) => {
  for (const [why, says, limit] of [["gone", {}, 30 * 60], ["silent", null, 6 * 3600]]) {
    const h = await hub(t, file, { env: NO_NAP });
    await h.says(says);
    await h.pass(limit - 60);
    await h.ended(why, limit + 60);
  }
});

both("the time a computer slept does not count", async (t, file) => {
  const h = await hub(t, file, { env: LIMITS });
  await h.says({});
  await h.pass(10 * 3600);
  await h.ended("gone", 10 * 3600 + GONE_S + 20);
});

both("on the Claude app a live --wait or a written state.js is the sign of the hub; without one the loop ends after the longer limit, and its page reads that first", async (t, file) => {
  const h = await hub(t, file, { state: { runtime: "claude-app" }, env: { ...LIMITS, ...NO_NAP, VERA_CYCLE_MS: "600" } }); // it serves the end for five cycles
  const ps = body => h.put(h.at("ps"), "#!/bin/sh\n" + body, 0o755), asked = () => fs.readFileSync(h.at("asked"), "utf8").length;
  ps('case "$1" in -A | -ww) exec /bin/ps "$@";; esac\nexit 1\n'); // from before the wait on: it is told its session by the list and the two commands, and the loop gets no answer whether it is one
  const wait = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--wait"], { env: { ...process.env, ...h.env }, stdio: "ignore" });
  atEnd(t, () => wait.kill("SIGKILL"));
  await until("the wait", () => fs.existsSync(path.join(h.dir, "wait.pid")));
  await h.pass(SILENT_S - 40);
  fs.rmSync(h.at("ps"));
  await h.next();
  for (let k = 0; k < 2; k++) assert.equal((await h.pass(SILENT_S + 20)).ended, undefined, "a wait runs");
  ps("exit 1\n");
  assert.equal((await h.pass(SILENT_S + 20)).ended, undefined, "ps did not say whether it runs");
  fs.rmSync(h.at("ps"));
  await h.next();
  await h.pass(SILENT_S - 40);
  wait.kill("SIGKILL"); // leaves its wait.pid
  await until("the wait to exit", () => wait.signalCode);
  await h.next();
  const other = spawn("sleep", ["300"], { stdio: "ignore" }); // has the number of the wait that was killed
  atEnd(t, () => other.kill("SIGKILL"));
  ps(`printf x >> "${h.at("asked")}"; exec /bin/ps "$@"\n`);
  h.put(path.join(h.dir, "wait.pid"), String(other.pid));
  assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "the wait ran until just now");
  assert.equal(asked(), 1, "ps is asked once of a process that is no wait");
  h.write();
  await h.next();
  assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "the hub wrote state.js");
  const { port } = h.live().walk;
  h.put(h.at("ahead"), String(8 * SILENT_S));
  await until("ended in live.js", () => h.live().ended);
  assert.match(await (await fetch(`http://127.0.0.1:${port}/live.js`)).text(), /"why": "silent"/, "the page that is served there can still read it");
  await until("its pid file to go", () => !fs.existsSync(path.join(h.dir, "sync.pid")), 1500); // before the process: a resumed hub starts one at once
  assert.ok(h.runs(h.pid));
  await h.ended("silent");
});

// A hung child takes no SIGTERM, and has a child of its own. What ends the loop in each case, and whether an orca hangs beside the talk.
const ENDS = {
  "--stop": [true, h => h.cli("--stop")], SIGKILL: [true, h => endOwn(h.started)], "a hub that is gone": [false, async h => { await h.says({}); h.put(h.at("ahead"), String(GONE_S + 20)); }],
  "its folder removed": [false, h => fs.renameSync(h.dir, h.dir + "-removed")]
};
for (const [end, [orcaToo, how]] of Object.entries(ENDS)) both(`a child that hangs is gone once the loop ended, by ${end}`, async (t, file) => {
  const h = await hub(t, file);
  h.hang("claude");
  const talk = h.ask();
  if (orcaToo) h.hang("inbox");
  await until("the children to hang", () => h.hung().length >= (orcaToo ? 4 : 2));
  await how(h);
  await until("the loop to end", () => !h.runs(h.pid));
  await until("its children to end", () => !h.hung().length, 15000).catch(() => {});
  assert.deepEqual(h.hung(), [], "these still run");
  await talk;
  if (end === "--stop") assert.equal(h.live().ended, undefined, "an end that was asked for is no lost session");
});

both("a loop that is killed in the moment it started a talk leaves no session of it", async (t, file) => {
  const h = await hub(t, file);
  h.hang("claude");
  h.put(h.at("moment"), "1");
  await h.ask();
  await until("the loop to end", () => !h.runs(h.pid));
  await until("what it started to end", () => !h.hung().length, 15000);
  assert.match(fs.readFileSync(h.at("hung"), "utf8"), /^\d+\n$/, "claude never began: it would have written its own number");
});

both("a talk ends at its own limit, and an orca that takes no SIGTERM at the limit of a command, and the loop goes on", async (t, file) => {
  const h = await hub(t, file, { env: { ...LIMITS, ...NO_NAP, VERA_TALK_MS: "500", VERA_CALL_MS: "500" } });
  h.hang("claude");
  assert.match(await h.ask(), /"t":"done","error":true/);
  await until("the talk's session to end", () => h.hung().length < 2);
  h.hang("inbox");
  const { errors } = await h.next();
  assert.ok(errors.some(e => e.startsWith("orca inbox")), JSON.stringify(errors));
});

both("a session that Orca does not open within the limit of a command frees the button: the next press opens one", async (t, file) => {
  const h = await hub(t, file, { env: { ...LIMITS, ...NO_NAP, VERA_CALL_MS: "500" } }), { port, token } = h.live().focus;
  const press = () => fetch(`http://127.0.0.1:${port}/focus/N1?t=${token}`, { method: "POST", signal: AbortSignal.timeout(20000) }).then(r => r.status, () => "no answer in 20 s");
  h.put(h.at("activate.json"), "{}");
  h.hang("activate"); // and takes no SIGTERM
  assert.equal(await press(), 502);
  fs.rmSync(h.at("activate.hang"));
  assert.equal(await press(), 204);
});

both("an error in one cycle stands in live.js, and the next cycle runs", async (t, file) => {
  const h = await hub(t, file);
  h.put(h.at("throws"), "EIO: the disk");
  await until("the error in live.js", () => { h.on(); return (h.live().errors || []).some(e => e.includes("EIO: the disk")); });
  await h.next();
  const logged = () => fs.readFileSync(path.join(h.dir, "sync.log"), "utf8").split("EIO: the disk").length - 1, before = logged();
  await h.pass(3700);
  assert.deepEqual([before, logged()], [1, 2], "the same error is logged once, and again after an hour");
  fs.rmSync(h.at("throws"));
  assert.deepEqual((await h.next()).errors, []);
});

both("a hub that is resumed after the end has one loop, and live.js says no more that it ended", async (t, file) => {
  const h = await hub(t, file), was = h.pid;
  await h.says({});
  await h.ended("gone", GONE_S + 20);
  h.orca({ hub: true });
  assert.match(h.start(), /^started sync \(pid \d+\)/);
  assert.notEqual(h.pid, was);
  assert.match(h.cli("--start"), new RegExp(`^sync already running \\(pid ${h.pid}\\)`));
  const live = await h.next();
  assert.deepEqual([live.ended, !!live.walk, live.hubSession.state], [undefined, true, "waiting"]);
});

// The loop's last questions to Orca take time, and a hub can come back in it: the session is listed again, or --start is run while nothing else shows it yet.
both("a hub that comes back while the loop is about to end has a loop all the same", async (t, file) => {
  await each([["it is listed again", h => { h.orca({ hub: true }); }], ["it wrote state.js", h => h.write()], ["it ran --start", h => { h.cli("--start"); }]], async ([why, back]) => {
    const h = await hub(t, file), named = () => Number(fs.readFileSync(path.join(h.dir, "sync.pid"), "utf8"));
    await h.says({});
    await h.lastLook();
    back(h);
    await new Promise(done => setTimeout(done, 1500)); // past that look and what it decides
    await until("a loop", () => { try { return h.runs(named()); } catch { return false; } }, 3000).catch(() => {});
    assert.ok(fs.existsSync(path.join(h.dir, "sync.pid")) && h.runs(named()), why + ": no loop runs: " + JSON.stringify(h.live().ended));
    h.pid = named();
    assert.equal((await h.next()).ended, undefined, why);
  });
});

both("--start says that a loop runs only of one that still owns sync.pid a moment later", async (t, file) => {
  const h = await hub(t, file), pid = path.join(h.dir, "sync.pid");
  h.cli("--stop");
  // Stands for a loop that ends just then: it gives its pid up once --start saw it.
  const sync = path.join(h.dir, "sync.cjs"), real = fs.readFileSync(sync); // ps has to show it as a sync: a start takes no other program for one
  fs.writeFileSync(sync, "const fs = require('fs'), file = __dirname + '/sync.pid', at = () => fs.statSync(file).mtimeMs; fs.writeFileSync(file, String(process.pid)); const was = at(), look = setInterval(() => { if (at() !== was) { clearInterval(look); fs.unlinkSync(file); } }, 10); setTimeout(() => process.exit(0), 60000);");
  const ending = spawn(process.execPath, [sync], { stdio: "ignore", env: { ...process.env } });
  atEnd(t, () => ending.kill("SIGKILL"));
  await until("its pid", () => fs.existsSync(pid) && fs.readFileSync(pid, "utf8"));
  fs.writeFileSync(sync, real);
  assert.match(h.start(), /^started sync \(pid \d+\)/);
  assert.notEqual(h.pid, ending.pid);
});

both("a loop that gave up its pid and is stopped then does not take it back, also when the hub is there again", async (t, file) => {
  const h = await hub(t, file), pid = path.join(h.dir, "sync.pid"), was = h.pid;
  await h.says({});
  await h.lastLook();
  h.put(h.at("list.slow"), "1"); // the look after it takes one too
  await until("the pid to go", () => !fs.existsSync(pid));
  assert.match(h.cli("--stop"), /^no sync running/);
  h.orca({ hub: true });
  await until("the loop to leave", () => !h.runs(was), 10000);
  assert.equal(h.live().ended, undefined, "an end that was asked for is no lost session");
  assert.match(h.start(), /^started sync/);
});
