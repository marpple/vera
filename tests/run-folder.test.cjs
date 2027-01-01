"use strict";
// Keeps true: however a test ends, no process and no folder of it stays. What it makes stands in one folder of its run, which
// goes at its end, and the next run takes back what a run left that was ended from outside (run-folder.cjs).
// The runs here are test files of their own in a small copy of this folder, with a temp folder of this test as theirs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { until, atEnd } = require("./helpers.cjs");

const LIFE = path.join(__dirname, "longest-life.cjs"), HOUR = 3600000, WAITS = "setTimeout(() => {}, 300000)";
const lives = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = () => spawnSync(process.execPath, ["-e", ""]).pid; // the id of a process that ended

// What a run of the lab does: a folder of its own, a sync.cjs in it that watches no test, and a folder no one can write into.
const RUN = `require("./git-env.cjs");
const test = require("node:test"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { spawn, execFileSync } = require("node:child_process");
const [way, said] = process.argv.slice(2);
test("a run", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-")), sync = path.join(dir, "sync.cjs"), put = (file, text) => { fs.writeFileSync(file + ".new", text); fs.renameSync(file + ".new", file); };
  fs.mkdirSync(path.join(dir, "locked/in"), { recursive: true }), fs.chmodSync(path.join(dir, "locked"), 0o500);
  if (way === "green") return;
  if (way === "fails") throw Error("as it should");
  if (way === "child") return put(said, execFileSync(process.execPath, ["-e", 'require(process.argv[1]); console.log(require("fs").mkdtempSync(require("os").tmpdir() + "/y-"))', path.join(__dirname, "git-env.cjs")], { encoding: "utf8" }).trim());
  fs.copyFileSync(process.env.SYNC, sync), fs.writeFileSync(path.join(dir, "state.js"), 'window.HUB_STATE = { v: 2, runtime: "claude-app", lanes: [] };');
  const env = { ...process.env, NODE_OPTIONS: "--require " + JSON.stringify(process.env.LIFE), VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: path.join(dir, "none") };
  delete env.VERA_TEST_PID;
  if (way !== "loop") execFileSync(process.execPath, [sync, "--start"], { env });
  else spawn(process.execPath, [sync], { env, stdio: "ignore" });
  const pid = await new Promise(done => { const look = setInterval(() => { try { const pid = Number(fs.readFileSync(path.join(dir, "sync.pid"), "utf8")); if (pid) clearInterval(look), done(pid); } catch {} }, 20); });
  put(said, JSON.stringify({ pid, folder: os.tmpdir() }));
  if (way === "leaves") return;
  await new Promise(() => setInterval(() => {}, 1000));
});
`;

function lab(t) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "runs-")), temp = path.join(top, "link"), tests = path.join(top, "repo/tests"), runs = path.join(temp, "vera-tests");
  for (const dir of [path.join(top, "t"), tests]) fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync("t", temp); // ps and lsof name it by its real path, as they do with /var on macOS
  for (const name of ["git-env.cjs", "run-folder.cjs"]) if (fs.existsSync(path.join(__dirname, name))) fs.copyFileSync(path.join(__dirname, name), path.join(tests, name));
  fs.writeFileSync(path.join(tests, "run.test.cjs"), RUN);
  let n = 0;
  const run = (way, more) => {
    const said = path.join(top, `said-${n++}`), env = { ...process.env, TMPDIR: temp, SYNC: path.join(__dirname, "../skills/hub/templates/sync.cjs"), LIFE, ...more };
    delete env.VERA_TEST_RUN, delete env.NODE_TEST_CONTEXT;
    const kid = spawn(process.execPath, [path.join(tests, "run.test.cjs"), way, said], { env, stdio: "ignore" }), ended = new Promise(done => kid.on("exit", (code, signal) => done(code ?? signal)));
    atEnd(t, () => kid.kill("SIGKILL"));
    return { kid, ended, says: () => until("the run to say what it has", () => fs.existsSync(said) && fs.readFileSync(said, "utf8")) };
  };
  // A run that holds a sync, and the same ended by SIGKILL with all it started but that sync.
  const held = async way => { const r = run(way), has = JSON.parse(await r.says()); atEnd(t, () => { if (lives(has.pid)) process.kill(has.pid, "SIGKILL"); }); return { ...r, ...has }; };
  const killed = async way => { const r = await held(way); r.kid.kill("SIGKILL"), await r.ended; assert.ok(lives(r.pid) && fs.existsSync(r.folder), "the sync and the folder outlive the run"); return r; };
  // A folder as a run leaves it, and a process that waits with no parent of this test, as what a dead run left has none.
  const folder = (pid, began) => { const dir = path.join(runs, `${pid}-${began.toString(36)}`); fs.mkdirSync(path.join(dir, "in"), { recursive: true }); return dir; };
  const orphan = (cwd, ...args) => { const pid = Number(execFileSync("/bin/sh", ["-c", '"$@" >/dev/null 2>&1 & echo $!', "sh", process.execPath, "-e", WAITS, ...args], { cwd, encoding: "utf8" })); atEnd(t, () => { if (lives(pid)) process.kill(pid, "SIGKILL"); }); return pid; };
  // A ps that writes down each call, and answers the list of all with what `list` says, where it is given.
  const ps = list => { const bin = path.join(top, "bin"), log = path.join(top, "ps-log"); fs.mkdirSync(bin, { recursive: true }), fs.writeFileSync(log, ""); fs.writeFileSync(path.join(bin, "ps"), `#!/bin/sh\necho "$*" >> "${log}"\n${list ? `[ "$1" = -p ] || { echo '${list}'; exit 0; }\n` : ""}exec /bin/ps "$@"\n`, { mode: 0o755 }); return { env: { PATH: `${bin}:${process.env.PATH}` }, calls: () => fs.readFileSync(log, "utf8").split("\n").filter(Boolean) }; };
  return { top, temp, runs, run, held, killed, folder, orphan, ps, left: () => fs.readdirSync(temp) };
}

for (const [way, what] of [["loop", "a sync.cjs"], ["--start", "a sync.cjs of --start"]]) test(`${what} that outlived its killed test is gone after the next run started, and so is the folder`, async t => {
  const l = lab(t), dead = await l.killed(way);
  assert.equal(await l.run("green").ended, 0);
  assert.deepEqual([lives(dead.pid), l.left()], [false, []]);
});

test("a run that lives keeps its folder and its processes while others start", async t => {
  const l = lab(t), a = await l.held("loop"), { takeBack } = require("./run-folder.cjs");
  assert.equal(await l.run("green").ended, 0);
  takeBack(l.runs, Date.now() + HOUR); // one that ran for an hour is known by its start, not by its age
  assert.deepEqual([lives(a.kid.pid), lives(a.pid), fs.existsSync(a.folder)], [true, true, true]);
});

test("nothing of a run is left after a green file, a failing one and two at the same moment over what a dead one left", async t => {
  const l = lab(t);
  assert.deepEqual([await l.run("green").ended, l.left()], [0, []]);
  assert.deepEqual([await l.run("fails").ended, l.left()], [1, []]);
  const r = l.run("leaves"), { pid } = JSON.parse(await r.says());
  assert.deepEqual([await r.ended, lives(pid), l.left()], [0, false, []], "and no process that its tests did not end");
  const dead = await l.killed("loop");
  assert.deepEqual(await Promise.all(["green", "green", "green"].map(way => l.run(way).ended)), [0, 0, 0]);
  assert.deepEqual([lives(dead.pid), l.left()], [false, []]);
});

test("a child of a test makes its folders inside the folder of the run, also one that loads git-env.cjs", async t => {
  const l = lab(t), r = l.run("child"), made = await r.says();
  assert.match(path.relative(l.runs, made), new RegExp(`^${r.kid.pid}-[0-9a-z]+/y-`));
  assert.deepEqual([await r.ended, l.left()], [0, []]);
});

test("of a dead run a process that works in its folder or names it ends, and no other one", t => {
  const l = lab(t), { takeBack } = require("./run-folder.cjs"), dead = l.folder(gone(), Date.now() - HOUR), pid = l.orphan(l.top, "x"), again = l.folder(pid, Date.now() - HOUR);
  const ends = [l.orphan(dead), l.orphan(l.top, `--dir=${dead}/in`), l.orphan(l.top, fs.realpathSync(dead))];
  const stay = [pid, l.orphan(l.top, `${dead}x/in`), l.orphan(l.top, `/elsewhere${dead}/in`), l.orphan(l.top, path.dirname(dead))];
  takeBack(l.runs);
  assert.deepEqual([ends.map(lives), stay.map(lives)], [[false, false, false], [true, true, true, true]]);
  assert.deepEqual([fs.existsSync(dead), fs.existsSync(again)], [false, false], "the second by the start of the process that has its id now");
});

test("what cannot be told to be of a dead run stays, and the folder it names with it", t => {
  const l = lab(t), { takeBack } = require("./run-folder.cjs"), outside = path.join(l.top, "outside"), id = gone();
  const named = l.folder(id, Date.now() - HOUR), later = l.folder(id, Date.now() + HOUR), kid = spawn(process.execPath, ["-e", WAITS, named], { stdio: "ignore" }), older = l.orphan(later);
  atEnd(t, () => kid.kill("SIGKILL"));
  fs.mkdirSync(path.join(outside, "in"), { recursive: true }), fs.symlinkSync(outside, path.join(l.runs, `${id}-abc`)), fs.mkdirSync(path.join(l.runs, "notes"));
  takeBack(l.runs);
  assert.deepEqual([lives(kid.pid), lives(older)], [true, true], "one whose parent is no process of the run, and one that is older than the run");
  assert.deepEqual([named, later, path.join(outside, "in"), path.join(l.runs, `${id}-abc`), path.join(l.runs, "notes")].map(dir => fs.existsSync(dir)), [true, true, true, true, true]);
});

test("a run does not start where vera-tests leads elsewhere, and takes nothing away there", async t => {
  const l = lab(t), dead = l.folder(gone(), Date.now() - HOUR), outside = path.join(l.top, "outside");
  fs.renameSync(l.runs, outside), fs.symlinkSync(outside, l.runs);
  assert.equal(await l.run("green").ended, 1);
  assert.ok(fs.existsSync(path.join(outside, path.basename(dead), "in")));
});

test("a process is looked at again right before its signal, and a run with nothing to take back asks for no process at its start", async t => {
  const l = lab(t), a = await l.held("loop"), calm = l.ps();
  assert.equal(await l.run("green", calm.env).ended, 0);
  assert.equal(calm.calls().length, 1, "the one look at its own end");
  const other = l.orphan(l.top, "x"), dead = l.folder(gone(), Date.now() - HOUR), said = l.ps(`${other} 1 ${new Date().toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) (\S+) GMT$/, "$1 $3 $2 $5 $4")} node ${dead}/sync.cjs`);
  const r = l.run("green", said.env);
  await until("a second look at that process alone", () => said.calls().filter(call => call.startsWith(`-p ${other} `)).length > 1);
  r.kid.kill("SIGKILL"), await r.ended;
  assert.deepEqual([lives(other), lives(a.pid)], [true, true]);
});

test("longest-life.cjs ends the process that loads it, whatever that one waits for", () => {
  const r = spawnSync(process.execPath, ["-e", WAITS], { env: { ...process.env, NODE_OPTIONS: `--require ${JSON.stringify(LIFE)}`, VERA_TEST_LIFE_MS: "50" }, timeout: 20000 });
  assert.equal(r.signal, "SIGKILL");
});
