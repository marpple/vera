#!/usr/bin/env node
"use strict";
// Run from a checkout with [base], or copy this standalone file to Git's pre-push hook.
// Never include a matched string, path, ref, Git error or remote URL in output.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024,
});
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const zero = /^0+$/;
const base = "refs/remotes/origin/main";

function privateTerms() {
  const file = git("rev-parse", "--git-path", "info/vera-private-terms").trimEnd();
  try {
    return fs.readFileSync(file, "utf8").toLowerCase().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}

function main(args) {
  const terms = privateTerms();
  function review(text) {
    const lower = text.toLowerCase();
    return terms.some(term => lower.includes(term))
      || /\b[\w-]+\.slack\.com\/archives\//.test(lower)
      || /github\.com[/:]marpple\/(?!vera(?:\.git)?(?:$|[/?#\s)>`]))[\w.-]+/m.test(lower);
  }
  const checked = new Set();
  function stop(reason, commit) {
    console.error(`publication: review ${reason}${commit ? " in " + commit.slice(0, 12) : ""} privately before pushing`);
    process.exit(1);
  }
  const secret = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|id_rsa|id_ed25519|[^/]+\.(?:p12|pfx|key))$/i;
  // also: a ref whose commits are public already, left out of the range when it is there. A branch the remote has, rebased onto
  // a newer main or with main merged into it, is then read for its own commits and not for those of main.
  function range(from, to, also) {
    const start = git("rev-parse", "--verify", "--end-of-options", from + "^{commit}").trim();
    const end = git("rev-parse", "--verify", "--end-of-options", to + "^{commit}").trim();
    if (!oid.test(start) || !oid.test(end)) throw Error();
    git("merge-base", start, end);
    const known = [start];
    try { if (also) known.push(git("rev-parse", "--verify", "--quiet", "--end-of-options", also + "^{commit}").trim()); }
    catch {} // no such ref: nothing more is known to be public
    if (!known.every(k => oid.test(k))) throw Error();
    for (const commit of git("rev-list", end, ...known.map(k => "^" + k)).trim().split("\n").filter(Boolean)) {
      if (checked.has(commit)) continue;
      checked.add(commit);
      if (review(git("show", "-s", "--format=%B", commit))) stop("commit message", commit);
      // A merge is read against each of its parents: its own edits are the names and the lines that no parent holds. What one
      // parent brought is read in that parent's commits, which are visited separately, or is public.
      const parents = git("rev-list", "--parents", "-n", "1", commit).trim().split(" ").slice(1);
      const sides = (parents.length > 1 ? parents : [null]).map(parent => {
        const diff = parent
          ? (...opts) => git("diff-tree", "-r", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", ...opts, parent, commit, "--")
          : (...opts) => git("show", "--format=", "--root", "--diff-merges=first-parent",
            "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", ...opts, commit, "--");
        const names = new Set(diff("--name-only", "-z", "--diff-filter=AMT").split("\0").filter(Boolean)), lines = new Set(), binary = new Set();
        let inHunk = false;
        for (const line of diff("-p", "--unified=0").split("\n")) {
          if (line.startsWith("diff --git ")) inHunk = false;
          if (line.startsWith("@@ ")) inHunk = true;
          if (inHunk && line.startsWith("+") && review(line.slice(1))) lines.add(line);
          if (!inHunk && line.startsWith("Binary files ")) binary.add(line);
        }
        return { names, lines, binary };
      });
      const everywhere = key => [...sides[0][key]].filter(x => sides.every(side => side[key].has(x)));
      if (everywhere("names").some(file => review(file) || secret.test(file))) stop("file name", commit);
      if (everywhere("lines").length) stop("added text", commit);
      for (const _ of everywhere("binary")) console.error(`publication: review binary content in ${commit.slice(0, 12)} manually`);
    }
  }

  const hook = path.basename(process.argv[1]) === "pre-push";
  if (!hook && args[0] !== "--pre-push") {
    if (args.length > 1) throw Error();
    range(args[0] || base, "HEAD");
  } else {
    if (!hook) args.shift();
    if (args.length !== 2) throw Error();
    for (const row of fs.readFileSync(0, "utf8").split("\n").filter(Boolean)) {
      const fields = row.split(" ");
      const [, local, ref, remote] = fields;
      if (fields.length !== 4 || !ref || !oid.test(local) || !oid.test(remote)) throw Error();
      if (zero.test(local)) continue;
      if (review(ref)) stop("reference name");
      if (git("cat-file", "-t", local).trim() === "tag" && review(git("cat-file", "tag", local))) stop("tag");
      if (zero.test(remote)) range(base, local); else range(remote, local, base);
    }
  }
  console.log(`publication: checked ${checked.size} commits`);
}

try { main(process.argv.slice(2)); }
catch { console.error("publication: check incomplete. Fetch the base and check local policy and Git history."); process.exitCode = 2; }
