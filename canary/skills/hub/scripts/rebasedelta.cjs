#!/usr/bin/env node
/* After a rebase: which parts of a PR's patch differ from the patch the previous review round passed.
   Usage: node <this skill's folder>/scripts/rebasedelta.cjs <dir> origin/<base> <head> <previous head> <reviewedDiff>
   <dir>, origin/<base> and <head> are the three of templates/diffhash.cjs. <previous head> is the head the previous
   review round read, and <reviewedDiff> the changed-lines hash the item passed with.
   A part is what that hash reads of one change: its added and removed lines with the unchanged line on each side, in
   one file. So no part is listed exactly when both patches have one hash, and a part that a rebase carried over
   with the same lines and the same neighbours is never listed: that is the rebase without a conflict, which needs
   no review.
   It prints, and exits 0:
     <c> of the patch's <n> parts changed and <g> are gone since <base then>..<previous head>
     changed <file>:<from>-<to>   the patch holds this part now and did not then: lines of the file at <head>
     changed <file>               all of this file's part: its mode, or its being added or deleted, or the file itself is new in the patch
     gone <file>:<from>-<to>      the patch held this part then, and an added or removed line of it is in no part of
                                  the file that changed: lines of the file at <previous head>
     gone <file>                  the patch no longer touches this file
   or one line "cannot compare: <reason>", and exits 2. It never lists a part then: the whole diff is reviewed.
   The commit <previous head> sat on is not recorded anywhere, and the base branch has moved since. It is the commit
   under <previous head> from which that head gives <reviewedDiff>: the merge base with origin/<base> for an item
   that sat on the base branch, and for one that sat on a parent's branch a commit above it, on the first-parent line.
   When none gives that hash, the previous round did not pass with it, and there is no patch to compare with.
   It reads the clone and changes nothing in it. DIFFHASH_MAX_BUFFER (bytes, default 256 MiB) caps a diff it reads. */
"use strict";
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");

// The flags and the kept lines of templates/diffhash.cjs. They have to be the same: the hash computed here from a patch
// is compared with one that script printed, and with other flags no commit would ever give it.
const FLAGS = ["--no-ext-diff", "--no-color", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/",
  "--submodule=short", "--no-textconv", "--diff-algorithm=myers", "--no-relative", "-O/dev/null", "--unified=1",
  "--inter-hunk-context=0", "--indent-heuristic", "--text", "--ignore-submodules=none"];
const KEEP = ["diff --git", "+", "-", "Binary files", "old mode", "new mode", " ", "\\", "new file mode", "deleted file mode"].map(s => Buffer.from(s));
const MAX = Number(process.env.DIFFHASH_MAX_BUFFER) || 256 * 1024 * 1024;
// The list goes into the reviewer's brief, which the hub writes. A rebase that changed more parts than this is no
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
const git = (opts, ...a) => execFileSync("git", ["-c", "core.quotePath=false", "-C", dir, ...a], { maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...opts });
const ok = (...a) => { try { return git({}, ...a).toString().trim(); } catch { return null; } };

if (ok("rev-parse", "--is-inside-work-tree") !== "true") fail(`${dir} is not a git work tree`);
if (!/^[0-9a-f]{40}$/.test(passed)) fail(`${short(passed)} is no changed-lines hash (40 hex characters): an item that no round passed has no reviewedDiff`);
const commit = ref => {
  if (ref.startsWith("-")) fail(`${ref} is not a ref (it starts with "-")`);
  return ok("rev-parse", "--verify", "--quiet", `${ref}^{commit}`) || fail(`${ref} is not a commit in ${dir} (run git fetch origin, or check the name; a head from before a rebase can be gone from a new clone)`);
};
const [baseSha, headSha, was] = [base, head, previous].map(commit);
const under = spawnSync("git", ["-C", dir, "merge-base", "--is-ancestor", was, headSha], { stdio: "ignore" }).status;
if (under === 0) fail(`${short(was)} is under ${head}: no rebase came between, and the reviewer reads the lines changed since it`);
if (under !== 1) fail(`git merge-base --is-ancestor failed in ${dir}`);

const starts = (line, k) => line.length >= k.length && line.subarray(0, k.length).equals(k);
const text = line => line.toString("latin1"); // one character a byte, so two lines are equal as strings exactly when their bytes are
const DIFF = Buffer.from("diff --git "), HUNK = Buffer.from("@@ ");

// One patch: its hash as diffhash.cjs gives it, and per file the kept lines before the first hunk and the hunks.
function patch(range) {
  let raw;
  try { raw = git({ maxBuffer: MAX }, "diff", ...FLAGS, ...range); }
  catch (e) {
    if (e.code === "ENOBUFS") fail(`the diff of ${range.join(" ")} in ${dir} is larger than ${MAX} bytes (raise DIFFHASH_MAX_BUFFER)`);
    fail(`git diff ${range.join(" ")} failed in ${dir}: ${String(e.stderr || e.message || "").trim().split("\n")[0] || "no message"}`);
  }
  const hash = crypto.createHash("sha1").update("vera diffhash 2\n"), files = new Map();
  let file = null, hunk = null, parts = 0;
  for (let i = 0; i < raw.length;) {
    let j = raw.indexOf(10, i);
    if (j < 0) j = raw.length;
    const line = raw.subarray(i, j);
    i = j + 1;
    const kept = KEEP.some(k => starts(line, k));
    if (kept) hash.update(line).update("\n");
    if (starts(line, DIFF)) {
      // "a/<path> b/<path>": with --no-renames both are one path, so it is half of what is left. A path git had to quote stays as printed.
      const rest = line.subarray(DIFF.length), n = (rest.length - 5) / 2;
      const name = Number.isInteger(n) && n > 0 && starts(rest, Buffer.from("a/")) ? rest.subarray(2, 2 + n).toString("utf8") : rest.toString("utf8");
      files.set(name, file = { name, top: [], hunks: [] });
      hunk = null;
    } else if (file && starts(line, HUNK)) {
      const at = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(text(line));
      if (!at) fail(`a hunk header of ${range.join(" ")} could not be read: ${text(line).slice(0, 60)}`);
      const from = Number(at[1]), count = at[2] === undefined ? 1 : Number(at[2]);
      // A hunk that leaves no line at the head (the item empties the file) has the place git gives it, line 0: it is named as line 1.
      file.hunks.push(hunk = { from: Math.max(from, 1), to: from + count - 1, lines: [] });
      parts++;
    } else if (hunk) hunk.lines.push(text(line));
    else if (file && kept) file.top.push(text(line));
  }
  for (const f of files.values()) {
    if (!f.hunks.length) parts++; // a mode change alone
    for (const h of f.hunks) h.key = h.lines.join("\n");
  }
  return { hash: hash.digest("hex"), files, parts };
}

// The commit the previous head sat on: the one from which it gives the hash it passed with.
const fork = ok("merge-base", was, baseSha);
if (!fork) fail(`${short(was)} and ${base} have no commit in common in ${dir}`);
const above = (ok("rev-list", "--first-parent", `--max-count=${BACK + 1}`, was, `^${fork}`) || "").split("\n").filter(Boolean).slice(1);
let then = null, sat = null;
for (const candidate of [fork, ...above]) {
  const p = patch([candidate, was]);
  if (p.hash === passed) { then = p; sat = candidate; break; }
}
if (!then) fail(`no commit under ${short(was)} gives the hash ${short(passed)} with it: the round at that head did not pass with that hash`);
const now = patch([`${baseSha}...${headSha}`]);

// Hunks of one side that the other side does not hold, counted: two equal hunks on one side need two on the other.
function unmatched(mine, theirs) {
  const left = new Map();
  for (const h of theirs) left.set(h.key, (left.get(h.key) || 0) + 1);
  return mine.filter(h => { const n = left.get(h.key); if (n) left.set(h.key, n - 1); return !n; });
}
const signed = hunks => hunks.flatMap(h => h.lines.filter(l => l[0] === "+" || l[0] === "-"));
const place = (f, h) => `${f.name}:${h.from}${h.to > h.from ? `-${h.to}` : ""}`;

const changed = [], gone = [];
for (const f of now.files.values()) {
  const old = then.files.get(f.name);
  if (!old || old.top.join("\n") !== f.top.join("\n")) { changed.push(`changed ${f.name}`); continue; }
  const fresh = unmatched(f.hunks, old.hunks), lost = unmatched(old.hunks, f.hunks);
  // The same hunks in another order: nothing tells which one moved, so it is the whole file.
  if (!fresh.length && !lost.length && f.hunks.some((h, k) => h.key !== old.hunks[k].key)) { changed.push(`changed ${f.name}`); continue; }
  for (const h of fresh) changed.push(`changed ${place(f, h)}`);
  // A part whose own lines all stand in a part that changed lost nothing: its neighbours moved, and that part is listed.
  const still = new Map();
  for (const l of signed(fresh)) still.set(l, (still.get(l) || 0) + 1);
  for (const h of lost) {
    let missing = false;
    for (const l of signed([h])) { const n = still.get(l); if (n) still.set(l, n - 1); else missing = true; }
    if (missing) gone.push(`gone ${place(old, h)}`);
  }
}
for (const f of then.files.values()) if (!now.files.has(f.name)) gone.push(`gone ${f.name}`);

if (changed.length + gone.length > MOST) fail(`${changed.length + gone.length} parts differ, more than the ${MOST} a brief carries: the rebase changed much of the item`);
console.log(`${changed.length} of the patch's ${now.parts} parts changed and ${gone.length} ${gone.length === 1 ? "is" : "are"} gone since ${short(sat)}..${short(was)}`);
for (const line of [...changed, ...gone]) console.log(line);
