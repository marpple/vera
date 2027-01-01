// Keeps true: statecheck.cjs refuses a hub's state.js that `node --check` accepts but that holds a value the hub's steps
// never write, names each problem on one line, passes what the steps do write (the template's sample, a stub archive.cjs
// left, a missing tone or phases), and checks a file without v: 2 only for running. A pass saves state.js in three
// generations of copies; an item past todo that left state.js and archive.js since the copy of the same run is refused
// until --gone names it. It writes nothing else in the hub folder. The instructions run it wherever they ran
// `node --check` on state.js, and say what the hub does with each first line it prints and when state.js is gone.
require("./git-env.cjs");
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, spawn } = require("node:child_process");

const HUB = path.join(__dirname, "..", "skills", "hub");
const SCRIPT = path.join(HUB, "scripts", "statecheck.cjs");
const TEMPLATE = fs.readFileSync(path.join(HUB, "templates", "state.js"), "utf8");
// Its N1 waits for a merge approval that no message asked for yet, so every first check of the sample warns about it.
const SAMPLE = ["ok: 5 items in 3 lanes, 2 worker rows, 2 decisions", "warn: N1: it waits for the merge approval, and mergeAsked is not its head: set it in the edit that goes with your approval message (merging.md), so that a click on the Merge button counts as the answer to it"];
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
function check(dir, args = [], env = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, dir, ...args], { encoding: "utf8", timeout: 20000, killSignal: "SIGKILL", env: { ...process.env, ...env } });
  return [r.status, ...r.stdout.split("\n").filter(Boolean)];
}
const checks = src => check(hub(src));
const state = S => `window.HUB_STATE = ${JSON.stringify(S, null, 2)};\n`;
// The template's sample with each [from, to] replaced once: a slip of the kind a hand edit makes.
function sample(...edits) {
  return edits.reduce((src, [from, to]) => { assert.ok(src.includes(from), from); return src.replace(from, to); }, TEMPLATE);
}
// The smallest state the rules pass: no phases, no closed, no runtime.
const small = () => ({ v: 2, lanes: [{ name: "Base", items: [{ id: "A_1-b", status: "todo" }] }], workers: [{ item: "A_1-b", tone: "active" }], decisions: [], log: [] });
// A plan of one run: two items past todo, the active one with its worker, and two todo ones.
const plan = () => ({ v: 2, runId: "run_1", lanes: [{ name: "Base", items: [{ id: "A1", status: "merged", phases: 8 },
  { id: "A2", status: "active", phases: 2 }, { id: "A3", status: "todo" }, { id: "A4", status: "todo" }] }], workers: [{ item: "A2", tone: "active" }], decisions: [], log: [] });
const PLAN = "ok: 4 items in 1 lane, 1 worker row, 0 decisions";
const item = (S, id) => S.lanes[0].items.find(i => i.id === id);
const HASH = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";
const NO_V2 = "ok: state.js runs, and nothing else was checked: it has no v: 2, so upgrade it first (references/upgrade.md)";
const put = (dir, src) => { fs.writeFileSync(path.join(dir, "state.js"), src); return src; };
// The saved copies, newest first: each one's text, or null where there is none.
const saved = dir => ["state.good.js", "state.good.1.js", "state.good.2.js"].map(f => fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : null);
// Moves the newest copy's time back, as if that many minutes had passed since it was saved.
const later = (dir, minutes) => { const f = path.join(dir, "state.good.js"), t = new Date(fs.statSync(f).mtimeMs - minutes * 60000); fs.utimesSync(f, t, t); };
const LEFT = "in state.good.js and is in neither state.js nor archive.js";
const lost = (id, status) => `problem: ${id}: it was "${status}" ${LEFT}; put it back, or pass --gone ${id} if the developer cut it`;
const RENAMED = ['title: "Notification settings"', 'title: "Night settings"'];

const SLIPS = [
  [['status: "active", phases: 2', 'status: "actve", phases: 2'], 'problem: N2: status is "actve", not one of todo, active, review, walk, pr, ready, merged, blocked'],
  [["closed: false,", 'closed: "false",'], 'problem: closed: it is "false", not true or false'],
  [['tone: "support"', 'tone: "suport"'], 'problem: workers[1]: tone is "suport", not one of active, support, done'],
  [['{ id: "N3",', '{ id: "N2",'], "problem: N2: id is used by 2 items"]
];

test("the template's sample state passes", () => {
  assert.deepStrictEqual(checks(TEMPLATE), [0, ...SAMPLE]);
  assert.deepStrictEqual(checks("\uFEFF" + TEMPLATE.replace(/\n/g, "\r\n")), [0, ...SAMPLE]);
  assert.deepStrictEqual(checks(state(small())), [0, "ok: 1 item in 1 lane, 1 worker row, 0 decisions"]);
});

test("a state.js that node --check accepts is refused when a status is mistyped, closed is a string, a tone is not one of the three, or two items share an id", () => {
  for (const [edit, problem] of SLIPS) {
    const dir = hub(sample(edit));
    assert.strictEqual(node("--check", path.join(dir, "state.js")).status, 0, problem);
    assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", problem, SAMPLE[1]]);
  }
  const all = check(hub(sample(...SLIPS.map(s => s[0]))));
  assert.deepStrictEqual(all.slice(0, 2), [2, "refused: 4 problems in state.js"]);
  assert.deepStrictEqual(all.slice(2).sort(), [...SLIPS.map(s => s[1]), SAMPLE[1]].sort());
});

test("an item's risk is a list of texts or not set: any other value is refused, a single text too", () => {
  const says = risk => checks(state({ ...plan(), lanes: [{ name: "Base", items: [{ id: "A1", status: "todo", ...(risk === undefined ? {} : { risk }) }] }] })), OK = [0, "ok: 1 item in 1 lane, 1 worker row, 0 decisions"];
  for (const risk of [undefined, null, "", [], ["migration"], ["migration", "auth"]]) assert.deepStrictEqual(says(risk), OK, JSON.stringify(risk));
  for (const risk of ["migration", { a: 1 }, 5, true, [null], ["auth", ""], [["auth"]]]) {
    assert.deepStrictEqual(says(risk), [2, "refused: 1 problem in state.js", `problem: A1: risk is ${JSON.stringify(risk)}, not a list of texts, such as ["migration"]`]);
  }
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
    "problem: decisions[3]: it is 7, not an object",
    "warn: C: walkApproved is set, and walkDiff is empty"]);
  assert.deepStrictEqual(checks(state({ v: 2 })), [2, "refused: 4 problems in state.js",
    ...["lanes", "workers", "decisions", "log"].map(k => `problem: ${k}: it is missing, not a list`)]);
  // A value is shown only as far as it tells the hub which one it is.
  const long = small();
  long.lanes[0].items[0].status = "x".repeat(200);
  assert.deepStrictEqual(checks(state(long)).slice(2), [`problem: A_1-b: status is "${"x".repeat(59)}..., not one of todo, active, review, walk, pr, ready, merged, blocked`]);
});

test("a merged stub that archive.cjs left passes, and an id only archive.js holds is known", () => {
  const S = small();
  S.lanes[0].items[0] = { id: "M1", title: "Title M1", status: "merged", phases: 8, done: "What M1 delivered.", walkthrough: "M1-w2", walkApproved: "M1-w2" };
  S.workers = [{ item: "M1", tone: "done" }];
  const dir = hub(state(S)), archive = path.join(dir, "archive.js");
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f));
  assert.strictEqual(node(path.join(HUB, "scripts", "archive.cjs"), dir).stdout, "ok: moved 1 item, 0 decisions, and 1 worker row to archive.js\n");
  const stub = "ok: 1 item in 1 lane, 0 worker rows, 0 decisions";
  assert.deepStrictEqual(check(dir), [0, stub]);
  // The stub leaves state.js too, so only archive.js holds M1. An archive.js that is missing or does not run holds no id.
  const moved = fs.readFileSync(archive, "utf8");
  Object.assign(S, { lanes: [{ name: "Base", items: [] }], workers: [] });
  put(dir, state(S));
  for (const text of [null, "window.HUB_ARCHIVE = {"]) {
    if (text === null) fs.rmSync(archive); else fs.writeFileSync(archive, text);
    assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", lost("M1", "merged")]);
  }
  fs.writeFileSync(archive, moved);
  assert.deepStrictEqual(check(dir), [0, "ok: 0 items in 1 lane, 0 worker rows, 0 decisions"]);
});

test("a state.js without v: 2 gets only its first check, says so, and is never saved", () => {
  const S = small();
  delete S.v;
  const dir = hub(TEMPLATE);
  assert.deepStrictEqual(check(dir), [0, ...SAMPLE]);
  // The second keeps the sample's runId and drops its merged P30; the last is the oldest layout: ids the upgrade renames,
  // and none of the four lists. No item that left is refused.
  const P30 = '{ id: "P30", title: "Tidy the user settings table", status: "merged", phases: 8, pr: 30, prUrl: "https://github.com/acme/app/pull/30" }';
  for (const src of [state(S), sample(["  v: 2,", "  v: 1,"], SLIPS[0][0], [P30, ""]), state({ closed: "no", lanes: [{ items: [{ id: "N1 #41", status: "PR open" }, { id: "N1 #41" }] }] })]) {
    put(dir, src);
    assert.deepStrictEqual(check(dir, ["--resume"]), [0, NO_V2]);
  }
  assert.deepStrictEqual(saved(dir), [TEMPLATE, null, null]);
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
  const usage = "refused: usage: statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]] [--moved <id>[,<id>...]]", bare = node(SCRIPT);
  assert.deepStrictEqual([bare.status, bare.stdout], [2, `${usage}\n`]);
  for (const args of [["--gone"], ["--gone", "--resume"], ["--moved"], ["--again"], ["other"]]) assert.deepStrictEqual(check(none, args), [2, usage], args.join(" "));
});

test("it writes nothing in the hub folder but its copies, and writes them through a temp file", () => {
  // Every file of the folder: its name, its bytes, and when it was last written.
  const seen = dir => fs.readdirSync(dir).sort().map(f => [f, fs.readFileSync(path.join(dir, f), "utf8"), fs.statSync(path.join(dir, f)).mtimeMs]);
  for (const [src, code, copy] of [[TEMPLATE, 0, true], [sample(SLIPS[1][0]), 2], [sample(["  v: 2,", ""]), 0], ["window.HUB_STATE = {", 2]]) {
    const dir = hub(src);
    fs.writeFileSync(path.join(dir, "archive.js"), "window.HUB_ARCHIVE = { items: {}, decisions: [], workers: [] };\n");
    const before = seen(dir);
    assert.strictEqual(check(dir)[0], code);
    const after = seen(dir);
    assert.deepStrictEqual(after.map(f => f[0]), ["archive.js", ...(copy ? ["state.good.js"] : []), "state.js"]);
    assert.deepStrictEqual(after.filter(f => f[0] !== "state.good.js"), before);
  }
  // A pass replaces the copy by a rename: a link to the old copy keeps its bytes, and no temp file stays.
  const dir = hub(TEMPLATE), good = path.join(dir, "state.good.js"), old = path.join(dir, "old.js");
  assert.strictEqual(check(dir)[0], 0);
  fs.linkSync(good, old);
  const next = put(dir, sample(RENAMED));
  assert.deepStrictEqual(check(dir), [0, SAMPLE[0]]);
  assert.deepStrictEqual([fs.readFileSync(old, "utf8"), fs.readFileSync(good, "utf8")], [TEMPLATE, next]);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["old.js", "state.good.js", "state.js"]);
  // A copy that cannot be written refuses, and its temp file goes.
  fs.rmSync(good);
  fs.mkdirSync(path.join(good, "full"), { recursive: true });
  put(dir, TEMPLATE);
  assert.deepStrictEqual(check(dir), [2, "refused: state.good.js cannot be written (EISDIR)"]);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["old.js", "state.good.js", "state.js"]);
});

test("a pass copies state.js to state.good.js, and a refusal leaves the earlier copy", () => {
  const first = "\uFEFF" + TEMPLATE.replace(/\n/g, "\r\n"), dir = hub(first);
  assert.deepStrictEqual(check(dir), [0, ...SAMPLE]);
  assert.deepStrictEqual(saved(dir), [first, null, null]);
  put(dir, sample(SLIPS[0][0]));
  assert.deepStrictEqual(check(dir, ["--resume"]).slice(0, 2), [2, "refused: 1 problem in state.js"]);
  assert.deepStrictEqual(saved(dir), [first, null, null]);
  const next = put(dir, sample(RENAMED));
  assert.deepStrictEqual(check(dir), [0, SAMPLE[0]], "a warning the copy had is not printed again");
  assert.deepStrictEqual(saved(dir), [next, null, null]);
});

test("a slip that passed is still in an older copy: three generations, each ended by --resume or ten minutes after it began", () => {
  const S = plan(), dir = hub(state(S)), v = [state(S)];
  // v[n] is the nth edit: a log line, so that state.js changes, and any other change.
  const edit = (line, change = () => {}) => { S.log.unshift(line); change(); v.push(put(dir, state(S))); };
  const copies = (...n) => assert.deepStrictEqual(saved(dir), n.map(i => i === null ? null : v[i]));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  // Edits three minutes apart, from the first copy: those inside ten minutes change only the newest copy, the next moves them down.
  for (let n = 1; n <= 4; n++) {
    later(dir, 3);
    edit(`edit ${n}`);
    assert.deepStrictEqual(check(dir), [0, PLAN]);
    if (n < 4) copies(n, null, null);
  }
  copies(4, 3, null);
  // A run with state.js unchanged and no --resume ends no generation: the next edit changes only the newest copy.
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  edit("edit 5");
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  copies(5, 3, null);
  // --resume ends one. A slip that passes ten minutes on: another 40-hex value replaces the hash the reviewer passed, and
  // the value it replaced is in an older copy.
  edit("resumed", () => { S.lanes[0].items[1].reviewedDiff = "a".repeat(40); });
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN]);
  copies(6, 5, 3);
  later(dir, 11);
  edit("slip", () => { S.lanes[0].items[1].reviewedDiff = "b".repeat(40); });
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  copies(7, 6, 5);
  // VERA_GOOD_MS sets the limit.
  later(dir, 11);
  edit("edit 8");
  assert.deepStrictEqual(check(dir, [], { VERA_GOOD_MS: String(60 * 60000) }), [0, PLAN]);
  copies(8, 6, 5);
  edit("edit 9");
  assert.deepStrictEqual(check(dir, [], { VERA_GOOD_MS: "1" }), [0, PLAN]);
  copies(9, 8, 6);
  // A resume that finds state.js unchanged moves nothing, and a second one neither; the next edit moves the copies down,
  // so the state at the resume is in an older copy.
  for (let n = 0; n < 2; n++) {
    assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN]);
    copies(9, 8, 6);
  }
  edit("edit 10");
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  copies(10, 9, 8);
});

test("an item past todo that left both files is refused until --gone names it, and a todo item only warns", () => {
  const S = plan(), dir = hub(state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  // A lane without its items list, or an id that is refused, comes first: no item is said to have left.
  for (const [lane, why] of [[{ name: "Base" }, "problem: lanes[0]: items is missing, not a list"],
    [{ name: "Base", items: [{ id: "A1 x", status: "merged" }, ...S.lanes[0].items.slice(1)] }, 'problem: lanes[0].items[0]: id is "A1 x", not letters, digits, - and _ only']]) {
    put(dir, state({ ...S, lanes: [lane] }));
    assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", why]);
  }
  // A1 (merged), A2 (active), and A3 (todo) leave; A4 stays.
  S.lanes[0].items.splice(0, 3);
  put(dir, state(S));
  const one = "ok: 1 item in 1 lane, 1 worker row, 0 decisions", warn = `warn: A3: it was "todo" ${LEFT}`;
  assert.deepStrictEqual(check(dir), [2, "refused: 2 problems in state.js", lost("A1", "merged"), lost("A2", "active"), warn]);
  assert.deepStrictEqual(check(dir, ["--gone", "A2"]), [2, "refused: 1 problem in state.js", lost("A1", "merged"), warn]);
  assert.deepStrictEqual(check(dir, ["--gone", "A1,A2"]), [0, one, warn]);
  // The copy no longer holds them, so nothing is said again; a todo item that --gone names says nothing.
  assert.deepStrictEqual(check(dir), [0, one]);
  S.lanes[0].items = [];
  put(dir, state(S));
  assert.deepStrictEqual(check(dir, ["--gone", "A4"]), [0, "ok: 0 items in 1 lane, 1 worker row, 0 decisions"]);
});

test("a saved copy of another run, such as the template's sample, refuses no item of the real plan", () => {
  // On Orca the run is runId: the sample's is not the plan's. A saved copy that does not run compares nothing either.
  // The limit is not an item: it is held against the newest copy whatever its run (tests/canary-stage-review.test.cjs), and a start keeps the template's.
  const begun = () => ({ ...plan(), planLimit: 15 });
  let dir = hub(TEMPLATE);
  assert.deepStrictEqual(check(dir), [0, ...SAMPLE]);
  put(dir, state(begun()));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  fs.writeFileSync(path.join(dir, "state.good.js"), "window.HUB_STATE = {");
  const S = begun();
  S.lanes[0].items.splice(1, 1);
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, "ok: 3 items in 1 lane, 1 worker row, 0 decisions"]);
  // On the Claude app the run is hubSession, and runId keeps the sample's.
  const app = { ...begun(), runId: "run_xxxxxxxx", runtime: "claude-app", hubSession: "local_1" };
  dir = hub(TEMPLATE);
  assert.deepStrictEqual(check(dir), [0, ...SAMPLE]);
  put(dir, state(app));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  // The same hubSession is the same run.
  app.lanes[0].items.splice(1, 1);
  put(dir, state(app));
  assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", lost("A2", "active")]);
});

// Each warning by what makes it: a change to the plan, and the lines it adds after the first.
const WARNS = [
  ["a merge approval for other lines", S => { const i = item(S, "A2"); i.reviewedDiff = "a".repeat(40); i.mergeApproved = "b".repeat(40); }, "warn: A2: mergeApproved is not its reviewedDiff, so it approves nothing and the page asks for the merge: remove it and ask again, and never copy the new hash into it"],
  ["a merge approval for its reviewed lines", S => { const i = item(S, "A2"); i.reviewedDiff = i.mergeApproved = "a".repeat(40); }],
  ["a ready item without reviewedDiff", S => Object.assign(item(S, "A1"), { status: "ready", phases: 7 }), "warn: A1: it is ready with no reviewedDiff, and reviewPending is not set"],
  ["a ready item without reviewedDiff, with reviewPending", S => Object.assign(item(S, "A1"), { status: "ready", phases: 7, reviewPending: true })],
  ["walkApproved without walkDiff", S => { item(S, "A1").walkApproved = "A1-w2"; }, "warn: A1: walkApproved is set, and walkDiff is empty"],
  ["an active item with no live worker row", S => { S.workers[0].tone = "done"; }, "warn: A2: it is active, and no worker row for it is live (tone other than done)"],
  ["an open PLAN beside a live worker", S => { S.decisions.push({ id: "PLAN", status: "open" }); }, "warn: PLAN: it is open while a worker row is live"],
  ["a reviewedDiff or walkDiff that is not 40 hex characters", S => Object.assign(item(S, "A2"), { reviewedDiff: HASH.slice(0, 8), walkDiff: `${HASH}0` }),
    'warn: A2: reviewedDiff is "0f1e2d3c", not 40 hex characters', `warn: A2: walkDiff is "${HASH}0", not 40 hex characters`],
  ["a worker row without tone", S => { delete S.workers[0].tone; }, "warn: workers[0]: it has no tone"],
  ["an approvals that is no known choice", S => { S.approvals = "Plannotatr"; }, 'warn: approvals: it is "Plannotatr", not "plannotator", "chat", or "": the developer counts as not asked'],
  ["the two choices of approvals", S => { S.approvals = "chat"; }]
];

// The run order of a project's stages, which the page's header reads to say where this stage runs (tests/stage-place.test.cjs): the same lists are
// refused there, and a hub is told here, in both copies.
for (const script of [SCRIPT, path.join(HUB, "..", "..", "canary", "skills", "hub", "scripts", "statecheck.cjs")]) {
  test(`${path.relative(path.join(HUB, "..", ".."), script)}: a stageOrder that is not the run order of this stage's project warns, and never refuses`, () => {
    const lines = o => { const r = node(script, hub(state({ ...plan(), ...o }))); return [r.status, ...r.stdout.split("\n").filter(Boolean)]; };
    const stage = { project: "Night mode", stage: 4, stages: 4 };
    for (const o of [{}, stage, { ...stage, stageOrder: [1, 4, 2, 3] }, { ...stage, stageOrder: [1, 2, 3, 4] }, { ...stage, stageOrder: [1, 4, 3] }]) assert.deepStrictEqual(lines(o), [0, PLAN], JSON.stringify(o));
    for (const stageOrder of [[], [1, 4, 2, 2], [1, "4", 2, 3], [0, 4, 2, 3], [1, 4, 2.5], [1, 2, 3], [1, 4, 2, 5], "1 → 4 → 2 → 3", 4, null]) {
      assert.deepStrictEqual(lines({ ...stage, stageOrder }), [0, PLAN, `warn: stageOrder: it is ${JSON.stringify(stageOrder)}, not the numbers of the line Order: of the project file, as a list with each of them once, this stage's (4) among them and none over stages (4): the page's header leaves this stage's place out (references/staging.md, "The project file")`]);
    }
    assert.match(lines({ stageOrder: [1, 2] })[2], /^warn: stageOrder: it is \[1,2\], .*this stage's \(missing\) among them/, "a hub that is no stage has none");
    for (const stages of [undefined, "4", null]) assert.deepStrictEqual(lines({ ...stage, stages, stageOrder: [1, 4, 2, 9] }), [0, PLAN, `warn: stageOrder: stages is ${stages === undefined ? "missing" : JSON.stringify(stages)}, not a whole number, and the page's header leaves this stage out without one: set stages to the number of rows in the project file's table (references/staging.md, "The project file")`]);
  });

  // #953: the list is a copy of a line in another file, so the saved copy of state.js holds the old one too and must not silence it.
  const stageHub = (o, { order = "1 → 4 → 2 → 3", rows = 4, spec = "Project: night.project.md · stage 4 of 4\n" } = {}) => {
    const dir = path.join(hub(""), "night-s4-part"), file = path.join(dir, "..", "night.project.md");
    fs.mkdirSync(dir);
    put(dir, state({ ...plan(), project: "Night mode", stage: 4, stages: 4, ...o }));
    fs.writeFileSync(path.join(dir, "spec.md"), spec);
    fs.writeFileSync(file, ["## Stages", "", ...(order ? [`Order: ${order}`, ""] : []), "| # | Outcome | Hub folder |", "|---|---|---|", ...Array.from({ length: rows }, (_, k) => `| ${k + 1} | Part | \`night-s${k + 1}-part\` |`), ""].join("\n"));
    return { dir, file, run: (...args) => { const r = node(script, dir, ...args); return [r.status, ...r.stdout.split("\n").filter(Boolean)]; } };
  };
  const old = (has, line, stages = "") => `warn: stageOrder: it is ${has}, and the line Order: of night.project.md gives ${line}: copy that line into stageOrder${stages}, since the page's header says this stage's place from it (references/staging.md, "The project file")`;

  const copied = (h, o) => { put(h.dir, state({ ...plan(), project: "Night mode", stage: 4, stages: 4, ...o })); assert.deepStrictEqual(h.run(), [0, PLAN]); };

  test(`${path.relative(path.join(HUB, "..", ".."), script)}: a stageOrder that the project file's line Order: has left behind warns on every run until it is copied`, () => {
    const all = Array.from({ length: 30 }, (_, k) => k + 1), fourth = [4, ...all.filter(n => n !== 4)]; // longer than the other values a line shows: the hub copies it from there
    for (const [o, how, warn, fix] of [
      [{ stageOrder: [1, 2, 3, 4] }, {}, old("[1,2,3,4]", "[1,4,2,3]"), { stageOrder: [1, 4, 2, 3] }],
      [{ stageOrder: [1, 4, 2, 3] }, { order: "1 → 4 → 2" }, old("[1,4,2,3]", "[1,4,2]"), { stageOrder: [1, 4, 2] }],
      [{ stageOrder: [1, 4, 2, 3] }, { order: "1 → 4 → 5 → 2 → 3", rows: 5 }, old("[1,4,2,3]", "[1,4,5,2,3]", " and set stages (4) to 5, the rows of its table"), { stageOrder: [1, 4, 5, 2, 3], stages: 5 }],
      [{ stages: 30, stageOrder: fourth }, { order: all.join(" → "), rows: 30 }, old(JSON.stringify(fourth), JSON.stringify(all)), { stages: 30, stageOrder: all }],
    ]) {
      const h = stageHub(o, how);
      for (const args of [[], [], ["--resume"]]) assert.deepStrictEqual(h.run(...args), [0, PLAN, warn]);
      copied(h, fix);
    }
  });

  test(`${path.relative(path.join(HUB, "..", ".."), script)}: a stage hub without stageOrder is told to write it only where the header would change`, () => {
    const h = stageHub({});
    for (const args of [[], []]) assert.deepStrictEqual(h.run(...args), [0, PLAN, old("missing", "[1,4,2,3]")]);
    copied(h, { stageOrder: [1, 4, 2, 3] });
    for (const order of ["1 → 2 → 3 → 4", "2 → 1 → 3 → 4"]) assert.deepStrictEqual(stageHub({}, { order }).run(), [0, PLAN], order);
  });

  test(`${path.relative(path.join(HUB, "..", ".."), script)}: no word about the run order where the hub has nothing to copy`, () => {
    for (const list of [{}, { stageOrder: [1, 2, 3, 4] }]) {
      for (const [why, o, how] of [["no line Order:", {}, { order: "" }], ["a hub of no project", {}, { spec: "# Night mode\n" }], ["this stage was dropped", {}, { order: "1 → 2 → 3" }], ["a line no list can copy", {}, { order: "1 → 4 → 4 → 2" }],
        ["a number no row has", {}, { order: "1 → 4 → 9 → 2" }], ["a closed stage", { closed: true }], ["a move that is not finished", { decisions: [{ id: "STAGE-REVIEW", status: "watching", cut: "CUT-1" }] }]]) {
        assert.deepStrictEqual(stageHub({ ...list, ...o }, how).run().filter(l => String(l).includes("stageOrder")), [], why);
      }
      const h = stageHub(list);
      fs.rmSync(h.file);
      assert.deepStrictEqual(h.run(), [0, PLAN], "a project file that is gone");
      fs.mkdirSync(h.file);
      assert.deepStrictEqual(h.run(), [0, PLAN], "and one that cannot be read");
    }
    for (const o of [{ stage: undefined, stages: undefined }, { stage: undefined }, { project: undefined }]) assert.deepStrictEqual(stageHub(o).run(), [0, PLAN], "a hub that is no stage");
  });
}

test("each warning is one line after the first, and changes neither the first line nor the exit code", async t => {
  for (const [name, change, ...warns] of WARNS) await t.test(name, () => {
    const S = plan();
    change(S);
    const first = S.decisions.length ? PLAN.replace("0 decisions", "1 decision") : PLAN;
    assert.deepStrictEqual(checks(state(S)), [0, first, ...warns]);
    item(S, "A3").status = "tdo";
    assert.deepStrictEqual(checks(state(S)), [2, "refused: 1 problem in state.js", 'problem: A3: status is "tdo", not one of todo, active, review, walk, pr, ready, merged, blocked', ...warns]);
  });
});

// A hub wrote "nothing is needed now" into ask, and its page counted that sentence as a to-do (#461): with no ticket the page counts any
// ask with words. The check reads what the page lists from state.js, by the level as the page does.
test("an ask with words warns while state.js holds nothing the page lists for the developer", async t => {
  const ASK = "No device action is needed now.";
  const warn = ask => `warn: ask: it is ${JSON.stringify(ask)}, and state.js holds nothing the page lists for the developer (a needs row, an open decision, a blocked item, a walkthrough or a merge that waits for them at this level): the page counts it as one to-do. Empty it, or move what only they can do to needs or an open decision`;
  const own = S => { S.lanes[0].countsAsPr = true; return S; };
  const ready = { status: "ready", phases: 7, base: "main", pr: 3, head: HASH, mergeAsked: HASH, reviewedDiff: HASH }, walk = { status: "walk", phases: 5, reviewedDiff: HASH, reviewHead: HASH };
  const CASES = [
    ["alone", S => {}, true],
    ["a value the page takes for none", S => { S.ask = 0; }],
    ["blank", S => { S.ask = " \n"; }],
    ["empty, absent, or null", S => { S.ask = ""; }], ["absent", S => { delete S.ask; }], ["null", S => { S.ask = null; }],
    ["beside a needs row", S => { S.needs = [{ text: "Log in to the staging DB." }]; }],
    ["beside a needs row that is a text", S => { S.needs = ["Log in to the staging DB."]; }],
    ["beside needs that is one text", S => { S.needs = "Log in to the staging DB."; }],
    ["beside needs rows without words", S => { S.needs = [{ text: " " }, "", {}, null]; }, true],
    ["beside an open decision", S => { S.decisions.push({ id: "Q1", status: "open", text: "Default off?", options: ["off", "on"] }); }],
    ["beside an answered and a watched decision", S => { S.decisions.push({ id: "Q1", status: "answered" }, { id: "Q2", status: "watching" }); }, true],
    ["beside a blocked item of another owner", S => { item(S, "A3").status = "blocked"; }],
    ["beside a walkthrough at low", S => { Object.assign(item(own(S), "A3"), walk); }],
    ["beside a walkthrough at very-low", S => { Object.assign(item(own(S), "A3"), walk); S.autonomy = "very-low"; }],
    ["beside a walkthrough at medium, which the hub leads", S => { Object.assign(item(own(S), "A3"), walk); S.autonomy = "medium"; }, true],
    ["beside a walkthrough at medium that is on hold", S => { Object.assign(item(own(S), "A3"), walk, { hold: "until Friday" }); S.autonomy = "medium"; }],
    ["beside a walkthrough of another owner", S => { Object.assign(item(S, "A3"), walk); }, true],
    ["beside a merge approval at medium", S => { Object.assign(item(own(S), "A3"), ready); S.autonomy = "medium"; }],
    ["beside a merge at high, which the hub runs", S => { Object.assign(item(own(S), "A3"), ready); S.autonomy = "high"; }, true],
    ["beside a merge at high that is on hold", S => { Object.assign(item(own(S), "A3"), ready, { hold: "until Friday" }); S.autonomy = "high"; }],
    ["beside a merge they approved", S => { Object.assign(item(own(S), "A3"), ready, { mergeApproved: HASH }); }, true],
    ["beside a ready item on another base", S => { Object.assign(item(own(S), "A3"), ready, { base: "feat/a2" }); }, true],
    ["beside a ready item whose walkthrough is pending", S => { Object.assign(item(own(S), "A3"), ready, { walkPending: true }); }, true],
    ["beside a ready item on the hub's base branch", S => { Object.assign(item(own(S), "A3"), ready, { base: "develop" }); S.baseBranch = "develop"; }],
  ];
  for (const [name, change, warns] of CASES) await t.test(name, () => {
    const S = { ...plan(), ask: ASK };
    change(S);
    const first = S.decisions.length ? PLAN.replace("0 decisions", `${S.decisions.length} decision${S.decisions.length === 1 ? "" : "s"}`) : PLAN;
    assert.deepStrictEqual(checks(state(S)), [0, first, ...(warns === undefined ? [] : [warn(S.ask)])]);
  });
  // As every warning that stands: once, and again on --resume.
  const dir = hub("");
  put(dir, state({ ...plan(), ask: ASK }));
  assert.deepStrictEqual(check(dir), [0, PLAN, warn(ASK)]);
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN, warn(ASK)]);
  // The template's sample asks for a merge that waits, and the comment above its ask says what this warning says.
  assert.deepStrictEqual(checks(TEMPLATE), [0, ...SAMPLE]);
});

test("a field of an unmerged item that held a value in state.good.js of the same run and is now empty warns once", () => {
  const S = plan(), dir = hub(""), fields = { reviewedDiff: HASH, walkDiff: HASH, walkApproved: "A2-w1", walkthrough: "A2-w1", pr: 12, branch: "feat/a2" };
  const fill = () => { Object.assign(item(S, "A2"), fields); Object.assign(item(S, "A1"), { pr: 11, branch: "feat/a1" }); put(dir, state(S)); };
  const empty = () => { for (const k in fields) item(S, "A2")[k] = k === "pr" ? null : ""; delete item(S, "A1").branch; put(dir, state(S)); };
  fill();
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  empty();
  assert.deepStrictEqual(check(dir), [0, PLAN, ...Object.entries(fields).map(([k, v]) => `warn: A2: ${k} was ${JSON.stringify(v)} in state.good.js and is now empty`)]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN]);
  fill();
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  S.runId = "run_2";
  empty();
  assert.deepStrictEqual(check(dir), [0, PLAN]);
});

// worker-model.md, "A replacement worker": once the old worker is cleaned up, one edit takes its review and approvals away.
const APPROVED = { reviewedDiff: HASH, walkDiff: HASH, walkApproved: "A2-w1", walkthrough: "A2-w1", pr: 12 };
const approved = () => {
  const S = plan();
  Object.assign(item(S, "A2"), { status: "pr", phases: 6, branch: "feat/a2", ...APPROVED });
  S.workers = [{ item: "A2", tone: "support", dispatch: "ctx_1", path: "/w/a2" }];
  return S;
};
const clean = S => { for (const w of S.workers) if (w.item === "A2") w.tone = "done"; };
const start = S => { S.workers.push({ item: "A2", tone: "active", dispatch: "ctx_2", path: "/w/a2-2" }); };
const drop = (S, ...fields) => { for (const k of fields) delete item(S, "A2")[k]; };
const gone = (...fields) => fields.map(k => `warn: A2: ${k} was ${JSON.stringify(k === "branch" ? "feat/a2" : APPROVED[k])} in state.good.js and is now empty`);
// Runs one channel's script on a copy of `from`, then on what `change` makes of it, and gives the second run's warnings.
const warnsAfter = (channel, from, change) => {
  const dir = hub(state(from)), script = path.join(HUB, "..", "..", channel, "skills", "hub", "scripts", "statecheck.cjs");
  const lines = () => { const r = node(script, dir); return [r.status, ...r.stdout.split("\n").filter(Boolean)]; };
  assert.strictEqual(lines()[0], 0);
  change(from);
  put(dir, state(from));
  const [code, first, ...warns] = lines();
  assert.strictEqual(code, 0);
  assert.match(first, /^ok: 4 items in 1 lane, /);
  return warns;
};

for (const [name, channel] of [["Stable", "."], ["Canary", "canary"]]) {
  test(`${name}: the review and approvals of an item whose workers are all cleaned up go without a warning, and its branch does not`, () => {
    const fields = Object.keys(APPROVED), after = (...edits) => { const S = approved(); for (const e of edits) e(S); return S; }, clear = S => drop(S, ...fields);
    assert.deepStrictEqual(warnsAfter(channel, approved(), S => { clean(S); clear(S); }), [], "in the edit that sets the row done");
    assert.deepStrictEqual(warnsAfter(channel, after(clean), clear), [], "in an edit after it");
    assert.deepStrictEqual(warnsAfter(channel, after(clean, clear), start), [], "when the new worker's row comes");
    // The next worker's branch takes the place of the old one's, and a parked item keeps its own: an empty one is a slip.
    assert.deepStrictEqual(warnsAfter(channel, after(clean), S => drop(S, ...fields, "branch")), gone("branch"));
    // Parked: it goes on only with a new worker, which starts without these.
    assert.deepStrictEqual(warnsAfter(channel, after(clean, S => { item(S, "A2").status = "todo"; }), clear), [], "parked");
  });

  test(`${name}: a review or an approval lost while a worker of the item is live still warns, also after an earlier replacement`, () => {
    const fields = Object.keys(APPROVED), row = w => S => { S.workers.push(w); drop(S, "reviewedDiff"); };
    assert.deepStrictEqual(warnsAfter(channel, approved(), S => drop(S, ...fields)), gone(...fields));
    // An added row is no replacement while the item's worker is live: its reviewer's, or a second one of the same worker.
    assert.deepStrictEqual(warnsAfter(channel, approved(), row({ item: "A2", tone: "active", dispatch: "ctx_r" })), gone("reviewedDiff"), "a reviewer's row");
    assert.deepStrictEqual(warnsAfter(channel, approved(), row({ item: "A2", tone: "support", dispatch: "ctx_9", path: "/w/a2" })), gone("reviewedDiff"), "the same worker twice");
    assert.deepStrictEqual(warnsAfter(channel, approved(), row({ item: "A3", tone: "done" })), gone("reviewedDiff"), "another item's row");
    assert.deepStrictEqual(warnsAfter(channel, approved(), S => { S.workers = []; drop(S, "reviewedDiff"); }), gone("reviewedDiff"), "no row left");
    // Blocked with its worker still there: it can go on with that worker, so its approvals count.
    assert.deepStrictEqual(warnsAfter(channel, approved(), S => { item(S, "A2").status = "blocked"; drop(S, "reviewedDiff"); }), gone("reviewedDiff"), "blocked");
    // The replacement's own review and approval, lost later.
    const again = approved();
    clean(again);
    start(again);
    assert.deepStrictEqual(warnsAfter(channel, again, S => drop(S, "reviewedDiff", "walkDiff", "walkApproved")), gone("reviewedDiff", "walkDiff", "walkApproved"));
  });
}

test("a warning that state.good.js of the same run already had is printed again only with --resume", () => {
  const S = plan(), tone = "warn: workers[0]: it has no tone", ready = "warn: A1: it is ready with no reviewedDiff, and reviewPending is not set";
  delete S.workers[0].tone;
  const dir = hub(state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN, tone]);
  S.log.unshift("edit");
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  Object.assign(item(S, "A1"), { status: "ready", phases: 7 });
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN, ready]);
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN, ready, tone]);
  S.runId = "run_2";
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN, ready, tone]);
});

test("closed or hubWorktree that the compaction hook reads from the text differently from what running state.js gives warns", () => {
  const S = { hubWorktree: "/w", ...plan(), closed: false }, src = state(S);
  const hook = (k, read, ran) => `warn: ${k}: the compaction hook reads it from the text as ${read}, and running state.js gives ${ran}: write it as a plain value in the window.HUB_STATE = { object the file starts with`;
  assert.deepStrictEqual(checks(src), [0, PLAN]);
  for (const [text, ...warns] of [
    [src.replace('"/w"', '"/" + "w"'), hook("hubWorktree", "missing", '"/w"')],
    // A quote inside a regular expression: the hook's scanner reads the string after it as entries. Kept as a value, the
    // regular expression is refused first.
    [src.replace('"closed": false', '"closed": false, x: /"/.source, b: ", closed: true, c: "'), hook("closed", "true", "false")],
    [`var S = ${JSON.stringify(S)};\nwindow.HUB_STATE = S;\n`, hook("closed", "missing", "false"), hook("hubWorktree", "missing", '"/w"')]
  ]) assert.deepStrictEqual(checks(text), [0, PLAN, ...warns], text);
  assert.deepStrictEqual(checks(src.replace('"closed": false', '"closed": false, x: /"/, b: ", closed: true, c: "')),
    [2, "refused: 1 problem in state.js", "problem: state.js: it holds a value that JSON does not keep as it is"]);
});

test("a lane that is not an object beside a copy of the same run is refused, and the warnings do not end the run", () => {
  const S = plan(), dir = hub(state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  S.lanes.push(null);
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", "problem: lanes[1]: it is null, not an object"]);
});

test("an id or a value with a control character cannot forge a line", () => {
  const S = plan(), G = plan(), dir = hub("");
  item(S, "A2").reviewedDiff = "\u2028\u0085\u001b";
  item(G, "A2").branch = "x\ny\u2028z";
  G.lanes[0].items.push({ id: "A5\nok: forged", status: "todo" });
  fs.writeFileSync(path.join(dir, "state.good.js"), state(G));
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN, 'warn: A2: reviewedDiff is "\\u2028\\u0085\\u001b", not 40 hex characters',
    'warn: A2: branch was "x\\ny\\u2028z" in state.good.js and is now empty', `warn: "A5\\nok: forged": it was "todo" ${LEFT}`]);
});

test("every line reaches a pipe before the script exits", () => {
  const S = plan();
  S.lanes[0].items = Array.from({ length: 4000 }, (_, n) => ({ id: `I${n}`, status: "x" }));
  const lines = checks(state(S));
  assert.deepStrictEqual([lines[0], lines[1], lines.length, lines[4001]],
    [2, "refused: 4000 problems in state.js", 4002, 'problem: I3999: status is "x", not one of todo, active, review, walk, pr, ready, merged, blocked']);
});

test("a reader that closes the pipe early changes neither the exit code nor stderr", async () => {
  const S = plan();
  S.lanes[0].items = Array.from({ length: 8000 }, (_, n) => ({ id: `I${n}`, status: "x" }));
  const child = spawn(process.execPath, [SCRIPT, hub(state(S))], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  child.stderr.on("data", d => { err += d; });
  child.stdout.once("data", () => child.stdout.destroy());
  assert.deepStrictEqual([await new Promise(done => child.on("close", done)), err], [2, ""]);
});

test("a state.good.js dated ahead of the clock does not keep its generation open", () => {
  const S = plan(), dir = hub(state(S)), first = state(S);
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  later(dir, -60);
  S.log.unshift("edit");
  const next = put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  assert.deepStrictEqual(saved(dir), [next, first, null]);
});

test("an unchanged --resume only moves the time of state.good.js back", () => {
  const dir = hub(state(plan())), time = () => fs.statSync(path.join(dir, "state.good.js")).mtimeMs;
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  later(dir, 30);
  const before = time();
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN]);
  assert.ok(Math.abs(time() - before) < 1000, `${time() - before} ms`);
  later(dir, -60);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN]);
  assert.ok(time() <= Date.now() - 10 * 60000);
});

test("the header quotes the no-v: 2 line whole and says what the time of state.good.js is", () => {
  const header = fs.readFileSync(SCRIPT, "utf8").match(/^(?:\/\/.*\n)+/m)[0].split("\n").map(l => l.replace(/^\/\/\s*/, "")).join(" ");
  assert.ok(header.includes(`"${NO_V2}"`), header);
  assert.ok(header.includes("the time its generation began, not when its bytes were saved"), header);
  assert.ok(header.includes("a tool that takes a file of the same size and mtime as unchanged may skip a new copy"), header);
  assert.ok(header.includes("--resume also ends the copies' generation, so only the Resume step passes it"), header);
});

// The instruction text: the hub runs this script wherever it ran `node --check` on state.js, and does one thing for each
// first line it prints. These read the text, since a hub's steps are sentences, not code.
const text = f => fs.readFileSync(path.join(HUB, f), "utf8").replace(/\r/g, "");
const RUN = "node <this skill's folder>/scripts/statecheck.cjs <hub>";
const lineOf = (src, start) => src.split("\n").find(l => l.startsWith(start)) || "";
const resumeBullets = () => text("SKILL.md").match(/\n {3}\*\*Resume\*\* an existing hub:\n([\s\S]*?)\n\n/)[1].split("\n").filter(l => l.startsWith("   - "));
const checking = () => (text("SKILL.md").match(/\n\*\*Checking `state\.js`\.\*\*[^\n]*/) || [""])[0];
const restore = () => (text("references/dashboard.md").match(/\n## state\.good\.js\n([\s\S]*?)\n## /) || ["", ""])[1];
// Every text file under skills/, by its path in the repo.
function textFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) textFiles(p, out);
    else if (/\.(md|js|cjs|html|yaml|json)$/.test(e.name)) out.push(p);
  }
  return out;
}
const said = re => textFiles(path.join(HUB, "..")).flatMap(f => (fs.readFileSync(f, "utf8").match(re) || []).map(m => `${path.relative(path.join(HUB, "..", ".."), f)}: ${m}`));

test("the hub runs statecheck.cjs after every event, on a resume, when it builds the folder, and after an upgrade, and no step runs node --check on state.js", () => {
  const skill = text("SKILL.md");
  const event = lineOf(skill.slice(skill.indexOf("After every event:")), "- Update `state.js`");
  assert.ok(event.includes(`Run \`${RUN}\`.`), event);
  assert.match(skill.slice(skill.indexOf("After every event:")), /^After every event:\n\n(- [^\n]*\n)+\n\*\*Checking `state\.js`\.\*\*/);
  assert.ok(resumeBullets().some(l => l.includes(`\`${RUN} --resume\``)), "no Resume bullet runs it");
  const step5 = text("references/start.md").match(/\n5\. \*\*Build the folder\.\*\*[\s\S]*?\n6\. /)[0];
  assert.ok(step5.includes(`in one edit, replacing the template's sample values, and run \`${RUN}\``), step5);
  // Sub-step 4 is Orca's: claude-app.md replaces the five sidebar sub-steps, so step 5's own text runs it too.
  const own = lineOf(text("references/start.md"), "5. **Build the folder.**"), at = s => own.indexOf(s);
  assert.ok(at(`Then run \`${RUN}\``) > at("set `protocolFrom`") && at(`Then run \`${RUN}\``) < at("Start the live sync"), own);
  const v2 = text("references/upgrade.md").match(/\n## To v: 2[^\n]*\n([\s\S]*?)\n## /)[1];
  assert.ok(lineOf(v2, "   - Run ").includes(`Run \`${RUN}\``), v2);
  const comment = text("templates/state.js").match(/^\/\*[\s\S]*?\*\//)[0];
  assert.ok(comment.includes(`After each edit run \`${RUN}\``), comment);
  // Not in one step anywhere: an instruction to run it, or to check state.js with it.
  assert.deepStrictEqual(said(/run `node --check|node --check `?(<hub>\/)?state\.js/gi), []);
});

test("the Resume step passes --resume on every run until one prints ok:, and says that it ends the saved copies' generation", () => {
  const bullets = resumeBullets(), at = bullets.findIndex(l => l.includes("statecheck.cjs"));
  assert.ok(at > 0, "no Resume bullet after the first runs statecheck.cjs");
  // Right after the bullet that runs trimlog.cjs and archive.cjs, so the check reads what they left, before state.js is read.
  assert.ok(bullets[at - 1].startsWith("   - Run `node <this skill's folder>/scripts/trimlog.cjs <hub>` first"), bullets[at - 1]);
  assert.ok(bullets[at - 1].includes("Read `state.js` and `spec.md` once the check below printed `ok:`."), bullets[at - 1]);
  assert.ok(!bullets[at - 1].includes("No `v: 2`"), "state.js is read, and upgraded, before the check");
  assert.ok(bullets[at + 1].startsWith("   - Stop-list steps, before the next bullet"), bullets[at + 1]);
  assert.ok(bullets[at + 2].startsWith("   - No `v: 2`, or no `hubWorktree`"), bullets[at + 2]);
  const bullet = bullets[at];
  assert.ok(bullet.startsWith(`   - Run \`${RUN} --resume\` ("Checking \`state.js\`" below), and never go on from a refused file.`), bullet);
  assert.ok(bullet.includes("Pass `--resume` on every run until one prints `ok:`, and on no other: it ends the copies' generation and prints every warning again."), bullet);
  // Its own bullet, so the first one stays under the long-line limit (tests/size-budget.test.cjs).
  for (const l of bullets.slice(0, at + 1)) assert.ok([...l].length <= 1500, `${[...l].length} characters: ${l.slice(0, 60)}`);
  // No other step passes it: only the Resume step ends the generation. staging.md names that run for what it says of a review that was cut off, and gives no command.
  assert.deepStrictEqual(said(/statecheck\.cjs[^\n`]*--resume/g).filter(l => !l.startsWith("skills/hub/scripts/")).sort(), ["skills/hub/SKILL.md: statecheck.cjs <hub> --resume", "skills/hub/references/staging.md: statecheck.cjs --resume"]);
});

test("the hub fixes and runs again on refused:, goes on after warn:, and copies back a saved copy when state.js is gone or its fix does not hold", () => {
  const para = checking();
  const skill = text("SKILL.md");
  assert.ok(skill.indexOf(para) > skill.indexOf("After every event:") && skill.indexOf(para) < skill.indexOf("\n## What goes to whom"), "Checking state.js is not after the event bullets");
  assert.ok(para.includes("Act on the first line `statecheck.cjs` prints, even when the same command wrote the file."), para);
  assert.ok(para.includes("`refused:`: fix what each `problem:` line names and run it again; never go on from a refused file."), para);
  assert.ok(para.includes("A `warn:` line is no reason to stop or to ask the developer: fix it if it is your slip, and go on."), para);
  // One line is no slip and is owed to the developer (#773).
  assert.ok(para.includes("One about `HIGH-TOLD` is a message you owe the developer, at `high` too."), para);
  assert.ok(para.includes("When `state.js` is gone, or a `problem:` line is back on the run right after your fix, copy one back by [dashboard.md](references/dashboard.md), \"state.good.js\"."), para);
  assert.ok(para.includes("A `refused:` with no `problem:` line, or no first line, is not about `state.js`: fix the command, or log it, tell the developer at the next checkpoint, and go on."), para);
  // --gone is named for one case only, in one place.
  assert.ok(para.includes("`--gone <id>` is only for an item the developer cut."), para);
  assert.deepStrictEqual(said(/[^\n]*--gone[^\n]*/g).filter(l => !l.startsWith("skills/hub/scripts/statecheck.cjs") && !l.startsWith("skills/AGENTS.md")).length, 1);
  const copy = restore();
  // SKILL.md owns the trigger and the table owns "never edited": the section only points back.
  assert.ok(copy.startsWith("\nWhen \"Checking `state.js`\" in [SKILL.md](../SKILL.md) sends you here, copy back the newest copy that is there: `state.good.js`, else `state.good.1.js`, else `state.good.2.js`"), copy);
  assert.doesNotMatch(copy, /When `state\.js` is gone|Never edit them/);
  assert.ok(copy.includes("If a `problem:` line is back on the run right after your fix while you redo that event, do not copy back again: tell the developer what it says, and wait for their answer."), copy);
  assert.ok(copy.includes("the state of the PR of each item in `pr` or `ready` (`gh pr view <n> --json state`"), copy);
  assert.ok(copy.includes("the messages after its `lastMsgId` (`lastMsgAt` on the Claude app). Then redo the edit of the event you were handling."), copy);
  assert.ok(copy.includes("Tell the developer that you copied it back."), copy);
  assert.ok(copy.includes("Ask the developer again for every approval or answer that the copy does not show"), copy);
  assert.ok(copy.includes("Run the check again."), copy);
  // The copies are named by file, never by their times: a copy's mtime is when its generation began (the header).
  assert.doesNotMatch(copy + para, /minute|mtime|\bago\b|older than|time it/i);
});

test("the hub folder table names the saved copies as statecheck.cjs's, never edited by the hub", () => {
  const table = lineOf(text("SKILL.md"), "| `state.good.js`, `state.good.1.js`, `state.good.2.js` |");
  assert.match(table, /^\| `state\.good\.js`, `state\.good\.1\.js`, `state\.good\.2\.js` \| `statecheck\.cjs`: [^\n|]*never edited by you \|$/, "the hub folder table has no row for the saved copies");
  // A folder whose state.js is gone is a hub that ran, not one that was only prepared.
  const step1 = lineOf(text("SKILL.md"), "1. **Find the hub.**");
  // findhub.cjs prints it as `saved:`, and as `prepared:` only a folder with neither file (tests/findhub.test.cjs).
  assert.ok(step1.includes("count its `open:`, `saved:`, and `unreadable:` lines (read that file first): one is this hub;"), step1);
  const row = lineOf(fs.readFileSync(path.join(HUB, "..", "AGENTS.md"), "utf8"), "| `statecheck.cjs` |");
  assert.doesNotMatch(row, /no instruction names it yet/);
  assert.ok(row.includes("The hub runs it after every edit of `state.js`, with `--resume` on a resume"), row);
  // The contributor guide names each time the hub reads dashboard.md, the section this change adds included.
  const guide = lineOf(fs.readFileSync(path.join(HUB, "..", "AGENTS.md"), "utf8"), "| `dashboard.md` |");
  assert.ok(guide.endsWith("; and when it copies back a saved `state.js` (\"state.good.js\") |"), guide);
});

test("start.md step 5 takes the first state.js's updatedAt and first log line from the clock", () => {
  const step5 = lineOf(text("references/start.md"), "5. **Build the folder.**");
  assert.ok(step5.includes("with `updatedAt` and its first `log` line from the clock, read in the command that writes it or in one right before"), step5);
});

test("a state.js copied back from state.good.js passes and moves no copy", () => {
  const S = plan(), dir = hub(state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  later(dir, 30);
  S.log.unshift("edit");
  put(dir, state(S));
  assert.deepStrictEqual(check(dir), [0, PLAN]);
  const before = saved(dir);
  fs.rmSync(path.join(dir, "state.js"));
  assert.deepStrictEqual(check(dir), [2, "refused: 1 problem in state.js", "problem: state.js: it cannot be read (ENOENT)"]);
  fs.copyFileSync(path.join(dir, "state.good.js"), path.join(dir, "state.js"));
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, PLAN]);
  assert.deepStrictEqual(saved(dir), before);
});

test("a hash warning is answered only by putting back a value the hub dropped: no hash is computed, nothing starts, and the item's own steps end it", () => {
  const para = checking();
  assert.ok(para.includes("A `warn:` line is no reason to stop or to ask the developer: fix it if it is your slip, and go on. For one about `reviewedDiff` or `walkDiff`, put back only what it says `state.good.js` had, and start nothing: its review, walkthrough approval, or merge ends it."), para);
  // No step of its own: nothing computes a hash, sets reviewPending, empties a field, starts a review, or asks a worker
  // because of one. What it puts back is the value the warning line gives (statecheck.cjs, emptied()).
  const rule = para.slice(para.indexOf("For one about `reviewedDiff` or `walkDiff`"));
  assert.doesNotMatch(rule.slice(0, rule.indexOf("ends it.") + 8), /reviewPending|empty|send|ask|compute/);
  assert.match(fs.readFileSync(path.join(HUB, "scripts", "statecheck.cjs"), "utf8"), /`warn: \$\{item\.id\}: \$\{k\} was \$\{show\(old\[k\]\)\} in state\.good\.js and is now empty`/);
  assert.deepStrictEqual(said(/Hash warnings/g), []);
  assert.doesNotMatch(text("references/dashboard.md"), /\n## Hash warnings\n/);
  // Where the skill already reviews such an item: the step that reviews on a green worker_done when reviewedDiff is empty
  // or reviewPending is set, and the merge preflight the hub runs, mergecheck.cjs, which compares the changed lines with
  // reviewedDiff before any merge (merging.md).
  assert.match(text("SKILL.md"), /\n1\. `reviewPending` set or `reviewedDiff` empty \(an upgraded item\): review it/);
  assert.match(text("references/merging.md"), /\n- Hash differs from `reviewedDiff`: the PR's own lines changed after the review\. It gets a new walkthrough round and a review first/);
  // Until then a resume prints it again (the Resume bullet that runs the check), and a merged item leaves state.js for archive.js.
  assert.ok(resumeBullets().some(l => l.includes("it ends the copies' generation and prints every warning again.")));
});

test("a ghUser is a warning a resume prints again: the hub's own commands do not read state.js", () => {
  const line = "warn: ghUser: this hub asks GitHub as joy_corp, not as gh's active account: run preflight.cjs with --gh-user joy_corp, and start each gh command of yours with its token (references/start.md, \"Another gh account\")";
  const ok = "ok: 1 item in 1 lane, 1 worker row, 0 decisions", dir = hub(state({ ...small(), ghUser: "joy_corp" }));
  assert.deepStrictEqual(check(dir), [0, ok, line], "when it is new");
  assert.deepStrictEqual(check(dir), [0, ok], "not at every check");
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, ok, line], "and again on a resume");
  for (const bad of ["--web", "joy smith", 42]) {
    assert.deepStrictEqual(checks(state({ ...small(), ghUser: bad })), [0, ok, `warn: ghUser: it is ${JSON.stringify(bad)}, not a GitHub login: name an account that gh auth status lists`], JSON.stringify(bad));
  }
  assert.deepStrictEqual(checks(state({ ...small(), ghUser: "" })), [0, ok]);
});

// #773: a hub that resumed or compacted with an older record passed over the sentence of SKILL.md that asks for what is new,
// and one added `told` without a word to the developer. The check that every hub runs says it, with the words, until the record is right.
for (const [channel, root] of [["Stable", HUB], ["Canary", path.join(HUB, "..", "..", "canary", "skills", "hub")]]) {
  const skill = fs.readFileSync(path.join(root, "SKILL.md"), "utf8"), now = Number((skill.match(/`told` is the number of the text above, now (\d+)\./) || [])[1]);
  const ok = "ok: 1 item in 1 lane, 1 worker row, 1 decision", record = told => ({ id: "HIGH-TOLD", ...(told === undefined ? {} : { told }), status: "answered", by: "hub", text: "Told the developer what High allows", answer: "x" });
  const high = (told, more = {}) => state({ ...small(), runId: "run_1", autonomy: "high", decisions: [record(told)], ...more });
  const run = (dir, args = []) => node(path.join(root, "scripts", "statecheck.cjs"), dir, ...args).stdout.split("\n").filter(Boolean);

  test(`${channel}: at high, an older record of what High allows warns with what is new, on every run until the record holds the present number`, () => {
    const dir = hub(high()), first = run(dir), line = first[1] || "";
    assert.strictEqual(first[0], ok);
    assert.match(line, /^warn: HIGH-TOLD: /, "an older record says nothing");
    // The number is the one of SKILL.md, whose text a test of skill-text.test.cjs holds to it.
    assert.ok(line.includes(`now ${now})`) && line.includes(`told: ${now} `), line);
    // What #763 added, in words the hub can send, before the whole.
    const news = line.indexOf("It begins with what is new, in their language: \"Since I last told you what the level high allows, it allows more."), whole = line.indexOf("Then it says the whole (SKILL.md, \"Telling the developer what High allows\")");
    assert.ok(news > 0 && whole > news, line);
    const said = line.slice(news, whole);
    assert.ok(said.includes("An `rm` has an allow rule of its own, so in auto mode it runs without Claude Code's classifier."), said);
    assert.ok(said.includes("When only the whole of a worker's refused line matched a rule, I let the worker run a harmless `rm` by myself."), said);
    assert.ok(line.includes("`told` without that message tells them nothing"), "a hub added the number and told nobody");
    // Again after a compaction, where the hub passes no --resume and the copy of the run already had the record.
    assert.deepStrictEqual([run(dir), run(dir), run(dir, ["--resume"])], [first, first, first]);
    put(dir, high(now));
    assert.deepStrictEqual([run(dir), run(dir, ["--resume"])], [[ok], [ok]], "the present number still warns");
  });

  test(`${channel}: what High allows warns for no record, for no newer one, at no other level, and in no closed hub`, () => {
    const none = run(hub(state({ ...small(), autonomy: "high" })));
    assert.deepStrictEqual(none, ["ok: 1 item in 1 lane, 1 worker row, 0 decisions"], "a hub that starts at high has not told yet");
    for (const src of [high(now + 1), high(undefined, { autonomy: "medium" }), high(undefined, { autonomy: undefined }), high(undefined, { closed: true })]) assert.deepStrictEqual(run(hub(src)), [ok]);
    for (const old of [1, null, "x"]) assert.match(run(hub(high(old)))[1] || "", /^warn: HIGH-TOLD: /, JSON.stringify(old));
  });
}

for (const [channel, root] of [["Stable", HUB], ["Canary", path.join(HUB, "..", "..", "canary", "skills", "hub")]]) {
  const run = (dir, args = []) => { const r = node(path.join(root, "scripts", "statecheck.cjs"), dir, ...args); return [r.status, ...r.stdout.split("\n").filter(Boolean)]; };
  const with_ = (decisions, more = {}) => state({ ...small(), runId: "run_1", decisions, ...more }), d = (id, status, more = {}) => ({ id, status, text: `${id} ${status}`, ...more });
  const open = (id, n = 2) => `problem: ${id}: id is used by ${n} open decisions: an answer to one of them on the page counts for the first: give each an id of its own`;
  const fixed = (id, what, n = 2) => `problem: ${id}: id is used by ${n} open decisions: an answer to one of them on the page counts for the first: keep the current one open, and set each other one to answered, with an answer that says it was replaced: ${id} is a fixed name, and under another id it is no ${what} to the pages`;
  const cut = (id, who = "decisions[0] (move)", limit = "") => `problem: ${id}: id is used by 2 decisions: the last one hides the others: ${who} keeps its number, and each other one, in the order they stand, gets a number of its own, above the highest that state.js and archive.js hold${limit && `, and ${limit} in place of a limit it has, so that planLimit stays`} (references/staging.md, "Stage review")`;
  const move = { verdict: "move", to: 2, moved: ["B1"], items: [] };

  // #909: the page and the sync find an open decision by its id and take the first, and stageplan.cjs keeps the last CUT-<k> of an id.
  test(`${channel}: two open decisions with one id are refused, and so are two CUT-<k> records of one number`, () => {
    for (const [decisions, ...says] of [
      [[d("S3", "open"), d("S3", "open")], open("S3")],
      [[d("PLAN", "open"), d("Q1", "open"), d("PLAN", "open"), d("PLAN", "answered"), d("PLAN", "open")], fixed("PLAN", "plan", 3)],
      [[d("CODE-A_1-b", "open", { unit: 1 }), d("CODE-A_1-b", "open", { unit: 2 })], fixed("CODE-A_1-b", "change that waits for its commit")],
      [[d(3, "open"), d("3", "open")], open("3")],
      [[d("CUT-1", "answered", move), d("CUT-1", "answered", move)], cut("CUT-1")],
      [[d("CUT-2", "answered", move), d("CUT-2", "open"), d("S3", "open"), d("S3", "open")], cut("CUT-2"), open("S3")],
    ]) for (const args of [[], ["--resume"]]) assert.deepStrictEqual(run(hub(with_(decisions)), args).slice(0, 2 + says.length), [2, `refused: ${says.length} problem${says.length > 1 ? "s" : ""} in state.js`, ...says], JSON.stringify(decisions));
  });

  // #954: each line names an edit that ends it.
  test(`${channel}: a hub that does what the line about a doubled id says gets ok, and keeps its limit`, () => {
    const ok = n => [0, `ok: 1 item in 1 lane, 1 worker row, ${n} decisions`], stage = { project: "Night mode", stage: 1, stages: 2 }, MOVES = { to: 2, moved: [], items: [] };
    // What each kind of record makes of the limit before it, in the form of staging.md, "The record".
    const KIND = { keep: n => ({ verdict: "keep", limit: n + 7, items: [] }), move: n => ({ verdict: "move", limit: n, ...MOVES }), hubKeep: n => ({ by: "hub", verdict: "keep", limit: n + 5, items: [] }), hubMove: n => ({ by: "hub", verdict: "move", limit: n, ...MOVES }) };
    const dirOf = (decisions, planLimit, archived) => {
      const dir = path.join(hub(""), "night-s1-part");
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, "..", "night.project.md"), "");
      fs.writeFileSync(path.join(dir, "spec.md"), "Project: night.project.md · stage 1 of 2\n");
      if (archived) fs.writeFileSync(path.join(dir, "archive.js"), `window.HUB_ARCHIVE = ${JSON.stringify({ items: {}, decisions: archived, workers: [] })};\n`);
      put(dir, with_(decisions, { ...stage, planLimit }));
      return dir;
    };
    // The edit the line names, done to the letter; null where it leaves the choice to the developer.
    const follow = (line, decisions, top) => {
      const [, at] = /: decisions\[(\d+)\] \([^)]*\) keeps its number/.exec(line) || [], [, limit] = /, and (\d+) in place of a limit it has/.exec(line) || [];
      return at === undefined ? null : decisions.map((r, n) => r.id !== "CUT-1" || n === Number(at) ? r : { ...r, id: `CUT-${++top}`, ...(limit && "limit" in r ? { limit: Number(limit) } : {}) });
    };
    // Every history of three records that passes, with the second one under the number of the first: the slip of a hub.
    const asks = [], kinds = Object.keys(KIND);
    for (const a of kinds) for (const b of kinds) for (const c of ["keep", "hubKeep", "hubMove"]) for (const inArchive of c === "keep" && a === "keep" ? [false, true] : [false]) {
      if ([a, b, c].filter(k => k === "hubKeep").length > 1) continue;
      let limit = 15;
      const [r1, r2, r3] = [a, b, c].map((k, n) => { const r = d(["CUT-1", "CUT-1", "CUT-2"][n], "answered", KIND[k](limit)); limit = r.limit; return r; });
      const rows = inArchive ? [r1, r2] : [r1, r2, r3], dir = dirOf(rows, limit, inArchive && [r3]), says = run(dir), next = follow(says[2], rows, 2);
      assert.deepStrictEqual(says.slice(0, 2), [2, "refused: 1 problem in state.js"], [a, b, c].join());
      if (!next) { asks.push([a, b, c].join()); assert.match(says[2], new RegExp(`^problem: CUT-1: .*no numbering of them passes with planLimit at ${limit}: ask the developer which one holds, and change no record and no limit before they answer`)); continue; }
      put(dir, with_(next, { ...stage, planLimit: limit }));
      assert.deepStrictEqual(run(dir), ok(rows.length), `${[a, b, c].join()}: ${says[2]}`);
    }
    // A raise the hub took alone is by 5 over the record before it: in these it fits neither under the first number nor above the highest.
    assert.deepStrictEqual([...new Set(asks)], ["keep,hubKeep,keep", "keep,hubKeep,hubMove", "hubKeep,keep,hubMove"]);
    const keep = (id, limit) => d(id, "answered", { verdict: "keep", limit, items: [] }), one = (decisions, planLimit, line, before) => {
      const dir = dirOf(before || decisions, planLimit);
      if (before) { assert.strictEqual(run(dir)[0], 0); put(dir, with_(decisions, { ...stage, planLimit })); }
      assert.deepStrictEqual(run(dir), [2, "refused: 1 problem in state.js", line]);
      const next = follow(line, decisions, Math.max(...decisions.map(r => Number(r.id.slice(4)))));
      if (next) { put(dir, with_(next, { ...stage, planLimit })); assert.deepStrictEqual(run(dir), ok(decisions.length)); }
    };
    one([keep("CUT-1", 20), d("CUT-1", "answered", move)], 20, cut("CUT-1", "decisions[0] (keep, limit 20)")); // the last one hides the limit: no word that planLimit is wrong
    one([keep("CUT-1", 20), d("CUT-1", "open", { ...move, moved: [] })], 20, cut("CUT-1", "decisions[0] (keep, limit 20)"), [keep("CUT-1", 20)]);
    one([keep("CUT-1", 20), keep("CUT-2", 25), keep("CUT-1", 30)], 30, cut("CUT-1", "decisions[0] (keep, limit 20)")); // the newest keeps its limit
    one([d("CUT-1", "answered", KIND.move(20)), keep("CUT-1", 20), keep("CUT-2", 25)], 25, cut("CUT-1", "decisions[1] (keep, limit 20)", 25), [keep("CUT-1", 20), keep("CUT-2", 25)]); // the saved copy knows which one had the number
    // A limit the developer set and planLimit never got: no line may take it out of its record.
    const unsure = n => `problem: CUT-1: id is used by 2 decisions: the last one hides the others: no numbering of them passes with planLimit at ${n}: ask the developer which one holds, and change no record and no limit before they answer (references/staging.md, "Stage review")`;
    one([keep("CUT-1", 20), keep("CUT-1", 25)], 20, unsure(20));
    one([keep("CUT-1", 20), keep("CUT-2", 25), keep("CUT-1", 30)], 25, unsure(25));
    for (const [id, what] of [["PLAN", "plan"], ["CODE-A_1-b", "change that waits for its commit"]]) {
      const dir = hub(with_([d(id, "open", { unit: 1 }), d(id, "open", { unit: 2 })]));
      assert.strictEqual(run(dir)[2], fixed(id, what));
      put(dir, with_([d(id, "answered", { unit: 1, answer: "Replaced" }), d(id, "open", { unit: 2 })]));
      assert.deepStrictEqual(run(dir).slice(0, 2), ok(2));
    }
  });

  // spec-change.md: a line that changes a second time gets a second decision under the same ID, and the earlier one stays.
  test(`${channel}: decisions that may share an id pass without a word`, () => {
    for (const decisions of [
      [d("S3", "answered"), d("S3", "answered")], [d("S3", "answered"), d("S3", "open")], [d("S3", "watching"), d("S3", "open")],
      [d(undefined, "open"), d(undefined, "open"), d("", "open"), d("", "open"), d(null, "open")], [d("Q 1", "open"), d("Q 1", "open", { text: "Another" })],
    ]) assert.deepStrictEqual(run(hub(with_(decisions)), ["--resume"]), [0, `ok: 1 item in 1 lane, 1 worker row, ${decisions.length} decisions`], JSON.stringify(decisions));
    // archive.cjs moves the first decision about a line, and one that was cut short leaves a decision in both files.
    const dir = hub(with_([d("S3", "open"), d("CUT-1", "answered", move)]));
    fs.writeFileSync(path.join(dir, "archive.js"), `window.HUB_ARCHIVE = ${JSON.stringify({ items: {}, decisions: [d("S3", "open"), d("S3", "answered"), d("CUT-1", "answered", move)], workers: [] })};\n`);
    assert.deepStrictEqual(run(dir), [0, "ok: 1 item in 1 lane, 1 worker row, 2 decisions"]);
  });

  test(`${channel}: a hub whose saved copy holds a CUT-<k> twice passes once each record has a number of its own`, () => {
    const keep = { by: "hub", verdict: "keep", limit: 20, items: [] }, first = d("CUT-1", "answered", { verdict: "keep", limit: 18, items: [] }), last = d("CUT-1", "answered", move), dir = hub("");
    put(dir, with_([first, last], { planLimit: 18 }));
    assert.strictEqual(run(dir)[0], 2);
    fs.copyFileSync(path.join(dir, "state.js"), path.join(dir, "state.good.js"));
    put(dir, with_([first, { ...last, id: "CUT-2" }], { planLimit: 18 }));
    assert.deepStrictEqual(run(dir, ["--resume"]), [0, "ok: 1 item in 1 lane, 1 worker row, 2 decisions"]);
    // The copy is clean from then on, and an answered record does not change.
    put(dir, with_([{ ...first, ...keep }, { ...last, id: "CUT-2" }], { planLimit: 18 }));
    assert.strictEqual(run(dir)[0], 2);
  });

  // #910: since #823 the ticket of an open pull request has the button too.
  test(`${channel}: a walkthrough that waits without reviewedDiff or reviewHead warns with a pull request as without one`, () => {
    const says = (o, more = {}) => run(hub(state({ ...small(), autonomy: "low", lanes: [{ name: "Base", countsAsPr: true, items: [{ id: "N1", status: "walk", walkthrough: "N1-w1", ...o }] }], workers: [{ item: "N1", tone: "support" }], ...more })));
    const ok = "ok: 1 item in 1 lane, 1 worker row, 0 decisions", warn = k => `warn: N1: it waits for the walkthrough approval without ${k}: the page shows no Approve button until it is set`;
    for (const pr of [{}, { pr: 12 }]) {
      assert.deepStrictEqual(says({ ...pr, reviewedDiff: HASH }), [0, ok, warn("reviewHead")]);
      assert.deepStrictEqual(says({ ...pr, reviewHead: "abc1234" }, { autonomy: "very-low" }), [0, ok, warn("reviewedDiff")]);
      assert.deepStrictEqual(says({ ...pr, reviewedDiff: HASH, reviewHead: "abc1234" }), [0, ok]);
      for (const level of ["medium", "high"]) assert.deepStrictEqual(says({ ...pr, reviewedDiff: HASH }, { autonomy: level }), [0, ok], level);
      // What an open pull request holds before its walkthrough passed a review, and after the approval.
      for (const o of [{ status: "pr", walkPending: true }, { status: "ready", walkPending: true, reviewPending: true }, { status: "review" }]) assert.ok(!says({ ...pr, ...o }).join("\n").includes("walkthrough approval"), JSON.stringify(o));
      assert.deepStrictEqual(says({ ...pr, walkApproved: "N1-w1", walkDiff: HASH }), [0, ok]);
    }
  });
}
