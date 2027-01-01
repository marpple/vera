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

const COPIES = { Stable: "skills/hub/templates/sync.cjs", Canary: "canary/skills/hub/templates/sync.cjs" };
const GONE_S = 60, SILENT_S = 240, LIMITS = { VERA_LOST_MS: GONE_S * 1000, VERA_SILENT_MS: SILENT_S * 1000 };
const NO_NAP = { VERA_NAP_MS: "1e12" }; // pass() jumps the clock, which a sync takes for a computer that slept
const both = (title, fn) => test(title, { concurrency: 2, timeout: 120000 }, async t => { await Promise.all(Object.keys(COPIES).map(name => t.test(name, s => fn(s, COPIES[name])))); });

// A hub folder with a running loop. orca({ hub, worker, seen, shell }): what Orca lists from now on, the hub's session and the worker's state; null: it
// gives no answer. closed: the Run names no terminal; stale: Orca knows its terminal no more; shell: the agent Orca knows in it; noRun, noShow: no answer about the Run or the terminal. hang(name): that command of orca, or `claude`, never ends, takes no SIGTERM and has a process of its own; hung(): those that run.
async function hub(t, file, { env = { ...LIMITS, ...NO_NAP }, state = {}, first = { hub: true } } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-lost-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), repo = path.join(top, "repo"), at = name => path.join(bin, name);
  for (const d of [dir, bin, repo]) fs.mkdirSync(d);
  const put = (to, text, mode = 0o644) => { fs.writeFileSync(to + ".tmp", text, { mode }); fs.renameSync(to + ".tmp", to); };
  const runs = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const pids = () => { try { return fs.readFileSync(at("hung"), "utf8").split(/\s+/).filter(Boolean).map(Number); } catch { return []; } };
  const script = (name, last) => put(at(name), `#!/bin/sh\nf="${bin}/${name === "orca" ? "$2" : name}"\nif [ -f "$f.hang" ]; then trap '' TERM; sleep 300 & echo "$$ $!" >> "${at("hung")}"; wait; fi\n${last}\n`, 0o755);
  script("orca", `[ -s "$f.json" ] || { echo "error: runtime_unavailable" >&2; exit 1; }\ncat "$f.json"; ! grep -q '"ok":false' "$f.json"`);
  for (const name of ["claude", "gh", "osascript"]) script(name, "echo '{}'");
  put(at("machine.cjs"), `const fs = require("fs"), now = Date.now, exists = fs.existsSync, read = name => { try { return fs.readFileSync(${JSON.stringify(bin + path.sep)} + name, "utf8"); } catch { return ""; } };
Date.now = () => now() + Number(read("ahead")) * 1000;
fs.existsSync = file => { if (String(file).endsWith("state.js") && read("throws")) throw new Error(read("throws")); return exists(file); };`);
  let ahead = 0;
  const now = () => Date.now() + ahead * 1000;
  const row = (address, o) => ({ address, paneKey: "tab:" + address, state: "done", stateStartedAt: now(), updatedAt: now(), mainAgent: { state: o?.state || "done", stateStartedAt: now() }, ...o });
  const orca = o => {
    const says = o && { ps: { worktrees: [{ path: repo, agents: o.hub ? [row("term_hub")] : [] }, { path: "/w/n1", agents: o.worker ? [row("term_n1", { state: o.worker, updatedAt: now() - (o.quiet || 0) * 1000 })] : [] }], truncated: !!o.cut },
      "run-show": { run: { id: "run_1", coordinator_handle: o.closed ? null : "term_hub" } }, "worker-list": { workers: [] }, "task-list": { tasks: [] }, inbox: { messages: [] }, show: { terminal: o.shell ? { agentIdentity: o.shell } : {} } };
    for (const [not, name] of [["noRun", "run-show"], ["noShow", "show"]]) if (o?.[not]) says[name] = null;
    for (const name of ["ps", "run-show", "worker-list", "task-list", "inbox", "show"]) put(at(name + ".json"), says?.[name] ? JSON.stringify(name === "show" && o.stale ? { ok: false, error: { code: "terminal_handle_stale" } } : { result: says[name] }) : "");
  };
  const S = { v: 2, runtime: "orca", runId: "run_1", lang: "en", title: "T", hubWorktree: repo, log: [], needs: [], lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "One", status: "active", phases: 1 }] }],
    workers: [{ item: "N1", path: "/w/n1", tone: "active" }], decisions: [{ id: "K1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] }], ...state };
  const write = () => put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S)};\n`);
  fs.copyFileSync(path.join(__dirname, "..", file), path.join(dir, "sync.cjs"));
  write();
  orca(first);
  const all = { ...process.env, PATH: [bin, "/usr/bin", "/bin"].join(path.delimiter), NODE_OPTIONS: `--require ${at("machine.cjs")}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: top, VERA_CACHE_DIR: path.join(top, "cache"), ...env };
  const cli = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env: all });
  const live = () => { const ctx = { window: {} }; try { vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); } catch {} return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE || {})); };
  const started = [], h = { dir, orca, write, cli, live, runs, put, at, env: all, pid: 0 };
  h.start = () => { const said = cli("--start"); h.pid = Number(fs.readFileSync(path.join(dir, "sync.pid"), "utf8")); started.push(h.pid); return said; };
  atEnd(t, async () => {
    for (const pid of [...started, ...pids()]) try { process.kill(pid, "SIGKILL"); } catch {}
    await until("all of it to exit before cleanup", () => ![...started, ...pids()].some(runs));
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  h.on = () => assert.ok(runs(h.pid), "the loop ended: " + JSON.stringify(live().ended));
  h.cycle = async () => { const last = live().at; await until("a cycle", () => { h.on(); const is = live().at; return is && is !== last; }); };
  h.next = async () => { await h.cycle(); await h.cycle(); return live(); }; // the second cycle began after this call
  h.pass = async seconds => { put(at("ahead"), String(ahead += seconds)); return h.next(); };
  h.ended = async why => {
    await until("the loop to end", () => !runs(h.pid)).catch(() => {});
    assert.ok(!runs(h.pid), "the loop still runs 30 s after its limit");
    const { ended, walk, focus } = live();
    assert.equal(ended?.why, why);
    assert.ok(Math.abs(Date.now() - Date.parse(ended.at)) < 60000, "and since when: " + ended.at);
    assert.deepEqual([walk, focus, fs.existsSync(path.join(dir, "sync.pid")), fs.existsSync(path.join(dir, "sync.port"))], [undefined, undefined, false, false], "no way to a server that is gone");
  };
  h.hang = name => put(at(name + ".hang"), "1");
  h.hung = () => pids().filter(runs);
  h.ask = () => { const { port, token } = live().walk; return fetch(`http://127.0.0.1:${port}/talk`, { method: "POST", body: JSON.stringify({ token, do: "ask", ref: "K1", text: "Why ten?" }) }).then(r => r.text()).catch(() => "cut off"); };
  h.start();
  await until("the pages' server", () => live().walk);
  return h;
}

both("once Orca says that the session is gone and no worker works, the loop ends after the limit, says so, and frees its port", async (t, file) => {
  await Promise.all([{ closed: true }, { stale: true }].map(async says => { // its terminal was closed; Orca started again and knows its terminal no more
    const h = await hub(t, file), { port } = h.live().walk;
    h.orca(says);
    await h.next();
    assert.equal((await h.pass(GONE_S - 20)).ended, undefined, "not before");
    h.put(h.at("ahead"), String(GONE_S + 20));
    await h.ended("gone");
    await assert.rejects(fetch(`http://127.0.0.1:${port}/dashboard.html`), "its port is free");
  }));
});

both("a worker at work keeps the loop of a hub that is gone; once it stopped, or gave no sign for the longer limit, the loop ends", async (t, file) => {
  const ends = [["it stopped", { worker: "done" }], ["it waits at a prompt", { worker: "waiting" }], ["no sign of it", { worker: "working", quiet: SILENT_S + 60 }]];
  await Promise.all(ends.map(async ([why, then]) => {
    const h = await hub(t, file);
    h.orca({ worker: "working" });
    await h.next();
    for (let k = 0; k < 2; k++) { assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, why); h.orca({ worker: "working" }); await h.next(); }
    h.orca(then);
    await h.next(); // its limit begins only now
    h.put(h.at("ahead"), String(3 * SILENT_S));
    await h.ended("gone");
  }));
});

both("a session that is there and idle never counts as lost: the loop goes on past both limits, and takes the page's answer", async (t, file) => {
  const h = await hub(t, file);
  for (let k = 0; k < 3; k++) assert.equal((await h.pass(2 * SILENT_S)).ended, undefined);
  const { port, token } = h.live().walk, r = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", body: JSON.stringify({ token, kind: "decision", ref: "K1", option: "Ten", shownHash: shownNow(h.dir, { kind: "decision", ref: "K1" }) }) });
  assert.ok(r.ok, String(r.status));
  assert.match(h.cli("--feedback"), /"ref": ?"K1"/);
  // What Orca does not list is no proof by itself: a list that was cut short, and a terminal where Orca still knows an agent.
  for (const o of [{ cut: true }, { shell: "claude" }]) { h.orca(o); await h.next(); await h.pass(GONE_S + 20); await h.pass(GONE_S + 20); h.orca({ hub: true }); await h.next(); }
  const unasked = await hub(t, file, { first: { hub: true, noRun: true } }); // a session in the hub's worktree, and no answer about the Run from the first cycle on
  for (let k = 0; k < 2; k++) assert.equal((await unasked.pass(2 * SILENT_S)).ended, undefined);
});

both("with no answer from Orca the loop ends after the longer limit and not after the shorter, and an answer starts that time again", async (t, file) => {
  const h = await hub(t, file);
  h.orca(null);
  await h.next();
  await h.pass(SILENT_S - 40);
  h.orca({ hub: true });
  await h.next();
  h.orca(null);
  await h.next();
  assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "the time before the answer does not count");
  h.put(h.at("ahead"), String(3 * SILENT_S));
  await h.ended("silent");
  const cut = await hub(t, file); // Orca shows the session gone, and stops to answer before it says so of the terminal
  cut.orca({ noShow: true });
  await cut.next();
  assert.equal((await cut.pass(GONE_S + 20)).ended, undefined, "without that answer it is no proof");
  cut.orca(null);
  await cut.next();
  cut.put(cut.at("ahead"), String(2 * SILENT_S));
  await cut.ended("silent");
});

both("without the variables the limits are 30 minutes and 6 hours", async (t, file) => {
  for (const [why, says, limit] of [["gone", {}, 30 * 60], ["silent", null, 6 * 3600]]) {
    const h = await hub(t, file, { env: NO_NAP });
    h.orca(says);
    await h.next();
    await h.pass(limit - 60);
    h.put(h.at("ahead"), String(limit + 60));
    await h.ended(why);
  }
});

both("the time a computer slept does not count", async (t, file) => {
  const h = await hub(t, file, { env: LIMITS });
  h.orca({});
  await h.next();
  await h.pass(10 * 3600);
  h.put(h.at("ahead"), String(10 * 3600 + GONE_S + 20));
  await h.ended("gone");
});

both("on the Claude app a live --wait or a written state.js is the sign of the hub; without one the loop ends after the longer limit, and its page reads that first", async (t, file) => {
  const h = await hub(t, file, { state: { runtime: "claude-app" }, env: { ...LIMITS, ...NO_NAP, VERA_CYCLE_MS: "600" } }); // it serves the end for five cycles
  const wait = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--wait"], { env: { ...process.env, ...h.env }, stdio: "ignore" });
  atEnd(t, () => wait.kill("SIGKILL"));
  await until("the wait", () => fs.existsSync(path.join(h.dir, "wait.pid")));
  for (let k = 0; k < 2; k++) assert.equal((await h.pass(SILENT_S + 20)).ended, undefined, "a wait runs");
  wait.kill("SIGKILL"); // leaves its wait.pid
  await until("the wait to exit", () => wait.signalCode);
  await h.next();
  await h.pass(SILENT_S - 40);
  h.write();
  await h.next();
  assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "the hub wrote state.js");
  const { port } = h.live().walk;
  h.put(h.at("ahead"), String(4 * SILENT_S + 100));
  await until("ended in live.js", () => h.live().ended);
  assert.match(await (await fetch(`http://127.0.0.1:${port}/live.js`)).text(), /"why": "silent"/, "the page that is served there can still read it");
  await until("its pid file to go", () => !fs.existsSync(path.join(h.dir, "sync.pid")), 1500); // before the process: a resumed hub starts one at once
  assert.ok(h.runs(h.pid));
  await h.ended("silent");
});

// A hung child takes no SIGTERM, and has a child of its own. What ends the loop in each case, and whether an orca hangs beside the talk.
const ENDS = {
  "--stop": [true, h => h.cli("--stop")], SIGKILL: [true, h => process.kill(h.pid, "SIGKILL")], "a hub that is gone": [false, async h => { h.orca({}); await h.next(); h.put(h.at("ahead"), String(GONE_S + 20)); }],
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

both("a talk ends at its own limit, and an orca that takes no SIGTERM at the limit of a command, and the loop goes on", async (t, file) => {
  const h = await hub(t, file, { env: { ...LIMITS, ...NO_NAP, VERA_TALK_MS: "500", VERA_CALL_MS: "500" } });
  h.hang("claude");
  assert.match(await h.ask(), /"t":"done","error":true/);
  await until("the talk's session to end", () => h.hung().length < 2);
  h.hang("inbox");
  const { errors } = await h.next();
  assert.ok(errors.some(e => e.startsWith("orca inbox")), JSON.stringify(errors));
});

both("an error in one cycle stands in live.js, and the next cycle runs", async (t, file) => {
  const h = await hub(t, file);
  h.put(h.at("throws"), "EIO: the disk");
  await until("the error in live.js", () => { h.on(); return (h.live().errors || []).some(e => e.includes("EIO: the disk")); });
  await h.next();
  fs.rmSync(h.at("throws"));
  assert.deepEqual((await h.next()).errors, []);
});

both("a hub that is resumed after the end has one loop, and live.js says no more that it ended", async (t, file) => {
  const h = await hub(t, file), was = h.pid;
  h.orca({});
  await h.next();
  h.put(h.at("ahead"), String(GONE_S + 20));
  await h.ended("gone");
  h.orca({ hub: true });
  assert.match(h.start(), /^started sync \(pid \d+\)/);
  assert.notEqual(h.pid, was);
  assert.match(h.cli("--start"), new RegExp(`^sync already running \\(pid ${h.pid}\\)`));
  const live = await h.next();
  assert.deepEqual([live.ended, !!live.walk, live.hubSession.state], [undefined, true, "waiting"]);
});
