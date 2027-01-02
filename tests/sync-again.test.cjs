"use strict";
// A hub in Orca runs --feedback at every wake, and a sync that was ended meanwhile runs again after it (#1063): once, also after two at the same moment, and not
// without end. Nothing starts where a start would be wrong, and the answers on stdout stay as they were: what is said of the sync goes to stderr.
require("./git-env.cjs");
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { until, atEnd } = require("./helpers.cjs"), { endOwn } = require("./own.cjs"), { copies } = require("./channel.cjs");

const ID = "0a1b2c3d-0000-4000-8000-000000000001", MIN = 60000;
for (const channel of ["", "canary/"]) {
  const both = (title, fn) => test(`${channel || "stable/"}: ${title}`, { timeout: 180000 }, fn);
  // A hub folder whose sync ran, so that the list of open hubs names it, and an orca that answers which Run this terminal holds.
  async function hub(t) {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-again-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin"), repo = path.join(top, "repo"), noted = [];
    atEnd(t, async () => {
      await until("each sync to exit before cleanup", () => !endOwn(noted).length);
      fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
    for (const d of [dir, bin]) fs.mkdirSync(d);
    execFileSync("git", ["init", "-q", repo]);
    fs.copyFileSync(path.join(__dirname, "..", channel, "skills/hub/templates/sync.cjs"), path.join(dir, "sync.cjs"));
    fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\nn=0\nif [ "$2" = run-current ]; then touch "${bin}/asked"; while [ -f "${bin}/slow" ] && [ $n -lt 600 ]; do sleep 0.05; n=$((n + 1)); done; fi\n[ -f "${bin}/$2" ] && exec cat "${bin}/$2"\nexit 1\n`, { mode: 0o755 });
    const env = { ...process.env, PATH: [bin, "/usr/bin", "/bin"].join(path.delimiter), VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_CACHE_DIR: path.join(top, "cache") };
    const at = name => path.join(dir, name), read = name => { try { return fs.readFileSync(at(name), "utf8"); } catch { return ""; } };
    const state = more => fs.writeFileSync(at("state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", runId: "run_1", hubWorktree: repo, lanes: [], decisions: [{ id: "K1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] }], ...more })};\n`);
    const says = (name, result) => result ? fs.writeFileSync(path.join(bin, name), JSON.stringify({ result })) : fs.rmSync(path.join(bin, name), { force: true }), holds = runId => says("run-current", runId !== undefined && { runId });
    const run = (args, of = dir) => new Promise(done => {
      const k = spawn(process.execPath, [path.join(of, "sync.cjs"), ...args], { env }), r = { out: "", said: "" };
      k.stdout.on("data", d => { r.out += d; }), k.stderr.on("data", d => { r.said += d; });
      k.on("close", code => { for (const [, pid] of (r.out + r.said).matchAll(/\(pid (\d+)\)/g)) noted.push({ pid: Number(pid), at: Date.now(), words: dir }); done({ ...r, code }); });
    });
    const feedback = async (...more) => { const { code, out, said } = await run(["--feedback", ...more]); assert.equal(code, 0, said); return { list: JSON.parse(out).map(a => a.id), said }; };
    const syncs = () => spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 28 }).stdout.split("\n").filter(l => l.endsWith(` ${process.execPath} ${at("sync.cjs")}`)).map(l => parseInt(l, 10));
    const end = async signal => { assert.equal(endOwn(noted.filter(n => n.pid === Number(read("sync.pid"))), signal).length, 1); await until("the end of the sync", () => !syncs().length); };
    const answer = () => { fs.mkdirSync(at("answers"), { recursive: true }); fs.writeFileSync(at(`answers/${ID}.json`), JSON.stringify({ id: ID, at: Date.now(), kind: "decision", ref: "K1", option: "Ten" })); };
    state(), holds("run_1");
    assert.match((await run(["--start"])).out, /^started sync/);
    await until("its first cycle", () => read("live.js"));
    await until("its line in the list of open hubs", () => fs.readdirSync(path.join(repo, ".git")).some(f => /^vera-.*hubs$/.test(f)));
    return { top, dir, bin, says, at, read, state, holds, run, feedback, syncs, end, answer };
  }
  const STARTED = /^sync: started again \(pid (\d+)\)[^\n]*\n$/;

  both("a sync that was ended from outside runs again after the next --feedback, once, and an answer that was saved before it ended is there", async t => {
    const h = await hub(t);
    for (const signal of ["SIGTERM", "SIGKILL"]) {
      h.answer(), await h.end(signal);
      const { list, said } = await h.feedback();
      assert.deepEqual([list, STARTED.test(said)], [[ID], true], `${signal}: ${said}`);
      const pid = Number(STARTED.exec(said)[1]);
      assert.deepEqual([h.syncs(), h.read("sync.pid")], [[pid], String(pid)], signal);
      assert.deepEqual([await h.feedback(), h.syncs()], [{ list: [ID], said: "" }, [pid]], `${signal}: no second one`);
      await until("the page to know of the answer", () => h.read("live.js").includes(ID));
    }
  });

  both("a number in sync.pid that went to another program holds no start back, without a --stop before it", async t => {
    const h = await hub(t); await h.end("SIGKILL");
    const other = spawn(process.execPath, ["-e", "setTimeout(() => process.exit(0), 120000)", h.at("sync.cjs")], { stdio: "ignore" });
    atEnd(t, () => other.kill("SIGKILL"));
    fs.writeFileSync(h.at("sync.pid"), String(other.pid)), fs.writeFileSync(path.join(h.bin, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const { list, said } = await h.feedback();
    assert.deepEqual([list, h.syncs()], [[], []], "ps does not say what it is");
    assert.match(said, new RegExp(`^sync: it cannot be told whether pid ${other.pid} is this hub's sync, so none was started\\. live\\.js was written \\d+ min ago: [^\\n]*--stop and then --start[^\\n]*\\n$`), "it says what helps");
    fs.rmSync(path.join(h.bin, "ps"));
    for (const [start, says] of [[async () => (await h.feedback()).said, STARTED], [async () => (await h.run(["--start"])).out, /^started sync \(pid \d+\)\n$/]]) {
      fs.writeFileSync(h.at("sync.pid"), String(other.pid));
      assert.match(await start(), says);
      assert.deepEqual([h.syncs().join(), other.exitCode, other.signalCode], [h.read("sync.pid"), null, null]);
      await h.end("SIGKILL");
    }
  });

  both("two --feedback at the same moment leave one sync", async t => {
    const h = await hub(t); await h.end("SIGKILL");
    for (const { said } of await Promise.all([h.feedback(), h.feedback()])) assert.match(said, /^sync: (started again|sync already running) \(pid \d+\)/);
    await until("one sync, which sync.pid names", () => h.syncs().join() === h.read("sync.pid"));
    assert.equal((await h.feedback()).said, "");
  });

  both("a start that came first takes no place in the count, also after the loop wrote wakes.json itself", async t => {
    const h = await hub(t), slow = path.join(h.bin, "slow"), wakes = () => JSON.parse(h.read("wakes.json") || "{}");
    await h.end("SIGKILL"), fs.writeFileSync(slow, "");
    const first = h.feedback();
    await until("its question to Orca", () => fs.existsSync(path.join(h.bin, "asked")));
    assert.match((await h.run(["--start"])).out, /^started sync/), fs.rmSync(slow);
    assert.match((await first).said, /^sync: sync already running/);
    assert.equal(wakes().again.n, 0);
    h.says("ps", { worktrees: [] }), h.says("run-show", { run: { coordinator_handle: "term_1" } });
    await until("the loop to note the holder", () => wakes().holder === "term_1");
    assert.equal(wakes().again?.n, 0);
  });

  both("a start that came first is seen at the limit too: nothing is said and the developer counts as not told", async t => {
    const h = await hub(t), slow = path.join(h.bin, "slow"), again = () => JSON.parse(h.read("wakes.json")).again, full = { n: 3, at: Date.now(), log: 0 };
    await h.end("SIGKILL"), fs.writeFileSync(h.at("wakes.json"), JSON.stringify({ again: full })), fs.writeFileSync(slow, "");
    const first = h.feedback();
    await until("its question to Orca", () => fs.existsSync(path.join(h.bin, "asked")));
    assert.match((await h.run(["--start"])).out, /^started sync/), fs.rmSync(slow);
    assert.deepEqual([(await first).said, again()], ["", full]);
  });

  both("a count that another call wrote meanwhile is not taken back", async t => {
    const h = await hub(t), slow = path.join(h.bin, "slow"), held = path.join(h.bin, "held"), again = () => JSON.parse(h.read("wakes.json") || "{}").again, other = { n: 2, at: 1, log: 0 };
    await h.end("SIGKILL"), fs.writeFileSync(slow, "");
    const first = h.feedback();
    await until("its question to Orca", () => fs.existsSync(path.join(h.bin, "asked")));
    assert.match((await h.run(["--start"])).out, /^started sync/);
    // The start of the first call stands at its ps until the other count is there. Its own count was written before that.
    fs.writeFileSync(held, ""), fs.writeFileSync(path.join(h.bin, "ps"), `#!/bin/sh\nn=0\nwhile [ -f "${held}" ] && [ $n -lt 80 ]; do sleep 0.05; n=$((n + 1)); done\nexec /bin/ps "$@"\n`, { mode: 0o755 }), fs.rmSync(slow);
    await until("its count", () => again()?.n === 1);
    fs.writeFileSync(h.at("wakes.json"), JSON.stringify({ again: other })), fs.rmSync(held);
    assert.match((await first).said, /^sync: sync already running/);
    assert.deepEqual(again(), other);
  });

  if (copies("own-copy").some(c => c.root === channel)) both("a change-over that begins while Orca is asked starts none and counts none", async t => {
    const h = await hub(t), slow = path.join(h.bin, "slow"), asked = path.join(h.bin, "asked");
    await h.end("SIGKILL");
    for (const step of ["swap", "swapped", "stuck"]) {
      fs.writeFileSync(h.at("move.json"), JSON.stringify({ step: "read" })), fs.rmSync(asked, { force: true }), fs.writeFileSync(slow, "");
      const first = h.feedback();
      await until("its question to Orca", () => fs.existsSync(asked));
      fs.writeFileSync(h.at("move.json"), JSON.stringify({ step })), fs.rmSync(slow);
      assert.match((await first).said, /^sync: none runs, and none was started: [^\n]*move\.json[^\n]*\n$/, step);
      assert.deepEqual([h.syncs(), JSON.parse(h.read("wakes.json") || "{}").again], [[], undefined], step);
    }
  });

  both("nothing is started for a hub that is closed, held by another session, a copy or in a change-over, nor where that cannot be known", async t => {
    const h = await hub(t), copy = path.join(h.top, "copy"), move = text => fs.writeFileSync(h.at("move.json"), text);
    await h.end("SIGKILL"), h.answer();
    fs.cpSync(h.dir, copy, { recursive: true });
    const log = h.read("sync.log"), pid = h.read("sync.pid"), none = async (what, says, of) => {
      const { code, said } = await h.run(["--feedback"], of);
      assert.deepEqual([code, h.syncs(), h.read("sync.log"), of ? fs.readFileSync(path.join(of, "sync.pid"), "utf8") : h.read("sync.pid")], [0, [], log, pid], `${what}: ${said}`);
      assert.match(said, says, what);
    };
    await none("a copy", /^sync: none runs, and none was started: [^\n]*list of open hubs[^\n]*\n$/, copy);
    for (const [what, more, says] of [["closed", { closed: true }, /^$/], ["the Claude app", { runtime: "claude-app" }, /^$/], ["no Run", { runId: undefined }, /: Orca does not say who holds the Run[^\n]*\n$/], ["no worktree", { hubWorktree: h.at("gone") }, /list of open hubs/]]) h.state(more), await none(what, says);
    h.state();
    for (const [id, says] of [["run_2", /: this session does not hold the Run[^\n]*\n$/], [null, /: this session does not hold the Run/], [undefined, /: Orca does not say who holds the Run/]]) h.holds(id), await none(`the Run is ${id}`, says);
    h.holds("run_1");
    const moves = copies("own-copy").some(c => c.root === channel);
    if (moves) for (const text of ["swap", "swapped", "stuck"].map(step => JSON.stringify({ step })).concat("{")) move(text), await none(text, /: [^\n]*move\.json[^\n]*\n$/);
    fs.rmSync(h.at("answers/noticed")); // a wait ends for an answer that the hub was not told of
    assert.deepEqual([await h.feedback("--follow"), h.syncs()], [{ list: [ID], said: "" }, []], "a wait starts none");
    for (const step of moves ? ["read", "failed"] : [""]) { move(JSON.stringify({ step })); assert.match((await h.feedback()).said, STARTED, step); await h.end("SIGKILL"); }
  });

  both("a sync that cannot start, or ends each time, is started three times in a row, and then the line says what its log says", async t => {
    const h = await hub(t), STOPS = / Tell the developer\b[^\n]*\n$/, size = () => h.read("sync.log").length;
    await h.end("SIGTERM");
    fs.mkdirSync(h.at("sync.pid")); // the loop cannot write it
    for (const k of [1, 2, 3]) {
      const was = size(), { said } = await h.feedback();
      assert.match(said, /^sync: not started: [^\n]*sync\.log says: [^\n]*EISDIR[^\n]*\n$/);
      assert.deepEqual([size() > was, STOPS.test(said)], [true, k === 3], `try ${k}: ${said}`);
    }
    const was = size(), stopped = (await h.feedback()).said; // the developer was told at the third
    fs.rmdirSync(h.at("sync.pid"));
    for (const said of [stopped, (await h.feedback()).said]) assert.match(said, /^sync: none runs, and none was started: [^\n]*3 times in a row[^\n]*EISDIR[^\n]*The developer was told[^\n]*\n$/), assert.doesNotMatch(said, STOPS);
    assert.deepEqual([size(), h.syncs()], [was, []]);
    assert.match((await h.run(["--start"])).out, /^started sync/), await h.end("SIGKILL");
    const later = new Date(Date.now() + 11 * MIN); // one that ran for ten minutes ends the row
    fs.utimesSync(h.at("live.js"), later, later);
    for (let k = 0; k < 3; k++) { const was = size(); assert.match((await h.feedback()).said, STARTED); await until("the line of its page server, after its first cycle", () => size() > was); await h.end("SIGKILL"); }
    for (const tells of [true, false]) { const { said } = await h.feedback(); assert.match(said, /3 times in a row[^\n]*sync\.log says nothing/), assert.equal(STOPS.test(said), tells, said); }
    assert.deepEqual(h.syncs(), []);
  });
}
