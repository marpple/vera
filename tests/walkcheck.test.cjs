"use strict";
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const WALKCHECK = path.join(__dirname, "..", "skills", "hub", "templates", "walkcheck.cjs");
const CANARY = path.join(__dirname, "..", "canary", "skills", "hub", "templates", "walkcheck.cjs");
// Ignore the machine's git config (signing, hooks, default branch) so the run is the same locally and on CI.
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" });

// An "origin" with one commit on main, and a clone with one feature commit that changes app.js and adds lib.js.
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "walkcheck-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const origin = path.join(root, "origin"), wt = path.join(root, "wt");
  fs.mkdirSync(origin);
  git(origin, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(origin, "app.js"), "const a = 1;\nmodule.exports = a;\n");
  git(origin, "add", ".");
  git(origin, "commit", "-qm", "base");
  git(root, "clone", "-q", origin, wt);
  fs.writeFileSync(path.join(wt, "app.js"), "const a = 2;\nconst b = a + 1;\nmodule.exports = b;\n");
  fs.writeFileSync(path.join(wt, "lib.js"), "exports.x = 1;\n");
  git(wt, "add", ".");
  git(wt, "commit", "-qm", "feature");
  const head = git(wt, "rev-parse", "--short", "HEAD").trim();
  const data = {
    item: "S9", round: 1, title: "t", head, base: "main", kind: "behaviour",
    purpose: { spec: [{ id: "C1", title: "x", text: "x" }] },
    map: { layers: ["code"], nodes: [{ id: "app", label: "app", layer: "code", file: "app.js", state: "changed" },
      { id: "lib", label: "lib", layer: "code", file: "lib.js", state: "new" }], links: [{ from: "app", to: "lib", label: "uses" }] },
    flow: [{ title: "adds one", file: "app.js", line: 2, code: "const b = a + 1;\nmodule.exports = b;" }],
    guide: [{ title: "t", text: "x", parts: [{ file: "app.js", from: 1, to: 3 }] }],
    files: [{ path: "app.js", added: 3, removed: 2 }, { path: "lib.js", added: 1, removed: 0 }],
  };
  return { root, wt, data };
}

function walkcheck({ root, wt, script = WALKCHECK, left = [] }, data, base = "origin/main", conf = {}) {
  const file = path.join(root, "walks", "S9-w1.js");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "window.HUB_WALK = " + JSON.stringify(data) + ";\n");
  const r = spawnSync(process.execPath, [script, file, wt, base, ...left.flatMap(f => ["--left", f])], { env: { ...env, ...conf }, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr, diff: path.join(root, "walks", "S9-w1.diff.js") };
}

test("each walkcheck test removes its temp folder", async t => {
  let root;
  await t.test("fixture", st => { root = setup(st).root; });
  assert.strictEqual(fs.existsSync(root), false);
});

test("walkcheck prints ok and writes the diff file when the walkthrough matches the head", t => {
  const s = setup(t);
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.out, "ok\n");
  assert.strictEqual(r.code, 0);
  const diff = fs.readFileSync(r.diff, "utf8");
  assert.match(diff, /^window\.HUB_DIFF = /);
  assert.deepStrictEqual(JSON.parse(diff.slice(18).replace(/;\n$/, "")).files.map(f => f.path), ["app.js", "lib.js"]);
});

test("walkcheck fails when a flow excerpt differs from the file at that line", t => {
  const s = setup(t);
  s.data.flow[0].code = "const b = a + 2;\nmodule.exports = b;";
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /flow: app\.js:2 — the excerpt says "const b = a \+ 2;"/);
  assert.ok(!fs.existsSync(r.diff));
});

test("walkcheck fails when files omits a changed file", t => {
  const s = setup(t);
  s.data.files.pop();
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /files: lib\.js changed \(\+1 −0\) but is not listed/);
});

test("walkcheck fails when a map link names a node id that does not exist", t => {
  const s = setup(t);
  s.data.map.links.push({ from: "app", to: "ghost", label: "x" });
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /map: link app → ghost names "ghost", which is not a node id/);
});

test("walkcheck fails when the worktree has uncommitted changes", t => {
  const s = setup(t);
  fs.appendFileSync(path.join(s.wt, "lib.js"), "exports.y = 2;\n");
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /the worktree has uncommitted changes/);
});

// A check that could not run is not a problem in the walkthrough: one "cannot check:" line, exit 2, no stack trace, no diff file.
function assertCannotCheck(r, reason) {
  assert.strictEqual(r.code, 2);
  assert.match(r.out, /^cannot check: [^\n]+\n$/);
  assert.match(r.out, reason);
  assert.ok(!/node:|^\s+at /m.test(r.out + r.err), `no stack trace: ${r.err}`);
  assert.strictEqual(r.err, "");
  assert.ok(!fs.existsSync(r.diff));
}

test("walkcheck says it cannot check when the base ref does not exist", t => {
  const s = setup(t);
  const r = walkcheck(s, s.data, "origin/nope");
  assertCannotCheck(r, /origin\/nope/);
});

test("walkcheck says it cannot check when the worktree path is not a git repo", t => {
  const s = setup(t);
  const plain = path.join(s.root, "plain");
  fs.mkdirSync(plain);
  const r = walkcheck({ ...s, wt: plain }, s.data);
  assertCannotCheck(r, /plain/);
});

test("walkcheck says it cannot check when the worktree path does not exist", t => {
  const s = setup(t);
  const gone = path.join(s.root, "gone");
  const r = walkcheck({ ...s, wt: gone }, s.data);
  assertCannotCheck(r, /gone/);
});

test("walkcheck says it cannot check when the data file does not exist", t => {
  const s = setup(t);
  const missing = path.join(s.root, "walks", "nope.js");
  const r = spawnSync(process.execPath, [WALKCHECK, missing, s.wt, "origin/main"], { env, encoding: "utf8" });
  assertCannotCheck({ code: r.status, out: r.stdout, err: r.stderr, diff: path.join(s.root, "walks", "nope.diff.js") }, /nope\.js/);
});

test("walkcheck says it cannot check when the arguments are missing", t => {
  const s = setup(t);
  const r = spawnSync(process.execPath, [WALKCHECK, path.join(s.root, "walks", "S9-w1.js")], { env, encoding: "utf8" });
  assertCannotCheck({ code: r.status, out: r.stdout, err: r.stderr, diff: path.join(s.root, "walks", "S9-w1.diff.js") }, /^cannot check: usage: walkcheck\.cjs <data\.js> <worktree> origin\/<base> \[--left <untracked path>\]\.\.\.\n$/);
});

test("walkcheck says it cannot check when the path is a bare repo, not a work tree", t => {
  const s = setup(t);
  const bare = path.join(s.root, "bare.git");
  git(s.root, "clone", "-q", "--bare", path.join(s.root, "origin"), bare);
  const r = walkcheck({ ...s, wt: bare }, s.data);
  assertCannotCheck(r, /bare\.git is not a git work tree/);
});

test("walkcheck says it cannot check when the path is inside .git, not a work tree", t => {
  const s = setup(t);
  const r = walkcheck({ ...s, wt: path.join(s.wt, ".git") }, s.data);
  assertCannotCheck(r, /\.git is not a git work tree/);
});

test("walkcheck says it cannot check when the base ref shares no history with the head", t => {
  const s = setup(t);
  const empty = git(s.wt, "hash-object", "-t", "tree", os.devNull).trim();
  const unrelated = git(s.wt, "commit-tree", empty, "-m", "unrelated").trim();
  git(s.wt, "update-ref", "refs/remotes/origin/unrelated", unrelated);
  const r = walkcheck(s, s.data, "origin/unrelated");
  assertCannotCheck(r, /git diff failed/);
});

test("walkcheck still reports a flow file that does not exist at the head as a problem", t => {
  const s = setup(t);
  s.data.flow[0].file = "ghost.js";
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /flow: ghost\.js:2 — the file does not exist at the head/);
  assert.ok(!/cannot check/.test(r.out));
  assert.ok(!fs.existsSync(r.diff));
});

// An entry that is not an object (null, an array, a string, a number) in a list of records is a problem in the
// walkthrough, named by where it is: exit 1 with one line each, never a stack trace. The page reads fields off each
// entry, so one such entry would leave its step blank.
test("walkcheck reports a list entry that is not an object as a problem, not a crash", t => {
  const s = setup(t);
  s.data.files.push(null);
  s.data.map.nodes.push(null);
  s.data.map.links.push("app");
  s.data.flow.push(7);
  s.data.edges = [null, { name: "empty", steps: [null] }];
  s.data.tests = [[]];
  s.data.changes = [null];
  s.data.purpose.notHere = [null];
  s.data.design = [null];
  s.data.data = [null];
  s.data.injections = [null];
  s.data.risks = [null];
  s.data.qa = [null];
  s.data.review = [{ round: 1, findings: [null] }, null];
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1, r.err);
  assert.strictEqual(r.err, "");
  const lines = r.out.split("\n");
  for (const where of ["files[2]", "map.nodes[2]", "map.links[1]", "flow[1]", "edges[0]", "edges[1].steps[0]", "tests[0]", "changes[0]",
    "purpose.notHere[0]", "design[0]", "data[0]", "injections[0]", "risks[0]", "qa[0]", "review[0].findings[0]", "review[1]"])
    assert.ok(lines.includes(`${where}: not an object`), `reports ${where}:\n${r.out}`);
  assert.ok(!fs.existsSync(r.diff));
});

test("walkcheck counts only objects as spec lines", t => {
  const s = setup(t);
  s.data.purpose.spec = [null];
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1, r.err);
  const lines = r.out.split("\n");
  assert.ok(lines.includes("purpose.spec[0]: not an object"), r.out);
  assert.ok(lines.includes("missing field: purpose.spec"), r.out);
});

test("walkcheck checks the spec entries of a docs walkthrough too, though it needs none", t => {
  const s = setup(t);
  s.data.kind = "docs";
  s.data.purpose.spec = [null];
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1, r.err);
  const lines = r.out.split("\n");
  assert.ok(lines.includes("purpose.spec[0]: not an object"), r.out);
  assert.ok(!lines.includes("missing field: purpose.spec"), r.out);
});

// `git show HEAD:<folder>` succeeds and prints the folder's listing, so an excerpt quoting a file name from it once passed.
test("walkcheck fails when a file:line names a folder", t => {
  const s = setup(t);
  fs.mkdirSync(path.join(s.wt, "src"));
  fs.writeFileSync(path.join(s.wt, "src", "x.js"), "exports.y = 1;\n");
  git(s.wt, "add", ".");
  git(s.wt, "commit", "-qm", "a folder");
  s.data.head = git(s.wt, "rev-parse", "--short", "HEAD").trim();
  s.data.files.push({ path: "src/x.js", added: 1, removed: 0 });
  assert.strictEqual(git(s.wt, "show", "HEAD:src").split("\n")[2], "x.js", "the fixture: line 3 of the folder listing is the file name");
  s.data.flow.push({ title: "a folder", file: "src", line: 3, code: "x.js" });
  const r = walkcheck(s, s.data);
  assert.strictEqual(r.code, 1, r.out + r.err);
  assert.match(r.out, /flow: src/);
});

// The user's git configuration changes what git prints, never what walkcheck answers. The settings come from a global
// config file of the test's own, as a user's would.
function withConfig(root, settings) {
  const file = path.join(root, `config-${settings.map(([k, v]) => `${k}-${v}`).join("-").replace(/[^A-Za-z0-9.-]/g, "_").slice(-100)}`);
  for (const [key, value] of settings) git(root, "config", "--file", file, key, value);
  return { GIT_CONFIG_GLOBAL: file };
}
const HINT = "A worker commits an untracked file, deletes a scratch file of its own that no refused rm left over, or tells the hub, and passes none on its own: the hub alone names one (--left <path>), if a refused rm left it over or the developer said that it stays";
const dirty = (...files) => `the worktree has uncommitted changes: commit them or leave them out, then write the walkthrough again: ${files.join(", ")}${files.some(f => f.endsWith(" (untracked)")) ? `. ${HINT}` : ""}\n`;
const diffFiles = file => JSON.parse(fs.readFileSync(file, "utf8").slice(18).replace(/;\n$/, "")).files;

// setup, and a submodule "mod" that the feature commit moves from its first commit to its second, beside files whose diff
// each setting below changes.
function setupWide(t) {
  const s = setup(t), { root, wt, data } = s, src = path.join(root, "src"), mod = path.join(wt, "mod");
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true }); fs.writeFileSync(path.join(wt, f), text); };
  const lines = (...changed) => Array.from({ length: 40 }, (_, i) => (changed.includes(i) ? "changed" : i % 4 === 3 ? "" : `line ${i}`)).join("\n") + "\n";
  const block = n => `begin\n  ${n}\nend\n\n`;
  git(root, "init", "-q", "-b", "main", src);
  for (const n of ["one", "two"]) { fs.writeFileSync(path.join(src, "f"), n); git(src, "add", "."); git(src, "commit", "-qm", `lib ${n}`); }
  git(wt, "reset", "-q", "--hard", "origin/main");
  git(wt, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", src, "mod");
  git(mod, "checkout", "-q", "HEAD~1");
  put("blocks.txt", block("a") + block("b")); put("dir/order.txt", "a\nb\nc\na\nb\nb\na\n"); put("lines.txt", lines());
  git(wt, "add", "."); git(wt, "commit", "-qm", "base with a submodule");
  git(wt, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(mod, "checkout", "-q", "main");
  put("app.js", "const a = 2;\nconst b = a + 1;\nmodule.exports = b;\n"); put("lib.js", "exports.x = 1;\n");
  put("blocks.txt", block("a") + block("c") + block("b")); put("dir/order.txt", "c\nb\na\nb\na\nc\n"); put("lines.txt", lines(12, 24));
  git(wt, "add", "."); git(wt, "commit", "-qm", "feature");
  data.head = git(wt, "rev-parse", "--short", "HEAD").trim();
  data.files = git(wt, "diff", "--numstat", "--no-renames", "origin/main...HEAD").trim().split("\n")
    .map(l => { const [added, removed, p] = l.split("\t"); return { path: p, added: Number(added), removed: Number(removed) }; });
  return { ...s, mod };
}

test("walkcheck finds a new file that was not committed under status.showUntrackedFiles=no", t => {
  const s = setup(t);
  fs.writeFileSync(path.join(s.wt, "forgotten.js"), "exports.z = 1;\n");
  const conf = withConfig(s.root, [["status.showUntrackedFiles", "no"]]);
  assert.strictEqual(git(s.wt, "status", "--porcelain"), "?? forgotten.js\n", "the fixture: one new file");
  const r = walkcheck(s, s.data, "origin/main", conf);
  assert.deepStrictEqual([r.code, r.out], [1, dirty("forgotten.js (untracked)")]);
  assert.ok(!fs.existsSync(r.diff));
});

test("walkcheck finds a new file inside a submodule under status.showUntrackedFiles=no", t => {
  const s = setupWide(t);
  fs.writeFileSync(path.join(s.mod, "forgotten"), "x\n");
  for (const conf of [{}, withConfig(s.root, [["status.showUntrackedFiles", "no"]])]) {
    const r = walkcheck(s, s.data, "origin/main", conf);
    assert.deepStrictEqual([r.code, r.out], [1, dirty("mod")]);
  }
});

for (const format of ["log", "diff"]) test(`walkcheck shows a submodule's change under its own path under diff.submodule=${format}`, t => {
  const s = setupWide(t);
  const r = walkcheck(s, s.data, "origin/main", withConfig(s.root, [["diff.submodule", format]]));
  assert.strictEqual(r.out, "ok\n");
  const files = diffFiles(r.diff), [from, to] = ["HEAD~1", "HEAD"].map(c => git(s.mod, "rev-parse", c).trim());
  assert.deepStrictEqual(files.map(f => f.path), s.data.files.map(f => f.path));
  assert.deepStrictEqual(files.find(f => f.path === "mod").lines, ["@@ -1 +1 @@", `-Subproject commit ${from}`, `+Subproject commit ${to}`]);
  assert.deepStrictEqual(files[files.findIndex(f => f.path === "mod") - 1], { path: "lines.txt",
    lines: git(s.wt, "diff", "origin/main...HEAD", "--", "lines.txt").replace(/\n$/, "").split("\n").slice(4) }, "the file before it holds only its own lines");
});

test("walkcheck prints and writes the same whatever git setting changes a diff", async t => {
  const s = setupWide(t);
  const order = path.join(s.root, "order"), attributes = path.join(s.root, "attributes");
  fs.writeFileSync(order, "mod\nlines.txt\n");
  fs.writeFileSync(attributes, "*.txt -diff\n");
  const answer = (conf, wt = s.wt) => {
    fs.rmSync(path.join(s.root, "walks"), { recursive: true, force: true }); // the diff file of the run before
    const r = walkcheck({ ...s, wt }, s.data, "origin/main", conf);
    return { out: r.out, code: r.code, files: fs.existsSync(r.diff) ? diffFiles(r.diff) : null };
  };
  const plain = answer({});
  assert.strictEqual(plain.out, "ok\n");
  assert.deepStrictEqual(plain.files.map(f => f.path), s.data.files.map(f => f.path));
  for (const [key, value, wt] of [["diff.orderFile", order], ["diff.ignoreSubmodules", "all"], ["submodule.mod.ignore", "all"], ["diff.relative", "true", path.join(s.wt, "dir")],
    ["diff.algorithm", "histogram"], ["diff.context", "0"], ["diff.interHunkContext", "9"], ["diff.indentHeuristic", "false"], ["diff.suppressBlankEmpty", "true"],
    ["core.attributesFile", attributes], ["core.bigFileThreshold", "1"]])
    await t.test(`${key}=${path.basename(value)}`, () => assert.deepStrictEqual(answer(withConfig(s.root, [[key, value]]), wt), plain));
});

test("walkcheck finds a submodule that moved and was not committed, whatever the user's git ignores", async t => {
  const s = setupWide(t);
  git(s.mod, "checkout", "-q", "HEAD~1");
  for (const key of ["diff.ignoreSubmodules", "submodule.mod.ignore"]) await t.test(key, () => {
    const r = walkcheck(s, s.data, "origin/main", withConfig(s.root, [[key, "all"]]));
    assert.deepStrictEqual([r.code, r.out], [1, dirty("mod")]);
  });
});

// What the repo's own .gitmodules says holds for everyone who has the repo: files a build leaves in the submodule are no
// uncommitted change there, with a setting of the user's or without.
test("walkcheck keeps to the ignore setting of the repo's own .gitmodules", t => {
  const s = setupWide(t);
  git(s.wt, "config", "--file", ".gitmodules", "submodule.mod.ignore", "untracked");
  git(s.wt, "commit", "-qam", "ignore what a build leaves in mod");
  s.data.head = git(s.wt, "rev-parse", "--short", "HEAD").trim();
  s.data.files.push({ path: ".gitmodules", added: 1, removed: 0 });
  fs.writeFileSync(path.join(s.mod, "built"), "x\n");
  for (const settings of [[], [["submodule.mod.ignore", "none"]], [["submodule.mod.ignore", "untracked"]], [["diff.ignoreSubmodules", "none"]], [["status.showUntrackedFiles", "all"]]])
    for (const wt of [s.wt, path.join(s.wt, "dir")])
      assert.strictEqual(walkcheck({ ...s, wt }, s.data, "origin/main", settings.length ? withConfig(s.root, settings) : {}).out, "ok\n", `${JSON.stringify(settings)} in ${path.basename(wt)}`);
});

// The changed-lines hash counts a submodule's move whatever .gitmodules says, so the page shows it too.
test("walkcheck wants a submodule's committed move listed although the repo's .gitmodules ignores it", t => {
  const s = setupWide(t);
  git(s.wt, "config", "--file", ".gitmodules", "submodule.mod.ignore", "all");
  git(s.wt, "commit", "-qam", "ignore mod");
  s.data.head = git(s.wt, "rev-parse", "--short", "HEAD").trim();
  s.data.files.push({ path: ".gitmodules", added: 1, removed: 0 });
  const listed = walkcheck(s, s.data);
  assert.strictEqual(listed.out, "ok\n");
  assert.ok(diffFiles(listed.diff).some(f => f.path === "mod"));
  s.data.files = s.data.files.filter(f => f.path !== "mod");
  assert.strictEqual(walkcheck(s, s.data).out, "files: mod changed (+1 −1) but is not listed\n");
});

// The worker writes `files` from the command the template names, under the same git settings.
test("the command that the walkthrough template gives the worker counts as walkcheck does", t => {
  const text = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "references", "walkthrough.md"), "utf8");
  const [, command] = text.match(/files: \[ \/\* one row per line of `(git diff [^`]+)`/);
  const s = setupWide(t), conf = withConfig(s.root, [["diff.algorithm", "histogram"], ["diff.ignoreSubmodules", "all"]]);
  const rows = execFileSync("git", command.replace("<base>", "main").split(" ").slice(1), { cwd: s.wt, env: { ...env, ...conf }, encoding: "utf8" }).trim().split("\n").map(l => l.split("\t"));
  s.data.files = rows.map(([a, r, p]) => ({ path: p, added: Number(a), removed: Number(r) }));
  assert.strictEqual(walkcheck(s, s.data, "origin/main", conf).out, "ok\n");
});

// git quotes a name with a quote, a backslash or a tab in what it prints, and a patch may hold any text. `files` lists each
// file by its name on disk, and the diff file gives each file its own lines under that name.
const added = (name, line = "x") => ({ name, line, diff: { path: name, lines: ["@@ -0,0 +1 @@", `+${line}`] } });
const ODD = [
  ["a name with a quote", [added('a"b.txt')]], ["a name with a backslash", [added("a\\b.txt")]], ["a name with a tab", [added("a\tb.txt")]],
  ["a last name that ends in a space", [added("z ")]], ["a name that ends in a space before another", [added("m "), added("z")]],
  ["CR-only line ends before a line that starts as a header", [added("cr.txt", "x\rdiff --git a/q b/q\ry")]],
  ["U+2028 before text that starts as a header", [added("ls.txt", "x\u2028diff --git a/q b/q")]], ["Hangul and an inner space", [added("가 나.txt")]],
];
function setupOdd(t, script, files) {
  const s = { ...setup(t), script };
  for (const f of files) fs.writeFileSync(path.join(s.wt, f.name), f.line + "\n");
  git(s.wt, "add", "."); git(s.wt, "commit", "-qm", "odd files");
  s.data.head = git(s.wt, "rev-parse", "--short", "HEAD").trim();
  s.data.files.push(...files.map(f => ({ path: f.name, added: 1, removed: 0 })));
  return s;
}
for (const [channel, script] of [["Stable", WALKCHECK], ["Canary", CANARY]]) {
  for (const [what, files] of ODD) test(`${channel}: walkcheck takes a file by its name on disk and shows all its lines: ${what}`, t => {
    const s = setupOdd(t, script, files), r = walkcheck(s, s.data);
    assert.strictEqual(r.out, "ok\n");
    assert.deepStrictEqual(diffFiles(r.diff).filter(f => !["app.js", "lib.js"].includes(f.path)), files.map(f => f.diff));
  });

  test(`${channel}: walkcheck refuses a name as git quotes it`, t => {
    const s = setupOdd(t, script, [added('a"b.txt')]);
    s.data.files[2].path = '"a\\"b.txt"';
    assert.strictEqual(walkcheck(s, s.data).out, 'files: a"b.txt changed (+1 −0) but is not listed\nfiles: "a\\"b.txt" is listed but did not change\n');
  });

  test(`${channel}: walkcheck tells an empty file that was added or deleted from a change of the mode and from a binary file`, t => {
    const s = { ...setup(t), script }, put = (f, v) => fs.writeFileSync(path.join(s.wt, f), v), commit = m => { git(s.wt, "add", "-A"); git(s.wt, "commit", "-qm", m); };
    git(s.wt, "reset", "-q", "--hard", "origin/main");
    put("gone.txt", ""); put("run.sh", "echo\n"); put("bare.sh", ""); commit("base"); git(s.wt, "update-ref", "refs/remotes/origin/main", "HEAD");
    fs.rmSync(path.join(s.wt, "gone.txt")); put("new.txt", ""); put("pic.bin", Buffer.from([0, 1, 2])); for (const f of ["run.sh", "bare.sh"]) fs.chmodSync(path.join(s.wt, f), 0o755); commit("feature");
    const notes = { "bare.sh": "mode", "gone.txt": "deleted", "new.txt": "added", "pic.bin": "binary", "run.sh": "mode" };
    Object.assign(s.data, { head: git(s.wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", map: {}, flow: [], guide: [], files: Object.keys(notes).map(p => ({ path: p, added: 0, removed: 0 })) });
    const r = walkcheck(s, s.data);
    assert.strictEqual(r.out, "ok\n");
    assert.deepStrictEqual(Object.fromEntries(diffFiles(r.diff).map(f => [f.path, f.note])), notes);
  });

  // git shows a file that became a link as two patches, the file removed and the link added, and counts it in one row.
  test(`${channel}: walkcheck shows a file that became a link, and the file after it, each under its own name`, t => {
    const s = { ...setup(t), script };
    fs.rmSync(path.join(s.wt, "app.js")); fs.symlinkSync("lib.js", path.join(s.wt, "app.js"));
    git(s.wt, "add", "."); git(s.wt, "commit", "-qm", "a link");
    Object.assign(s.data, { head: git(s.wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", flow: [], guide: [], files: [{ path: "app.js", added: 1, removed: 2 }, { path: "lib.js", added: 1, removed: 0 }] });
    const r = walkcheck(s, s.data);
    assert.strictEqual(r.out, "ok\n");
    assert.deepStrictEqual(diffFiles(r.diff).map(f => [f.path, f.lines.filter(l => l.startsWith("@@"))]), [["app.js", ["@@ -1,2 +0,0 @@", "@@ -0,0 +1 @@"]], ["lib.js", ["@@ -0,0 +1 @@"]]]);
  });

  test(`${channel}: walkcheck says on which side of a change to or from a link a binary file is`, t => {
    const s = { ...setup(t), script }, at = f => path.join(s.wt, f), link = f => { fs.rmSync(at(f), { force: true }); fs.symlinkSync("lib.js", at(f)); }, put = (f, v) => { fs.rmSync(at(f), { force: true }); fs.writeFileSync(at(f), v); };
    const commit = m => { git(s.wt, "add", "-A"); git(s.wt, "commit", "-qm", m); }, bin = Buffer.from([0, 1, 2]), end = "\\ No newline at end of file";
    git(s.wt, "reset", "-q", "--hard", "origin/main");
    put("from", bin); link("text"); link("to"); commit("base"); git(s.wt, "update-ref", "refs/remotes/origin/main", "HEAD");
    link("from"); put("text", "new\n"); put("to", bin); commit("feature");
    Object.assign(s.data, { head: git(s.wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", map: {}, flow: [], guide: [], files: [{ path: "from", added: 0, removed: 0 }, { path: "text", added: 1, removed: 1 }, { path: "to", added: 0, removed: 0 }] });
    const r = walkcheck(s, s.data);
    assert.strictEqual(r.out, "ok\n");
    assert.deepStrictEqual(diffFiles(r.diff), [
      { path: "from", note: "wasBinary", lines: ["@@ -0,0 +1 @@", "+lib.js", end] },
      { path: "text", lines: ["@@ -1 +0,0 @@", "-lib.js", end, "@@ -0,0 +1 @@", "+new"] },
      { path: "to", note: "nowBinary", lines: ["@@ -1 +0,0 @@", "-lib.js", end] }]);
  });

  // Such a patch has no line of its own when the file on that side is empty: the entry held the link's line alone, as for a link that was deleted or added.
  test(`${channel}: walkcheck says on which side of a change to or from a link an empty file is`, t => {
    const s = { ...setup(t), script }, at = f => path.join(s.wt, f), link = f => { fs.rmSync(at(f), { force: true }); fs.symlinkSync("lib.js", at(f)); }, put = (f, v) => { fs.rmSync(at(f), { force: true }); fs.writeFileSync(at(f), v); };
    const commit = m => { git(s.wt, "add", "-A"); git(s.wt, "commit", "-qm", m); }, end = "\\ No newline at end of file";
    git(s.wt, "reset", "-q", "--hard", "origin/main");
    put("from", ""); link("gone"); link("to"); commit("base"); git(s.wt, "update-ref", "refs/remotes/origin/main", "HEAD");
    link("from"); fs.rmSync(at("gone")); link("new"); put("to", ""); commit("feature");
    Object.assign(s.data, { head: git(s.wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", map: {}, flow: [], guide: [], files: [{ path: "from", added: 1, removed: 0 }, { path: "gone", added: 0, removed: 1 }, { path: "new", added: 1, removed: 0 }, { path: "to", added: 0, removed: 1 }] });
    const r = walkcheck(s, s.data);
    assert.strictEqual(r.out, "ok\n");
    assert.deepStrictEqual(diffFiles(r.diff), [
      { path: "from", note: "wasEmpty", lines: ["@@ -0,0 +1 @@", "+lib.js", end] },
      { path: "gone", lines: ["@@ -1 +0,0 @@", "-lib.js", end] },
      { path: "new", lines: ["@@ -0,0 +1 @@", "+lib.js", end] },
      { path: "to", note: "nowEmpty", lines: ["@@ -1 +0,0 @@", "-lib.js", end] }]);
  });

  // git writes a file that was emptied with the hunk of one that was deleted, and an empty one that got its first lines as one that was added: only the header tells them apart.
  test(`${channel}: walkcheck tells a file that was emptied, or was empty before, from one that was deleted or added`, t => {
    const s = { ...setup(t), script }, put = (f, v) => fs.writeFileSync(path.join(s.wt, f), v), commit = m => { git(s.wt, "add", "-A"); git(s.wt, "commit", "-qm", m); };
    git(s.wt, "reset", "-q", "--hard", "origin/main");
    // git writes the line above a hunk after its counts, and that line can hold such a hunk itself.
    const quotes = n => `${"the hunk of an emptied file: @@ -1 +0,0 @@"}\n1\n2\n3\n4\n5\n${n}\n7\n8\n9\n`;
    put("quotes", quotes(6)); put("cut", "a\nb\n"); put("emptied", "a\n"); put("filled", ""); put("gone", "a\n"); put("mode", "a\n"); commit("base"); git(s.wt, "update-ref", "refs/remotes/origin/main", "HEAD");
    put("quotes", quotes("six")); put("cut", "b\n"); put("emptied", ""); put("filled", "a\n"); fs.rmSync(path.join(s.wt, "gone")); put("mode", ""); fs.chmodSync(path.join(s.wt, "mode"), 0o755); put("new", "a\n"); commit("feature");
    const files = [["cut", 0, 1], ["emptied", 0, 1], ["filled", 1, 0], ["gone", 0, 1], ["mode", 0, 1], ["new", 1, 0], ["quotes", 1, 1]].map(([path, added, removed]) => ({ path, added, removed }));
    Object.assign(s.data, { head: git(s.wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", map: {}, flow: [], guide: [], files });
    // The hunk of an emptied file is known by its counts, so the number of lines around a change is never git's setting, nor its variable: with none, a line cut from the top has that hunk too.
    git(s.wt, "config", "diff.context", "0");
    const r = walkcheck(s, s.data, "origin/main", { GIT_DIFF_OPTS: "-u0" });
    assert.strictEqual(r.out, "ok\n");
    assert.deepStrictEqual(diffFiles(r.diff), [
      { path: "cut", lines: ["@@ -1,2 +1 @@", "-a", " b"] },
      { path: "emptied", note: "nowEmpty", lines: ["@@ -1 +0,0 @@", "-a"] },
      { path: "filled", note: "wasEmpty", lines: ["@@ -0,0 +1 @@", "+a"] },
      { path: "gone", lines: ["@@ -1 +0,0 @@", "-a"] },
      { path: "mode", note: "nowEmpty", lines: ["@@ -1 +0,0 @@", "-a"] },
      { path: "new", lines: ["@@ -0,0 +1 @@", "+a"] },
      { path: "quotes", lines: ["@@ -4,7 +4,7 @@ the hunk of an emptied file: @@ -1 +0,0 @@", " 3", " 4", " 5", "-6", "+six", " 7", " 8", " 9"] }]);
  });

  test(`${channel}: walkcheck counts the lines of a file that became a link together with the link's`, t => {
    const s = { ...setup(t), script };
    git(s.wt, "reset", "-q", "--hard", "origin/main");
    fs.writeFileSync(path.join(s.wt, "app.js"), "x\n".repeat(798)); git(s.wt, "commit", "-qam", "base"); git(s.wt, "update-ref", "refs/remotes/origin/main", "HEAD");
    fs.rmSync(path.join(s.wt, "app.js")); fs.symlinkSync("lib.js", path.join(s.wt, "app.js")); git(s.wt, "commit", "-qam", "a link");
    Object.assign(s.data, { head: git(s.wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", map: {}, flow: [], guide: [], files: [{ path: "app.js", added: 1, removed: 798 }] });
    const r = walkcheck(s, s.data);
    assert.strictEqual(r.out, "ok\n");
    // 798 lines and their hunk header are 799; the link adds a header, a line and git's note that no line feed ends it.
    assert.deepStrictEqual(diffFiles(r.diff), [{ path: "app.js", omitted: 802 }]);
  });

  test(`${channel}: walkcheck says it cannot check when git's patches and its counts name different files`, t => {
    const s = { ...setup(t), script }, bin = path.join(s.root, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\nPATH="$REAL_PATH" git "$@" || exit\ncase " $* " in *" --unified=3 "*) echo "diff --git a/ghost b/ghost";; esac\n`, { mode: 0o755 });
    assertCannotCheck(walkcheck(s, s.data, "origin/main", { PATH: bin + path.delimiter + env.PATH, REAL_PATH: env.PATH }), /3 files in the patch and 2 in the counts/);
  });
}

// #908: a refused rm leaves a file that the worker may neither delete nor commit. The hub names it, and nothing else passes. #922: the refusal
// says who names it, since a worker took the option from its words.
for (const [channel, script] of [["Stable", WALKCHECK], ["Canary", CANARY]]) {
  test(`${channel}: walkcheck passes an untracked file that is named with --left, and refuses and names every other uncommitted change`, t => {
    const s = { ...setupWide(t), script }, put = f => { fs.mkdirSync(path.dirname(path.join(s.wt, f)), { recursive: true }); fs.writeFileSync(path.join(s.wt, f), "x\n"); };
    const says = (...left) => { const r = walkcheck({ ...s, left }, s.data); return [r.code, r.out]; }, u = f => `${f} (untracked)`;
    put("tmp/probe.txt"); put("tmp/it's \"left\" 메모.txt");
    const odd = "tmp/it's \"left\" 메모.txt", both = ["tmp/probe.txt", odd];
    assert.deepStrictEqual(says(), [1, dirty(u(JSON.stringify(odd)), u("tmp/probe.txt"))]);
    assert.deepStrictEqual(says("tmp/probe.txt"), [1, dirty(u(JSON.stringify(odd)))], "one is named, and the other is not");
    for (const near of ["tmp", "tmp/", ".", "tmp/*", "probe.txt", "TMP/probe.txt"]) assert.deepStrictEqual(says(odd, near), [1, dirty(u("tmp/probe.txt"))], near);
    assert.deepStrictEqual(says(...both), [0, "ok\n"]);
    assert.deepStrictEqual(walkcheck({ ...s, wt: path.join(s.wt, "dir"), left: both }, s.data).out, "ok\n", "the path is the one from the top of the worktree");
    // git lists a repo inside the worktree as one entry, and never what is in it.
    git(s.root, "init", "-q", path.join(s.wt, "clone")); put("clone/a.js");
    assert.deepStrictEqual(says(...both, "clone"), [1, dirty(u("clone/"))]);
    assert.deepStrictEqual(says(...both, "clone/"), [0, "ok\n"]);
    // What git tracks is never left over: changed, staged, renamed, deleted, or a submodule's.
    fs.appendFileSync(path.join(s.wt, "app.js"), "x\n");
    both.push("clone/");
    assert.deepStrictEqual(says(...both, "app.js"), [1, dirty("app.js")]);
    git(s.wt, "checkout", "-q", "app.js"); put("staged.js"); git(s.wt, "add", "staged.js"); git(s.wt, "mv", "lines.txt", "?? tmp");
    assert.deepStrictEqual(says(...both, "staged.js", "lines.txt", "?? tmp", "tmp"), [1, dirty('"?? tmp"', "lines.txt", "staged.js")]);
    git(s.wt, "reset", "-q", "--hard"); fs.rmSync(path.join(s.wt, "lib.js")); fs.writeFileSync(path.join(s.mod, "new"), "x\n");
    assert.deepStrictEqual(says(...both, "lib.js", "mod", "mod/new"), [1, dirty("lib.js", "mod")]);
  });

  // #978: every file the check names has somebody who decides, a next step for each result, and a way for the worker to hear of it.
  const text = fs.readFileSync(path.join(path.dirname(script), "..", "references", "walkthrough.md"), "utf8"), check = text.slice(text.indexOf("\n## Check it, then have it reviewed\n"), text.indexOf("\n## Show it to the developer\n"));
  for (const [what, line] of [
    ["the hub passes --left only for what a refused line left over or the developer's answer keeps", '- A line about uncommitted changes names the files. One not marked `(untracked)` goes back. You alone decide whether a marked one passes: with `--left <path>`, one for each, only for what a refused line left over, as your log or its worker says ([allow-list.md](allow-list.md), "Without the line"), or what the developer answered stays (below).'],
    ["a file goes back to the worker only when the worker or its command wrote it", "- For any other, look where the file comes from; a worker's word that it is not its own is no reason to pass it. One that the worker wrote, or a command it ran, goes back with what you found: the worker commits it when the pull request needs it, else deletes it."],
    ["a file from elsewhere or from nobody knows where is the developer's to answer, at high too", "- One that came from elsewhere (the developer, a tool the worker did not run), or where you cannot tell, is the developer's to answer at every level, `high` included: an `open` decision that names the file and says what you found."],
    ["each answer of the developer leads on", "- The answer that it stays lets you pass that path, and no other. With the answer that the pull request needs it, or that it goes, the line goes back and says which. At `very-low`, say in the question that a file that stays goes into the worker's next commit, if one follows (protocol rule 14)."],
    ["a line that goes back says what the worker does with the file", "- A line goes back as `FIX-DOC`, on which the worker fixes only the walkthrough file (protocol rule 6c). So say in so many words what it does with each file, commit it or delete it, and that after a commit the walkthrough's `head` and `files` follow."],
    ["the worker hears a passed path in the next message, whatever carries it", "- Tell the worker each path you pass, for its own run, in your next message to it, a reply or a `send`, whatever that one says. Send no message for it alone."],
    ["a passed file stays out of the worker's commits and patches", "- With the path, say that the worker keeps the file out of its commits and patches: `git add -A && git reset -q -- ':(top,literal)<path>'` where protocol rule 2 has `git add -A`. Not at `very-low`, where it goes into the next commit (above)."],
  ]) test(`${channel}: ${what}`, () => assert.ok(check.includes(`\n${line}\n`), `missing: ${line}`));

  for (const [what, words] of [
    ["lets a worker pass a path the hub named", /, and passes none on its own: the hub alone names one \(--left <path>\), if a refused rm left it over or the developer said that it stays\n$/],
    ["offers a worker to delete its own scratch file, and never one a refused rm left over", /A worker commits an untracked file, deletes a scratch file of its own that no refused rm left over, or tells the hub/],
  ]) test(`${channel}: the refusal of walkcheck ${what}`, t => {
    const s = { ...setup(t), script };
    fs.writeFileSync(path.join(s.wt, "probe.txt"), "x\n");
    assert.match(walkcheck(s, s.data).out, words);
  });

  test(`${channel}: the head comment of walkcheck says the same of --left`, () => {
    const head = fs.readFileSync(script, "utf8").split("*/")[0].replace(/\s+/g, " ");
    assert.ok(head.includes("one untracked file that a refused rm left over or that the developer said stays. The hub alone decides that one passes, and a worker passes none on its own."), head);
  });

  test(`${channel}: walkcheck names ten uncommitted files and counts the rest, and cannot check with an option it does not know`, t => {
    const s = { ...setup(t), script };
    for (let n = 10; n < 23; n++) fs.writeFileSync(path.join(s.wt, `f${n}`), "x\n");
    assert.ok(walkcheck(s, s.data).out.includes("f18 (untracked), f19 (untracked), and 3 more. A worker commits an untracked file,"), walkcheck(s, s.data).out);
    const file = path.join(s.root, "walks", "S9-w1.js"), usage = /^cannot check: usage: walkcheck\.cjs <data\.js> <worktree> origin\/<base> \[--left <untracked path>\]\.\.\.\n$/;
    for (const more of [["--left"], ["--lef", "f10"], ["f10"]]) {
      const r = spawnSync(process.execPath, [script, file, s.wt, "origin/main", ...more], { env, encoding: "utf8" });
      assertCannotCheck({ code: r.status, out: r.stdout, err: r.stderr, diff: path.join(s.root, "walks", "S9-w1.diff.js") }, usage);
    }
  });
}

// #950: a row kept the name a test had before it was renamed, and the check said ok. Each case is a file, the names a runner or a reader
// gives its tests, which pass, and a name it does not hold, or null where the file leaves a doubt and the check says nothing.
const NAMES = [
  ["quotes", "a.test.js", `test("says \\"it's so\\"", () => {});\nit('it\\'s', () => {});`, [`says "it's so"`, "it's"], `says "it was not so"`],
  ["two lines", "a.test.js", `test(\n  "adds one " +\n  'and two', () => {});`, ["adds one and two"], "adds one and three"],
  ["a describe", "a.test.ts", `describe("sum", () => { it("adds", () => {}); });`, ["adds", "sum adds", "sum > adds"], "sum > takes away"],
  ["a template literal", "a.test.mjs", "test(`${c}: reads ${n ? `{${n}}` : \"no\"} files in ${c}`, () => {});", ["Stable: reads {2} files in Stable", "Canary: reads no files in Canary"], "Stable: writes {2} files in Stable"],
  ["a template literal whose built parts are left out", "a.test.js", "test(`Canary, ${lang}: folds the card (${lang} last)`, () => {});", ["folds the card", "Canary, ko: folds the card"], "folds the page"],
  ["a built part that is empty", "a.test.js", "test(`reads ${n ? \"no \" : \"\"} files`, () => {});", ["reads files", "reads no files"], "writes files"],
  ["a sum", "a.test.js", `test(level + " changes rm alone", () => {});\ntest(n + "px fit", () => {});`, ["low changes rm alone", "12px fit"], "low changes all"],
  ["test.each", "a.test.js", "test.each([[1, 2]])(\"adds %i to $b\", () => {});\nit.each`a\n${1}`('takes $a', () => {});", ["adds 1 to 2", "takes 1"], "gives 1"],
  ["a helper that adds the channel", "a.test.js", `both("reads the whole folder", () => {});\ntest("adds", () => {});`, ["Canary: reads the whole folder"], "Canary: reads half a folder"],
  ["a short title in a long name", "a.test.js", "test(\"adds\", () => {});\nboth(`counts ${n}`, run);", ["adds", "adds on Canary", "Canary: counts the files of a very long list"], "adds one line more than the folder held before"],
  ["titles of one or two letters, or of none", "a.test.js", "test(\"other one\", () => {});\ntest(\"ok\", run);\ntest(\"\ud569\uacc4\", run);\ntest(\"<=\", run);\ndescribe(\"\uacc4\uc0b0\uae30\", () => { it(\"\ub367\uc148\", run); });", ["ok", "\ud569\uacc4", "<=", "\uacc4\uc0b0\uae30 > \ub367\uc148"], "ko"],
  ["a long describe that only a space parts from its test", "a.test.js", "describe(\"a cart that holds two items\", () => { it(\"adds the tax of each item\", run); });", ["a cart that holds two items adds the tax of each item"], "a cart that holds two items adds the tax of no item"],
  ["a title that holds the sign of a group", "a.test.js", "describe(\"a hub that resumes after a compaction\", () => { test(\"maps a > b to c\", run); });", ["a hub that resumes after a compaction > maps a > b to c"], "a hub that resumes after a compaction > maps a > c to b"],
  ["a test that is commented out", "a.test.js", `test("adds", () => {});\n  // test("takes away", () => {});`, ["adds", "adds (in both channels)"], "takes away"],
  ["a helper that takes the title second", "a.test.js", `whileExperiment("x", "adds its files", () => {});\ntest("other one", () => {});`, ["adds its files"], "adds its folders"],
  ["a describe for each channel", "a.test.js", `describe(channel, () => { it("adds", () => {}); });`, ["adds", "Stable adds"], "Stable takes away"],
  ["an escape", "a.test.js", `test("ends a line with \\n and \\u00e9", () => {});`, ["ends a line with \n and \u00e9"], "starts a line with \n and \u00e9"],
  ["words that read like a call or a name", "a.test.js", "test(\"adds\", () => { say(\"without it (the page) nothing\", `at ${f}`, `${n} away`); });", ["adds"], "looks for what nobody here has put away"],
  ["a percent sign in test.each", "a.test.js", "test.each([1])(\"is 100%% of %i\", () => {});", ["is 100% of 1"], "is 90% of 1"],
  ["a describe with a built end", "a.test.js", "describe(`sum ${c}`, () => { it(\"adds\", () => {}); });", ["sum Stable > adds", "sum Stable"], "sum Stable > takes away"],
  ["a describe that is only a case", "a.test.ts", "describe.each([{ name: \"two words\" }])(\"$name\", () => { it(\"adds\", () => {}); });", ["adds", "two words adds", "two words"], "two words > takes away"],
  ["a describe whose built end is words", "a.test.js", "describe(`when ${c.label}`, () => { it(\"adds\", () => {}); });", ["when the user is out", "when the user is out > adds"], "when the user is out > takes away"],
  ["a loop over cases", "a.test.js", "const CASES = [[\"adds\", 1], [`takes ${n} away`, 2]];\nfor (const [title, n] of CASES) test(title, () => {});", ["adds", "takes 2 away"], "gives one"],
  ["calls of any form", "a.test.ts", "it.each<[number, () => void]>([[1, f]])(\"adds %i to %s\", () => {});\ntest<Ctx> (`reads ${n} files`, () => {});\ntest\n  .only(\"ends\", () => {});\nDeno.test({ name: \"folds it\", fn });\nboth(\"gives one\", withDb(run));", ["adds 1 to f", "reads 2 files", "ends", "folds it", "gives one on Canary"], "gives two on Canary"],
  ["a helper under a long describe", "a.test.js", "test(\"other one\", () => {});\nboth(`${lang}: reads the folder`, run);\nitIf(ok)(`shows row ${n}`, run);", ["a hub that resumes after a compaction > ko: reads the folder", "when the user is signed in to the admin page > shows row 2"], "a hub that resumes after a compaction > ko: reads the page"],
  ["a built value that holds the sign of a group", "a.test.js", "test(\"other one\", () => {});\nfor (const tag of TAGS) both(`renders ${tag}`, run);\ndescribe.each(TAGS)(\"the tag \", run);", ["renders <div>", "the tag <div>"], "draws <div>"],
  ["a file that makes its own test()", "a.test.js", "const test = (name, fn) => { for (const c of CH) base(`${name} on ${c}`, () => fn(c)); };\ntest(\"reads the folder\", run);", ["reads the folder on Canary"], "reads the page on Canary"],
  ["texts that nothing closes", "a.test.js", "test(\"adds\", () => {});\nconst deep = " + "`${".repeat(500) + "`${x}` + ".repeat(500), ["adds"], "takes away"],
  ["a script that holds no test", "a.js", `if (/x/.test("adds")) run();`, ["adds", "takes away"], null],
  ["Python", "test_a.py", "def test_adds():\n    it(\"x\", 1)\n", ["test_adds", "test_a.py::test_adds[1]", "test_takes"], null],
  ["Ruby", "a_spec.rb", "describe Sum do\n  it(\"adds #{n}\", :fast) { }\nend\n", ["Sum adds 1", "takes"], null],
];
const DO = " Look for the test in that file: leave the row when it is there, and when it is not, write its name as the file has it or give the file that holds it.\n";
for (const [channel, script] of [["Stable", WALKCHECK], ["Canary", CANARY]]) {
  const setupTests = (t, files) => {
    const s = { ...setup(t), script };
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(s.wt, f), `${text.trim()}\n`);
    git(s.wt, "add", "."); git(s.wt, "commit", "-qm", "tests");
    s.data.head = git(s.wt, "rev-parse", "HEAD").trim();
    for (const [f, text] of Object.entries(files)) s.data.files.push({ path: f, added: text.trim().split("\n").length, removed: 0 });
    return Object.assign((...tests) => { const r = walkcheck(s, { ...s.data, tests }, "origin/main", s.env); return [r.code, r.out]; }, { data: s.data, s });
  };
  const row = (test, file = "a.test.js") => ({ test, file, line: 1 });

  test(`${channel}: walkcheck names a listed test that its file does not hold, by its row, also when another file holds it`, t => {
    const says = setupTests(t, { "a.test.js": `test("adds", () => {});`, "b.test.js": `test("takes away", () => {});` });
    assert.deepStrictEqual(says(row("adds"), row("takes away")), [0, `ok\nnote: tests[1]: "takes away" is not in a.test.js at the head.${DO}`]);
    assert.deepStrictEqual(says(row("adds"), row("takes away", "b.test.js")), [0, "ok\n"]);
  });

  test(`${channel}: walkcheck names a renamed test with the closest name of its file, its built parts as …`, t => {
    const says = setupTests(t, { "a.test.js": "test(\"writes a report\", () => {});\ntest(`${c}: writes the report whole`, () => {});\ntest(\"writes the log\", () => {});" });
    assert.deepStrictEqual(says(row("Stable: writes the report")), [0, `ok\nnote: tests[0]: "Stable: writes the report" is not in a.test.js at the head; the closest there is "…: writes the report whole" (line 2).${DO}`]);
  });

  test(`${channel}: walkcheck gives a text of one or two letters as the closest only where it is half of the name and no longer one is near`, t => {
    const says = setupTests(t, { "a.test.js": `const KEYS = ["a", "b"];\ntest("lists each folder of the repo", run);\ntest("writes", run);`, "b.test.js": `const { test } = require("node:test");\ntest("\ud569\uacc4", run);\ntest("ok", run);\ntest("reads the folder", run);` });
    assert.deepStrictEqual(says(row("reads a folder")), [0, `ok\nnote: tests[0]: "reads a folder" is not in a.test.js at the head.${DO}`]);
    for (const [name, near, line] of [["\ud569\uacc4 \uacc4\uc0b0", "\ud569\uacc4", 2], ["ok then", "ok", 3], ["ok folder", "reads the folder", 4]])
      assert.deepStrictEqual(says(row(name, "b.test.js")), [0, `ok\nnote: tests[0]: "${name}" is not in b.test.js at the head; the closest there is "${near}" (line ${line}).${DO}`]);
  });

  for (const [what, file, text, right, wrong] of NAMES) test(`${channel}: walkcheck says nothing of a right name and names a wrong one: ${what}`, t => {
    const says = setupTests(t, { [file]: text });
    assert.deepStrictEqual(says(...right.map(n => row(n, file))), [0, "ok\n"]);
    if (wrong) assert.match(says(row(wrong, file)).join(), /^0,ok\nnote: tests\[0\]: .* is not in /);
  });

  test(`${channel}: walkcheck is ok with no note when its look at the names fails`, t => {
    const says = setupTests(t, { "a.test.js": `test("adds", () => {}); // FAILS HERE` });
    const load = path.join(says.s.root, "fail.cjs"), own = "const { matchAll } = String.prototype; String.prototype.matchAll = function (r) { if (this.includes('FAILS HERE')) throw Error('no'); return matchAll.call(this, r); };";
    assert.match(says(row("takes away"))[1], /^ok\nnote: /);
    fs.writeFileSync(load, own);
    says.s.env = { NODE_OPTIONS: `--require ${JSON.stringify(load)}` };
    assert.deepStrictEqual(says(row("takes away")), [0, "ok\n"]);
  });

  test(`${channel}: walkcheck leaves a row without a file or a name, and the suite of a mechanical round, as they were`, t => {
    const says = setupTests(t, { "a.test.js": `test("adds", () => {});` });
    assert.deepStrictEqual(says({ test: "looked at by hand" }, { file: "a.test.js", line: 1 }), [0, "ok\n"]);
    assert.deepStrictEqual(says(row("takes away", "gone.test.js")), [1, "tests: gone.test.js:1 — the file does not exist at the head\n"]);
    says.data.kind = "mechanical";
    assert.deepStrictEqual(says(row("the suite before and after")), [0, "ok\n"]);
  });
}
