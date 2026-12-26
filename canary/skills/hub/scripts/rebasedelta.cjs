#!/usr/bin/env node
/* After a rebase: where a PR's head is not what git makes by itself of the patch the previous review round passed.
   Usage: node <this skill's folder>/scripts/rebasedelta.cjs <dir> origin/<base> <head> <previous head> <reviewedDiff>
   <dir>, origin/<base> and <head> are the three of templates/diffhash.cjs. <previous head> is the head the previous
   review round read, and <reviewedDiff> the changed-lines hash the item passed with.
   It has git carry the patch that passed onto the commit <head> sits on, in one step: the three-way merge a rebase
   makes (`git merge-tree --write-tree --merge-base=<the commit the previous head sat on>`), which leaves conflict
   markers where git cannot merge. Then it compares that tree with <head>. So a line of <head> that is in no listed
   part is git's own result: the rebase without a conflict, after which a review still holds. What a worker wrote
   to resolve a conflict, or changed besides, is always in a part, wherever it stands and whatever lines it has.
   It prints, and exits 0:
     <n> parts of <head> to read against tree <tree>, what git makes by itself of <base then>..<previous head> on <base now>
     changed <file>:<from>-<to>   these lines of the file at <head>, with the unchanged line on each side, are not git's own
     changed <file>               the file as a whole: added, deleted, of another mode or kind than git's own result, left
                                  empty, or with a conflict that is not about its lines (one side deleted or renamed it, a
                                  binary file) or that its lines do not show
     carried <file>:<from>-<to>   git's own, but a change of the patch stands in these lines of the file at <head> among
                                  other lines than it passed with, three counted on each side: where to look for a
                                  change git put in the wrong one of two places that look alike
   `git diff <tree> <head> -- <file>` shows a changed part: the lines git made, with its conflict markers, against the
   worker's. The tree is named with all 40 characters, since no ref names it and a reviewer has to find it by them.
   Or it prints one line "cannot compare: <reason>", and exits 2. It never lists a part then: the whole diff is reviewed.
   The commit <previous head> sat on is not recorded anywhere, and the base branch has moved since. It is the commit
   under <previous head> from which that head gives <reviewedDiff>: the merge base with origin/<base> for an item
   that sat on the base branch, and for one that sat on a parent's branch a commit above it, on the first-parent line.
   When none gives that hash, the previous round did not pass with it, and there is no patch to carry over.
   What no list shows: a change git itself puts in the wrong place without a conflict, between two places with the same
   three lines on each side. The hash reads one line on each side, so after a rebase without any conflict nothing shows
   such a change at all (review.md, "Changed-lines hash").
   It writes the tree and its files into the clone as objects no ref names, as the merge preflight does, and changes no
   ref, index or worktree. It needs git 2.40 or newer. DIFFHASH_MAX_BUFFER (bytes, default 256 MiB) caps a diff it reads. */
"use strict";
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");

// The flags and the kept lines of templates/diffhash.cjs. They have to be the same: the hash computed here from a patch
// is compared with one that script printed, and with other flags no commit would ever give it.
const FLAGS = ["--no-ext-diff", "--no-color", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/",
  "--submodule=short", "--no-textconv", "--diff-algorithm=myers", "--no-relative", "-O/dev/null", "--unified=1",
  "--inter-hunk-context=0", "--indent-heuristic", "--text", "--ignore-submodules=none"];
const KEEP = ["diff --git", "+", "-", "Binary files", "old mode", "new mode", " ", "\\", "new file mode", "deleted file mode"].map(s => Buffer.from(s));
// What scripts/mergecheck.cjs pins for its own merge-tree, for its reasons: the user's settings must not decide what git
// merges by itself. What the repo's .gitattributes says still holds.
const MERGE = ["merge.renames=true", "merge.renameLimit=7000", "merge.directoryRenames=conflict", "merge.default=", "core.attributesFile=/dev/null"].flatMap(c => ["-c", c]);
const MAX = Number(process.env.DIFFHASH_MAX_BUFFER) || 256 * 1024 * 1024;
// The list goes into the reviewer's brief, which the hub writes. A rebase after which more parts than this differ is no
// small conflict, and the whole diff is the shorter thing to name.
const MOST = 40;
// How many commits under the previous head are tried for the one it sat on. An item's own commits and its parents'
// are a handful; the walk ends at the merge base with the base branch anyway.
const BACK = 200;

const short = sha => String(sha).slice(0, 12);
const fail = reason => { console.log(`cannot compare: ${reason.replace(/[0-9a-f]{40,}/gi, short)}`); process.exit(2); };
const args = process.argv.slice(2);
if (args.length !== 5 || args.some(a => !a)) fail("usage: node rebasedelta.cjs <dir> origin/<base> <head> <previous head> <reviewedDiff>");
const [dir, base, head, previous, passed] = args;
// Every command runs at the top of the work tree, once that is known: git merge-tree names files from the folder it runs in.
let top = dir;
const git = (opts, ...a) => execFileSync("git", ["-c", "core.quotePath=false", "-C", top, ...a], { maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...opts });
const ok = (...a) => { try { return git({}, ...a).toString().trim(); } catch { return null; } };
const why = e => String(e.stderr || e.message || "").trim().split("\n")[0] || "no message";

if (ok("rev-parse", "--is-inside-work-tree") !== "true") fail(`${dir} is not a git work tree`);
top = ok("rev-parse", "--show-toplevel") || fail(`git does not say where the work tree of ${dir} starts`);
if (!/^[0-9a-f]{40}$/.test(passed)) fail(`${short(passed)} is no changed-lines hash (40 hex characters): an item that no round passed has no reviewedDiff`);
const commit = ref => {
  if (ref.startsWith("-")) fail(`${ref} is not a ref (it starts with "-")`);
  return ok("rev-parse", "--verify", "--quiet", `${ref}^{commit}`) || fail(`${ref} is not a commit in ${dir} (run git fetch origin, or check the name; a head from before a rebase can be gone from a new clone)`);
};
const [baseSha, headSha, was] = [base, head, previous].map(commit);
const under = spawnSync("git", ["-C", top, "merge-base", "--is-ancestor", was, headSha], { stdio: "ignore" }).status;
if (under === 0) fail(`${short(was)} is under ${head}: no rebase came between, and the reviewer reads the lines changed since it`);

const starts = (line, k) => line.length >= k.length && line.subarray(0, k.length).equals(k);
function diff(what, ...a) {
  try { return git({ maxBuffer: MAX }, "diff", ...a); }
  catch (e) {
    if (e.code === "ENOBUFS") fail(`the diff of ${what} in ${dir} is larger than ${MAX} bytes (raise DIFFHASH_MAX_BUFFER)`);
    return fail(`git diff of ${what} failed in ${dir}: ${why(e)}`);
  }
}
// The changed-lines hash of one patch, as diffhash.cjs gives it.
function hashOf(from, to) {
  const raw = diff(`${short(from)} ${short(to)}`, ...FLAGS, from, to), hash = crypto.createHash("sha1").update("vera diffhash 2\n");
  for (let i = 0; i < raw.length;) {
    let j = raw.indexOf(10, i);
    if (j < 0) j = raw.length;
    const line = raw.subarray(i, j);
    if (KEEP.some(k => starts(line, k))) hash.update(line).update("\n");
    i = j + 1;
  }
  return hash.digest("hex");
}

// 1. The commit the previous head sat on: the one from which it gives the hash it passed with.
const fork = ok("merge-base", was, baseSha);
if (!fork) fail(`${short(was)} and ${base} have no commit in common in ${dir}`);
// Only the commits the head itself sat on: those of a branch it merged would use up the limit and give no other answer.
const above = (ok("rev-list", "--first-parent", `--max-count=${BACK + 1}`, was, `^${fork}`) || "").split("\n").filter(Boolean).slice(1);
const sat = [fork, ...above].find(candidate => hashOf(candidate, was) === passed);
if (!sat) fail(`no commit under ${short(was)} gives the hash ${short(passed)} with it: the round at that head did not pass with that hash`);
// The commit the head sits on now, as the hash takes it: origin/<base> may have moved on since the rebase.
const sits = ok("merge-base", baseSha, headSha);
if (!sits) fail(`${head} and ${base} have no commit in common in ${dir}`);

// 2. What git makes of that patch on the new base by itself. Exit 1 is a conflict: the tree then holds the markers.
// The marker style is pinned as well, so the tree and what a reviewer sees in it are the same on every machine.
const merge = spawnSync("git", ["-c", "core.quotePath=false", ...MERGE, "-c", "merge.conflictStyle=merge", "-C", top, "merge-tree", "--write-tree", `--merge-base=${sat}`, "-z", "--name-only", sits, was], { maxBuffer: MAX });
if (merge.error || (merge.status !== 0 && merge.status !== 1))
  fail(`git merge-tree could not carry ${short(sat)}..${short(was)} onto ${short(sits)} in ${dir} (--merge-base needs git 2.40 or newer): ${merge.error ? merge.error.message : why(merge)}`);
// With -z it prints the tree, the files with a conflict, an empty field, and then one record for each message: the number of
// its paths, the paths, the kind of message, and its text. Names stay bytes (latin1) here, to compare them with the diff's.
const out = merge.stdout.toString("latin1").split("\0");
const tree = ok("rev-parse", "--verify", "--quiet", `${out[0]}^{tree}`);
if (!tree) fail(`git merge-tree printed no tree for ${short(sat)}..${short(was)} on ${short(sits)} in ${dir}`);
let field = 1;
const conflicts = new Set();
while (field < out.length && out[field] !== "") conflicts.add(out[field++]);
// A conflict that is not about lines leaves no marker to find: a file one side deleted or renamed, a binary file, a mode, a kind.
// Such a file is listed whole, and so is one with a kind of message this script does not know.
const LINES = new Set(["Auto-merging", "CONFLICT (contents)"]), whole = new Set();
for (field++; field < out.length && out[field] !== "";) {
  const paths = Number(out[field]), kind = out[field + paths + 1];
  if (!Number.isInteger(paths) || paths < 0 || kind === undefined) fail(`git merge-tree printed messages this script cannot read in ${dir}`);
  if (!LINES.has(kind)) for (const name of out.slice(field + 1, field + paths + 1)) whole.add(name);
  field += paths + 3;
}

// Names come from git as bytes (latin1 here), apart from every other field, so no name can be read wrong. One that a line of
// the list cannot carry (not UTF-8, with a control character, or ending as a line range does) ends the comparison.
const named = bytes => {
  const name = Buffer.from(bytes, "latin1"), text = name.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(name) || /[\u0000-\u001f\u007f]|:\d+(-\d+)?$/.test(text)) fail(`a file has a name no line of the list can carry (${JSON.stringify(text).slice(0, 60)})`);
  return text;
};
// The files that differ between two trees: the modes and blobs of each, and its name.
const files = (then, now) => {
  const fields = diff(`${short(then)} ${short(now)}`, "--raw", "-z", "--no-renames", "--no-abbrev", "--ignore-submodules=none", "--no-relative", "-O/dev/null", then, now).toString("latin1").split("\0");
  return Array.from({ length: (fields.length - 1) / 2 }, (_, k) => ({ sides: fields[2 * k], bytes: fields[2 * k + 1] }));
};
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
// The hunks of one file between two trees, with `context` unchanged lines around a change: where each stands on both sides,
// its lines as git prints them, and where its changes stand on the new side.
function hunks(then, now, name, context) {
  const all = [], flags = FLAGS.map(flag => flag === "--unified=1" ? `--unified=${context}` : flag);
  let hunk = null, line = 0;
  // Every line but the piece after the last line break. With diff.suppressBlankEmpty git prints an empty unchanged line with nothing
  // before it: it is read as the space and the nothing it stands for.
  for (const printed of diff(`${short(then)} ${short(now)} -- ${name}`, ...flags, then, now, "--", `:(literal,top)${name}`).toString("latin1").split("\n").slice(0, -1)) {
    const text = printed || " ", at = HUNK.exec(text), count = k => at[k] === undefined ? 1 : Number(at[k]);
    if (at) all.push(hunk = { then: Number(at[1]), thenCount: count(2), now: line = Number(at[3]), nowCount: count(4), lines: [], marks: [] });
    else if (text.startsWith("diff --git ")) hunk = null; // a file that changed its kind is printed as two
    else if (hunk) {
      hunk.lines.push(text);
      if (text[0] === "+" || text[0] === "-") hunk.marks.push(line);
      if (text[0] === "+" || text[0] === " ") line++;
    }
  }
  return all;
}
const span = (from, to) => `${from}${to > from ? `-${to}` : ""}`;

// 3. Where the head is not that tree.
const FILE = new Set(["100644", "100755"]);
const differing = files(tree, headSha);
if (differing.length > MOST) fail(`${differing.length} files differ, more than the ${MOST} parts a brief carries: the rebase changed much of the item`);
const parts = [], entire = new Set(), differs = new Map();
for (const { sides, bytes } of differing) {
  const [modeThen, modeNow] = sides.replace(/^:/, "").split(" "), name = named(bytes);
  // The lines of a file that is a plain file on both sides, with one mode, and no conflict but in its lines. A file the worker
  // left empty has no line to name. Anything else differs as a whole.
  const found = modeThen === modeNow && FILE.has(modeNow) && !whole.has(bytes) ? hunks(tree, headSha, name, 1) : [];
  if (found.length && found.every(hunk => hunk.nowCount)) {
    differs.set(bytes, found);
    parts.push(...found.map(hunk => `changed ${name}:${span(hunk.now, hunk.now + hunk.nowCount - 1)}`));
  } else { entire.add(bytes); parts.push(`changed ${name}`); }
}
// A conflict git reported in a file that is at the head what the tree holds (the worker kept one side of a file the other side
// deleted, or committed what git left): the list has to hold it all the same.
for (const bytes of conflicts) if (!entire.has(bytes) && !differs.has(bytes)) { entire.add(bytes); parts.push(`changed ${named(bytes)}`); }

// 4. Where git carried a change over by itself, but among other lines than it passed with. The hash reads one unchanged line on
// each side of a change, and git can put a change in the wrong one of two places that look alike so far. Three lines on each
// side tell most such places apart: a hunk of the patch as the tree holds it, read with three, that the patch that passed does not
// hold is listed. One whose changes all lie in a part the worker changed is in the list already.
const WIDE = 3;
// A line of the tree as a line of the head: moved by the hunks before it, and the hunk's own first or last line when it is in one.
// With a line of context a hunk has lines on both sides, since a file the worker emptied is listed whole.
const atHead = (bytes, line, last) => {
  let shift = 0;
  for (const hunk of differs.get(bytes) || []) {
    if (line < hunk.then) break;
    if (line < hunk.then + hunk.thenCount) return last ? hunk.now + hunk.nowCount - 1 : hunk.now;
    shift = hunk.now + hunk.nowCount - hunk.then - hunk.thenCount;
  }
  return line + shift;
};
const rewritten = (bytes, line) => (differs.get(bytes) || []).some(hunk => line >= hunk.then && line < hunk.then + hunk.thenCount);
const before = new Map(files(sat, was).map(file => [file.bytes, file.sides]));
for (const { sides, bytes } of files(sits, tree)) {
  // The same blobs and modes on both sides as when it passed: the base did not touch the file, and neither did the merge.
  if (entire.has(bytes) || before.get(bytes) === sides) continue;
  const name = named(bytes), passedWith = new Map();
  for (const hunk of hunks(sat, was, name, WIDE)) { const key = hunk.lines.join("\n"); passedWith.set(key, (passedWith.get(key) || 0) + 1); }
  for (const hunk of hunks(sits, tree, name, WIDE)) {
    const key = hunk.lines.join("\n"), left = passedWith.get(key) || 0;
    if (left) { passedWith.set(key, left - 1); continue; }
    if (hunk.marks.every(line => rewritten(bytes, line))) continue;
    parts.push(hunk.nowCount ? `carried ${name}:${span(atHead(bytes, hunk.now, false), atHead(bytes, hunk.now + hunk.nowCount - 1, true))}` : `carried ${name}`);
  }
}

if (!parts.length) fail(`${head} is what git makes by itself of ${short(sat)}..${short(was)} on ${short(sits)}, among the lines it passed with: there is no part to list`);
if (parts.length > MOST) fail(`${parts.length} parts differ, more than the ${MOST} a brief carries: the rebase changed much of the item`);
console.log(`${parts.length} ${parts.length === 1 ? "part" : "parts"} of ${short(headSha)} to read against tree ${tree}, what git makes by itself of ${short(sat)}..${short(was)} on ${short(sits)}`);
for (const line of parts) console.log(line);
