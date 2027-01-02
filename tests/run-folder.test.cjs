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
const { endOwn } = require("./own.cjs");

const LIFE = path.join(__dirname, "longest-life.cjs"), HOUR = 3600000, AGO = HOUR / 3, WAITS = "setTimeout(() => {}, 300000)", LOOP = "#!/bin/sh\nn=0; while [ $((n += 1)) -lt 3000 ]; do sleep 0.1; done\n";
// One that was ended and that its parent has not yet asked for (Z) still has its id.
const lives = pid => /^[^Z\s]/.test(spawnSync("/bin/ps", ["-p", String(pid), "-o", "stat="], { encoding: "utf8" }).stdout);
const shown = pid => spawnSync("/bin/ps", ["-p", String(pid), "-ww", "-o", "command="], { encoding: "utf8", env: { ...process.env, LC_ALL: "C.UTF-8" } }).stdout.trim();
const gone = () => spawnSync(process.execPath, ["-e", ""]).pid; // the id of a process that ended

// An app that names no folder, and what was opened in it: what the file says, as a shell in a terminal.
const APP = 'const fs = require("fs"), file = process.argv[2], { cwd, args } = JSON.parse(fs.readFileSync(file, "utf8")); fs.writeFileSync(file + ".new", String(require("child_process").spawn(process.execPath, args, { cwd, stdio: "ignore" }).pid)); fs.renameSync(file + ".new", file + ".kid"); ' + WAITS;

// What a run of the lab does: a folder of its own, a sync.cjs in it that watches no test, and a folder no one can write into.
const RUN = `require("./git-env.cjs");
const test = require("node:test"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { spawn, execFileSync } = require("node:child_process");
const [way, said] = process.argv.slice(2);
setTimeout(() => process.exit(9), 300000).unref();
test("a run", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-")), sync = path.join(dir, "sync.cjs"), put = (file, text) => { fs.writeFileSync(file + ".new", text); fs.renameSync(file + ".new", file); };
  fs.mkdirSync(path.join(dir, "locked/in"), { recursive: true }), fs.chmodSync(path.join(dir, "locked"), 0o500);
  if (way === "green") return;
  if (["clean", "works", "holds"].includes(way)) { // but for "holds" nothing is left in the folder, and but for "clean" two processes that only work there
    const text = "setTimeout(() => {}, 300000)", wait = path.join(os.tmpdir(), "wait.cjs");
    if (way === "holds") fs.writeFileSync(wait, text);
    const kids = way === "clean" ? [] : [os.tmpdir(), dir].map(cwd => spawn(process.execPath, way === "holds" ? [path.relative(cwd, wait)] : ["-e", text], { cwd, stdio: "ignore" }));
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
  await new Promise(() => setTimeout(() => {}, 300000));
});
`;

function lab(t) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "runs-")), temp = path.join(top, "lïnk"), tests = path.join(top, "repo/tests"), runs = path.join(temp, "vera-tests");
  for (const dir of [path.join(top, "tëmp"), tests]) fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync("tëmp", temp); // ps and lsof name it by its real path, as they do with /var on macOS
  for (const name of ["git-env.cjs", "run-folder.cjs"]) if (fs.existsSync(path.join(__dirname, name))) fs.copyFileSync(path.join(__dirname, name), path.join(tests, name));
  for (const [name, text] of [["tests/run.test.cjs", RUN], ["wait.cjs", WAITS], ["app.cjs", APP]]) fs.writeFileSync(path.join(top, "repo", name), text); // for run-folder.cjs there, repo is the checkout
  let n = 0;
  const run = (way, more) => {
    const said = path.join(top, `said-${n++}`), env = { ...process.env, TMPDIR: temp, SYNC: path.join(__dirname, "../skills/hub/templates/sync.cjs"), LIFE, ...more };
    delete env.VERA_TEST_RUN, delete env.NODE_TEST_CONTEXT;
    const kid = spawn(process.execPath, [path.join(tests, "run.test.cjs"), way, said], { env, stdio: "ignore" }), ended = new Promise(done => kid.on("exit", (code, signal) => done(code ?? signal)));
    atEnd(t, () => kid.kill("SIGKILL"));
    return { kid, ended, says: () => until("the run to say what it has", () => fs.existsSync(said) && fs.readFileSync(said, "utf8")) };
  };
  const own = new Map(), end = pid => endOwn([own.get(pid)]), ends = (pid, words, ms = 30000) => {
    const note = { pid, at: Date.now() }, last = note.at + ms; // without the words until they are there, so that the cleanup ends it in any case
    own.set(pid, note), atEnd(t, () => { end(pid); });
    // Until its program is in place, ps shows what started it, whose line can hold the word as well, or neither of the two (#1075).
    for (let line = ""; !words || !line.includes(words) || /mkfifo|exec -a/.test(line); line = shown(pid)) {
      assert.ok(lives(pid), `it ended before ps showed "${words}"`);
      assert.ok(words && Date.now() < last, `what is started is noted with a word of its command: "${line}" has no "${words}"`);
    }
    note.words = words;
  };
  // A run that holds a sync, and the same ended by SIGKILL with all it started but that sync.
  const held = async way => { const r = run(way), has = JSON.parse(await r.says()); ends(has.pid, path.basename(has.folder)); return { ...r, ...has }; };
  const killed = async way => { const r = await held(way); r.kid.kill("SIGKILL"), await r.ended; assert.ok(lives(r.pid) && fs.existsSync(r.folder), "the sync and the folder outlive the run"); return r; };
  // A folder as a run leaves it, and a process that waits with no parent of this test, as what a dead run left has none. Its input never ends, so a node gets a longest life.
  const folder = (pid, began) => { const dir = path.join(runs, `${pid}-${began.toString(36)}`); fs.mkdirSync(path.join(dir, "in"), { recursive: true }); return dir; };
  const start = (cwd, ...command) => { const pid = Number(execFileSync("/bin/sh", ["-c", '[ -p "$0" ] || mkfifo "$0"; "$@" <>"$0" >/dev/null 2>&1 & echo $!', path.join(top, "input"), ...command], { cwd, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: `--require ${JSON.stringify(LIFE)}` } })); ends(pid, command.at(-1)); return pid; };
  // A process that ps shows as `/usr/bin/env node <script>` for as long as it runs, in place of the moment before env has become node (#1050): a shell under that name, which runs the file `node` of its folder.
  const asEnv = (words, as = "/usr/bin/env") => { const cwd = path.join(top, "env"); fs.mkdirSync(cwd, { recursive: true }), fs.writeFileSync(path.join(cwd, words[0]), LOOP); const pid = start(cwd, "/bin/bash", "-c", 'exec -a "$0" /bin/bash "$@"', as, ...words); assert.equal(shown(pid), [as, ...words].join(" ")); return pid; };
  const orphan = (cwd, ...args) => start(cwd, process.execPath, path.join(top, "repo/wait.cjs"), ...args); // by itself a script of the checkout
  const inApp = async (cwd, ...args) => { const file = path.join(top, `app-${n++}`); fs.writeFileSync(file, JSON.stringify({ cwd, args: ["-e", WAITS, ...args] })), start(top, process.execPath, path.join(top, "repo/app.cjs"), file); const pid = Number(await until("the app to open it", () => fs.existsSync(file + ".kid") && fs.readFileSync(file + ".kid", "utf8"))); ends(pid, args.at(-1) || WAITS); return pid; };
  // A ps, or an lsof, that writes down each call, answers the list of all with what `list` says, where it is given, and does `all` at each.
  const tool = (name, all, list) => { const bin = path.join(top, "bin"), log = path.join(top, "log"); fs.mkdirSync(bin, { recursive: true }), fs.writeFileSync(log, ""); fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$*" >> "${log}"\n${list ? `[ "$1" = -p ] || { echo '${list}'; exit 0; }\n` : ""}${all || ""}\nexec ${name === "ps" ? "/bin/ps" : "/usr/sbin/lsof"} "$@"\n`, { mode: 0o755 }); return { env: { PATH: `${bin}:${process.env.PATH}` }, calls: of => fs.readFileSync(log, "utf8").split("\n").filter(call => call.startsWith(of)) }; };
  const { takeBack } = require(path.join(tests, "run-folder.cjs"));
  return { asEnv, end, ends, takeBack, top, temp, runs, run, held, killed, folder, start, orphan, inApp, tool, left: () => fs.readdirSync(temp) };
}

test("a program is noted once ps shows it, and one that ends at once or never shows its word is said to (#1075)", t => {
  const l = lab(t), run = line => { const kid = spawn("/bin/sh", ["-c", line], { stdio: "ignore" }); atEnd(t, () => kid.kill("SIGKILL")); return kid.pid; };
  // Both are held back: until then ps shows a line without the word, and the line of the shell of start(), which has it too.
  for (const line of ["sleep 1; exec sleep 30$((0 + 1))", "sleep 1; exec sleep 301 # mkfifo"]) { const pid = run(line); l.ends(pid, "sleep 301"); assert.equal(shown(pid), "sleep 301"); }
  assert.throws(() => l.ends(run("exit 0"), "sleep 301"), /ended before ps showed "sleep 301"/);
  const other = run("exec sleep 30$((0 + 2))");
  l.ends(other, "sleep 302"); // in place, so that the short limit measures no start
  assert.throws(() => l.ends(other, "sleep 301", 3000), /what is started is noted with a word of its command: "sleep 302" has no "sleep 301"/);
  assert.equal(l.end(other).length, 1, "the cleanup ends it all the same");
});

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

test("of a dead run a script of its folder ends, and one of this checkout that names it, and no other process", t => {
  const l = lab(t), { takeBack } = l, dead = l.folder(gone(), Date.now() - AGO), pid = l.orphan(l.top, "x"), again = l.folder(pid, Date.now() - HOUR), real = fs.realpathSync(dead), link = path.join(l.top, "way");
  const put = (name, text) => { fs.writeFileSync(path.join(dead, "in", name), text, { mode: 0o755 }); return path.join(dead, "in", name); }, script = put("wait.cjs", WAITS);
  fs.symlinkSync("repo", link);
  const ends = { "a script there": l.start(l.top, process.execPath, script), "the same by a path from there": l.start(dead, process.execPath, "in/wait.cjs", "../../.."), "one that its first line starts": l.start(l.top, put("orca", LOOP), "x"), "one by env": l.start(l.top, put("pn", `#!/usr/bin/env node\n${WAITS}`)),
    "a script of the checkout by a link": l.start(l.top, process.execPath, path.join(link, "wait.cjs"), dead) };
  for (const name of [real, real.replace(/^\/private(?=\/(?:tmp|var)\/)/, ""), `file://${dead}/in`, `--dir=${dead}/in`]) ends[name] = l.orphan(l.top, name);
  const stay = [pid, l.orphan(l.top, `${dead}x/in`), l.orphan(l.top, path.dirname(dead))], of = is => Object.keys(ends).filter(what => is(ends[what]));
  assert.deepEqual([of(pid => !lives(pid)), stay.map(lives)], [[], [true, true, true]], "each of them runs");
  takeBack(l.runs, Date.now(), 0); // as on a computer that started long ago
  assert.deepEqual([of(lives), stay.map(lives)], [[], [true, true, true]]);
  assert.deepEqual([fs.existsSync(dead), fs.existsSync(again)], [false, false], "the second by the start of the process that has its id now");
});

test("a script of a dead run's folder ends also while ps still shows the env that starts it, and none that env starts from elsewhere or by another name", t => {
  const l = lab(t), put = (dir, text, name = "pn") => { fs.writeFileSync(path.join(dir, name), text); return path.join(dir, name); }, by = name => `#!/usr/bin/env ${name}\n`, old = Date.now() - AGO, id = gone();
  const dead = l.folder(id, old), pid = l.asEnv(["node", put(dead, by("node")), "x"]);
  const stay = { "a script of another folder": dir => l.asEnv(["node", put(l.top, by("node")), dir]), "a script of the checkout that names it": dir => l.asEnv(["node", path.join(l.top, "repo/wait.cjs"), dir]), "another program than the script names": dir => l.asEnv(["perl", put(dir, by("node"))]),
    "a script that names no env": dir => l.asEnv(["node", put(dir, "#!node\n")]), "an option before the script": dir => l.asEnv(["node", "--no-warnings", put(dir, by("node"))]), "another env": dir => l.asEnv(["node", put(dir, by("node"))], "/opt/bin/env") };
  const all = Object.entries(stay).map(([what, start], k) => { const dir = l.folder(id, old - 1 - k); return { what, dir, pid: start(dir) }; });
  l.takeBack(l.runs, Date.now(), 0);
  assert.deepEqual([lives(pid), fs.existsSync(dead)], [false, false]);
  assert.deepEqual(all.filter(({ dir, pid }) => !lives(pid) || !fs.existsSync(dir)).map(({ what }) => what), [], "these were ended, or lost their folder");
});

test("what cannot be told to be of a dead run stays, and the folder it works in or names with it", async t => {
  const l = lab(t), { takeBack } = l, id = gone(), old = Date.now() - AGO, kid = (...args) => { const k = spawn(process.execPath, ["-e", WAITS, ...args], { stdio: "ignore" }); atEnd(t, () => k.kill("SIGKILL")); return k.pid; };
  const named = dir => l.orphan(l.top, dir), node = (...args) => dir => l.start(dir, process.execPath, ...args), put = (dir, text) => { fs.writeFileSync(dir + "/run", text, { mode: 0o755 }); return dir + "/run"; }, other = path.join(fs.realpathSync(l.top), "sync.cjs");
  const of = { "a child of a process that lives": kid, "a path that only ends like the folder": dir => named(`/elsewhere${dir}/in`), "a path on another computer": dir => named(`other:${dir}/in`),
    "a shell in an app that is younger than the run": l.inApp, "a command in such an app": dir => l.inApp(l.top, dir),
    "a program that is not node, as screen": dir => l.start(dir, "/bin/sleep", "300"), "one that reads there": dir => l.start(l.top, "/usr/bin/perl", "-e", "sleep 300", dir + "/in"),
    "a tool with a #! line of its own, started there": dir => l.start(dir, put(l.top, LOOP)), "a script there by a path from the temp folder": dir => l.start(l.temp, process.execPath, path.relative(l.temp, put(dir, WAITS))), "the same from vera-tests": dir => l.start(l.runs, process.execPath, path.relative(l.runs, put(dir, WAITS))),
    "a shell that runs a file there, which names it in a comment": dir => l.start(l.top, "/bin/sh", put(dir, LOOP.replace("!", " "))), "a file there behind a typed sh": dir => l.start(l.top, "sh", put(dir, LOOP)),
    "a script of the checkout that only works there": l.orphan, "another hub's sync, started there": node(other, "--start"), "the same with the folder in its command": dir => l.start(l.top, process.execPath, other, dir),
    "the same by a path from there": dir => l.start(dir, process.execPath, path.relative(fs.realpathSync(dir), other)), "the same by a link there": dir => { fs.symlinkSync(other, dir + "/run"); return l.start(l.top, process.execPath, dir + "/run"); },
    "code in the command": dir => node("-e", WAITS, dir)(dir), "no script": node(), "an option alone": node("-i"), "a script from the input": node("-"), "an option with a value": node("--conditions", "dev", other), "an option before a script there": dir => l.start(l.top, process.execPath, "--no-warnings", put(dir, WAITS)) };
  const all = {};
  fs.writeFileSync(other, WAITS);
  for (const [what, [began, start]] of [...Object.entries(of).map(([what, start], k) => [what, [old - k, start]]), ["one older than the run", [Date.now() + HOUR / 2, named]], ["one that began long after the run", [old - HOUR, named]]]) { const dir = l.folder(id, began); all[what] = { dir, pid: await start(dir) }; }
  assert.deepEqual(Object.entries(all).filter(([, { pid }]) => !lives(pid)).map(([what]) => what), [], "each of them runs");
  takeBack(l.runs, Date.now() + HOUR, 0); // later than the start of the run that is younger than its process
  assert.deepEqual(Object.entries(all).filter(([, { dir, pid }]) => !lives(pid) || !fs.existsSync(dir)).map(([what]) => what), [], "these were ended, or lost their folder");
  for (const [boot, what] of [[old + AGO / 2, "of a run before the last boot nothing can be left"], [NaN, "nobody knows when the computer started"]]) {
    const dir = l.folder(id, old - 99), pid = named(dir);
    takeBack(l.runs, Date.now(), boot);
    assert.deepEqual([lives(pid), fs.existsSync(dir)], [true, true], what);
    l.end(pid);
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
