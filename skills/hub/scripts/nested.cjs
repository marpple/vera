#!/usr/bin/env node
"use strict";
// Finds what only a submodule or a nested repo of a worktree holds, before the cleanup deletes the worktree: no patch of
// the worktree has it (references/cleanup.md, "Cleaning up an item", step 3).
//   node nested.cjs <worktree>
// Files: it looks into the folder of each gitlink of the index, and of the gitlinks of the repo it finds there, whether
// .gitmodules names them or not: `git submodule foreach` dies at the first one that it does not name, and skips a submodule
// that is not initialised. A folder that is missing or empty holds no file.
// Commits: in each repo it asks, every commit of a branch, a stash, HEAD or a reflog that is on none of the repo's remote
// branches is left. It asks the repos under modules/ in the git folder of the worktree, those of a submodule's linked
// worktrees included, also when the submodule's folder is empty or gone, and a nested repo that a gitlink of the index leads
// to, when its git folder is anywhere in the worktree. It does not look for a repo in an ignored folder, or for one that
// `git init` made in a folder whose files the worktree tracks: no gitlink leads there.
//   left: <path>: <a line of git status>    a changed or new file; ignored files are not named, as in the worktree itself
//   left: <path>: no repo, but it holds <names>    no git status shows a file in there, not even the worktree's
//   left: <path>: <n> commit(s) on no remote branch    a submodule goes by its name. A remote may hold the commit all the same,
//                               and git cannot tell here, so the developer does: one under a tag, one that an amend or
//                               the remote itself replaced, or one behind the tip in "(a shallow clone)"
//   left: <path>: cannot check: <reason>    also when git status only warns, as for a folder it cannot open, and for a repo
//                               without a reflog, where a commit that no branch holds would go unseen. Of a nested repo that
//                               is a linked worktree, the reflog of the repo itself is the one looked for
// It writes nothing. Exit 0 and no output: nothing is left. Exit 1: it printed a line. Exit 2: the usage, or the worktree
// itself cannot be read.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const [root, ...more] = process.argv.slice(2);
if (!root || more.length) { console.error("usage: node nested.cjs <worktree>"); process.exit(2); }

const run = (dir, args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const git = (dir, ...args) => {
  const r = run(dir, args);
  if (r.status !== 0) throw new Error(r.error ? r.error.message : r.stderr.trim().split("\n")[0]);
  return r.stdout;
};
const left = (name, what) => { console.log(`left: ${name}: ${what}`); process.exitCode = 1; };
const check = (name, one) => { try { one(); } catch (e) { left(name, `cannot check: ${e.message}`); } };

// A folder can be spelled in several ways (a link, upper and lower case, a Unicode form), so folders are compared, never paths.
const id = (p) => { const s = fs.statSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; };
const within = (p) => id(p) === id(root) || (path.dirname(p) !== p && within(path.dirname(p)));
const asked = new Set(); // the git folders whose commits were looked at

function files(dir, above) {
  const links = git(dir, "ls-files", "-s", "-z").split("\0").filter((l) => l.startsWith("160000 ")).map((l) => l.slice(l.indexOf("\t") + 1));
  // an unmerged one is listed once for each side
  for (const link of new Set(links)) check(above + link, () => inside(path.join(dir, link), above + link));
}

function inside(dir, name) {
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  const names = fs.readdirSync(dir);
  if (!names.length) return;
  // In a folder that is no repo of its own, git answers for the worktree around it, which knows nothing of these files.
  if (git(dir, "rev-parse", "--show-prefix") !== "\n") return left(name, `no repo, but it holds ${names.join(", ")}`);
  const status = run(dir, ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"]);
  for (const line of (status.stdout || "").split("\n").filter(Boolean)) left(name, line);
  if (status.status !== 0 || status.stderr) left(name, `cannot check: ${status.error ? status.error.message : status.stderr.trim().split("\n")[0]}`);
  const store = fs.realpathSync(git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir").trim());
  if (within(store)) commits(store, name);
  files(dir, `${name}/`);
}

function commits(gitDir, name) {
  if (asked.has(id(gitDir))) return;
  asked.add(id(gitDir));
  const here = ["--git-dir=.", "--work-tree=."]; // the folder that core.worktree names may be gone
  if (run(gitDir, [...here, "reflog", "exists", "HEAD"]).status !== 0) left(name, "cannot check: no reflog");
  const own = git(gitDir, ...here, "rev-list", "--exclude=refs/tags/*", "--all", "--reflog", "--not", "--remotes");
  const shallow = own && git(gitDir, ...here, "rev-parse", "--is-shallow-repository").trim() === "true";
  if (own) left(name, `${own.trim().split("\n").length} commit(s) on no remote branch${shallow ? " (a shallow clone)" : ""}`);
  modules(path.join(gitDir, "modules"), `${name}/`);
  const trees = path.join(gitDir, "worktrees"); // a linked worktree of the repo keeps the repos of its submodules there
  if (fs.existsSync(trees)) for (const tree of fs.readdirSync(trees)) modules(path.join(trees, tree, "modules"), `${name}/${tree}/`);
}

// A submodule's name can hold a slash: a folder without a HEAD is only a part of it.
function modules(dir, above) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const repo = path.join(dir, e.name), name = above + e.name;
    if (e.isDirectory()) check(name, () => (fs.existsSync(path.join(repo, "HEAD")) ? commits(repo, name) : modules(repo, `${name}/`)));
  }
}

try {
  modules(path.join(git(root, "rev-parse", "--absolute-git-dir").trim(), "modules"), "");
  files(root, "");
} catch (e) { console.error(`cannot check: ${e.message}`); process.exitCode = 2; }
