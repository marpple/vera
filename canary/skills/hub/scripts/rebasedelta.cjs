#!/usr/bin/env node
/* After a rebase: where a PR's head is not what git makes by itself of the patch the previous review round passed.
   Usage: node <this skill's folder>/scripts/rebasedelta.cjs <dir> origin/<base> <head> <previous head> <reviewedDiff>
   <dir>, origin/<base> and <head> are the three of templates/diffhash.cjs. <previous head> is the head the previous
   review round read, and <reviewedDiff> the changed-lines hash the item passed with.
   It has git carry the patch that passed onto the commit <head> sits on, in one step: the three-way merge a rebase
   makes (`git merge-tree --write-tree --merge-base=<the commit the previous head sat on>`), which leaves conflict
   markers where git cannot merge. Then it compares that tree with <head>, and the patch as that tree holds it with the
   patch as it passed. So a line of <head> that is in no listed part is git's own result, and a change of the patch that
   is in none stands as it passed, among the three lines on each side it passed with: the rebase without a conflict,
   after which a review still holds. What a worker wrote to resolve a conflict, or changed besides, is always in a part,
   wherever it stands and whatever lines it has, and so is a change git's own merge moved or lost.
   It prints, and exits 0:
     <n> parts of <head> to read against tree <tree>, what git makes by itself of <base then>..<previous head> on <base now>
     changed <file>:<from>-<to>   these lines of the file at <head>, with the unchanged line on each side, are not git's own.
                                  A conflict whose two markers the worker took out is one part from its first line to its
                                  last, with the lines between that the worker kept
     changed <file>               the file as a whole: added, deleted, of another mode or kind than git's own result, left
                                  empty, or with a conflict that is not read by its lines (one side deleted or renamed the
                                  file, a binary file) or that left no marker in them (a merge driver of the repo's own)
     carried <file>:<from>-<to>   by git's own doing, a change of the patch stands in these lines of the file at <head>
                                  among other lines than it passed with, three counted on each side: where to look for a
                                  change git put in the wrong one of two places that look alike. A conflict git made
                                  among such lines is one too, whatever the worker made of it
     carried <file>               the same for the file as a whole: git's result deletes it with other lines than the
                                  patch deleted, or the file has another mode or kind on a side of the patch than when it
                                  passed (the base added one of that name, or changed its mode), or is no plain file
     dropped <file>:<from>-<to>   a change the patch made in these lines of the file at <previous head> is no change of
                                  git's result: the base made the same change, or git's merge left it out. The base's
                                  line can stand in another place than the item's did
     dropped <file>               the same for the file as a whole: git's result changes nothing in it, or the patch
                                  deleted it
   `git diff <tree> <head> -- <file>` shows a changed part: the lines git made, with its conflict markers, against the
   worker's. `git diff <base then>..<previous head> -- <file>` shows a dropped part as it passed. The tree is named with
   all 40 characters, since no ref names it and a reviewer has to find it by them.
   A file listed whole as changed has no other line in the list, but for a `dropped <file>` when git's result changes
   nothing in it. Its diff against the tree shows what the worker wrote and nothing git's own merge moved or lost, so
   the reviewer reads the file's changes as they passed too (reviewer.md, "A later round").
   Or it prints one line "cannot compare: <reason>", and exits 2. It never lists a part then: the whole diff is reviewed.
   The commit <previous head> sat on is not recorded anywhere, and the base branch has moved since. It is the commit
   under <previous head> from which that head gives <reviewedDiff>: the merge base with origin/<base> for an item
   that sat on the base branch, and for one that sat on a parent's branch a commit above it, on the first-parent line.
   When none gives that hash, the previous round did not pass with it, and there is no patch to carry over.
   What no list shows: a change, or a conflict, git itself puts in the wrong one of two places with the same three lines
   on each side. The hash reads one line on each side, so after a rebase without any conflict nothing shows
   such a change at all (review.md, "Changed-lines hash").
   A part too many is the safe side, and some are listed twice: a conflict over lines the patch only deleted is a
   changed part and a dropped one, and a file the patch renamed and the base changed is carried and dropped.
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
// GIT_DIFF_OPTS would win over the lines of context asked for, and diff.suppressBlankEmpty would print an empty unchanged line with
// nothing before it: templates/diffhash.cjs takes both away, so the hash is the same only without them here too.
const git = (opts, ...a) => execFileSync("git", ["-c", "core.quotePath=false", "-c", "diff.suppressBlankEmpty=false", "-C", top, ...a],
  { maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_DIFF_OPTS: "" }, ...opts });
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
// The hunks of one plain file that differs between two trees, with `context` unchanged lines around a change: where each stands
// on both sides, its lines as git prints them, and for each line where it stands on each side (for a line one side lacks, where
// the next one stands there). git prints one file for the name, since a file that changes its kind is never read here.
function hunks(then, now, name, context) {
  const all = [], flags = FLAGS.map(flag => flag === "--unified=1" ? `--unified=${context}` : flag);
  let hunk = null, old = 0, line = 0;
  // The file of that name alone: the second pathspec leaves out the files of a folder the name stands for on the other side.
  const printed = diff(`${short(then)} ${short(now)} -- ${name}`, ...flags, then, now, "--", `:(literal,top)${name}`, `:(exclude,literal,top)${name}/`).toString("latin1");
  // git can read a name otherwise than it printed it (macOS: one stored decomposed): it then shows nothing for a file that differs,
  // and a comparison that went on would leave the file out without a word.
  if (!printed) fail(`git shows no diff between ${short(then)} and ${short(now)} for a file that differs there (${JSON.stringify(name).slice(0, 60)})`);
  // Every line but the piece after the last line break.
  for (const text of printed.split("\n").slice(0, -1)) {
    const at = HUNK.exec(text), count = k => at[k] === undefined ? 1 : Number(at[k]);
    if (at) all.push(hunk = { then: old = Number(at[1]), thenCount: count(2), now: line = Number(at[3]), nowCount: count(4), lines: [], rows: [] });
    else if (hunk) {
      hunk.lines.push(text);
      hunk.rows.push({ text, then: old, now: line });
      if (text[0] === "-" || text[0] === " ") old++;
      if (text[0] === "+" || text[0] === " ") line++;
    }
  }
  return all;
}
const signed = row => row.text[0] === "+" || row.text[0] === "-";
const span = (from, to) => `${from}${to > from ? `-${to}` : ""}`;

// 3. Where the head is not that tree.
const FILE = new Set(["100644", "100755"]);
const modes = sides => sides.replace(/^:/, "").split(" ").slice(0, 2);
// The patch as git carried it, file by file, and where git wrote its markers in a file it could not merge: the first and the last
// line of each conflict, in the tree, and the line between its two sides, under which the item's lines stand. The first line of `=`
// that is new against the base counts, so a line of the item that looks like one stays on the item's side. Where the base has such
// a line right under a conflict, git's diff can take it for the line between the sides: the item's side is then read as shorter
// than it is, and the base's own line as a new one under the conflict, which no changed part shows, so its hunk is listed as
// carried all the same. The markers end in the two commits git merged, and in a file with CRLF line ends in a CR. In a file one
// side renamed they end in the file's two names as well: such a file is not read by its lines, and is listed whole.
const after = new Map(files(sits, tree).map(file => [file.bytes, file.sides]));
const OPEN = new RegExp(`^\\+<+ ${sits}\\r?$`), CLOSE = new RegExp(`^\\+>+ ${was}\\r?$`), SIDES = /^\+=+\r?$/;
const regions = new Map();
for (const bytes of conflicts) {
  const found = [];
  let from = 0, mid = 0;
  if (!whole.has(bytes) && after.has(bytes)) for (const hunk of hunks(sits, tree, named(bytes), 0)) for (const row of hunk.rows) {
    if (OPEN.test(row.text)) [from, mid] = [row.now, 0];
    else if (CLOSE.test(row.text)) found.push({ from, mid, to: row.now });
    else if (!mid && SIDES.test(row.text)) mid = row.now;
  }
  // A conflict in the lines of a file that left no marker in it (a merge driver of the repo's own, which kept one side or wrote what
  // it liked) shows in no line: the file is listed whole.
  if (found.length) regions.set(bytes, found); else whole.add(bytes);
}
const differing = files(tree, headSha);
if (differing.length > MOST) fail(`${differing.length} files differ, more than the ${MOST} parts a brief carries: the rebase changed much of the item`);
const changed = [], entire = new Set(), differs = new Map(), gone = new Map();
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
for (const { sides, bytes } of differing) {
  const [modeThen, modeNow] = modes(sides), name = named(bytes);
  // The lines of a file that is a plain file on both sides, with one mode, and no conflict but in its lines. A file the worker
  // left empty has no line to name. Anything else differs as a whole.
  const found = modeThen === modeNow && FILE.has(modeNow) && !whole.has(bytes) ? hunks(tree, headSha, name, 1) : [];
  if (found.length && found.every(hunk => hunk.nowCount)) {
    differs.set(bytes, found);
    // The lines of the tree the worker took out or wrote anew.
    const out = new Set(found.flatMap(hunk => hunk.rows.filter(row => row.text[0] === "-").map(row => row.then)));
    gone.set(bytes, out);
    // A conflict is resolved when the worker took both of its markers out. It is then one part from its first line to its last: the
    // worker may have kept lines between them as git wrote them, and those are a choice of the worker's too.
    const ranges = found.map(hunk => [hunk.now, hunk.now + hunk.nowCount - 1]);
    for (const region of regions.get(bytes) || []) if (out.has(region.from) && out.has(region.to)) ranges.push([atHead(bytes, region.from, false), atHead(bytes, region.to, true)]);
    const joined = [];
    for (const [from, to] of ranges.sort((a, b) => a[0] - b[0])) {
      const last = joined[joined.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else joined.push([from, to]);
    }
    changed.push(...joined.map(([from, to]) => `changed ${name}:${span(from, to)}`));
  } else { entire.add(bytes); changed.push(`changed ${name}`); }
}
// A conflict git reported in a file that is at the head what the tree holds (the worker kept one side of a file the other side
// deleted, or committed what git left): the list has to hold it all the same.
for (const bytes of conflicts) if (!entire.has(bytes) && !differs.has(bytes)) { entire.add(bytes); changed.push(`changed ${named(bytes)}`); }

// 4. The patch as git carried it against the patch as it passed. The hash reads one unchanged line on each side of a change, and
// git can put a change in the wrong one of two places that look alike so far, or take it for a change the base made too and leave
// it out. Three lines on each side tell most such places apart: both patches are read with three, and the hunks both hold are
// set aside. A hunk of git's that is left is a change among other lines than it passed with (carried). A hunk of the passed patch
// that is left, with a changed line no hunk of git's that is left holds, is a change git's result has not (dropped).
const WIDE = 3;
const before = new Map(files(sat, was).map(file => [file.bytes, file.sides]));
const plain = sides => modes(sides).every(mode => FILE.has(mode) || mode === "000000");
const more = (counts, key, by) => counts.set(key, (counts.get(key) || 0) + by);
const carried = [], dropped = [];
// Every file of either patch, by its name's bytes.
for (const bytes of [...new Set([...after.keys(), ...before.keys()])].sort()) {
  const then = before.get(bytes), now = after.get(bytes);
  // The same blobs and modes on both sides as when it passed: neither the base nor the merge touched the file.
  if (then === now) continue;
  const name = named(bytes);
  // git's result changes nothing in the file: the base made the whole change too, or git or a merge driver kept the base's file.
  if (!now) { dropped.push(`dropped ${name}`); continue; }
  // A file listed whole is read whole, against the patch as it passed too: no line of it is listed besides.
  if (entire.has(bytes)) continue;
  // Another mode or kind than it passed with, or no plain file on a side: no line of a hunk says so.
  if ((then && String(modes(then)) !== String(modes(now))) || !plain(now)) { carried.push(`carried ${name}`); continue; }
  const old = then ? hunks(sat, was, name, WIDE) : [], made = hunks(sits, tree, name, WIDE), key = hunk => hunk.lines.join("\n");
  // How many of each hunk the passed patch holds, and after this loop how many of them git's result does not hold.
  const passedWith = new Map();
  for (const hunk of old) more(passedWith, key(hunk), 1);
  const moved = new Set(made.filter(hunk => { const left = passedWith.get(key(hunk)) || 0; if (left) more(passedWith, key(hunk), -1); return !left; }));
  // The changed lines the hunks of git's that are left hold, and those of them that stand in a conflict.
  const held = new Map(), marked = new Map();
  const within = row => (regions.get(bytes) || []).find(region => row.now >= region.from && row.now <= region.to);
  // A conflict stands where the item's lines passed when its item's side, with the three lines above its first marker and the three
  // under its last, is one run of lines of the file at the previous head: from that file to git's result none of them is new, and
  // no line is taken out from the first of them to the last. Otherwise git may have taken another place that looks alike for the
  // item's: the conflict is then a change among other lines than it passed with. The item's side says so alone where the place
  // git took was in the file before, and the lines around it where the base added that place.
  const near = regions.has(bytes) ? hunks(was, tree, name, WIDE).flatMap(hunk => hunk.rows) : [];
  const apart = region => near.some(row => row.text[0] === "+"
    ? (row.now >= region.from - WIDE && row.now < region.from) || (row.now > region.mid && row.now < region.to) || (row.now > region.to && row.now <= region.to + WIDE)
    : row.text[0] === "-" && row.now > region.from - WIDE && row.now <= region.to + WIDE);
  for (const hunk of moved) for (const row of hunk.rows.filter(signed)) { more(held, row.text, 1); if (within(row)) more(marked, row.text, 1); }
  // carried: a hunk whose changes a changed part shows already is left out. That is a line git added and the worker took out or
  // wrote anew, and a line of a conflict the worker resolved where the item's lines passed: the conflict is a part, and its diff
  // shows both sides. A line the worker only changed the neighbours of is not shown there as the item's, and neither is a line the
  // patch took out.
  const out = gone.get(bytes) || new Set();
  const settled = region => Boolean(region) && out.has(region.from) && out.has(region.to) && !apart(region);
  const shown = row => row.text[0] === "+" && (out.has(row.now) || settled(within(row)));
  let all = false;
  for (const hunk of moved) {
    if (hunk.rows.filter(signed).every(shown)) continue;
    if (!hunk.nowCount) all = true;
    carried.push(hunk.nowCount ? `carried ${name}:${span(atHead(bytes, hunk.now, false), atHead(bytes, hunk.now + hunk.nowCount - 1, true))}` : `carried ${name}`);
  }
  // dropped: how often the hunks of the passed patch that are left ask for each changed line. Hunks that read the same cannot be told
  // apart, so when one of them is left, all of them are listed; and when more hunks ask for a line than git's hold it, all that ask.
  const asked = new Map();
  for (const [lines, left] of passedWith) if (left) for (const text of lines.split("\n")) if (text[0] === "+" || text[0] === "-") more(asked, text, left);
  const missing = text => asked.get(text) > (held.get(text) || 0);
  // A change is the lines taken out and put in at one place. Its lines taken out need no line of git's when all it put in stands
  // between conflict markers: the base changed those lines too, and that is the conflict.
  const lost = hunk => hunk.rows.reduce((runs, row) => {
    if (signed(row)) runs[runs.length - 1].push(row.text);
    else if (row.text[0] === " " && runs[runs.length - 1].length) runs.push([]);
    return runs;
  }, [[]]).some(run => {
    const put = run.filter(text => text[0] === "+"), taken = run.filter(text => text[0] === "-");
    return put.some(missing) || (taken.some(missing) && !(put.length && put.every(text => asked.get(text) <= (marked.get(text) || 0))));
  });
  for (const hunk of old) {
    if (!passedWith.get(key(hunk)) || !lost(hunk) || (!hunk.nowCount && all)) continue;
    dropped.push(hunk.nowCount ? `dropped ${name}:${span(hunk.now, hunk.now + hunk.nowCount - 1)}` : `dropped ${name}`);
  }
}

const parts = [...changed, ...carried, ...dropped];
if (!parts.length) fail(`${head} is what git makes by itself of ${short(sat)}..${short(was)} on ${short(sits)}, with every change among the lines it passed with: there is no part to list`);
if (parts.length > MOST) fail(`${parts.length} parts differ, more than the ${MOST} a brief carries: the rebase changed much of the item`);
console.log(`${parts.length} ${parts.length === 1 ? "part" : "parts"} of ${short(headSha)} to read against tree ${tree}, what git makes by itself of ${short(sat)}..${short(was)} on ${short(sits)}`);
for (const line of parts) console.log(line);
