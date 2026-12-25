#!/usr/bin/env node
"use strict";
// Finds what only a submodule or a nested repo of a worktree holds, before the cleanup deletes the worktree: no patch of
// the worktree has it (references/cleanup.md, "Cleaning up an item", step 3).
//   node nested.cjs <worktree> origin/<base>
// It looks at each gitlink of the index, and at the gitlinks of the repo it finds there, whether .gitmodules names them or
// not: `git submodule foreach` dies at the first one that it does not name, and skips a submodule that is not initialised.
// A folder that is missing or empty holds nothing. For the others it prints
//   left: <path>: <a line of git status>    a changed or new file; ignored files are not named, as in the worktree itself
//   left: <path>: no repo, but it holds <names>    no git status shows a file in there, not even the worktree's
//   left: <path>: <n> commit(s) on no remote    stashes included. The git folder of a submodule is in that of the worktree and
//                               goes with it; a repo that keeps its commits elsewhere is not asked. A commit that the
//                               base branch records for the path is left out: it is published, on a branch or not
//   left: <path>: cannot check: <reason>    also when git status only warns, as for a folder it cannot open
// It writes nothing. Exit 0 and no output: nothing is left. Exit 1: it printed a line. Exit 2: the usage, or the worktree
// itself cannot be read.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const [root, base, ...more] = process.argv.slice(2);
if (!root || !base || more.length) { console.error("usage: node nested.cjs <worktree> origin/<base>"); process.exit(2); }

const run = (dir, args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const git = (dir, ...args) => {
  const r = run(dir, args);
  if (r.status !== 0) throw new Error(r.error ? r.error.message : r.stderr.trim().split("\n")[0]);
  return r.stdout;
};
const ask = (dir, ...args) => { const r = run(dir, args); return r.status === 0 ? r.stdout.trim() : ""; }; // "" when there is none
let deleted; // the folders that go with the worktree: its own and its git folder
const left = (name, what) => { console.log(`left: ${name}: ${what}`); process.exitCode = 1; };

// known: the commit of this repo that the base branch has, or ""
function look(dir, above, known) {
  const links = git(dir, "ls-files", "-s", "-z").split("\0").filter((l) => l.startsWith("160000 ")).map((l) => l.slice(l.indexOf("\t") + 1));
  for (const link of new Set(links)) { // an unmerged one is listed once for each side
    const name = above + link;
    const recorded = known && ask(dir, "rev-parse", "--verify", "--quiet", `${known}:${link}`);
    try { inside(path.join(dir, link), name, recorded); } catch (e) { left(name, `cannot check: ${e.message}`); }
  }
}

function inside(dir, name, recorded) {
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  const files = fs.readdirSync(dir);
  if (!files.length) return;
  // In a folder that is no repo of its own, git answers for the worktree around it, which knows nothing of these files.
  const [store, prefix] = git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-prefix").split("\n");
  if (prefix) return left(name, `no repo, but it holds ${files.join(", ")}`);
  const status = run(dir, ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"]);
  for (const line of (status.stdout || "").split("\n").filter(Boolean)) left(name, line);
  if (status.status !== 0 || status.stderr) left(name, `cannot check: ${status.error ? status.error.message : status.stderr.trim().split("\n")[0]}`);
  const known = recorded && ask(dir, "rev-parse", "--verify", "--quiet", `${recorded}^{commit}`);
  if (deleted.some((d) => fs.realpathSync(store).startsWith(d + path.sep))) {
    const own = git(dir, "rev-list", "--exclude=refs/tags/*", "--all", "--not", "--remotes", ...(known ? [known] : [])).split("\n").filter(Boolean).length;
    if (own) left(name, `${own} commit(s) on no remote`);
  }
  look(dir, `${name}/`, known);
}

try {
  deleted = [root, git(root, "rev-parse", "--absolute-git-dir").trim()].map((d) => fs.realpathSync(d));
  look(root, "", ask(root, "merge-base", "HEAD", base)); // where the branch left the base branch
} catch (e) { console.error(`cannot check: ${e.message}`); process.exitCode = 2; }
