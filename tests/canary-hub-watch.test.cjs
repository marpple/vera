"use strict";
// The feature hub-watch: on every cycle the packaged sync.cjs records in live.js, as hubSession, whether the
// hub's own session works or waits, and wakes it when something of the hub's stays undone while that session is idle: at the
// set times, once each, with one message. It edits no state.js, and sends nothing while the hub is at work or has nothing overdue.
// A hub that does not answer turns "stalled", and the developer gets one macOS notification, here from a fake osascript.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until, atEnd } = require("./helpers.cjs");

const HUB = path.join(__dirname, "..", "canary", "skills", "hub"), SYNC = path.join(HUB, "templates", "sync.cjs");
const STATE = { v: 2, runId: "run_1", lanes: [], workers: [] };
const min = m => Date.UTC(2026, 11, 24, 8, m); // 08:0m
const NO_WAKES = { count: 0, at: null };

// An agent as `orca worktree ps --agent-wait --json` lists it: `main` is its own turn, the rest is its row in Orca.
const agent = (address, main, o = {}) => ({ address, state: main ? main.state : "done", stateStartedAt: min(1), updatedAt: min(9), lastAssistantMessage: null, toolName: null, toolInput: null, agentWait: null, ...(main ? { mainAgent: main } : {}), ...o });
const worktrees = (...agents) => ({ result: { worktrees: [{ path: "/w/none" }, { path: "/w/hub", agents }] } });
const coordinator = handle => ({ result: { run: { id: "run_1", coordinator_handle: handle } } });

// A hub folder with the preview's sync.cjs, and an `orca` that answers a subcommand with what orca(name, answer) set, `{}`
// when nothing did, or the error `why` for null. calls(): the commands it was asked for. clock(ms): what the sync reads as Date.now().
// Every sync runs as on macOS, where platform() names no other, and beside an `osascript` that shows nothing: tried() is how often the
// sync started it, notices() the arguments it got once each start has come through, since macOS holds up the first run of a new file, and fail(why) makes it refuse. The clock jumps, which a sync takes for a computer that slept only without VERA_NAP_MS. throws(arg): starting a command with that argument throws. said(): what the sync logged.
// between(change): runs `change` while the sync stands between two cycles, so that a cycle has all of it or nothing.
function hub(t) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-hub-watch-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), log = path.join(top, "calls"), shown = path.join(top, "shown"), starts = path.join(top, "starts"), stands = path.join(top, "stands"), out = path.join(top, "out");
  let kid = null;
  const running = () => kid && kid.exitCode === null && kid.signalCode === null;
  atEnd(t, async () => {
    if (running()) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => !running());
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 }); // an orca it started can still write its line in the log
  });
  for (const d of [dir, bin]) fs.mkdirSync(d);
  const put = (file, text, mode = 0o644) => { fs.writeFileSync(file + ".tmp", text, { mode }); fs.renameSync(file + ".tmp", file); }; // a cycle never reads half a file
  put(path.join(bin, "orca"), `#!/bin/sh\necho "$*" >> "${log}"\n[ ! -f "${bin}/$2.slow" ] || sleep 1\nf="${bin}/$2.json"\n[ -f "$f" ] || { echo '{}'; exit 0; }\n[ -s "$f" ] || { cat "${bin}/$2.err" >&2; exit 1; }\ncat "$f"\n`, 0o755);
  const orca = (name, answer, why = "runtime unavailable") => { put(path.join(bin, name + ".err"), why + "\n"); put(path.join(bin, name + ".json"), answer ? JSON.stringify(answer) : ""); };
  const slow = name => put(path.join(bin, name + ".slow"), "");
  put(path.join(bin, "osascript"), `#!/bin/sh\nprintf '%s\\0' "$@" END >> "${shown}"\n[ ! -f "${bin}/osascript.err" ] || { cat "${bin}/osascript.err" >&2; exit 1; }\n`, 0o755);
  const got = () => fs.existsSync(shown) ? fs.readFileSync(shown, "utf8").split("END\0").slice(0, -1).map(n => n.split("\0").slice(0, -1)) : [], tried = () => fs.existsSync(starts) ? fs.statSync(starts).size : 0;
  const notices = async () => { await until("each osascript to run", () => got().length === tried()); return got(); };
  const set = name => value => value === null ? fs.rmSync(path.join(bin, name), { force: true }) : put(path.join(bin, name), String(value));
  const clock = set("time"), platform = set("platform"), throws = set("throws"), fail = set("osascript.err"), sync = () => ["-r", path.join(bin, "machine.cjs"), path.join(dir, "sync.cjs")];
  put(path.join(bin, "machine.cjs"), `const fs = require("fs"), cp = require("child_process"), { execFile } = cp, now = Date.now;
const set = name => { try { return fs.readFileSync(${JSON.stringify(bin + path.sep)} + name, "utf8"); } catch { return ""; } };
Object.defineProperty(process, "platform", { value: set("platform") || "darwin" });
Date.now = () => Number(set("time")) || now();
const later = setTimeout, between = loop => set("hold") ? (fs.writeFileSync(${JSON.stringify(stands)}, set("hold")), later(between, 5, loop)) : loop();
setTimeout = (f, ...more) => f.name === "loop" ? later(between, more[0], f) : later(f, ...more); // sync.cjs starts each cycle but the first this way
cp.execFile = (cmd, args, ...more) => { if ([cmd, ...args].includes(set("throws"))) throw new Error("spawn E2BIG"); if (cmd === "osascript") fs.appendFileSync(${JSON.stringify(starts)}, "."); return execFile(cmd, args, ...more); };`);
  const write = s => put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  write(STATE);
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "50", VERA_TRANSCRIPTS: top, VERA_NAP_MS: "1e12", VERA_LOST_MS: "1e12", VERA_UPDATE_CHECK: "0" }; // no lookup of a newer version: canary-update.test.cjs; no end of a hub that is gone: sync-lost.test.cjs
  const live = () => { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); }; // plain objects of this realm
  const once = () => { execFileSync(process.execPath, [...sync(), "--once"], { env, stdio: "pipe" }); return live(); };
  const start = () => { const to = fs.openSync(out, "a"); kid = spawn(process.execPath, sync(), { env, stdio: ["ignore", to, to] }); fs.closeSync(to); };
  const said = () => fs.readFileSync(out, "utf8");
  const ended = async signal => { if (signal) kid.kill(signal); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); };
  const at = () => { try { return live().at; } catch { return ""; } };
  const cycle = async () => { const last = at(); await until("a cycle", () => at() !== last); };
  // What the loop says of a change made before this call: the second cycle that ends from now on started after it.
  const next = async () => { await cycle(); await cycle(); return live(); };
  const hold = set("hold"), standsAt = () => { try { return fs.readFileSync(stands, "utf8"); } catch { return ""; } };
  let held = 0;
  const between = async change => {
    if (running()) { hold(++held); await until("the sync to stand between two cycles", () => !running() || standsAt() === String(held)); }
    change();
    hold(null);
  };
  const calls = () => fs.readFileSync(log, "utf8").trim().split("\n");
  return { dir, orca, slow, write, once, start, ended, live, cycle, next, between, calls, clock, platform, throws, fail, tried, notices, said, running, env };
}
// What one cycle says of the hub at term_hub, with these agents in its workspace.
function seen(t, ...agents) {
  const h = hub(t);
  h.orca("run-show", coordinator("term_hub"));
  h.orca("ps", worktrees(...agents));
  return h.once().hubSession;
}

// Orca empties an agent's last message when its turn begins and, until that turn ends, sets it only to the output of a tool call, such
// as a command that failed. The hub's sentences in between never get there (Orca 1.4.324, Claude Code): the card shows the state and how long the turn lasts.
test("a hub in its turn works, since its turn began, and says neither what Orca holds as its last message then nor the tool it runs", t => {
  const turn = { state: "working", stateStartedAt: min(2) }, failed = "Exit code 1\n[] ok: 4 items in 3 lanes\nTraceback (most recent call last):";
  assert.deepStrictEqual(seen(t, agent("term_hub", turn, { lastAssistantMessage: failed, toolName: "Bash", toolInput: "git fetch" })),
    { state: "working", since: "2026-12-24T08:02:00.000Z", say: null, wakes: NO_WAKES });
  assert.strictEqual(seen(t, agent("term_hub", turn, { toolName: "Bash", toolInput: "git fetch\ngit log" })).say, null, "a tool and its input are a piece of a command, not a sentence for the card");
  assert.strictEqual(seen(t, agent("term_hub", turn)).say, null, "nothing said and no tool yet");
  assert.strictEqual(seen(t, agent("term_hub", null, { state: "working" })).since, "2026-12-24T08:01:00.000Z", "a row that does not name its own turn");
});

test("a hub whose own turn ended waits since then, also while its row works on for its subagents", t => {
  const ended = { state: "done", stateStartedAt: min(5) }, said = { lastAssistantMessage: "\nN1 is in review.\n\nN2 starts after it.", toolName: "Bash", toolInput: "git log" };
  const waits = { state: "waiting", since: "2026-12-24T08:05:00.000Z", say: "N1 is in review.", wakes: NO_WAKES };
  assert.deepStrictEqual(seen(t, agent("term_hub", ended, said)), waits);
  assert.deepStrictEqual(seen(t, agent("term_hub", ended, { ...said, state: "working", workingMode: "monitoring" })), waits, "the row's own state is about its subagents and background commands");
  assert.deepStrictEqual(seen(t, agent("term_hub", ended, { toolName: "Bash" })), { ...waits, say: null }, "a tool it ran before is not what it waits for");
  assert.strictEqual(seen(t, agent("term_hub", null)).state, "waiting", "a row that does not name its own turn");
});

test("a hub at a prompt or a question for the developer waits", t => {
  const agentWait = { source: "hook", since: min(4) };
  assert.strictEqual(seen(t, agent("term_hub", { state: "waiting", stateStartedAt: min(4) }, { agentWait })).state, "waiting");
  assert.strictEqual(seen(t, agent("term_hub", { state: "working", stateStartedAt: min(2) }, { agentWait })).state, "waiting", "a permission prompt in the middle of a turn");
  for (const state of ["waiting", "working"]) assert.strictEqual(seen(t, agent("term_hub", { state, stateStartedAt: min(2) }, { agentWait, lastAssistantMessage: "Exit code 1\nfatal: not a git repository" })).say, null, "its turn has not ended: that is a tool's output");
});

// Read from Orca 1.4.327 with Claude Code: at a permission prompt and at a question the row and the hub's own turn say waiting, and at the prompt of a
// subagent after the hub's turn ended the row says it alone, with the subagent's tool. Assumed: the same row while the hub's turn goes on, and Codex's
// question. No other text of the prompt is taken over: a tool's input is a piece of a command.
test("a hub at a prompt says so as the cause, since the prompt came up and of which kind where Orca tells it, and one that rests has no cause", t => {
  const hook = { source: "hook", since: min(4) }, prompt = (o = {}) => ({ state: "waiting", since: "2026-12-24T08:04:00.000Z", say: null, wakes: NO_WAKES, cause: "prompt", ...o });
  const row = (main, o) => seen(t, agent("term_hub", { state: main, stateStartedAt: min(2) }, { state: "waiting", stateStartedAt: min(4), agentWait: hook, toolInput: "rm -rf build", ...o }));
  for (const [why, main, o, says] of [
    ["a permission prompt in the middle of a turn", "waiting", { toolName: "Write" }, { prompt: "permission" }],
    ["its question tool", "waiting", { toolName: "AskUserQuestion" }, { prompt: "question" }],
    ["Codex's question tool", "waiting", { toolName: "message_user__request_user_input" }, { prompt: "question" }],
    ["a subagent's permission prompt while the hub works", "working", { toolName: "Bash" }, { prompt: "permission" }],
    ["a subagent's after the hub's turn ended", "done", { toolName: "Bash", lastAssistantMessage: "Started." }, { prompt: "permission", say: "Started." }],
    ["a plan to approve, which is neither", "waiting", { toolName: "ExitPlanMode" }, {}],
    ["no tool named", "waiting", {}, {}],
    ["a row that says it works, whose tool can be an earlier one", "working", { state: "working", toolName: "Bash" }, {}],
    ["read from the screen, with no time of its own", "waiting", { toolName: "Bash", agentWait: { source: "prompt-text", reason: "agent-approval-prompt" } }, { prompt: "permission" }],
    ["read from the title, and nothing says since when", "working", { state: "working", agentWait: { source: "title" } }, { since: null }]
  ]) assert.deepStrictEqual(row(main, o), prompt(says), why);
  for (const [why, main, o] of [["its turn ended", "done", { state: "done" }], ["its turn ended and a subagent works", "done", { state: "working" }], ["in its turn", "working", { state: "working" }], ["Orca could not read a prompt", "waiting", {}]])
    assert.strictEqual("cause" in row(main, { agentWait: null, toolName: "AskUserQuestion", ...o }), false, why);
});

// The hub at term_hub works, beside an agent that waits and that Orca lists first, and the loop runs.
const WORKS = agent("term_hub", { state: "working", stateStartedAt: min(2) }), OTHER = agent("term_other", { state: "done", stateStartedAt: min(3) });
async function working(t) {
  const h = hub(t);
  h.orca("run-show", coordinator("term_hub"));
  h.orca("ps", worktrees(OTHER, WORKS));
  h.start();
  assert.deepStrictEqual((await h.next()).hubSession, IS_WORKING);
  return h;
}
const IS_WORKING = { state: "working", since: "2026-12-24T08:02:00.000Z", say: null, wakes: NO_WAKES };

test("of the agents in the hub's workspace the Run's coordinator is the hub, and another one once the hub was resumed there", { timeout: 120000 }, async t => {
  const h = await working(t);
  h.orca("run-show", coordinator("term_other"));
  const resumed = { state: "waiting", since: "2026-12-24T08:03:00.000Z", say: null, wakes: NO_WAKES };
  assert.deepStrictEqual((await h.next()).hubSession, resumed);
  h.orca("run-show", null);
  const failed = await h.next();
  assert.deepStrictEqual(failed.hubSession, resumed, "a lookup that failed keeps the last answer");
  assert.deepStrictEqual(failed.errors, ["orca run-show: runtime unavailable"]);
});

// #533: Orca opened a hub's conversation again in its pane after a usage limit, with a new terminal. run-current still answered it as
// the hub, by its pane, while the Run named the old terminal, and the page said for 28 minutes that the session was closed.
test("a hub that goes on in another terminal than the Run names is the hub by its pane, and no other session is", { timeout: 180000 }, async t => {
  const h = await undone(t, agent("term_hub", { state: "working", stateStartedAt: at(0) }, { updatedAt: at(0), paneKey: "tab:hub" }));
  assert.strictEqual((await h.see(1)).state, "working");
  const moved = o => agent("term_new", { state: "done", stateStartedAt: at(1) }, { updatedAt: at(1), paneKey: "tab:hub", ...o });
  h.is(agent("term_other", { state: "working", stateStartedAt: at(1) }, { paneKey: "tab:other" }), moved());
  assert.deepStrictEqual(await h.see(2), { state: "waiting", since: isoAt(1), say: null, wakes: NO_WAKES }, "not gone: it waits in its new terminal");
  assert.deepStrictEqual([await h.see(3), h.wakes().length], [late(1, 3), 1], "and is woken as an idle hub is");
  assert.match(h.wakes()[0], / --body Your session is in another terminal than this Run names: first run orca orchestration run-use --id run_1 there \(references\/handover\.md, "A new terminal"\)\. Overdue in this hub /);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(h.dir, "wakes.json"), "utf8")).gone, undefined, "no clock of a closed session runs");
  h.orca("run-show", coordinator("term_new"));
  await h.next();
  assert.deepStrictEqual([(await h.see(8)).state, h.wakes().length], ["late", 2]);
  assert.doesNotMatch(h.wakes()[1], /another terminal/, "the Run names its terminal again");
  h.is(agent("term_other", { state: "working", stateStartedAt: at(1) }, { paneKey: "tab:other" }), moved({ parentPaneKey: "pane:1" }));
  h.orca("run-show", coordinator("term_hub"));
  await h.next();
  assert.deepStrictEqual((await h.see(9)).cause, "gone", "another session in the workspace, and a subagent's row, are not the hub");
  const root = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "templates", "sync.cjs"), "utf8"), own = text => (/\nfunction hubState\([\s\S]*?\n}\n/.exec(text) || [""])[0];
  assert.ok(own(root) && own(root) === own(fs.readFileSync(SYNC, "utf8")), "Stable reads the hub's session with the same code");
});

test("hubSession is null for a closed session, without a runId, and on the Claude app", { timeout: 120000 }, async t => {
  const h = await working(t);
  h.orca("ps", worktrees(OTHER));
  assert.strictEqual((await h.next()).hubSession, null, "the hub's session is closed");
  h.orca("ps", worktrees(OTHER, WORKS));
  for (const [why, state] of [["no runId", { ...STATE, runId: "" }], ["the Claude app", { ...STATE, runtime: "claude-app" }]]) {
    h.write(STATE);
    assert.deepStrictEqual((await h.next()).hubSession, IS_WORKING);
    h.write(state);
    assert.strictEqual((await h.next()).hubSession, null, why);
  }
});

test("hubSession is null while Orca names no coordinator, beside agents it lists without an address", t => {
  const h = hub(t);
  h.orca("ps", worktrees(agent(undefined, { state: "working", stateStartedAt: min(2) })));
  assert.strictEqual(h.once().hubSession, null);
});

test("a ps that failed keeps what the hub did last", { timeout: 120000 }, async t => {
  const h = await working(t);
  h.orca("ps", null);
  const failed = await h.next();
  assert.deepStrictEqual(failed.hubSession, IS_WORKING);
  assert.deepStrictEqual(failed.errors, ["orca worktree ps: runtime unavailable"]);
});

test("the turn that ends shows within two cycles, and for all of this the sync only reads: state.js stays as it is, and Orca gets no message", { timeout: 120000 }, async t => {
  const h = await working(t), file = path.join(h.dir, "state.js"), was = () => [fs.readFileSync(file, "utf8"), fs.statSync(file).mtimeMs, fs.statSync(file).ino], before = was();
  const states = [];
  for (const ps of [worktrees(agent("term_hub", { state: "done", stateStartedAt: min(5) })), null, worktrees(OTHER)]) { h.orca("ps", ps); states.push((await h.next()).hubSession?.state); }
  assert.deepStrictEqual(states, ["waiting", "waiting", undefined], "its turn ended, ps failed, its session closed");
  assert.deepStrictEqual(was(), before);
  assert.deepStrictEqual([...new Set(h.calls().map(c => c.split(" ").slice(0, 2).join(" ")))].sort(),
    ["orchestration inbox", "orchestration run-show", "orchestration task-list", "orchestration worker-list", "worktree ps"]);
});

// ---- The wake of a hub that left something undone ----
const at = (m, s = 0) => min(m) + s * 1000, isoAt = (m, s) => new Date(at(m, s)).toISOString();
const mail = (n, m, o = {}) => ({ id: `msg_${n}`, sequence: n, type: "status", subject: `N${n}: pr-open`, body: "", from_handle: "dispatch:ctx_1", created_at: isoAt(m), ...o });
const inbox = (...messages) => ({ result: { messages } });
const done = (m, o) => agent("term_hub", { state: "done", stateStartedAt: at(m) }, { lastAssistantMessage: "N1 is in review.", ...o }), IDLE = done(-5);
const sha = text => require("node:crypto").createHash("sha256").update(text).digest("hex");
const TITLED = { ...STATE, title: "Night hours", lang: "en" }, HANDLED = { ...STATE, lastMsgId: "msg_1" };
const ID = n => `00000000-0000-4000-8000-00000000000${n}`, ASK = { action: "ask", round: "N1-w1", text: "Why?" };
const decision = id => ({ decisions: [{ id, status: "open", text: "Off by default?", options: ["Yes", "No"] }] }), YES = ref => ({ action: "answer", kind: "decision", ref, option: "Yes" });
const late = (count, m, o = {}) => ({ state: "late", since: isoAt(0), say: "N1: pr-open", wakes: count ? { count, at: isoAt(m) } : NO_WAKES, ...o });
const stalled = (count, m, o) => late(count, m, { state: "stalled", ...o }), GONE = { cause: "gone" }, SILENT = { cause: "silent" };
const TOOL = m => agent("term_hub", { state: "working", stateStartedAt: at(m) }, { updatedAt: at(m), toolName: "Bash" }), silent = m => agent("term_hub", { state: "working", stateStartedAt: at(m) }, { updatedAt: at(m) });
const FAILED = { programStatus: { state: "error" }, lastAssistantMessage: "API Error: 529" }, ERR = { say: "N1: pr-open · API Error: 529" };

// A hub that has not handled what its worker sent at 08:00, and the loop, on a clock the test sets. see(m, s): what live.js says
// of the hub at 08:0m:0s, after cycles that began then and sent what they had to. wakes(): the wakes sent so far. is(): its session.
// page(): an answer or a request as the page server writes it.
// A cycle that read what Orca says before a change and the clock after it, or the other way around, sends a wake that nothing owes.
// So a change of orca(), is(), write(), page(), throws() or fail() waits for the next see(), which makes it together with the new time, or next(), and
// no cycle has one without the other. to(m, s) is the first half of see(): it changes and moves the clock, and waits for no cycle.
// After within() a change is made at once, and clock() always is: those tests are about a change while a cycle runs. So move the time
// with see() or to(), and with clock() only where nothing else changes or a cycle is meant to see it move.
async function undone(t, session = IDLE, state = STATE) {
  const h = hub(t), changes = [];
  let inside = false; // within() left the test in the middle of a cycle
  const together = f => (...args) => { if (h.running() && !inside) changes.push(() => f(...args)); else f(...args); };
  const change = () => { for (const f of changes.splice(0)) f(); };
  const orca = together(h.orca), write = together(h.write), throws = together(h.throws), fail = together(h.fail);
  h.clock(at(0));
  orca("run-show", coordinator("term_hub"));
  orca("inbox", inbox(mail(1, 0)));
  const is = (...agents) => orca("ps", worktrees(...agents));
  is(session);
  write(state);
  h.start();
  const next = async () => { inside = false; if (changes.length) await h.between(change); return h.next(); };
  const ended = async signal => { // a sync that is told to stop reads no change more: the next one does
    if (signal) await h.ended(signal);
    await h.between(change);
    await h.ended();
  };
  const to = (m, s) => { inside = false; return h.between(() => { change(); h.clock(at(m, s)); }); };
  const see = async (m, s) => { await to(m, s); await h.cycle(); return (await h.next()).hubSession; }; // the first cycle sends what is due, and the last of the three shows it
  const wakes = () => h.calls().filter(c => c.includes(" --subject hub: overdue "));
  const within = async command => { // from now on `command` takes a second; returns while a cycle that began since waits for it
    const asked = () => h.calls().filter(c => c.startsWith(command)).length;
    h.slow(command.split(" ")[1]);
    await next();
    const before = asked();
    await until("a cycle that waits for " + command, () => asked() > before);
    inside = true;
  };
  const page = together((dir, n, m, o) => { fs.mkdirSync(path.join(h.dir, dir), { recursive: true }); fs.writeFileSync(path.join(h.dir, dir, ID(n) + ".json"), JSON.stringify({ id: ID(n), at: at(m), ...o })); });
  return { ...h, orca, write, throws, fail, ended, next, is, to, see, wakes, within, page };
}

test("an idle hub is woken 3 minutes after a message it did not handle, 5 minutes later, then after 10, 20, 40, 60 and 60 more, and never a second before", { timeout: 180000 }, async t => {
  const h = await undone(t), file = path.join(h.dir, "state.js"), was = () => [fs.readFileSync(file, "utf8"), fs.statSync(file).mtimeMs, fs.statSync(file).ino], before = was();
  let count = 0, last = 0;
  for (const m of [3, 8, 18, 38, 78, 138, 198]) {
    const early = await h.see(m - 1, 59);
    assert.deepStrictEqual([h.wakes().length, early.state, early.wakes], [count, ["waiting", "late"][count] || "stalled", late(count, last).wakes], `a second before ${m} minutes`);
    const now = await h.see(m);
    assert.deepStrictEqual([h.wakes().length, now], [++count, (count > 2 ? stalled : late)(count, last = m)], `at ${m} minutes`);
  }
  assert.strictEqual(new Set(h.wakes().map(c => c.split(" ").pop())).size, count, "each wake has a request id of its own");
  assert.deepStrictEqual(was(), before, "state.js stays as it is");
});

test("the wake says what is overdue, since when, and what to do, and counts as no worker's message", { timeout: 120000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  const [, body] = /^orchestration send --to run:run_1 --type question --subject hub: overdue --body (.*) --retry-request [0-9a-f-]{36}$/.exec(h.wakes()[0]) || [];
  for (const part of [/1 worker message, the oldest since 2026-12-24T08:00:00\.000Z/, /not a worker question\./, /No reply needed/, /lastMsgId/, /sync\.cjs --feedback/, /lookAgain/]) assert.match(body || "", part);
  h.orca("inbox", inbox(mail(1, 0), mail(2, 3, { type: "question", subject: "hub: overdue", body, from_handle: "term_hub" })));
  h.write(HANDLED);
  assert.deepStrictEqual([(await h.see(20)).state, h.live().hub.count, h.wakes().length], ["waiting", 0, 1]);
});

test("a hub whose change-over to another version was cut off is woken for it, and one without a copy of its own is not", { timeout: 120000 }, async t => {
  const h = await undone(t, IDLE, HANDLED), put = step => fs.writeFileSync(path.join(h.dir, "move.json"), JSON.stringify({ step, at: at(0), to: "/elsewhere; rm" }));
  put("swap"), assert.strictEqual((await h.see(5)).wakes.count, 0, "no copy");
  h.write({ ...HANDLED, skill: "/copies/0.1.0/hub" }), put("failed"), assert.strictEqual((await h.see(6)).wakes.count, 0, "it ended");
  put("swapped"), assert.strictEqual((await h.see(7)).wakes.count, 1);
  assert.ok(/the change-over of this hub to a newer version, which was cut off \(run scripts\/move\.cjs <hub> /.test(h.wakes()[0]) && !h.wakes()[0].includes("elsewhere"), h.wakes()[0]);
});

test("each notice names the folder a hub with a copy of its own runs from, or says that the copy is missing, and is as before for a hub without one", { timeout: 120000 }, async t => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-hub-watch-copies-"))), was = process.env.VERA_SKILLS_DIR;
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const copy = path.join(top, "copies/vera-canary/0.1.0/hub"), out = path.join(top, "elsewhere/vera-canary/0.1.0/hub");
  const copied = d => { // two files, and the sums of them
    fs.mkdirSync(path.join(d, "scripts"), { recursive: true }), fs.writeFileSync(path.join(d, "SKILL.md"), ""), fs.writeFileSync(path.join(d, "scripts/a.cjs"), "a");
    fs.writeFileSync(path.join(d, "../origin.json"), JSON.stringify({ files: { "SKILL.md": sha(""), "scripts/": "", "scripts/a.cjs": sha("a") } }));
    return d;
  }, other = v => copied(copy.replace("0.1.0", v)), changed = other("0.3.0"), missing = other("0.4.0"), added = other("0.5.0"), alias = copy.replace("0.1.0", "0.6.0"), theirs = copied(copy.replace("vera-canary", "vera")), link = path.join(top, "link"), one = path.join(top, "elsewhere/0.1.0");
  copied(copy), copied(out), fs.writeFileSync(path.join(changed, "scripts/a.cjs"), "b"), fs.rmSync(path.join(missing, "scripts/a.cjs")), fs.writeFileSync(path.join(added, "b"), ""), fs.symlinkSync(path.dirname(path.dirname(copy)), link), fs.symlinkSync(path.dirname(copy), path.dirname(alias)), fs.symlinkSync(path.dirname(copy), one);
  process.env.VERA_SKILLS_DIR = path.join(top, "copies");
  const h = await undone(t);
  if (was === undefined) delete process.env.VERA_SKILLS_DIR; else process.env.VERA_SKILLS_DIR = was;
  const body = c => c.replace(/^.* --body /, "").replace(/ --retry-request \S+$/, ""), HERE = ` This hub runs from its own copy of Vera: this skill's folder is ${copy}.`;
  const LOST = " This hub's own copy of Vera is missing or damaged: this skill's folder is the one of your client. Leave `skill` as it is, tell the developer in one sentence if you have not yet, and ask nothing.";
  await h.see(3);
  const plain = body(h.wakes()[0]);
  for (const [m, skill, says] of [[8, copy, HERE], [18, copy.replace("0.1.0", "0.2.0"), LOST], [38, out, LOST], [78, `${top}/copies/vera-canary/../../elsewhere/vera-canary/0.1.0/hub`, LOST], [138, changed, LOST], [198, missing, LOST], [258, added, LOST], [318, `${link}/0.1.0/hub`, HERE], [378, alias, LOST], [438, theirs, LOST], [498, `${one}/hub`, LOST]]) {
    h.write({ ...STATE, skill });
    await h.see(m);
    assert.equal(body(h.wakes().at(-1)), plain.replace(" This is a local notice", `${says} This is a local notice`), skill);
  }
  const notices = () => h.calls().filter(c => c.includes(": page answer --body ")).map(body), BEFORE = "Run sync.cjs --feedback for this hub. This is a local inbox notice, not a worker question. No reply needed.";
  for (const [n, skill, says] of [[1, undefined, ""], [2, copy, HERE], [3, changed, LOST]]) {
    h.write({ ...HANDLED, ...decision(`Q${n}`), skill }), h.page("answers", n, 498, YES(`Q${n}`));
    await h.next();
    await until("the notice of an answer", () => notices().length === n);
    assert.equal(notices().at(-1), BEFORE + says);
  }
});

test("no wake goes to a hub in a turn, at a prompt or a question, not listed, on the Claude app or without a Run; one goes out once its turn is over", { timeout: 120000 }, async t => {
  const h = await undone(t), agentWait = { source: "hook", since: min(1) };
  let m = 10;
  h.write(HANDLED);
  await h.see(2);
  for (const [why, session, state, says] of [
    ["closed session", OTHER, STATE, "late"],
    ["in a turn, in a tool that runs for long", agent("term_hub", { state: "working", stateStartedAt: at(1) }, { toolName: "Bash", updatedAt: at(1) }), STATE, "working"],
    ["at a prompt", agent("term_hub", { state: "waiting", stateStartedAt: at(1) }, { agentWait }), STATE, "waiting"],
    ["at a question its row does not count as a turn", done(1, { agentWait }), STATE, "waiting"],
    ["at a prompt that Orca could not read", agent("term_hub", { state: "waiting", stateStartedAt: at(1) }), STATE, "waiting"],
    ["blocked, and Orca does not say by what", agent("term_hub", { state: "blocked", stateStartedAt: at(1) }), STATE, "waiting"],
    ["the Claude app", IDLE, { ...STATE, runtime: "claude-app" }, undefined],
    ["no Run", IDLE, { ...STATE, runId: "" }, undefined]]) {
    h.write({ ...HANDLED, runId: "" }); // nothing overdue and nobody to wake, while the session changes
    await h.next();
    h.is(session);
    h.write(state);
    assert.deepStrictEqual([(await h.see(m++))?.state, h.wakes().length], [says, 0], why);
  }
  h.clock(at(m));
  h.write(STATE);
  assert.deepStrictEqual([await h.see(m), h.wakes().length], [late(1, m), 1]);
});

test("a hub that stands at a prompt for an hour with a message overdue is neither late nor woken, and the prompt is gone in the first reading after its answer", { timeout: 120000 }, async t => {
  const agentWait = { source: "hook", since: at(1) }, asks = o => agent("term_hub", { state: "waiting", stateStartedAt: at(1) }, { state: "waiting", stateStartedAt: at(1), updatedAt: at(1), toolName: "Bash", agentWait, ...o });
  const h = await undone(t, asks()), stands = { state: "waiting", since: isoAt(1), say: null, wakes: NO_WAKES, cause: "prompt", prompt: "permission" };
  for (const m of [2, 4, 16, 61]) assert.deepStrictEqual([await h.see(m), h.wakes().length, h.tried()], [stands, 0, 0], `at ${m} minutes`);
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(1) }, { updatedAt: at(62), toolName: "Bash" }));
  assert.deepStrictEqual(await h.see(62), { state: "working", since: isoAt(1), say: null, wakes: NO_WAKES }, "answered: the turn goes on");
  h.is(done(62));
  assert.deepStrictEqual([await h.see(63), h.wakes().length], [late(1, 63), 1], "its turn ended and the message still lies there: woken as any idle hub");
});

test("a message handled in time wakes no one, and a hub that is closed is not late", { timeout: 120000 }, async t => {
  const h = await undone(t);
  await h.see(2, 59);
  h.orca("inbox", null);
  await h.next();
  h.write(HANDLED);
  await h.see(10);
  assert.strictEqual(h.wakes().length, 0, "the inbox cannot be read: what it said before proves nothing");
  h.orca("inbox", inbox(mail(1, 0)));
  assert.deepStrictEqual([(await h.see(10)).state, h.wakes().length], ["waiting", 0]);
  h.write({ ...STATE, closed: true });
  await h.ended();
  assert.deepStrictEqual([h.live().hubSession.state, h.wakes().length], ["waiting", 0]);
});

test("a message the hub handles while a cycle runs wakes no one, though that cycle read state.js before", { timeout: 120000 }, async t => {
  const h = await undone(t);
  await h.see(2, 59);
  await h.within("worktree ps");
  h.write(HANDLED);
  h.clock(at(10));
  await h.next();
  assert.deepStrictEqual([(await h.next()).hubSession.state, h.wakes().length], ["waiting", 0]);
});

test("an answer to a to-do that the hub wrote while a cycle ran stays open, though that cycle read state.js before", { timeout: 120000 }, async t => {
  const h = await undone(t, IDLE, HANDLED);
  await h.within("worktree ps");
  h.write({ ...HANDLED, ...decision("Q0") });
  h.page("answers", 1, 0, YES("Q0"));
  await h.next();
  assert.deepStrictEqual([h.live().answers.map(a => a.ref), fs.readdirSync(path.join(h.dir, "answers")).filter(f => f.endsWith(".json"))], [["Q0"], [ID(1) + ".json"]]);
});

test("a hub that began a turn while a cycle ran gets no wake from what Orca said of it before", { timeout: 120000 }, async t => {
  const at9 = { path: "/w/n9", agents: [agent("term_n9", { state: "working", stateStartedAt: min(1) })] }; // a worker in its turn: the cycle reads it after ps
  const ps = session => ({ result: { worktrees: [at9, { path: "/w/hub", agents: [session] }] } });
  const h = await undone(t, IDLE, { ...STATE, workers: [{ item: "N9", path: at9.path, dispatch: "ctx_9", tone: "run" }] });
  h.orca("ps", ps(IDLE));
  await h.see(2, 54);
  await h.within("orchestration worker-read");
  h.orca("ps", ps(agent("term_hub", { state: "working", stateStartedAt: at(2, 55) }, { updatedAt: at(3) })));
  h.clock(at(3));
  await h.next();
  assert.deepStrictEqual([(await h.next()).hubSession.state, h.wakes().length], ["working", 0]);
});

test("a hub that says it works and gave no sign for 3 minutes, or for 15 with a tool named, is late and gets no wake; one at a question is not, and one whose session is gone is", { timeout: 120000 }, async t => {
  const works = o => agent("term_hub", { state: "working", stateStartedAt: at(0) }, { updatedAt: at(1), lastAssistantMessage: "Reading the review.", ...o });
  const h = await undone(t, works());
  assert.strictEqual((await h.see(3, 59)).state, "working", "its last sign is 2:59 old");
  assert.deepStrictEqual(await h.see(4), late(0, 0, SILENT));
  h.is(works({ toolName: "Bash", toolInput: "npm test" }));
  assert.strictEqual((await h.see(15, 59)).state, "working", "a tool can run for 10 minutes");
  assert.deepStrictEqual(await h.see(16), stalled(0, 0, SILENT), "Orca names a tool also after it ended");
  for (const toolName of ["AskUserQuestion", "ExitPlanMode"]) {
    h.is(works({ toolName }));
    assert.strictEqual((await h.see(61)).state, "working", toolName + " waits for the developer");
  }
  h.is(OTHER);
  h.orca("inbox", inbox(mail(1, 28)));
  assert.deepStrictEqual(await h.see(31), late(0, 0, { ...GONE, since: isoAt(28) }), "its session is gone");
  h.write(HANDLED);
  assert.strictEqual(await h.see(32), null, "gone, and nothing is overdue");
  h.is(works());
  assert.strictEqual((await h.see(33)).state, "working", "no sign for long, and nothing is overdue");
  assert.strictEqual(h.wakes().length, 0);
});

// A cycle sleeps for what is left of CYCLE_MS since it started, by the clock. With a clock set back while it ran, that was the
// whole step back: 30 minutes without a cycle here.
test("a clock set back while a cycle runs does not hold up the next cycle", { timeout: 120000 }, async t => {
  const h = await undone(t);
  await h.see(61);
  await h.within("worktree ps");
  h.clock(at(31)); // not see(), which moves the clock between two cycles
  await h.next();
  assert.strictEqual((await h.next()).hubSession.state, "late", "the cycles go on at the earlier time");
});

test("a turn after the wake shows as working; once nothing is overdue the hub waits, its wakes are back at 0, and the next message has a clock of its own", { timeout: 120000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(3, 5) }, { updatedAt: at(4), toolName: "Bash" }));
  assert.deepStrictEqual(await h.see(4), { state: "working", since: isoAt(3, 5), say: null, wakes: { count: 1, at: isoAt(3) } });
  h.is(done(5));
  assert.deepStrictEqual(await h.see(6), late(1, 3), "its turn ended and left the message");
  h.write(HANDLED);
  assert.deepStrictEqual(await h.see(7), { state: "waiting", since: isoAt(5), say: "N1 is in review.", wakes: NO_WAKES });
  h.orca("inbox", inbox(mail(1, 0), mail(2, 7)));
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 1]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(1, 10, { since: isoAt(7), say: "N2: pr-open" }), 2]);
});

test("a hub whose last turn ended in an API error is woken, and is late with that error", { timeout: 120000 }, async t => {
  const h = await undone(t, done(-5, { programStatus: { state: "error" }, lastAssistantMessage: "API Error: Unable to connect.\nCheck the network." }));
  assert.deepStrictEqual([await h.see(3), h.wakes().length], [late(1, 3, { say: "N1: pr-open · API Error: Unable to connect." }), 1]);
  h.is(done(-5, { programStatus: { state: "error" }, lastAssistantMessage: null }));
  assert.strictEqual((await h.see(4)).say, "N1: pr-open", "an error that left no text");
});

// A session whose turn ended on a usage limit, with the fields of the row recorded in issue 538. 6pm in Seoul is 09:00 on this clock.
const HIT = "You've hit your Fable limit · resets 6pm (Asia/Seoul)", NO_TIME = "You've hit your Fable limit", LIMITS = NO_TIME + " · resets 8pm (Asia/Seoul)";
const limited = (m, message = HIT, o = {}) => agent("term_hub", { state: "done", outcome: "failure", failure: { error: "rate_limit", message }, stateStartedAt: at(m) }, { interrupted: false, activity: { status: "failed" }, paneKey: "tab:hub", ...o });
const waits = (m, until, say = HIT) => ({ state: "waiting", since: isoAt(m), say, wakes: NO_WAKES, cause: "limit", until: until === null ? null : isoAt(until) });
const cut = (count, m, due, state = "late") => ({ state, since: isoAt(due), say: "사용 한도로 멈춘 턴이 남아 있습니다", wakes: { count, at: isoAt(m) } });

test("a hub that a usage limit stopped waits for it, with no wake and no notification until a minute after it is lifted, and one more limit is waited for anew", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1));
  for (const [m, s] of [[2], [4], [20], [60], [60, 59]]) assert.deepStrictEqual([await h.see(m, s), h.wakes().length], [waits(1, 60), 0], `at ${m} minutes`);
  h.is(limited(1, HIT, { activity: null, agentWait: null }));
  assert.deepStrictEqual([await h.see(61), h.wakes().length], [cut(1, 61, 61), 1]);
  assert.match(h.wakes()[0], /: your turn that a usage limit cut off, since 2026-12-24T08:01:00\.000Z; 1 worker message, the oldest since /, "one wake names the turn and what waits beside it");
  assert.match(h.wakes()[0], /Go on with that turn first, as references\/handover\.md, "After a usage limit", says\. Handle it now/);
  h.is(limited(62, LIMITS));
  for (const m of [63, 70, 120, 180]) assert.deepStrictEqual([await h.see(m), h.wakes().length], [waits(62, 180, LIMITS), 1], `at ${m} minutes`);
  assert.deepStrictEqual([await h.see(181), h.wakes().length, h.tried()], [cut(1, 181, 181), 2, 0]);
});

test("a hub with nothing overdue is woken after its limit too, by a sync that started since, and a turn that ended well ends it", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1), HANDLED);
  assert.deepStrictEqual(await h.see(5), waits(1, 60));
  await h.ended("SIGTERM");
  h.is(agent("term_hub", { state: "done", stateStartedAt: at(1) }, { lastAssistantMessage: "On it." }));
  h.start();
  assert.deepStrictEqual([await h.see(30), h.wakes().length], [waits(1, 60, "On it."), 0], "Orca forgot how the turn ended, and wakes.json did not");
  assert.deepStrictEqual([await h.see(61), h.wakes().length], [cut(1, 61, 61), 1]);
  h.is(done(62));
  assert.deepStrictEqual([await h.see(90), h.wakes().length], [{ state: "waiting", since: isoAt(62), say: "N1 is in review.", wakes: NO_WAKES }, 1]);
});

test("a turn that ends well before the limit is lifted ends the wait", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1));
  assert.strictEqual((await h.see(2)).cause, "limit");
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(3) }, { updatedAt: at(3), paneKey: "tab:hub" }));
  assert.strictEqual((await h.see(3)).state, "working");
  h.is(limited(4));
  assert.deepStrictEqual(await h.see(5), waits(4, 60));
  h.is(done(6));
  assert.deepStrictEqual([await h.see(7), h.wakes().length], [late(1, 7), 1], "the message is overdue as before");
});

// A session that was opened again and has taken no turn: the row of a real one (issue 538, Orca 1.4.324, Claude Code 2.1.358).
const opened = (m, address = "term_hub") => agent(address, { state: "done", stateStartedAt: at(m) }, { prompt: "", programStatus: { state: "idle" }, activity: { listed: false, unread: true }, paneKey: "tab:hub" });

test("a session opened again takes no turn, so the limit is still waited for: in its terminal until it is lifted, in another one, as under another account, for a minute", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1), HANDLED);
  assert.strictEqual((await h.see(2)).cause, "limit");
  h.is(opened(6));
  for (const m of [7, 30, 60]) assert.deepStrictEqual([await h.see(m), h.wakes().length], [waits(1, 60, null), 0], `at ${m} minutes`);
  assert.deepStrictEqual([await h.see(61), h.wakes().length], [cut(1, 61, 61), 1]);
  h.is(limited(62, LIMITS));
  assert.deepStrictEqual(await h.see(63), waits(62, 180, LIMITS));
  h.is(opened(64, "term_new"));
  assert.deepStrictEqual([await h.see(64, 59), h.wakes().length], [waits(62, 180, null), 1]);
  assert.deepStrictEqual([await h.see(65), h.wakes().length], [cut(1, 65, 65), 2]);
  assert.match(h.wakes()[1], /your turn that a usage limit cut off, since 2026-12-24T09:02:00\.000Z/);
  h.is(limited(66, LIMITS, { address: "term_new" }));
  assert.deepStrictEqual([await h.see(70), h.wakes().length], [waits(66, 180, LIMITS), 2], "still the same account: the limit is waited for again");
});

test("a refusal that is no usage limit keeps the rules of any other error: a hub it stops is woken and then stalled, with a notification", { timeout: 180000 }, async t => {
  for (const said of ["API Error: Request rejected (429) · Too many requests", "API Error: Server is temporarily limiting requests (not your usage limit)"]) {
    const h = await undone(t, limited(1, said));
    assert.deepStrictEqual([await h.see(3), h.wakes().length], [late(1, 3, { say: "N1: pr-open · " + said }), 1], said);
    h.is(limited(4, said));
    assert.deepStrictEqual([(await h.see(8)).state, h.wakes().length], ["late", 2]);
    h.is(limited(9, said));
    assert.strictEqual((await h.see(13)).state, "stalled");
    assert.strictEqual((await h.notices()).length, 1);
  }
});

test("a Codex hub waits for its usage limit too, until the time Orca gives as a number, and without one it is tried from time to time", { timeout: 180000 }, async t => {
  const said = "You've hit your usage limit. Upgrade to Pro, or try again later.", codex = (m, resetsAt) => agent("term_hub", { state: "done", outcome: "failure", failure: { error: "usage_limit_exceeded", message: said, ...(resetsAt ? { resetsAt } : {}) }, stateStartedAt: at(m) }, { agentType: "codex", paneKey: "tab:hub" });
  const h = await undone(t, codex(1, at(60)));
  for (const m of [3, 13, 60]) assert.deepStrictEqual([await h.see(m), h.wakes().length], [waits(1, 60, said), 0], `at ${m} minutes`);
  assert.deepStrictEqual([await h.see(61), h.wakes().length], [cut(1, 61, 61), 1]);
  h.is(codex(62, at(62) / 1000));
  assert.deepStrictEqual([await h.see(91, 59), h.wakes().length], [waits(62, null, said), 1], "a number that cannot be the time is none");
  assert.deepStrictEqual([await h.see(92), h.wakes().length], [cut(1, 92, 92), 2]);
});

test("the turn a limit cut off stays overdue until one ends well, also when the next one ends on another error", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1), HANDLED), other = m => agent("term_hub", { state: "done", stateStartedAt: at(m) }, { ...FAILED, paneKey: "tab:hub" });
  assert.deepStrictEqual([await h.see(61), h.wakes().length], [cut(1, 61, 61), 1]);
  h.is(other(62));
  const says = (count, m, state) => ({ ...cut(count, m, 61, state), say: "사용 한도로 멈춘 턴이 남아 있습니다 · API Error: 529" });
  assert.deepStrictEqual([await h.see(66), h.wakes().length], [says(2, 66), 2]);
  h.is(other(67));
  assert.deepStrictEqual([await h.see(71), (await h.notices()).length], [says(2, 66, "stalled"), 1]);
  h.is(done(72, { paneKey: "tab:hub" }));
  assert.deepStrictEqual(await h.see(120), { state: "waiting", since: isoAt(72), say: "N1 is in review.", wakes: NO_WAKES });
});

test("a hub whose every turn after the limit runs and ends on an error is told of once, and so is one that closes or hangs", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1), HANDLED), works = (m, o) => agent("term_hub", { state: "working", stateStartedAt: at(m) }, { updatedAt: at(m), paneKey: "tab:hub", ...o });
  await h.see(61);
  for (const [m, next] of [[61, 66], [66, 76], [76, 96], [96, 136]]) {
    h.is(works(m + 1));
    assert.strictEqual((await h.see(m + 1)).state, "working");
    h.is(agent("term_hub", { state: "done", stateStartedAt: at(m + 2) }, { ...FAILED, paneKey: "tab:hub" }));
    await h.see(m + 3);
    await h.see(next);
  }
  assert.deepStrictEqual([h.wakes().length, (await h.notices()).length], [5, 1]);
  for (const [row, o] of [[agent("term_other", { state: "done", stateStartedAt: at(0) }), GONE], [works(62), SILENT]]) {
    const one = await undone(t, limited(1), HANDLED);
    await one.see(61);
    one.is(row);
    await one.see(62);
    assert.deepStrictEqual(await one.see(66), { ...cut(1, 61, 61), ...o });
    assert.deepStrictEqual([await one.see(76), (await one.notices()).length], [{ ...cut(1, 61, 61, "stalled"), ...o }, 1]);
  }
});

test("a hub that closed or hung over something older stays stalled for that when its limit is lifted", { timeout: 180000 }, async t => {
  for (const [row, o] of [[agent("term_other", { state: "done", stateStartedAt: at(0) }), GONE], [agent("term_hub", { state: "working", stateStartedAt: at(10) }, { updatedAt: at(10), paneKey: "tab:hub" }), SILENT]]) {
    const h = await undone(t, limited(1));
    assert.strictEqual((await h.see(9)).cause, "limit");
    h.is(row);
    await h.see(10);
    for (const m of [24, 59, 61, 74]) assert.deepStrictEqual(await h.see(m), stalled(0, 0, o), `at ${m} minutes`);
    assert.strictEqual((await h.notices()).length, 1);
  }
});

test("a session opened again after a stall starts anew, also with a limit still waited for, so a new stall is told", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1));
  await h.see(9);
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(10) }, { updatedAt: at(10), paneKey: "tab:hub" }));
  await h.see(10);
  assert.deepStrictEqual([(await h.see(24)).state, (await h.notices()).length], ["stalled", 1]);
  h.is(opened(41, "term_new"));
  assert.strictEqual((await h.see(41)).cause, "limit");
  assert.deepStrictEqual([(await h.see(42)).state, h.wakes().length], ["late", 1]);
  await h.see(47);
  assert.deepStrictEqual([(await h.see(51, 59)).state, (await h.notices()).length], ["late", 1]);
  assert.deepStrictEqual([(await h.see(52)).state, (await h.notices()).length], ["stalled", 2]);
});

test("a turn that Orca says ended well ends the wait, whatever its row leaves out, and so it does for a limit noted without its terminal", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1), HANDLED), file = path.join(h.dir, "wakes.json");
  await h.see(2);
  await h.ended("SIGTERM");
  const { limit: { handle, ...limit }, ...rest } = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(handle, "term_hub");
  fs.writeFileSync(file, JSON.stringify({ ...rest, limit }));
  h.start();
  assert.deepStrictEqual(await h.see(3), waits(1, 60));
  h.is(agent("term_hub", { state: "done", outcome: "success", stateStartedAt: at(4) }, { prompt: "", paneKey: "tab:hub" }));
  assert.deepStrictEqual([await h.see(70), h.wakes().length], [{ state: "waiting", since: isoAt(4), say: null, wakes: NO_WAKES }, 0]);
});

test("another error before the limit is lifted says that the hub got past it, so it is woken a minute later", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1), HANDLED);
  assert.strictEqual((await h.see(2)).cause, "limit");
  h.is(agent("term_hub", { state: "done", stateStartedAt: at(10) }, { ...FAILED, paneKey: "tab:hub" }));
  assert.deepStrictEqual([(await h.see(10, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([(await h.see(11)).state, h.wakes().length], ["late", 1]);
});

test("a limit that names no time is tried after 30 minutes, and every 60 after that", { timeout: 180000 }, async t => {
  const h = await undone(t, limited(1, NO_TIME));
  assert.deepStrictEqual([await h.see(30, 59), h.wakes().length], [waits(1, null, NO_TIME), 0]);
  assert.deepStrictEqual([await h.see(31), h.wakes().length], [cut(1, 31, 31), 1]);
  h.is(agent("term_hub", { state: "done", stateStartedAt: at(32) }, { activity: { status: "failed" }, lastAssistantMessage: NO_TIME }));
  assert.deepStrictEqual([await h.see(91, 59), h.wakes().length], [waits(32, null, NO_TIME), 1], "an Orca that names no kind of error: the text says it");
  assert.deepStrictEqual([await h.see(92), h.wakes().length], [cut(1, 92, 92), 2]);
});

test("a hub that gives no answer once its limit is lifted is stalled as any other, and what lay there before the limit makes it so no sooner", { timeout: 180000 }, async t => {
  const h = await undone(t);
  for (const m of [3, 8]) await h.see(m);
  assert.strictEqual((await h.see(13)).state, "stalled");
  assert.strictEqual((await h.notices()).length, 1);
  h.is(limited(14));
  assert.deepStrictEqual(await h.see(15), waits(14, 60));
  assert.deepStrictEqual([await h.see(61), h.wakes().length], [cut(1, 61, 61), 3]);
  assert.strictEqual((await h.see(66)).state, "late");
  assert.strictEqual((await h.see(70, 59)).state, "late");
  assert.strictEqual((await h.notices()).length, 1);
  assert.deepStrictEqual(await h.see(71), cut(2, 66, 61, "stalled"));
  assert.strictEqual((await h.notices()).length, 2);
});

test("the time a limit is lifted is read in its own zone, and one that cannot be right is no time", () => {
  for (const file of [SYNC, path.join(__dirname, "..", "skills", "hub", "templates", "sync.cjs")]) {
    const [, code] = /\n(const RESETS = [\s\S]*?\nfunction resetAt\([\s\S]*?\n}\n)/.exec(fs.readFileSync(file, "utf8")) || [], read = vm.runInNewContext(`${code}; resetAt`);
    const from = Date.parse("2026-12-29T09:44:19+09:00"), is = (text, want, since = from) => assert.strictEqual(read("You've hit your limit · " + text, since), want && Date.parse(want), text);
    is("resets Jan 2, 2027 at 11am (Asia/Seoul)", "2027-01-02T11:00:00+09:00");
    is("resets Jan 2 at 11am (Asia/Seoul)", "2027-01-02T11:00:00+09:00");
    is("resets 9am (Asia/Seoul)", "2026-12-30T09:00:00+09:00");
    is("resets 9:50am (Asia/Seoul)", "2026-12-29T09:50:00+09:00");
    is("resets 12am (Asia/Seoul)", "2026-12-30T00:00:00+09:00");
    is("resets 12pm (Asia/Seoul). Switch to another model", "2026-12-29T12:00:00+09:00");
    is("resets Mar 14 at 5am (America/New_York)", "2027-03-14T05:00:00-04:00", Date.parse("2027-03-13T20:00:00-05:00")); // the clocks change that night
    is("resets 6pm (Asia/Seoul)", "2026-12-29T18:00:00+09:00", Date.parse("2026-12-29T18:00:05+09:00")); // stopped as it was lifted: not tomorrow's
    is("resets 6pm (Asia/Seoul)", "2026-12-30T18:00:00+09:00", Date.parse("2026-12-29T18:06:00+09:00"));
    for (const text of ["resets Dec 28 at 3am (Asia/Seoul)", "resets Jan 2, 2026 at 11am (Asia/Seoul)", "resets 9am (Mars/Base)", "resets Foo 2 at 9am (Asia/Seoul)", "resets soon", ""]) is(text, undefined);
  }
});

test("things overdue together give one message that names them all, on the clock of the oldest; the page's things have a clock of their own once it is handled", { timeout: 120000 }, async t => {
  const state = { ...STATE, ...decision("Q1") };
  const h = await undone(t, IDLE, state);
  await h.see(3);
  h.page("answers", 1, 4, YES("Q1"));
  h.page("walk-feedback", 2, 5, ASK);
  await h.see(7, 45);
  assert.strictEqual(h.wakes().length, 1);
  await h.see(8);
  assert.strictEqual(h.wakes().length, 2);
  assert.match(h.wakes()[1], /: 1 worker message, the oldest since 2026-12-24T08:00:00\.000Z; a page answer since 2026-12-24T08:04:00\.000Z; a walkthrough request since 2026-12-24T08:05:00\.000Z\. /);
  assert.strictEqual(h.calls().filter(c => c.includes(" --subject Q1: page answer ")).length, 1, "the notice of the click itself stays as it was");
  h.write({ ...state, lastMsgId: "msg_1" });
  assert.deepStrictEqual([await h.see(12, 59), h.wakes().length], [late(1, 8, { since: isoAt(4), say: "Q1: page answer" }), 2]);
  assert.deepStrictEqual([await h.see(13), h.wakes().length], [late(2, 13, { since: isoAt(4), say: "Q1: page answer" }), 3]);
  fs.writeFileSync(path.join(h.dir, "walk-feedback", ID(3) + ".json"), "{");
  h.write(state);
  assert.strictEqual((await h.see(14)).say, "N1: pr-open", "a request that cannot be read hides no message");
});

test("a wake that Orca refused is tried again in the next cycle under the same request id, and counts once, from when it went through", { timeout: 120000 }, async t => {
  const h = await undone(t), ids = () => new Set(h.wakes().map(c => c.split(" ").pop()));
  h.orca("send", null);
  assert.deepStrictEqual(await h.see(3), late(0));
  await until("the refused wake to be tried again", () => h.wakes().length > 1);
  assert.strictEqual(ids().size, 1);
  h.orca("ps", null);
  await h.next();
  const tries = h.wakes().length;
  await h.next();
  assert.strictEqual(h.wakes().length, tries, "Orca cannot say whether the hub is still idle");
  h.is(IDLE);
  await h.next();
  h.write({ ...STATE, runtime: "claude-app" });
  await h.next();
  const last = h.wakes().length;
  await h.next();
  assert.strictEqual(h.wakes().length, last, "a hub that went on in the Claude app gets none that is left over");
  h.write(STATE);
  h.clock(at(4));
  h.is(IDLE);
  h.orca("send", {});
  assert.deepStrictEqual([await h.see(4), ids().size], [late(1, 4), 1]);
  assert.deepStrictEqual([await h.see(8, 59), ids().size], [late(1, 4), 1]);
  assert.deepStrictEqual([await h.see(9), ids().size], [late(2, 9), 2]);
});

test("a wake whose fate Orca does not know goes out under a new id, one it stored before counts, and an Orca without request ids gets it without one", { timeout: 120000 }, async t => {
  const h = await undone(t), sent = () => h.wakes().map(c => (/ --retry-request (\S+)$/.exec(c) || [])[1]);
  h.orca("send", null, "error: operation_unknown: Orca quit in between");
  assert.deepStrictEqual(await h.see(3), late(0));
  await until("the wake to go out under a new id", () => new Set(sent()).size > 1);
  assert.ok(!sent().includes(undefined));
  h.orca("send", null, "error: invalid_argument: unknown flag --retry-request");
  assert.deepStrictEqual(await h.see(4), late(0));
  await until("the wake to go out without an id", () => sent().includes(undefined));
  h.orca("send", null, "error: request_mismatch: another request had this id");
  assert.strictEqual((await h.see(5)).wakes.count, 1);
});

test("a wake that cannot be started at all is a refused one: the sync goes on, and tries it again", { timeout: 120000 }, async t => {
  const h = await undone(t);
  h.throws("hub: overdue");
  await h.to(3);
  await until("the wake to be tried", () => !h.running() || h.said().includes("hub: overdue: the hub could not be woken, trying again: spawn E2BIG"));
  assert.ok(h.running(), "the sync ended: " + h.said().slice(0, 300));
  assert.deepStrictEqual([await h.see(3), h.wakes().length], [late(0), 0]);
  h.throws(null);
  assert.deepStrictEqual([await h.see(4), h.wakes().length], [late(1, 4), 1]);
});

test("a sync that starts again neither repeats a wake nor starts the count over", { timeout: 120000 }, async t => {
  const h = await undone(t);
  assert.deepStrictEqual(await h.see(3), late(1, 3));
  await h.ended("SIGTERM");
  h.start();
  assert.deepStrictEqual([await h.see(7, 59), h.wakes().length], [late(1, 3), 1]);
  assert.deepStrictEqual([await h.see(8), h.wakes().length], [late(2, 8), 2]);
});

// ---- A hub that does not answer ----
test("an idle hub is stalled 5 minutes after the second wake and stays so through the later ones, until a turn; one that failed is no answer, one that ended well and left the thing makes it late", { timeout: 180000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  await h.see(8);
  assert.deepStrictEqual(await h.see(12, 59), late(2, 8));
  assert.deepStrictEqual(await h.see(13), stalled(2, 8));
  assert.deepStrictEqual([await h.see(17, 59), h.wakes().length], [stalled(2, 8), 2]);
  assert.deepStrictEqual([await h.see(18), h.wakes().length], [stalled(3, 18), 3], "the wakes go on, and one more is no answer");
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(18, 5) }, { updatedAt: at(19), toolName: "Bash" }));
  assert.strictEqual((await h.see(19)).state, "working");
  h.is(done(20, FAILED));
  assert.deepStrictEqual(await h.see(21), stalled(3, 18, ERR));
  h.is(done(21, { ...FAILED, programStatus: undefined, activity: { status: "failed" } }));
  assert.deepStrictEqual(await h.see(21), stalled(3, 18, ERR), "Orca can name the failure only there, some hours later");
  h.is(done(22));
  assert.deepStrictEqual(await h.see(23), late(3, 18));
  h.write(HANDLED);
  assert.strictEqual((await h.see(24)).state, "waiting", "nothing is overdue");
});

test("a hub that answers its wakes and leaves the thing stays late, also after a sync that starts again; once a later wake gets no answer for 5 minutes it is stalled", { timeout: 180000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  await h.see(8);
  h.is(done(9));
  await h.see(10);
  h.is(done(11, FAILED));
  await h.see(12);
  await h.ended("SIGTERM");
  h.start();
  assert.deepStrictEqual(await h.see(13), late(2, 8, ERR), "the turn after the second wake ended well, and a later one failed");
  assert.deepStrictEqual([await h.see(18), await h.see(22, 59)], [late(3, 18, ERR), late(3, 18, ERR)]);
  assert.deepStrictEqual([await h.see(23), h.wakes().length], [stalled(3, 18, { ...ERR, since: isoAt(9) }), 3], "and has not answered since that turn");
});

test("a hub that no wake can reach is stalled 13 minutes after the thing became its own, with the cause and no wake", { timeout: 180000 }, async t => {
  for (const [cause, session] of [[GONE, OTHER], [SILENT, silent(0)]]) {
    const h = await undone(t, session);
    await h.see(0);
    assert.deepStrictEqual([await h.see(12, 59), await h.see(13), h.wakes().length], [late(0, 0, cause), stalled(0, 0, cause), 0], cause.cause);
  }
  const h = await undone(t);
  await h.see(3);
  await h.see(8);
  h.is(silent(8));
  assert.deepStrictEqual([await h.see(20, 59), await h.see(21), h.wakes().length], [late(2, 8, SILENT), stalled(2, 8, SILENT), 2], "the second wake began a turn that gives no sign");
});

test("the 13 minutes count from the silence: a hub that thinks beside an old message, or whose session starts again, is late and gives no notification", { timeout: 180000 }, async t => {
  const h = await undone(t, TOOL(13), TITLED);
  assert.strictEqual((await h.see(14)).state, "working");
  h.is(silent(14));
  assert.deepStrictEqual([await h.see(17), await h.see(26, 59)], [late(0, 0, SILENT), late(0, 0, SILENT)]);
  h.is(OTHER);
  assert.deepStrictEqual(await h.see(26, 59), late(0, 0, GONE));
  h.is(TOOL(28));
  assert.strictEqual((await h.see(28)).state, "working");
  h.is(OTHER);
  assert.deepStrictEqual([await h.see(28), await h.see(40, 59), await h.notices()], [late(0, 0, GONE), late(0, 0, GONE), []], "listed in between");
  assert.deepStrictEqual(await h.see(41), stalled(0, 0, GONE));
  await until("the notification", h.tried);
});

// Orca empties the coordinator of a Run once its terminal is closed, and leaves it when only the session in the terminal ended.
test("a cycle whose run-show failed or held no Run says nothing new of the session, and one whose Run lost its coordinator says that the session is gone", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, TITLED);
  await h.see(3);
  await h.see(8);
  h.orca("run-show", null);
  await h.next();
  assert.deepStrictEqual(await h.see(13), stalled(2, 8));
  h.is(OTHER);
  assert.deepStrictEqual(await h.see(30), stalled(2, 8), "no one is gone by an old handle");
  h.orca("run-show", { result: {} });
  assert.deepStrictEqual([await h.see(31), await h.notices()], [null, []]);
  h.orca("run-show", coordinator(null));
  assert.deepStrictEqual([await h.see(32), await h.see(44, 59), await h.notices()], [late(2, 8, GONE), late(2, 8, GONE), []]);
  assert.deepStrictEqual(await h.see(45), stalled(2, 8, GONE));
  await until("the notification", h.tried);
  h.orca("run-show", null);
  await h.next();
  assert.deepStrictEqual(await h.see(45, 30), stalled(2, 8, GONE), "a cycle without an answer takes nothing back");
  h.is(agent("term_new", { state: "working", stateStartedAt: at(46) }, { updatedAt: at(46), paneKey: "tab:hub" }));
  h.orca("run-show", coordinator("term_new"));
  assert.strictEqual((await h.see(46)).state, "working", "another session took the hub");
});

test("a Run that names no coordinator says nothing where none was seen before, or while an agent is in the pane of the last one", { timeout: 120000 }, async t => {
  const never = hub(t);
  never.clock(at(60));
  never.orca("run-show", coordinator(null));
  never.orca("inbox", inbox(mail(1, 0)));
  never.orca("ps", worktrees(OTHER));
  assert.strictEqual(never.once().hubSession, null);
  const h = await undone(t, agent("term_hub", { state: "done", stateStartedAt: at(0) }, { paneKey: "tab:hub" }));
  await h.see(0);
  h.orca("run-show", coordinator(null));
  h.is(agent("term_new", { state: "done", stateStartedAt: at(1) }, { paneKey: "tab:hub" }));
  await h.next();
  assert.deepStrictEqual([await h.see(30), h.wakes().length], [null, 0], "that agent need not be the hub, and nobody would get the wake");
});

test("a hub that is stalled stays so when its silent turn fails, and as soon as the next one is silent, with one notification, until a turn that ended well", { timeout: 180000 }, async t => {
  for (const wake of [0, 1]) {
    const h = await undone(t, wake ? IDLE : silent(0), TITLED), m = 3 * wake;
    if (wake) await h.see(3);
    h.is(silent(m));
    assert.deepStrictEqual([await h.see(m + 12, 59), await h.see(m + 13)], [late(wake, 3, SILENT), stalled(wake, 3, SILENT)]);
    h.is(done(m + 14, FAILED));
    assert.deepStrictEqual(await h.see(m + 14), stalled(wake + 1, m + 14, ERR), wake + " wakes before");
    h.is(silent(m + 15));
    assert.strictEqual((await h.see(m + 17, 59)).state, "working");
    assert.deepStrictEqual(await h.see(m + 18), stalled(wake + 1, m + 14, SILENT));
    assert.strictEqual(h.tried(), 1);
    h.is(done(m + 18));
    assert.deepStrictEqual(await h.see(m + 18, 30), late(wake + 1, m + 14));
  }
});

test("a hub whose every wake Orca refuses is stalled 10 minutes after the first was due", { timeout: 180000 }, async t => {
  const h = await undone(t);
  h.orca("send", null);
  await h.see(3);
  assert.deepStrictEqual([await h.see(12, 59), await h.see(13)], [late(0), stalled(0)]);
  h.clock(at(14));
  await h.next();
  h.orca("send", {});
  assert.deepStrictEqual(await h.see(14), stalled(1, 14), "one that goes out is no answer");
});

test("a wake that goes out ends the refusals before it, and so does a hub with nothing overdue", { timeout: 180000 }, async t => {
  const h = await undone(t), send = async (m, answer) => { h.clock(at(m)); await h.next(); h.orca("send", answer); };
  h.orca("send", null);
  await h.see(3);
  await send(4, {});
  assert.deepStrictEqual([await h.see(4), await h.see(9), await h.see(13, 59)], [late(1, 4), late(2, 9), late(2, 9)]);
  assert.deepStrictEqual(await h.see(14), stalled(2, 9), "5 minutes after the second one that went out");
  const other = await undone(t);
  other.orca("send", null);
  await other.see(3);
  other.is(done(4, FAILED));
  other.write(HANDLED);
  assert.strictEqual((await other.see(5)).state, "waiting");
  other.orca("send", {});
  other.orca("inbox", inbox(mail(1, 0), mail(2, 20)));
  assert.strictEqual((await other.see(23)).state, "late", "the next message has a clock of its own");
});

test("a hub that worked off its things in a turn that failed is late first over the next one, and one more notification goes out once it is stalled; an inbox that a new sync cannot read ends nothing", { timeout: 180000 }, async t => {
  const h = await undone(t, silent(0), TITLED);
  await h.see(0);
  assert.strictEqual((await h.see(13)).state, "stalled");
  await until("the notification", h.tried);
  await h.notices(); // logged, before the second one can be
  await h.ended("SIGTERM");
  h.orca("inbox", null);
  h.start();
  await h.see(14);
  h.orca("inbox", inbox(mail(1, 0)));
  assert.deepStrictEqual([(await h.see(15)).state, h.tried()], ["stalled", 1], "the same stall");
  h.is(done(16, FAILED));
  h.write({ ...TITLED, lastMsgId: "msg_1" });
  assert.strictEqual((await h.see(17)).state, "waiting");
  h.orca("inbox", inbox(mail(1, 0), mail(2, 20)));
  assert.deepStrictEqual([(await h.see(23)).state, (await h.see(28)).state, (await h.see(32, 59)).state, h.tried()], ["late", "late", "late", 1]);
  assert.strictEqual((await h.see(33)).state, "stalled");
  await until("the second notification", () => h.tried() > 1);
  await h.see(34);
  assert.deepStrictEqual(await h.notices(), [notice("The hub does not answer. Look at its session: it goes on by itself once its connection is back."), notice(TYPE)]);
});

test("the 5 and the 13 minutes start again after a computer that slept, and not in a sync whose cycles go on; a hub that was stalled before stays so", { timeout: 180000 }, async t => {
  for (const [session, last, minutes, says, then] of [[silent(0), 4, 13, late(0, 0, SILENT), stalled(0, 0, SILENT)], [OTHER, 4, 13, late(0, 0, GONE), stalled(0, 0, GONE)], [IDLE, 8, 5, late(3, 480), stalled(3, 480)]]) {
    const h = await undone(t, session, TITLED), walk = async (from, to) => { for (let m = from; m < to; m += 2) await h.see(m); };
    await h.ended("SIGTERM");
    delete h.env.VERA_NAP_MS;
    h.start();
    await h.see(0);
    await h.see(2);
    await walk(3, last);
    await h.see(last);
    assert.deepStrictEqual(await h.see(480), says);
    await walk(481, 480 + minutes);
    assert.deepStrictEqual([await h.see(479 + minutes, 59), await h.notices()], [says, []]);
    assert.deepStrictEqual(await h.see(480 + minutes), then);
    await until("the notification", h.tried);
    for (const m of [960, 965]) assert.deepStrictEqual([(await h.see(m)).state, h.tried()], ["stalled", 1], "after one more sleep");
  }
});

// The arguments of the one notification: the script's own lines, then what it says and whose hub it is.
const notice = (text, title = "Night hours") => ["-e", "on run argv", "-e", "display notification (item 1 of argv) with title (item 2 of argv)", "-e", "end run", text, "Vera HUB · " + title];
const TYPE = 'The hub does not answer. Open its session and type "continue".';

test("a hub that turns stalled gives one notification, none while it is late or stays stalled, none again from a new sync, and one more only after a turn that ended well", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, TITLED);
  await h.see(3);
  await h.see(8);
  await h.see(12, 59);
  assert.deepStrictEqual(await h.notices(), []);
  await h.see(13);
  await until("the notification", h.tried);
  await h.ended("SIGTERM"); // at once: the next wake would keep what was forgotten here
  h.start();
  assert.strictEqual((await h.see(14)).state, "stalled");
  await h.see(18);
  h.is(done(19, FAILED));
  assert.strictEqual((await h.see(21)).state, "stalled");
  h.is(done(19));
  assert.strictEqual((await h.see(21)).state, "stalled", "the same turn, whose error Orca no longer names");
  assert.deepStrictEqual(await h.notices(), [notice(TYPE)]);
  h.is(done(22));
  await h.see(23);
  assert.strictEqual((await h.see(38)).state, "late");
  assert.strictEqual(h.tried(), 1);
  assert.strictEqual((await h.see(43)).state, "stalled");
  await until("the second notification", () => h.tried() > 1);
  await h.see(50);
  assert.deepStrictEqual(await h.notices(), [notice(TYPE), notice(TYPE)]);
});

test("the notification says what helps in the hub's language, and a title with quotes and a backslash reaches osascript as an argument", { timeout: 180000 }, async t => {
  const title = 'Night "quiet" \\ hours\' & (beep)';
  for (const [lang, session, text] of [
    ["en", OTHER, "The hub's session is closed. Open a new one and start the hub again."], [undefined, OTHER, "HUB 세션이 닫혔습니다. 새 세션을 열어 허브를 다시 시작해 주세요."],
    ["en", silent(0), "The hub does not answer. Look at its session: it goes on by itself once its connection is back."], ["ko", silent(0), "HUB가 응답하지 않습니다. 세션을 확인해 주세요. 연결이 돌아오면 스스로 이어서 진행합니다."],
    ["ko", IDLE, 'HUB가 응답하지 않습니다. 세션을 열어 "계속"이라고 입력해 주세요.']]) {
    const h = await undone(t, session, { ...STATE, title, lang });
    for (const m of [0, 3, 8, 13]) await h.see(m);
    await until("the notification", h.tried);
    assert.deepStrictEqual(await h.notices(), [notice(text, title)]);
  }
});

test("no notification goes out on another platform, at a prompt or a question, on the Claude app, from one cycle, or on what Orca said before", { timeout: 180000 }, async t => {
  const h = await undone(t, OTHER, HANDLED), agentWait = { source: "hook", since: at(1) };
  for (const [why, session, state, says] of [
    ["at a prompt", agent("term_hub", { state: "waiting", stateStartedAt: at(1) }, { agentWait }), STATE, "waiting"],
    ["at a question", done(1, { agentWait }), STATE, "waiting"], ["the Claude app", OTHER, { ...STATE, runtime: "claude-app" }, undefined], ["no Run", OTHER, { ...STATE, runId: "" }, undefined]]) {
    h.write(HANDLED);
    await h.next();
    h.is(session);
    await h.next();
    h.write(state);
    assert.deepStrictEqual([(await h.see(20))?.state, h.tried()], [says, 0], why);
  }
  h.clock(at(12));
  await h.next();
  h.write(STATE);
  h.is(OTHER);
  assert.strictEqual((await h.see(12)).state, "late");
  h.orca("inbox", null);
  await h.next();
  assert.deepStrictEqual([(await h.see(33)).state, h.tried()], ["stalled", 0], "the inbox cannot be read");
  await h.ended("SIGTERM");
  h.orca("inbox", inbox(mail(1, 0)));
  assert.deepStrictEqual([h.once().hubSession.state, h.tried()], ["stalled", 0], "--once");
  h.platform("linux");
  h.start();
  assert.deepStrictEqual([(await h.see(34)).state, h.tried()], ["stalled", 0], "on Linux");
  await h.ended("SIGTERM");
  h.platform(null);
  h.start();
  await until("the notification that was due all along", h.tried);
});

test("a notification that fails, or that cannot be started, is logged once and not tried again", { timeout: 180000 }, async t => {
  for (const [why, breaks, tries] of [["execution error: not allowed", h => h.fail("execution error: not allowed\n"), 1], ["spawn E2BIG", h => h.throws("osascript"), 0]]) {
    const h = await undone(t, OTHER, TITLED), logged = () => h.said().split("\n").filter(l => l.includes("the notification that the hub does not answer failed"));
    breaks(h);
    await h.see(0);
    h.clock(at(13));
    await until("the failure to be logged", () => !h.running() || logged().length);
    assert.ok(h.running(), "the sync ended: " + h.said().slice(0, 300));
    await h.see(14);
    await h.see(15);
    assert.deepStrictEqual([logged().length, logged()[0].includes(why), h.tried()], [1, true, tries], why);
  }
});

// A time as the hub writes it into state.js: local, to the minute.
const local = m => { const d = new Date(at(m)), two = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const looks = (m, why = "CI of #41") => ({ ...HANDLED, lookAgain: { at: local(m), why } });

test("a hub that wrote lookAgain is woken at that time, once, and not before, also when the field still stands after its turn", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, looks(10)), LOOK = { since: isoAt(10), say: "CI of #41" };
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(1, 10, LOOK), 1]);
  assert.match(h.wakes()[0], /: lookAgain in state\.js since 2026-12-24T08:10:00\.000Z\. /);
  h.is(done(11, { programStatus: { state: "error" }, lastAssistantMessage: "API Error: 529" }));
  assert.deepStrictEqual([await h.see(15), h.wakes().length], [late(2, 15, { ...LOOK, say: "CI of #41 · API Error: 529" }), 2], "a turn that ended in an error looked at nothing");
  h.is(done(16));
  assert.deepStrictEqual([await h.see(20), h.wakes().length], [{ state: "waiting", since: isoAt(16), say: "N1 is in review.", wakes: NO_WAKES }, 2]);
  h.is(done(30, { programStatus: { state: "error" } })); // a later turn that failed does not bring it back, nor does a new sync
  await h.ended("SIGTERM");
  h.start();
  assert.deepStrictEqual([(await h.see(60)).state, h.wakes().length], ["waiting", 2]);
  h.is(done(61));
  h.write(looks(70));
  assert.deepStrictEqual([await h.see(70), h.wakes().length], [late(1, 70, { since: isoAt(70), say: "CI of #41" }), 3], "the next time it writes");
});

test("a lookAgain gets its wake at its time beside an older message too, and the next one is on the clock again", { timeout: 120000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  await h.see(8);
  h.write({ ...looks(10), lastMsgId: "" });
  assert.deepStrictEqual([await h.see(9, 59), h.wakes().length], [late(2, 8), 2]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(3, 10), 3]);
  assert.match(h.wakes()[2], /: 1 worker message, the oldest since 2026-12-24T08:00:00\.000Z; lookAgain in state\.js since 2026-12-24T08:10:00\.000Z\. /);
  assert.deepStrictEqual([await h.see(29, 59), h.wakes().length], [stalled(3, 10), 3]);
  assert.deepStrictEqual([await h.see(30), h.wakes().length], [stalled(4, 30), 4]);
});

test("where no wake can go out, a lookAgain makes the hub late 3 minutes after its time", { timeout: 120000 }, async t => {
  const h = await undone(t, OTHER, looks(10)), LOOK = { since: isoAt(10), say: "CI of #41" };
  assert.strictEqual(await h.see(12, 59), null);
  assert.deepStrictEqual(await h.see(13), late(0, 0, { ...LOOK, ...GONE }), "its session is gone");
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(9) }, { updatedAt: at(9) }));
  h.write(looks(20));
  assert.deepStrictEqual([(await h.see(22, 59)).state, await h.see(23), h.wakes().length], ["working", late(0, 0, { ...LOOK, ...SILENT, since: isoAt(20) }), 0], "no sign of it for long");
});

test("a walkthrough request is over once the hub took a turn after its wake, as it may wait for a worker's answer; the next message has its own 3 minutes", { timeout: 120000 }, async t => {
  const h = await undone(t, IDLE, HANDLED), WALK = { say: "N1-w1: walkthrough feedback" };
  h.page("walk-feedback", 1, 0, ASK);
  assert.deepStrictEqual([await h.see(3), h.wakes().length], [late(1, 3, WALK), 1]);
  h.is(done(4, { programStatus: { state: "error" }, lastAssistantMessage: null }));
  assert.deepStrictEqual([await h.see(8), h.wakes().length], [late(2, 8, WALK), 2], "a turn that ended in an error passed nothing on");
  h.is(done(9));
  assert.deepStrictEqual([await h.see(18), h.wakes().length], [{ state: "waiting", since: isoAt(9), say: "N1 is in review.", wakes: NO_WAKES }, 2]);
  h.orca("inbox", inbox(mail(1, 0), mail(2, 39)));
  assert.deepStrictEqual([(await h.see(41, 59)).state, h.wakes().length], ["waiting", 2]);
  assert.deepStrictEqual([await h.see(42), h.wakes().length], [late(1, 42, { since: isoAt(39), say: "N2: pr-open" }), 3]);
});

test("a lookAgain that cannot be read as a time is ignored, and one without a reason is named by its field", { timeout: 120000 }, async t => {
  const h = await undone(t, IDLE, HANDLED);
  let m = 10;
  for (const lookAgain of ["2026-12-24 08:00", null, { why: "CI" }, { at: "soon" }, { at: "08:10" }, { at: 5 }, { at: "2026-13-24 25:61" }]) {
    h.write({ ...HANDLED, lookAgain });
    assert.deepStrictEqual([(await h.see(m++)).state, h.wakes().length], ["waiting", 0], JSON.stringify(lookAgain));
  }
  h.clock(at(m));
  h.write({ ...HANDLED, lookAgain: { at: local(5) } });
  assert.deepStrictEqual(await h.see(m), late(1, m, { since: isoAt(5), say: "lookAgain" }));
});

// ---- A place that stays free while an item waits ----
// Two places, a worker on N1, and N2 behind it in its lane: one place is free. n1, n2, o: other fields of the two items and of the state.
const job = (id, status, o) => ({ id, status, base: "main", ...o }), lane = (...items) => ({ countsAsPr: true, items });
const plan = (n1, n2, o) => ({ ...HANDLED, lang: "en", workerCap: 2, workers: [{ item: "N1", tone: "active" }], lanes: [lane(job("N1", "active", n1), job("N2", "todo", { title: "Reason", ext: "Reason: after N1", ...n2 }))], ...o });
const ROOM = { say: "There is room for 1 more worker, and N2 waits" }, names = h => (/ while your session is idle: (.*?)\. This is a local notice /.exec(h.wakes().at(-1)) || [])[1];

test("a place that stays free for 10 minutes while an item waits wakes the hub, with the number and the ids alone; after a good turn no more, until what it waits for is ready or merged", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, plan());
  await h.see(0);
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(1, 10, ROOM), 1]);
  assert.strictEqual(names(h), "1 free place for N2 since 2026-12-24T08:00:00.000Z");
  assert.doesNotMatch(h.wakes()[0], /Reason/);
  assert.deepStrictEqual([await h.see(15), h.wakes().length], [late(2, 15, ROOM), 2], "no turn yet: as for anything else");
  h.is(done(16));
  for (const [m, status, o] of [[17, "active"], [60, "review"], [100, "review", { workerCap: 1 }], [140, "review"], [300, "pr"]]) {
    h.write(plan({ status }, {}, o));
    await h.see(m);
    assert.deepStrictEqual([(await h.see(m + 11)).state, h.wakes().length], ["waiting", 2], m + " minutes: " + status);
  }
  let count = 2;
  for (const [m, status] of [[320, "ready"], [340, "merged"]]) {
    h.write(plan({ status }));
    await h.see(m);
    assert.deepStrictEqual([(await h.see(m + 9, 59)).state, h.wakes().length], ["waiting", count], status);
    assert.deepStrictEqual([await h.see(m + 10), h.wakes().length], [late(1, m + 10, { ...ROOM, since: isoAt(m) }), ++count], status);
    h.is(done(m + 11));
  }
});

test("the 10 minutes start again when another item waits or the place was taken, and neither when a status moves nor with a new sync", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, HANDLED);
  await h.see(0);
  h.write(plan()); // now the clock is all that this cycle has to write into wakes.json
  await h.see(0);
  h.write(plan({ status: "review" }));
  await h.see(4);
  await h.ended("SIGTERM");
  h.start();
  assert.deepStrictEqual([(await h.see(9, 59)).state, await h.see(10), h.wakes().length], ["waiting", late(1, 10, ROOM), 1]);
  const ko = (...ids) => plan({}, {}, { lang: "ko", workerCap: 3, lanes: ids.map(id => lane(job(id, "todo"))) }), other = await undone(t, IDLE, ko("N7"));
  await other.see(0);
  other.write({ ...ko("N7"), workerCap: 1 });
  await other.see(3);
  other.write(ko("N7"));
  await other.see(4);
  assert.deepStrictEqual([(await other.see(13, 59)).state, other.wakes().length], ["waiting", 0], "taken in between");
  other.write(ko("N9", "N7"));
  await other.see(13, 59);
  other.write(ko("N7", "N9"));
  assert.deepStrictEqual([(await other.see(23, 58)).state, other.wakes().length], ["waiting", 0], "another item");
  assert.deepStrictEqual([await other.see(23, 59), names(other)], [{ ...late(1, 0), since: isoAt(13, 59), say: "동시 작업에 여유가 2자리 있고 N7, N9가 기다립니다", wakes: { count: 1, at: isoAt(23, 59) } }, "2 free places for N7, N9 since 2026-12-24T08:13:59.000Z"]);
  other.is(done(24));
  other.write(ko("N9", "N7", "N8"));
  await other.see(25);
  assert.strictEqual((await other.see(35)).say, "동시 작업에 여유가 2자리 있고 N9, N7, N8이 기다립니다");
});

const more = (...items) => ({ lanes: [...plan().lanes, lane(...items)] }), open = o => ({ decisions: [{ status: "open", ...o }] });
const lasting = h => { // [state, wakes sent] after 10 minutes of each state it is given
  let m = 0;
  return async (state, session = done(m)) => {
    h.is(session);
    h.write(state);
    await h.see(m);
    return [(await h.see(m += 10))?.state, h.wakes().length];
  };
};
test("no wake for a place that is not free, for an item that cannot start, or while the hub may not be woken", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, HANDLED), lasts = lasting(h);
  const found = [{ result: { workers: [{ dispatchId: "ctx_3", taskId: "task_3", state: "running" }] } }, { result: { tasks: [{ id: "task_3", title: "N3: Quiet hours" }] } }];
  for (const [k, name] of ["worker-list", "task-list"].entries()) h.orca(name, found[k]);
  assert.deepStrictEqual(await lasts(plan({}, {}, more(job("N3", "todo"))), IDLE), ["waiting", 0], "a worker the sync found takes the place");
  h.orca("worker-list", {});
  for (const [why, state, session, says = "waiting"] of [
    ["no place is free", plan({}, {}, { workerCap: 1 })], ["no cap", plan({}, {}, { workerCap: undefined })],
    ["an item that is just being started takes the place", plan({}, {}, more(job("N3", "active")))],
    ["the plan is open", plan({}, {}, open({ id: "PLAN" }))], ["an open decision names it", plan({}, {}, open({ id: "Q1", items: ["N2"] }))],
    ["as many items as places wait for the developer", plan({}, {}, more(job("N3", "walk", { walkthrough: "N3-w1" }), job("N4", "ready", { head: "0a1b2c3" })))],
    ["one of them on hold, at high", plan({}, {}, { autonomy: "high", ...more(job("N3", "walk", { hold: "Wait" }), job("N4", "ready", { hold: "Wait" })) })],
    ["one of them before its commit", plan({}, {}, { autonomy: "very-low", ...more(job("N3", "walk", { walkthrough: "N3-w1" })), ...open({ id: "CODE-N1" }) })],
    ["on hold", plan({}, { hold: "Wait" })], ["parked", plan({}, {}, { lanes: [lane(job("N1", "active")), { countsAsPr: false, items: [job("N2", "todo")] }] })],
    ["the Claude app", plan({}, {}, { runtime: "claude-app" }), IDLE, null], ["at a question", plan(), done(-5, { agentWait: { source: "hook", since: at(0) } })],
    ["in a turn", plan(), agent("term_hub", { state: "working", stateStartedAt: at(1) }, { updatedAt: at(9999) }), "working"]
  ]) assert.deepStrictEqual(await lasts(state, session || IDLE), [says ?? undefined, 0], why); // one clock for all: a wrong wake only comes sooner
});

test("a worker that reported, another owner's item and what the hub approves itself hold no wake back, and a closed hub gets none", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, HANDLED), lasts = lasting(h);
  let count = 0; // of the wakes; the item is another one each time, so the clock starts anew
  for (const [why, o] of [["nothing else", {}], ["at high the hub approves both itself", { autonomy: "high", ...more(job("N3", "walk"), job("N4", "ready")) }], ["a worker that reported takes no place", { workerCap: 1, workers: [{ item: "N1", tone: "support" }] }],
    ["nor does another owner's item", { lanes: [...plan().lanes, { countsAsPr: false, items: [job("N3", "active")] }] }], ["a decision about another item", open({ id: "Q1", items: ["N1"] })],
    ["an answered decision about it", { decisions: [{ id: "Q1", status: "answered", items: [..."012345678"].map(n => "W" + n) }] }]]) {
    assert.deepStrictEqual(await lasts(plan({}, { id: "W" + count }, o)), ["late", ++count], why);
  }
  h.write(plan({}, { id: "W9" }));
  await h.see(80);
  h.write(plan({}, { id: "W9" }, { closed: true }));
  await h.to(90);
  await h.ended();
  assert.strictEqual(h.wakes().length, count, "closed");
});

test("a free place and an unhandled message go into one wake", { timeout: 120000 }, async t => {
  const h = await undone(t, IDLE, plan());
  h.orca("inbox", inbox(mail(1, 0), mail(2, 7)));
  await h.see(0);
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length, names(h)], [late(1, 10, ROOM), 1, "1 free place for N2 since 2026-12-24T08:00:00.000Z; 1 worker message, the oldest since 2026-12-24T08:07:00.000Z"]);
});

test("a decision that opens or is answered asks for nothing anew, and an item that was started and put back into todo does", { timeout: 180000 }, async t => {
  const both = (n2, o) => plan({}, {}, { lanes: [...plan({}, n2).lanes, lane(job("N3", "todo"))], ...o }), q = open({ id: "Q1", items: ["N3"] }), h = await undone(t, IDLE, both({}, q));
  await h.see(0);
  await h.see(10);
  assert.strictEqual(names(h), "1 free place for N2 since 2026-12-24T08:00:00.000Z", "without the item that waits for an answer");
  h.is(done(11));
  for (const [m, n2, o] of [[12, {}], [24, {}, q], [36, { status: "active" }]]) {
    h.write(both(n2, o));
    await h.see(m);
    assert.deepStrictEqual([(await h.see(m + 11)).state, h.wakes().length], ["waiting", 1], m + " minutes");
  }
  h.write(both({}));
  await h.see(48);
  assert.deepStrictEqual([(await h.see(57, 59)).state, h.wakes().length], ["waiting", 1]);
  await h.see(58);
  assert.deepStrictEqual([h.wakes().length, names(h)], [2, "1 free place for N2, N3 since 2026-12-24T08:48:00.000Z"]);
});

test("a free place changes no clock of what was due before it, and a closed session is stalled 10 minutes after the place was due", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, plan()), gone = await undone(t, OTHER, plan());
  h.orca("inbox", inbox(mail(1, 0), mail(2, 1)));
  for (const [m, state, count] of [[0, "waiting", 0], [4, "late", 1], [9, "late", 2], [10, "late", 2], [14, "stalled", 2], [19, "stalled", 3]]) {
    const now = await h.see(m);
    assert.deepStrictEqual([now.state, now.wakes.count, h.wakes().length, m ? now.say : "N2: pr-open"], [state, count, count, "N2: pr-open"], m + " minutes");
  }
  assert.strictEqual(names(h), "1 worker message, the oldest since 2026-12-24T08:01:00.000Z; 1 free place for N2 since 2026-12-24T08:00:00.000Z");
  const states = [];
  for (const m of [0, 10, 19, 20]) states.push(((await gone.see(m)) || {}).state);
  assert.deepStrictEqual(states, [undefined, "late", "late", "stalled"]);
});

test("statecheck.cjs names an item that a free place could take and that has no ext, and refuses nothing for it", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canary-free-place-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const warns = (s, runId) => {
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ decisions: [], log: [], ...s, runId })};\n`);
    const [first, ...more] = execFileSync(process.execPath, [path.join(HUB, "scripts", "statecheck.cjs"), dir, "--resume"], { encoding: "utf8" }).trim().split("\n");
    assert.match(first, /^ok: /);
    return more;
  };
  const N2 = "warn: N2: it is in todo with an empty ext while a place under workerCap is free: start it, or write what it waits for", WAITS = N2.replace("start it, or ", "");
  for (const [why, state, expected] of [["empty", plan({}, { ext: "" }), [N2]], ["missing", plan({}, { ext: undefined }), [N2]], ["spaces", plan({}, { ext: " " }), [N2]], ["a reason", plan(), []],
    ["no place is free", plan({}, { ext: "" }, { workerCap: 1 }), []], ["no cap", plan({}, { ext: "" }, { workerCap: undefined }), []], ["closed", plan({}, { ext: "" }, { closed: true }), []], ["no lanes", plan({}, {}, { lanes: [] }), []],
    ["behind another item in todo", plan({ status: "todo", ext: "Now" }, { ext: "" }, { workers: [] }), []],
    ["the plan is open", plan({ status: "review" }, { ext: "" }, { workers: [], ...open({ id: "PLAN" }) }), [WAITS]], ["an open decision names it", plan({}, { ext: "" }, open({ id: "Q1", items: ["N2"] })), [WAITS]]]) assert.deepStrictEqual(warns(state, why), expected, why); // each a run of its own, which no saved copy is compared with
});

test("the instructions tell the hub what to do with the wake, when to write lookAgain, and what hubSession says", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "..", "canary", "skills", "hub", f), "utf8");
  const skill = read("SKILL.md").split("\n");
  const row = skill.find(l => l.startsWith('| "hub: overdue" |')) || "";
  for (const part of [/sync\.cjs/, /never an `askId`, no reply/, /`lastMsgId`/, /`sync\.cjs --feedback`/, /remove `lookAgain`, or write the next time/, /a free place, start what can start by step 6 of \[references\/start\.md\]\(references\/start\.md\) and write the `ext` of each of the others again/]) assert.match(row, part);
  assert.match(skill.find(l => l.startsWith("- ") && l.includes("`lookAgain: { at, why }`")) || "", /sends you no message.*as `updatedAt` is written.*On Orca/);
  assert.ok(skill.some(l => /^\| `wakes\.json` \| `sync\.cjs`/.test(l)), "the file is in the hub folder table");
  assert.match(read("templates/state.js"), /\/\/ lookAgain: \{ at: "2026-11-09 17:40", why: ".+" \}/);
  const page = read("references/dashboard.md");
  for (const word of ["`hubSession`", "`working`", "`waiting`", "`late`", "`stalled`", "`lookAgain`"]) assert.ok(page.includes(word), word);
  const sync = read("templates/sync.cjs");
  assert.match(sync, /state\.js has a hubSession of its own: the hub's session id on the Claude app/);
  assert.match(sync, /cause: "gone" \| "silent" \| "limit" \| "prompt" \(optional\),\n\s+until: [^\n]*prompt: "permission" \| "question" /, "the shape of hubSession");
  assert.match(sync, /In waiting, "prompt" says that the session stands at a prompt/);
  assert.match(page, /or you are at a prompt \(cause `prompt`\)/);
  assert.doesNotMatch(page + sync, /nothing writes it yet/);
  assert.match(page, /`late`: something of yours is overdue \([^)]*a place under `workerCap` that stayed free for 10 minutes while an item waits, or, for as long, a close not finished after the last merge/);
  assert.match(page, /^An owed stage review makes you `late` after 10 minutes too\.$/m);
  for (const [text, when] of [[page, /13 minutes after the thing became yours \(20 for what has 10 minutes\) and your session closed or fell silent/], [sync, /13 since the\n\s+thing became its own \(10 since a thing that has 10 minutes was due\) and the silence began/]]) assert.match(text, when);
  assert.match(read("scripts/statecheck.cjs"), /It warns about:\n(?:\/\/ [^\n]*\n)*?\/\/   - an item in todo with an empty ext that a free place could take/);
  assert.match(skill.join("\n"), /`sync\.cjs` shows no notification of its own, except when you do not answer: /);
});

test("a wake that takes longer than a cycle is not sent again meanwhile, and without a coordinator's name nobody is late", { timeout: 120000 }, async t => {
  const h = await undone(t);
  h.slow("send");
  await h.see(3);
  assert.strictEqual(h.wakes().length, 1);
  const none = hub(t);
  none.clock(at(9));
  none.orca("run-show", null);
  none.orca("ps", worktrees(IDLE));
  none.orca("inbox", inbox(mail(1, 0)));
  assert.strictEqual(none.once().hubSession, null, "the sync could not ask yet who the hub is");
});

// ---- A close that did not finish ----
// Every PR item is merged and the hub is not closed: it closes itself, and nobody asked it to, so a session that ends in the middle leaves the rest undone.
const closing = o => ({ ...HANDLED, lang: "en", workerCap: 2, workers: [{ item: "N1", tone: "done" }, { item: "N2", tone: "support" }], lanes: [lane(job("N1", "merged"), job("N2", "merged"))], ...o });
const UNCLOSED = { say: "The close is not finished" };

test("a hub that is not closed 10 minutes after its last item merged is woken for the close, once a turn that ended well followed no more, and one that is closed is not", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, closing());
  await h.see(0);
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(1, 10, UNCLOSED), 1]);
  assert.strictEqual(names(h), 'the close of this hub, whose every item is merged (finish it as references/cleanup.md, "Closing the hub", says), since 2026-12-24T08:00:00.000Z');
  assert.deepStrictEqual([await h.see(15), h.wakes().length], [late(2, 15, UNCLOSED), 2], "no turn yet: as for anything else");
  h.is(done(16));
  await h.next();
  assert.deepStrictEqual([(await h.see(60)).state, h.wakes().length], ["waiting", 2], "it took a turn after the wake: it may wait for the developer");
  const ko = await undone(t, IDLE, closing({ lang: "ko" }));
  await ko.see(0);
  assert.strictEqual((await ko.see(10)).say, "마무리가 끝나지 않았습니다");
  const shut = await undone(t, IDLE, closing());
  await shut.see(5);
  shut.write(closing({ closed: true }));
  await shut.to(60); // apply the closed state and the new time between the same two cycles
  await shut.ended();
  assert.strictEqual(shut.wakes().length, 0, "closed");
});

test("a close is not overdue while an item is open, a worker is at work, a decision waits for the developer, or there is no PR item, and its 10 minutes start once none of these holds", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, closing());
  let m = 0;
  for (const [why, o] of [["an item is open", { lanes: [lane(job("N1", "merged"), job("N2", "ready"))] }], ["a worker is at work", { workers: [{ item: "P1", tone: "active" }] }], ["a decision is open", decision("Q1")], ["no PR item", { lanes: [{ countsAsPr: false, items: [job("P1", "merged")] }] }]]) {
    h.write(closing(o));
    await h.see(m);
    assert.deepStrictEqual([(await h.see(m += 30)).state, h.wakes().length], ["waiting", 0], why);
  }
  h.write(closing({ workers: [{ item: "N2", tone: "active" }] })); // a row the hub left as it was: the work of a merged item is over
  await h.see(m);
  assert.deepStrictEqual([(await h.see(m + 9, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(m + 10), h.wakes().length], [late(1, m + 10, { ...UNCLOSED, since: isoAt(m) }), 1]);
});

test("a hub whose session is closed before its close finished is named as gone and then stalled, also when that session had answered a wake", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, closing());
  await h.see(0);
  h.is();
  await h.see(1);
  assert.deepStrictEqual(await h.see(10), late(0, 0, { ...UNCLOSED, ...GONE }));
  assert.deepStrictEqual([await h.see(20), h.wakes().length], [stalled(0, 0, { ...UNCLOSED, ...GONE }), 0], "nobody is there to wake");
  const closed = await undone(t, IDLE, closing()); // the terminal closed, and not only the session in it
  await closed.see(0);
  closed.is();
  closed.orca("run-show", coordinator(null));
  await closed.see(1);
  assert.deepStrictEqual([await closed.see(10), await closed.see(20), closed.wakes().length], [late(0, 0, { ...UNCLOSED, ...GONE }), stalled(0, 0, { ...UNCLOSED, ...GONE }), 0]);
  const answered = await undone(t, IDLE, closing());
  await answered.see(0);
  await answered.see(10);
  answered.is(done(11));
  assert.strictEqual((await answered.see(12)).state, "waiting");
  answered.is();
  await answered.see(13);
  const { state, say, cause } = await answered.see(26);
  assert.deepStrictEqual([state, say, cause, answered.wakes().length], ["stalled", UNCLOSED.say, "gone", 1]);
  // Another session takes the hub: what the one before answered says nothing of this one. Once it took a turn after a wake of its own, it is asked no more.
  answered.orca("run-show", coordinator("term_two"));
  const two = m => ({ ...done(m), address: "term_two" });
  answered.is(two(27));
  await answered.see(28);
  const taken = await answered.see(29);
  assert.deepStrictEqual([taken.state, taken.say, answered.wakes().length], ["late", UNCLOSED.say, 2]);
  answered.is(two(30));
  await answered.next();
  assert.deepStrictEqual([(await answered.see(90)).state, answered.wakes().length], ["waiting", 2]);
});

test("a hub that waits for the developer's decisions at its close is neither woken nor stalled for that, and an answer or a message wakes it all the same", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, closing({ closing: { left: 3 } }));
  await h.see(0);
  assert.deepStrictEqual([(await h.see(10)).state, (await h.see(90)).state, h.wakes().length, h.tried(), h.running()], ["waiting", "waiting", 0, 0, true], "nobody is told, and the sync goes on");
  h.page("answers", 1, 90, YES("Q1"));
  h.write(closing({ closing: { left: 3 }, ...decision("Q1") }));
  assert.deepStrictEqual([(await h.see(94)).state, h.wakes().length], ["late", 1], "an answer from a page");
  const mailed = await undone(t, IDLE, closing({ closing: { left: 3 }, lastMsgId: "" }));
  assert.deepStrictEqual([(await mailed.see(4)).state, mailed.wakes().length], ["late", 1], "a worker's message");
  // The answer came, and the hub ended before it closed.
  const cut = await undone(t, IDLE, closing({ closing: { left: 0 } }));
  await cut.see(0);
  assert.deepStrictEqual([await cut.see(10), cut.wakes().length], [late(1, 10, UNCLOSED), 1]);
});

test("a hub whose new session did not take its hand-over waits for the developer, and is woken to close 3 minutes after that session took it all the same", { timeout: 180000 }, async t => {
  const failed = { closing: { left: 0, then: "go-on", session: "failed", line: "/vera-canary:hub f-next", why: "It stands at a sign-in." } }, h = await undone(t, IDLE, closing(failed)), mark = path.join(h.dir, "handover.taken");
  await h.see(0);
  assert.deepStrictEqual([(await h.see(60)).state, h.wakes().length], ["waiting", 0], "nobody took it");
  fs.writeFileSync(mark, "{}\n");
  fs.utimesSync(mark, at(60) / 1000, at(60) / 1000);
  assert.deepStrictEqual([(await h.see(62, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(63), h.wakes().length], [late(1, 63, { ...UNCLOSED, since: isoAt(60) }), 1]);
  assert.match(names(h), /^the hand-over of this hub, which a new session took \(close as references\/cleanup\.md, "It did not take it", says\),/);
  const left = await undone(t, OTHER, closing(failed)); // nobody is there to take the developer's word on it
  await left.see(0);
  assert.deepStrictEqual(await left.see(3), late(0, 0, { ...GONE, ...UNCLOSED, since: isoAt(0) }));
});

// Nobody else would take the answer the developer gives then. It counts from the time the session went, and no wake can reach it.
test("a hub that waits at its close and whose session is gone is late and then stalled for that, and for nothing once the session is there again", { timeout: 180000 }, async t => {
  const waits = closing({ closing: { left: 3 } }), h = await undone(t, IDLE, waits), gone = since => ({ ...GONE, say: "The close is not finished", since: isoAt(since) });
  await h.see(0);
  assert.deepStrictEqual([(await h.see(30)).state, h.wakes().length], ["waiting", 0]);
  h.is(OTHER);
  await h.see(31);
  assert.deepStrictEqual([await h.see(34), await h.see(43, 59), await h.notices()], [late(0, 0, gone(31)), late(0, 0, gone(31)), []]);
  assert.deepStrictEqual([await h.see(44), h.wakes().length], [stalled(0, 0, gone(31)), 0]);
  h.is({ ...done(45), paneKey: "tab:hub" });
  assert.deepStrictEqual([(await h.see(45)).state, (await h.see(90)).state, h.wakes().length], ["waiting", "waiting", 0], "the session is there again, and is not woken for it");
  // An answer that comes meanwhile starts no clock of its own: the developer reads the same as before it. This time the tab stays, and with it the row of the session, without an address.
  h.is({ ...done(45), paneKey: "tab:hub", address: undefined });
  await h.see(91);
  h.page("answers", 1, 100, YES("Q1"));
  h.write({ ...waits, ...decision("Q1") });
  assert.deepStrictEqual(await h.see(104), stalled(0, 0, gone(91)));
});

// ---- A stage review that is owed ----
// More PR items are planned through the hub than its planLimit, or a STAGE-REVIEW marks a review that was cut off (references/staging.md, "Stage review"). Every place is
// taken, so that no free one wakes the hub first: N1 is at work, and the others wait.
const MARK = { id: "STAGE-REVIEW", status: "watching", cut: "CUT-1", text: "N3 splits in two" };
const staged = (n, o) => ({ ...HANDLED, lang: "en", workerCap: 1, planLimit: 3, workers: [{ item: "N1", tone: "active" }], lanes: [lane(job("N1", "active"), ...Array.from({ length: n - 1 }, (_, k) => job("N" + (k + 2), "todo", { ext: "after N1" })))], ...o });
const OVER = { say: "A stage review is owed" };

test("a hub that sits idle on a plan over its limit, or on a review that was cut off, is woken after 10 minutes, and once a turn that ended well followed, only for another count or mark", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, staged(4));
  await h.see(0);
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 0]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(1, 10, OVER), 1]);
  assert.strictEqual(names(h), 'a stage review that is owed (do it as references/staging.md, "Stage review", says, from what the plan: part of scripts/startcheck.cjs names) since 2026-12-24T08:00:00.000Z');
  h.is(done(11));
  await h.next();
  assert.deepStrictEqual([(await h.see(60)).state, h.wakes().length], ["waiting", 1], "it took a turn after the wake");
  // The review began and was cut off: the mark is what it left.
  h.write(staged(4, { decisions: [MARK] }));
  await h.see(60);
  assert.deepStrictEqual([(await h.see(69, 59)).state, h.wakes().length], ["waiting", 1]);
  assert.deepStrictEqual([await h.see(70), h.wakes().length], [late(1, 70, { ...OVER, since: isoAt(60) }), 2]);
  h.is(done(71));
  // One item more is another plan. A mark alone counts too, whatever the count. The review is the hub's own work, so another to-do of the developer, such as a merge, does not hold it.
  let count = 2;
  for (const [m, state] of [[80, staged(5)], [100, staged(2, { decisions: [{ ...MARK, cut: undefined }] })], [120, staged(4, { ask: "Approve the merge of N1", ...decision("Q1") })]]) {
    h.write(state);
    await h.see(m);
    assert.deepStrictEqual([await h.see(m + 10), h.wakes().length], [late(1, m + 10, { ...OVER, since: isoAt(m) }), ++count], m + " minutes");
    h.is(done(m + 11));
  }
  const ko = await undone(t, IDLE, staged(4, { lang: "ko" }));
  await ko.see(0);
  assert.strictEqual((await ko.see(10)).say, "스테이지 검토가 남아 있습니다");
});

test("no review is owed inside the limit, with no planLimit, while its record or the plan waits for the developer, or with no item left to start; a parked item that had a worker counts", { timeout: 180000 }, async t => {
  const h = await undone(t, IDLE, staged(3)), parked = (...workers) => ({ lanes: [...staged(3).lanes, { countsAsPr: false, items: [job("P1", "todo")] }], workers: [{ item: "N1", tone: "active" }, ...workers] });
  const cut = status => ({ id: "CUT-1", status, text: "Go on up to 20?", options: ["Yes", "No"], items: [] });
  let m = 0;
  for (const [why, state] of [["inside the limit", staged(3)], ["a hub of an older version", staged(9, { planLimit: undefined })], ["its record is open", staged(4, { decisions: [MARK, cut("open")] })],
    ["the plan is open", staged(4, { decisions: [{ id: "PLAN", status: "open", text: "Start?", options: ["Approve"], items: [] }] })],
    ["no item is left to start", staged(4, { lanes: [lane(job("N1", "active"), ...["N2", "N3", "N4"].map(id => job(id, "review")))] })], ["another owner's item", staged(3, parked())]]) {
    h.write(state);
    await h.see(m);
    assert.deepStrictEqual([(await h.see(m += 30)).state, h.wakes().length], ["waiting", 0], why);
  }
  h.write(staged(3, parked({ item: "P1", tone: "done" })));
  await h.see(m);
  assert.deepStrictEqual([await h.see(m + 10), h.wakes().length], [late(1, m + 10, { ...OVER, since: isoAt(m) }), 1], "a parked item that had a worker passed through");
  // The count is the one of the scripts, which decide what is owed.
  const { counts } = require(path.join(HUB, "scripts", "stageplan.cjs"));
  for (const [state, n] of [[staged(4), 4], [staged(3, parked()), 3], [staged(3, parked({ item: "P1", tone: "done" })), 4]]) assert.strictEqual(counts(state).planned.size, n);
});
