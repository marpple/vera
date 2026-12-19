// Keeps true: statecheck.cjs refuses a hub's state.js that `node --check` accepts but that holds a value the hub's steps
// never write, names each problem on one line, passes what the steps do write (the template's sample, a stub archive.cjs
// left, a missing tone or phases), checks a file without v: 2 only for running, and writes nothing in the hub folder.
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const HUB = path.join(__dirname, "..", "skills", "hub");
const SCRIPT = path.join(HUB, "scripts", "statecheck.cjs");
const TEMPLATE = fs.readFileSync(path.join(HUB, "templates", "state.js"), "utf8");
const SAMPLE = "ok: 5 items in 3 lanes, 2 worker rows, 2 decisions";
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

// A hub folder that holds `src` as its state.js.
function hub(src) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statecheck-"));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, "state.js"), src);
  return dir;
}
const node = (...args) => spawnSync(process.execPath, args, { encoding: "utf8", timeout: 20000, killSignal: "SIGKILL" });
// The exit code of the script for a hub folder, then each line it printed. The limit ends a script that never comes back.
function check(dir) {
  const r = node(SCRIPT, dir);
  return [r.status, ...r.stdout.split("\n").filter(Boolean)];
}
const checks = src => check(hub(src));
const state = S => `window.HUB_STATE = ${JSON.stringify(S, null, 2)};\n`;
// The template's sample with each [from, to] replaced once: a slip of the kind a hand edit makes.
function sample(...edits) {
  return edits.reduce((src, [from, to]) => { assert.ok(src.includes(from), from); return src.replace(from, to); }, TEMPLATE);
}
// The smallest state the rules pass: no phases, no tone, no closed, no runtime.
const small = () => ({ v: 2, lanes: [{ name: "Base", items: [{ id: "A_1-b", status: "todo" }] }], workers: [{ item: "A_1-b" }], decisions: [], log: [] });

const SLIPS = [
  [['status: "active", phases: 2', 'status: "actve", phases: 2'], 'problem: N2: status is "actve", not one of todo, active, review, walk, pr, ready, merged, blocked'],
  [["closed: false,", 'closed: "false",'], 'problem: closed: it is "false", not true or false'],
  [['tone: "support"', 'tone: "suport"'], 'problem: workers[1]: tone is "suport", not one of active, support, done'],
  [['{ id: "N3",', '{ id: "N2",'], "problem: N2: id is used by 2 items"]
];

test("the template's sample state passes", () => {
  assert.deepStrictEqual(checks(TEMPLATE), [0, SAMPLE]);
  assert.deepStrictEqual(checks("\uFEFF" + TEMPLATE.replace(/\n/g, "\r\n")), [0, SAMPLE]);
  assert.deepStrictEqual(checks(state(small())), [0, "ok: 1 item in 1 lane, 1 worker row, 0 decisions"]);
});

test("a state.js that node --check accepts is refused when a status is mistyped, closed is a string, a tone is not one of the three, or two items share an id", () => {
  for (const [edit, problem] of SLIPS) {
    const dir = hub(sample(edit));
    assert.strictEqual(node("--check", path.join(dir, "state.js")).status, 0, problem);
    assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", problem]);
  }
  const all = check(hub(sample(...SLIPS.map(s => s[0]))));
  assert.deepStrictEqual(all.slice(0, 2), [2, "refused: 4 problems in state.js"]);
  assert.deepStrictEqual(all.slice(2).sort(), SLIPS.map(s => s[1]).sort());
});

test("each problem is one line that names the item and the field", () => {
  const S = small();
  Object.assign(S, { runtime: "codex", log: "11:50 · started", closed: 0 });
  S.lanes[0].items.push(
    { id: "B", status: "todo\nproblem: C: made up", phases: 9 },
    { id: "C", status: "walk", phases: 4.5, walkthrough: "B-w1", walkApproved: "C-w" },
    { id: "D", status: "merged", phases: 8, walkthrough: "D-w12", walkApproved: "" },
    { id: "N1 #41", status: "todo", walkthrough: "N1-w1" }, { status: "todo", walkApproved: "x-w1" }, "E", { id: "F", phases: -1, walkthrough: 3 });
  S.lanes.push({ name: "UI" }, null);
  S.workers.push({ item: "B", tone: null }, "C");
  S.decisions.push({ id: "Q1", status: "opne" }, { id: "Q2" }, { id: "Q3", status: "watching" }, 7);
  assert.deepStrictEqual(checks(state(S)), [2, "refused: 21 problems in state.js",
    'problem: log: it is "11:50 · started", not a list',
    "problem: closed: it is 0, not true or false",
    'problem: runtime: it is "codex", not one of orca, claude-app',
    'problem: B: status is "todo\\nproblem: C: made up", not one of todo, active, review, walk, pr, ready, merged, blocked',
    "problem: B: phases is 9, not a whole number from 0 to 8",
    "problem: C: phases is 4.5, not a whole number from 0 to 8",
    'problem: C: walkthrough is "B-w1", not C-w<n>',
    'problem: C: walkApproved is "C-w", not C-w<n>',
    'problem: lanes[0].items[4]: id is "N1 #41", not letters, digits, - and _ only',
    "problem: lanes[0].items[5]: id is missing, not letters, digits, - and _ only",
    'problem: lanes[0].items[6]: it is "E", not an object',
    "problem: F: status is missing, not one of todo, active, review, walk, pr, ready, merged, blocked",
    "problem: F: phases is -1, not a whole number from 0 to 8",
    "problem: F: walkthrough is 3, not F-w<n>",
    "problem: lanes[1]: items is missing, not a list",
    "problem: lanes[2]: it is null, not an object",
    "problem: workers[1]: tone is null, not one of active, support, done",
    'problem: workers[2]: it is "C", not an object',
    'problem: decisions[0]: status is "opne", not one of open, watching, answered',
    "problem: decisions[1]: status is missing, not one of open, watching, answered",
    "problem: decisions[3]: it is 7, not an object"]);
  assert.deepStrictEqual(checks(state({ v: 2 })), [2, "refused: 4 problems in state.js",
    ...["lanes", "workers", "decisions", "log"].map(k => `problem: ${k}: it is missing, not a list`)]);
  // A value is shown only as far as it tells the hub which one it is.
  const long = small();
  long.lanes[0].items[0].status = "x".repeat(200);
  assert.deepStrictEqual(checks(state(long)).slice(2), [`problem: A_1-b: status is "${"x".repeat(59)}..., not one of todo, active, review, walk, pr, ready, merged, blocked`]);
});

test("a merged stub that archive.cjs left passes, and an id only archive.js holds changes nothing", () => {
  const S = small();
  S.lanes[0].items[0] = { id: "M1", title: "Title M1", status: "merged", phases: 8, done: "What M1 delivered.", walkthrough: "M1-w2", walkApproved: "M1-w2" };
  S.workers = [{ item: "M1", tone: "done" }];
  const dir = hub(state(S)), archive = path.join(dir, "archive.js");
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f));
  assert.strictEqual(node(path.join(HUB, "scripts", "archive.cjs"), dir).stdout, "ok: moved 1 item, 0 decisions, and 1 worker row to archive.js\n");
  const stub = "ok: 1 item in 1 lane, 0 worker rows, 0 decisions";
  assert.deepStrictEqual(check(dir), [0, stub]);
  fs.writeFileSync(archive, fs.readFileSync(archive, "utf8").replace('"M1":', '"GONE": {"done":"An item state.js no longer holds."},\n    "M1":'));
  assert.ok(fs.readFileSync(archive, "utf8").includes('"GONE"'));
  assert.deepStrictEqual(check(dir), [0, stub]);
  fs.writeFileSync(archive, "window.HUB_ARCHIVE = {");
  assert.deepStrictEqual(check(dir), [0, stub], "archive.js is not read in this script");
});

test("a state.js without v: 2 gets only its first check and says so", () => {
  const S = small();
  delete S.v;
  const first = "ok: state.js runs, and nothing else was checked: it has no v: 2, so upgrade it first (references/upgrade.md)";
  assert.deepStrictEqual(checks(state(S)), [0, first]);
  // The oldest layout: ids the upgrade renames, and none of the four lists.
  assert.deepStrictEqual(checks(state({ closed: "no", lanes: [{ items: [{ id: "N1 #41", status: "PR open" }, { id: "N1 #41" }] }] })), [0, first]);
  assert.deepStrictEqual(checks(sample(["  v: 2,", "  v: 1,"], SLIPS[0][0])), [0, first]);
  assert.deepStrictEqual(checks("window.HUB_STATE = { lanes: [] "), [2, "refused: 1 problem in state.js", "problem: state.js: it does not run (Unexpected end of input)"]);
});

test("a state.js that does not run, sets nothing, or never returns is refused within the timeout", () => {
  const refused = (src, why) => assert.deepStrictEqual(checks(src), [2, "refused: 1 problem in state.js", `problem: state.js: ${why}`], src);
  refused('throw new Error("line 1\\n  line 2");', "it does not run (line 1 line 2)");
  refused("var state = { v: 2 };", "it sets no HUB_STATE");
  refused("window.HUB_STATE = [];", "its HUB_STATE is not an object");
  refused("window.HUB_STATE = { v: 2, at: new Date(0) };", "it holds a value that JSON does not keep as it is");
  refused("window.HUB_STATE = { v: 2, n: 1n };", "its HUB_STATE cannot be copied as JSON (Do not know how to serialize a BigInt)");
  refused("for (;;) {}", "it does not run (Script execution timed out after 1000ms)");
  const none = fs.mkdtempSync(path.join(os.tmpdir(), "statecheck-"));
  dirs.push(none);
  assert.deepStrictEqual(check(none), [2, "refused: 1 problem in state.js", "problem: state.js: it cannot be read (ENOENT)"]);
  const bare = node(SCRIPT);
  assert.deepStrictEqual([bare.status, bare.stdout], [2, "refused: usage: statecheck.cjs <hub folder>\n"]);
});

test("it writes nothing in the hub folder", () => {
  // Every file of the folder: its name, its bytes, and when it was last written.
  const seen = dir => fs.readdirSync(dir).sort().map(f => [f, fs.readFileSync(path.join(dir, f), "utf8"), fs.statSync(path.join(dir, f)).mtimeMs]);
  for (const [src, code] of [[TEMPLATE, 0], [sample(SLIPS[1][0]), 2], [sample(["  v: 2,", ""]), 0], ["window.HUB_STATE = {", 2]]) {
    const dir = hub(src);
    fs.writeFileSync(path.join(dir, "archive.js"), "window.HUB_ARCHIVE = { items: {}, decisions: [], workers: [] };\n");
    const before = seen(dir);
    assert.strictEqual(check(dir)[0], code);
    assert.deepStrictEqual(seen(dir), before);
    assert.deepStrictEqual(before.map(f => f[0]), ["archive.js", "state.js"]);
  }
});
