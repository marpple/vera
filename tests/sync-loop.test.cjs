"use strict";
// The loop itself: --start, which leaves it running after the command that started it, the sync.pid guard, which knows this hub's sync by its path whatever locale the shell has and through a
// link, --stop and a new --wait, which signal this hub's process alone and none that ps does not tell, a state.js that is missing for a moment, closed: true, the page server and the one
// request on it that runs a command (the dashboard's "Open session"),
// and the hub folder's line in vera-hubs, the list of open hubs the plugin's compaction hook reads.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { sleep, until, atEnd, fakeGh } = require("./helpers.cjs");
const { endOwn, held } = require("./own.cjs");

const SYNC = path.join(__dirname, "..", "skills", "hub", "templates", "sync.cjs");
const STATE = closed => `window.HUB_STATE = { v: 2, runtime: "claude-app", lanes: []${closed ? ", closed: true" : ""} };\n`;

// A hub folder with a copy of sync.cjs, as the hub builds it. Every process started here is killed after the test.
// With a name, the hub folder has that name, inside a temp folder, or beside another hub's folder: the two then share
// one cleanup, so the folder is removed only once every process of both is killed.
// start and stop run `node <via>/sync.cjs`, via the hub folder unless another path to it is given.
function hub(t, name = "", beside = null) {
  const top = beside ? beside.top : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-loop-")));
  const dir = path.join(top, name);
  fs.mkdirSync(dir, { recursive: true });
  const kids = beside ? beside.kids : [];
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  fs.writeFileSync(path.join(dir, "state.js"), STATE(false));
  fs.mkdirSync(path.join(dir, "transcripts"));
  if (!beside) atEnd(t, async () => {
    // Sending a signal does not mean the child has stopped writing in the folder.
    const running = k => k.pid && k.exitCode === null && k.signalCode === null;
    for (const k of kids.filter(running)) k.kill("SIGKILL");
    await until("the hub processes to exit before cleanup", () => !kids.some(running));
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); // a tool the killed sync started can still write in the folder
  });
  const start = (cycle = "100", env = {}, via = dir) => {
    // VERA_UPDATE_CHECK: the preview's loop asks the repository for a newer version, and no test here asks the network.
    const k = spawn(process.execPath, [path.join(via, "sync.cjs")], { env: { ...process.env, VERA_CYCLE_MS: cycle, VERA_TRANSCRIPTS: path.join(dir, "transcripts"), VERA_UPDATE_CHECK: "0", ...env } });
    k.out = "";
    k.stdout.on("data", d => { k.out += d; });
    k.stderr.on("data", d => { k.out += d; });
    k.done = new Promise(r => k.on("exit", code => { k.code = code; r(code); }));
    kids.push(k);
    return k;
  };
  const other = () => { const k = spawn("sleep", ["60"]); kids.push(k); return k; };
  const pid = () => { try { return Number(fs.readFileSync(path.join(dir, "sync.pid"), "utf8").trim()); } catch { return 0; } };
  const stop = (env = {}, via = dir) => execFileSync(process.execPath, [path.join(via, "sync.cjs"), "--stop"], { encoding: "utf8", env: { ...process.env, ...env } });
  return { top, dir, kids, start, other, pid, stop };
}

function get(port, urlPath, headers = {}, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: urlPath, headers, method }, res => {
      let body = "";
      res.on("data", d => { body += d; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("a sync.pid left by a process that is not a sync does not stop the sync from starting", { timeout: 120000 }, async t => {
  const h = hub(t);
  fs.writeFileSync(path.join(h.dir, "sync.pid"), String(h.other().pid)); // a reboot gave the old pid to another program
  const k = h.start();
  await until("the new sync to take sync.pid", () => h.pid() === k.pid);
  assert.strictEqual(k.code, undefined, `the sync exited: ${k.out}`);
});

test("a second sync exits while the first one runs", { timeout: 120000 }, async t => {
  const h = hub(t);
  const first = h.start();
  await until("the first sync to write sync.pid", () => h.pid() === first.pid);
  const second = h.start();
  assert.strictEqual(await second.done, 0);
  assert.match(second.out, /sync already running/);
  assert.strictEqual(h.pid(), first.pid);
  assert.strictEqual(first.code, undefined, "the first sync keeps running");
});

test("a sync that no longer owns sync.pid exits and leaves the file to its owner", { timeout: 120000 }, async t => {
  const h = hub(t);
  const k = h.start();
  await until("the sync to write sync.pid", () => h.pid() === k.pid);
  const owner = h.other().pid;
  fs.writeFileSync(path.join(h.dir, "sync.pid"), String(owner)); // two syncs started at once: the later write owns the file
  assert.strictEqual(await k.done, 0);
  assert.strictEqual(h.pid(), owner);
});

test("the sync keeps running when state.js is missing for a moment, and exits when it stays missing", { timeout: 120000 }, async t => {
  const h = hub(t);
  // It leaves in the fourth cycle without state.js. The test puts the file back once a cycle missed it, so a slow machine has
  // the three cycles after that one to do it: they are long for that.
  const k = h.start("1000");
  const cycle = o => { assert.strictEqual(k.code, undefined, `the sync exited after a moment without state.js: ${k.out}`); const l = readLive(h.dir); return l && o(l.errors.some(e => e.startsWith("state.js: ")), l); };
  await until("the first cycle", () => fs.existsSync(path.join(h.dir, "live.js")));
  fs.rmSync(path.join(h.dir, "state.js"));
  await until("a cycle that sees no state.js", () => cycle(missed => missed));
  fs.writeFileSync(path.join(h.dir, "state.js"), STATE(false));
  const read = new Set();
  await until("four cycles that read state.js again", () => cycle((missed, l) => { if (!missed) read.add(l.at); return read.size >= 4; }));
  fs.rmSync(path.join(h.dir, "state.js"));
  assert.strictEqual(await k.done, 0);
  assert.strictEqual(h.pid(), 0, "sync.pid is removed");
});

test("the sync exits and removes sync.pid once state.js has closed: true", { timeout: 120000 }, async t => {
  const h = hub(t);
  const k = h.start();
  await until("the sync to write sync.pid", () => h.pid() === k.pid);
  fs.writeFileSync(path.join(h.dir, "state.js"), STATE(true));
  assert.strictEqual(await k.done, 0);
  assert.strictEqual(h.pid(), 0);
});

// A sync that crashed leaves its sync.port. The hub reads that file right after it starts the sync again, and opened an address nobody serves.
for (const channel of [".", "canary"]) test(`${channel}: a starting sync removes the sync.port an earlier one left, and the file comes back with the port that is served`, { timeout: 120000 }, async t => {
  const h = hub(t), file = path.join(h.dir, "sync.port"), port = () => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
  fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates/sync.cjs"), path.join(h.dir, "sync.cjs"));
  fs.writeFileSync(path.join(h.dir, "dashboard.html"), "<p>dashboard</p>");
  fs.writeFileSync(file, "1"); // no server listens there
  fs.writeFileSync(path.join(h.dir, "state.js"), "window.HUB_STATE = {"); // no cycle can read it, so the sync does not serve yet
  const k = h.start();
  await until("the new sync to take sync.pid", () => h.pid() === k.pid);
  assert.strictEqual(port(), null, "the stale port is still there once sync.pid names the new sync");
  fs.writeFileSync(path.join(h.dir, "state.js"), STATE(false));
  const served = await until("the port of the new sync", () => { const p = port(); assert.notStrictEqual(p, "1", "the stale port came back"); return Number(p); });
  assert.deepStrictEqual(await get(served, "/dashboard.html"), { status: 200, body: "<p>dashboard</p>" });
});

// A page reads state.js every 5 s, and a hidden one once a minute. A server that ended with the first cycle that saw the close was
// often gone before an open page had read it, and the page then said that the sync stopped and that the hub starts it again.
for (const channel of [".", "canary"]) test(`${channel}: on the Claude app a closed hub's sync serves its pages for five more cycles, so that an open page reads the close, and then exits`, { timeout: 120000 }, async t => {
  const h = hub(t);
  fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates/sync.cjs"), path.join(h.dir, "sync.cjs"));
  // While checks run the sync asks gh in its first cycle and in every fourth one after it, and a cycle waits for the answer while the server goes on.
  // Each call waits here until the test lets it go, so the test asks for the page in a cycle it knows, however slow the machine is.
  const bin = path.join(h.dir, "bin"), calls = path.join(bin, "calls"), go = n => fs.writeFileSync(path.join(bin, `go-${n}`), "");
  const asked = n => () => { assert.strictEqual(k.code, undefined, `the sync ended before gh call ${n}: ${k.out}`); return fs.existsSync(calls) && fs.readFileSync(calls, "utf8").length >= n; };
  const CHECKS_RUN = JSON.stringify({ state: "OPEN", statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: "IN_PROGRESS", conclusion: "" }] });
  const withPr = closed => `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "claude-app", lanes: [{ items: [{ id: "N1", status: "pr", pr: 7 }] }] }).slice(0, -1)}${closed ? ", closed: true" : ""}};\n`;
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh\nprintf x >> "$BIN/calls"\nn=$(($(wc -c < "$BIN/calls")))\nwhile [ -d "$BIN" ] && [ ! -f "$BIN/go-$n" ]; do sleep 0.05; done\necho '${CHECKS_RUN}'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(h.dir, "state.js"), withPr(false));
  go(1);
  const k = h.start("400", { PATH: bin + path.delimiter + process.env.PATH, BIN: bin }), port = await until("sync.port", () => { try { return Number(fs.readFileSync(path.join(h.dir, "sync.port"), "utf8")); } catch { return 0; } });
  await until("the second gh call", asked(2)); // in a cycle that read state.js before the close
  const closedAt = Date.now();
  fs.writeFileSync(path.join(h.dir, "state.js"), withPr(true));
  go(2);
  await until("the third gh call", asked(3)); // three cycles saw the close, and the fourth waits for gh
  assert.match((await get(port, "/state.js")).body, /closed: true/);
  go(3);
  assert.strictEqual(await k.done, 0);
  assert.ok(Date.now() - closedAt >= 1900, "five cycles of 400 ms, less what a timer may round off");
  assert.deepStrictEqual([h.pid(), fs.existsSync(path.join(h.dir, "sync.port"))], [0, false]);
  // Started on a hub that is closed already, it serves nothing and leaves at once. An Orca hub's pages are files and need no server.
  fs.writeFileSync(path.join(h.dir, "state.js"), STATE(true)); // with no pull request to ask gh about
  const late = h.start("60000");
  assert.strictEqual(await late.done, 0);
  assert.doesNotMatch(late.out, /serving/);
  fs.writeFileSync(path.join(h.dir, "state.js"), "window.HUB_STATE = { v: 2, lanes: [] };\n");
  fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\n[ "$1 $2" = "worktree ps" ] && printf x >> "$BIN/cycles"\necho '{}'\n`, { mode: 0o755 });
  const orca = h.start("400", { PATH: bin + path.delimiter + process.env.PATH, BIN: bin }), cycles = () => fs.readFileSync(path.join(bin, "cycles"), "utf8").length; // each asks Orca once
  await until("the Orca hub's sync to serve", () => orca.out.includes("serving"));
  fs.writeFileSync(path.join(h.dir, "state.js"), "window.HUB_STATE = { v: 2, lanes: [], closed: true };\n");
  const before = cycles();
  assert.strictEqual(await orca.done, 0);
  assert.ok(cycles() - before <= 2, "an Orca hub's sync leaves with the first cycle that sees the close: at most one that read state.js before it, and that one");
});

test("the page server gives only this machine the hub folder's own pages", { timeout: 120000 }, async t => {
  const h = hub(t);
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-outside-")));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, "secret.js"), "SECRET");
  fs.writeFileSync(path.join(h.dir, "dashboard.html"), "<p>dashboard</p>");
  fs.writeFileSync(path.join(h.dir, "notes.txt"), "notes");
  fs.symlinkSync(path.join(outside, "secret.js"), path.join(h.dir, "link.js"));
  fs.symlinkSync(outside, path.join(h.dir, "linkdir"));
  h.start();
  const port = await until("sync.port", () => { try { return Number(fs.readFileSync(path.join(h.dir, "sync.port"), "utf8")); } catch { return 0; } });

  assert.deepStrictEqual(await get(port, "/dashboard.html"), { status: 200, body: "<p>dashboard</p>" });
  assert.strictEqual((await get(port, "/")).body, "<p>dashboard</p>");
  assert.strictEqual((await get(port, "/state.js")).status, 200);
  assert.strictEqual((await get(port, "/dashboard.html", { host: "evil.example" })).status, 403, "another Host is DNS rebinding");
  assert.strictEqual((await get(port, "/state.js", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.strictEqual((await get(port, "/notes.txt")).status, 404, "only .html, .js and .md");
  assert.strictEqual((await get(port, "/%2e%2e/%2e%2e/etc/hosts")).status, 404);
  assert.strictEqual((await get(port, "/link.js")).status, 404, "a link to a file outside the hub folder");
  assert.strictEqual((await get(port, "/linkdir/secret.js")).status, 404, "a link to a folder outside the hub folder");
  // A claude-app page opens a session with a claude:// link, so live.js offers no focus request.
  const live = await until("live.js", () => readLive(h.dir));
  assert.ok(!("focus" in live), "no focus in a claude-app hub's live.js");
  assert.strictEqual((await get(port, "/focus/N1?t=x", {}, "POST")).status, 403);
});

function readLive(dir) {
  const ctx = { window: {} };
  try { vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); } catch { return null; }
  return ctx.window.HUB_LIVE || null;
}

// Orca empties an agent's last message when its turn begins and, until that turn ends, sets it only to the output of a tool call, such
// as a command that failed: "Exit code 1" and what it printed. The agent's sentences in between never get there (Orca 1.4.324, Claude Code).
for (const channel of [".", "canary"]) test(`${channel}: sync takes Orca's last message for a worker's sentence only once the worker's own turn has ended`, { timeout: 120000 }, async t => {
  const h = hub(t), file = name => path.join(h.dir, name), failed = "Exit code 1\nTraceback (most recent call last):";
  fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates/sync.cjs"), file("sync.cjs"));
  const worker = (item, dispatch) => ({ item, path: "/" + item, tone: "active", ...(dispatch ? { dispatch } : {}) });
  fs.writeFileSync(file("state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, lanes: [], workers: [worker("N1", "ctx_1"), worker("N2"), worker("N3"), worker("N4", "ctx_4"), ...["N5", "N6", "N7", "N8"].map(id => worker(id))] })};\n`);
  fs.writeFileSync(file("orca"), `#!/bin/sh
case "$*" in
  "worktree ps"*) cat "$FIXTURE/agents.json" ;;
  *"worker-read --dispatch ctx_4"*) echo '{"transcript":{"messages":[{"role":"assistant","blocks":[{"type":"text","text":"Reading the spec."}]}]}}' ;;
  *) echo '{}' ;;
esac
`, { mode: 0o755 });
  const agent = (own, lastAssistantMessage, o = {}) => ({ address: "term", state: own, mainAgent: { state: own }, lastAssistantMessage, agentWait: null, ...o });
  fs.writeFileSync(file("agents.json"), JSON.stringify({ result: { worktrees: [
    { path: "/N1", agents: [agent("working", failed)] },
    { path: "/N2", agents: [agent("done", "N2 is pushed.\nIts PR is open.")] },
    { path: "/N3", agents: [agent("done", "Waiting for CI.", { state: "working" })] }, // its row works on for a background command
    { path: "/N4", agents: [agent("working", failed)] },
    { path: "/N5", agents: [agent("working", failed, { agentWait: { source: "hook" }, toolName: "AskUserQuestion" })] }, // a question in the middle of its turn
    { path: "/N6", agents: [agent("idle", "Nothing left to do.")] },
    { path: "/N7", agents: [agent("done", "Opened by hand.", { mainAgent: undefined })] }, // Orca names no turn: the row's state says it
    // Two agents whose own turns ended, and a subagent of the first asks: the line is the one that asks, not the other's.
    { path: "/N8", agents: [agent("done", "The review runs.", { state: "waiting", agentWait: { source: "hook" }, toolName: "AskUserQuestion" }), agent("done", "The code is ready.")] }
  ] } }));
  h.start("100", { PATH: h.dir + path.delimiter + process.env.PATH, FIXTURE: h.dir });
  const live = await until("the workers", () => { const l = readLive(h.dir); return l?.workers?.N8 && l; });
  assert.deepStrictEqual(Object.fromEntries(Object.entries(live.workers).map(([id, w]) => [id, w.say])),
    { N1: null, N2: "N2 is pushed. Its PR is open.", N3: "Waiting for CI.", N4: "Reading the spec.", N5: null, N6: "Nothing left to do.", N7: "Opened by hand.", N8: "The review runs." });
});

for (const channel of [".", "canary"]) test(`${channel}: sync follows each prompting terminal in a shared worktree and rechecks it before switching`, { timeout: 120000 }, async t => {
  const h = hub(t), file = name => path.join(h.dir, name);
  fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates/sync.cjs"), file("sync.cjs"));
  const state = { v: 2, lanes: [], ask: "Keep this note", workers: [{ item: "N1", path: "/shared", tone: "active", dispatch: "ctx_impl" }] };
  const original = `window.HUB_STATE = ${JSON.stringify(state)};\n`;
  fs.writeFileSync(file("state.js"), original);
  fs.writeFileSync(file("orca"), `#!/bin/sh
case "$1 $2" in
  "worktree ps") cat "$FIXTURE/agents.json" ;;
  "orchestration worker-read") echo '{"transcript":{"messages":[{"role":"assistant","blocks":[{"type":"text","text":"Implementer"}]}]}}' ;;
  *) echo "$*" >> "$FIXTURE/calls"; echo '{}' ;;
esac
`, { mode: 0o755 });
  const agent = (address, waits) => ({ address, state: "working", lastAssistantMessage: address, agentWait: waits ? { source: "hook" } : null });
  const update = (review, impl) => fs.writeFileSync(file("agents.json"), JSON.stringify({ result: { worktrees: [
    { path: "/elsewhere", agents: [agent("term_other", true)] },
    { path: "/shared", agents: [agent("term_reviewer", review), agent("term_impl", impl)] }
  ] } }));
  update(true, true);
  h.start("100", { PATH: h.dir + path.delimiter + process.env.PATH, FIXTURE: h.dir });
  const live = await until("the worker and focus", () => { const l = readLive(h.dir); return l?.workers?.N1 && l.focus && l; });
  const w = live.workers.N1, { port, token } = live.focus;
  assert.deepStrictEqual(Array.from(w.waits || [], p => p.terminal), ["term_reviewer", "term_impl"]);
  assert.strictEqual(w.say, null, "worker-read for the implementer cannot speak for a reviewer, and neither can what Orca holds in the reviewer's turn");
  const post = async terminal => (await get(port, `/focus/N1?t=${token}&terminal=${terminal}`, {}, "POST")).status;
  assert.strictEqual(await post("term_reviewer"), 204);
  assert.strictEqual(await post("term_other"), 404);
  update(false, true);
  assert.strictEqual(await post("term_reviewer"), 404, "a stale click cannot open the implementer");
  const left = await until("one remaining wait", () => { const n = readLive(h.dir)?.workers?.N1; return n?.waits?.length === 1 && n; });
  assert.strictEqual(left.waits[0].terminal, "term_impl");
  assert.strictEqual(await post("term_impl"), 204);
  update(false, false);
  await until("both prompts gone", () => readLive(h.dir)?.workers?.N1?.wait === null);
  assert.strictEqual(fs.readFileSync(file("calls"), "utf8"), "terminal switch --terminal term_reviewer --json\nterminal switch --terminal term_impl --json\n");
  assert.strictEqual(fs.readFileSync(file("state.js"), "utf8"), original);
});

// Opening an item runs one fixed Orca command with
// the path state.js holds for that item's live worker.
test("POST /focus shows a live worker's worktree in Orca, and nothing a request could choose", { timeout: 120000 }, async t => {
  const h = hub(t);
  const bin = path.join(h.dir, "bin"), log = path.join(h.dir, "orca.log"), wt = path.join(h.dir, "wt n1");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$ORCA_LOG"\necho '{}'\n`, { mode: 0o755 });
  const row = (item, tone, p) => ({ lane: "b", item, worktree: "wt", state: "x", tone, path: p });
  const state = more => `window.HUB_STATE = ${JSON.stringify({ v: 2, lanes: [], workers: [row("N1", "active", wt), row("N2", "done", wt), row("N3", "active", "relative/wt"), row("N4", "active")], ...more })};\n`;
  fs.writeFileSync(path.join(h.dir, "state.js"), state({}));
  h.start("100", { PATH: bin + path.delimiter + process.env.PATH, ORCA_LOG: log });
  const focus = await until("focus in live.js", () => (readLive(h.dir) || {}).focus);
  const port = Number(fs.readFileSync(path.join(h.dir, "sync.port"), "utf8"));
  assert.strictEqual(focus.port, port, "live.js names the port of the page server");
  assert.match(focus.token, /^[0-9a-f]{32}$/);
  const post = (urlPath, headers = {}, method = "POST") => get(port, urlPath, headers, method).then(r => r.status);
  const shown = () => fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(l => l.startsWith("worktree activate")) : [];

  const ok = `/focus/N1?t=${focus.token}`;
  assert.strictEqual(await post(ok), 204);
  // An Orca hub's pages are file:// pages: nothing in the folder is served, so no page on another port reads the token.
  for (const file of ["/live.js", "/state.js", "/"]) assert.strictEqual((await get(port, file)).status, 404, file);
  const answer = await new Promise((resolve, reject) => http.request({ host: "127.0.0.1", port, path: ok, method: "POST" }, res => { res.resume(); resolve(res.headers["access-control-allow-origin"]); }).on("error", reject).end());
  assert.strictEqual(answer, "*", "the file:// page may read the success");
  const refused = await new Promise((resolve, reject) => http.request({ host: "127.0.0.1", port, path: "/focus/N1?t=x", method: "POST" }, res => { res.resume(); resolve(res.headers["access-control-allow-origin"]); }).on("error", reject).end());
  assert.strictEqual(refused, undefined, "a refusal is not readable from another origin");
  assert.strictEqual(await post(ok, { "sec-fetch-site": "cross-site" }), 204, "a file:// page's request is cross-site: the token stands in");
  assert.deepStrictEqual(shown(), Array(3).fill(`worktree activate --worktree path:${wt} --json`), "one fixed command, with the path from state.js");

  assert.strictEqual(await post("/focus/N1"), 403, "no token");
  assert.strictEqual(await post(`/focus/N1?t=${"0".repeat(32)}`), 403, "another token");
  assert.strictEqual(await post(ok, { host: "evil.example" }), 403, "another Host is DNS rebinding");
  assert.strictEqual(await post(ok, {}, "GET"), 405, "a link or an image cannot ask");
  assert.strictEqual(await post(`/focus/N2?t=${focus.token}`), 404, "a worker that is done");
  assert.strictEqual(await post(`/focus/N3?t=${focus.token}`), 404, "a path that is not absolute");
  assert.strictEqual(await post(`/focus/N4?t=${focus.token}`), 404, "a worker without a path");
  assert.strictEqual(await post(`/focus/N9?t=${focus.token}`), 404, "not a worker of this hub");
  assert.strictEqual(await post(`/focus/N1%3Btouch%20x?t=${focus.token}`), 404, "an id outside [A-Za-z0-9_-]");
  assert.strictEqual(await post(`/focus/N1/extra?t=${focus.token}`), 404);
  fs.writeFileSync(path.join(h.dir, "state.js"), state({ runtime: "claude-app" }));
  assert.strictEqual(await post(ok), 404, "a claude-app hub has no Orca worktree to show");
  assert.strictEqual(shown().length, 3, "no refused request ran the command");
  assert.strictEqual((await get(port, "/state.js", { "sec-fetch-site": "cross-site" })).status, 403, "the pages still refuse a cross-site read");
});

// Codex ends every process a command leaves behind when the command ends, nohup and & included, so a sync started that way
// never wrote a cycle there. --start puts the loop in a session of its own, which ending the command's group does not reach.
test("--start leaves the loop running after the command and its process group are gone, and logs to sync.log", { timeout: 120000 }, async t => {
  const h = hub(t);
  const env = { ...process.env, VERA_CYCLE_MS: "100", VERA_TRANSCRIPTS: path.join(h.dir, "transcripts") };
  const command = spawn("sh", ["-c", `"${process.execPath}" "${path.join(h.dir, "sync.cjs")}" --start; sleep 60`], { env, detached: true }), own = held(command);
  h.kids.push(command);
  let out = "";
  command.stdout.on("data", d => { out += d; });
  try {
    await until("--start to print what it did", () => out.includes("\n"));
    const pid = h.pid();
    assert.strictEqual(out, `started sync (pid ${pid})\n`, "--start returns only once sync.pid names the loop");
    const group = p => execFileSync("ps", ["-p", String(p), "-o", "pgid="], { encoding: "utf8" }).trim();
    assert.strictEqual(group(pid), String(pid), "the loop leads a process group of its own");
    endOwn([own]); // what Codex does to a command that ended
    fs.rmSync(path.join(h.dir, "live.js"), { force: true });
    await until("a cycle after the command was gone", () => fs.existsSync(path.join(h.dir, "live.js")));
    assert.strictEqual(h.pid(), pid);
    assert.ok(fs.existsSync(path.join(h.dir, "sync.log")), "the loop's output goes to sync.log");
    // A second --start changes nothing, as a second loop does.
    const again = execFileSync(process.execPath, [path.join(h.dir, "sync.cjs"), "--start"], { encoding: "utf8", env });
    assert.strictEqual(again, `sync already running (pid ${pid})\n`);
    assert.strictEqual(h.pid(), pid);
  } finally { h.stop(); }
  assert.strictEqual(h.pid(), 0);
});

test("--start says so and exits 1 when the loop ends before it runs, and points to its log", { timeout: 120000 }, async t => {
  const h = hub(t);
  fs.mkdirSync(path.join(h.dir, "sync.pid")); // the loop cannot write its pid there
  const r = spawnSync(process.execPath, [path.join(h.dir, "sync.cjs"), "--start"], { encoding: "utf8" });
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.stdout, `not started: the sync ended at once; its last output is in ${path.join(h.dir, "sync.log")}\n`);
  assert.match(fs.readFileSync(path.join(h.dir, "sync.log"), "utf8"), /EISDIR/);
});

test("--stop ends this hub's sync and leaves a pid that is not a sync alone", { timeout: 120000 }, async t => {
  const h = hub(t);
  const stop = () => require("node:child_process").execFileSync(process.execPath, [path.join(h.dir, "sync.cjs"), "--stop"], { encoding: "utf8" });
  const k = h.start();
  await until("the sync to write sync.pid", () => h.pid() === k.pid);
  assert.match(stop(), /stopped sync/);
  assert.strictEqual(await k.done, 0);
  assert.strictEqual(h.pid(), 0, "the stopped sync removed sync.pid");

  const other = h.other();
  let gone = false;
  other.on("exit", () => { gone = true; });
  fs.writeFileSync(path.join(h.dir, "sync.pid"), String(other.pid));
  assert.match(stop(), /no sync running/);
  await sleep(200);
  assert.strictEqual(gone, false, "--stop ended a program that is not a sync");
});

// Issue #139: the first cycle of a sync with a hubWorktree asks git for the common dir, a call that blocks the sync, so
// its SIGTERM handler runs only once git answers. A --stop that returned at once let the start after it find the old
// sync still in sync.pid and exit as already running, leaving the hub with no sync.
test("--stop returns once the sync has ended, even while the sync waits on a call that blocks it", { timeout: 120000 }, async t => {
  const h = hub(t);
  const bin = path.join(h.top, "bin"), wt = path.join(h.top, "wt"), asked = path.join(wt, "git-asked");
  fs.mkdirSync(bin);
  fs.mkdirSync(wt);
  // A git that takes its time, as a slow disk or a hung git does.
  fs.symlinkSync(path.join(__dirname, "fixtures", "slow-git.sh"), path.join(bin, "git"));
  fs.writeFileSync(path.join(h.dir, "state.js"), `window.HUB_STATE = { v: 2, runtime: "claude-app", hubWorktree: ${JSON.stringify(wt)}, lanes: [] };\n`);
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const k = h.start("100", env);
  await until("the sync to ask git", () => {
    if (fs.existsSync(asked)) return true;
    if (k.exitCode !== null || k.out.includes("vera-hubs:")) assert.fail("Git fixture did not start: " + k.out);
    return false;
  });
  assert.match(h.stop(env), /stopped sync/);
  assert.strictEqual(h.pid(), 0, "the sync had not ended when --stop returned");
  const next = h.start("100", env);
  await until("the sync started right after --stop to write sync.pid", () => h.pid() === next.pid);
  assert.strictEqual(await k.done, 0);
  assert.doesNotMatch(next.out, /already running/);
});

test("--stop says so and exits 1 when the sync has not ended in time, and ends nothing else", { timeout: 120000 }, async t => {
  const h = hub(t);
  // A sync.cjs that ignores SIGTERM, run as `node sync.cjs` from its own folder, which --stop recognises as a sync.
  const own = h.dir, file = path.join(own, "sync.cjs");
  fs.writeFileSync(file, `process.on("SIGTERM", () => {}); require("fs").writeFileSync("ready", ""); setTimeout(() => {}, 300000);\n`);
  const k = spawn(process.execPath, ["sync.cjs"], { cwd: own });
  h.kids.push(k);
  let gone = false;
  k.on("exit", () => { gone = true; });
  // A PID exists before Node has installed the signal handler.
  await until("the stubborn sync to install its handler", () => fs.existsSync(path.join(own, "ready")));
  fs.copyFileSync(SYNC, file);
  fs.writeFileSync(path.join(h.dir, "sync.pid"), String(k.pid));
  let r;
  try { h.stop({ VERA_STOP_MS: "500" }); } catch (e) { r = e; }
  assert.ok(r, "--stop exited 0");
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, new RegExp(`not stopped: sync \\(pid ${k.pid}\\) still runs`));
  assert.doesNotMatch(r.stdout, /stopped sync/);
  await sleep(200);
  assert.strictEqual(gone, false, "--stop forced the sync to end");
});

// Without a UTF-8 locale, as in a shell started from a GUI app, ps escapes the bytes of a path outside ASCII.
const NO_LOCALE = { LANG: "", LC_ALL: "C" };
const UTF8 = { LANG: "", LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" };

test("a hub folder with a non-ASCII name and a space: --stop ends its sync and a second sync exits, with no locale set", { timeout: 120000 }, async t => {
  const h = hub(t, "허브 h (2)");
  const first = h.start("100", NO_LOCALE);
  await until("the first sync to write sync.pid", () => h.pid() === first.pid);
  const second = h.start("100", NO_LOCALE);
  await until("one of the two syncs to exit", () => second.code !== undefined || first.code !== undefined);
  assert.strictEqual(second.code, 0, `the second sync runs on: ${second.out}`);
  assert.match(second.out, /sync already running/);
  assert.strictEqual(first.code, undefined, "the first sync keeps running");
  assert.match(h.stop(NO_LOCALE), /stopped sync/);
  assert.strictEqual(await first.done, 0);
});

// The sync's own folder is the real path, while ps shows the path it was started with.
test("a hub folder reached through a link: --stop ends its sync", { timeout: 120000 }, async t => {
  const h = hub(t, "hub");
  const link = path.join(path.dirname(h.dir), "link");
  fs.symlinkSync(h.dir, link);
  const k = h.start("100", {}, link);
  await until("the sync to write sync.pid", () => h.pid() === k.pid);
  assert.match(h.stop({}, link), /stopped sync/);
  assert.strictEqual(await k.done, 0);
});

// macOS reaches one folder by its name in NFC or in NFD, and a hub may type one form once and the other later. Elsewhere
// the two forms are two names, so a link stands in.
test("a hub folder named in NFC by the sync and in NFD by --stop, or the other way: --stop ends its sync", { timeout: 120000 }, async t => {
  for (const from of ["NFC", "NFD"]) {
    const h = hub(t, "허브".normalize("NFC"));
    const nfd = path.join(path.dirname(h.dir), "허브".normalize("NFD"));
    if (!fs.existsSync(nfd)) fs.symlinkSync(h.dir, nfd);
    const [run, stop] = from === "NFC" ? [h.dir, nfd] : [nfd, h.dir];
    const k = h.start("100", {}, run);
    await until("the sync to write sync.pid", () => h.pid() === k.pid);
    assert.match(h.stop({}, stop), /stopped sync/, `started in ${from}`);
    assert.strictEqual(await k.done, 0);
  }
});

// The pid in sync.pid can belong to another hub's sync after a reboot. Two names that differ only outside ASCII must
// still be told apart, whatever locale the hub's shell has.
test("two hub folders whose names differ only outside ASCII do not take each other's sync for their own, with and without a locale", { timeout: 120000 }, async t => {
  for (const env of [NO_LOCALE, UTF8]) {
    const a = hub(t, "알림 설정");
    const b = hub(t, "결제 개편", a);
    const kb = b.start("100", env);
    await until("the other hub's sync", () => b.pid() === kb.pid);
    fs.writeFileSync(path.join(a.dir, "sync.pid"), String(kb.pid));
    assert.match(a.stop(env), /no sync running/, `--stop ended the other hub's sync, LC_ALL=${env.LC_ALL}`);
    const ka = a.start("100", env);
    await until("this hub's sync to take sync.pid", () => a.pid() === ka.pid);
    assert.strictEqual(kb.code, undefined, "the other hub's sync still runs");
  }
});

test("a sync.pid that names another hub's sync does not stop this hub's sync from starting", { timeout: 120000 }, async t => {
  const a = hub(t), b = hub(t);
  const kb = b.start();
  await until("the other hub's sync", () => b.pid() === kb.pid);
  fs.writeFileSync(path.join(a.dir, "sync.pid"), String(kb.pid));
  const ka = a.start();
  await until("this hub's sync to take sync.pid", () => a.pid() === ka.pid);
});

// Issue #1048: whom --stop and a new --wait signal. A number that sync.pid kept can belong to any program by now, and one that holds the path of this hub's sync.cjs is no
// sync for that. A program that stands for another one is a real tail or node that SIGALRM ends after two minutes: an alarm outlives the exec.
for (const channel of [".", "canary"]) {
  const setup = (t, name = "hub", beside) => {
    const h = hub(t, name, beside), file = path.join(h.dir, "sync.cjs"), env = { ...process.env, VERA_CYCLE_MS: "100", VERA_TRANSCRIPTS: path.join(h.dir, "transcripts"), VERA_UPDATE_CHECK: "0" };
    fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates/sync.cjs"), file);
    const keep = k => { h.kids.push(k); return k; };
    // argv: what ps shows of it, the name of the program first.
    const program = (real, argv, more = {}) => keep(spawn("/usr/bin/perl", ["-e", "alarm 120; my $real = shift; exec { $real } @ARGV", real, ...argv], { stdio: "ignore", env, ...more }));
    // With a limit: a start that takes the running sync for none becomes the loop itself, and never returns.
    const run = (arg, more = {}, via = file) => { const r = spawnSync(process.execPath, [via, ...arg], { encoding: "utf8", timeout: 30000, env: { ...env, ...more } }); return { code: r.status, said: r.stdout.trim() }; };
    // A ps or an lsof, first on PATH, that says something else than the real one.
    const tool = (name, body) => { const bin = fs.mkdtempSync(path.join(h.top, "bin-")); fs.writeFileSync(path.join(bin, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 }); return { PATH: bin + path.delimiter + process.env.PATH }; };
    const shown = async (k, text) => until("ps to show " + text, () => spawnSync("/bin/ps", ["-p", String(k.pid), "-o", "command="], { encoding: "utf8", env: { ...process.env, ...UTF8 } }).stdout.normalize("NFC").trim() === text.normalize("NFC"));
    return { ...h, file, program, run, tool, shown, names: (k, at = "sync.pid") => fs.writeFileSync(path.join(h.dir, at), String(k.pid)), blind: { "fails": tool("ps", "exit 1"), "never answers": tool("ps", "exec sleep 600") } };
  };
  const lives = async k => { await sleep(200); return k.exitCode === null && k.signalCode === null; };
  const TAIL = "/usr/bin/tail", NODE = process.execPath, TAKEN = pid => ({ code: 0, said: "no sync running: pid " + pid + " was taken out of sync.pid, and a loop of this hub that still runs under it ends at its next look" });
  // A program that stands for a process started as `node sync.cjs` in the hub folder: node read its file before the real one is back.
  const standIn = async (h, ...args) => {
    const real = fs.readFileSync(h.file), ready = path.join(h.dir, "ready");
    fs.writeFileSync(h.file, 'const fs = require("fs"); process.on("SIGTERM", () => { fs.rmSync("sync.pid", { force: true }); process.exit(0); }); fs.writeFileSync("ready", ""); setTimeout(() => process.exit(1), 120000);\n');
    const k = h.program(NODE, ["node", "sync.cjs", ...args], { cwd: h.dir });
    await until("the stand-in to run", () => fs.existsSync(ready));
    fs.writeFileSync(h.file, real);
    return k;
  };

  test(channel + ": --stop ends no program that only names this hub's sync.cjs, and no sync of a hub with a longer name, and a start after it runs", { timeout: 120000 }, async t => {
    const h = setup(t), editor = path.join(h.top, "editor.js"), named = path.join(h.top, "node"), project = path.join(h.top, "project");
    fs.mkdirSync(project);
    for (const file of [editor, named, path.join(project, "sync.cjs")]) fs.writeFileSync(file, "setTimeout(() => process.exit(0), 120000);\n");
    const others = [[TAIL, [TAIL, "-f", h.file]], [TAIL, ["vim", "-f", h.file]], [NODE, [NODE, editor, h.file]], [NODE, [NODE, "-e", "setTimeout(() => process.exit(0), 120000)", h.file]], [NODE, [NODE, h.file, "--wait"]],
      [TAIL, [TAIL, "-f", named, h.file]], [NODE, [NODE, named, h.file]], ["/bin/sh", ["/bin/sh", "-c", "sleep 120; : " + NODE + " " + h.file]], [NODE, ["node", "sync.cjs"], { cwd: project }], [NODE, ["node", "./sync.cjs"], { cwd: setup(t, "hub-3", h).dir }],
      ...["hub 2", "hub-2"].map(name => [NODE, [NODE, setup(t, name, h).file]])];
    for (const [real, argv, more] of others) {
      const k = h.program(real, argv, more), text = argv.join(" ");
      await h.shown(k, text);
      h.names(k);
      assert.deepStrictEqual([h.run(["--stop"]), await lives(k)], [TAKEN(k.pid), true], text);
      const { code, said } = h.run(["--start"]);
      assert.deepStrictEqual([code, said, await lives(k)], [0, "started sync (pid " + h.pid() + ")", true], text);
      assert.match(h.run(["--stop"]).said, /^stopped sync/);
    }
  });

  for (const how of ["fails", "never answers"]) test(channel + ": with a ps that " + how + " --stop ends nothing and says so, and no start runs a second sync", { timeout: 120000 }, async t => {
    const h = setup(t), other = h.other();
    h.names(other);
    const left = async k => {
      const { code, said } = h.run(["--stop"], h.blind[how]);
      assert.deepStrictEqual([code, await lives(k), h.pid()], [1, true, k.pid], said);
      assert.match(said, new RegExp("^not stopped: .*\\bpid " + k.pid + "\\b.*left alone[^\n]*$"));
    };
    await left(other);
    const own = h.start();
    await until("the sync to write sync.pid", () => h.pid() === own.pid);
    await left(own);
    for (const arg of [[], ["--start"]]) assert.deepStrictEqual([h.run(arg, h.blind[how]), h.pid(), await lives(own)], [{ code: 0, said: "sync already running (pid " + own.pid + ")" }, own.pid, true], arg.join());
    assert.match(h.run(["--stop"]).said, /^stopped sync/);
  });

  test(channel + ": --stop ends a sync in each form it is started in, also once its Node is gone", { timeout: 120000 }, async t => {
    const h = setup(t, "허브 h (2)".normalize("NFC")), link = path.join(h.top, "link"), spaced = path.join(h.top, "my tools", "node"), nfd = path.join(h.top, path.basename(h.dir).normalize("NFD"));
    fs.symlinkSync(h.dir, link), fs.mkdirSync(path.dirname(spaced)), fs.symlinkSync(NODE, spaced);
    if (!fs.existsSync(nfd)) fs.symlinkSync(h.dir, nfd);
    // A Node by another name is known as the one that runs --stop: --start runs the loop by that name.
    const renamed = path.join(h.top, "renamed.cjs");
    fs.writeFileSync(renamed, 'process.execPath = "/opt/bin/nodejs";\n');
    const forms = { "by hand": [["node", h.file]], "in the folder": [["node", "sync.cjs"], { cwd: h.dir }], "in the folder, with ./": [["node", "./sync.cjs"], { cwd: h.dir }], "in the folder, stopped by its name in NFD": [["node", "sync.cjs"], { cwd: h.dir }, {}, path.join(nfd, "sync.cjs")], "through a link": [["node", path.join(link, "sync.cjs")], {}, {}, path.join(link, "sync.cjs")],
      "in NFD": [["node", path.join(nfd, "sync.cjs")]], "by a Node in a folder with a space": [[spaced, h.file]], "by a Node that is gone": [["/gone/node", h.file]], "by a Node that is gone from a folder with a space": [["/gone for good/node", h.file]],
      "by a Node with another name": [["/opt/bin/nodejs", h.file], {}, { NODE_OPTIONS: "--require=" + JSON.stringify(renamed) }] };
    for (const [form, [argv, more, env, via]] of Object.entries(forms)) {
      const k = h.program(NODE, argv, more);
      await until(form + ": the sync to write sync.pid", () => h.pid() === k.pid);
      await h.shown(k, argv.join(" "));
      assert.deepStrictEqual(h.run(["--stop"], env, via), { code: 0, said: "stopped sync (pid " + k.pid + ")" }, form);
      await until(form + ": its end", () => k.exitCode === 0);
    }
    const { code } = h.run(["--start"]), pid = h.pid();
    assert.deepStrictEqual([code, h.run(["--stop"])], [0, { code: 0, said: "stopped sync (pid " + pid + ")" }], "--start");
  });

  test(channel + ": a loop started in a form that --stop does not know is not signalled, and ends by itself once sync.pid does not name it", { timeout: 120000 }, async t => {
    const h = setup(t), k = h.program(NODE, [NODE, "--no-warnings", h.file]);
    await until("the sync to write sync.pid", () => h.pid() === k.pid);
    assert.deepStrictEqual(h.run(["--stop"]), TAKEN(k.pid));
    await until("its end", () => k.exitCode === 0);
    assert.deepStrictEqual(h.run(["--stop"]), { code: 0, said: "no sync running" }, "nothing is said of a number that is not there");
  });

  test(channel + ": a relative sync.cjs is left alone when lsof does not tell its folder, and a ps that cuts a line at a width is asked for the whole one", { timeout: 120000 }, async t => {
    const h = setup(t), k = await standIn(h);
    h.names(k);
    // The last four are paths that lsof did not give plain: it escapes some names, and adds why it could not look at a folder.
    for (const body of ["exit 1", "exec sleep 600", "printf '%s\\n' 'n/x/a\\\\b'", "echo 'n/x/a^Ab'", "echo 'n/x/hub (stat: Permission denied)'", "echo 'n/x/hub (nas:/export (1))'"]) {
      const { code, said } = h.run(["--stop"], h.tool("lsof", body));
      assert.deepStrictEqual([code, await lives(k), h.pid()], [1, true, k.pid], said);
      assert.match(said, new RegExp("^not stopped: .*\\bpid " + k.pid + "\\b.*left alone"));
    }
    assert.match(h.run(["--stop"]).said, /^stopped sync/);
    const own = h.start();
    await until("the sync to write sync.pid", () => h.pid() === own.pid);
    assert.deepStrictEqual(h.run(["--stop"], h.tool("ps", 'case " $* " in *" -ww "*) exec /bin/ps "$@";; esac; /bin/ps "$@" | cut -c1-40')), { code: 0, said: "stopped sync (pid " + own.pid + ")" });
  });

  // The names are those of the main thread of Node on Linux, in src/node.cc of each line: none is set in 22, so it is the file's; MainThread in 24; node-MainThread in 26. NodeMain stands for one to come.
  test(channel + ": where ps names the program alone by a short name, as on Linux, only one that can be no Node tells another program", { timeout: 120000 }, async t => {
    const h = setup(t), named = path.join(h.top, "node"), spaced = path.join(h.top, "my tools", "node"), says = name => h.tool("ps", 'case " $* " in *comm=*) echo ' + name + ';; *) exec /bin/ps "$@";; esac');
    fs.writeFileSync(named, "setTimeout(() => process.exit(0), 120000);\n"), fs.mkdirSync(path.dirname(spaced)), fs.symlinkSync(NODE, spaced);
    const tail = h.program(TAIL, [TAIL, "-f", named, h.file]);
    await h.shown(tail, [TAIL, "-f", named, h.file].join(" "));
    h.names(tail);
    assert.deepStrictEqual([h.run(["--stop"], says("tail")), await lives(tail)], [TAKEN(tail.pid), true]);
    for (const name of ["node", "MainThread", "node-MainThread", "NodeMain"]) {
      const other = h.program(NODE, [NODE, named, h.file]);
      await h.shown(other, [NODE, named, h.file].join(" "));
      h.names(other);
      assert.deepStrictEqual([h.run(["--stop"], says(name)).code, await lives(other), h.pid()], [1, true, other.pid], name);
      const own = (fs.rmSync(path.join(h.dir, "sync.pid")), h.program(NODE, [spaced, h.file]));
      await until("the sync to write sync.pid", () => h.pid() === own.pid);
      assert.deepStrictEqual(h.run(["--stop"], says(name)), { code: 0, said: "stopped sync (pid " + own.pid + ")" }, name);
    }
  });

  test(channel + ": a relative sync.cjs in a folder that is gone is another program's", { timeout: 120000 }, async t => {
    const h = setup(t), gone = path.join(h.top, "gone");
    fs.mkdirSync(gone), fs.writeFileSync(path.join(gone, "sync.cjs"), 'require("fs").writeFileSync("ready", ""); setTimeout(() => process.exit(0), 120000);\n');
    const k = h.program(NODE, ["node", "sync.cjs"], { cwd: gone });
    await until("it to run", () => fs.existsSync(path.join(gone, "ready")));
    fs.rmSync(gone, { recursive: true });
    for (const name of ["", "gone", "hub (1)", "my (old) hub"]) { // a name: as lsof says it on Linux
      h.names(k);
      assert.deepStrictEqual([h.run(["--stop"], name && h.tool("lsof", "echo 'n" + path.join(h.top, name) + " (deleted)'")), await lives(k)], [TAKEN(k.pid), true], name);
    }
  });

  test(channel + ": a sync that ends right after ps told of it counts as stopped", { timeout: 120000 }, async t => {
    const h = setup(t);
    assert.strictEqual(h.run(["--start"]).code, 0); // no child of this test, whose number would live on until it is waited for
    const pid = h.pid();
    assert.deepStrictEqual(h.run(["--stop"], h.tool("ps", '/bin/ps "$@"; kill -9 ' + pid + "; while kill -0 " + pid + " 2> /dev/null; do :; done")), { code: 0, said: "stopped sync (pid " + pid + ")" });
  });

  test(channel + ": a new --wait ends the older one of this hub and no other program, and none when ps does not tell", { timeout: 120000 }, async t => {
    const h = setup(t), wait = ms => h.program(NODE, [NODE, h.file, "--wait"], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(h.dir, "transcripts"), VERA_WAIT_MS: ms } });
    const holds = k => until("the wait to write wait.pid", () => { try { return fs.readFileSync(path.join(h.dir, "wait.pid"), "utf8") === String(k.pid); } catch { return false; } });
    // In a closed hub a wait ends by itself, and only after it ended the older one.
    const closed = is => fs.writeFileSync(path.join(h.dir, "state.js"), STATE(is)), past = env => assert.deepStrictEqual(h.run(["--wait"], env), { code: 0, said: "closed" });
    closed(true);
    const editor = path.join(h.top, "editor.js");
    fs.writeFileSync(editor, "setTimeout(() => process.exit(0), 120000);\n");
    for (const [real, argv] of [[TAIL, [TAIL, "-f", h.file]], [TAIL, ["vim", "-f", h.file, "--wait"]], [NODE, [NODE, editor, h.file, "--wait"]], ...["hub 2", "hub-2"].map(name => [NODE, [NODE, setup(t, name, h).file, "--wait"]])]) {
      const k = h.program(real, argv);
      await h.shown(k, argv.join(" "));
      h.names(k, "wait.pid");
      past();
      assert.ok(await lives(k), argv.join(" "));
    }
    closed(false);
    const first = wait("60000");
    await holds(first);
    const second = wait("60000"); // neither looks again within this test, so only the signal ends one
    await holds(second);
    await until("the first wait to leave", () => first.exitCode === 3);
    const k = await standIn(h, "--wait"); // it reads no state.js
    h.names(k, "wait.pid");
    closed(true);
    past(h.blind.fails);
    assert.ok(await lives(k), "ps did not say what it is");
    h.names(k, "wait.pid");
    past();
    await until("its end once ps tells", () => k.exitCode === 0);
  });
}

// vera-hubs in the git common dir of hubWorktree lists the open hubs; scripts/compacted.cjs reads it after a compaction.
function repoWithRegistry(t, lines) {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-repo-")));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", repo]);
  const file = path.join(repo, ".git", "vera-hubs");
  if (lines) fs.writeFileSync(file, lines.join("\n") + "\n");
  const read = () => { try { return fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { return null; } };
  return { repo, file, read };
}
const OPEN_IN = (repo, closed) => `window.HUB_STATE = { v: 2, runtime: "claude-app", hubWorktree: ${JSON.stringify(repo)}, lanes: []${closed ? ", closed: true" : ""} };\n`;

test("the loop adds its hub folder to vera-hubs, drops folders without a state.js, and takes its line out at closed: true", { timeout: 120000 }, async t => {
  const h = hub(t), live = hub(t);
  const stale = path.join(live.dir, "gone");
  const r = repoWithRegistry(t, [stale, live.dir]);
  fs.writeFileSync(path.join(h.dir, "state.js"), OPEN_IN(r.repo, false));
  const k = h.start();
  await until("the hub folder in vera-hubs", () => (r.read() || []).includes(h.dir));
  assert.deepStrictEqual(r.read(), [live.dir, h.dir], "the stale line is dropped, the other hub's line kept");
  fs.writeFileSync(path.join(h.dir, "state.js"), OPEN_IN(r.repo, true));
  assert.strictEqual(await k.done, 0);
  assert.deepStrictEqual(r.read(), [live.dir]);
  assert.deepStrictEqual(fs.readdirSync(path.join(r.repo, ".git")).filter(f => f.includes("vera-hubs")), ["vera-hubs"], "no temp file left");
});

test("the last hub to close removes vera-hubs, and a hub without hubWorktree writes none", { timeout: 120000 }, async t => {
  const h = hub(t);
  const r = repoWithRegistry(t, null);
  fs.writeFileSync(path.join(h.dir, "state.js"), OPEN_IN(r.repo, false));
  const k = h.start();
  await until("the hub folder in vera-hubs", () => (r.read() || []).includes(h.dir));
  fs.writeFileSync(path.join(h.dir, "state.js"), OPEN_IN(r.repo, true));
  assert.strictEqual(await k.done, 0);
  assert.strictEqual(r.read(), null, "vera-hubs is removed once empty");

  const none = hub(t); // STATE(false): no hubWorktree, as on the Claude app
  const k2 = none.start();
  await until("a cycle", () => fs.existsSync(path.join(none.dir, "live.js")));
  await sleep(300);
  fs.writeFileSync(path.join(none.dir, "state.js"), STATE(true));
  assert.strictEqual(await k2.done, 0);
  assert.strictEqual(r.read(), null);
  assert.doesNotMatch(k2.out, /vera-hubs/, "no hubWorktree is not an error");
});

test("the loop puts its line back when vera-hubs is removed or rewritten without it", { timeout: 120000 }, async t => {
  const h = hub(t), other = hub(t);
  const r = repoWithRegistry(t, null);
  fs.writeFileSync(path.join(h.dir, "state.js"), OPEN_IN(r.repo, false));
  h.start();
  await until("the hub folder in vera-hubs", () => (r.read() || []).includes(h.dir));
  fs.rmSync(r.file); // removed by hand
  await until("the line back after the file was removed", () => (r.read() || []).includes(h.dir));
  assert.deepStrictEqual(r.read(), [h.dir]);
  fs.writeFileSync(r.file, other.dir + "\n"); // another hub's loop rewrote the file at the same moment, without this line
  await until("the line back after a rewrite without it", () => (r.read() || []).includes(h.dir));
  assert.deepStrictEqual(r.read(), [other.dir, h.dir], "the other hub's line is kept");
});

test("the loop drops the line of a hub folder whose state.js reads closed: true, and keeps one it cannot read", { timeout: 120000 }, async t => {
  const h = hub(t), closed = hub(t), broken = hub(t), live = hub(t);
  fs.writeFileSync(path.join(closed.dir, "state.js"), STATE(true));
  fs.writeFileSync(path.join(broken.dir, "state.js"), "window.HUB_STATE = { closed: ");
  const r = repoWithRegistry(t, [closed.dir, broken.dir, live.dir]);
  fs.writeFileSync(path.join(h.dir, "state.js"), OPEN_IN(r.repo, false));
  h.start();
  await until("the hub folder in vera-hubs", () => (r.read() || []).includes(h.dir));
  assert.deepStrictEqual(r.read(), [broken.dir, live.dir, h.dir]);
});

// live.js beyond the loop's bookkeeping: when state.js was written, and what gh said last when it cannot be asked.
test("live.js says when state.js was written, and a PR that gh cannot read keeps its last answer and its error until gh runs again", { timeout: 120000 }, async t => {
  const h = hub(t);
  const bin = path.join(h.dir, "bin"), ok = path.join(h.dir, "gh-ok"), stateFile = path.join(h.dir, "state.js");
  fs.mkdirSync(bin);
  fs.writeFileSync(ok, "");
  const answer = JSON.stringify({ state: "OPEN", mergeStateStatus: "CLEAN", reviewDecision: "", headRefOid: "abc", statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }] });
  fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh\n[ -f "$GH_OK" ] || { echo "HTTP 502" >&2; exit 1; }\necho '${answer}'\n`, { mode: 0o755 });
  fs.writeFileSync(stateFile, `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "claude-app", lanes: [{ items: [{ id: "N1", status: "pr", pr: 7 }] }] })};\n`);
  h.start("60", { PATH: bin + path.delimiter + process.env.PATH, GH_OK: ok });
  const first = await until("the PR in live.js", () => { const l = readLive(h.dir); return l && l.prs && l.prs.N1 && l; });
  assert.strictEqual(first.stateAt, new Date(fs.statSync(stateFile).mtimeMs).toISOString(), "the time state.js was written");
  assert.deepStrictEqual([first.prs.N1.ci, first.prs.N1.state, first.prs.N1.stale], ["pass", "OPEN", undefined]);
  assert.ok(!Number.isNaN(Date.parse(first.prs.N1.at)), "each answer carries the time it was read");
  assert.strictEqual(first.errors.length, 0, JSON.stringify(first.errors));

  fs.rmSync(ok); // gh fails from here on
  const failedAt = Date.now();
  await until("the kept answer", () => { const l = readLive(h.dir); return l && l.prs.N1 && l.prs.N1.stale; });
  // gh runs every fourth cycle: over the cycles between two runs the answer and the error must both still be there.
  const seen = new Map();
  await until("eight more cycles", () => { const l = readLive(h.dir); if (l) seen.set(l.at, l); return seen.size >= 8; });
  for (const l of seen.values()) {
    assert.deepStrictEqual([l.prs.N1.ci, l.prs.N1.state, l.prs.N1.stale], ["pass", "OPEN", true], "the last answer, marked stale");
    assert.ok(Date.parse(l.prs.N1.at) <= failedAt, "with the time it was read, not the time of the failure");
    assert.deepStrictEqual(l.errors.filter(e => e.startsWith("gh pr view 7 (N1): ")).length, 1, `the error stays between gh runs, once: ${JSON.stringify(l.errors)}`);
  }

  fs.writeFileSync(ok, ""); // and gh answers again
  const back = await until("a fresh answer", () => { const l = readLive(h.dir); return l && l.prs.N1 && !l.prs.N1.stale && l; });
  assert.ok(Date.parse(back.prs.N1.at) >= failedAt && back.errors.length === 0, "a fresh answer replaces the kept one and clears the error");
});

// One hub can hold an item in the app's repo and one in the infrastructure's, and the two pull requests can have one number.
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]])
  test(`live.js keeps what gh said of each item's own pull request, in two repos with one number (${channel})`, { timeout: 120000 }, async t => {
    const h = hub(t), bin = path.join(h.dir, "bin"), at = o => { const l = readLive(h.dir); return l && Object.keys(l.prs).length && o(l) ? l : null; };
    fs.copyFileSync(path.join(__dirname, "..", folder, "hub", "templates", "sync.cjs"), path.join(h.dir, "sync.cjs"));
    fs.mkdirSync(bin);
    const gh = fakeGh(bin), write = pr => fs.writeFileSync(path.join(h.dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "claude-app", repo: "acme/app",
      lanes: [{ items: [{ id: "N1", status: "ready", pr }, { id: "N2", status: "ready", pr: 7, repo: "acme/infra" }] }] })};\n`);
    const says = l => ["N1", "N2"].map(id => l.prs[id] && [l.prs[id].merge, l.prs[id].stale]);
    gh("acme/app", 7, {});
    gh("acme/infra", 7, { mergeStateStatus: "DIRTY" });
    write(7);
    h.start("60", { PATH: bin + path.delimiter + process.env.PATH });
    assert.deepStrictEqual(says(await until("both answers", () => at(() => true))), [["CLEAN", undefined], ["DIRTY", undefined]]);
    gh("acme/infra", 7, null);
    assert.deepStrictEqual(says(await until("one failed call", () => at(l => l.errors.length))), [["CLEAN", undefined], ["DIRTY", true]], "only the pull request gh could not read is stale");
    assert.match(readLive(h.dir).errors.join(), /^gh pr view 7 \(N2\): /, "the error says whose");
    // A new worker opened a pull request of its own for N1, and gh cannot read it yet.
    write(8);
    assert.deepStrictEqual(says(await until("the new number", () => at(l => l.errors.some(e => e.startsWith("gh pr view 8 (N1): "))))), [undefined, ["DIRTY", true]], "nothing of the old pull request");
  });

// While Orca does not answer, live.js keeps what the workers did last, under the time of the new cycle: only a mark tells the page that it is old.
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]])
  test(`live.js marks the workers it kept while orca worktree ps fails, and drops the mark once it answers again (${channel})`, { timeout: 120000 }, async t => {
    const h = hub(t), bin = path.join(h.dir, "bin"), ok = path.join(h.dir, "ps.json"), at = o => { const l = readLive(h.dir); return l && o(l) ? l : null; };
    fs.copyFileSync(path.join(__dirname, "..", folder, "hub", "templates", "sync.cjs"), path.join(h.dir, "sync.cjs"));
    fs.mkdirSync(bin);
    const answer = tool => { fs.writeFileSync(ok + ".tmp", JSON.stringify({ result: { worktrees: [{ path: "/w/n1", agents: [{ state: "working", updatedAt: Date.now(), toolName: tool }] }] } })); fs.renameSync(ok + ".tmp", ok); };
    fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\n[ "$1 $2" = "worktree ps" ] || { echo '{}'; exit; }\ncat "$PS_OK" 2>/dev/null || { echo "runtime unavailable" >&2; exit 1; }\n`, { mode: 0o755 });
    answer("Read");
    fs.writeFileSync(path.join(h.dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", lanes: [{ items: [{ id: "N1", status: "active" }] }], workers: [{ item: "N1", tone: "active", path: "/w/n1" }] })};\n`);
    h.start("60", { PATH: bin + path.delimiter + process.env.PATH, PS_OK: ok });
    const first = await until("the worker in live.js", () => at(l => l.workers.N1));
    assert.deepStrictEqual([first.workers.N1.state, first.workers.N1.tool, first.workersStale], ["working", "Read", undefined]);

    fs.rmSync(ok); // ps fails from here on
    const failed = await until("a cycle whose ps failed", () => at(l => l.errors.some(e => e.startsWith("orca worktree ps: "))));
    assert.strictEqual(failed.workersStale, true, "the reading is marked as an old one");
    assert.strictEqual(JSON.stringify(failed.workers), JSON.stringify(first.workers), "and is the last good one");

    answer("Bash"); // and answers again
    const back = await until("a new reading", () => at(l => l.workers.N1.tool === "Bash"));
    assert.strictEqual(back.workersStale, undefined, "a new reading is no old one");
  });
