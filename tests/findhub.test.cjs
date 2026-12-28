"use strict";
// Keeps true: findhub.cjs answers "which hubs does this hub root hold?" without a shell glob, so a root that does not
// exist or holds nothing is an ordinary answer (exit 0) and not a failed command. One line per finding, in a fixed order,
// the first word the kind: open:, saved:, prepared:, unreadable:, project:, past-project:, then closed: with a count, and
// none: when there is nothing to resume or start. It reads a state.js as text and never runs it, guesses nothing about a
// file it cannot read as data, and writes nothing.
require("./git-env.cjs");
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "findhub.cjs");
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
// A hub root in a temp folder whose own name holds a space.
function root() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "findhub-")));
  dirs.push(base);
  const dir = path.join(base, "work spaces", "_hub");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const put = (dir, name, files) => {
  fs.mkdirSync(path.join(dir, name), { recursive: true });
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name, f), text);
  return path.join(dir, name);
};
const state = (fields = "closed: false,") => `/* Hub dashboard state. */\nwindow.HUB_STATE = {\n  v: 2,\n  ${fields}\n  log: []\n};\n`;
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", cwd: os.tmpdir(), timeout: 20000 });
const lines = r => r.stdout.split("\n").filter(Boolean);
const NONE = dir => `none: nothing to resume or start in ${dir}`;
// Every entry under a folder, with its bytes: "nothing written" compares two of these.
function snapshot(dir) {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { out[p] = "dir"; walk(p); } else out[p] = `${fs.statSync(p).mtimeMs} ${fs.readFileSync(p, "utf8")}`; } };
  walk(dir);
  return out;
}

test("a hub root that does not exist is an answer: the none line and exit 0", () => {
  const dir = path.join(root(), "..", "never made", "_hub");
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, NONE(path.resolve(dir)) + "\n");
  assert.strictEqual(r.stderr, "");
  assert.ok(!fs.existsSync(dir), "it does not create the root");
});

test("an empty hub root, and one given with a trailing slash, print the none line", () => {
  const dir = root();
  for (const arg of [dir, dir + path.sep]) {
    const r = run(arg);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, NONE(dir) + "\n");
  }
});

test("each kind of folder and project file is one line, in a fixed order, and closed hubs are only counted", () => {
  const dir = root();
  put(dir, "zeta open", { "state.js": state(), "spec.md": "- G1.\n", "state.good.js": state("closed: true,") });
  put(dir, "alpha", { "state.js": state("title: \"no closed field\",") });
  put(dir, "saved-only", { "state.good.js": state(), "spec.md": "- G1.\n" });
  put(dir, "prepared one", { "spec.md": "- G1.\n", "ready.md": "x\n" });
  put(dir, "closed-a", { "state.js": state("closed: true,"), "spec.md": "- G1.\n" });
  put(dir, "closed-b", { "state.good.js": state("closed: true,"), "spec.md": "- G1.\n" });
  put(dir, "not-a-hub", { "notes.txt": "x\n" });
  fs.writeFileSync(path.join(dir, "big work.project.md"), "Status: open\n\n## Spec\n");
  fs.writeFileSync(path.join(dir, "done.project.md"), "Status: closed\n\n## Spec\nStatus: open\n");
  fs.writeFileSync(path.join(dir, "gone.project.md"), "Status: dropped\n");
  fs.writeFileSync(path.join(dir, "stray.md"), "Status: open\n");
  const p = n => path.join(dir, n);
  const expected = [
    `open: ${p("alpha")}`,
    `open: ${p("zeta open")}`,
    `saved: ${p("saved-only")}`,
    `prepared: ${p("prepared one")}`,
    `project: ${p("big work.project.md")}`,
    `past-project: ${p("done.project.md")}`,
    `past-project: ${p("gone.project.md")}`,
    "closed: 2",
  ];
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(lines(r), expected);
  assert.strictEqual(r.stderr, "");
  assert.deepStrictEqual(lines(run(dir)), expected, "a second run prints the same lines in the same order");
});

test("only closed hubs and past projects: the count, and the none line", () => {
  const dir = root();
  put(dir, "old", { "state.js": state("closed: true,") });
  fs.writeFileSync(path.join(dir, "done.project.md"), "Status: closed\n");
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(lines(r), [`past-project: ${path.join(dir, "done.project.md")}`, "closed: 1", NONE(dir)]);
});

test("a state.js that would run code is read as text and never run", () => {
  const dir = root(), marker = path.join(dir, "..", "ran");
  const write = `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "x");`;
  // Run as a script or in a vm, each of these would write the marker or never return.
  put(dir, "loops", { "state.js": `window.HUB_STATE = { v: 2, closed: false, log: [] };\ntry { ${write} } catch {}\nfor (;;) {}\n` });
  put(dir, "writes-first", { "state.js": `${write}\nwindow.HUB_STATE = { v: 2, closed: false };\n` });
  put(dir, "getter", { "state.js": `window.HUB_STATE = { v: 2, get closed() { ${write} return true; } };\n` });
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.signal, null, "it returned inside the timeout");
  assert.ok(!fs.existsSync(marker), "no state.js ran");
  const out = lines(r);
  assert.ok(out.includes(`open: ${path.join(dir, "loops")}`), r.stdout);
  // A closed that the text does not give as plain true is never read as closed: the hub is offered, not hidden.
  assert.ok(out.includes(`open: ${path.join(dir, "getter")}`), r.stdout);
  assert.ok(out.some(l => l.startsWith(`unreadable: ${path.join(dir, "writes-first", "state.js")}: `)), r.stdout);
  assert.doesNotMatch(fs.readFileSync(SCRIPT, "utf8"), /node:vm|\brun\(/, "the script has no way to run a file");
});

test("a state.js that cannot be read as data is named with the reason, and is neither open nor closed", () => {
  const dir = root();
  put(dir, "empty-file", { "state.js": "" });
  put(dir, "not-state", { "state.js": "module.exports = { closed: true };\n" });
  put(dir, "open-comment", { "state.js": "/* never closed\nwindow.HUB_STATE = { closed: true };\n" });
  fs.mkdirSync(path.join(put(dir, "a-folder", {}), "state.js"));
  put(dir, "bad-copy", { "state.good.js": "closed: true\n", "spec.md": "- G1.\n" });
  fs.writeFileSync(path.join(dir, "no-status.project.md"), "## Spec\n");
  fs.writeFileSync(path.join(dir, "odd.project.md"), "Status: paused\n");
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  const out = lines(r), head = "it does not start with `window.HUB_STATE = {`";
  assert.deepStrictEqual(out, [
    `unreadable: ${path.join(dir, "a-folder", "state.js")}: it is not a file`,
    `unreadable: ${path.join(dir, "bad-copy", "state.good.js")}: ${head}`,
    `unreadable: ${path.join(dir, "empty-file", "state.js")}: ${head}`,
    `unreadable: ${path.join(dir, "not-state", "state.js")}: ${head}`,
    `unreadable: ${path.join(dir, "open-comment", "state.js")}: ${head}`,
    `unreadable: ${path.join(dir, "no-status.project.md")}: it has no \`Status:\` line`,
    `unreadable: ${path.join(dir, "odd.project.md")}: its \`Status:\` is not open, closed, or dropped`,
  ]);
  assert.ok(!out.some(l => l.startsWith("none:")), "a folder it could not read is not nothing");
});

test("a folder or a file it cannot reach is unreadable, never an empty folder, and a pipe is not opened", { skip: process.platform === "win32" }, (t) => {
  const dir = root();
  const locked = put(dir, "locked", { "state.js": state() });
  const pipe = path.join(put(dir, "piped", {}), "state.js");
  assert.strictEqual(spawnSync("mkfifo", [pipe]).status, 0);
  fs.writeFileSync(path.join(dir, "bom.project.md"), "\ufeffStatus: open\r\n");
  fs.chmodSync(locked, 0o000);
  t.after(() => fs.chmodSync(locked, 0o700));
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.signal, null, "it did not wait on the pipe");
  const expected = [`unreadable: ${pipe}: it is not a file`, `project: ${path.join(dir, "bom.project.md")}`];
  // Root reads a folder without access, so there the locked hub is simply open.
  if (process.getuid() === 0) expected.unshift(`open: ${locked}`);
  else expected.unshift(`unreadable: ${path.join(locked, "state.js")}: it cannot be read (EACCES)`);
  assert.deepStrictEqual(lines(r), expected);
});

test("a state.js that stops halfway is read up to where it stops", () => {
  const dir = root();
  put(dir, "cut-open", { "state.js": "window.HUB_STATE = {\n  v: 2,\n  closed: false,\n  lanes: [{ id: \"N1\"" });
  put(dir, "cut-closed", { "state.js": "window.HUB_STATE = {\n  v: 2,\n  closed: true,\n  lanes: [{ id: \"N1\"" });
  assert.deepStrictEqual(lines(run(dir)), [`open: ${path.join(dir, "cut-open")}`, "closed: 1"]);
});

test("a name cannot forge a line", { skip: process.platform === "win32" }, () => {
  const dir = root();
  put(dir, "x\nopen: forged", { "state.js": state() });
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(lines(r), [`open: ${path.join(dir, "x\\u000aopen: forged")}`]);
});

test("it writes nothing in the hub root", () => {
  const dir = root();
  put(dir, "one", { "state.js": state(), "spec.md": "- G1.\n" });
  put(dir, "two", { "spec.md": "- G1.\n" });
  put(dir, "three", { "state.js": "broken" });
  put(dir, "four", { "state.js": state("closed: true,"), "state.good.js": state("closed: true,") });
  put(dir, "five", { "state.good.js": state() });
  fs.writeFileSync(path.join(dir, "p.project.md"), "Status: open\n");
  const base = path.dirname(path.dirname(dir)), before = snapshot(base);
  assert.strictEqual(run(dir).status, 0);
  assert.deepStrictEqual(snapshot(base), before);
});

test("no argument, an empty one, or two: a usage line and exit 2", () => {
  for (const args of [[], [""], ["a", "b"]]) {
    const r = run(...args);
    assert.strictEqual(r.status, 2);
    assert.strictEqual(r.stdout, "");
    assert.strictEqual(r.stderr, "usage: node findhub.cjs <hub root>\n");
  }
});

test("a hub root that is not a folder cannot be checked: exit 2", () => {
  const dir = root(), file = path.join(dir, "file");
  fs.writeFileSync(file, "x");
  const r = run(file);
  assert.strictEqual(r.status, 2);
  assert.strictEqual(r.stdout, `cannot check: ${file} cannot be listed (ENOTDIR): tell the developer, and do not take this for "no hub"\n`);
});

test("every line reaches a pipe, and a reader that closes it early changes nothing", { skip: process.platform === "win32" }, () => {
  const dir = root();
  for (let i = 0; i < 400; i++) put(dir, `hub-${String(i).padStart(3, "0")}-${"x".repeat(150)}`, { "state.js": state() });
  const all = run(dir);
  assert.strictEqual(lines(all).length, 400);
  // The script's own exit code goes to stderr: the pipeline's is head's.
  const r = spawnSync("/bin/sh", ["-c", '{ "$0" "$1" "$2"; echo "rc=$?" >&2; } | head -n 1', process.execPath, SCRIPT, dir], { encoding: "utf8" });
  assert.strictEqual(r.stderr, "rc=0\n");
  assert.strictEqual(lines(r).length, 1);
});

// The instructions: a hub writes "list <root>/_hub/*/state.js" as a shell glob, which fails in zsh when nothing matches.
test("the instructions run findhub.cjs wherever they listed hub folders or project files, and name no glob", () => {
  const hub = path.join(__dirname, "..", "skills", "hub");
  const read = f => fs.readFileSync(path.join(hub, f), "utf8");
  const step1 = read("SKILL.md").split("\n").find(l => l.startsWith("1. **Find the hub.**"));
  assert.ok(step1.includes("run `node <this skill's folder>/scripts/findhub.cjs <root>/_hub/` and count its `open:`, `saved:`, and `unreadable:` lines (read that file first): one is this hub;"), step1);
  assert.ok(read("references/cleanup.md").includes("first run `node <skill folder>/scripts/findhub.cjs <root>/_hub/` and read the `state.js` of every other folder it prints as `open:` or `unreadable:`:"));
  const files = ["SKILL.md", ...fs.readdirSync(path.join(hub, "references")).filter(n => n.endsWith(".md")).map(n => `references/${n}`)];
  for (const f of files) {
    // A `*` right after the hub root, or as a whole folder name before a file of a hub folder.
    assert.doesNotMatch(read(f), /_hub\/\*|\/\*\/(?:state(?:\.good)?\.js|spec\.md)/, `${f} still has a hub list a glob`);
  }
});
