"use strict";
// The Canary experiment hub-watch: on every cycle the packaged sync.cjs records in live.js, as hubSession, whether the
// hub's own session works or waits. It reads that from Orca and from nothing the hub keeps, edits no state.js, and sends nothing.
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
// when nothing did, or an error for null. calls(): the commands it was asked for.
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
  put(path.join(bin, "orca"), `#!/bin/sh\necho "$*" >> "${log}"\nf="${bin}/$2.json"\n[ -f "$f" ] || { echo '{}'; exit 0; }\n[ -s "$f" ] || { echo "runtime unavailable" >&2; exit 1; }\ncat "$f"\n`, 0o755);
  const orca = (name, answer) => put(path.join(bin, name + ".json"), answer ? JSON.stringify(answer) : "");
  const write = s => put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  write(STATE);
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "50", VERA_TRANSCRIPTS: top, VERA_UPDATE_CHECK: "0" }; // no lookup of a newer version: canary-update.test.cjs
  const live = () => { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); }; // plain objects of this realm
  const once = () => { execFileSync(process.execPath, [path.join(dir, "sync.cjs"), "--once"], { env, stdio: "pipe" }); return live(); };
  const start = () => { kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" }); };
  const at = () => { try { return live().at; } catch { return ""; } };
  // What the loop says of a change made before this call: the second cycle that ends from now on started after it.
  const next = async () => { for (const _ of "12") { const last = at(); await until("a cycle", () => at() !== last); } return live(); };
  const calls = () => fs.readFileSync(log, "utf8").trim().split("\n");
  return { dir, orca, write, once, start, next, calls };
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
