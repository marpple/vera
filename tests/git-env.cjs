"use strict";
// Not a test: every test file loads this before anything else, and so does the check before a push. It takes git's own
// variables out of this process, so neither a test nor a script a test starts inherits them. Git gives them to what it
// runs: a command of `git rebase --exec`, a hook, an alias. With GIT_DIR set, the `git init`, `git commit`, `git branch`
// and `git config` a test runs in its temp folder act on the repo GIT_DIR names instead: on 2026-12-29 a suite run under
// `git rebase --exec` put 39 fixture commits on the shared clone's main, five fixture branches beside it, and set
// core.bare there. The names are the ones git itself lists as bound to one repository, so a newer git adds its own;
// what says how git behaves on every repo (GIT_CONFIG_GLOBAL, GIT_EDITOR, GIT_TERMINAL_PROMPT) stays.
// No runner's option loads this: `node --test` reads no file of the repo on Node 22, and a plain `node --test` must be
// safe too. So each test file names it, and its own test fails for a file that does not.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function clearGitEnv(env = process.env) {
  if (!Object.keys(env).some((name) => name.startsWith("GIT_"))) return [];
  let names;
  // Without a git to ask there is no git to write to the wrong repo either.
  try { names = execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean); }
  catch { return []; }
  const cleared = names.filter((name) => name in env);
  for (const name of cleared) delete env[name];
  return cleared;
}

// A sync.cjs that this process starts, by whatever command, ends once this process is gone, also by SIGKILL (#723): it
// watches the process named here. An inherited value names the run around this one, so it is replaced. It is set here since
// every test file loads this first; an environment that a test writes from nothing has to hand it on (sync-ends.test.cjs).
process.env.VERA_TEST_PID = String(process.pid);

// The process that runs a test file gets a folder of its own as temp folder, and takes back what a dead run left. What it starts,
// another test file included, keeps that folder.
const main = (require.main && require.main.filename) || "", isTest = path.dirname(main) === __dirname && main.endsWith(".test.cjs");
if (isTest && !process.env.VERA_TEST_RUN) require("./run-folder.cjs").begin();

// A test that lists a folder of this repo without its row in FOLDERS of tools/test-changed.cjs stops here: the check before
// a push would not pick it for a file added there (#878). A file the test loads counts as the test. It fails at its end too,
// since a caller can take the error for an empty folder, as fs.globSync does. Not seen: `git ls-files`, fs.promises, readdir
// and opendir with a callback, cpSync and what a script the test starts lists. Such a test gets its row by hand.
const stopped = new Set();
if (isTest) for (const name of ["readdirSync", "opendirSync"]) {
  const list = fs[name];
  fs[name] = function (dir) {
    let at = "..";
    try { at = path.relative(path.join(__dirname, ".."), fs.realpathSync(dir)); } catch { /* the listing says what is wrong */ }
    if (at.split(path.sep)[0] !== "..") {
      const { ALWAYS, FOLDERS, within } = require("../tools/test-changed.cjs"), test = path.basename(main);
      if (!ALWAYS.includes(`tests/${test}`) && !(FOLDERS[test.slice(0, -9)] || []).some((folder) => within(at, folder))) {
        const said = `tests/${test} lists the folder ${at || "."} of this repo: add it to the test's row in FOLDERS in tools/test-changed.cjs, so that a file changed there picks the test`;
        stopped.add(said);
        throw Error(said);
      }
    }
    return Reflect.apply(list, this, arguments);
  };
}

// A synchronous call holds the whole process until its child ends, and no timer runs meanwhile: with a child that waits for ever
// the file, the check and every check after it wait too (#1038). So each call of a test gets a limit, far over what one takes on a
// busy computer, unless it names one, and SIGKILL, since a child can put off SIGTERM. A call that reaches it fails the file by
// its name, like the listing above also where the caller takes the error for an answer.
// What the killed program had started, often the one that did not end (a git below a shell or a script), has no parent then. So once
// a call was killed, and only then, endLeft ends what is in the process group of this run, hangs on process 1 and began after the
// killed program, with what hangs below it. ps cuts a start to its second: within that second the id tells, and what can be older
// is named and not ended. This process and those above it are never taken, whatever the times say. The group can hold more than
// this call: another test file, or another program of the same command line. One that loses its parent during a call that is then
// killed is ended too.
const younger = (pid, first) => { const way = (pid - first + 99999) % 99999; return way > 0 && way < 50000; }; // the ids begin again after 99999
function endLeft(since, first) {
  const rows = execFileSync("ps", ["-ww", "-A", "-o", "pid=,ppid=,pgid=,lstart=,command="], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 30000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C.UTF-8", TZ: "UTC" } })
    .split("\n").map((row) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(.*)$/.exec(row)).filter(Boolean).map(([, pid, parent, group, began, words]) => ({ pid: Number(pid), parent: Number(parent), group, began: Date.parse(`${began} UTC`), words }));
  const me = rows.find((row) => row.pid === process.pid), above = new Set(), second = Math.floor(since / 1000) * 1000;
  if (!me || !(first > 1)) throw Error(me ? "the id of the killed program is not known" : "ps named no process");
  for (let row = me; row && !above.has(row.pid); row = rows.find(({ pid }) => pid === row.parent)) above.add(row.pid);
  const near = rows.filter((row) => row.group === me.group && !above.has(row.pid) && row.began >= second), ours = near.filter((row) => row.began > second || younger(row.pid, first));
  const below = (parent) => ours.filter((row) => row.parent === parent).flatMap((row) => [row, ...below(row.pid)]);
  // Without the command, which a shell changes as it starts its last program: what has the id and the start that were read is the same process.
  const left = below(1), ended = require("./own.cjs").endOwn(left.map(({ pid, began }) => ({ pid, at: began })));
  const say = (what, found) => found.map((row) => `; ${what}: ${row.words.slice(0, 300)}`).join("");
  return say("ended with it", left.filter((row) => ended.some(({ pid }) => pid === row.pid))) + say("may still run, not ended since it can be older than the call", near.filter((row) => row.parent === 1 && !ours.includes(row)).map((row) => ({ words: `${row.pid} ${row.words}` })));
}
// One way to get there: macOS sometimes loses the end of an `input` of some 200 KB. Give a program that much as a file.
const LIMIT = Number(process.env.VERA_TEST_CALL_MS) || 300000, programs = require("node:child_process");
// Node drops a test that is registered in a hook, so it is registered from here.
const atTop = require("node:async_hooks").AsyncLocalStorage.snapshot();
const named = new Set();
let ending = false;
if (isTest) for (const name of ["spawnSync", "execFileSync", "execSync"]) {
  const call = programs[name];
  programs[name] = function (...args) {
    while (args.length > 1 && args.at(-1) === undefined) args.pop();
    const given = args.length > 1 && !Array.isArray(args.at(-1)) ? args.pop() : {};
    const options = { killSignal: "SIGKILL", ...given, timeout: given?.timeout || LIMIT }, since = Date.now();
    let result, error;
    try { result = Reflect.apply(call, this, [...args, options]); } catch (e) { error = e; }
    const { code } = error || result?.error || {};
    if (code === "ETIMEDOUT" || code === "ENOBUFS") {
      let left;
      try { left = endLeft(since, (error || result).pid); } catch (e) { left = `; what it had started may still run: ${e.message.split("\n")[0]}`; }
      if (code === "ENOBUFS") { if (error) throw error; return result; }
      const what = `did not end within ${options.timeout / 1000} s and was killed: ${args.flat().join(" ").slice(0, 300)}`, said = what + left;
      // In the list of failures too, also where the caller swallows the error. Once for a command: a beforeEach runs before this test as well.
      if (ending) { console.error(said); process.exitCode = 1; } else if (!named.has(what)) { named.add(what); atTop(() => require("node:test")("a call that did not end", () => { throw Error(said); })); }
      stopped.add(said);
      throw Object.assign(Error(said), { code: "ETIMEDOUT" });
    }
    if (error) throw error;
    return result;
  };
  programs[name].plain = call; // for own.cjs, which answers for its own limit
}
process.on("exit", () => { ending = true; for (const said of stopped) { console.error(said); process.exitCode = 1; } });

module.exports = { clearGitEnv, younger, cleared: clearGitEnv() };
