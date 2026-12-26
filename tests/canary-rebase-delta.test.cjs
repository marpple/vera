"use strict";
// The Canary experiment rebase-delta: after a rebase that resolved a conflict, the reviewer reads where the head is not
// what git makes by itself of the patch the previous round passed, and not the whole diff again.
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
const text = (...l) => l.flat().join("\n") + "\n";
const short = sha => sha.slice(0, 12);

function repo(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rebase-delta-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q", "-b", "main");
  return dir;
}
function write(dir, files) {
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.rmSync(file, { force: true });
    if (body === null) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (typeof body === "string" || Buffer.isBuffer(body)) fs.writeFileSync(file, body); else fs.symlinkSync(body.link, file);
  }
}
// Writes the files (null deletes one, { link } makes a symbolic link) on the branch, which starts at `from` when it is new, and commits.
function commit(dir, branch, from, files) {
  if (from) git(dir, "checkout", "-q", "-b", branch, from);
  else if (spawnSync("git", ["-C", dir, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { env }).status === 0) git(dir, "checkout", "-q", branch);
  write(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `${branch}: ${Object.keys(files).join(", ")}`);
  return git(dir, "rev-parse", "HEAD");
}
// A real rebase of the branch that stops on a conflict in exactly `conflicts`, which the worker resolves by writing the files.
function rebase(dir, branch, onto, conflicts, resolved) {
  git(dir, "checkout", "-q", branch);
  assert.equal(spawnSync("git", ["-C", dir, "rebase", "-q", ...onto], { env }).status, 1, "git stops on a conflict");
  assert.deepEqual(git(dir, "diff", "--name-only", "--diff-filter=U").split("\n"), conflicts, "and in these files only");
  write(dir, resolved);
  git(dir, "add", "-A");
  git(dir, "rebase", "--continue");
  return git(dir, "rev-parse", "HEAD");
}
// The first line: how many parts, of which head, against which tree, and which patch on which commit that tree is made of.
function first(line, { parts, head, then, was, now }) {
  const m = /^(\d+) (parts?) of ([0-9a-f]{12}) to read against tree ([0-9a-f]{40}), what git makes by itself of ([0-9a-f]{12})\.\.([0-9a-f]{12}) on ([0-9a-f]{12})$/.exec(line);
  assert.ok(m, line);
  assert.deepEqual([Number(m[1]), m[2]], [parts, parts === 1 ? "part" : "parts"], line);
  assert.deepEqual([m[3], m[5], m[6], m[7]], [head, then, was, now].map(short), line);
  return m[4];
}
// Runs the script, which has to list something, and returns the tree it names and the lines after the first.
function listed(dir, base, head, was, passed, { then, now }) {
  const r = delta(dir, base, head, was, passed);
  assert.equal(r.code, 0, r.out.join("\n") + r.err);
  assert.equal(r.err, "");
  const tree = first(r.out[0], { parts: r.out.length - 1, head: git(dir, "rev-parse", head), then, was: git(dir, "rev-parse", was), now });
  assert.equal(git(dir, "cat-file", "-t", tree), "tree", "the tree it names is in the clone");
  return { tree, parts: r.out.slice(1) };
}

// A list every item appends to and a module: what the items of one feature share.
const list = (...more) => text("# Status", "", "- first", "- second", more);
const module_ = (...own) => lines(30, i => own.includes(i) ? `line ${i} of the item` : i === 15 && own.includes("other") ? "line 15 of the other" : `line ${i}`);
function feature(t, name) {
  const dir = repo(t, name);
  const m0 = commit(dir, "main", null, { "docs/status.md": list(), "src/a.js": lines(30) });
  // The item: a line of the list, two places of the module, a new file.
  const item = commit(dir, "item", m0, { "docs/status.md": list("- item"), "src/a.js": module_(5, 25), "src/item.js": "export const item = 1;\n" });
  return { dir, m0, item, passed: hash(dir, "main", item) };
}

test("after a rebase that resolved a conflict it lists the lines the worker wrote there, and nothing git carried over by itself", (t) => {
  const { dir, m0, item, passed } = feature(t, "conflict");
  // Another pull request merged first: its own line of the list, where the item's stands, and a line of the module far from the item's.
  const m1 = commit(dir, "main", null, { "docs/status.md": list("- other"), "src/a.js": module_("other") });
  const head = rebase(dir, "item", ["main"], ["docs/status.md"], { "docs/status.md": list("- other", "- item") });
  assert.notEqual(hash(dir, "main", head), passed, "the hash moved, so the hub starts a round");
  const before = [git(dir, "for-each-ref"), git(dir, "status", "--porcelain"), git(dir, "rev-parse", "HEAD"), git(dir, "stash", "list")];

  // The lines of the list where git left its markers: the last line both sides kept, and the two lines of the resolution.
  const r = listed(dir, "main", "item", item, passed, { then: m0, now: m1 });
  assert.deepEqual(r.parts, ["changed docs/status.md:4-6"]);
  assert.deepEqual([git(dir, "for-each-ref"), git(dir, "status", "--porcelain"), git(dir, "rev-parse", "HEAD"), git(dir, "stash", "list")], before, "it changes no ref, index or worktree");

  // The tree it names is what the reviewer reads a part in: git's own result on the "-" lines, the worker's on the "+" lines.
  const view = git(dir, "diff", r.tree, "HEAD", "--", "docs/status.md");
  assert.ok(view.endsWith(`\n - second\n-<<<<<<< ${m1}\n - other\n-=======\n - item\n->>>>>>> ${item}`), `the base's line first, then the item's as it passed:\n${view}`);
  assert.equal(git(dir, "diff", "--name-only", r.tree, "HEAD"), "docs/status.md", "and no other file of the head differs from it: the module's two places and the new file are git's own");

  // The same ref names the hub gives diffhash.cjs work here: a branch name, HEAD, or a hash cut short. So does a folder under the top.
  assert.deepEqual(delta(dir, "main", "HEAD", short(item), passed).out, delta(dir, "main", "item", item, passed).out);
  assert.deepEqual(delta(path.join(dir, "src"), "main", "item", item, passed).out, delta(dir, "main", "item", item, passed).out);
  // The developer's settings do not change the tree: another marker style, another way to find renames.
  git(dir, "config", "merge.conflictStyle", "diff3");
  git(dir, "config", "diff.context", "7");
  assert.equal(listed(dir, "main", "item", item, passed, { then: m0, now: m1 }).tree, r.tree);
  assert.deepEqual(delta(dir, "main", "item", item, passed).out.slice(1), r.parts);
  // The base moves once more before the hub looks. The head still sits on the commit it was rebased onto, as for the hash.
  commit(dir, "main", null, { "docs/later.md": "later\n", "docs/status.md": list("- other", "- later") });
  assert.deepEqual(listed(dir, "main", head, item, passed, { then: m0, now: m1 }), r);
});

test("a head that is git's own result throughout has no part to list, and a line the worker adds to such a head is the one part", (t) => {
  const { dir, item, passed } = feature(t, "clean");
  commit(dir, "main", null, { "src/a.js": module_("other"), "docs/other.md": "other\n" });
  git(dir, "checkout", "-q", "item");
  git(dir, "rebase", "-q", "main");
  assert.equal(hash(dir, "main", "item"), passed, "a rebase without a conflict keeps the hash");
  const r = delta(dir, "main", "item", item, passed);
  assert.deepEqual([r.code, r.out.length], [2, 1]);
  assert.match(r.out[0], /^cannot compare: item is what git makes by itself of [0-9a-f]{12}\.\.[0-9a-f]{12} on [0-9a-f]{12}, among the lines it passed with: there is no part to list$/);

  // The base made one of the item's two changes itself, so git applies the item without a conflict and the item's patch is one
  // file shorter: the hash moves, and no line of the head is the worker's. The reviewer reads the whole diff, as without this script.
  const two = repo(t, "same");
  const own = lines(12, i => i === 5 ? "line 5 of the item" : `line ${i}`);
  const m0 = commit(two, "main", null, { "f.txt": lines(12), "g.txt": lines(12) });
  const was = commit(two, "item", m0, { "f.txt": own, "g.txt": own });
  const then = hash(two, "main", was);
  const m1 = commit(two, "main", null, { "f.txt": own });
  git(two, "checkout", "-q", "item");
  git(two, "rebase", "-q", "main");
  assert.notEqual(hash(two, "main", "item"), then);
  assert.match(delta(two, "main", "item", was, then).out[0], /^cannot compare: item is what git makes by itself of /);
  // A line the worker then adds is the one part.
  const head = commit(two, "item", null, { "g.txt": own + "a line of the worker\n" });
  assert.deepEqual(listed(two, "main", head, was, then, { then: m0, now: m1 }).parts, ["changed g.txt:12-13"]);
});

test("a change git carried over by itself among other lines than it passed with is listed as carried, at its lines of the head", (t) => {
  // Two handlers that look alike, and lines between them and the imports so that each is a part of its own.
  const handler = (name, last, ...guard) => [`exports.${name} = (req) => {`, "  const id = parse(req);", ...guard, last, "};", ""];
  const file = (imports, ...handlers) => text(imports, "", "// 1", "// 2", "// 3", "// 4", "", handlers.flat(), "// end");
  // Twenty lines, with the item's or the base's in place of some: an empty one takes the line out.
  const twenty = (own = {}) => text(Array.from({ length: 20 }, (_, k) => own[k + 1] === undefined ? `line ${k + 1}` : own[k + 1]).filter(Boolean));
  // Two blocks that differ in the third line above the place of a change.
  const twins = (third, ...x) => text("s1", "b", "c", "d", x, "e", "f", "g", lines(8, i => `m${i}`).trimEnd(), "s2", third, "c", "d", x, "e", "f", "g");
  // The same with an empty line two above line 10.
  const blank = own => twenty(own).replace("line 8\n", "\n");
  const dir = repo(t, "carried");
  const m0 = commit(dir, "main", null, { "api.js": file(["import a", "import z"], handler("remove", "  return run(id);")), "far.txt": twenty(), "near.txt": twenty(), "over.txt": twenty(), "twins.txt": twins("b2"),
    "pair.txt": twenty(), "edge.txt": twenty(), "blank.txt": blank() });
  // The item guards `remove`, changes line 10 of one file and line 5 of another, deletes line 10 of a third, adds a line to both
  // blocks, changes two lines four apart, and changes line 10 of two more files.
  const item = commit(dir, "item", m0, { "api.js": file(["import a", "import guard", "import z"], handler("remove", "  return run(id);", GUARD)),
    "far.txt": twenty({ 10: "line 10 of the item" }), "near.txt": twenty({ 10: "" }), "over.txt": twenty({ 5: "line 5 of the item" }), "twins.txt": twins("b2", "x of the item"),
    "pair.txt": twenty({ 5: "line 5 of the item", 9: "line 9 of the item" }), "edge.txt": twenty({ 10: "line 10 of the item" }), "blank.txt": blank({ 10: "line 10 of the item" }) });
  const passed = hash(dir, "main", item);
  // The base puts a handler with the same first lines before `remove` and changes the end of `remove`, so that for git the old
  // `remove` is now `health`. In the other files it changes a line four lines, three lines and two lines from the item's change,
  // makes the two blocks alike, takes one of the two lines four apart, and changes a line two or three under the last files'.
  const m1 = commit(dir, "main", null, { "api.js": file(["import a", "import other", "import z"], handler("health", "  return run(id);"), handler("remove", "  return run(id, req.user);")),
    "far.txt": twenty({ 14: "line 14 of the other" }), "near.txt": twenty({ 13: "line 13 of the other" }), "over.txt": twenty({ 7: "line 7 of the other" }), "twins.txt": twins("b"),
    "pair.txt": twenty({ 5: "line 5 of the other" }), "edge.txt": twenty({ 12: "line 12 of the other" }), "blank.txt": blank({ 13: "line 13 of the other" }) });
  // git stops on the imports and on the line both took. The worker resolves the two, leaves the handlers as git made them, with
  // the guard on `health`, puts one line in place of six a little under its change in over.txt, and changes the line above its
  // change in edge.txt and the line under it in blank.txt.
  const made = file(["import a", "import other", "import guard", "import z"], handler("health", "  return run(id);", GUARD), handler("remove", "  return run(id, req.user);"));
  const over = twenty({ 5: "line 5 of the item", 7: "line 7 of the other", 9: "a line of the worker", 10: "", 11: "", 12: "", 13: "", 14: "" });
  const head = rebase(dir, "item", ["main"], ["api.js", "pair.txt"], { "api.js": made, "over.txt": over, "pair.txt": twenty({ 5: "line 5 of both", 9: "line 9 of the item" }),
    "edge.txt": twenty({ 9: "line 9 of the worker", 10: "line 10 of the item", 12: "line 12 of the other" }),
    "blank.txt": blank({ 10: "line 10 of the item", 11: "line 11 of the worker", 13: "line 13 of the other" }) });
  const at = made.split("\n");
  assert.deepEqual([at[10], at[12], at[16]], ["exports.health = (req) => {", GUARD, "exports.remove = (req) => {"], "lines 11, 13 and 17 of the head");
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  assert.deepEqual(r.parts, [
    // What the worker wrote: the imports, the line under its change and the line above it, the one line for six, and the line both took.
    "changed api.js:1-4", "changed blank.txt:10-12", "changed edge.txt:8-10", "changed over.txt:8-10", "changed pair.txt:4-6",
    // The guard is git's own, under a handler it did not pass under. Its lines of the head are three above those of the tree, which
    // holds the conflict markers.
    "carried api.js:10-16",
    // blank.txt and edge.txt have no line here: their changes have other lines around them too, and stand in the part the worker
    // changed, which is listed.
    // far.txt is not listed: the three lines on each side of its change are the ones it passed with. In near.txt the third line under
    // the deleted one is the base's.
    "carried near.txt:7-12",
    // Its change stands above what the worker rewrote, and the last of its three lines is in that part.
    "carried over.txt:2-10",
    // One of the two changes is in the worker's part, and the other, three lines under it, is not.
    "carried pair.txt:2-12",
    // Both blocks now have the lines the first passed with, and only one change passed with them.
    "carried twins.txt:18-24"]);
  assert.deepEqual(git(dir, "diff", "--name-only", r.tree, head).split("\n"), ["api.js", "blank.txt", "edge.txt", "over.txt", "pair.txt"], "only what the worker wrote differs from the tree");
  assert.ok(!git(dir, "diff", r.tree, head).includes("requireAdmin"), "the diff against the tree does not show the guard: git put it there");
  // With this setting git prints an empty unchanged line with nothing before it, as in blank.txt two lines above the change: the
  // list is the same.
  git(dir, "config", "diff.suppressBlankEmpty", "true");
  assert.deepEqual(listed(dir, "main", head, item, hash(dir, "main", item), { then: m0, now: m1 }), r);
});

// Two handlers with the same lines around the place a guard goes: what a list of parts must tell apart.
const api = ({ imports = ["import a", "import z"], remove = [], list: listGuard = [], id = "req.id" } = {}) => text(imports, "",
  "exports.remove = (req) => {", `  const id = ${id};`, remove, "  return db.remove(id);", "};", "", "// ---", "",
  "exports.list = (req) => {", `  const id = ${id};`, listGuard, "  return db.list(id);", "};");
const GUARD = "  requireAdmin(req);", RATE = "  rateLimit(req);";

test("a line the worker put in another place than git would is listed at both places, though it has the same lines around it there", (t) => {
  const dir = repo(t, "place");
  const m0 = commit(dir, "main", null, { "api.js": api() });
  const item = commit(dir, "item", m0, { "api.js": api({ remove: [GUARD] }) });
  const passed = hash(dir, "main", item);
  // The base changes the line before the guard in both handlers, so git cannot place the guard by itself.
  const m1 = commit(dir, "main", null, { "api.js": api({ id: "Number(req.id)" }) });
  // The worker's resolution guards `list`, and leaves `remove` open.
  const wrong = rebase(dir, "item", ["main"], ["api.js"], { "api.js": api({ id: "Number(req.id)", list: [GUARD] }) });
  const r = listed(dir, "main", wrong, item, passed, { then: m0, now: m1 });
  assert.deepEqual(r.parts, ["changed api.js:4-6", "changed api.js:12-14"], "where the guard is gone, and where it stands now");
  const view = git(dir, "diff", r.tree, wrong, "--", "api.js");
  assert.ok(view.includes(`\n-${GUARD}\n`) && view.includes(`\n+${GUARD}\n`), "the diff against the tree shows the line taken out of git's result and the line put in");

  // The right resolution is listed too, at its one place: it is the worker's, not git's.
  git(dir, "checkout", "-q", "-b", "again", item);
  const right = rebase(dir, "again", ["main"], ["api.js"], { "api.js": api({ id: "Number(req.id)", remove: [GUARD] }) });
  assert.deepEqual(listed(dir, "main", right, item, passed, { then: m0, now: m1 }).parts, ["changed api.js:4-7"]);
});

test("of two changes with the same lines, the one the worker lost or added is named where it stands, and so is a swap beside another change", (t) => {
  const dir = repo(t, "equal");
  const m0 = commit(dir, "main", null, { "api.js": api(), "docs/status.md": list() });
  const both = commit(dir, "both", m0, { "api.js": api({ remove: [GUARD], list: [GUARD] }), "docs/status.md": list("- item") });
  const second = commit(dir, "second", m0, { "api.js": api({ list: [GUARD] }), "docs/status.md": list("- item") });
  const m1 = commit(dir, "main", null, { "docs/status.md": list("- other") });
  const status = { "docs/status.md": list("- other", "- item") }, at = "changed docs/status.md:4-6";
  // The first of the two is lost in the resolution of a conflict elsewhere.
  const lost = rebase(dir, "both", ["main"], ["docs/status.md"], { ...status, "api.js": api({ list: [GUARD] }) });
  assert.deepEqual(listed(dir, "main", lost, both, hash(dir, m0, both), { then: m0, now: m1 }).parts, ["changed api.js:5-6", at]);
  // The first of the two is new, and the one that passed stands after it.
  const added = rebase(dir, "second", ["main"], ["docs/status.md"], { ...status, "api.js": api({ remove: [GUARD], list: [GUARD] }) });
  assert.deepEqual(listed(dir, "main", added, second, hash(dir, m0, second), { then: m0, now: m1 }).parts, ["changed api.js:5-7", at]);

  // Two different guards change places while the import above them changes too: all three places.
  const swap = repo(t, "swap");
  const s0 = commit(swap, "main", null, { "api.js": api() });
  const was = commit(swap, "item", s0, { "api.js": api({ imports: ["import a", "import guard", "import z"], remove: [GUARD], list: [RATE] }) });
  const s1 = commit(swap, "main", null, { "api.js": api({ imports: ["import a", "import other", "import z"] }) });
  const swapped = rebase(swap, "item", ["main"], ["api.js"], { "api.js": api({ imports: ["import a", "import other", "import guard", "import z"], remove: [RATE], list: [GUARD] }) });
  assert.deepEqual(listed(swap, "main", swapped, was, hash(swap, s0, was), { then: s0, now: s1 }).parts, ["changed api.js:1-4", "changed api.js:7-9", "changed api.js:15-17"]);
});

test("a line the item replaces and the base changed first, a line the worker changed where git found no conflict, and a case it dropped are each listed", (t) => {
  const dir = repo(t, "lines");
  const cases = (...own) => lines(20, i => i === 4 ? ["case 4", ...own].join("\n") : `case ${i}`);
  const m0 = commit(dir, "main", null, { "src/next.js": "export const NEXT = 3;\n", "src/a.js": lines(30), "test/a.test.js": cases() });
  const item = commit(dir, "item", m0, { "src/next.js": "export const NEXT = 5;\n", "src/a.js": module_(5, 25), "test/a.test.js": cases("case 4b of the item", "case 4c of the item") });
  const m1 = commit(dir, "main", null, { "src/next.js": "export const NEXT = 4;\n" });
  // The worker takes the next free number, changes one of its own lines of the module, where git found no conflict, and loses one of its two test cases.
  const head = rebase(dir, "item", ["main"], ["src/next.js"], { "src/next.js": "export const NEXT = 6;\n", "src/a.js": module_(5).replace("line 25\n", "line 25 of the item, again\n"), "test/a.test.js": cases("case 4b of the item") });
  const r = listed(dir, "main", head, item, hash(dir, "main", item), { then: m0, now: m1 });
  assert.deepEqual(r.parts, ["changed src/a.js:24-26", "changed src/next.js:1", "changed test/a.test.js:5-6"]);
  // The number the base took is in git's result and not at the head: the "-" lines of the diff against the tree are the only place that shows it.
  assert.ok(git(dir, "diff", r.tree, head, "--", "src/next.js").endsWith(`\n-<<<<<<< ${m1}\n-export const NEXT = 4;\n-=======\n-export const NEXT = 5;\n->>>>>>> ${item}\n+export const NEXT = 6;`));
  assert.ok(git(dir, "diff", r.tree, head, "--", "test/a.test.js").includes("\n case 4b of the item\n-case 4c of the item\n case 5\n"), "and so is the dropped case, which no line of the head holds");
  // The developer's own order of files in a diff does not reorder the list.
  fs.writeFileSync(path.join(dir, ".git", "order"), "test/*\n");
  git(dir, "config", "diff.orderFile", path.join(dir, ".git", "order"));
  assert.equal(git(dir, "diff", "--name-only", r.tree, head).split("\n")[0], "test/a.test.js", "git itself now names the test first");
  assert.deepEqual(listed(dir, "main", head, item, hash(dir, "main", item), { then: m0, now: m1 }), r);
});

test("a file of another kind or mode than git's result, one the worker added, moved or left empty, and a conflict that is not about lines are listed whole", (t) => {
  const dir = repo(t, "whole");
  const kept = lines(8, i => i === 4 ? "line 4 of the item" : `line ${i}`);
  const m0 = commit(dir, "main", null, { "CLAUDE.md": text("# Rules", "one"), "AGENTS.md": text("# Rules", "one"), "docs/status.md": list(), "old.js": lines(6, i => `old ${i}`), "run.sh": lines(6, i => `echo ${i}`),
    "empty.txt": "x\n", "gone.js": lines(8), "kept.js": lines(8), "link": { link: "AGENTS.md" } });
  // The item turns CLAUDE.md into a link to AGENTS.md, and changes gone.js and kept.js.
  const item = commit(dir, "item", m0, { "CLAUDE.md": { link: "AGENTS.md" }, "docs/status.md": list("- item"), "gone.js": kept, "kept.js": kept });
  const passed = hash(dir, "main", item);
  // The base adds a rule to the file the item replaced, takes the same place of the list, and deletes the two files the item changed.
  const m1 = commit(dir, "main", null, { "CLAUDE.md": text("# Rules", "one", "two: never drop a table"), "docs/status.md": list("- other"), "gone.js": null, "kept.js": null });
  // What the worker left: the link, so the base's new rule is gone with the file; the item's version of one deleted file as git
  // kept it, and of the other with one more line changed; a file moved to another name, a file left empty, a link to another
  // file, and a script with another mode and another line.
  commit(dir, "rebased", m1, { "CLAUDE.md": { link: "AGENTS.md" }, "docs/status.md": list("- other", "- item"), "gone.js": kept, "kept.js": kept.replace("line 7\n", "line 7 of the worker\n"),
    "old.js": null, "moved.js": lines(6, i => `old ${i}`), "empty.txt": "", "link": { link: "CLAUDE.md" }, "run.sh": lines(6, i => i === 3 ? "echo 3 of the worker" : `echo ${i}`) });
  git(dir, "update-index", "--chmod=+x", "run.sh");
  git(dir, "commit", "-q", "-m", "mode");
  assert.notEqual(hash(dir, "main", "rebased"), passed);
  const r = listed(dir, "main", "rebased", item, passed, { then: m0, now: m1 });
  // git set the base's CLAUDE.md aside under a name of its own, which the head does not hold: that is where the base's rule went.
  // kept.js differs from the tree in one line, and is whole all the same: the conflict was whether the file stays.
  // CLAUDE.md and gone.js are at the head what git kept, so only git's report of the two conflicts puts them in the list.
  assert.deepEqual(r.parts, [`changed CLAUDE.md~${m1}`, "changed docs/status.md:4-6", "changed empty.txt", "changed kept.js", "changed link", "changed moved.js", "changed old.js", "changed run.sh", "changed CLAUDE.md", "changed gone.js"]);
  assert.equal(git(dir, "diff", "--name-only", r.tree, "rebased", "--", "gone.js", "CLAUDE.md"), "");
  assert.ok(git(dir, "show", `${r.tree}:CLAUDE.md~${m1}`).endsWith("two: never drop a table"));
});

test("an item that sat on a parent's branch is carried over from the parent's old head, found by the hash, and lists none of the parent's lines", (t) => {
  const dir = repo(t, "stacked");
  const m0 = commit(dir, "main", null, { "docs/status.md": list(), "src/a.js": lines(30) });
  commit(dir, "parent", m0, { "src/parent.js": lines(12, i => `parent ${i}`) });
  const parent = commit(dir, "parent", null, { "docs/status.md": list("- parent") });
  commit(dir, "child", parent, { "src/child.js": "export const child = 1;\n" });
  const child = commit(dir, "child", null, { "docs/status.md": list("- parent", "- child"), "src/a.js": module_(9) });
  const passed = hash(dir, "parent", child);
  // The parent merges by squash, and then another pull request adds its line to the list. The child moves onto main with only its own commits.
  commit(dir, "main", null, { "src/parent.js": lines(12, i => `parent ${i}`), "docs/status.md": list("- parent") });
  const m2 = commit(dir, "main", null, { "docs/status.md": list("- parent", "- other") });
  const head = rebase(dir, "child", ["--onto", "main", parent], ["docs/status.md"], { "docs/status.md": list("- parent", "- other", "- child") });
  assert.equal(git(dir, "merge-base", child, "main"), m0, "the merge base with the base branch is under the parent's commits: the patch from there holds the parent's lines too");
  // From the parent's old head, which only the child's own history still reaches: the child's line of the list, and nothing of the parent.
  assert.deepEqual(listed(dir, "main", head, child, passed, { then: parent, now: m2 }).parts, ["changed docs/status.md:5-7"]);
});

test("a head that took the base in with a merge commit, as an update of the branch on GitHub does, is carried over from the base it merged", (t) => {
  const { dir, item } = feature(t, "merged");
  const m1 = commit(dir, "main", null, { "docs/other.md": "other\n" });
  git(dir, "checkout", "-q", "item");
  git(dir, "merge", "-q", "--no-edit", "main");
  const merged = git(dir, "rev-parse", "HEAD");
  assert.notEqual(merged, item);
  const passed = hash(dir, "main", merged);
  const m2 = commit(dir, "main", null, { "docs/status.md": list("- other") });
  const after = commit(dir, "rebased", m2, { "docs/status.md": list("- other", "- item"), "src/a.js": module_(5, 25), "src/item.js": "export const item = 2;\n" });
  assert.deepEqual(listed(dir, "main", after, merged, passed, { then: m1, now: m2 }).parts, ["changed docs/status.md:4-6", "changed src/item.js:1"]);
});

test("names and bytes: a path with a space and Hangul, one with \" b/\" and a quote in it, a line that is not UTF-8 or holds a CR, and no newline at the end", (t) => {
  const dir = repo(t, "bytes");
  const name = "docs/상태 기록.md", odd = "a b/c \"d\".txt";
  const blob = b => Buffer.from([0x61, 0x0a, 0xff, b, 0x0a, 0x62, 0x0a]);
  // A line with a carriage return and what looks like a hunk header after it: one line for git, and for the list.
  const cr = n => `one\ntwo ${n}\r@@ -9,2 +9,2 @@\nthree\n`;
  // A name that is a pattern for git: it stands for itself, and not for every other .txt file.
  const star = "*.txt";
  const m0 = commit(dir, "main", null, { [name]: list(), [odd]: "one\n", "bin/blob": blob(0xfe), "end.txt": "one\ntwo", "cr.txt": cr(1), [star]: lines(9) });
  const item = commit(dir, "item", m0, { [name]: list("- item"), [odd]: "two\n", "bin/blob": blob(0xfd), "end.txt": "one\ntwo\nthree", "cr.txt": cr(2), [star]: lines(9, i => i === 8 ? "line 8 of the item" : `line ${i}`) });
  const m1 = commit(dir, "main", null, { [name]: list("- other") });
  const after = commit(dir, "rebased", m1, { [name]: list("- other", "- item"), [odd]: "three\n", "bin/blob": blob(0xfc), "end.txt": "one\ntwo\nthree\nfour", "cr.txt": cr(3), [star]: lines(9, i => i === 8 ? "line 8 of the worker" : `line ${i}`) });
  assert.deepEqual(listed(dir, "main", after, item, hash(dir, "main", item), { then: m0, now: m1 }).parts,
    [`changed ${star}:7-9`, `changed ${odd}:1`, "changed bin/blob:1-3", "changed cr.txt:1-3", `changed ${name}:4-6`, "changed end.txt:2-4"]);
});

// A commit whose file names are bytes, made without a worktree: macOS has no such name on disk.
function plumbing(dir, parent, files) {
  const index = path.join(dir, ".git", `index-${process.hrtime.bigint()}`), own = { ...env, GIT_INDEX_FILE: index };
  const input = Buffer.concat(files.map(([name, body]) => Buffer.concat([
    Buffer.from(`100644 ${execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: dir, env, input: body, encoding: "utf8" }).trim()}\t`), Buffer.from(name), Buffer.from([0])])));
  execFileSync("git", ["update-index", "-z", "--index-info"], { cwd: dir, env: own, input });
  const tree = execFileSync("git", ["write-tree"], { cwd: dir, env: own, encoding: "utf8" }).trim();
  fs.rmSync(index);
  return git(dir, "commit-tree", "-m", "c", ...(parent ? ["-p", parent] : []), tree);
}

test("a name that no line of the list can carry ends the comparison: not UTF-8, with a line break in it, or ending as a line range does", (t) => {
  const dir = repo(t, "names");
  for (const [k, name] of [Buffer.from([0x61, 0xff, 0x2e, 0x74]), "a\nchanged b.txt", "a.txt:3-5", "a.txt:3"].entries()) {
    const other = n => [[name, `${n}\n`], ["other.txt", n === 1 || n === 2 ? "x\n" : "y\n"]];
    const m0 = plumbing(dir, null, other(1));
    const item = plumbing(dir, m0, other(2));
    const m1 = plumbing(dir, m0, [[name, "1\n"], ["other.txt", "y\n"]]);
    const after = plumbing(dir, m1, other(3));
    git(dir, "update-ref", `refs/heads/base${k}`, m1);
    const r = delta(dir, `base${k}`, after, item, hash(dir, m0, item));
    assert.deepEqual([r.code, r.out.length], [2, 1], r.out.join("|"));
    assert.match(r.out[0], /^cannot compare: a file has a name no line of the list can carry \("a/);
  }
  // The same four commits with a plain name list the file: the names above are the only reason.
  const plain = [["a.txt", "1\n"], ["other.txt", "x\n"]];
  const m0 = plumbing(dir, null, plain), item = plumbing(dir, m0, [["a.txt", "2\n"], plain[1]]), m1 = plumbing(dir, m0, [plain[0], ["other.txt", "y\n"]]);
  const after = plumbing(dir, m1, [["a.txt", "3\n"], ["other.txt", "y\n"]]);
  git(dir, "update-ref", "refs/heads/plain", m1);
  assert.deepEqual(delta(dir, "plain", after, item, hash(dir, m0, item)).out.slice(1), ["changed a.txt:1"]);
});

test("cannot compare: every case prints one line, exits 2, and lists no part", (t) => {
  const { dir, m0, item, passed } = feature(t, "cannot");
  const more = commit(dir, "item", null, { "src/item.js": "export const item = 2;\n" });
  const refuse = (args, said, how = {}) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...env, ...how }, encoding: "utf8" });
    const out = r.stdout.trimEnd().split("\n");
    assert.equal(r.status, 2, out.join("\n") + r.stderr);
    assert.equal(out.length, 1, out.join("\n"));
    assert.match(out[0], /^cannot compare: /);
    assert.ok(out[0].includes(said), `${said}\n  got: ${out[0]}`);
    assert.doesNotMatch(out[0], /[0-9a-f]{40}/, "no full hash in a reason");
  };
  // New commits on the head that passed are no rebase: the reviewer reads `git diff <that head>..HEAD`, as today.
  refuse([dir, "main", more, item, passed], `${short(item)} is under ${short(more)}`);
  refuse([dir, "main", "item", item, passed], "no rebase came between");
  const m1 = commit(dir, "main", null, { "docs/status.md": list("- other") });
  const after = commit(dir, "rebased", m1, { "docs/status.md": list("- other", "- item"), "src/a.js": module_(5, 25), "src/item.js": "export const item = 1;\n" });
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

  // A git that does not know --merge-base (before 2.40): the script says which git it needs, and lists nothing.
  assert.deepEqual(delta(dir, "main", after, item, passed).out.slice(1), ["changed docs/status.md:4-6"], "with this git the same call lists the part");
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "rebase-delta-oldgit-"));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  const real = execFileSync("/bin/sh", ["-c", "command -v git"], { env, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\nfor a in "$@"; do case "$a" in --merge-base=*) echo "error: unknown option merge-base" >&2; exit 129;; esac; done\nexec "${real}" "$@"\n`, { mode: 0o755 });
  refuse([dir, "main", after, item, passed], "(--merge-base needs git 2.40 or newer): error: unknown option merge-base", { PATH: `${bin}${path.delimiter}${env.PATH}` });
});

test("a rebase after which more parts differ than a brief carries is refused with their number, and one at the limit is listed whole", (t) => {
  // After the conflict in the list the worker also changed every fourth line of a file, in `count - 1` places.
  const build = (count, spread = false) => {
    const dir = repo(t, `many${count}`);
    const many = i => `many/${String(i).padStart(2, "0")}.txt`, each = Object.fromEntries(Array.from({ length: spread ? count : 0 }, (_, i) => [many(i), "then\n"]));
    const m0 = commit(dir, "main", null, { "many.txt": lines(200), "docs/status.md": list(), ...each });
    const item = commit(dir, "item", m0, { "many.txt": lines(200, i => i === 199 ? "line 199 of the item" : `line ${i}`), "docs/status.md": list("- item") });
    const m1 = commit(dir, "main", null, { "docs/status.md": list("- other") });
    const after = commit(dir, "rebased", m1, { "docs/status.md": list("- other", "- item"), ...Object.fromEntries(Object.keys(each).map(n => [n, "now\n"])),
      "many.txt": lines(200, i => i === 199 || (!spread && i % 4 === 2 && i < (count - 1) * 4) ? `line ${i} of the item` : `line ${i}`) });
    return delta(dir, "main", after, item, hash(dir, "main", item));
  };
  // The list's one part and forty of the file make 41.
  assert.deepEqual(build(41), { code: 2, out: ["cannot compare: 41 parts differ, more than the 40 a brief carries: the rebase changed much of the item"], err: "" });
  const at = build(40);
  assert.equal(at.code, 0, at.out.join("\n"));
  assert.equal(at.out.length, 41, "the first line and forty parts");
  assert.match(at.out[0], /^40 parts of [0-9a-f]{12} to read against tree [0-9a-f]{40}, /);
  assert.deepEqual([at.out[1], at.out[2], at.out[40]], ["changed docs/status.md:4-6", "changed many.txt:1-3", "changed many.txt:153-155"]);
  // More files than that are counted before any of them is read: forty and the list make 41, and 39 with it are listed.
  assert.deepEqual(build(40, true), { code: 2, out: ["cannot compare: 41 files differ, more than the 40 parts a brief carries: the rebase changed much of the item"], err: "" });
  const files = build(39, true);
  assert.deepEqual([files.code, files.out.length, files.out[1], files.out[2], files.out[40]], [0, 41, "changed docs/status.md:4-6", "changed many/00.txt:1", "changed many/38.txt:1"]);
});

test("the script reads a patch as diffhash.cjs does, since it has to find that script's hash, and merges as the merge preflight does", () => {
  const mine = fs.readFileSync(SCRIPT, "utf8"), theirs = fs.readFileSync(DIFFHASH, "utf8");
  const array = (source, name) => JSON.parse(source.slice(source.indexOf(`const ${name} = [`) + `const ${name} = `.length).match(/^\[[^\]]*\]/)[0]);
  assert.deepEqual(array(mine, "FLAGS"), [...array(theirs, "FLAGS"), ...array(theirs, "TEXT")]);
  for (const kept of ["diff --git", "+", "-", "Binary files", "old mode", "new mode", " ", "\\\\", "new file mode", "deleted file mode"])
    for (const [who, source] of [["rebasedelta.cjs", mine], ["diffhash.cjs", theirs]]) assert.ok(source.slice(source.indexOf("const KEEP = ")).split("\n")[0].includes(`"${kept}"`), `${who} keeps ${kept}`);
  assert.ok(mine.includes('update("vera diffhash 2\\n")') && theirs.includes('update("vera diffhash 2\\n")'), "the first line both hash");
  const pins = source => source.split("\n").find(l => l.startsWith("const MERGE = "));
  assert.ok(pins(mine));
  assert.equal(pins(mine), pins(read("canary/skills/hub/scripts/mergecheck.cjs")), "the settings git merges with are the preflight's");
});

// The numbered steps of "A later round" in reviewer.md.
function later(source) {
  const part = source.slice(source.indexOf("\n## A later round"), source.indexOf("\n## Answer"));
  return part.split("\n").filter(l => /^\d+\. /.test(l));
}

test("the preview's reviewer reads the listed parts after a rebase, each kind in its own diff, and the whole diff where no list came or the item was reshaped", () => {
  const rules = read("canary/skills/hub/references/reviewer.md"), steps = later(rules);
  assert.equal(steps.length, 4, "one step more than Stable's three");
  assert.deepEqual(steps.slice(0, 2), later(read("skills/hub/references/reviewer.md")).slice(0, 2), "the first two are Stable's: the previous findings, and the lines changed since that head");
  const part = steps[2], whole = steps[3];
  assert.match(part, /^3\. After a rebase the brief may list where the head is not what git makes by itself of the patch the previous round passed\./);
  for (const said of ["The hub's script had git carry that patch onto the new base in one merge, and compared the result with the head; the list's first line names that tree",
    "Run checks 1-5 on the listed parts and the code that calls them or that they call, in place of step 2's lines, and check 6 on the whole walkthrough",
    // Why the rest needs no second look, in the rule's own terms.
    "Every other line of the head is git's own result, among the lines it passed with: a rebase without a conflict there, after which a review still holds",
    // A reviewer in a clone of its own has no such tree.
    "If git does not know that tree in `<path>`, the list is of no use: go on as step 4 says"])
    assert.ok(part.includes(said), `step 3: ${said}`);
  // The two kinds of part stand under the step, each with the diff that shows it.
  const kinds = rules.slice(rules.indexOf(part) + part.length, rules.indexOf(whole)).split("\n").filter(Boolean);
  assert.equal(kinds.length, 2);
  assert.match(kinds[0], /^   - `changed <file>:<from>-<to>` names lines of the file at HEAD that are not git's own, and a file named without lines differs as a whole\./);
  for (const said of ["`git -C <path> diff <that tree> HEAD -- <file>` shows them",
    "on the `-` lines what git made, with its conflict markers where it could not merge (the base's lines first, then the item's as they passed), and on the `+` lines what the worker wrote",
    // A line the worker dropped, or a line of the base it did not keep, is in no line of the head.
    "Read the part in that diff, since a line the worker dropped is only there"])
    assert.ok(kinds[0].includes(said), `changed: ${said}`);
  assert.match(kinds[1], /^   - `carried <file>:<from>-<to>` names lines that are git's own, where a change of the item stands among other lines than it passed with\./);
  // The diff against the tree shows nothing there, so the rule names the diff that does.
  assert.ok(kinds[1].includes("Read them in `git -C <path> diff origin/<base>...HEAD -- <file>` and check that the change stands in the right place: git can put one in the wrong one of two places that look alike."), kinds[1]);
  assert.match(whole, /^4\. Run all six checks on the whole diff instead when the brief names no previous head, when that head is not an ancestor of HEAD \(`git -C <path> merge-base --is-ancestor <that head> HEAD` fails: a rebase came between\) and the brief lists no such parts, or when the changes reshape the item, such as a new module, or a changed contract, schema, or state machine\.$/);
  assert.ok(rules.includes("\nA problem you notice in the item's own lines outside what changed is non-blocking, unless the change causes it or it is severe."), "the sentence after the steps stays");
  for (const line of [part, whole, ...kinds]) assert.ok(line.length < 1000, "no new long line");
});

test("the preview's hub runs the script before the brief of a round after a rebase, and the brief has a slot for what it printed", () => {
  const rules = read("canary/skills/hub/references/review.md");
  const section = rules.slice(rules.indexOf("\n## After a rebase\n"), rules.indexOf("\n## Who\n"));
  assert.ok(section.length > 0, "the section stands before \"Who\", after the hash it builds on");
  for (const said of ["node <this skill's folder>/scripts/rebasedelta.cjs <dir> origin/<base> <head> <the previous round's head> <reviewedDiff>",
    "Before you write the brief of a round whose \"Since the last review\" names a rebase, run:",
    "`<dir>`, `origin/<base>` and `<head>` are the three you gave `diffhash.cjs` for this round; the previous round's head is the one the brief names",
    "It has git carry that patch onto the commit the head sits on now (`git merge-tree`: the merge a rebase makes, with conflict markers where git cannot merge), and lists where the head is not that result, and where git carried a change over among other lines than it passed with",
    "An item without a `reviewedDiff` passed no round: do not run it",
    "A first line that names a tree, then `changed` and `carried` lines: put every line into the brief's slot for them, as printed, and log the first one",
    "`cannot compare:` (exit 2): leave the slot out, and the reviewer reads the whole diff, as it does without this script",
    "when the head is git's own result throughout, among the lines it passed with,", "when git is older than 2.40",
    // A round started again after a resume has no list in the log: only its first line is there.
    "Run it again for a round you start again, and never write or shorten a list yourself: a part that is not in the list is a part no reviewer reads"])
    assert.ok(section.includes(said), `After a rebase: ${said}`);
  const brief = rules.slice(rules.indexOf("\n## Brief\n"), rules.indexOf("\n## After the verdict\n"));
  const slot = brief.split("\n").find(l => l.startsWith("<After a rebase, when `rebasedelta.cjs` printed a list"));
  assert.ok(slot, "a line of its own in the brief");
  assert.ok(slot.includes("Since the patch that round passed, these parts of the head are the ones to read, and no other: <every line it printed>."), slot);
  assert.ok(slot.includes("read these parts as reviewer.md, \"A later round\", says for each kind, and what it names for them, in place of the whole diff and the changed files"), slot);
  assert.ok(slot.length < 600);
  // Stable's brief line for a later round stays as it is: the slot follows it.
  const stable = read("skills/hub/references/review.md");
  const round = l => l.startsWith("<Round 2 or later: previous blocking findings");
  assert.ok(stable.split("\n").find(round));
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
