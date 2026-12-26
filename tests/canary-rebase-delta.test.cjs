"use strict";
// The Canary experiment rebase-delta: after a rebase that resolved a conflict, the reviewer reads the parts of the
// item's patch that differ from the patch the previous round passed, and not the whole diff again.
// scripts/rebasedelta.cjs names those parts. It runs here on repos the tests build with git, beside the preview's own
// diffhash.cjs, whose hash it has to find. What a hub and a reviewer do with the list is shown by a run of a real hub.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const read = (...f) => fs.readFileSync(path.join(ROOT, ...f), "utf8");
const SCRIPT = path.join(ROOT, "canary/skills/hub/scripts/rebasedelta.cjs");
const DIFFHASH = path.join(ROOT, "canary/skills/hub/templates/diffhash.cjs");

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com", GIT_EDITOR: "true", DIFFHASH_MAX_BUFFER: "" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
const delta = (...a) => { const r = spawnSync(process.execPath, [SCRIPT, ...a], { env, encoding: "utf8" }); return { code: r.status, out: r.stdout.trimEnd().split("\n"), err: r.stderr }; };
const hash = (repo, base, head) => execFileSync(process.execPath, [DIFFHASH, repo, base, head], { env, encoding: "utf8" }).trim();
const lines = (n, f = i => `line ${i}`) => Array.from({ length: n }, (_, i) => f(i + 1)).join("\n") + "\n";

function repo(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rebase-delta-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q", "-b", "main");
  return dir;
}
// Writes the files (null deletes one) on the branch, which starts at `from` when it is new, and commits.
function commit(dir, branch, from, files) {
  if (from) git(dir, "checkout", "-q", "-b", branch, from);
  else if (spawnSync("git", ["-C", dir, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { env }).status === 0) git(dir, "checkout", "-q", branch);
  for (const [name, text] of Object.entries(files)) {
    if (text === null) { fs.rmSync(path.join(dir, name)); continue; }
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `${branch}: ${Object.keys(files).join(", ")}`);
  return git(dir, "rev-parse", "HEAD");
}
const short = sha => sha.slice(0, 12);
const first = (changed, parts, gone, base, head) => `${changed} of the patch's ${parts} parts changed and ${gone} ${gone === 1 ? "is" : "are"} gone since ${short(base)}..${short(head)}`;

// A list every item appends to, a module, and a test file: what the items of one feature share.
const LIST = ["# Status", "", "- first", "- second"];
const list = (...more) => [...LIST, ...more].join("\n") + "\n";
function feature(t, name) {
  const dir = repo(t, name);
  const m0 = commit(dir, "main", null, { "docs/status.md": list(), "src/a.js": lines(30), "test/a.test.js": lines(20, i => `case ${i}`) });
  // The item: a line of the list, two places of the module, a new file.
  const item = commit(dir, "item", m0, { "docs/status.md": list("- item"), "src/a.js": lines(30, i => i === 5 || i === 25 ? `line ${i} of the item` : `line ${i}`), "src/item.js": "export const item = 1;\n" });
  return { dir, m0, item, passed: hash(dir, "main", item) };
}

test("after a rebase that resolved a conflict it lists the part whose lines or neighbours differ, and no part the rebase carried over", (t) => {
  const { dir, m0, item, passed } = feature(t, "conflict");
  // Another pull request merged first: its own line of the list, where the item's stands, and a line of the module far from the item's.
  commit(dir, "main", null, { "docs/status.md": list("- other"), "src/a.js": lines(30, i => i === 15 ? "line 15 of the other" : `line ${i}`) });
  git(dir, "checkout", "-q", "item");
  assert.equal(spawnSync("git", ["-C", dir, "rebase", "-q", "main"], { env }).status, 1, "git stops on the conflict in the list");
  assert.equal(git(dir, "diff", "--name-only", "--diff-filter=U"), "docs/status.md", "and only there: the module's two places apply");
  fs.writeFileSync(path.join(dir, "docs/status.md"), list("- other", "- item"));
  git(dir, "add", "docs/status.md");
  git(dir, "rebase", "--continue");
  const head = git(dir, "rev-parse", "HEAD");
  assert.notEqual(hash(dir, "main", head), passed, "the hash moved, so the hub starts a round");

  const r = delta(dir, "main", "item", item, passed);
  assert.equal(r.code, 0, r.out.join("\n") + r.err);
  // Four parts: the list's line, the module's two places, the new file. The item's line is the same; the line before it is the other's now.
  assert.deepEqual(r.out, [first(1, 4, 0, m0, item), "changed docs/status.md:5-6"]);
  assert.equal(git(dir, "status", "--porcelain"), "", "it leaves the worktree as it was");
  assert.equal(git(dir, "rev-parse", "HEAD"), head, "and the head");

  // The same ref names the hub gives diffhash.cjs work here: a branch name, HEAD, or a hash.
  assert.deepEqual(delta(dir, "main", "HEAD", short(item), passed).out, r.out);

  // The base moves once more before the hub looks. The patch is still what the item adds to the commit it sits on, as for the hash.
  commit(dir, "main", null, { "docs/later.md": "later\n", "src/a.js": lines(30, i => i === 15 ? "line 15 of the other" : i === 20 ? "line 20 of a later one" : `line ${i}`) });
  assert.deepEqual(delta(dir, "main", head, item, passed).out, r.out);
});

test("it lists nothing exactly when the hash is the one that passed: a rebase git applied without a conflict", (t) => {
  const { dir, m0, item, passed } = feature(t, "clean");
  commit(dir, "main", null, { "src/a.js": lines(30, i => i === 15 ? "line 15 of the other" : `line ${i}`), "docs/other.md": "other\n" });
  git(dir, "checkout", "-q", "item");
  git(dir, "rebase", "-q", "main");
  assert.equal(hash(dir, "main", "item"), passed, "a clean rebase keeps the hash");
  assert.deepEqual(delta(dir, "main", "item", item, passed), { code: 0, out: [first(0, 4, 0, m0, item)], err: "" });
});

test("a part the patch lost is listed as gone, with its lines at the previous head, and a part that only moved is not", (t) => {
  const { dir, m0 } = feature(t, "gone");
  const before = commit(dir, "item", null, { "test/a.test.js": lines(20, i => i === 4 ? "case 4\ncase 4b of the item\ncase 4c of the item" : i === 16 ? "case 16 of the item" : `case ${i}`), "src/drop.js": "dropped\n" });
  const passed = hash(dir, "main", before);
  const m1 = commit(dir, "main", null, { "docs/status.md": list("- other"), "test/a.test.js": lines(20, i => i === 3 ? "case 3 of the other" : `case ${i}`), "src/drop.js": "dropped\n" });
  // What the worker left after the conflicts: one of its two test cases at line 4, and no src/drop.js of its own, since the base holds that file now.
  const after = commit(dir, "rebased", m1, { "docs/status.md": list("- other", "- item"), "src/a.js": lines(30, i => i === 5 || i === 25 ? `line ${i} of the item` : `line ${i}`), "src/item.js": "export const item = 1;\n",
    "test/a.test.js": lines(20, i => i === 3 ? "case 3 of the other" : i === 4 ? "case 4\ncase 4b of the item" : i === 16 ? "case 16 of the item" : `case ${i}`) });
  const r = delta(dir, "main", after, before, passed);
  assert.equal(r.code, 0, r.out.join("\n") + r.err);
  assert.deepEqual(r.out, [first(2, 6, 2, m0, before),
    "changed docs/status.md:5-6",       // the item's line under another neighbour: its old part lost no line, so it is not gone
    "changed test/a.test.js:4-6",       // one case where two stood
    "gone test/a.test.js:4-7",          // "case 4c of the item" is in no part of the file any more: where it stood at the previous head
    "gone src/drop.js"]);               // the patch no longer touches the file
  // The place of a gone part is one the reviewer can open: the first line names the two commits of the patch that passed.
  assert.match(git(dir, "diff", "-U1", `${short(m0)}..${short(before)}`, "--", "test/a.test.js"), /^@@ -4,2 \+4,4 @@.*\n case 4\n\+case 4b of the item\n\+case 4c of the item\n case 5$/m);
});

test("two parts with the same lines and neighbours count as two: when the patch loses one, it is gone", (t) => {
  const dir = repo(t, "twice");
  const block = (b1, b2) => ["a", b1, "c", "1", "2", "3", "a", b2, "c"].join("\n") + "\n";
  const m0 = commit(dir, "main", null, { "twice.txt": block("b", "b"), "docs/status.md": list() });
  const item = commit(dir, "item", m0, { "twice.txt": block("B", "B") });
  const passed = hash(dir, "main", item);
  const m1 = commit(dir, "main", null, { "docs/status.md": list("- other") });
  const after = commit(dir, "rebased", m1, { "twice.txt": block("B", "b") });
  assert.notEqual(hash(dir, "main", after), passed);
  // Every part the patch holds now is one that passed, so none changed. The second of the two is the one with no partner.
  assert.deepEqual(delta(dir, "main", after, item, passed), { code: 0, out: [first(0, 1, 1, m0, item), "gone twice.txt:7-9"], err: "" });
  // And the other way round: a second one the patch did not hold is a part that changed.
  const more = commit(dir, "more", m1, { "twice.txt": block("B", "B") });
  assert.deepEqual(delta(dir, "main", more, after, hash(dir, "main", after)), { code: 0, out: [first(1, 2, 0, m1, after), "changed twice.txt:7-9"], err: "" });
});

test("the same parts in another order are no rebase git could have applied: the file is listed whole", (t) => {
  const dir = repo(t, "order");
  const file = (first, second) => [...first, "m1", "m2", "m3", ...second].join("\n") + "\n";
  const m0 = commit(dir, "main", null, { "order.txt": file(["x1", "x2", "x3"], ["y1", "y2", "y3"]) });
  const item = commit(dir, "item", m0, { "order.txt": file(["x1", "X2", "x3"], ["y1", "Y2", "y3"]) });
  const passed = hash(dir, "main", item);
  // The base moved one block past the other, and the worker put its two changes back in.
  const m1 = commit(dir, "main", null, { "order.txt": file(["y1", "y2", "y3"], ["x1", "x2", "x3"]) });
  const after = commit(dir, "rebased", m1, { "order.txt": file(["y1", "Y2", "y3"], ["x1", "X2", "x3"]) });
  assert.notEqual(hash(dir, "main", after), passed, "the hash reads the parts in their order");
  assert.deepEqual(delta(dir, "main", after, item, passed), { code: 0, out: [first(1, 2, 0, m0, item), "changed order.txt"], err: "" });
});

test("a file new in the patch, one whose mode changed, and one the patch now deletes are each listed whole", (t) => {
  const { dir, m0, item, passed } = feature(t, "whole");
  const m1 = commit(dir, "main", null, { "migrations/0009_other.sql": "create table other ();\n", "docs/other.md": "other\n" });
  git(dir, "checkout", "-q", "-b", "rebased", m1);
  git(dir, "cherry-pick", item);
  fs.renameSync(path.join(dir, "src/item.js"), path.join(dir, "src/item2.js"));          // the same lines under another name: the number the base took first
  fs.rmSync(path.join(dir, "docs/other.md"));
  git(dir, "add", "-A");
  git(dir, "update-index", "--chmod=+x", "src/a.js");                                    // a file of both patches, with the two parts it had
  git(dir, "commit", "-q", "-m", "resolved");
  const r = delta(dir, "main", "rebased", item, passed);
  assert.equal(r.code, 0, r.out.join("\n") + r.err);
  // In the order of the patch: the file the item now deletes, the one whose mode it now changes, the one it adds under the new name. Then what is gone.
  assert.deepEqual(r.out, [first(3, 5, 1, m0, item), "changed docs/other.md", "changed src/a.js", "changed src/item2.js", "gone src/item.js"]);
});

test("an item that sat on a parent's branch is compared from the parent's old head, found by the hash, and lists none of the parent's lines", (t) => {
  const dir = repo(t, "stacked");
  const m0 = commit(dir, "main", null, { "docs/status.md": list(), "src/a.js": lines(30) });
  commit(dir, "parent", m0, { "src/parent.js": lines(12, i => `parent ${i}`) });
  const parent = commit(dir, "parent", null, { "docs/status.md": list("- parent") });
  commit(dir, "child", parent, { "src/child.js": "export const child = 1;\n" });
  const child = commit(dir, "child", null, { "docs/status.md": list("- parent", "- child"), "src/a.js": lines(30, i => i === 9 ? "line 9 of the child" : `line ${i}`) });
  const passed = hash(dir, "parent", child);
  // The parent merges by squash, and then another pull request adds its line to the list. The child moves onto main with only its own commits.
  commit(dir, "main", null, { "src/parent.js": lines(12, i => `parent ${i}`), "docs/status.md": list("- parent") });
  commit(dir, "main", null, { "docs/status.md": list("- parent", "- other") });
  git(dir, "checkout", "-q", "child");
  assert.equal(spawnSync("git", ["-C", dir, "rebase", "-q", "--onto", "main", parent, "child"], { env }).status, 1, "the list conflicts");
  fs.writeFileSync(path.join(dir, "docs/status.md"), list("- parent", "- other", "- child"));
  git(dir, "add", "docs/status.md");
  git(dir, "rebase", "--continue");
  assert.equal(git(dir, "merge-base", child, "main"), m0, "the merge base with the base branch is under the parent's commits: the patch from there holds the parent's lines too");

  // From the parent's old head, which no ref names any more but the child's own history: the child's line of the list, and nothing of the parent.
  assert.deepEqual(delta(dir, "main", "child", child, passed), { code: 0, out: [first(1, 3, 0, parent, child), "changed docs/status.md:6-7"], err: "" });
});

test("a head that took the base in with a merge commit, as an update of the branch on GitHub does, is compared from the base it merged", (t) => {
  const { dir, item } = feature(t, "merged");
  const m1 = commit(dir, "main", null, { "docs/other.md": "other\n" });
  git(dir, "checkout", "-q", "item");
  git(dir, "merge", "-q", "--no-edit", "main");
  const merged = git(dir, "rev-parse", "HEAD");
  assert.notEqual(merged, item);
  const passed = hash(dir, "main", merged);
  const m2 = commit(dir, "main", null, { "docs/status.md": list("- other") });
  const after = commit(dir, "rebased", m2, { "docs/status.md": list("- other", "- item"), "src/a.js": lines(30, i => i === 5 || i === 25 ? `line ${i} of the item` : `line ${i}`), "src/item.js": "export const item = 2;\n" });
  // A line the worker changed is listed twice: as the part is now, and as the part that lost the line it had.
  assert.deepEqual(delta(dir, "main", after, merged, passed), { code: 0, out: [first(2, 4, 1, m1, merged), "changed docs/status.md:5-6", "changed src/item.js:1", "gone src/item.js:1"], err: "" });
});

test("names and bytes: a path with a space and Hangul, a line that is not UTF-8, a file with no newline at its end, and one left empty", (t) => {
  const dir = repo(t, "bytes");
  const name = "docs/상태 기록.md";
  const m0 = commit(dir, "main", null, { [name]: list(), "bin/blob": Buffer.from([0x61, 0x0a, 0xff, 0xfe, 0x0a, 0x62, 0x0a]), "end.txt": "one\ntwo", "one.txt": "x\n" });
  const item = commit(dir, "item", m0, { [name]: list("- item"), "bin/blob": Buffer.from([0x61, 0x0a, 0xff, 0xfd, 0x0a, 0x62, 0x0a]), "end.txt": "one\ntwo\nthree", "one.txt": "y\n" });
  const passed = hash(dir, "main", item);
  const m1 = commit(dir, "main", null, { [name]: list("- other") });
  // The worker's resolution: another byte in the blob, and one.txt left empty, so that part has no line of its own at the head.
  const after = commit(dir, "rebased", m1, { [name]: list("- other", "- item"), "bin/blob": Buffer.from([0x61, 0x0a, 0xff, 0xfc, 0x0a, 0x62, 0x0a]), "end.txt": "one\ntwo\nthree", "one.txt": "" });
  assert.deepEqual(delta(dir, "main", after, item, passed), { code: 0,
    out: [first(3, 4, 2, m0, item), "changed bin/blob:1-3", `changed ${name}:5-6`, "changed one.txt:1", "gone bin/blob:1-3", "gone one.txt:1"], err: "" });
});

test("cannot compare: every case prints one line, exits 2, and lists no part", (t) => {
  const { dir, m0, item, passed } = feature(t, "cannot");
  const more = commit(dir, "item", null, { "src/item.js": "export const item = 2;\n" });
  const refuse = (args, said) => {
    const r = delta(...args);
    assert.equal(r.code, 2, r.out.join("\n"));
    assert.equal(r.out.length, 1, r.out.join("\n"));
    assert.match(r.out[0], /^cannot compare: /);
    assert.ok(r.out[0].includes(said), `${said}\n  got: ${r.out[0]}`);
    assert.doesNotMatch(r.out[0], /[0-9a-f]{40}/, "no full hash in a reason");
  };
  // New commits on the head that passed are no rebase: the reviewer reads `git diff <that head>..HEAD`, as today.
  refuse([dir, "main", more, item, passed], `${short(item)} is under ${more.slice(0, 12)}`);
  refuse([dir, "main", "item", item, passed], "no rebase came between");
  const m1 = commit(dir, "main", null, { "docs/status.md": list("- other") });
  const after = commit(dir, "rebased", m1, { "docs/status.md": list("- other", "- item"), "src/item.js": "export const item = 1;\n" });
  // The round at that head did not pass with this hash: a round that ended in CHANGES, or a hash from an older head.
  refuse([dir, "main", after, item, "0".repeat(40)], `no commit under ${short(item)} gives the hash 000000000000`);
  refuse([dir, "main", after, more, passed], "did not pass with that hash");
  refuse([dir, "main", after, item, ""], "usage: node rebasedelta.cjs <dir> origin/<base> <head> <previous head> <reviewedDiff>");
  refuse([dir, "main", after, item], "usage:");
  refuse([dir, "main", after, item, "null"], "is no changed-lines hash");
  refuse([dir, "main", after, item, passed.toUpperCase()], "is no changed-lines hash");
  refuse([dir, "main", after, "1".repeat(40), passed], "111111111111 is not a commit");
  refuse([dir, "origin/main", after, item, passed], "origin/main is not a commit");
  refuse([dir, "main", "--output=x", item, passed], "is not a ref");
  refuse([os.tmpdir(), "main", after, item, passed], "is not a git work tree");
  const orphan = git(dir, "commit-tree", "-m", "alone", git(dir, "rev-parse", `${m0}^{tree}`));
  refuse([dir, "main", after, orphan, passed], "have no commit in common");
  assert.ok(!fs.existsSync(path.join(dir, "x")), "an argument that looks like a flag reaches no git command");
});

test("a rebase that changed more parts than a brief carries is refused with their number, and one at the limit is listed whole", (t) => {
  // The item changes every fourth line of a file: fifty parts. The base then changes the line after each of the first `count`, so each of those has a new neighbour.
  const build = (count) => {
    const dir = repo(t, `many${count}`), other = i => i % 4 === 3 && i <= count * 4;
    const m0 = commit(dir, "main", null, { "many.txt": lines(200) });
    const item = commit(dir, "item", m0, { "many.txt": lines(200, i => i % 4 === 2 ? `line ${i} of the item` : `line ${i}`) });
    const passed = hash(dir, "main", item);
    const m1 = commit(dir, "main", null, { "many.txt": lines(200, i => other(i) ? `line ${i} of the other` : `line ${i}`) });
    const after = commit(dir, "rebased", m1, { "many.txt": lines(200, i => i % 4 === 2 ? `line ${i} of the item` : other(i) ? `line ${i} of the other` : `line ${i}`) });
    return delta(dir, "main", after, item, passed);
  };
  assert.deepEqual(build(41), { code: 2, out: ["cannot compare: 41 parts differ, more than the 40 a brief carries: the rebase changed much of the item"], err: "" });
  const at = build(40);
  assert.equal(at.code, 0, at.out.join("\n"));
  assert.equal(at.out.length, 41, "the first line and forty parts");
  assert.match(at.out[0], /^40 of the patch's 50 parts changed and 0 are gone since [0-9a-f]{12}\.\.[0-9a-f]{12}$/);
  assert.deepEqual([at.out[1], at.out[40]], ["changed many.txt:1-3", "changed many.txt:157-159"]);
});

test("the script reads a patch with the flags and the kept lines of diffhash.cjs, since it has to find that script's hash", () => {
  const mine = fs.readFileSync(SCRIPT, "utf8"), theirs = fs.readFileSync(DIFFHASH, "utf8");
  const array = (text, name) => JSON.parse(text.slice(text.indexOf(`const ${name} = [`) + `const ${name} = `.length).match(/^\[[^\]]*\]/)[0]);
  assert.deepEqual(array(mine, "FLAGS"), [...array(theirs, "FLAGS"), ...array(theirs, "TEXT")]);
  for (const kept of ["diff --git", "+", "-", "Binary files", "old mode", "new mode", " ", "\\\\", "new file mode", "deleted file mode"])
    for (const [who, text] of [["rebasedelta.cjs", mine], ["diffhash.cjs", theirs]]) assert.ok(text.slice(text.indexOf("const KEEP = ")).split("\n")[0].includes(`"${kept}"`), `${who} keeps ${kept}`);
  assert.ok(mine.includes('update("vera diffhash 2\\n")') && theirs.includes('update("vera diffhash 2\\n")'), "the first line both hash");
});

// The numbered steps of "A later round" in reviewer.md.
function later(text) {
  const part = text.slice(text.indexOf("\n## A later round"), text.indexOf("\n## Answer"));
  return part.split("\n").filter(l => /^\d+\. /.test(l));
}

test("the preview's reviewer reads the listed parts after a rebase, and the whole diff where no list came or the item was reshaped", () => {
  const rules = read("canary/skills/hub/references/reviewer.md"), steps = later(rules);
  assert.equal(steps.length, 4, "one step more than Stable's three");
  assert.deepEqual(steps.slice(0, 2), later(read("skills/hub/references/reviewer.md")).slice(0, 2), "the first two are Stable's: the previous findings, and the lines changed since that head");
  const listed = steps[2], whole = steps[3];
  assert.match(listed, /^3\. After a rebase the brief may list the parts of the item's patch that differ from the patch the previous round passed/);
  for (const said of ["`changed <file>:<from>-<to>` is a part the patch holds now and did not then, at those lines of the file at HEAD (`git -C <path> diff origin/<base>...HEAD -- <file>` shows it)",
    "`gone <file>:<from>-<to>` is a part it held then and has lost a line of, at those lines of the file at the previous head (`git -C <path> diff <the two commits the list's first line names> -- <file>`)",
    "a file named without lines is all of its part of the patch",
    "Run checks 1-5 on those parts and the code that calls them or that they call, in place of step 2's lines, and check 6 on the whole walkthrough",
    // Why the rest needs no second look, in the rule's own terms.
    "Every other part is what the previous round passed, with the same lines and the same line on each side: git carried it onto the new base as it does in a rebase without a conflict"])
    assert.ok(listed.includes(said), `step 3: ${said}`);
  assert.match(whole, /^4\. Run all six checks on the whole diff instead when the brief names no previous head, when that head is not an ancestor of HEAD \(`git -C <path> merge-base --is-ancestor <that head> HEAD` fails: a rebase came between\) and the brief lists no such parts, or when the changes reshape the item, such as a new module, or a changed contract, schema, or state machine\.$/);
  assert.ok(rules.includes("\nA problem you notice in the item's own lines outside what changed is non-blocking, unless the change causes it or it is severe."), "the sentence after the steps stays");
  for (const step of [listed, whole]) assert.ok(step.length < 1500, "no new long line");
});

test("the preview's hub runs the script before the brief of a round after a rebase, and the brief has a slot for what it printed", () => {
  const rules = read("canary/skills/hub/references/review.md");
  const section = rules.slice(rules.indexOf("\n## After a rebase\n"), rules.indexOf("\n## Who\n"));
  assert.ok(section.length > 0, "the section stands before \"Who\", after the hash it builds on");
  for (const said of ["node <this skill's folder>/scripts/rebasedelta.cjs <dir> origin/<base> <head> <the previous round's head> <reviewedDiff>",
    "Before you write the brief of a round whose \"Since the last review\" names a rebase, run:",
    "`<dir>`, `origin/<base>` and `<head>` are the three you gave `diffhash.cjs` for this round; the previous round's head is the one the brief names",
    "A first line that ends in two commits, then `changed` and `gone` lines: put every line into the brief's slot for them, as printed, and log the first one",
    "`cannot compare:` (exit 2): leave the slot out",
    "Run it once a round and never write a list yourself"])
    assert.ok(section.includes(said), `After a rebase: ${said}`);
  const brief = rules.slice(rules.indexOf("\n## Brief\n"), rules.indexOf("\n## After the verdict\n"));
  const slot = brief.split("\n").find(l => l.startsWith("<After a rebase, when `rebasedelta.cjs` printed a list"));
  assert.ok(slot, "a line of its own in the brief");
  assert.ok(slot.includes("read these parts and what reviewer.md, \"A later round\", names for them, in place of the whole diff and the changed files"), slot);
  assert.ok(slot.length < 600);
  // Stable's brief line for a later round stays as it is: the slot follows it.
  const stable = read("skills/hub/references/review.md");
  const round = l => l.startsWith("<Round 2 or later: previous blocking findings");
  assert.equal(brief.split("\n").find(round), stable.split("\n").find(round));
});

test("the experiment is a script and two rule files of the preview, and nothing of Stable or of the worker protocol", () => {
  const patch = path.join(ROOT, "tools/canary/rebase-delta.patch");
  assert.ok(JSON.parse(read("tools/canary/profile.json")).features.includes("rebase-delta"), "the profile selects it");
  const targets = execFileSync("git", ["apply", "--numstat", "-z", patch], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean).map(row => row.split("\t")[2]);
  assert.deepEqual(targets, ["skills/hub/references/review.md", "skills/hub/references/reviewer.md", "skills/hub/scripts/rebasedelta.cjs"]);
  assert.ok(!fs.existsSync(path.join(ROOT, "skills/hub/scripts/rebasedelta.cjs")), "Stable ships no such script");
  for (const file of ["skills/hub/references/review.md", "skills/hub/references/reviewer.md", "skills/hub/SKILL.md"]) assert.ok(!read(file).includes("rebasedelta"), `${file} does not name it`);
  // protocolhash.cjs hashes parts of worker-spec.md, walkthrough.md and claude-app.md: none is a target, so a hub that resumes
  // on the preview sends its live workers nothing new.
});
