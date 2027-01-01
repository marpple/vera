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
// gives no answer. closed: the Run names no terminal; dead, hidden: a row in the hub's pane with no address, of a
// session whose process is gone and of one in a tab that nobody sees; show: what Orca says of its terminal, or the code of its refusal; noRun, noShow: no answer about the Run or the terminal; tool, asked: what the worker runs, and its question that the hub did not handle. hang(name): that command of orca, or `claude`, never ends, takes no SIGTERM and has a process of its own; hung(): those that run.
async function hub(t, file, { env = { ...LIMITS, ...NO_NAP }, state = {}, first = { hub: true } } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-lost-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), repo = path.join(top, "repo"), at = name => path.join(bin, name);
  for (const d of [dir, bin, repo]) fs.mkdirSync(d);
  const put = (to, text, mode = 0o644) => { fs.writeFileSync(to + ".tmp", text, { mode }); fs.renameSync(to + ".tmp", to); };
  const runs = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const pids = () => { try { return fs.readFileSync(at("hung"), "utf8").split(/\s+/).filter(Boolean).map(Number); } catch { return []; } };
  const script = (name, last) => put(at(name), `#!/bin/sh\nf="${bin}/${name === "orca" ? "$2" : name}"\nif [ -f "$f.hang" ]; then trap '' TERM; sleep 300 & echo "$$ $!" >> "${at("hung")}"; wait; fi\n${last}\n`, 0o755);
  script("orca", `if [ -f "$f.slow" ]; then rm "$f.slow"; touch "$f.asked"; sleep 1; fi\n[ -s "$f.json" ] || { echo "error: runtime_unavailable" >&2; exit 1; }\ncat "$f.json"; ! grep -q '"ok":false' "$f.json"`);
  for (const name of ["claude", "gh", "osascript"]) script(name, "echo '{}'");
  put(at("machine.cjs"), `const fs = require("fs"), now = Date.now, exists = fs.existsSync, read = name => { try { return fs.readFileSync(${JSON.stringify(bin + path.sep)} + name, "utf8"); } catch { return ""; } };
Date.now = () => now() + Number(read("ahead")) * 1000;
fs.existsSync = file => { if (String(file).endsWith("state.js") && read("throws")) throw new Error(read("throws")); return exists(file); };`);
  let ahead = 0;
  const now = () => Date.now() + ahead * 1000;
  const row = (address, o) => ({ address, paneKey: "tab:" + address, state: "done", stateStartedAt: now(), updatedAt: now(), mainAgent: { state: o?.state || "done", stateStartedAt: now() }, ...o });
  const orca = o => {
    const says = o && { ps: { worktrees: [{ path: repo, agents: o.hub ? [row("term_hub")] : o.dead || o.hidden ? [row("term_hub", { address: undefined, ...(o.hidden ? { hasLivePty: true } : {}) })] : [] }, { path: "/w/n1", agents: o.worker ? [row("term_n1", { state: o.worker, updatedAt: now() - (o.quiet || 0) * 1000, ...(o.tool ? { toolName: "Bash", toolInput: o.tool } : {}) })] : [] }], truncated: !!o.cut },
      "run-show": { run: { id: "run_1", coordinator_handle: o.closed ? null : "term_hub" } }, "worker-list": { workers: [] }, "task-list": { tasks: [] }, inbox: { messages: o.asked ? [{ id: "msg_1", sequence: 1, type: "question", subject: "N1: which one?", body: "", from_handle: "term_n1", created_at: new Date(now()).toISOString() }] : [] }, show: { terminal: o.show || { connected: true } } };
    for (const [not, name] of [["noRun", "run-show"], ["noShow", "show"]]) if (o?.[not]) says[name] = null;
    for (const name of ["ps", "run-show", "worker-list", "task-list", "inbox", "show"]) put(at(name + ".json"), says?.[name] ? JSON.stringify(name === "show" && typeof o.show === "string" ? { ok: false, error: { code: o.show } } : { result: says[name] }) : "");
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
  h.pass = async seconds => { put(at("ahead"), String(ahead += seconds)); await h.next(); return h.next(); }; // and two more: the loop looks once more before it ends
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
  // Its terminal was closed, and its tab stays with the row of the session; Orca started again and knows its terminal no more; the process ended, and the terminal keeps the agent's name.
  await Promise.all([{ closed: true }, { closed: true, dead: true }, { show: "terminal_handle_stale" }, { show: { connected: false, agentIdentity: "claude" } }].map(async says => {
    const h = await hub(t, file), { port } = h.live().walk;
    h.orca(says);
    await h.next();
    assert.equal((await h.pass(GONE_S - 20)).ended, undefined, "not before: " + JSON.stringify(says));
    h.put(h.at("ahead"), String(GONE_S + 20));
    await h.ended("gone");
    await assert.rejects(fetch(`http://127.0.0.1:${port}/dashboard.html`), "its port is free");
  }));
});

both("a worker at work keeps the loop of a hub that is gone; once it stopped, or gave no sign for the longer limit, the loop ends", async (t, file) => {
  const ends = [["it stopped", { worker: "done" }], ["it waits at a prompt", { worker: "waiting" }], ["no sign of it", { worker: "working", quiet: SILENT_S + 60 }],
    ["it waits for the hub's answer", { worker: "working", tool: "orca orchestration ask --resume msg_1 --timeout-ms 540000", quiet: -4 * SILENT_S }], ["its question waits for the hub", { worker: "working", asked: true, quiet: -4 * SILENT_S }]]; // both with a fresh time at each look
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
  for (const o of [{ cut: true }, { show: { connected: true, agentIdentity: "claude" } }, { closed: true, hidden: true }]) { h.orca(o); await h.next(); await h.pass(GONE_S + 20); await h.pass(GONE_S + 20); h.orca({ hub: true }); await h.next(); }
  // A session in the hub's worktree, and from the first cycle on no answer about the Run, or a Run that names no hub.
  await Promise.all([{ noRun: true }, { closed: true }].map(async says => { const h = await hub(t, file, { first: { hub: true, ...says } }); for (let k = 0; k < 2; k++) assert.equal((await h.pass(2 * SILENT_S)).ended, undefined, JSON.stringify(says)); }));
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
  // Its list shows no session, but nothing confirms that it is gone: no answer about the terminal, or one that says nothing of a chat. That counts on the longer limit alone, and has an end too.
  await Promise.all([{ noShow: true }, { show: "terminal_unsupported_for_agent_session" }].map(async says => {
    const h = await hub(t, file);
    h.orca(says);
    await h.next();
    for (let k = 0; k < 2; k++) assert.equal((await h.pass(GONE_S + 20)).ended, undefined, "no proof: " + JSON.stringify(says));
    h.put(h.at("ahead"), String(2 * GONE_S + 40 + SILENT_S));
    await h.ended("silent");
  }));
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
  h.put(h.at("ps"), "#!/bin/sh\nexit 1\n", 0o755);
  assert.equal((await h.pass(SILENT_S + 20)).ended, undefined, "ps did not say whether it runs");
  fs.rmSync(h.at("ps"));
  await h.next();
  wait.kill("SIGKILL"); // leaves its wait.pid
  await until("the wait to exit", () => wait.signalCode);
  await h.next();
  await h.pass(SILENT_S - 40);
  h.write();
  await h.next();
  assert.equal((await h.pass(SILENT_S - 40)).ended, undefined, "the hub wrote state.js");
  const { port } = h.live().walk;
  h.put(h.at("ahead"), String(6 * SILENT_S));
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
  const logged = () => fs.readFileSync(path.join(h.dir, "sync.log"), "utf8").split("EIO: the disk").length - 1, before = logged();
  await h.pass(3700);
  assert.deepEqual([before, logged()], [1, 2], "the same error is logged once, and again after an hour");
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

// The loop's last questions to Orca take time, and a hub can come back in it: the session is listed again, or --start is run while nothing else shows it yet.
both("a hub that comes back while the loop is about to end has a loop all the same", async (t, file) => {
  await Promise.all([["it is listed again", h => { h.orca({ hub: true }); }], ["it wrote state.js", h => h.write()], ["it ran --start", h => { h.cli("--start"); }]].map(async ([why, back]) => {
    const h = await hub(t, file), named = () => Number(fs.readFileSync(path.join(h.dir, "sync.pid"), "utf8"));
    h.orca({});
    await h.next();
    h.put(h.at("show.slow"), "1");
    h.put(h.at("ahead"), String(GONE_S + 20));
    await until("the last look", () => fs.existsSync(h.at("show.asked")));
    back(h);
    await new Promise(done => setTimeout(done, 1500)); // past that look and what it decides
    await until("a loop", () => { try { return h.runs(named()); } catch { return false; } }, 3000).catch(() => {});
    assert.ok(fs.existsSync(path.join(h.dir, "sync.pid")) && h.runs(named()), why + ": no loop runs: " + JSON.stringify(h.live().ended));
    h.pid = named();
    assert.equal((await h.next()).ended, undefined, why);
  }));
});

both("--start says that a loop runs only of one that still owns sync.pid a moment later", async (t, file) => {
  const h = await hub(t, file), pid = path.join(h.dir, "sync.pid");
  h.cli("--stop");
  // Stands for a loop that ends just then: it gives its pid up once --start saw it.
  const ending = spawn(process.execPath, ["-e", "const fs = require('fs'), at = () => fs.statSync(process.argv[2]).mtimeMs; fs.writeFileSync(process.argv[2], String(process.pid)); const was = at(), look = setInterval(() => { if (at() !== was) { clearInterval(look); fs.unlinkSync(process.argv[2]); } }, 10); setTimeout(() => {}, 60000);", path.join(h.dir, "sync.cjs"), pid], { stdio: "ignore", env: { ...process.env } });
  atEnd(t, () => ending.kill("SIGKILL"));
  await until("its pid", () => fs.existsSync(pid) && fs.readFileSync(pid, "utf8"));
  assert.match(h.start(), /^started sync \(pid \d+\)/);
  assert.notEqual(h.pid, ending.pid);
});
