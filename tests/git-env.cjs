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

module.exports = { clearGitEnv, cleared: clearGitEnv() };
