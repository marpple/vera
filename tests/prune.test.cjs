"use strict";
// Keeps true: prune.cjs names what a hub folder holds besides the record of its run, and deletes of it only what was
// named, only in a closed hub. The record is every entry the hub folder table of SKILL.md names, and every patch and
// bundle: none of them is ever a candidate or deleted, inside a candidate either. A run without --delete writes nothing,
// and a --delete that is refused deletes nothing, the candidates named beside a wrong name included.
require("./git-env.cjs");
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const HUB_DIR = path.join(__dirname, "..", "skills", "hub");
const SCRIPT = path.join(HUB_DIR, "scripts", "prune.cjs");
const { RECORD, ALSO } = require(SCRIPT);
const MB = 1024 * 1024;
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const state = (fields = "closed: true,") => `/* Hub dashboard state. */\nwindow.HUB_STATE = {\n  v: 2,\n  ${fields}\n  log: []\n};\n`;
// A hub folder in a temp folder whose own name holds a space, with the files given: a number is that many bytes.
function hub(files = {}, fields) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prune-")));
  dirs.push(base);
  const dir = path.join(base, "_hub", "a feature");
  for (const [name, body] of Object.entries({ "state.js": state(fields), ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof body === "number" ? Buffer.alloc(body, 1) : body);
  }
  return dir;
}
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", cwd: os.tmpdir(), timeout: 20000 });
const lines = r => r.stdout.split("\n").filter(Boolean);
// Every entry under a folder, with its bytes: "nothing changed" compares two of these.
function snapshot(dir) {
  const out = {};
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out[p] = "dir"; walk(p); }
      else if (e.isSymbolicLink()) out[p] = `link ${fs.readlinkSync(p)}`;
      else out[p] = `${fs.statSync(p).mtimeMs} ${fs.readFileSync(p).toString("base64")}`;
    }
  };
  walk(dir);
  return out;
}
// The hub folder with one entry of each kind the record has, and work of each kind in handoff/.
const RECORD_FILES = Object.fromEntries([...RECORD, ...ALSO].filter(n => n !== "state.js" && n !== "handoff").map(n => [/\.[a-z0-9]+$/.test(n) ? n : `${n}/one.md`, 2 * MB]));
const WORK = { "handoff/feat-a.patch": 2 * MB, "handoff/feat-a-leftover.patch": 3, "handoff/feat-b.bundle": 2 * MB };

test("the script's record is the hub folder table of SKILL.md", () => {
  for (const dir of [HUB_DIR, path.join(__dirname, "..", "canary", "skills", "hub")]) {
    const skill = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
    const table = skill.slice(skill.indexOf("\n## Hub folder\n"), skill.indexOf("\n## Start or resume\n"));
    const rows = table.split("\n").filter(l => l.startsWith("| `"));
    assert.ok(rows.length > 15, "the table was found");
    const named = new Set();
    for (const row of rows) for (const [, name] of row.split("|")[1].matchAll(/`([^`]+)`/g)) if (!name.startsWith("../")) named.add(name.split("/")[0]);
    assert.deepStrictEqual([...named].sort(), [...require(path.join(dir, "scripts", "prune.cjs")).RECORD].sort(),
      "add a new entry of the hub folder table to RECORD in scripts/prune.cjs, or the close offers to delete it");
  }
});

// The table does not name every entry: the sync keeps the developer's answers and talks in folders of their own.
test("every name a script or an instruction puts right into the hub folder is in the script's record", () => {
  for (const dir of [HUB_DIR, path.join(__dirname, "..", "canary", "skills", "hub")]) {
    const { RECORD, ALSO } = require(path.join(dir, "scripts", "prune.cjs")), known = new Set([...RECORD, ...ALSO]);
    const named = new Set();
    const sync = fs.readFileSync(path.join(dir, "templates", "sync.cjs"), "utf8");
    for (const [, name] of sync.matchAll(/path\.join\(HUB, "([^"]+)"/g)) named.add(name);
    for (const file of fs.readdirSync(path.join(dir, "scripts"))) {
      for (const [, name] of fs.readFileSync(path.join(dir, "scripts", file), "utf8").matchAll(/path\.join\(hub, "([^"]+)"/g)) named.add(name);
    }
    // pages.cjs writes a page for each template in pages/, under the template's name. What is there beside them is a part of a page.
    if (fs.existsSync(path.join(dir, "pages"))) for (const name of fs.readdirSync(path.join(dir, "pages"))) if (name.endsWith(".html")) named.add(name);
    for (const file of ["SKILL.md", ...fs.readdirSync(path.join(dir, "references")).map(n => `references/${n}`)]) {
      for (const [, name] of fs.readFileSync(path.join(dir, file), "utf8").matchAll(/<hub>\/([A-Za-z0-9._-]+)/g)) named.add(name.replace(/\.$/, ""));
    }
    assert.ok(named.size > 25, "the names were found");
    assert.deepStrictEqual([...named].filter(n => !known.has(n)), [], "add it to ALSO in scripts/prune.cjs, or the close offers to delete it");
    for (const name of ALSO) assert.ok(named.has(name), `${name} is still written by a script or a step`);
  }
});

test("a folder with the whole record, patches and a bundle has no candidate, however large they are", () => {
  const dir = hub({ ...RECORD_FILES, ...WORK, "handoff/small/log.txt": 100, "notes.txt": MB - 1 });
  const before = snapshot(dir);
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^ok: nothing of 1 MB or more besides the record in .*a feature \(\d+ MB\)\n$/);
  assert.deepStrictEqual(snapshot(dir), before, "it writes nothing");
});

test("each other entry of 1 MB or more is a candidate, largest first, with what stays in it, for an open hub too", () => {
  const dir = hub({ ...WORK, "handoff/pg/src/a.c": 3 * MB, "handoff/pg/src/b.c": 10, "notes/x.md": 2 * MB, "notes/keep/y.patch": 5 * MB, "notes/z.bundle": 4, "evidence.mov": MB, "tiny/a": 5 }, "closed: false,");
  const before = snapshot(dir);
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(lines(r), [
    "candidate: handoff/pg: 3 MB in 2 files",
    "candidate: notes: 2 MB in 1 file; 2 patches and bundles in it stay",
    "candidate: evidence.mov: 1 MB in 1 file",
    "total: 3 candidates, 6 MB of the folder's 15 MB",
  ]);
  assert.deepStrictEqual(snapshot(dir), before, "it writes nothing");
});

test("--delete removes the candidates named and nothing else, and keeps each patch and bundle inside them", () => {
  const dir = hub({ ...RECORD_FILES, ...WORK, "handoff/pg/src/a.c": 3 * MB, "notes/x.md": 2 * MB, "notes/keep/y.patch": 7, "notes/gone/deep/z.txt": 1, "evidence/a.png": MB });
  const before = snapshot(dir);
  const r = run(dir, "--delete", "notes", "handoff/pg/");
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.deepStrictEqual(lines(r), ["deleted: handoff/pg: 3 MB in 1 file", "deleted: notes: 2 MB in 2 files; 1 patch or bundle in it stays"]);
  const gone = p => p.startsWith(path.join(dir, "handoff", "pg")) || (p.startsWith(path.join(dir, "notes") + path.sep) && !/notes.keep(.y\.patch)?$/.test(p));
  assert.deepStrictEqual(snapshot(dir), Object.fromEntries(Object.entries(before).filter(([p]) => !gone(p))));
  assert.strictEqual(fs.readFileSync(path.join(dir, "notes", "keep", "y.patch")).length, 7);
  assert.strictEqual(lines(run(dir))[0], "candidate: evidence: 1 MB in 1 file", "what was not named is still there");
});

test("a link in a candidate is removed, and what it points to stays", { skip: process.platform === "win32" }, () => {
  const dir = hub({ "notes/x.md": 2 * MB, "elsewhere.txt": "kept" });
  const outside = path.join(path.dirname(dir), "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "far.txt"), "far");
  fs.symlinkSync(outside, path.join(dir, "notes", "to-folder"));
  fs.symlinkSync(path.join(dir, "elsewhere.txt"), path.join(dir, "notes", "to-file"));
  const r = run(dir, "--delete", "notes");
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(path.join(dir, "notes")));
  assert.strictEqual(fs.readFileSync(path.join(outside, "far.txt"), "utf8"), "far");
  assert.strictEqual(fs.readFileSync(path.join(dir, "elsewhere.txt"), "utf8"), "kept");
});

test("--delete is refused in a hub that is not closed, or whose state.js is no data, and deletes nothing", () => {
  const files = { "notes/x.md": 2 * MB };
  for (const [dir, said] of [
    [hub(files, "closed: false,"), /^refused: nothing was deleted: the hub of .* is not closed/],
    [hub(files, ""), /^refused: nothing was deleted: the hub of .* is not closed/],
    [hub(files, 'closed: "true",'), /^refused: nothing was deleted: the hub of .* is not closed/],
    [hub({ ...files, "state.js": "require('fs').rmSync('notes')\n" }), /^refused: nothing was deleted: .*state\.js cannot be read as data/],
  ]) {
    const before = snapshot(dir);
    const r = run(dir, "--delete", "notes");
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, said);
    assert.deepStrictEqual(snapshot(dir), before);
  }
});

test("--delete with a name that is no candidate deletes nothing, the candidates named beside it included", () => {
  const dir = hub({ ...RECORD_FILES, ...WORK, "notes/x.md": 2 * MB, "small/x.md": 9 });
  const before = snapshot(dir);
  for (const name of ["state.js", "handoff", "handoff/feat-a.patch", "handoff/feat-b.bundle", "reviews", "small", "notes/x.md", "../a feature/notes", path.join(dir, "notes"), ".", "", "nothing"]) {
    const r = run(dir, "--delete", "notes", name);
    assert.strictEqual(r.status, 1, `${name}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^refused: nothing was deleted: .* is not the name of one candidate of /, name);
    assert.deepStrictEqual(snapshot(dir), before, name);
  }
});

test("a folder that is no hub folder, or cannot be measured, is no answer", { skip: process.platform === "win32" }, () => {
  const dir = hub({ "notes/x.md": 2 * MB });
  for (const args of [[path.dirname(dir)], [path.join(dir, "never made")], [path.dirname(dir), "--delete", "a feature"]]) {
    const r = run(...args);
    assert.strictEqual(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /^cannot check: /);
  }
  for (const args of [[], [dir, "--delete"], [dir, "notes"], ["--delete", "notes"]]) {
    const r = run(...args);
    assert.strictEqual(r.status, 2);
    assert.match(r.stderr, /^usage: node prune\.cjs <hub> \[--delete <name>\.\.\.\]\n$/);
  }
  fs.mkdirSync(path.join(dir, "locked"));
  fs.chmodSync(path.join(dir, "locked"), 0o000);
  try {
    if (process.getuid && process.getuid() === 0) return;
    const before = fs.readdirSync(path.join(dir, "notes"));
    const r = run(dir, "--delete", "notes");
    assert.strictEqual(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /^cannot check: .*locked cannot be read \(EACCES\): nothing was measured, and nothing was deleted\n$/);
    assert.deepStrictEqual(fs.readdirSync(path.join(dir, "notes")), before);
  } finally { fs.chmodSync(path.join(dir, "locked"), 0o755); }
});

// macOS and Windows hold `Reviews` and `reviews` as one entry: a name is the record's in any case and Unicode form.
test("an entry of the record, a patch and a bundle are known in any case, and a folder named like one stays whole", () => {
  const dir = hub({ "Reviews/a-r1.md": 2 * MB, "TALKS/x.txt": 2 * MB, "notes/x.PATCH": 2 * MB, "notes/y.Bundle": 2 * MB, "notes/z.md": 2 * MB,
    "Handoff/Z.PATCH": 2 * MB, "handoff2/wip.patch/inner.bin": 2 * MB, "handoff2/log.txt": MB });
  const upper = fs.readdirSync(dir).includes("Reviews");
  assert.deepStrictEqual(lines(run(dir)).slice(0, -1), ["candidate: notes: 2 MB in 1 file; 2 patches and bundles in it stay", "candidate: handoff2: 1 MB in 1 file; 1 patch or bundle in it stays"]);
  for (const name of ["Reviews", "reviews", "TALKS", "Handoff/Z.PATCH", "State.js"]) assert.strictEqual(run(dir, "--delete", name).status, 1, name);
  assert.strictEqual(run(dir, "--delete", "notes", "handoff2").status, 0);
  for (const kept of [upper ? "Reviews/a-r1.md" : "reviews/a-r1.md", "TALKS/x.txt", "notes/x.PATCH", "notes/y.Bundle", "Handoff/Z.PATCH", "handoff2/wip.patch/inner.bin", "state.js"]) {
    assert.ok(fs.existsSync(path.join(dir, kept)), kept);
  }
  assert.ok(!fs.existsSync(path.join(dir, "notes", "z.md")) && !fs.existsSync(path.join(dir, "handoff2", "log.txt")));
});

test("a state.js that is cut off, or that sets closed again later, is not a closed hub", () => {
  for (const text of ["window.HUB_STATE = {\n  closed: true,\n  lanes: [", state() + "window.HUB_STATE.closed = false;\n", state() + "window.HUB_STATE = { closed: false };\n", state() + "for (;;) {}\n"]) {
    const dir = hub({ "notes/x.md": 2 * MB, "state.js": text });
    const r = run(dir, "--delete", "notes");
    assert.strictEqual(r.status, 1, text + r.stdout);
    assert.match(r.stdout, /^refused: nothing was deleted: /);
    assert.ok(fs.existsSync(path.join(dir, "notes", "x.md")), text);
  }
});

test("a candidate that holds a git repo says so, and one that an entry of the record links into is none", { skip: process.platform === "win32" }, () => {
  const dir = hub({ "checkout/.git/HEAD": "ref: refs/heads/wip\n", "checkout/src.c": 2 * MB, "notes/reviews/a-r1.md": 2 * MB });
  fs.symlinkSync(path.join("notes", "reviews"), path.join(dir, "reviews"));
  assert.deepStrictEqual(lines(run(dir)), ["candidate: checkout: 2 MB in 2 files; holds a git repo", "total: 1 candidate, 2 MB of the folder's 4 MB"]);
  assert.strictEqual(run(dir, "--delete", "notes").status, 1);
  assert.ok(fs.existsSync(path.join(dir, "reviews", "a-r1.md")));
});

test("a name typed in another Unicode form or with a plain space is the candidate that reads that way, when it is the only one", () => {
  const nfd = "\u1112\u1161\u11ab", nfc = "\ud55c", shot = "Shot 3\u202fPM";
  const dir = hub({ [`${nfd}/x.md`]: 2 * MB, [`${shot}/x.png`]: 2 * MB, "a b/x": 2 * MB, "a\u00a0b/x": 2 * MB });
  const stored = fs.readdirSync(dir);
  let r = run(dir, "--delete", "a b");
  assert.strictEqual(r.status, 0, r.stdout);
  assert.ok(!fs.existsSync(path.join(dir, "a b")) && fs.existsSync(path.join(dir, "a\u00a0b")), "the name as printed is that one, not the one that reads alike");
  r = run(dir, "--delete", stored.includes(nfd) ? nfc : nfd, "Shot 3 PM");
  assert.strictEqual(r.status, 0, r.stdout);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["a\u00a0b", "state.js"]);
});

test("a file that cannot be deleted is a left line and exit 1, and nothing is called deleted that is still there", { skip: process.platform === "win32" || (process.getuid && process.getuid() === 0) }, () => {
  const dir = hub({ "locked/a.bin": 2 * MB, "half/b.bin": 2 * MB, "half/sub/c.bin": 2 * MB });
  fs.chmodSync(path.join(dir, "locked"), 0o555);
  fs.chmodSync(path.join(dir, "half", "sub"), 0o555);
  try {
    const r = run(dir, "--delete", "locked", "half");
    assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    const out = lines(r);
    assert.deepStrictEqual(out.filter(l => !l.startsWith("left: ")), ["deleted: half: 2 MB in 1 file"]);
    assert.deepStrictEqual(out.filter(l => l.startsWith("left: ")).map(l => l.replace(dir, "<hub>")), [
      "left: <hub>/half/sub/c.bin (EACCES)", "left: <hub>/locked/a.bin (EACCES)"]);
    assert.ok(fs.existsSync(path.join(dir, "locked", "a.bin")) && fs.existsSync(path.join(dir, "half", "sub", "c.bin")));
  } finally { for (const d of ["locked", path.join("half", "sub")]) fs.chmodSync(path.join(dir, d), 0o755); }
});
