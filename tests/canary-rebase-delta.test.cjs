"use strict";
// rebase-delta, a part of Stable and of the preview: after a rebase that resolved a conflict, the reviewer reads where the head is not
// what git makes by itself of the patch the previous round passed, and not the whole diff again.
// scripts/rebasedelta.cjs names those parts. It runs here on repos the tests build with git, beside the preview's own
// diffhash.cjs, whose hash it has to find. What a hub and a reviewer do with the list is shown by a run of a real hub.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const read = (...f) => fs.readFileSync(path.join(ROOT, ...f), "utf8");
const { asPreview } = require("./helpers.cjs");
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
    if (typeof body === "string" || Buffer.isBuffer(body)) fs.writeFileSync(file, body);
    else if (body.run !== undefined) fs.writeFileSync(file, body.run, { mode: 0o755 });
    else fs.symlinkSync(body.link, file);
  }
}
// Writes the files (null deletes one, { link } makes a symbolic link, { run } a file one may run) on the branch, which starts at `from` when it is new, and commits.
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
// Two handlers that look alike, and lines between them and the imports so that each is a part of its own.
const handler = (name, last, ...guard) => [`exports.${name} = (req) => {`, "  const id = parse(req);", ...guard, last, "};", ""];
const file = (imports, ...handlers) => text(imports, "", "// 1", "// 2", "// 3", "// 4", "", handlers.flat(), "// end");
// Numbered lines, with the item's or the base's in place of some: an empty one takes the line out, and one with a line break adds a line.
const numbered = (n, own = {}) => text(Array.from({ length: n }, (_, k) => own[k + 1] === undefined ? `line ${k + 1}` : own[k + 1]).filter(Boolean));
const twenty = own => numbered(20, own);
// Two blocks that differ in the third line above the place of a change, or in nothing when that line is "b" too.
const twins = (third, ...x) => text("s1", "b", "c", "d", x, "e", "f", "g", lines(8, i => `m${i}`).trimEnd(), "s2", third, "c", "d", x, "e", "f", "g");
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

test("a conflict the worker resolved is one part from its first line to its last, also where it kept the lines of both sides", (t) => {
  const dir = repo(t, "both");
  const five = who => lines(5, i => `${who} ${i}`).trimEnd();
  const m0 = commit(dir, "main", null, { "half.txt": twenty(), "keep.txt": twenty(), "pair.txt": twenty(), "show.txt": twenty() });
  // The item and the base each put five lines in place of line 10, and in pair.txt a line in place of line 5 and of line 15. In
  // show.txt both change line 3, and the item puts a sample of a conflict in place of line 12: marker lines of its own, which name
  // no commit.
  const sample = text("<<<<<<< ours", five("sample"), ">>>>>>> theirs").trimEnd();
  const item = commit(dir, "item", m0, { "half.txt": twenty({ 10: five("item") }), "keep.txt": twenty({ 10: five("item") }), "pair.txt": twenty({ 5: "line 5 of the item", 15: "line 15 of the item" }),
    "show.txt": twenty({ 3: "line 3 of the item", 12: sample }) });
  const passed = hash(dir, "main", item);
  const m1 = commit(dir, "main", null, { "half.txt": twenty({ 10: five("other") }), "keep.txt": twenty({ 10: five("other") }), "pair.txt": twenty({ 5: "line 5 of the other", 15: "line 15 of the other" }),
    "show.txt": twenty({ 3: "line 3 of the other" }) });
  // The worker keeps the five lines of each side. In keep.txt it takes the three marker lines out, and in half.txt it leaves the last
  // one, written here as git's own merge writes it. In pair.txt it keeps both lines of each conflict. In show.txt it resolves line 3
  // and takes the two marker lines out of the sample.
  const head = rebase(dir, "item", ["main"], ["half.txt", "keep.txt", "pair.txt", "show.txt"], { "show.txt": twenty({ 3: "line 3 of both", 12: five("sample") }),
    "pair.txt": twenty({ 5: "line 5 of the other\nline 5 of the item", 15: "line 15 of the other\nline 15 of the item" }),
    "half.txt": twenty({ 10: text(five("other"), five("item"), `>>>>>>> ${item}`).trimEnd() }), "keep.txt": twenty({ 10: text(five("other"), five("item")).trimEnd() }) });
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  // Against git's result the worker only took marker lines out, each a part of two lines: the one above its place and the one under.
  assert.deepEqual(git(dir, "diff", "--unified=0", r.tree, head, "--", "keep.txt").split("\n").filter(line => /^[-+][^-+]/.test(line)), [`-<<<<<<< ${m1}`, "-=======", `->>>>>>> ${item}`]);
  assert.deepEqual(r.parts, [
    // The conflict the worker left: the places of the two lines it took out, and no part that shows its two sides.
    "changed half.txt:9-10", "changed half.txt:14-15",
    // The resolved one: from the line above the first marker's place to the line under the last's, with the eight lines between that
    // are in no part of their own. That the item's five now stand under the base's five is the worker's choice.
    "changed keep.txt:9-20",
    // Two conflicts in one file, each where the item's line passed: two parts, and the second is read from its own middle line on.
    "changed pair.txt:4-7", "changed pair.txt:15-18",
    // The conflict in line 3, and the two lines of the sample: git wrote neither of those, so the five lines between them are no
    // conflict the worker resolved, and each line it took out is a part of its own.
    "changed show.txt:2-4", "changed show.txt:11-12", "changed show.txt:16-17",
    "carried half.txt:7-23"]);
  assert.deepEqual(git(dir, "show", `${head}:keep.txt`).split("\n").slice(8, 20), ["line 9", ...five("other").split("\n"), ...five("item").split("\n"), "line 11"], "lines 9 to 20 of the head");
});

test("a head that is git's own result throughout, with every change among the lines it passed with, has no part to list", (t) => {
  const { dir, item, passed } = feature(t, "clean");
  commit(dir, "main", null, { "src/a.js": module_("other"), "docs/other.md": "other\n" });
  git(dir, "checkout", "-q", "item");
  git(dir, "rebase", "-q", "main");
  assert.equal(hash(dir, "main", "item"), passed, "a rebase without a conflict keeps the hash");
  const r = delta(dir, "main", "item", item, passed);
  assert.deepEqual([r.code, r.out.length], [2, 1]);
  assert.match(r.out[0], /^cannot compare: item is what git makes by itself of [0-9a-f]{12}\.\.[0-9a-f]{12} on [0-9a-f]{12}, with every change among the lines it passed with: there is no part to list$/);
});

test("a change of the passed patch that git's result does not hold is listed as dropped, at its lines of the previous head, also beside a conflict", (t) => {
  const dir = repo(t, "dropped");
  const own = (...at) => numbered(20, Object.fromEntries(at.map(i => [i, `line ${i} of the item`])));
  // The same file with the line ends of another system: git writes its markers with them too.
  const crlf = body => body.replace(/\n/g, "\r\n");
  // A file the repo merges with a driver of its own, which keeps the base's file: the known setup for a schema dump or a changelog.
  git(dir, "config", "merge.ours.driver", "true");
  const m0 = commit(dir, "main", null, { ".gitattributes": "db/schema.sql merge=ours\nunion.txt merge=union\n", "db/schema.sql": lines(6, i => `table ${i}`), "union.txt": twenty(),
    "all.txt": twenty(), "one.txt": twenty(), "twins.txt": twins("b"),
    "same.txt": numbered(30), "del.txt": twenty(), "api.js": file(["import a", "import z"], handler("remove", "  return run(id);")),
    "crlf.js": crlf(file(["import a", "import z"], handler("remove", "  return run(id);"))) });
  // The item changes line 5 of one file and lines 5 and 15 of another, adds a table, adds the same line to two blocks that read the
  // same and to two places that do not, deletes line 10 of a file, and guards `remove` with an import for it. It changes line 10
  // of a file git merges by keeping the lines of both sides, into lines that show what conflict markers look like.
  const shows = text("<<<<<<< ours", "line 10 of the item", "=======", "line 10 of another", ">>>>>>> theirs").trimEnd();
  const item = commit(dir, "item", m0, { "db/schema.sql": lines(7, i => i === 7 ? "table of the item" : `table ${i}`), "union.txt": twenty({ 10: shows }), "all.txt": own(5), "one.txt": own(5, 15), "twins.txt": twins("b", "x of the item"),
    "same.txt": numbered(30, { 5: "line 5\nsame", 20: "line 20\nsame" }), "del.txt": twenty({ 10: "" }),
    "api.js": file(["import a", "import guard", "import z"], handler("remove", "  return run(id);", GUARD)),
    "crlf.js": crlf(file(["import a", "import guard", "import z"], handler("remove", "  return run(id);", GUARD))) });
  const passed = hash(dir, "main", item);
  // The base made the first file's change itself, and one of the two of the second; it adds a table too, the line to the first of the
  // two blocks and to the first of the two places, and changes the third line under the second place and the line the item deleted.
  // Before `remove` it puts a handler with the same first lines and the same guard, and it changes the end of `remove`: for git
  // the item's guard is then a change the base made too, and `remove` is left without one.
  const m1 = commit(dir, "main", null, { "db/schema.sql": lines(7, i => i === 1 ? "table of the other" : `table ${i - 1}`), "union.txt": twenty({ 10: "line 10 of the other" }),
    "all.txt": own(5), "one.txt": own(5),
    "twins.txt": text("s1", "b", "c", "d", "x of the item", "e", "f", "g", lines(8, i => `m${i}`).trimEnd(), "s2", "b", "c", "d", "e", "f", "g"),
    "same.txt": numbered(30, { 5: "line 5\nsame", 23: "line 23 of the other" }), "del.txt": twenty({ 10: "line 10 of the other" }),
    "api.js": file(["import a", "import other", "import z"], handler("health", "  return run(id);", GUARD), handler("remove", "  return run(id, req.user);")),
    "crlf.js": crlf(file(["import a", "import other", "import z"], handler("health", "  return run(id);", GUARD), handler("remove", "  return run(id, req.user);"))) });
  // git stops on the imports and on the deleted line. The worker resolves them, and leaves the rest as git made it.
  const made = file(["import a", "import other", "import guard", "import z"], handler("health", "  return run(id);", GUARD), handler("remove", "  return run(id, req.user);"));
  const head = rebase(dir, "item", ["main"], ["api.js", "crlf.js", "del.txt"], { "api.js": made, "crlf.js": crlf(made), "del.txt": twenty({ 10: "" }) });
  assert.notEqual(hash(dir, "main", head), passed);
  assert.deepEqual(git(dir, "diff", "--name-only", "main", head).split("\n"), ["api.js", "crlf.js", "del.txt", "one.txt", "same.txt", "twins.txt", "union.txt"], "all.txt and the schema are no longer in the item's patch");
  assert.deepEqual(git(dir, "show", `${head}:union.txt`).split("\n").slice(8, 17), ["line 9", "line 10 of the other", ...shows.split("\n"), "line 11", "line 12"], "git kept the lines of both, with no conflict");
  assert.ok(!git(dir, "diff", "main", head, "--", "api.js").includes("requireAdmin"), "and neither is the guard: `remove` has none at the head");
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  assert.deepEqual(r.parts, [
    // What the worker wrote: the imports, and the place of the deleted line.
    "changed api.js:1-4", "changed crlf.js:1-4", "changed del.txt:9-10",
    // The second place of the line stands above the base's line now, and the item's line 10 under the base's.
    "carried same.txt:19-25", "carried union.txt:8-18",
    // Nothing of the file's change is in git's result: the base made it, or the driver kept the base's file.
    "dropped all.txt",
    // The guard, three lines on each side, as the previous head held it. The import above it stands in the conflict, and is not listed.
    // The file with the other line ends is read as the first: a conflict in its lines, and the guard.
    "dropped api.js:9-15", "dropped crlf.js:9-15", "dropped db/schema.sql",
    // A conflict over lines the patch only deleted is listed twice: no line of the item stands between the markers to say it is the same change.
    "dropped del.txt:7-12",
    // One of the file's two changes, and the other is git's as it passed.
    "dropped one.txt:2-8",
    // Two hunks ask for the line and git's result holds one: which of the two it is cannot be read from the lines, so both are listed.
    "dropped same.txt:3-9", "dropped same.txt:19-25",
    // The two blocks read the same, and one hunk of the two is left: both.
    "dropped twins.txt:2-8", "dropped twins.txt:18-24",
    // The item put its lines in place of line 10, and git's result puts them under the base's: the line it took out is no line git
    // takes out, and its new lines stand between no markers of git's that would say why. The markers they show are the item's own.
    "dropped union.txt:7-17"]);
  // The patch the first line names shows a dropped part as it passed, at those lines.
  const range = / of ([0-9a-f]{12}\.\.[0-9a-f]{12}) on /.exec(delta(dir, "main", head, item, passed).out[0])[1];
  assert.equal(range, `${short(m0)}..${short(item)}`);
  assert.ok(git(dir, "diff", range, "--", "api.js").includes(`\n exports.remove = (req) => {\n   const id = parse(req);\n+${GUARD}\n   return run(id);\n`), "the guard under `remove`");
  assert.deepEqual(git(dir, "show", `${item}:api.js`).split("\n").slice(8, 15), ["", "exports.remove = (req) => {", "  const id = parse(req);", GUARD, "  return run(id);", "};", ""], "lines 9 to 15 of the previous head");
  // A line the worker then adds stands beside them.
  const more = commit(dir, "item", null, { "one.txt": own(5, 15) + "a line of the worker\n" });
  const again = listed(dir, "main", more, item, passed, { then: m0, now: m1 }).parts;
  assert.deepEqual(again, [...r.parts.slice(0, 3), "changed one.txt:20-21", ...r.parts.slice(3)]);
});

test("a change git carried over by itself among other lines than it passed with is listed as carried, at its lines of the head", (t) => {
  // Twenty lines with an empty line two above line 10.
  const blank = own => twenty(own).replace("line 8\n", "\n");
  const dir = repo(t, "carried");
  const m0 = commit(dir, "main", null, { "api.js": file(["import a", "import z"], handler("remove", "  return run(id);")), "far.txt": twenty(), "near.txt": twenty(), "over.txt": twenty(), "twins.txt": twins("b2"),
    "pair.txt": twenty(), "edge.txt": twenty(), "blank.txt": blank(), "self.txt": blank(), "between.txt": twenty(), "shift.txt": numbered(40),
    "again.txt": twenty(), "anew.txt": twenty(), "left.txt": numbered(40) });
  const added = { 10: "line 10\na line of the item" };
  // The item guards `remove`, changes line 10 of one file and line 5 of another, deletes line 10 of a third, adds a line to both
  // blocks, changes two lines four apart, changes line 10 of two more files, adds a line under line 10 of two, changes line 30 of
  // one, line 10 of another, and lines 5 and 30 of the last.
  const item = commit(dir, "item", m0, { "api.js": file(["import a", "import guard", "import z"], handler("remove", "  return run(id);", GUARD)),
    "far.txt": twenty({ 10: "line 10 of the item" }), "near.txt": twenty({ 10: "" }), "over.txt": twenty({ 5: "line 5 of the item" }), "twins.txt": twins("b2", "x of the item"),
    "pair.txt": twenty({ 5: "line 5 of the item", 9: "line 9 of the item" }), "edge.txt": twenty({ 10: "line 10 of the item" }), "blank.txt": blank({ 10: "line 10 of the item" }),
    "self.txt": blank(added), "anew.txt": twenty(added), "between.txt": twenty(added), "shift.txt": numbered(40, { 30: "line 30 of the item" }),
    "again.txt": twenty({ 10: "line 10 of the item" }), "left.txt": numbered(40, { 5: "line 5 of the item", 18: "line 18 of the item", 30: "line 30 of the item" }) });
  const passed = hash(dir, "main", item);
  // The base puts a handler with the same first lines before `remove` and changes the end of `remove`, so that for git the old
  // `remove` is now `health`. In the other files it changes a line four lines, three lines and two lines from the item's change,
  // makes the two blocks alike, takes one of the two lines four apart, and changes a line two or three under the other files'. In
  // the last file it changes the item's two lines itself.
  const m1 = commit(dir, "main", null, { "api.js": file(["import a", "import other", "import z"], handler("health", "  return run(id);"), handler("remove", "  return run(id, req.user);")),
    "far.txt": twenty({ 14: "line 14 of the other" }), "near.txt": twenty({ 13: "line 13 of the other" }), "over.txt": twenty({ 7: "line 7 of the other" }), "twins.txt": twins("b"),
    "pair.txt": twenty({ 5: "line 5 of the other" }), "edge.txt": twenty({ 12: "line 12 of the other" }), "blank.txt": blank({ 13: "line 13 of the other" }),
    "self.txt": blank({ 13: "line 13 of the other" }), "anew.txt": twenty({ 13: "line 13 of the other" }), "between.txt": twenty({ 13: "line 13 of the other" }), "shift.txt": numbered(40, { 33: "line 33 of the other" }),
    "again.txt": twenty({ 13: "line 13 of the other" }), "left.txt": numbered(40, { 5: "line 5 of the other", 18: "line 18 of the other", 30: "line 30 of the other" }) });
  // git stops on the imports and on the line both took. The worker resolves the two, leaves the handlers as git made them, with
  // the guard on `health`, puts one line in place of six a little under its change in over.txt, and changes the line above its
  // change in edge.txt and the line under it in blank.txt. It writes the line the item added anew in self.txt, under a line of its
  // own near the top, and in anew.txt, with the line two above it. It changes the line on each side of it in between.txt, and far above the item's change in shift.txt it adds two
  // lines and takes one out. In again.txt it writes the item's line once more. In left.txt it resolves the first of three
  // conflicts, takes only the last marker out of the second and only the first out of the third, each written here as git's own
  // merge writes it. (A rebase writes other names on its markers, and those lines are then the worker's: a changed part.)
  const made = file(["import a", "import other", "import guard", "import z"], handler("health", "  return run(id);", GUARD), handler("remove", "  return run(id, req.user);"));
  const over = twenty({ 5: "line 5 of the item", 7: "line 7 of the other", 9: "a line of the worker", 10: "", 11: "", 12: "", 13: "", 14: "" });
  const markers = git(dir, "show", `${m1}:left.txt`).split("\n").slice(0, 40);
  markers.splice(29, 1, "line 30 of the other", "=======", "line 30 of the item", `>>>>>>> ${item}`);
  markers.splice(17, 1, `<<<<<<< ${m1}`, "line 18 of the other", "=======", "line 18 of the item");
  markers[4] = "line 5 of both";
  const head = rebase(dir, "item", ["main"], ["api.js", "left.txt", "pair.txt"], { "api.js": made, "over.txt": over, "pair.txt": twenty({ 5: "line 5 of both", 9: "line 9 of the item" }),
    "edge.txt": twenty({ 9: "line 9 of the worker", 10: "line 10 of the item", 12: "line 12 of the other" }),
    "blank.txt": blank({ 10: "line 10 of the item", 11: "line 11 of the worker", 13: "line 13 of the other" }),
    "self.txt": blank({ 2: "line 2\na line more", 10: "line 10\na line of the worker", 13: "line 13 of the other" }),
    "anew.txt": twenty({ 9: "line 9 of the worker", 10: "line 10\na line of the worker", 13: "line 13 of the other" }),
    "again.txt": twenty({ 10: "line 10 of the worker", 13: "line 13 of the other" }), "left.txt": text(markers),
    "between.txt": twenty({ 10: "line 10 of the worker\na line of the item", 11: "line 11 of the worker", 13: "line 13 of the other" }),
    "shift.txt": numbered(40, { 5: "line 5\nw1\nw2", 15: "", 30: "line 30 of the item", 33: "line 33 of the other" }) });
  const at = made.split("\n");
  assert.deepEqual([at[10], at[12], at[16]], ["exports.health = (req) => {", GUARD, "exports.remove = (req) => {"], "lines 11, 13 and 17 of the head");
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  assert.deepEqual(r.parts, [
    // What the worker wrote: the imports, the line under its change and the line above it, the one line for six, and the line both took.
    "changed again.txt:9-11", "changed anew.txt:8-12", "changed api.js:1-4", "changed between.txt:9-13", "changed blank.txt:10-12", "changed edge.txt:8-10",
    // The first conflict, resolved, and the places of the one marker the worker took out of the second and of the third.
    "changed left.txt:4-6", "changed left.txt:21-22", "changed left.txt:32-33", "changed over.txt:8-10", "changed pair.txt:4-6",
    // A line of its own near the top, the line the item added, written anew, and the two places far above its change.
    "changed self.txt:2-4", "changed self.txt:11-13", "changed shift.txt:5-8", "changed shift.txt:16-17",
    // The worker wrote the item's new line again. Its part shows that, and not the line the item took out there, among other lines than
    // it passed with.
    "carried again.txt:7-13",
    // The guard is git's own, under a handler it did not pass under. Its lines of the head are three above those of the tree, which
    // holds the conflict markers.
    "carried api.js:10-16",
    // The worker changed the line on each side of the item's, or one beside it: the part it changed shows the item's line as a line
    // it left alone, and not that it stands among other lines than it passed with. So the change is listed as carried too.
    "carried between.txt:8-14", "carried blank.txt:7-13", "carried edge.txt:7-13",
    // The two conflicts the worker left: one marker of each is no line the worker took out, so no changed part shows its two sides.
    "carried left.txt:15-24", "carried left.txt:30-39",
    // far.txt is not listed: the three lines on each side of its change are the ones it passed with. In near.txt the third line under
    // the deleted one is the base's.
    "carried near.txt:7-12",
    // Its change stands above what the worker rewrote, and the last of its three lines is in that part.
    "carried over.txt:2-10",
    // One of the two changes stands in the conflict the worker resolved, and the other, three lines under it, does not.
    "carried pair.txt:2-12",
    // self.txt has no line here: the one line git carried over is the line the worker took out, which its part shows. That line is
    // line 11 of git's result, three lines under an empty one. In anew.txt it is the second line the worker took out in one part.
    // The two lines more and the one line less above it move the part down by one: line 30 with three on each side.
    "carried shift.txt:28-34",
    // Both blocks now have the lines the first passed with, and only one change passed with them.
    "carried twins.txt:18-24"]);
  assert.deepEqual(git(dir, "show", `${head}:shift.txt`).split("\n").slice(27, 34), ["line 27", "line 28", "line 29", "line 30 of the item", "line 31", "line 32", "line 33 of the other"], "lines 28 to 34 of the head");
  assert.deepEqual(git(dir, "diff", "--name-only", r.tree, head).split("\n"), ["again.txt", "anew.txt", "api.js", "between.txt", "blank.txt", "edge.txt", "left.txt", "over.txt", "pair.txt", "self.txt", "shift.txt"], "only what the worker wrote differs from the tree");
  assert.ok(!git(dir, "diff", r.tree, head).includes("requireAdmin"), "the diff against the tree does not show the guard: git put it there");
  // With this setting git prints an empty unchanged line with nothing before it, as in blank.txt and self.txt above the change, and
  // with this variable it prints other lines of context than it is asked for: the hash that passed is found, and the list is the same.
  git(dir, "config", "diff.suppressBlankEmpty", "true");
  assert.deepEqual(listed(dir, "main", head, item, passed, { then: m0, now: m1 }), r);
  git(dir, "config", "--unset", "diff.suppressBlankEmpty");
  t.after(() => delete env.GIT_DIFF_OPTS);
  env.GIT_DIFF_OPTS = "-u0";
  assert.deepEqual(listed(dir, "main", head, item, passed, { then: m0, now: m1 }), r);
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
  const item = commit(dir, "item", m0, { "CLAUDE.md": { link: "AGENTS.md" }, "docs/status.md": list("- item"), "gone.js": kept, "kept.js": kept, "both.txt": "of the item\n" });
  const passed = hash(dir, "main", item);
  // The base adds a rule to the file the item replaced, takes the same place of the list, deletes the two files the item changed,
  // and adds a file of the name of one the item added.
  const m1 = commit(dir, "main", null, { "CLAUDE.md": text("# Rules", "one", "two: never drop a table"), "docs/status.md": list("- other"), "gone.js": null, "kept.js": null, "both.txt": "of the other\n" });
  // What the worker left: the link, so the base's new rule is gone with the file; the item's version of one deleted file as git
  // kept it, and of the other with one more line changed; a file moved to another name, a file left empty, a link to another
  // file, and a script with another mode and another line.
  commit(dir, "rebased", m1, { "CLAUDE.md": { link: "AGENTS.md" }, "docs/status.md": list("- other", "- item"), "gone.js": kept, "kept.js": kept.replace("line 7\n", "line 7 of the worker\n"), "both.txt": "of both\n",
    "old.js": null, "moved.js": lines(6, i => `old ${i}`), "empty.txt": "", "link": { link: "CLAUDE.md" }, "run.sh": lines(6, i => i === 3 ? "echo 3 of the worker" : `echo ${i}`) });
  git(dir, "update-index", "--chmod=+x", "run.sh");
  git(dir, "commit", "-q", "-m", "mode");
  assert.notEqual(hash(dir, "main", "rebased"), passed);
  const r = listed(dir, "main", "rebased", item, passed, { then: m0, now: m1 });
  // git set the base's CLAUDE.md aside under a name of its own, which the head does not hold: that is where the base's rule went.
  // kept.js differs from the tree in one line, and is whole all the same: the conflict was whether the file stays.
  // CLAUDE.md and gone.js are at the head what git kept, so only git's report of the two conflicts puts them in the list.
  // both.txt holds git's markers, so the worker's line is listed as a line. That both sides added the file is no line's to say: the
  // patch added it when it passed and changes the base's file now, so the last line of the list names it whole.
  assert.ok(git(dir, "show", `${r.tree}:both.txt`).startsWith(`<<<<<<< ${m1}\nof the other\n=======\nof the item\n>>>>>>> ${item}`));
  assert.deepEqual(r.parts, [`changed CLAUDE.md~${m1}`, "changed both.txt:1", "changed docs/status.md:4-6", "changed empty.txt", "changed kept.js", "changed link", "changed moved.js", "changed old.js", "changed run.sh", "changed CLAUDE.md", "changed gone.js", "carried both.txt"]);
  assert.equal(git(dir, "diff", "--name-only", r.tree, "rebased", "--", "gone.js", "CLAUDE.md"), "");
  assert.ok(git(dir, "show", `${r.tree}:CLAUDE.md~${m1}`).endsWith("two: never drop a table"));
});

test("a conflict git made among other lines than the item's change passed with is listed as carried too, whatever the worker made of it", (t) => {
  const dir = repo(t, "alike");
  // What the base changes beside line 10, by file: a line more or a line less, three or four lines above it or under it.
  const beside = { "down3.txt": { 12: "line 12\nnew" }, "down4.txt": { 13: "line 13\nnew" }, "less13.txt": { 13: "" }, "less14.txt": { 14: "" },
    "less6.txt": { 6: "" }, "less8.txt": { 8: "" }, "up3.txt": { 7: "line 7\nnew" }, "up4.txt": { 6: "line 6\nnew" } };
  const each = own => Object.fromEntries(Object.entries(beside).map(([name, more]) => [name, twenty(own(more))]));
  const m0 = commit(dir, "main", null, { "api.js": file(["import a"], handler("remove", "  return run(id);")), ...each(() => ({})) });
  // The item guards `remove`, and changes line 10 of every other file.
  const item = commit(dir, "item", m0, { "api.js": file(["import a"], handler("remove", "  return run(id);", GUARD)), ...each(() => ({ 10: "line 10 of the item" })) });
  const passed = hash(dir, "main", item);
  // The base puts a handler with the same first lines before `remove`, with a line of its own where the guard goes, and changes the
  // end of `remove`: for git the guard and that line are two changes of one place, in `health`. In the other files it changes line 10
  // too, and the line near it.
  const m1 = commit(dir, "main", null, { "api.js": file(["import a"], handler("health", "  return run(id);", "  log(req);"), handler("remove", "  return run(id, req.user);")),
    ...each(more => ({ ...more, 10: "line 10 of the other" })) });
  // The worker keeps both lines in `health`, as one does with two lines added at one place, and the item's line 10 in the other files.
  const made = file(["import a"], handler("health", "  return run(id);", "  log(req);", GUARD), handler("remove", "  return run(id, req.user);"));
  const head = rebase(dir, "item", ["main"], ["api.js", ...Object.keys(beside)], { "api.js": made, ...each(more => ({ ...more, 10: "line 10 of the item" })) });
  const at = made.split("\n");
  assert.deepEqual([at[7], at[9], at[10], at[14], at[16]], ["exports.health = (req) => {", "  log(req);", GUARD, "exports.remove = (req) => {", "  return run(id, req.user);"], "the guard is in `health`, and `remove` has none");
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  assert.deepEqual(r.parts, [
    // Every conflict the worker resolved, as one part each.
    "changed api.js:9-12", "changed down3.txt:9-11", "changed down4.txt:9-11", "changed less13.txt:9-11", "changed less14.txt:9-11", "changed less6.txt:8-10",
    "changed less8.txt:8-10", "changed up3.txt:10-12", "changed up4.txt:10-12",
    // The guard's conflict stands under `health`: the third line above it is no line the guard passed under. The part's own diff shows
    // a conflict well resolved, so the list names the place too.
    "carried api.js:7-14",
    // A line of the base that is new among the three under the conflict, or among the three above it, and a line the base took out
    // among them. One line further away on either side, the conflict stands among the lines the item's change passed with.
    "carried down3.txt:7-13", "carried less13.txt:7-13", "carried less8.txt:6-12", "carried up3.txt:8-14"]);
  // The third line above the conflict and the third under it, in the two files where the base's new line is one of them.
  assert.deepEqual([git(dir, "show", `${head}:up3.txt`).split("\n")[7], git(dir, "show", `${head}:down3.txt`).split("\n")[12]], ["new", "new"]);
});

test("a conflict git made in a place the file had before is listed as carried too: the item's own lines are new there, or a line of the file is gone among them", (t) => {
  const dir = repo(t, "before");
  const RUN = "  return run(id);", AUDIT = "  audit(id);", TRACE = "  trace(id);", LOG = "  log(req);";
  const js = (...parts) => text("import a", "", "// top", "", parts.flat(), "// end");
  const same = name => handler(name, RUN, AUDIT, TRACE);
  // Three handlers with the same lines, and the item's lines at the top of `purge`. The base moves `purge` to the top of the file
  // and puts a line of its own at the top of `list`, which stands where `purge` stood: for git the two are changes of one place.
  const moved = (...own) => ({ then: js(handler("remove", RUN), same("list"), same("purge"), same("create")),
    item: js(handler("remove", RUN), same("list"), handler("purge", RUN, ...own, AUDIT, TRACE), same("create")),
    now: js(same("purge"), handler("list", RUN, LOG, AUDIT, TRACE), same("create"), handler("remove", RUN)),
    // The worker keeps both sides in `list`, as one does with lines two sides added at one place.
    made: js(same("purge"), handler("list", RUN, LOG, ...own, AUDIT, TRACE), same("create"), handler("remove", RUN)) });
  // The item's line is a guard, and in the second file a line of `=`, as one writes under a title: a conflict's own middle line
  // looks like it.
  const guard = moved(GUARD), title = moved("=======");
  // The item guards `list`. The base moves `list` above `remove`, to which it adds a line, and adds a handler under it that ends as
  // `list` does: git makes one conflict from the top of `remove` to the end of the new handler, with the guard as the item's side.
  const gone = { then: text("import a", "", "// top", "", "// about remove", handler("remove", RUN), handler("list", RUN), same("purge"), "// end"),
    item: text("import a", "", "// top", "", "// about remove", handler("remove", RUN), handler("list", RUN, GUARD), same("purge"), "// end"),
    now: text("import a", "", "// top", "", handler("list", RUN), "// about remove", handler("remove", RUN, LOG), same("twin"), same("purge"), "// end"),
    // The worker takes the markers out and keeps every line between them.
    made: text("import a", "", "// top", "", handler("list", RUN), "// about remove", handler("remove", RUN, LOG), handler("twin", RUN, AUDIT, TRACE, GUARD), same("purge"), "// end") };
  const all = { "gone.js": gone, "moved.js": guard, "title.txt": title };
  const at = side => Object.fromEntries(Object.entries(all).map(([name, file]) => [name, file[side]]));
  const m0 = commit(dir, "main", null, at("then"));
  const item = commit(dir, "item", m0, at("item"));
  const passed = hash(dir, "main", item);
  const m1 = commit(dir, "main", null, at("now"));
  const head = rebase(dir, "item", ["main"], Object.keys(all), at("made"));
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  // git's own result: the conflict it made, and where.
  const tree = name => git(dir, "show", `${r.tree}:${name}`).split("\n");
  assert.deepEqual(tree("moved.js").slice(11, 19), ["exports.list = (req) => {", "  const id = parse(req);", `<<<<<<< ${m1}`, LOG, "=======", GUARD, `>>>>>>> ${item}`, AUDIT]);
  assert.deepEqual(tree("title.txt").slice(13, 18), [`<<<<<<< ${m1}`, LOG, "=======", "=======", `>>>>>>> ${item}`]);
  assert.deepEqual([tree("gone.js")[10], tree("gone.js")[12], tree("gone.js")[21], tree("gone.js")[22], tree("gone.js")[23]],
    ["exports.remove = (req) => {", `<<<<<<< ${m1}`, "=======", GUARD, `>>>>>>> ${item}`]);
  assert.deepEqual(r.parts, [
    // Each conflict the worker resolved, as one part.
    "changed gone.js:12-22", "changed moved.js:13-16", "changed title.txt:13-16",
    // No line around these conflicts is new: `list` was in the file before, with these lines. The item's own lines are new in it,
    // which passed in `purge`. In the second file the item's side starts under the first line of `=`, and so holds the item's own.
    // In gone.js the guard is no new line for git's diff, which reads it as the one `list` had: the first line of `list`, above
    // the guard, is gone from between the markers instead.
    "carried gone.js:18-24", "carried moved.js:11-18", "carried title.txt:11-18"]);
  // What a reviewer finds there: the guard stands in a handler the item never guarded, and the one it guarded has none.
  const handlers = name => git(dir, "show", `${head}:${name}`).split("exports.").slice(1).map(body => [body.split(" ")[0], body.includes("requireAdmin")]);
  assert.deepEqual(handlers("moved.js"), [["purge", false], ["list", true], ["create", false], ["remove", false]]);
  assert.deepEqual(handlers("gone.js"), [["list", false], ["remove", false], ["twin", true], ["purge", false]]);
});

test("a file listed whole has no line in the list, and the patch as it passed shows what its diff against the tree does not", (t) => {
  const dir = repo(t, "whole");
  const m0 = commit(dir, "main", null, { "api.js": file(["import a"], handler("remove", "  return run(id);")) });
  const item = commit(dir, "item", m0, { "api.js": file(["import a", "import guard"], handler("remove", "  return run(id);", GUARD)) });
  const passed = hash(dir, "main", item);
  // The base puts a handler with the same first lines and the same guard before `remove`: git takes the item's guard for it, without
  // a conflict, and carries the import over.
  commit(dir, "main", null, { "api.js": file(["import a"], handler("health", "  return run(id);", GUARD), handler("remove", "  return run(id, req.user);")) });
  git(dir, "checkout", "-q", "item");
  git(dir, "rebase", "-q", "main");
  // The worker makes the file one that may run, and changes no line of it.
  const head = commit(dir, "item", null, { "api.js": { run: fs.readFileSync(path.join(dir, "api.js"), "utf8") } });
  const r = delta(dir, "main", head, item, passed);
  assert.deepEqual([r.code, r.out.slice(1)], [0, ["changed api.js"]]);
  const tree = /tree ([0-9a-f]{40}),/.exec(r.out[0])[1];
  // The diff reviewer.md names for a changed part says nothing of the guard, and the one it names for a part without lines does.
  assert.ok(!git(dir, "diff", tree, head, "--", "api.js").includes("requireAdmin"));
  assert.ok(git(dir, "diff", `${m0}..${item}`, "--", "api.js").includes(`+${GUARD}`));
  assert.ok(!git(dir, "show", `${head}:api.js`).split("exports.remove")[1].includes("requireAdmin"), "`remove` has no guard at the head");
});

test("a file one side moved while the other changed it is listed at both names, and a conflict that left no marker in the file lists it whole", (t) => {
  const dir = repo(t, "moved");
  // A driver of the repo's own that reports a conflict and writes no marker: the file stays as the base has it.
  git(dir, "config", "merge.keep.driver", "false");
  const script = n => lines(6, i => i === n ? `echo ${i} of the item` : `echo ${i}`);
  // Rows of their own, so that git takes this file for no other when it looks for the one a side moved.
  const rows = tenth => lines(20, i => i === 10 && tenth ? `row 10 of the ${tenth}` : `row ${i}`);
  const m0 = commit(dir, "main", null, { ".gitattributes": "a.lock merge=keep\n", "a.lock": twenty(), "config": twenty(), "lib.js": twenty(), "run.sh": script(), "view.js": rows() });
  // The item changes two lines of the lock file, makes `config` a folder with the file in it, changes line 10 of lib.js and of
  // view.js, and makes run.sh a file one may run, with another third line.
  const item = commit(dir, "item", m0, { "a.lock": twenty({ 3: "line 3 of the item", 17: "line 17 of the item" }), "config": null, "config/default": twenty(), "lib.js": twenty({ 10: "line 10 of the item" }),
    "run.sh": { run: script(3) }, "view.js": rows("item") });
  const passed = hash(dir, "main", item);
  // The base changes a line of the lock file and of `config`, moves lib.js to another name, makes run.sh a file one may run too,
  // and moves view.js to another name with a tenth row of its own.
  const m1 = commit(dir, "main", null, { "a.lock": twenty({ 10: "line 10 of the other" }), "config": twenty({ 10: "line 10 of the other" }), "lib.js": null, "core.js": twenty(), "run.sh": { run: script() },
    "view.js": null, "page.js": rows("other") });
  assert.deepEqual([m0, item, m1].map(c => git(dir, "ls-tree", c, "run.sh").slice(0, 6)), ["100644", "100755", "100755"]);
  // git stops on the lock file and on the tenth row. The worker writes one of the lock file's two lines again and loses the other,
  // and takes the item's row.
  const head = rebase(dir, "item", ["main"], ["a.lock", "page.js"], { "a.lock": twenty({ 3: "line 3 of the item", 10: "line 10 of the other" }), "page.js": rows("item") });
  assert.ok(!git(dir, "show", `${head}:a.lock`).includes("line 17 of the item"));
  const r = listed(dir, "main", head, item, passed, { then: m0, now: m1 });
  assert.ok(!git(dir, "show", `${r.tree}:a.lock`).includes("<<<<<<<"), "git's result holds no marker in the lock file");
  // In the file the base moved, git's markers name the file on each side beside the commit.
  assert.deepEqual(git(dir, "show", `${r.tree}:page.js`).split("\n").slice(9, 14), [`<<<<<<< ${m1}:page.js`, "row 10 of the other", "=======", "row 10 of the item", `>>>>>>> ${item}:view.js`]);
  assert.deepEqual(r.parts, [
    // The one line the worker wrote differs from git's result, and the file is whole all the same: no line of it says where the conflict was.
    "changed a.lock",
    // A conflict in the lines of a file one side moved is not read by its lines: the file is whole, and its old name is listed too.
    "changed page.js",
    // git moved the base's change into the file's new place: the deleted file had other lines than it passed with, and so has the new one.
    // `config` names the file, not the folder of that name at the head with the file in it.
    "carried config", "carried config/default:1-20",
    // The item's change stands in the file the base moved lib.js to.
    "carried core.js:7-13",
    // The file's new mode is the base's now and its new line the item's: the patch changes it otherwise than it passed, and no line says how.
    "carried run.sh",
    // The driver kept the base's lock file, so git's result changes nothing in it: the list says so beside the whole file.
    "dropped a.lock",
    // The line the base changed is no line the item adds any more, and git's result changes nothing under the old name.
    "dropped config/default:1-20", "dropped lib.js", "dropped view.js"]);
  // Why the rule has a reviewer read a whole file against the patch as it passed too: the diff against the tree shows the line the
  // worker wrote again, and not the one it lost.
  assert.deepEqual(git(dir, "diff", "--unified=0", r.tree, head, "--", "a.lock").split("\n").filter(line => /^[-+][^-+]/.test(line)), ["-line 3", "+line 3 of the item"]);
  assert.ok(git(dir, "diff", `${m0}..${item}`, "--", "a.lock").includes("+line 17 of the item"));
  assert.equal(git(dir, "show", `${head}:config/default`), twenty({ 10: "line 10 of the other" }).trimEnd());
  assert.equal(git(dir, "show", `${head}:core.js`), twenty({ 10: "line 10 of the item" }).trimEnd());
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

  // A name stored decomposed, as a clone from Linux can hold one. On macOS git composes the names it is given by default, so it
  // finds no such file: the script says so, and does not go on without the file. With that setting off the file is listed.
  const nfd = "상태.txt".normalize("NFD");
  assert.notEqual(nfd, "상태.txt");
  const d0 = plumbing(dir, null, [[nfd, "1\n"], plain[1]]);
  const stored = [plumbing(dir, d0, [[nfd, "2\n"], plain[1]]), plumbing(dir, d0, [[nfd, "1\n"], ["other.txt", "y\n"]])];
  const dAfter = plumbing(dir, stored[1], [[nfd, "3\n"], ["other.txt", "y\n"]]);
  git(dir, "update-ref", "refs/heads/decomposed", stored[1]);
  for (const composes of ["true", "false"]) {
    git(dir, "config", "core.precomposeUnicode", composes);
    const r = delta(dir, "decomposed", dAfter, stored[0], hash(dir, d0, stored[0]));
    if (composes === "true" && process.platform === "darwin") {
      assert.deepEqual([r.code, r.out.length], [2, 1], r.out.join("|"));
      assert.match(r.out[0], /^cannot compare: git shows no diff between [0-9a-f]{12} and [0-9a-f]{12} for a file that differs there \("/);
    } else assert.deepEqual(r.out.slice(1), [`changed ${nfd}:1`], r.out.join("|"));
  }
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
  assert.equal(steps.length, 4, "the previous findings, the lines changed since that head, the parts after a rebase, and the whole diff");
  assert.deepEqual(steps, later(read("skills/hub/references/reviewer.md")), "Stable's reviewer has the same four");
  const part = steps[2], whole = steps[3];
  assert.match(part, /^3\. After a rebase the brief may list where the head is not what git makes by itself of the patch the previous round passed\./);
  for (const said of ["The hub's script had git carry that patch onto the new base in one merge, and compared the result with the head, and the patch as git carried it with the patch as it passed; the list's first line names that tree and the patch",
    "Run checks 1-5 on the listed parts and the code that calls them or that they call, in place of step 2's lines, and check 6 on the whole walkthrough",
    // Why the rest needs no second look, in the rule's own terms: both the lines of the head and the changes of the patch.
    "Every other line of the head is git's own result, and every other change of the patch stands among the three lines on each side it passed with: a rebase without a conflict there, after which a review still holds",
    // A reviewer in a clone of its own has no such tree. Step 4's condition does not hold then, so the step says what to do itself.
    "If git does not know that tree in `<path>`, the list is of no use: run all six checks on the whole diff."])
    assert.ok(part.includes(said), `step 3: ${said}`);
  // The three kinds of part stand under the step, each with the diff that shows it, and then what holds for all of them.
  const kinds = rules.slice(rules.indexOf(part) + part.length, rules.indexOf(whole)).split("\n").filter(Boolean);
  assert.equal(kinds.length, 5);
  assert.match(kinds[0], /^   - `changed <file>:<from>-<to>` names lines of the file at HEAD that are not git's own, and a file named without lines differs as a whole\./);
  for (const said of [
    // The lines between two markers the worker took out are part of the resolution, also those it kept as git wrote them.
    "A conflict the worker resolved is one part from its first line to its last, with the lines of either side that the worker kept as they were.",
    "`git -C <path> diff <that tree> HEAD -- <file>` shows them",
    // Not "as they passed": a conflict can stand in another place than the item's lines passed in.
    "on the `-` lines what git made, with its conflict markers where it could not merge (the base's lines first, then the item's), and on the `+` lines what the worker wrote",
    // A line the worker dropped, or a line of the base it did not keep, is in no line of the head.
    "Read the part in that diff, since a line the worker dropped is only there"])
    assert.ok(kinds[0].includes(said), `changed: ${said}`);
  assert.match(kinds[1], /^   - `carried <file>:<from>-<to>` names lines where, by git's own doing, a change of the item stands among other lines than it passed with: a change git carried over without a conflict, or a conflict it made there, whatever the worker made of it\./);
  // The diff against the tree shows nothing there, so the rule names the diff that does.
  assert.ok(kinds[1].includes("Read them in `git -C <path> diff origin/<base>...HEAD -- <file>` and check that the change stands in the right place: git can put one in the wrong one of two places that look alike."), kinds[1]);
  assert.match(kinds[2], /^   - `dropped <file>:<from>-<to>` names lines of the file at the previous round's head, where a change that round passed is no change of git's result: the base made the same change, or git's merge left it out\./);
  for (const said of ["`git -C <path> diff <the two commits the first line names, with the two dots between them> -- <file>` shows the change as it passed",
    // The case the kind is for: the base's line reads the same and stands under another handler.
    "Check at HEAD that what it did is still done, and in the place where it did it: a line of the base that reads the same can stand in another place.",
    // The two cases the script lists twice, so that the reason the rule gives is not taken for the only one.
    "A conflict over lines the item only took out is listed so as well, and so is a file the item renamed and the base changed: the `changed` or `carried` part beside it shows what became of the change."])
    assert.ok(kinds[2].includes(said), `dropped: ${said}`);
  // A file as a whole: what its diff against the tree cannot show, and the diff that does.
  assert.match(kinds[3], /^   - A part without lines names the file as a whole, whatever its kind: git reported a conflict there that is not in lines or left no marker in them, one side renamed the file, it has another mode or kind, or one side added or deleted it\./);
  for (const said of ["Its diff against the tree shows only what the worker wrote, and nothing when the worker kept what git left: no change of the item that git's own merge moved or lost.",
    "So read `git -C <path> diff <the two commits the first line names, with the two dots between them> -- <file>` too, the file's changes as they passed, and check that each is done at HEAD and in its place."])
    assert.ok(kinds[3].includes(said), `whole: ${said}`);
  // The limit of the list is in the rule, for a reviewer who does not read the script.
  assert.equal(kinds[4], "   - No list shows a change, or a conflict, that git put in the wrong one of two places with the same three lines on each side.");
  assert.match(whole, /^4\. Run all six checks on the whole diff instead when the brief names no previous head, when that head is not an ancestor of HEAD \(`git -C <path> merge-base --is-ancestor <that head> HEAD` fails: a rebase came between\) and the brief lists no such parts, or when the changes reshape the item, such as a new module, or a changed contract, schema, or state machine\.$/);
  assert.ok(rules.includes("\nA problem you notice in the item's own lines outside what changed is non-blocking, unless the change causes it or it is severe."), "the sentence after the steps stays");
  for (const line of [part, whole, ...kinds]) assert.ok(line.length < 1000, "no new long line");
});

test("the preview's hub runs the script before the brief of a round after a rebase, and the brief has a slot for what it printed", () => {
  const rules = read("canary/skills/hub/references/review.md");
  const section = rules.slice(rules.indexOf("\n## After a rebase\n"), rules.indexOf("\n## Who\n"));
  assert.ok(section.length > 0, "the section stands before \"Who\", after the hash it builds on");
  for (const said of ["node <this skill's folder>/scripts/rebasedelta.cjs <dir> origin/<base> <head> <the previous round's head> <reviewedDiff>",
    // Before the round starts, so that the edit that starts it can log the answer (the hub of the first sandbox run logged nothing).
    "Before you start a round whose brief names a rebase under \"Since the last review\", run:",
    "`<dir>`, `origin/<base>` and `<head>` are the three you gave `diffhash.cjs` for this round; the previous round's head is the one the brief names",
    "It has git carry that patch onto the commit the head sits on now (`git merge-tree`: the merge a rebase makes, with conflict markers where git cannot merge), and lists where the head is not that result, where git carried a change over among other lines than it passed with, and which changes of the patch its result does not hold",
    "An item without a `reviewedDiff` passed no round: do not run it",
    "A first line that names a tree, then `changed`, `carried` and `dropped` lines: put every line into the brief's slot for them, as printed.\n",
    "`cannot compare:` (exit 2): leave the slot out, and the reviewer reads the whole diff, as it does without this script",
    "when the head is git's own result throughout, with every change among the lines it passed with,", "when git is older than 2.40",
    // A sentence of its own, that names the edit and fits a log line: the count of parts, or why the whole diff is read.
    "\n\nThe `log` line of the edit that starts the round (\"When\") says what the script answered, which nothing else in the hub folder keeps: the number of parts its first line names (\"N1 review round 2 reads 3 parts after the rebase\"), or its reason for none (\"N1 review round 2 reads the whole diff: no rebase came between\").\n\n",
    // A round started again after a resume has no list in the log: only the number of its parts is there.
    "Run it again for a round you start again, and never write or shorten a list yourself: a part that is not in the list is a part no reviewer reads"])
    assert.ok(section.includes(said), `After a rebase: ${said}`);
  const brief = rules.slice(rules.indexOf("\n## Brief\n"), rules.indexOf("\n## After the verdict\n"));
  const slot = brief.split("\n").find(l => l.startsWith("<After a rebase, when `rebasedelta.cjs` printed a list"));
  assert.ok(slot, "a line of its own in the brief");
  // A dropped part names lines of the previous head, so the slot does not call the parts the head's.
  assert.ok(slot.includes("Since the patch that round passed, these parts are the ones to read, and no other: <every line it printed>."), slot);
  assert.ok(slot.includes("read these parts as reviewer.md, \"A later round\", says for each kind, and what it names for them, in place of the whole diff and the changed files"), slot);
  assert.ok(slot.length < 600);
  // The brief's own line for a later round stands before the slot, in both channels.
  const stable = asPreview("references/review.md"); // Stable's file, with what an experiment of the profile adds to the preview's
  const round = l => l.startsWith("<Round 2 or later: previous blocking findings");
  assert.ok(brief.split("\n").findIndex(round) >= 0 && brief.split("\n").findIndex(round) < brief.split("\n").indexOf(slot));
  assert.ok(stable === rules, "Stable's hub has the same rule");
});

test("Stable ships the same script and names it in the same two rule files, and the worker protocol names it nowhere", () => {
  for (const file of ["scripts/rebasedelta.cjs", "references/review.md", "references/reviewer.md"]) assert.ok(asPreview(file) === read("canary/skills/hub", file), `${file}: one text for both`);
  for (const file of ["review.md", "reviewer.md"]) assert.match(read("skills/hub/references", file), /rebasedelta|After a rebase the brief may list/, file);
  // protocolhash.cjs hashes parts of these three: the script is the hub's and its list the reviewer's, so a live worker is told nothing of it.
  for (const file of ["worker-spec.md", "walkthrough.md", "claude-app.md"]) assert.ok(!read("skills/hub/references", file).includes("rebasedelta"), `${file} does not name it`);
});
