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
process.on("exit", () => { for (const said of stopped) { console.error(said); process.exitCode = 1; } });

module.exports = { clearGitEnv, cleared: clearGitEnv() };
