"use strict";
// Keeps true: a sync.cjs that a test started ends once the test process is gone, however that process ended (#723), and
// no other sync does. A signal skips the test's own cleanup (atEnd), and SIGKILL every handler, so the sync watches the
// process that VERA_TEST_PID names. git-env.cjs, which every test file loads first, sets it to the test's own process.
// The starter here is such a test: a process of its own, which the test ends by a signal. What it started is ended by its
// own pid at the end, and only while that pid still runs from this test's folder.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const COPIES = { Stable: "skills", Canary: "canary/skills" };
// Every way a test starts a sync.cjs that runs on: the loop, the loop detached from the command that started it, and the two waits.
const WAYS = { loop: [], detached: ["--start"], wait: ["--wait"], follow: ["--feedback", "--follow"] };
const PAUSE = 3000; // longer than the sync takes between two looks at the process it watches

// Starts each way in a folder of its own, prints the pid of each as soon as it has it, and stays until it is ended. `value`: what VERA_TEST_PID is
// for them, in place of what git-env.cjs set; null for none.
const STARTER = `"use strict";
const { guard, top, ways, value } = JSON.parse(process.argv[2]);
require(guard);
const fs = require("node:fs"), path = require("node:path"), { spawn, execFileSync } = require("node:child_process");
if (value === null) delete process.env.VERA_TEST_PID; else if (value !== undefined) process.env.VERA_TEST_PID = value;
for (const [name, args] of Object.entries(ways)) {
  const dir = path.join(top, name), command = [path.join(dir, "sync.cjs"), ...args];
  const env = { ...process.env, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: path.join(top, "none") };
  if (args[0] === "--start") { execFileSync(process.execPath, command, { env }); console.log(name, fs.readFileSync(path.join(dir, "sync.pid"), "utf8")); }
  else console.log(name, spawn(process.execPath, command, { env, stdio: "ignore" }).pid);
}
console.log("ready");
setInterval(() => {}, 1000);
`;

async function started(t, copy, value) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-ends-"))), pids = {};
  for (const name of Object.keys(WAYS)) {
    fs.mkdirSync(path.join(top, name));
    fs.copyFileSync(path.join(ROOT, COPIES[copy], "hub/templates/sync.cjs"), path.join(top, name, "sync.cjs"));
    fs.writeFileSync(path.join(top, name, "state.js"), 'window.HUB_STATE = { v: 2, runtime: "claude-app", lanes: [] };\n');
  }
  fs.writeFileSync(path.join(top, "starter.cjs"), STARTER);
  // The pid and the folder in its command: a pid that another program got meanwhile is neither counted nor ended.
  const runs = name => { try { return execFileSync("ps", ["-p", String(pids[name]), "-o", "command="], { encoding: "utf8" }).includes(path.join(top, name, "sync.cjs")); } catch { return false; } };
  const left = () => Object.keys(pids).filter(runs);
  const kid = spawn(process.execPath, [path.join(top, "starter.cjs"), JSON.stringify({ guard: path.join(__dirname, "git-env.cjs"), top, ways: WAYS, value })], { stdio: ["ignore", "pipe", "inherit"] });
  const gone = () => kid.exitCode !== null || kid.signalCode !== null;
  const end = async signal => { if (!gone()) kid.kill(signal); await until("the starter to exit", gone); };
  atEnd(t, async () => {
    await end("SIGKILL");
    try { pids.detached ||= Number(fs.readFileSync(path.join(top, "detached", "sync.pid"), "utf8")); } catch {} // the starter ended inside --start
    for (const name of left()) process.kill(pids[name], "SIGKILL");
    await until("what the starter left to exit", () => !left().length);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  let out = "";
  kid.stdout.on("data", d => { out += d; for (const [, name, pid] of out.matchAll(/^(\w+) (\d+)\n/gm)) pids[name] = Number(pid); });
  await until("the starter to start each of them", () => { if (gone()) assert.fail("the starter ended by itself"); return out.endsWith("ready\n"); });
  const cycle = async name => { const file = path.join(top, name, "live.js"); fs.rmSync(file, { force: true }); await until(`a cycle of the ${name}`, () => fs.existsSync(file)); };
  for (const name of ["loop", "detached"]) await cycle(name);
  assert.deepEqual(left(), Object.keys(WAYS), "each of them runs");
  return { end, left, cycle, top };
}

for (const copy of Object.keys(COPIES)) {
  for (const signal of ["SIGTERM", "SIGKILL"]) test(`${copy}: what a test started ends once ${signal} ended the test`, async t => {
    const s = await started(t, copy);
    await s.end(signal);
    await until("the syncs to end", () => !s.left().length).catch(() => {});
    assert.deepEqual(s.left(), [], "these still run 30 s after their test");
    assert.ok(!fs.existsSync(path.join(s.top, "loop", "sync.pid")), "the loop ended as --stop ends it, and took its sync.pid along");
  });

  for (const [value, what] of [[null, "without VERA_TEST_PID"], ["none", "with a VERA_TEST_PID that is no process id"]]) test(`${copy}: a sync started ${what} goes on after its starter is gone`, async t => {
    const s = await started(t, copy, value);
    await s.end("SIGKILL");
    await sleep(PAUSE);
    assert.deepEqual(s.left(), Object.keys(WAYS), "none of them ended with the starter");
    for (const name of ["loop", "detached"]) await s.cycle(name);
  });

  test(`${copy}: a sync goes on while the test that started it lives`, async t => {
    const s = await started(t, copy);
    await sleep(PAUSE);
    assert.deepEqual(s.left(), Object.keys(WAYS), "none of them ended before the test");
    for (const name of ["loop", "detached"]) await s.cycle(name);
  });
}

test("each test process names itself in VERA_TEST_PID, whatever it inherits", () => {
  assert.equal(process.env.VERA_TEST_PID, String(process.pid));
  const said = execFileSync(process.execPath, ["-e", 'require(process.argv[1]); console.log(process.env.VERA_TEST_PID === String(process.pid))', path.join(__dirname, "git-env.cjs")], { encoding: "utf8" });
  assert.equal(said, "true\n");
});

// The starts of a sync.cjs in a text whose environment does not hand VERA_TEST_PID on. Read from the call: with no `env` the
// sync inherits it; an environment has it that spreads process.env, or an object of the same file that does, or names it.
// A call that does not name the sync on its line is not seen.
function uncovered(text) {
  const full = new Set([...text.matchAll(/(\w+) = \{ \.\.\.process\.env\b/g)].map(m => m[1]));
  return [...text.matchAll(/\b(?:spawn|spawnSync|execFile|execFileSync)\((?=[^\n]*sync(?:\.cjs|\b))[^\n]*(?:\n +[^\n]*env:[^\n]*)?/gi)].map(m => m[0]).filter(call => {
    const env = /\benv(?:: (\{[^}]*\}|[\w.]+)| ?[,}])/.exec(call);
    if (!env) return false;
    const given = env[1] || "env";
    return !/\.\.\.process\.env\b|\bVERA_TEST_PID\b/.test(given) && ![...given.matchAll(/(?:^|\.\.\.)(?:\w+\.)*(\w+)/g)].some(m => full.has(m[1]));
  });
}

test("no test starts a sync.cjs with an environment that leaves VERA_TEST_PID out", () => {
  const own = 'spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { PATH: bin } });';
  assert.equal(uncovered(own).length, 1, "an environment written from nothing is found");
  assert.equal(uncovered(`const env = { PATH: bin };\n${own.replace("{ PATH: bin }", "env")}`).length, 1, "and so is one with a name");
  assert.equal(uncovered(own.replace("env: { PATH: bin }", 'stdio: "ignore"')).length, 0);
  assert.equal(uncovered(own.replace("PATH: bin", "...process.env, PATH: bin")).length, 0);
  assert.equal(uncovered(`const env = { ...process.env, PATH: bin };\n${own.replace("env: { PATH: bin }", "env")}`).length, 0);
  const found = fs.readdirSync(__dirname).filter(name => name.endsWith(".cjs") && name !== path.basename(__filename))
    .flatMap(name => uncovered(fs.readFileSync(path.join(__dirname, name), "utf8")).map(call => `${name}: ${call.trim()}`));
  assert.deepEqual(found, [], "start the environment with ...process.env, or give it VERA_TEST_PID: process.env.VERA_TEST_PID");
});
