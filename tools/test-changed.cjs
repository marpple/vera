#!/usr/bin/env node
"use strict";
// Runs the test files a change can break: the check before a push. CI runs the whole suite on every pull request, on a
// runner that runs nothing else; a whole `node --test` beside the runs of other sessions takes many minutes and fails in
// tests the change never touched.
//
//   node tools/test-changed.cjs [--list | --now] [<base>]
//
// The change is what differs from the merge base with <base> (origin/main by default), committed or not, and each file
// git does not track yet. It picks:
// - each test file that changed, and each test that names it: one test file runs another for the preview;
// - each test that names a changed file: its base name and, for a file in a folder, the top folder of its path. A test
//   reads or runs the files it names, and reaches a file of canary/ or .github/ only by naming that folder. What a test
//   requires from this folder (helpers.cjs) counts as its own text, but not git-env.cjs, which every test loads;
// - for a change under tools/canary/, each test that names the packager, which builds the preview from that folder;
// - each test that lists a folder a changed file is in: it can hold a rule over every file there and name none of them;
// - the tests that read the repo as a whole, since a file added, removed or renamed is theirs to see.
// For a file of either runtime this is a first pass. A test also reads files it never names, through a script that loads
// another one or through the packager: in one traced run on 2026-12-25 the tests read repo files 1,111 times, and this
// picked the reading test for 505 of them.
// --list prints the picked files and runs nothing. It exits as `node --test` does, 0 when it picked nothing, and 128 and
// the signal's number when it was interrupted.
// The full checks of one user on one computer take turns. A run that would start tests first lets TURN wait for its place,
// in the list that the preview's hubs use too: TURN says on stderr what it waits for, and gives up after 30 minutes. The place
// is free once this process is gone. --list asks for no place. --now takes one beside the others, for a person who knows why:
// runs that come later wait for it, those already waiting do not.
// A test file that runs for over 20 minutes is ended and named, and the check fails: one that stands still would hold every turn.
// Started by git (a hook, `git rebase --exec`), it reads this repo all the same, not the one git's variables name.
require("../tests/git-env.cjs");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// What these read is every guide, every template and the size of the skill: they run in a second or two.
const ALWAYS = ["agents-md", "repo-setup", "readme", "size-budget", "template-copies"].map((name) => `tests/${name}.test.cjs`);

// What each other test lists or copies, itself or through a script it starts: a file changed or added below one of these
// folders is one it reads. The folders are as narrow as the test's own, since some of these tests take most of a minute. A
// test that lists a folder without a row here fails: tests/git-env.cjs, which every test loads first, stops it. A copy and a
// script get their row by hand. asPreview in tests/helpers.cjs copies skills/hub, to read named files: no row.
const FOLDERS = {
  "channel": ["tests"], "git-env": ["tests"], "sync-ends": ["tests"], "test-changed": ["tests"],
  "waits-end": ["skills/hub/scripts", "skills/hub/templates", "canary/skills/hub/scripts", "canary/skills/hub/templates"],
  "codex": ["skills/hub/references"], "findhub": ["skills/hub/references"], "worker-model": ["skills/hub/references"],
  "allow": ["skills/hub/references", "canary/skills/hub/references"],
  "canary": ["skills", "hooks", "canary", ".claude-plugin", "tools/canary"],
  "canary-check-turns": ["skills/hub", "canary/skills/hub"],
  "canary-closing-page": ["canary/skills/hub/pages"], "canary-closing-view": ["canary/skills/hub/pages"],
  "canary-closing-wait": ["canary/skills/hub/pages", "canary/skills/hub/templates"],
  "canary-doc-page": ["skills/hub/templates", "canary/skills/hub/templates"],
  "canary-item-servers": ["skills/hub", "canary/skills/hub"],
  "canary-move": ["canary/skills/hub"],
  "canary-page-parts": ["canary/skills/hub/pages", "canary/skills/hub/scripts"],
  "canary-stage-review": ["skills/hub/references", "canary/skills/hub/references"],
  "canary-stage-tabs": ["canary/skills/hub/pages", "canary/skills/hub/templates"],
  "canary-start-answer": ["canary/skills/hub/pages"], "canary-start-view": ["canary/skills/hub/pages"],
  "canary-talk-web": ["canary/skills/hub/references"],
  "canary-write": ["skills/hub", "hooks", "canary", ".claude-plugin", "tools/canary"],
  "doctor": ["skills/hub/scripts", "skills/hub/templates"],
  "manifests": ["skills", "canary/skills"],
  "no-ci": ["skills/hub/references", "canary/skills/hub/references"],
  "prune": ["skills/hub/references", "skills/hub/scripts", "canary/skills/hub/pages", "canary/skills/hub/references", "canary/skills/hub/scripts"],
  "resume-protocol": ["skills/hub/references", "skills/hub/scripts"],
  "sandbox-run": ["skills/hub/templates", "tools/sandbox-seeds"],
  "skill-text": ["skills", "hooks", "canary/hooks", "canary/skills/hub/references", "canary/skills/hub/scripts", "canary/skills/hub/templates"],
  "statecheck": ["skills"],
  "statefile": ["skills/hub/scripts"],
  "walkthrough": ["skills/hub/templates"],
  "walkthrough-canary": ["canary/skills/hub/templates"],
};
const within = (file, folder) => file === folder || file.startsWith(`${folder}/`);

const PACKAGER = "tools/package-canary.cjs", PACKAGER_READS = "tools/canary/";

// tests: [[path, text]] of every test file. Returns { run: the picked paths in order, unnamed: the changed files that
// no test names }. tests/ is where the tests are, so it is no folder a test has to name.
function pick(changed, tests, folders = FOLDERS) {
  const picked = new Set(), unnamed = [];
  const isTest = (file) => /^tests\/[^/]+\.test\.cjs$/.test(file);
  const names = (text, file) => { const top = file.includes("/") ? file.split("/")[0] : ""; return text.includes(path.posix.basename(file)) && (!top || top === "tests" || text.includes(top)); };
  for (const file of changed) {
    if (isTest(file)) picked.add(file);
    // The packager reads its folder: a patch there changes what each test that builds the preview gets.
    const read = file.startsWith(PACKAGER_READS) ? [file, PACKAGER] : [file];
    const naming = tests.filter(([test, text]) => test !== file && read.some((f) => names(text, f))).map(([test]) => test);
    for (const test of naming) picked.add(test);
    for (const [name, own] of Object.entries(folders)) if (own.some((folder) => within(file, folder))) picked.add(`tests/${name}.test.cjs`);
    if (!naming.length && !isTest(file)) unnamed.push(file);
  }
  if (changed.length) for (const test of ALWAYS) picked.add(test);
  const known = new Set(tests.map(([test]) => test));
  return { run: [...picked].filter((test) => known.has(test)).sort(), unnamed };
}

// A test file's text with the text of what it requires from its own folder.
function textOf(file) {
  const text = fs.readFileSync(file, "utf8");
  const local = [...text.matchAll(/require\("(\.\/[\w./-]+)"\)/g)].map((m) => path.join(path.dirname(file), m[1])).filter((p) => path.basename(p) !== "git-env.cjs" && fs.existsSync(p) && fs.statSync(p).isFile());
  return [text, ...local.map((p) => fs.readFileSync(p, "utf8"))].join("\n");
}

const TURN = "canary/skills/hub/scripts/checkturn.cjs";
// Whether this process or one above it holds a place: a run whose test started this one, or the shell of a worker's line
// that ran TURN itself. Waiting for that place would be waiting for itself. The folder is the one TURN keeps its list in.
function holdsTurn() {
  const { env, platform } = process, home = os.homedir(), xdg = env.XDG_CACHE_HOME;
  const cache = env.VERA_CACHE_DIR || (xdg && path.isAbsolute(xdg) ? xdg : platform === "darwin" ? path.join(home, "Library", "Caches") : (platform === "win32" && env.LOCALAPPDATA) || path.join(home, ".cache"));
  try {
    const dir = path.join(cache, "vera-check-turns"), newest = Math.max(...fs.readdirSync(dir).map((name) => Number((name.match(/^turns\.(\d+)\.json$/) || [])[1] || 0)));
    const held = JSON.parse(fs.readFileSync(path.join(dir, `turns.${newest}.json`), "utf8")).filter((e) => e.at);
    // In the words TURN writes, so that `born` compares: another process can have the id of one that is gone.
    const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid=,lstart="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...env, LC_ALL: "C", TZ: "UTC" } });
    const all = new Map([...rows.matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/gm)].map(([, pid, parent, group, born]) => [Number(pid), { parent: Number(parent), group: Number(group), born }]));
    const above = new Set();
    for (let pid = process.pid; all.has(pid) && !above.has(pid); pid = all.get(pid).parent) above.add(pid);
    // A shell that is gone holds its place for as long as its group lives, and this process can be the one that is left.
    return held.some((e) => (all.has(e.pid) ? above.has(e.pid) && all.get(e.pid).born === e.born : e.group && all.get(process.pid).group === e.pid));
  } catch { return false; } // no list, or no ps: TURN says what it cannot do
}

// Ends a test file that runs for over FILE_MINUTES, with what hangs below it, and says which: the runner then counts it as failed.
// The runner's own --test-timeout ends no file that stands still in a synchronous call or a loop (tried with Node 26). It counts
// its looks and not the time, which goes on while the computer sleeps; the first look can come right after the file began. What a
// program left behind when it ended has another parent by then and is not found: the next test run takes it back where
// tests/run-folder.cjs knows it.
// The longest file, tests/canary-hub-watch.test.cjs, took 460 s on a full Mac on 2027-01-02. When it takes half the limit, split it.
const FILE_MINUTES = Number(process.env.VERA_CHECK_FILE_MINUTES) || 20, LOOKS = 20;
function endLate(runner) {
  const seen = new Map();
  return setInterval(() => {
    let rows;
    try { rows = [...execFileSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28, timeout: 30000, killSignal: "SIGKILL" }).matchAll(/^\s*(\d+)\s+(\d+)\s+(.*)$/gm)].map(([, pid, parent, command]) => ({ pid: Number(pid), parent: Number(parent), command })); } catch { return; }
    const below = (pid) => [pid, ...rows.filter((row) => row.parent === pid).flatMap((row) => below(row.pid))];
    for (const { pid, command } of rows.filter((row) => row.parent === runner.pid)) {
      seen.set(pid, (seen.get(pid) || 0) + 1);
      if (seen.get(pid) !== LOOKS + 1) continue;
      console.error(`test-changed: ended ${(/tests\/[\w-]+\.test\.cjs/.exec(command) || [command])[0]}, which ran for over ${FILE_MINUTES} minutes`);
      for (const id of below(pid)) try { process.kill(id, "SIGKILL"); } catch { /* it ended by itself */ }
    }
  }, FILE_MINUTES * 60000 / LOOKS);
}

async function main(argv) {
  const list = argv.includes("--list"), now = argv.includes("--now");
  const [base = "origin/main"] = argv.filter((a) => a !== "--list" && a !== "--now");
  const root = path.join(__dirname, "..");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n").filter(Boolean);
  let from;
  try { [from] = git("merge-base", base, "HEAD"); }
  catch { console.error(`test-changed: no merge base with ${base}. Fetch it, or name another base.`); return 2; }
  const look = () => {
    const changed = [...new Set([...git("diff", "--name-only", "--no-renames", from), ...git("ls-files", "--others", "--exclude-standard")])];
    const tests = fs.readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".test.cjs")).map((f) => [`tests/${f}`, textOf(path.join(root, "tests", f))]);
    return { changed, tests, ...pick(changed, tests) };
  };
  let child, stopped;
  const node = (args, env = process.env) => new Promise((done, failed) => { child = spawn(process.execPath, args, { cwd: root, env, stdio: "inherit" }); child.on("exit", done); child.on("error", failed); });
  if (!list && look().run.length) {
    // Always SIGTERM: the test runner ends its test files on it, and leaves them running on SIGHUP.
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { stopped = 128 + os.constants.signals[signal]; child?.kill("SIGTERM"); });
    if (!holdsTurn()) await node([TURN], now ? { ...process.env, VERA_CHECK_PLACES: "1000000" } : process.env); // so many places that one is free, and the run still stands in the list
    if (stopped) return stopped;
  }
  const { changed, tests, run, unnamed } = look(); // again: files can change while a run waits
  if (unnamed.length) console.error(`test-changed: no test names ${unnamed.join(", ")}`);
  if (!run.length) { console.error(`test-changed: nothing changed since ${base}`); return 0; }
  if (list) { console.log(run.join("\n")); return 0; }
  console.error(`test-changed: ${run.length} of ${tests.length} test files for ${changed.length} changed file(s)`);
  const ended = node(["--test", ...run]), watch = endLate(child), code = await ended;
  clearInterval(watch);
  return stopped ?? code ?? 1;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
module.exports = { pick, textOf, within, endLate, ALWAYS, FOLDERS };
