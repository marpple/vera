#!/usr/bin/env node
"use strict";
// Finds what only a submodule or a nested repo of a worktree holds, before the cleanup deletes the worktree: no patch of
// the worktree has it (references/cleanup.md, "Cleaning up an item", step 3).
//   node nested.cjs <worktree>
// It looks at each gitlink of the index, and at the gitlinks of the repo it finds there, whether .gitmodules names them or
// not: `git submodule foreach` dies at the first one that it does not name, and skips a submodule that is not initialised.
// A folder that is missing or empty holds nothing. For the others it prints
//   left: <path>: <a line of git status>    a changed or new file; ignored files are not named, as in the worktree itself
//   left: <path>: no repo, but it holds <names>    no git status shows a file in there, not even the worktree's
//   left: <path>: <n> commit(s) on no remote    only when .git is a folder in there: the cleanup deletes it with its commits
//   left: <path>: cannot check: <reason>
// It writes nothing. Exit 0 and no output: nothing is left. Exit 1: it printed a line. Exit 2: the usage, or the worktree
// itself cannot be read.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const [root, ...more] = process.argv.slice(2);
if (!root || more.length) { console.error("usage: node nested.cjs <worktree>"); process.exit(2); }

const git = (dir, ...args) => {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(r.error ? r.error.message : r.stderr.trim().split("\n")[0]);
  return r.stdout;
};
const left = (name, what) => { console.log(`left: ${name}: ${what}`); process.exitCode = 1; };

function look(dir, above) {
  const links = git(dir, "ls-files", "-s", "-z").split("\0").filter((l) => l.startsWith("160000 ")).map((l) => l.slice(l.indexOf("\t") + 1));
  for (const link of new Set(links)) { // an unmerged one is listed once for each side
    const name = above + link;
    try { inside(path.join(dir, link), name); } catch (e) { left(name, `cannot check: ${e.message}`); }
  }
}

function inside(dir, name) {
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  const files = fs.readdirSync(dir);
  if (!files.length) return;
  // In a folder that is no repo of its own, git answers for the worktree around it, which knows nothing of these files.
  if (git(dir, "rev-parse", "--show-prefix") !== "\n") return left(name, `no repo, but it holds ${files.join(", ")}`);
  for (const line of git(dir, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none").split("\n").filter(Boolean)) left(name, line);
  if (fs.lstatSync(path.join(dir, ".git")).isDirectory()) {
    const own = git(dir, "rev-list", "--exclude=refs/tags/*", "--all", "--not", "--remotes").split("\n").filter(Boolean).length;
    if (own) left(name, `${own} commit(s) on no remote`);
  }
  look(dir, `${name}/`);
}

try { look(root, ""); } catch (e) { console.error(`cannot check: ${e.message}`); process.exitCode = 2; }
