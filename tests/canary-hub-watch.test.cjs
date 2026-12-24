"use strict";
// The Canary experiment hub-watch: on every cycle the packaged sync.cjs records in live.js, as hubSession, whether the
// hub's own session works or waits, and wakes it when something of the hub's stays undone while that session is idle: at the
// set times, once each, with one message. It edits no state.js, and sends nothing while the hub is at work or has nothing overdue.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until } = require("./helpers.cjs");

const SYNC = path.join(__dirname, "..", "canary", "skills", "hub", "templates", "sync.cjs");
const STATE = { v: 2, runId: "run_1", lanes: [], workers: [] };
const min = m => Date.UTC(2026, 11, 24, 8, m); // 08:0m
const NO_WAKES = { count: 0, at: null };

// An agent as `orca worktree ps --agent-wait --json` lists it: `main` is its own turn, the rest is its row in Orca.
const agent = (address, main, o = {}) => ({ address, state: main ? main.state : "done", stateStartedAt: min(1), updatedAt: min(9), lastAssistantMessage: null, toolName: null, toolInput: null, agentWait: null, ...(main ? { mainAgent: main } : {}), ...o });
const worktrees = (...agents) => ({ result: { worktrees: [{ path: "/w/none" }, { path: "/w/hub", agents }] } });
const coordinator = handle => ({ result: { run: { id: "run_1", coordinator_handle: handle } } });

// A hub folder with the preview's sync.cjs, and an `orca` that answers a subcommand with what orca(name, answer) set, `{}`
// when nothing did, or the error `why` for null. calls(): the commands it was asked for. clock(ms): what the sync reads as Date.now().
function hub(t) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-hub-watch-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), log = path.join(top, "calls");
  let kid = null;
  t.after(async () => {
    const running = () => kid && kid.exitCode === null && kid.signalCode === null;
    if (running()) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => !running());
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 }); // an orca it started can still write its line in the log
  });
  for (const d of [dir, bin]) fs.mkdirSync(d);
  const put = (file, text, mode = 0o644) => { fs.writeFileSync(file + ".tmp", text, { mode }); fs.renameSync(file + ".tmp", file); }; // a cycle never reads half a file
  put(path.join(bin, "orca"), `#!/bin/sh\necho "$*" >> "${log}"\n[ ! -f "${bin}/$2.slow" ] || sleep 1\nf="${bin}/$2.json"\n[ -f "$f" ] || { echo '{}'; exit 0; }\n[ -s "$f" ] || { cat "${bin}/$2.err" >&2; exit 1; }\ncat "$f"\n`, 0o755);
  const orca = (name, answer, why = "runtime unavailable") => { put(path.join(bin, name + ".err"), why + "\n"); put(path.join(bin, name + ".json"), answer ? JSON.stringify(answer) : ""); };
  const slow = name => put(path.join(bin, name + ".slow"), "");
  const time = path.join(bin, "time"), clock = ms => put(time, String(ms)), sync = () => [...(fs.existsSync(time) ? ["-r", path.join(bin, "clock.cjs")] : []), path.join(dir, "sync.cjs")];
  put(path.join(bin, "clock.cjs"), `Date.now = () => Number(require("fs").readFileSync(${JSON.stringify(time)}, "utf8"));`);
  const write = s => put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  write(STATE);
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "50", VERA_TRANSCRIPTS: top, VERA_UPDATE_CHECK: "0" }; // no lookup of a newer version: canary-update.test.cjs
  const live = () => { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); }; // plain objects of this realm
  const once = () => { execFileSync(process.execPath, [...sync(), "--once"], { env, stdio: "pipe" }); return live(); };
  const start = () => { kid = spawn(process.execPath, sync(), { env, stdio: "ignore" }); };
  const ended = async signal => { if (signal) kid.kill(signal); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); };
  const at = () => { try { return live().at; } catch { return ""; } };
  // What the loop says of a change made before this call: the second cycle that ends from now on started after it.
  const next = async () => { for (const _ of "12") { const last = at(); await until("a cycle", () => at() !== last); } return live(); };
  const calls = () => fs.readFileSync(log, "utf8").trim().split("\n");
  return { dir, orca, slow, write, once, start, ended, live, next, calls, clock };
}
// What one cycle says of the hub at term_hub, with these agents in its workspace.
function seen(t, ...agents) {
  const h = hub(t);
  h.orca("run-show", coordinator("term_hub"));
  h.orca("ps", worktrees(...agents));
  return h.once().hubSession;
}

test("a hub in its turn works, since its turn began, and says what it said last or the tool it runs", t => {
  const turn = { state: "working", stateStartedAt: min(2) };
  assert.deepStrictEqual(seen(t, agent("term_hub", turn, { lastAssistantMessage: "Reading the review\n\nof N2.", toolName: "Bash", toolInput: "git fetch" })),
    { state: "working", since: "2026-12-24T08:02:00.000Z", say: "Reading the review of N2.", wakes: NO_WAKES });
  assert.strictEqual(seen(t, agent("term_hub", turn, { toolName: "Bash", toolInput: "git fetch\ngit log" })).say, "Bash: git fetch");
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

test("of the agents in the hub's workspace the Run's coordinator is the hub, and another one once the hub was resumed there", { timeout: 30000 }, async t => {
  const h = await working(t);
  h.orca("run-show", coordinator("term_other"));
  const resumed = { state: "waiting", since: "2026-12-24T08:03:00.000Z", say: null, wakes: NO_WAKES };
  assert.deepStrictEqual((await h.next()).hubSession, resumed);
  h.orca("run-show", null);
  const failed = await h.next();
  assert.deepStrictEqual(failed.hubSession, resumed, "a lookup that failed keeps the last answer");
  assert.deepStrictEqual(failed.errors, ["orca run-show: runtime unavailable"]);
});

test("hubSession is null for a closed session, without a runId, and on the Claude app", { timeout: 30000 }, async t => {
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

test("a ps that failed keeps what the hub did last", { timeout: 30000 }, async t => {
  const h = await working(t);
  h.orca("ps", null);
  const failed = await h.next();
  assert.deepStrictEqual(failed.hubSession, IS_WORKING);
  assert.deepStrictEqual(failed.errors, ["orca worktree ps: runtime unavailable"]);
});

test("the turn that ends shows within two cycles, and for all of this the sync only reads: state.js stays as it is, and Orca gets no message", { timeout: 30000 }, async t => {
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
const HANDLED = { ...STATE, lastMsgId: "msg_1" };
const ID = n => `00000000-0000-4000-8000-00000000000${n}`, ASK = { action: "ask", round: "N1-w1", text: "Why?" };
const decision = id => ({ decisions: [{ id, status: "open", text: "Off by default?", options: ["Yes", "No"] }] }), YES = ref => ({ action: "answer", kind: "decision", ref, option: "Yes" });
const late = (count, m, o = {}) => ({ state: "late", since: isoAt(0), say: "N1: pr-open", wakes: count ? { count, at: isoAt(m) } : NO_WAKES, ...o });

// A hub that has not handled what its worker sent at 08:00, and the loop, on a clock the test sets. see(m, s): what live.js says
// of the hub at 08:0m:0s, after cycles that began then and sent what they had to. wakes(): the wakes sent so far. is(): its session.
// page(): an answer or a request as the page server writes it.
// A cycle can read what Orca says before a change and the clock after it: a change of orca() that must hold at the new time gets a next() first.
async function undone(t, session = IDLE, state = STATE) {
  const h = hub(t);
  h.clock(at(0));
  h.orca("run-show", coordinator("term_hub"));
  h.orca("inbox", inbox(mail(1, 0)));
  const is = (...agents) => h.orca("ps", worktrees(...agents));
  is(session);
  h.write(state);
  h.start();
  const see = async (m, s) => { h.clock(at(m, s)); await h.next(); return (await h.next()).hubSession; };
  const wakes = () => h.calls().filter(c => c.includes(" --subject hub: overdue "));
  const within = async command => { // from now on `command` takes a second; returns while a cycle that began since waits for it
    const asked = () => h.calls().filter(c => c.startsWith(command)).length;
    h.slow(command.split(" ")[1]);
    await h.next();
    const before = asked();
    await until("a cycle that waits for " + command, () => asked() > before);
  };
  const page = (dir, n, m, o) => { fs.mkdirSync(path.join(h.dir, dir), { recursive: true }); fs.writeFileSync(path.join(h.dir, dir, ID(n) + ".json"), JSON.stringify({ id: ID(n), at: at(m), ...o })); };
  return { ...h, is, see, wakes, within, page };
}

test("an idle hub is woken 3 minutes after a message it did not handle, 5 minutes later, then after 10, 20, 40, 60 and 60 more, and never a second before", { timeout: 60000 }, async t => {
  const h = await undone(t), file = path.join(h.dir, "state.js"), was = () => [fs.readFileSync(file, "utf8"), fs.statSync(file).mtimeMs, fs.statSync(file).ino], before = was();
  let count = 0, last = 0;
  for (const m of [3, 8, 18, 38, 78, 138, 198]) {
    const early = await h.see(m - 1, 59);
    assert.deepStrictEqual([h.wakes().length, early.state, early.wakes], [count, count ? "late" : "waiting", late(count, last).wakes], `a second before ${m} minutes`);
    const now = await h.see(m);
    assert.deepStrictEqual([h.wakes().length, now], [++count, late(count, last = m)], `at ${m} minutes`);
  }
  assert.strictEqual(new Set(h.wakes().map(c => c.split(" ").pop())).size, count, "each wake has a request id of its own");
  assert.deepStrictEqual(was(), before, "state.js stays as it is");
});

test("the wake says what is overdue, since when, and what to do, and counts as no worker's message", { timeout: 30000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  const [, body] = /^orchestration send --to run:run_1 --type question --subject hub: overdue --body (.*) --retry-request [0-9a-f-]{36}$/.exec(h.wakes()[0]) || [];
  for (const part of [/1 worker message, the oldest since 2026-12-24T08:00:00\.000Z/, /not a worker question\./, /No reply needed/, /lastMsgId/, /sync\.cjs --feedback/, /lookAgain/]) assert.match(body || "", part);
  h.orca("inbox", inbox(mail(1, 0), mail(2, 3, { type: "question", subject: "hub: overdue", body, from_handle: "term_hub" })));
  h.write(HANDLED);
  assert.deepStrictEqual([(await h.see(20)).state, h.live().hub.count, h.wakes().length], ["waiting", 0, 1]);
});

test("no wake goes to a hub in a turn, at a prompt or a question, not listed, on the Claude app or without a Run; one goes out once its turn is over", { timeout: 30000 }, async t => {
  const h = await undone(t), agentWait = { source: "hook", since: min(1) };
  let m = 10;
  h.write(HANDLED);
  await h.see(2);
  for (const [why, session, state, says] of [
    ["in a turn, in a tool that runs for long", agent("term_hub", { state: "working", stateStartedAt: at(1) }, { toolName: "Bash", updatedAt: at(1) }), STATE, "working"],
    ["at a prompt", agent("term_hub", { state: "waiting", stateStartedAt: at(1) }, { agentWait }), STATE, "waiting"],
    ["at a question its row does not count as a turn", done(1, { agentWait }), STATE, "waiting"],
    ["at a prompt that Orca could not read", agent("term_hub", { state: "waiting", stateStartedAt: at(1) }), STATE, "waiting"],
    ["blocked, and Orca does not say by what", agent("term_hub", { state: "blocked", stateStartedAt: at(1) }), STATE, "waiting"],
    ["closed session", OTHER, STATE, "late"],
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

test("a message handled in time wakes no one, and a hub that is closed is not late", { timeout: 30000 }, async t => {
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

test("a message the hub handles while a cycle runs wakes no one, though that cycle read state.js before", { timeout: 30000 }, async t => {
  const h = await undone(t);
  await h.see(2, 59);
  await h.within("worktree ps");
  h.write(HANDLED);
  h.clock(at(10));
  await h.next();
  assert.deepStrictEqual([(await h.next()).hubSession.state, h.wakes().length], ["waiting", 0]);
});

test("an answer to a to-do that the hub wrote while a cycle ran stays open, though that cycle read state.js before", { timeout: 30000 }, async t => {
  const h = await undone(t, IDLE, HANDLED);
  await h.within("worktree ps");
  h.write({ ...HANDLED, ...decision("Q0") });
  h.page("answers", 1, 0, YES("Q0"));
  await h.next();
  assert.deepStrictEqual([h.live().answers.map(a => a.ref), fs.readdirSync(path.join(h.dir, "answers")).filter(f => f.endsWith(".json"))], [["Q0"], [ID(1) + ".json"]]);
});

test("a hub that began a turn while a cycle ran gets no wake from what Orca said of it before", { timeout: 30000 }, async t => {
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

test("a hub that says it works, runs no tool and gave no sign for 3 minutes is late and gets no wake; nor does one whose session is gone", { timeout: 30000 }, async t => {
  const works = o => agent("term_hub", { state: "working", stateStartedAt: at(0) }, { updatedAt: at(1), lastAssistantMessage: "Reading the review.", ...o });
  const h = await undone(t, works());
  assert.strictEqual((await h.see(3, 59)).state, "working", "its last sign is 2:59 old");
  assert.deepStrictEqual(await h.see(4), late(0));
  h.is(works({ toolName: "Bash", toolInput: "npm test" }));
  assert.strictEqual((await h.see(30)).state, "working", "a tool that runs for long");
  h.is(OTHER);
  assert.deepStrictEqual(await h.see(31), late(0), "its session is gone");
  h.write(HANDLED);
  assert.strictEqual(await h.see(32), null, "gone, and nothing is overdue");
  h.is(works());
  assert.strictEqual((await h.see(33)).state, "working", "no sign for long, and nothing is overdue");
  assert.strictEqual(h.wakes().length, 0);
});

test("a turn after the wake shows as working; once nothing is overdue the hub waits, its wakes are back at 0, and the next message has a clock of its own", { timeout: 30000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(3, 5) }, { updatedAt: at(4), toolName: "Bash" }));
  assert.deepStrictEqual(await h.see(4), { state: "working", since: isoAt(3, 5), say: "Bash", wakes: { count: 1, at: isoAt(3) } });
  h.is(done(5));
  assert.deepStrictEqual(await h.see(6), late(1, 3), "its turn ended and left the message");
  h.write(HANDLED);
  assert.deepStrictEqual(await h.see(7), { state: "waiting", since: isoAt(5), say: "N1 is in review.", wakes: NO_WAKES });
  h.orca("inbox", inbox(mail(1, 0), mail(2, 7)));
  assert.deepStrictEqual([(await h.see(9, 59)).state, h.wakes().length], ["waiting", 1]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(1, 10, { since: isoAt(7), say: "N2: pr-open" }), 2]);
});

test("a hub whose last turn ended in an API error is woken, and is late with that error", { timeout: 30000 }, async t => {
  const h = await undone(t, done(-5, { programStatus: { state: "error" }, lastAssistantMessage: "API Error: Unable to connect.\nCheck the network." }));
  assert.deepStrictEqual([await h.see(3), h.wakes().length], [late(1, 3, { say: "N1: pr-open · API Error: Unable to connect." }), 1]);
  h.is(done(-5, { programStatus: { state: "error" }, lastAssistantMessage: null }));
  assert.strictEqual((await h.see(4)).say, "N1: pr-open", "an error that left no text");
});

test("things overdue together give one message that names them all, on the clock of the oldest; the page's things have a clock of their own once it is handled", { timeout: 30000 }, async t => {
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

test("a wake that Orca refused is tried again in the next cycle under the same request id, and counts once, from when it went through", { timeout: 30000 }, async t => {
  const h = await undone(t), ids = () => new Set(h.wakes().map(c => c.split(" ").pop()));
  h.orca("send", null);
  assert.deepStrictEqual(await h.see(3), late(0));
  assert.deepStrictEqual([h.wakes().length > 1, ids().size], [true, 1]);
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

test("a wake whose fate Orca does not know goes out under a new id, one it stored before counts, and an Orca without request ids gets it without one", { timeout: 30000 }, async t => {
  const h = await undone(t), sent = () => h.wakes().map(c => (/ --retry-request (\S+)$/.exec(c) || [])[1]);
  h.orca("send", null, "error: operation_unknown: Orca quit in between");
  assert.deepStrictEqual(await h.see(3), late(0));
  assert.ok(new Set(sent()).size > 1 && !sent().includes(undefined));
  h.orca("send", null, "error: invalid_argument: unknown flag --retry-request");
  assert.deepStrictEqual(await h.see(4), late(0));
  assert.ok(sent().includes(undefined));
  h.orca("send", null, "error: request_mismatch: another request had this id");
  assert.strictEqual((await h.see(5)).wakes.count, 1);
});

test("a sync that starts again neither repeats a wake nor starts the count over", { timeout: 30000 }, async t => {
  const h = await undone(t);
  assert.deepStrictEqual(await h.see(3), late(1, 3));
  await h.ended("SIGTERM");
  h.start();
  assert.deepStrictEqual([await h.see(7, 59), h.wakes().length], [late(1, 3), 1]);
  assert.deepStrictEqual([await h.see(8), h.wakes().length], [late(2, 8), 2]);
});

// A time as the hub writes it into state.js: local, to the minute.
const local = m => { const d = new Date(at(m)), two = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const looks = (m, why = "CI of #41") => ({ ...HANDLED, lookAgain: { at: local(m), why } });

test("a hub that wrote lookAgain is woken at that time, once, and not before, also when the field still stands after its turn", { timeout: 60000 }, async t => {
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

test("a lookAgain gets its wake at its time beside an older message too, and the next one is on the clock again", { timeout: 30000 }, async t => {
  const h = await undone(t);
  await h.see(3);
  await h.see(8);
  h.write({ ...looks(10), lastMsgId: "" });
  assert.deepStrictEqual([await h.see(9, 59), h.wakes().length], [late(2, 8), 2]);
  assert.deepStrictEqual([await h.see(10), h.wakes().length], [late(3, 10), 3]);
  assert.match(h.wakes()[2], /: 1 worker message, the oldest since 2026-12-24T08:00:00\.000Z; lookAgain in state\.js since 2026-12-24T08:10:00\.000Z\. /);
  assert.deepStrictEqual([await h.see(29, 59), h.wakes().length], [late(3, 10), 3]);
  assert.deepStrictEqual([await h.see(30), h.wakes().length], [late(4, 30), 4]);
});

test("where no wake can go out, a lookAgain makes the hub late 3 minutes after its time", { timeout: 30000 }, async t => {
  const h = await undone(t, OTHER, looks(10)), LOOK = { since: isoAt(10), say: "CI of #41" };
  assert.strictEqual(await h.see(12, 59), null);
  assert.deepStrictEqual(await h.see(13), late(0, 0, LOOK), "its session is gone");
  h.is(agent("term_hub", { state: "working", stateStartedAt: at(9) }, { updatedAt: at(9) }));
  h.write(looks(20));
  assert.deepStrictEqual([(await h.see(22, 59)).state, await h.see(23), h.wakes().length], ["working", late(0, 0, { ...LOOK, since: isoAt(20) }), 0], "no sign of it for long");
});

test("a walkthrough request is over once the hub took a turn after its wake, as it may wait for a worker's answer; the next message has its own 3 minutes", { timeout: 30000 }, async t => {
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

test("a lookAgain that cannot be read as a time is ignored, and one without a reason is named by its field", { timeout: 30000 }, async t => {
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

test("the instructions tell the hub what to do with the wake, when to write lookAgain, and what hubSession says", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "..", "canary", "skills", "hub", f), "utf8");
  const skill = read("SKILL.md").split("\n");
  const row = skill.find(l => l.startsWith('| "hub: overdue" |')) || "";
  for (const part of [/sync\.cjs/, /never an `askId`, no reply/, /`lastMsgId`/, /`sync\.cjs --feedback`/, /remove `lookAgain`, or write the next time/]) assert.match(row, part);
  assert.match(skill.find(l => l.startsWith("- ") && l.includes("`lookAgain: { at, why }`")) || "", /sends you no message.*as `updatedAt` is written.*On Orca/);
  assert.ok(skill.some(l => /^\| `wakes\.json` \| `sync\.cjs`/.test(l)), "the file is in the hub folder table");
  assert.match(read("templates/state.js"), /\/\/ lookAgain: \{ at: "2026-11-09 17:40", why: ".+" \}/);
  const page = read("references/dashboard.md");
  for (const word of ["`hubSession`", "`working`", "`waiting`", "`late`", "`stalled`", "`lookAgain`"]) assert.ok(page.includes(word), word);
  assert.match(read("templates/sync.cjs"), /state\.js has a hubSession of its own: the hub's session id on the Claude app/);
});

test("a wake that takes longer than a cycle is not sent again meanwhile, and without a coordinator's name nobody is late", { timeout: 30000 }, async t => {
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
