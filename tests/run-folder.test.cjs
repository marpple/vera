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

const LIFE = path.join(__dirname, "longest-life.cjs"), HOUR = 3600000, AGO = HOUR / 3, WAITS = "setTimeout(() => {}, 300000)";
// One that was ended and that its parent has not yet asked for (Z) still has its id.
const lives = pid => /^[^Z\s]/.test(spawnSync("/bin/ps", ["-p", String(pid), "-o", "stat="], { encoding: "utf8" }).stdout);
const gone = () => spawnSync(process.execPath, ["-e", ""]).pid; // the id of a process that ended

// An app that names no folder, and what was opened in it: what the file says, as a shell in a terminal.
const APP = 'const fs = require("fs"), file = process.argv[1], { cwd, args } = JSON.parse(fs.readFileSync(file, "utf8")); fs.writeFileSync(file + ".new", String(require("child_process").spawn(process.execPath, args, { cwd, stdio: "ignore" }).pid)); fs.renameSync(file + ".new", file + ".kid"); ' + WAITS;

// What a run of the lab does: a folder of its own, a sync.cjs in it that watches no test, and a folder no one can write into.
const RUN = `require("./git-env.cjs");
const test = require("node:test"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { spawn, execFileSync } = require("node:child_process");
const [way, said] = process.argv.slice(2);
test("a run", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-")), sync = path.join(dir, "sync.cjs"), put = (file, text) => { fs.writeFileSync(file + ".new", text); fs.renameSync(file + ".new", file); };
  fs.mkdirSync(path.join(dir, "locked/in"), { recursive: true }), fs.chmodSync(path.join(dir, "locked"), 0o500);
  if (way === "green") return;
  if (["clean", "works", "holds"].includes(way)) { // but for "holds" nothing is left in the folder, and but for "clean" two processes that only work there
    const kids = way === "clean" ? [] : [os.tmpdir(), dir].map(cwd => spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)"], { cwd, stdio: "ignore" }));
    for (const kid of kids) kid.unref();
    if (way !== "holds") fs.chmodSync(path.join(dir, "locked"), 0o700), fs.rmSync(dir, { recursive: true });
    return put(said, JSON.stringify(kids.map(kid => kid.pid)));
  }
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
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "runs-")), temp = path.join(top, "lïnk"), tests = path.join(top, "repo/tests"), runs = path.join(temp, "vera-tests");
  for (const dir of [path.join(top, "tëmp"), tests]) fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync("tëmp", temp); // ps and lsof name it by its real path, as they do with /var on macOS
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
  const ends = pid => atEnd(t, () => { try { if (lives(pid)) process.kill(pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; } }); // it can end between the two
  // A run that holds a sync, and the same ended by SIGKILL with all it started but that sync.
  const held = async way => { const r = run(way), has = JSON.parse(await r.says()); ends(has.pid); return { ...r, ...has }; };
  const killed = async way => { const r = await held(way); r.kid.kill("SIGKILL"), await r.ended; assert.ok(lives(r.pid) && fs.existsSync(r.folder), "the sync and the folder outlive the run"); return r; };
  // A folder as a run leaves it, and a process that waits with no parent of this test, as what a dead run left has none.
  const folder = (pid, began) => { const dir = path.join(runs, `${pid}-${began.toString(36)}`); fs.mkdirSync(path.join(dir, "in"), { recursive: true }); return dir; };
  const start = (cwd, ...command) => { const pid = Number(execFileSync("/bin/sh", ["-c", '"$@" >/dev/null 2>&1 & echo $!', "sh", ...command], { cwd, encoding: "utf8" })); ends(pid); return pid; };
  const orphan = (cwd, ...args) => start(cwd, process.execPath, "-e", WAITS, ...args);
  const inApp = async (cwd, ...args) => { const file = path.join(top, `app-${n++}`); fs.writeFileSync(file, JSON.stringify({ cwd, args: ["-e", WAITS, ...args] })), start(top, process.execPath, "-e", APP, file); const pid = Number(await until("the app to open it", () => fs.existsSync(file + ".kid") && fs.readFileSync(file + ".kid", "utf8"))); ends(pid); return pid; };
  // A ps, or an lsof, that writes down each call, answers the list of all with what `list` says, where it is given, and does `all` at each.
  const tool = (name, all, list) => { const bin = path.join(top, "bin"), log = path.join(top, "log"); fs.mkdirSync(bin, { recursive: true }), fs.writeFileSync(log, ""); fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$*" >> "${log}"\n${list ? `[ "$1" = -p ] || { echo '${list}'; exit 0; }\n` : ""}${all || ""}\nexec ${name === "ps" ? "/bin/ps" : "/usr/sbin/lsof"} "$@"\n`, { mode: 0o755 }); return { env: { PATH: `${bin}:${process.env.PATH}` }, calls: of => fs.readFileSync(log, "utf8").split("\n").filter(call => call.startsWith(of)) }; };
  const { takeBack } = require(path.join(tests, "run-folder.cjs")); // for it, repo is the checkout
  return { takeBack, top, temp, runs, run, held, killed, folder, start, orphan, inApp, tool, left: () => fs.readdirSync(temp) };
}

for (const [way, what] of [["loop", "a sync.cjs"], ["--start", "a sync.cjs of --start"]]) test(`${what} that outlived its killed test is gone after the next run started, and so is the folder`, async t => {
  const l = lab(t), dead = await l.killed(way);
  assert.equal(await l.run("green").ended, 0);
  assert.deepEqual([lives(dead.pid), l.left()], [false, []]);
});

test("a run that lives keeps its folder and its processes while others start", async t => {
  const l = lab(t), a = await l.held("loop"), { takeBack } = l;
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
  const l = lab(t), { takeBack } = l, dead = l.folder(gone(), Date.now() - AGO), pid = l.orphan(l.top, "x"), again = l.folder(pid, Date.now() - HOUR), real = fs.realpathSync(dead);
  const script = path.join(dead, "in/orca"), waits = ["repo/wait.cjs", path.relative(l.top, dead) + "/in/wait.cjs"].map(file => path.join(l.top, file)); // as a stand-in that a sync.cjs started and left
  for (const file of waits) fs.writeFileSync(file, WAITS);
  fs.writeFileSync(script, "#!/bin/sh\nwhile :; do sleep 0.1; done\n", { mode: 0o755 });
  const ends = [l.orphan(dead), l.start(l.top, script, "x"), l.start(l.top, process.execPath, waits[0], dead), l.start(l.top, process.execPath, waits[1]), l.start(dead, process.execPath, "in/wait.cjs"), l.orphan(l.top, "--", `--dir=${dead}/in`), ...[real, real.replace(/^\/private(?=\/(?:tmp|var)\/)/, ""), `file://${dead}/in`].map(name => l.orphan(l.top, name))];
  const stay = [pid, l.orphan(l.top, `${dead}x/in`), l.orphan(l.top, path.dirname(dead))];
  assert.deepEqual([...ends, ...stay].filter(pid => !lives(pid)), [], "each of them runs");
  takeBack(l.runs, Date.now(), 0); // as on a computer that started long ago
  assert.deepEqual([ends.filter(lives), stay.map(lives)], [[], [true, true, true]]);
  assert.deepEqual([fs.existsSync(dead), fs.existsSync(again)], [false, false], "the second by the start of the process that has its id now");
});

test("what cannot be told to be of a dead run stays, and the folder it works in or names with it", async t => {
  const l = lab(t), { takeBack } = l, id = gone(), old = Date.now() - AGO, kid = (...args) => { const k = spawn(process.execPath, ["-e", WAITS, ...args], { stdio: "ignore" }); atEnd(t, () => k.kill("SIGKILL")); return k.pid; };
  const of = { "a child of a process that lives": [old, kid], "one older than the run": [Date.now() + HOUR / 2, l.orphan], "a path that only ends like the folder": [old - 1, dir => l.orphan(l.top, `/elsewhere${dir}/in`)],
    "a shell in an app that is younger than the run": [old - 2, l.inApp], "a command in such an app": [old - 3, dir => l.inApp(l.top, dir)], "a path on another computer": [old - 4, dir => l.orphan(l.top, `other:${dir}/in`)],
    "a program that is not node, as screen": [old - 5, dir => l.start(dir, "/bin/sleep", "300")], "one that reads there": [old - 6, dir => l.start(l.top, "/usr/bin/tail", "-f", "/dev/null", dir + "/in")], "a shell that runs a file there": [old - 7, dir => { fs.writeFileSync(dir + "/run", "while :; do sleep 0.1; done\n"); return l.start(l.top, "/bin/sh", dir + "/run"); }],
    "a file there behind a typed sh": [old - 9, dir => { fs.writeFileSync(dir + "/run", "#!/bin/sh\nwhile :; do sleep 0.1; done\n"); return l.start(l.top, "sh", dir + "/run"); }],
    "the sync of another hub, started in the folder": [old - 10, dir => l.start(dir, process.execPath, other, "--start")], "the same by a path from there": [old - 11, dir => l.start(dir, process.execPath, path.relative(fs.realpathSync(dir), other))], "a node that began long after the run": [old - HOUR, l.orphan] };
  const all = {}, other = path.join(fs.realpathSync(l.top), "sync.cjs");
  fs.writeFileSync(other, WAITS);
  for (const [what, [began, start]] of Object.entries(of)) { const dir = l.folder(id, began); all[what] = { dir, pid: await start(dir) }; }
  assert.deepEqual(Object.entries(all).filter(([, { pid }]) => !lives(pid)).map(([what]) => what), [], "each of them runs");
  takeBack(l.runs, Date.now() + HOUR, 0); // later than the start of the run that is younger than its process
  assert.deepEqual(Object.entries(all).filter(([, { dir, pid }]) => !lives(pid) || !fs.existsSync(dir)).map(([what]) => what), [], "these were ended, or lost their folder");
  for (const [boot, what] of [[old + AGO / 2, "of a run before the last boot nothing can be left"], [NaN, "nobody knows when the computer started"]]) {
    const dir = l.folder(id, old - 8), pid = l.orphan(dir);
    takeBack(l.runs, Date.now(), boot);
    assert.deepEqual([lives(pid), fs.existsSync(dir)], [true, true], what);
    process.kill(pid, "SIGKILL");
  }
});

test("nothing but the folders of runs is taken out of vera-tests, and a run does not start where that leads elsewhere", async t => {
  const l = lab(t), { takeBack } = l, outside = path.join(l.top, "outside"), id = gone(), dead = path.basename(l.folder(id, Date.now() - HOUR)), link = path.join(l.runs, `${id}-${(Date.now() - AGO).toString(36)}`);
  fs.mkdirSync(path.join(outside, "in"), { recursive: true }), fs.symlinkSync(outside, link);
  const kept = ["notes", `${id}-notes`, `${dead}old`];
  for (const name of kept) fs.mkdirSync(path.join(l.runs, name));
  takeBack(l.runs);
  assert.deepEqual([fs.readdirSync(l.runs).sort(), fs.readdirSync(outside)], [[path.basename(link), ...kept].sort(), ["in"]], "a name without a time at which a run can have begun is none");
  l.folder(id, Date.now() - HOUR), fs.renameSync(l.runs, outside + 2), fs.symlinkSync(outside + 2, l.runs);
  const before = fs.readdirSync(outside + 2);
  assert.equal(await l.run("green").ended, 1);
  assert.deepEqual(fs.readdirSync(outside + 2), before);
});

test("a process that only works in the folder of a run ends with it, also where nothing else is left there", async t => {
  for (const way of ["works", "holds"]) {
    // Only the run and its own children are listed: what else began on the computer meanwhile would hide how it takes the ones it has ended.
    const l = lab(t), r = l.run(way, l.tool("ps", `[ "$1" = -p ] || { /bin/ps "$@" | /usr/bin/awk -v run=$PPID '$1 == run || $2 == run'; exit; }`).env), pids = JSON.parse(await r.says());
    assert.deepEqual([await r.ended, pids.map(lives), l.left()], [0, [false, false], []], way);
  }
});

test("where ps does not answer, a run ends all the same and leaves a folder that holds something to the next one", async t => {
  const l = lab(t), held = () => fs.existsSync(l.runs) ? fs.readdirSync(l.runs).length : 0;
  for (const [k, all] of ["exit 1", "exec /bin/sleep 50"].entries()) {
    const r = l.run("green", l.tool("ps", all).env);
    await until("the run to end", () => r.kid.exitCode !== null);
    assert.deepEqual([r.kid.exitCode, held()], [0, k + 1], all);
  }
  assert.deepEqual([await l.run("clean", l.tool("ps", "exit 1").env).ended, held()], [0, 2], "an empty one goes");
  assert.deepEqual([await l.run("green").ended, l.left()], [0, []]);
});

test("where lsof does not answer, a process that only works in a folder and that folder stay for the next run", async t => {
  const l = lab(t), { env } = l.tool("lsof", "exit 1"), r = l.run("holds", env), pids = JSON.parse(await r.says()), now = () => [pids.map(lives), l.left()];
  assert.deepEqual([await r.ended, ...now()], [0, [true, true], ["vera-tests"]], "at the end of its run");
  assert.deepEqual([await l.run("clean", env).ended, ...now()], [0, [true, true], ["vera-tests"]], "when another one starts");
  assert.deepEqual([await l.run("clean").ended, ...now()], [0, [false, false], []]);
});

test("a process is looked at again right before its signal, and a run with nothing to take back asks for no process at its start", async t => {
  const l = lab(t), a = await l.held("loop"), calm = l.tool("ps");
  assert.equal(await l.run("green", calm.env).ended, 0);
  assert.deepEqual([calm.calls("-x").length, calm.calls(`-p ${a.kid.pid} `)], [1, []], "the one look at its own end, and none at the run that lives");
  for (let k = 1; k < 4; k++) l.folder(gone(), Date.now() - k * HOUR);
  assert.deepEqual([await l.run("green", calm.env).ended, calm.calls("-x").length], [0, 3], "one more look takes three dead runs back");
  for (const same of ["start", "command"]) {
    const l = lab(t), dead = l.folder(gone(), Date.now() - 5000), other = l.orphan(l.top, dead), [began, command] = ["lstart=", "command="].map(what => execFileSync("/bin/ps", ["-p", String(other), "-ww", "-o", what], { encoding: "utf8", env: { ...process.env, LC_ALL: "C.UTF-8", TZ: "UTC" } }).trim());
    const said = l.tool("ps", "", `${other} 1 S ${same === "start" ? began : new Date(Date.parse(`${began} UTC`) + 60000).toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) (\S+) GMT$/, "$1 $3 $2 $5 $4")} ${same === "command" ? command : `${command}2 ${dead}`}`), r = l.run("green", said.env);
    await until("a second look at that process alone", () => said.calls(`-p ${other} `).length > 1);
    r.kid.kill("SIGKILL"), await r.ended;
    assert.ok(lives(other), `one with the same ${same} alone`);
  }
});

test("longest-life.cjs ends the process that loads it, whatever that one waits for", () => {
  const r = spawnSync(process.execPath, ["-e", WAITS], { env: { ...process.env, NODE_OPTIONS: `--require ${JSON.stringify(LIFE)}`, VERA_TEST_LIFE_MS: "50" }, timeout: 20000 });
  assert.equal(r.signal, "SIGKILL");
});
