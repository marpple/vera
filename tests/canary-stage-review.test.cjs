"use strict";
// The Canary experiment stage-review. A hub counts the PR items that passed through it and the ones it plans, and holds both
// against planLimit in state.js. The preview's startcheck.cjs holds the start that would take one PR more through the hub than
// that limit, and every item a CUT-<k> decision moves to another stage; its statecheck.cjs refuses a limit that moved without
// its record, a record that changed once it was answered, a count that dropped, and an item that left for another stage
// before the project file held it (--moved). A hub
// from an older version, with no planLimit, is never held, and for a state.js without planLimit and without a CUT-<k> both
// scripts print what the Stable ones print. The preview's staging.md holds the rule, "Stage review", and every place that
// changes a running plan sends the hub there. Stable keeps "A plan that grew".
// The case behind it: stage 2 of a project, estimated at about 15 PRs, took 51 through one hub and then split one item
// into eight, and nothing but a sentence in staging.md stood in its way. The last tests replay it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), HUB = path.join(ROOT, "canary", "skills", "hub"), STABLE = path.join(ROOT, "skills", "hub");
const READ = 'references/staging.md, "Stage review"';
const HOLD = ". This ok holds the place for 60 s: start the item within them, or run this again";
const read = (f, from = HUB) => fs.readFileSync(path.join(from, f), "utf8");

// A folder that holds hub folders, removed after the test. hub(name, S) makes one with S as its state.js; put writes it again.
// A stage hub is one by its files too: the first line of its spec.md names the project file, which stands beside its folder.
const put = (dir, S) => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S, null, 1)};\n`);
function folders(t) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-stage-review-")));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  return { top, hub(name, S) {
    const dir = path.join(top, name);
    fs.mkdirSync(dir);
    put(dir, S);
    if (S.project && Number.isInteger(S.stage)) {
      fs.writeFileSync(path.join(dir, "spec.md"), `Project: shop.project.md · stage ${S.stage} of ${S.stages}\n\n# Spec\n`);
      fs.writeFileSync(path.join(top, "shop.project.md"), projectFile());
    }
    return dir;
  } };
}
const archive = (dir, A) => fs.writeFileSync(path.join(dir, "archive.js"), `window.HUB_ARCHIVE = ${JSON.stringify({ items: {}, decisions: [], workers: [], ...A })};\n`);
// state.js as a script left it.
const load = dir => { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "state.js"), "utf8"), c); return JSON.parse(JSON.stringify(c.window.HUB_STATE)); };

// The exit code of a script, then each line it printed. The limit ends a script that never comes back.
function node(script, args, from = HUB) {
  const r = spawnSync(process.execPath, [path.join(from, "scripts", script), ...args], { encoding: "utf8", timeout: 30000, killSignal: "SIGKILL" });
  return [r.status, ...r.stdout.split("\n").filter(Boolean)];
}
const places = (dir, from) => node("startcheck.cjs", [dir], from);
const start = (dir, id, from) => node("startcheck.cjs", [dir, id, dir], from); // no item here stacks, so the repo path is never read
const check = (dir, args = [], from) => node("statecheck.cjs", [dir, ...args], from);

const item = (id, status = "todo", more = {}) => ({ id, title: `Title of ${id}`, status, ...(status === "todo" ? { ext: "Waits for its turn" } : {}), ...more });
const many = (prefix, n, status) => Array.from({ length: n }, (_, k) => item(`${prefix}${k + 1}`, status));
const lane = (name, items, countsAsPr = true) => ({ name, countsAsPr, items });
const row = (id, tone = "done") => ({ lane: "Work", item: id, worktree: `shop-${id.toLowerCase()}`, state: tone === "done" ? "Cleaned up" : "Writing the code", tone });
const hubState = more => ({ v: 2, runId: "run_1", title: "Shop", workerCap: 3, baseBranch: "main", hashForm: 2, autonomy: "high", lanes: [], workers: [], decisions: [], log: [], ...more });
const cut = (k, more) => ({ id: `CUT-${k}`, status: "answered", items: [], text: "The numbers, and why here.", answer: "The conclusion.", ...more });
const REVIEW = { id: "STAGE-REVIEW", status: "watching", text: "N3 splits in eight." }; // as the first form of the rule wrote it
const marks = k => ({ ...REVIEW, cut: `CUT-${k}` }); // the mark names the record its review writes
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const OK = S => `ok: ${count(S.lanes.flatMap(l => l.items).length, "item")} in ${count(S.lanes.length, "lane")}, ${count(S.workers.length, "worker row")}, ${count(S.decisions.length, "decision")}`;
const refused = (...problems) => [2, `refused: ${count(problems.length, "problem")} in state.js`, ...problems];
const over = (id, n, limit) => `held: ${id} would be PR ${n} through this hub, over its limit of ${limit}: ${READ}`;
const starts = id => `ok: ${id} waits for no unmerged item: it starts from main${HOLD}`;
const owed = (n, limit, what = `a stage review is owed (${READ})`) => `; plan: ${n} PR items are planned through this hub, over its limit of ${limit}: ${what}`;
const OWED = (n, limit) => `warn: planLimit: ${n} PR items are planned through this hub, over its limit of ${limit}, and no CUT-<k> decision is open and no STAGE-REVIEW marks a review: a stage review is owed (${READ})`;

// Fourteen PRs have passed through this hub: twelve merged, one in work, one in review. T1 is the fifteenth, and the last.
// The lanes: 0 another owner's, 1 the work, 2 T1 alone, 3 on hold.
const fourteen = (more = {}) => hubState({ planLimit: 15, lanes: [lane("Earlier (another owner)", [item("P30", "merged")], false),
  lane("Work", [...many("M", 12, "merged"), item("A1", "active"), item("R1", "review")]), lane("Next", [item("T1")]), lane("On hold", [], false)],
  workers: [row("A1", "active"), row("R1", "support")], ...more });
// Fifteen: one more, with its PR open. Every further start is one over a limit of 15, and with T1 sixteen are planned.
const fifteen = (more = {}) => { const S = fourteen(more); S.lanes[1].items.push(item("B1", "pr")); return S; };
const staged = { project: "Shop", stage: 2, stages: 5 };

test("passed through counts each PR item that started or is done, once, wherever it is now", t => {
  const { hub } = folders(t);
  let n = 0;
  const run = (change, A) => { const S = fourteen(); change(S); const dir = hub(`h${n++}`, S); if (A) archive(dir, A); return dir; };
  const FIFTEENTH = [0, starts("T1")], SIXTEENTH = [1, over("T1", 16, 15)];
  assert.deepStrictEqual(start(run(() => {}), "T1"), FIFTEENTH, "twelve merged, one active, one in review");
  for (const [what, change, A, expected] of [
    ["an item past todo in a lane with countsAsPr", S => S.lanes[1].items.push(item("B1", "pr")), null, SIXTEENTH],
    ["an item past todo in another lane", S => S.lanes[0].items.push(item("P31", "pr")), null, FIFTEENTH],
    ["an id of archive.js that is in no lane", () => {}, { items: { X1: { done: "What X1 delivered." } } }, SIXTEENTH],
    ["an id of archive.js whose stub is in its lane", () => {}, { items: { M1: { done: "What M1 delivered." } } }, FIFTEENTH],
    ["an id of archive.js whose stub is in another owner's lane", () => {}, { items: { P30: {} } }, FIFTEENTH],
    ["a parked item with its worker row", S => { S.lanes[3].items.push(item("K1")); S.workers.push(row("K1")); }, null, SIXTEENTH],
    ["a parked item whose worker row is in archive.js", S => S.lanes[3].items.push(item("K1")), { workers: [row("K1")] }, SIXTEENTH],
    ["a parked item that never started", S => S.lanes[3].items.push(item("K1")), null, FIFTEENTH],
    ["an item back in todo that waits for its next worker", S => { S.lanes.push(lane("Later", [item("T2")])); S.workers.push(row("T2")); }, null, SIXTEENTH],
    ["an item in todo that never started", S => S.lanes.push(lane("Later", [item("T2")])), null, FIFTEENTH]
  ]) assert.deepStrictEqual(start(run(change, A), "T1"), expected, what);
});

test("planned is passed through and the todo items of the lanes with countsAsPr, and the places line names it only over the limit", t => {
  const { hub } = folders(t);
  let n = 0;
  const line = S => places(hub(`h${n++}`, S));
  const PLACES = "places: 2 of 3 free; taken by A1; next: T1";
  assert.deepStrictEqual(line(fourteen()), [0, PLACES], "15 planned, at the limit");
  const sixteen = fourteen();
  sixteen.lanes.push(lane("Later", [item("T2")]));
  assert.deepStrictEqual(line(sixteen), [0, `${PLACES}, T2${owed(16, 15)}`]);
  const parked = fourteen();
  parked.lanes[3].items.push(item("K1"), item("K2"));
  assert.deepStrictEqual(line(parked), [0, PLACES], "an item on hold that never started is not planned");
  parked.workers.push(row("K1"), row("K2"));
  assert.deepStrictEqual(line(parked), [0, `${PLACES}${owed(17, 15)}`], "one that started is");
});

test("an item with a worker row is counted already and starts, and a start under way takes the last PR under the limit", t => {
  const { hub } = folders(t);
  const S = fifteen();
  S.lanes.push(lane("Later", [item("T2")]));
  S.workers.push(row("T2"));
  const again = hub("again", S); // 16 have passed, T2 among them
  assert.deepStrictEqual(start(again, "T1"), [1, over("T1", 17, 15)]);
  assert.deepStrictEqual(start(again, "T2"), [0, starts("T2")], "its next worker is no new PR");
  const last = fourteen();
  last.lanes.push(lane("Later", [item("T2")]));
  const two = hub("two", last); // 14 have passed, and two items ask for the fifteenth
  assert.deepStrictEqual(start(two, "T2"), [0, starts("T2")]);
  assert.deepStrictEqual(start(two, "T1"), [1, over("T1", 16, 15)], "the ok of T2 holds the fifteenth while state.js still says todo");
  assert.deepStrictEqual(start(two, "T2"), [0, starts("T2")], "its own ok never holds it");
  // A worker the sync found in the Run, which state.js does not name yet, has passed through as well.
  const found = hub("found", last);
  fs.writeFileSync(path.join(found, "live.js"), `window.HUB_LIVE = ${JSON.stringify({ at: new Date().toISOString(), discovered: { T2: { dispatch: "ctx_t2" } } })};\n`);
  assert.deepStrictEqual(start(found, "T1"), [1, over("T1", 16, 15)]);
});

test("the limit is planLimit, and it moves only with an answered CUT-<k>, in state.js or in archive.js", t => {
  const { hub } = folders(t);
  const at15 = hub("at15", fifteen());
  assert.deepStrictEqual(start(at15, "T1"), [1, over("T1", 16, 15)]);
  assert.deepStrictEqual(check(at15), [0, OK(fifteen()), OWED(16, 15)]);
  // The developer keeps the work in this hub, up to 20.
  const kept = fifteen({ planLimit: 20, decisions: [cut(1, { verdict: "keep", count: 16, limit: 20 })] }), at20 = hub("at20", kept);
  assert.deepStrictEqual(check(at20), [0, OK(kept)]);
  assert.deepStrictEqual(start(at20, "T1"), [0, starts("T1")]);
  // A number alone is no limit: the start is held as before, and the check names the field.
  const alone = hub("alone", fifteen({ planLimit: 20 }));
  assert.deepStrictEqual(start(alone, "T1"), [1, over("T1", 16, 15)]);
  assert.deepStrictEqual(check(alone), [...refused(`problem: planLimit: it is 20, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`), OWED(16, 15)]);
  // An open record moves nothing yet.
  const open = hub("open", fifteen({ planLimit: 15, decisions: [cut(1, { status: "open", verdict: "keep", count: 16, limit: 20 })] }));
  assert.deepStrictEqual(start(open, "T1"), [1, over("T1", 16, 15)]);
  // A stage hub at high keeps the work once, 5 over.
  const once = fifteen({ ...staged, planLimit: 20, decisions: [cut(1, { by: "hub", verdict: "keep", count: 16, limit: 20 })] }), hubKept = hub("once", once);
  assert.deepStrictEqual(check(hubKept), [0, OK(once)]);
  assert.deepStrictEqual(start(hubKept, "T1"), [0, starts("T1")]);
});

test("a record that archive.cjs moved to archive.js still gives the limit", t => {
  const { hub } = folders(t);
  // The answered record kept an item in `items`, so it leaves state.js once that item is merged.
  const S = fifteen({ planLimit: 20, decisions: [cut(1, { verdict: "keep", count: 16, limit: 20, items: ["M1"] })] }), dir = hub("moved", S);
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f));
  assert.deepStrictEqual(check(dir), refused(`problem: CUT-1: it is answered and its items is ["M1"]: an answered CUT-<k> has items: [], so that archive.cjs leaves it in state.js (${READ})`));
  // A hub that went on without the check: the record is out of state.js, and both checks still find it.
  assert.deepStrictEqual(node("archive.cjs", [dir]), [0, "ok: moved 0 items, 1 decision, and 0 worker rows to archive.js"]);
  const after = load(dir);
  assert.deepStrictEqual([after.decisions, after.planLimit], [[], 20], "the record left, and the limit stayed");
  assert.deepStrictEqual(check(dir), [0, OK(after)]);
  assert.deepStrictEqual(start(dir, "T1"), [0, starts("T1")]);
  assert.deepStrictEqual(places(dir), [0, "places: 1 of 3 free; taken by A1, T1 (ok given, not started yet); next: T1"]);
  // Without archive.js the record is gone, and so is the limit it gave.
  fs.rmSync(path.join(dir, "archive.js"));
  assert.deepStrictEqual(check(dir)[2], `problem: planLimit: it is 20, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`);
});

test("an item that a CUT-<k> names in moved is held, while the question is open and once it is answered", t => {
  const { hub } = folders(t);
  const plan = decision => { const S = fourteen({ ...staged, decisions: [decision] }); S.lanes.push(lane("Later", [item("T2")]), lane("Last", [item("T3")])); return S; };
  const leaving = (id, to = "stage 3") => [1, `held: ${id} is leaving for ${to} (CUT-1): ${READ}`];
  const asked = plan(cut(1, { status: "open", verdict: "move", count: 17, limit: 15, to: 3, moved: ["T2", "T3"], items: ["T2", "T3"] })), open = hub("open", asked);
  assert.deepStrictEqual(start(open, "T2"), leaving("T2"));
  assert.deepStrictEqual(start(open, "T3"), leaving("T3"));
  assert.deepStrictEqual(places(open), [0, `places: 2 of 3 free; taken by A1; next: T1, T2, T3${owed(17, 15, "CUT-1 waits for the developer's answer, and starts go on up to the limit")}`]);
  assert.deepStrictEqual(check(open), [0, OK(asked)], "the open question is the developer's to-do, so nothing is owed");
  assert.deepStrictEqual(start(open, "T1"), [0, starts("T1")], "the fifteenth goes on meanwhile");
  // Answered: the move is under way until the items have left state.js.
  const decided = plan(cut(1, { by: "hub", verdict: "move", count: 17, limit: 15, to: 3, moved: ["T2", "T3"] })), half = hub("half", decided);
  const HALF = "T2, T3 are leaving for stage 3 by CUT-1 and still in state.js: go on from step 2 of the move";
  assert.deepStrictEqual(start(half, "T3"), leaving("T3"));
  assert.deepStrictEqual(places(half), [0, `places: 2 of 3 free; taken by A1; next: T1, T2, T3; plan: ${HALF} (${READ})`]);
  assert.deepStrictEqual(check(half), [0, OK(decided), `warn: CUT-1: T2, T3 are in its moved and still in state.js: go on from step 2 of the move, and decide nothing again (${READ})`]);
  assert.deepStrictEqual(check(half), [0, OK(decided)], "said once");
  assert.deepStrictEqual(check(half, ["--resume"]).length, 3, "and again on a resume");
  // A record that names no stage still holds its items.
  const nowhere = hub("nowhere", plan(cut(1, { status: "open", verdict: "insert", count: 17, limit: 15, moved: ["T2"], items: ["T2"] })));
  assert.deepStrictEqual(start(nowhere, "T2"), leaving("T2", "another stage"));
  // The developer answered "keep them here": what the question left in to and moved moves nothing.
  const stays = { ...plan(cut(1, { verdict: "keep", count: 17, limit: 17, to: 3, moved: ["T2", "T3"] })), planLimit: 17 }, kept = hub("kept", stays);
  assert.deepStrictEqual(places(kept), [0, "places: 2 of 3 free; taken by A1; next: T1, T2, T3"]);
  assert.deepStrictEqual(check(kept), [0, OK(stays)]);
  assert.deepStrictEqual(start(kept, "T2"), [0, starts("T2")]);
});

test("an item the developer cut out of a proposed move leaves with --gone, and the refusal names that way", t => {
  const { hub } = folders(t);
  const S = fourteen({ ...staged, decisions: [marks(1), cut(1, { status: "open", verdict: "move", count: 17, to: 3, moved: ["T2", "T3"], items: ["T2", "T3"] })] });
  S.lanes.push(lane("Later", [item("T2")]), lane("Last", [item("T3")]));
  const dir = hub("cut", S);
  assert.deepStrictEqual(check(dir), [0, OK(S)]);
  // Their answer: move T3, and drop T2.
  const answered = { ...S, lanes: S.lanes.filter(l => l.name !== "Later"), decisions: [marks(1), cut(1, { verdict: "move", count: 17, limit: 15, to: 3, moved: ["T3"] })] };
  put(dir, answered);
  const HALF = `warn: CUT-1: T3 is in its moved and still in state.js: go on from step 2 of the move, and decide nothing again (${READ})`;
  assert.deepStrictEqual(check(dir), [...refused(`problem: T2: CUT-1 names it in moved, and it left state.js without --moved: put it back, run this with --moved T2 once the project file holds it, or pass --gone T2 if the developer cut it (${READ})`), HALF]);
  assert.deepStrictEqual(check(dir, ["--moved", "T2"]), [...refused(`problem: T2: --moved: no answered CUT-<k> decision with the verdict move or insert names it in moved: write the record first (${READ})`), HALF], "no record moves it any more");
  assert.deepStrictEqual(check(dir, ["--gone", "T2"]), [0, OK(answered), HALF]);
  // T3 leaves with --gone too, with the project file untouched: it passes, since the developer may cut it, and says what a move needs.
  const both = { ...answered, lanes: answered.lanes.filter(l => l.name !== "Last") };
  put(dir, both);
  assert.strictEqual(check(dir)[0], 2);
  assert.deepStrictEqual(check(dir, ["--gone", "T3"]), [0, OK(both), `warn: T3: --gone: CUT-1 moves it to stage 3: if it moves there, it has to stand in that row of the project file and leave with --moved T3; --gone is for an item the developer cut (${READ})`]);
});

test("the mark of a review names its record, so that a review that was cut off is finished and not begun again", t => {
  const { dir, S } = stageTwo(t);
  const PLACES = "places: 1 of 3 free; taken by W1, W2; next: ", CUTOFF = what => `warn: STAGE-REVIEW: a stage review was cut off${what} (${READ})`;
  let from = S;
  const write = to => decisions => { const now = { ...from, decisions: [...from.decisions, ...decisions] }; put(to, now); return now; };
  const at = write(dir);
  // No record with that id yet: the review goes on.
  const begun = at([marks(3)]);
  assert.deepStrictEqual(places(dir), [0, `${PLACES}N1${owed(59, 51, `go on with the stage review that STAGE-REVIEW marks, which has no CUT-3 yet (${READ})`)}`]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, OK(begun), CUTOFF(", and it has no CUT-3 yet: go on with the review")]);
  // The record is open: the question waits.
  const asked = at([marks(3), cut(3, { status: "open", verdict: "insert", count: 59, to: 6, moved: NEW, items: NEW })]);
  assert.deepStrictEqual(places(dir), [0, `${PLACES}N1${owed(59, 51, "CUT-3 waits for the developer's answer, and starts go on up to the limit")}`]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, OK(asked), CUTOFF(", and CUT-3 is open: it waits for the developer, so show the question again")]);
  // The same stage in a hub whose tail was never in state.js: `moved` is empty and the count is inside the limit. The mark
  // alone tells a move that was cut off from a review that has no conclusion yet.
  const { dir: second, S: full } = stageTwo(t);
  from = without(full);
  const at2 = write(second), places2 = () => places(second), resume2 = () => check(second, ["--resume"]);
  const none = at2([marks(3)]);
  assert.deepStrictEqual(places2(), [0, `${PLACES}none; plan: go on with the stage review that STAGE-REVIEW marks, which has no CUT-3 yet (${READ})`]);
  assert.deepStrictEqual(resume2(), [0, OK(none), CUTOFF(", and it has no CUT-3 yet: go on with the review")]);
  const decided = at2([marks(3), cut(3, { by: "hub", verdict: "insert", count: 59, limit: 51, to: 6, moved: [] })]);
  assert.deepStrictEqual(places2(), [0, `${PLACES}none; plan: CUT-3 is answered and STAGE-REVIEW still marks its review, so finish it and decide nothing again (${READ})`]);
  assert.deepStrictEqual(resume2(), [0, OK(decided), CUTOFF(", and CUT-3 is answered: finish it, and decide nothing again")]);
  // The mark goes when the review is done, and the line is plain again.
  at2([cut(3, { by: "hub", verdict: "insert", count: 59, limit: 51, to: 6, moved: [] })]);
  assert.deepStrictEqual(places2(), [0, `${PLACES}none`]);
  // A mark that names no record, as the first form of the rule wrote it, sends the hub to the review.
  const old = at2([REVIEW, cut(3, { by: "hub", verdict: "insert", count: 59, limit: 51, to: 6, moved: [] })]);
  assert.deepStrictEqual(places2(), [0, `${PLACES}none; plan: go on with the stage review that STAGE-REVIEW marks (${READ})`]);
  assert.deepStrictEqual(resume2(), [0, OK(old), CUTOFF(": go on with it")]);
});

test("the row of a stage names an item as a word of its own, whatever characters the id holds", () => {
  const { holds } = require(path.join(HUB, "scripts", "stageplan.cjs")), row = work => ({ cells: ["6", "Returns", work, "shop-s6-returns"], num: 0, col: 3 });
  assert.strictEqual(holds(row("N1 Title of N1, N.2 Title of N.2"), "N.2"), true);
  assert.strictEqual(holds(row("N12 Title of N12"), "N.2"), false, "a dot in an id is a dot");
  assert.strictEqual(holds(row("N1 Title of N1"), "N"), false);
  assert.strictEqual(holds(row("a(b the odd one"), "a(b"), true, "and no id breaks the search");
  assert.strictEqual(holds({ cells: ["6", "N1", "", "N1"], num: 0, col: 3 }, "N1"), true);
  assert.strictEqual(holds({ cells: ["6", "", "", "N1"], num: 0, col: 3 }, "N1"), false, "the folder's cell does not count");
});

test("the plan's part of the places line comes after next: and before a worker_done that is still counted", t => {
  const { hub } = folders(t);
  const S = fifteen();
  S.lanes.push(lane("Later", [item("T2")]));
  const dir = hub("done", S);
  fs.writeFileSync(path.join(dir, "live.js"), `window.HUB_LIVE = ${JSON.stringify({ at: new Date().toISOString(), stateAt: new Date(fs.statSync(path.join(dir, "state.js")).mtimeMs).toISOString(),
    hub: { count: 1, items: { A1: { count: 1, last: { type: "worker_done", subject: "A1: done" } } } } })};\n`);
  const [code, line] = places(dir);
  assert.strictEqual(code, 0);
  assert.strictEqual(line, `places: 2 of 3 free; taken by A1; next: T1, T2${owed(17, 15)}; A1 sent worker_done and state.js still counts its worker: write its end into state.js, then count again`);
  assert.match(line, /count again$/, "splitting.md tells the hub to count again by the end of the line");
  // A closed hub plans nothing more.
  put(dir, { ...S, closed: true });
  assert.deepStrictEqual(places(dir), [0, "places: 0 of 3 free; taken by A1; next: T1, T2"]);
});

test("a hub from an older version, with no planLimit and no CUT-<k>, is never held and is told its limit only over 15", t => {
  const { hub } = folders(t);
  const old = (todo, more = {}) => { const S = fifteen(more); delete S.planLimit; S.lanes[1].items.push(...many("B", 6, "merged").map(i => ({ ...i, id: `C${i.id}` }))); S.lanes.push(...many("U", todo).map(i => lane(`Lane ${i.id}`, [i]))); return S; };
  const S = old(2), dir = hub("old", S); // 21 have passed, and three wait
  assert.deepStrictEqual(start(dir, "T1"), [0, starts("T1")]);
  assert.deepStrictEqual(start(dir, "U2"), [0, starts("U2")]);
  assert.deepStrictEqual(check(dir), [0, OK(S)], "no warning either");
  const TOLD = `; plan: 24 PR items are planned through this hub, and state.js has no planLimit: write planLimit: 24 and a CUT-1 decision with verdict "base" (${READ})`;
  assert.deepStrictEqual(places(hub("told", S)), [0, `places: 2 of 3 free; taken by A1; next: T1, U1, U2${TOLD}`]);
  // It writes what the line says, in one edit, and the rule holds from then on.
  const given = { ...S, planLimit: 24, decisions: [cut(1, { by: "hub", verdict: "base", count: 24, limit: 24 })] }, now = hub("given", given);
  assert.deepStrictEqual(check(now), [0, OK(given)]);
  assert.deepStrictEqual(places(now), [0, "places: 2 of 3 free; taken by A1; next: T1, U1, U2"]);
  assert.deepStrictEqual(start(now, "U1"), [0, starts("U1")]);
  given.lanes.push(lane("One more", [item("V1")]));
  put(now, given);
  assert.deepStrictEqual(places(now), [0, `places: 1 of 3 free; taken by A1, U1 (ok given, not started yet); next: T1, U1, U2, V1${owed(25, 24)}`]);
  // At 15 or under the line says nothing: the Resume step writes planLimit: 15.
  const few = fourteen();
  delete few.planLimit;
  assert.deepStrictEqual(places(hub("few", few)), [0, "places: 2 of 3 free; taken by A1; next: T1"]);
  // Where nothing has started, no hub writes itself a limit over 15: the line names 15.
  const fresh = hubState({ lanes: many("N", 17).map(i => lane(`Lane ${i.id}`, [i])) });
  assert.match(places(hub("fresh", fresh))[1], new RegExp(`; plan: 17 PR items are planned through this hub, and state\\.js has no planLimit: write planLimit: 15 \\(${READ.replace(/[.]/g, "\\.")}\\)$`));
  assert.deepStrictEqual(start(hub("fresh2", fresh), "N17"), [0, starts("N17")]);
  // A state.js that holds a CUT-<k> is no older hub, with planLimit or without: its limit is 15 until a record moves it.
  const lost = fifteen({ decisions: [cut(1, { status: "open", verdict: "keep", count: 16, limit: 20 })] });
  delete lost.planLimit;
  assert.deepStrictEqual(start(hub("lost", lost), "T1"), [1, over("T1", 16, 15)]);
});

test("statecheck.cjs refuses a record the hub took alone that the rules do not allow", t => {
  const { hub } = folders(t);
  let n = 0;
  const said = S => check(hub(`h${n++}`, { ...S, decisions: [REVIEW, ...S.decisions] })); // the record is written while the review is marked
  const by = more => cut(1, { by: "hub", count: 16, ...more });
  const passes = S => assert.deepStrictEqual(said(S), [0, OK({ ...S, decisions: [REVIEW, ...S.decisions] })]);
  // One keep, 5 over, in a stage hub.
  passes(fifteen({ ...staged, planLimit: 20, decisions: [by({ verdict: "keep", limit: 20 })] }));
  assert.deepStrictEqual(said(fifteen({ ...staged, planLimit: 25, decisions: [by({ verdict: "keep", limit: 25 })] })), refused("problem: CUT-1: its limit is 25, and a keep the hub took alone raises the limit by 5, from 15 to 20",
    `problem: planLimit: it is 25, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`));
  assert.deepStrictEqual(said(fifteen({ ...staged, planLimit: 25, decisions: [by({ verdict: "keep", limit: 20 }), cut(2, { by: "hub", verdict: "keep", count: 21, limit: 25 })] })),
    refused("problem: CUT-2: it is the second keep the hub took alone: a hub raises its limit alone once, so the developer decides this one", `problem: planLimit: it is 25, not 15 or the 20 that CUT-1 gives: the limit moves only with a record (${READ})`));
  // The developer's own records move it as they say, before and after the hub's one.
  passes(fifteen({ ...staged, planLimit: 51, decisions: [by({ verdict: "keep", limit: 20 }), cut(2, { verdict: "keep", count: 21, limit: 51 })] }));
  passes(fifteen({ planLimit: 30, decisions: [cut(1, { verdict: "base", count: 30, limit: 30 })] }));
  // A move and a new stage leave the limit as it is.
  passes(fifteen({ ...staged, decisions: [by({ verdict: "insert", limit: 15, to: 6, moved: [] })] }));
  assert.deepStrictEqual(said(fifteen({ ...staged, planLimit: 18, decisions: [by({ verdict: "move", limit: 18, to: 3, moved: [] })] })), refused("problem: CUT-1: its limit is 18, and only a keep moves the limit, which is 15",
    `problem: planLimit: it is 18, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`));
  // A hub that is not part of a project decides none of the three alone.
  const ALONE = (what, why) => `problem: CUT-1: the hub took ${what} alone, and ${why}: a hub that is not part of a project asks the developer at every level`;
  for (const [verdict, what] of [["keep", "a keep"], ["move", "a move"], ["insert", "a new stage"]]) {
    assert.deepStrictEqual(said(fifteen({ decisions: [by({ verdict, limit: 15 })] })), refused(ALONE(what, "state.js names no stage")), verdict);
  }
  // A number in `stage` makes no stage hub: the first line of spec.md names the project file, and that file is there.
  const keep = fifteen({ ...staged, planLimit: 20, decisions: [REVIEW, by({ verdict: "keep", limit: 20 })] }), bare = hub("bare", keep);
  const NOT = why => refused(ALONE("a keep", why), `problem: planLimit: it is 20, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`);
  assert.deepStrictEqual(check(bare), [0, OK(keep)]);
  fs.rmSync(path.join(bare, "spec.md"));
  assert.deepStrictEqual(check(bare), NOT("spec.md cannot be read (ENOENT)"));
  fs.writeFileSync(path.join(bare, "spec.md"), "# Spec\n\nProject: shop.project.md\n");
  assert.deepStrictEqual(check(bare), NOT("the first line of spec.md names no project file"));
  fs.writeFileSync(path.join(bare, "spec.md"), "Project: other.project.md · stage 2 of 5\n");
  assert.deepStrictEqual(check(bare), NOT("other.project.md cannot be read beside the hub folder (ENOENT)"));
  assert.deepStrictEqual(start(bare, "T1"), [1, over("T1", 16, 15)], "and startcheck.cjs does not count the limit it gave");
  for (const stage of ["", 0, false, "2"]) assert.deepStrictEqual(said({ ...keep, decisions: keep.decisions.slice(1), stage }), NOT("state.js names no stage"), JSON.stringify(stage));
  // A base of the hub's own is for a hub in which work has passed: a new hub has none, whatever another owner merged before it.
  const NEWHUB = refused("problem: CUT-1: the hub wrote a base alone, and nothing has started here: only a hub that started under an older version writes its first limit itself, so the developer decides a limit over 15",
    `problem: planLimit: it is 17, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`);
  const fresh = hubState({ planLimit: 17, lanes: [lane("Work", many("N", 17))], decisions: [by({ verdict: "base", count: 17, limit: 17 })] });
  assert.deepStrictEqual(said(fresh).slice(0, 4), NEWHUB);
  assert.deepStrictEqual(said({ ...fresh, lanes: [lane("Earlier (another owner)", [item("P30", "merged")], false), ...fresh.lanes] }).slice(0, 4), NEWHUB, "as the template's sample has one");
  passes(fifteen({ planLimit: 16, decisions: [by({ verdict: "base", limit: 16 })] }));
  assert.deepStrictEqual(said(fifteen({ planLimit: 15, decisions: [by({ verdict: "keep", limit: "20" })] })), refused('problem: CUT-1: its limit is "20", not a whole number of PRs'));
  assert.deepStrictEqual(said(fifteen({ decisions: [cut(1, { status: "open", verdict: "split", count: 16 })] })), refused('problem: CUT-1: verdict is "split", not one of base, keep, move, insert'), "a word the steps never write");
});

test("an open CUT-<k> may propose no conclusion, and an answered one has a verdict, no by but \"hub\", and no items", t => {
  const { hub } = folders(t);
  let n = 0;
  const state = (decision, more = {}) => fifteen({ ...more, decisions: [marks(1), decision] }), said = S => check(hub(`h${n++}`, S));
  // Step 6 asks with three choices and proposes none of them.
  const asked = state(cut(1, { status: "open", count: 16, options: ["Go on here up to 20", "Go on up to 20 in a new session", "Split off a small stage"], answer: undefined }));
  assert.deepStrictEqual(said(asked), [0, OK(asked)]);
  assert.deepStrictEqual(said(state(cut(1, { count: 16, limit: 15 }))), refused("problem: CUT-1: verdict is missing, not one of base, keep, move, insert"), "the answer has one");
  // A by that is not "hub" is no developer's decision: the record counts as the hub's own, here and in startcheck.cjs.
  for (const who of ["Hub", "hub (high)", true]) {
    const S = state(cut(1, { by: who, verdict: "keep", count: 16, limit: 99 }), { ...staged, planLimit: 99 }), dir = hub(`h${n++}`, S);
    assert.deepStrictEqual(check(dir), refused(`problem: CUT-1: by is ${JSON.stringify(who)}, not "hub", or absent for what the developer decided`, "problem: CUT-1: its limit is 99, and a keep the hub took alone raises the limit by 5, from 15 to 20",
      `problem: planLimit: it is 99, not 15 or the limit of an answered CUT-<k> decision: the limit moves only with a record (${READ})`), String(who));
    assert.deepStrictEqual(start(dir, "T1"), [1, over("T1", 16, 15)]);
  }
  // An answered record keeps no item: with one, archive.cjs would take it out of state.js once that item is merged.
  assert.deepStrictEqual(said(state(cut(1, { verdict: "keep", count: 16, limit: 20, items: ["M1"] }), { planLimit: 20 })),
    refused(`problem: CUT-1: it is answered and its items is ["M1"]: an answered CUT-<k> has items: [], so that archive.cjs leaves it in state.js (${READ})`));
  // The mark names a record by its id.
  assert.deepStrictEqual(said(fourteen({ decisions: [{ ...REVIEW, cut: "the next one" }] })), refused('problem: STAGE-REVIEW: cut is "the next one", not CUT-<k>, the id its record takes'));
});

test("statecheck.cjs refuses a record that moves an item that has started", t => {
  const { hub } = folders(t);
  // T2 waits, A1 is in work, and K1 is parked with the row of the worker it had.
  const plan = (moved, more) => { const S = fourteen({ ...staged, decisions: [marks(1), cut(1, { by: "hub", verdict: "move", count: 17, limit: 15, to: 3, moved, ...more })] }); S.lanes.push(lane("Later", [item("T2")])); S.lanes[3].items.push(item("K1")); S.workers.push(row("K1")); return S; };
  const STAYS = (ids, many) => `problem: CUT-1: ${ids} ${many ? "are in its moved and have" : "is in its moved and has"} started: an item that has started does not move, so take it out of moved (${READ})`;
  assert.deepStrictEqual(check(hub("active", plan(["T2", "A1"]))).slice(0, 3), refused(STAYS("A1")));
  assert.deepStrictEqual(check(hub("row", plan(["A1", "T2", "K1"]))).slice(0, 3), refused(STAYS("A1, K1", true)));
  assert.deepStrictEqual(check(hub("asked", plan(["K1"], { status: "open", by: undefined, limit: undefined }))).slice(0, 3), refused(STAYS("K1")), "in the question too");
  assert.strictEqual(check(hub("waits", plan(["T2"])))[0], 0);
  assert.strictEqual(check(hub("kept", { ...plan(["A1"], { verdict: "keep", by: undefined, limit: 17 }), planLimit: 17 }))[0], 0, "a keep moves nothing");
});

test("statecheck.cjs holds the limit against the saved copy: a planLimit that went, and a base written where the limit was kept", t => {
  const { hub } = folders(t);
  const S = fourteen(), dir = hub("copy", S);
  assert.deepStrictEqual(check(dir), [0, OK(S)]);
  const { planLimit, ...without } = S;
  put(dir, without);
  assert.deepStrictEqual(check(dir), refused(`problem: planLimit: it was ${planLimit} in state.good.js and is missing now: put it back, since the limit moves only with a record (${READ})`));
  const raised = { ...S, planLimit: 30, decisions: [cut(1, { by: "hub", verdict: "base", count: 16, limit: 30 })] };
  put(dir, raised);
  assert.deepStrictEqual(check(dir), refused(`problem: CUT-1: the hub wrote a base alone, and state.good.js had its planLimit: only a hub that started under an older version writes its first limit itself, so the developer decides this one (${READ})`));
  // The same edit in a hub whose copy had no planLimit is the older hub's first limit.
  const old = hub("old", without);
  assert.deepStrictEqual(check(old), [0, OK(without)]);
  put(old, raised);
  assert.deepStrictEqual(check(old), [0, OK(raised)]);
  assert.deepStrictEqual(check(old), [0, OK(raised)], "and it stays allowed once the copy holds it");
});

test("a base of the hub's own passes no other way, and an answered CUT-<k> stays as it was", t => {
  const { hub } = folders(t);
  const BASE = `problem: CUT-1: the hub wrote a base alone, and state.good.js had its planLimit: only a hub that started under an older version writes its first limit itself, so the developer decides this one (${READ})`;
  const base = more => cut(1, { by: "hub", verdict: "base", count: 16, limit: 51, ...more }), S = fifteen();
  // Written as a question first, and answered in the next edit.
  const asked = { ...S, decisions: [base({ status: "open" })] }, a = hub("asked", asked);
  assert.deepStrictEqual(check(a), [0, OK(asked)]);
  put(a, { ...S, planLimit: 51, decisions: [base()] });
  assert.deepStrictEqual(check(a), refused(BASE));
  // Its one keep, edited into a base.
  const kept = fifteen({ ...staged, planLimit: 20, decisions: [cut(1, { by: "hub", verdict: "keep", count: 16, limit: 20 })] }), b = hub("edited", kept);
  assert.deepStrictEqual(check(b), [0, OK(kept)]);
  put(b, { ...kept, planLimit: 51, decisions: [base()] });
  assert.deepStrictEqual(check(b), refused(`problem: CUT-1: its verdict was "keep" in state.good.js and is "base" now: an answered CUT-<k> does not change, so write a new one (${READ})`));
  put(b, { ...kept, decisions: [cut(1, { verdict: "keep", count: 16, limit: 20 })] });
  assert.deepStrictEqual(check(b), refused(`problem: CUT-1: its by was "hub" in state.good.js and is missing now: an answered CUT-<k> does not change, so write a new one (${READ})`), "the hub's own keep does not become the developer's");
  // Taken out, with the limit it gave.
  put(b, { ...kept, planLimit: 15, decisions: [] });
  assert.deepStrictEqual(check(b), [...refused(`problem: CUT-1: it was answered in state.good.js and is in neither state.js nor archive.js now: put it back, since an answered CUT-<k> does not change (${READ})`), OWED(16, 15)]);
  // Written with an item in `items`, so that archive.cjs takes it out of state.js before a check reads it.
  const c = hub("archived", S), hidden = { ...S, planLimit: 51, decisions: [base({ items: ["M1"] })] };
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(c, f));
  assert.deepStrictEqual(check(c), [0, OK(S), OWED(16, 15)]);
  put(c, hidden);
  assert.deepStrictEqual(node("archive.cjs", [c]), [0, "ok: moved 0 items, 1 decision, and 0 worker rows to archive.js"]);
  assert.deepStrictEqual(load(c).decisions, []);
  assert.deepStrictEqual(check(c), refused(BASE), "the record of archive.js is read as well");
});

test("the plan's checks read the newest saved copy whatever its run, and a copy of the template's sample refuses nothing a start writes", t => {
  const { top, hub } = folders(t);
  const WENT = n => `problem: planLimit: it was ${n} in state.good.js and is missing now: put it back, since the limit moves only with a record (${READ})`;
  // On the Claude app every resume writes a new hubSession. A limit and a record that go in that edit are missed all the same.
  const app = fifteen({ runtime: "claude-app", hubSession: "local_1", planLimit: 20, decisions: [cut(1, { verdict: "keep", count: 16, limit: 20 })] }), dir = hub("app", app);
  assert.deepStrictEqual(check(dir), [0, OK(app)]);
  const { planLimit, ...rest } = app, resumed = { ...rest, hubSession: "local_2", decisions: [] };
  put(dir, resumed);
  assert.deepStrictEqual(check(dir), refused(WENT(20), `problem: CUT-1: it was answered in state.good.js and is in neither state.js nor archive.js now: put it back, since an answered CUT-<k> does not change (${READ})`));
  assert.deepStrictEqual(check(dir, [], STABLE), [0, OK(resumed)], "Stable compares nothing with a copy of another run");
  // The sample of the template, saved before the start filled it, holds planLimit: 15 and no record.
  let n = 0;
  const sample = () => { const d = path.join(top, `sample${n++}`); fs.mkdirSync(d); fs.copyFileSync(path.join(HUB, "templates", "state.js"), path.join(d, "state.js")); assert.strictEqual(check(d)[0], 0); return d; };
  const begun = d => { assert.notStrictEqual(load(d).runId, "run_1"); return d; };
  const plain = fourteen(), first = begun(sample());
  put(first, plain);
  assert.deepStrictEqual(check(first), [0, OK(plain)]);
  // "One hub is enough" for an estimate of 17: the developer's base, written by the start.
  const wide = hubState({ planLimit: 17, lanes: [lane("Work", many("N", 17))], decisions: [cut(1, { verdict: "base", count: 17, limit: 17 })] }), second = sample();
  put(second, wide);
  assert.deepStrictEqual(check(second), [0, OK(wide)]);
  // A start that leaves the limit out is told so.
  const { planLimit: none, ...without } = plain, third = sample();
  put(third, without);
  assert.deepStrictEqual(check(third), refused(WENT(15)));
});

test("statecheck.cjs warns when the worker row of an item that waits is gone, since the item is then counted no longer", t => {
  const { hub } = folders(t);
  const S = fourteen();
  S.lanes[3].items.push(item("K1"));
  S.workers.push(row("K1"));
  const less = { ...S, workers: S.workers.filter(w => w.item !== "K1") }, dir = hub("parked", S);
  assert.deepStrictEqual(check(dir), [0, OK(S), OWED(16, 15)]);
  assert.deepStrictEqual(start(dir, "T1"), [1, over("T1", 16, 15)], "K1 is the fifteenth");
  put(dir, less);
  assert.deepStrictEqual(check(dir), [0, OK(less), `warn: K1: it had a worker row in state.good.js, and neither state.js nor archive.js has one now: it is still todo, so it no longer counts as a PR that passed through this hub: put the row back (${READ})`]);
  assert.deepStrictEqual(check(dir), [0, OK(less)], "once");
  // archive.cjs moves a row that is done to archive.js: the item is counted there.
  const other = hub("archived", S);
  assert.strictEqual(check(other)[0], 0);
  archive(other, { workers: [row("K1")] });
  put(other, less);
  assert.deepStrictEqual(check(other), [0, OK(less)]);
  assert.deepStrictEqual(start(other, "T1"), [1, over("T1", 16, 15)]);
});

test("statecheck.cjs refuses a merged item that stands in a lane the count does not read, so that the count never drops", t => {
  const { hub } = folders(t);
  const S = fourteen(), dir = hub("drop", S);
  archive(dir, { items: { M1: { done: "What M1 delivered." } } });
  assert.deepStrictEqual(check(dir), [0, OK(S)]);
  const gone = fourteen(), [stub] = gone.lanes[1].items.splice(0, 1);
  put(dir, gone);
  // Its stub may go: archive.js holds the item, and an id of archive.js that is in no lane is counted.
  const parked = fourteen();
  parked.lanes[1].items.splice(0, 1);
  parked.lanes[3].items.push(stub);
  put(dir, parked);
  assert.deepStrictEqual(check(dir), refused(`problem: M1: it was merged in a lane with countsAsPr in state.good.js and is in a lane without it now: put it back in its lane, since the PRs that passed through this hub are counted there (${READ})`));
  assert.deepStrictEqual(start(dir, "T1"), [0, starts("T1")], "there it would not be counted: T1 would be the fourteenth");
  put(dir, gone);
  assert.deepStrictEqual(check(dir), [0, OK(gone)], "as in Stable");
  assert.deepStrictEqual(places(dir), [0, "places: 1 of 3 free; taken by A1, T1 (ok given, not started yet); next: T1"]);
  const cutOut = hub("cut", S);
  assert.strictEqual(check(cutOut)[0], 0);
  put(cutOut, parked);
  assert.deepStrictEqual(check(cutOut, ["--gone", "M1"]), [0, OK(parked)], "the developer cut it");
  // Moved between two lanes that both count, it is still counted.
  const other = hub("other", S), across = fourteen();
  assert.deepStrictEqual(check(other), [0, OK(S)]);
  across.lanes[2].items.unshift(...across.lanes[1].items.splice(0, 1));
  put(other, across);
  assert.deepStrictEqual(check(other), [0, OK(across)]);
});

test("statecheck.cjs warns when a review is owed, and says at the limit that a free place starts nothing", t => {
  const { hub } = folders(t);
  const S = fifteen();
  S.lanes.push(lane("Later", [item("T2")]));
  const dir = hub("owed", S);
  const OWED = `warn: planLimit: 17 PR items are planned through this hub, over its limit of 15, and no CUT-<k> decision is open and no STAGE-REVIEW marks a review: a stage review is owed (${READ})`;
  assert.deepStrictEqual(check(dir), [0, OK(S), OWED]);
  assert.deepStrictEqual(check(dir), [0, OK(S)], "once");
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, OK(S), OWED], "and again on a resume");
  // The mark of a review under way answers it, and a resume names the mark.
  const marked = { ...S, decisions: [REVIEW] };
  put(dir, marked);
  assert.deepStrictEqual(check(dir), [0, OK(marked)]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, OK(marked), `warn: STAGE-REVIEW: a stage review was cut off: go on with it (${READ})`]);
  assert.deepStrictEqual(places(dir), [0, `places: 2 of 3 free; taken by A1; next: T1, T2${owed(17, 15, `go on with the stage review that STAGE-REVIEW marks (${READ})`)}`]);
  // At the limit, "start it" would be wrong advice for an item with no ext.
  const FREE = "it is in todo with an empty ext while a place under workerCap is free: ";
  const bare = fifteen({ decisions: [REVIEW] });
  bare.lanes[2].items[0].ext = "";
  assert.deepStrictEqual(check(hub("bare", bare)), [0, OK(bare), `warn: T1: ${FREE}write what it waits for: the plan's limit of 15 is reached, so it starts only after a stage review (${READ})`]);
  const room = fourteen();
  room.lanes[2].items[0].ext = "";
  assert.deepStrictEqual(check(hub("room", room)), [0, OK(room), `warn: T1: ${FREE}start it, or write what it waits for`], "under the limit the words are Stable's");
  const again = fifteen({ decisions: [REVIEW] });
  again.lanes[2].items[0].ext = "";
  again.workers.push(row("T1"));
  assert.deepStrictEqual(check(hub("again", again)), [0, OK(again), `warn: T1: ${FREE}start it, or write what it waits for`], "an item that is counted already may start");
});

// The case: stage 2 of five. 49 PRs are merged, 45 of them in archive.js, two are in work, and eight wait: the items N3 was
// split into. The hub kept the work once on its own (20), and the developer then let it run up to 51.
const SLUGS = ["catalog", "orders", "payments", "refunds", "reports"];
const NEW = many("N", 8).map(i => i.id);
// The table as staging.md, "The project file", gives it, under headings in the developer's own words.
const projectFile = ({ order = "1 → 2 → 3 → 4 → 5", rows = [], needs3 = "stage 2" } = {}) => ["Status: open", "", "## Spec", "", "G1: a shop that takes orders.", "", "## Stages", "", ...(order === null ? [] : [`Order: ${order}`, ""]),
  "| No. | What it gives | Comes after | Work | Done when | Waits | Where |", "|---|---|---|---|---|---|---|",
  ...SLUGS.map((slug, k) => `| ${k + 1} | Outcome ${k + 1} | ${k === 2 ? needs3 : k ? `stage ${k}` : ""} | about 10 | C${k + 1} | | \`shop-s${k + 1}-${slug}\` |`), ...rows, "", "## Carried forward", "", "### Stage 2", ""].join("\n");
const row6 = (ids = NEW) => `| 6 | Returns work end to end | stage 2 | ${ids.map(id => `${id} Title of ${id}`).join(", ")} (8) | C11 | | \`shop-s6-returns\` |`;
function stageTwo(t) {
  const { top, hub } = folders(t);
  const first = hubState({ ...staged, lanes: [lane("Orders", many("D", 45, "merged").map(i => ({ ...i, done: `What ${i.id} delivered.`, branch: `feat/${i.id}` })))], workers: many("D", 45).map(i => row(i.id)) });
  const dir = hub("shop-s2-orders", first);
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f));
  assert.deepStrictEqual(node("archive.cjs", [dir]), [0, "ok: moved 45 items, 0 decisions, and 45 worker rows to archive.js"]);
  const S = load(dir);
  S.lanes[0].items.push(...[46, 47, 48, 49].map(n => item(`D${n}`, "merged")), item("W1", "active"), item("W2", "active"));
  S.lanes.push(lane("Returns", NEW.map(id => item(id))));
  S.workers.push(row("W1", "active"), row("W2", "active"));
  Object.assign(S, { planLimit: 51, decisions: [cut(1, { by: "hub", verdict: "keep", count: 16, limit: 20 }), cut(2, { verdict: "keep", count: 21, limit: 51 })] });
  put(dir, S);
  fs.writeFileSync(path.join(dir, "spec.md"), "Project: shop.project.md · stage 2 of 5\n\n# Spec\n");
  const file = path.join(top, "shop.project.md"), closed = path.join(top, "shop-s1-catalog");
  fs.writeFileSync(file, projectFile());
  fs.mkdirSync(closed);
  put(closed, hubState({ project: "Shop", stage: 1, stages: 5, closed: true }));
  return { top, dir, S, file };
}
// The hub's own conclusion at high: a new stage 6 right behind this one takes the eight.
const inserted = S => ({ ...S, lanes: S.lanes.map(l => ({ ...l, items: l.items.map(i => NEW.includes(i.id) ? { ...i, ext: "Moves to stage 6" } : i) })),
  decisions: [...S.decisions, marks(3), cut(3, { by: "hub", verdict: "insert", count: 59, limit: 51, to: 6, moved: NEW })] });
const without = S => ({ ...S, lanes: S.lanes.map(l => ({ ...l, items: l.items.filter(i => !NEW.includes(i.id)) })) });

test("the case, from its start: the sixteenth PR waits for one keep of the hub's own, and the twenty-first for the developer", t => {
  const { hub } = folders(t);
  // Stage 2 at high, planned at about 15. Fifteen have passed, and the plan now holds a sixteenth.
  const S = fifteen(staged), dir = hub("shop-s2-orders", S);
  assert.deepStrictEqual(check(dir), [0, OK(S), OWED(16, 15)]);
  assert.deepStrictEqual(places(dir), [0, `places: 2 of 3 free; taken by A1; next: T1${owed(16, 15)}`]);
  assert.deepStrictEqual(start(dir, "T1"), [1, over("T1", 16, 15)]);
  // One over is a small overrun: the hub keeps it, once, and the limit is 20.
  const kept = { ...S, planLimit: 20, decisions: [cut(1, { by: "hub", verdict: "keep", count: 16, limit: 20 })] };
  put(dir, kept);
  assert.deepStrictEqual(check(dir), [0, OK(kept)]);
  assert.deepStrictEqual(places(dir), [0, "places: 2 of 3 free; taken by A1; next: T1"]);
  assert.deepStrictEqual(start(dir, "T1"), [0, starts("T1")]);
  // Twenty have passed and a twenty-first is planned. Up to the twentieth every start went on; this one waits.
  const full = { ...kept, lanes: [...kept.lanes.slice(0, 2), lane("Next", [item("T1", "merged")]), kept.lanes[3], lane("More", many("E", 4, "merged")), lane("Later", [item("T2")])] };
  put(dir, full);
  assert.deepStrictEqual(check(dir), [0, OK(full), OWED(21, 20)]);
  assert.deepStrictEqual(start(dir, "T2"), [1, over("T2", 21, 20)]);
  // A second keep is not the hub's to take: the developer names the number, and the hub goes on up to it.
  const again = cut(2, { by: "hub", verdict: "keep", count: 21, limit: 25 });
  put(dir, { ...full, planLimit: 25, decisions: [...full.decisions, again] });
  assert.deepStrictEqual(check(dir), refused("problem: CUT-2: it is the second keep the hub took alone: a hub raises its limit alone once, so the developer decides this one",
    `problem: planLimit: it is 25, not 15 or the 20 that CUT-1 gives: the limit moves only with a record (${READ})`));
  assert.deepStrictEqual(start(dir, "T2"), [1, over("T2", 21, 20)], "a limit that is refused holds nothing open");
  const theirs = { ...full, planLimit: 51, decisions: [...full.decisions, cut(2, { verdict: "keep", count: 21, limit: 51 })] };
  put(dir, theirs);
  assert.deepStrictEqual(check(dir), [0, OK(theirs)]);
  assert.deepStrictEqual(start(dir, "T2"), [0, starts("T2")]);
});

test("the case: with 51 PRs through the hub and a limit of 51, the next start is held and a review is owed", t => {
  const { dir, S } = stageTwo(t);
  assert.deepStrictEqual(places(dir), [0, `places: 1 of 3 free; taken by W1, W2; next: N1${owed(59, 51)}`]);
  assert.deepStrictEqual(start(dir, "N1"), [1, over("N1", 52, 51)]);
  assert.deepStrictEqual(check(dir), [0, OK(S), `warn: planLimit: 59 PR items are planned through this hub, over its limit of 51, and no CUT-<k> decision is open and no STAGE-REVIEW marks a review: a stage review is owed (${READ})`]);
  // The hub records the new stage: from that edit the eight are held as leaving, and the count without them is inside the limit.
  const decided = inserted(S);
  put(dir, decided);
  assert.deepStrictEqual(check(dir), [0, OK(decided), `warn: CUT-3: ${NEW.join(", ")} are in its moved and still in state.js: go on from step 2 of the move, and decide nothing again (${READ})`]);
  assert.deepStrictEqual(start(dir, "N1"), [1, `held: N1 is leaving for stage 6 (CUT-3): ${READ}`]);
  assert.deepStrictEqual(places(dir), [0, `places: 1 of 3 free; taken by W1, W2; next: N1; plan: ${NEW.join(", ")} are leaving for stage 6 by CUT-3 and still in state.js: go on from step 2 of the move (${READ})`]);
});

test("the case: the eight leave state.js only with --moved, once row 6 of the project file holds them", t => {
  const { top, dir, S, file } = stageTwo(t);
  const decided = inserted(S), left = without(decided), ALL = ["--moved", NEW.join(",")];
  put(dir, decided);
  assert.strictEqual(check(dir)[0], 0);
  put(dir, left);
  // Removed before anything else: each id is named, and nothing is saved.
  assert.deepStrictEqual(check(dir), refused(...NEW.map(id => `problem: ${id}: CUT-3 names it in moved, and it left state.js without --moved: put it back, run this with --moved ${id} once the project file holds it, or pass --gone ${id} if the developer cut it (${READ})`)));
  const no = why => refused(...NEW.map(id => `problem: ${id}: --moved: ${why}`));
  assert.deepStrictEqual(check(dir, ALL), no("shop.project.md has no row for stage 6"), "the five rows it started with");
  // Row 6, and the stage that came after stage 2 now waits for stage 6.
  fs.writeFileSync(file, projectFile({ rows: [row6()], needs3: "stage 6" }));
  assert.deepStrictEqual(check(dir, ALL), no("the `Order:` line of shop.project.md does not hold stage 6: a stage that is out of the order takes no item"));
  fs.writeFileSync(file, projectFile({ order: null, rows: [row6()], needs3: "stage 6" }));
  assert.deepStrictEqual(check(dir, ALL), no("shop.project.md has no `Order:` line: write it above the table, the stages in the order they run"));
  fs.writeFileSync(file, projectFile({ order: "1 → 2 → 6 → 3 → 4 → 5", rows: [row6(NEW.slice(0, 7))], needs3: "stage 6" }));
  assert.deepStrictEqual(check(dir, ALL), refused("problem: N8: --moved: the row of stage 6 in shop.project.md does not name it: write it there first"));
  fs.writeFileSync(file, projectFile({ order: "1 → 2 → 6 → 3 → 4 → 5", rows: [row6()], needs3: "stage 6" }));
  // A stage that has a folder was written, or started, without the items.
  const next = path.join(top, "shop-s6-returns");
  fs.mkdirSync(next);
  assert.deepStrictEqual(check(dir, ALL), no("stage 6 is prepared: its folder shop-s6-returns exists, and what it holds was written without the item"));
  put(next, hubState({ project: "Shop", stage: 6, stages: 6 }));
  assert.deepStrictEqual(check(dir, ALL), no("stage 6 has started: its folder shop-s6-returns holds a state.js"));
  fs.rmSync(next, { recursive: true });
  assert.deepStrictEqual(check(dir, ["--moved", NEW.slice(0, 7).join(",")]), refused(`problem: N8: CUT-3 names it in moved, and it left state.js without --moved: put it back, run this with --moved N8 once the project file holds it, or pass --gone N8 if the developer cut it (${READ})`), "every id is named");
  assert.deepStrictEqual(check(dir, ALL), [0, OK(left)]);
  // The move is done: the copy holds the plan without them, and the hub is inside its limit.
  assert.deepStrictEqual(check(dir, ALL), [0, OK(left)], "asked again after a compaction, it passes again");
  // Step 4 is left, and only the mark says so: no item of the record is in state.js any more.
  assert.deepStrictEqual(places(dir), [0, `places: 1 of 3 free; taken by W1, W2; next: none; plan: CUT-3 is answered and STAGE-REVIEW still marks its review, so finish it and decide nothing again (${READ})`]);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, OK(left), `warn: STAGE-REVIEW: a stage review was cut off, and CUT-3 is answered: finish it, and decide nothing again (${READ})`]);
  const done = { ...left, stages: 6, decisions: left.decisions.filter(d => d.id !== "STAGE-REVIEW") };
  put(dir, done);
  assert.deepStrictEqual(check(dir, ["--resume"]), [0, OK(done)]);
  assert.deepStrictEqual(places(dir), [0, "places: 1 of 3 free; taken by W1, W2; next: none"]);
});

test("the case: --moved refuses a stage that is closed or dropped, an item that has started, and an id no record moves", t => {
  const { dir, S, file } = stageTwo(t);
  // Every row names the eight, so that only the stage itself decides. Stage 4 was dropped, and is out of the order.
  fs.writeFileSync(file, projectFile({ order: "1 → 2 → 6 → 3 → 5", rows: [row6()], needs3: "stage 6" }).replace(/about 10/g, `about 10, ${NEW.join(", ")}`));
  const to = (stage, more = {}) => { const d = inserted(S); Object.assign(d.decisions[d.decisions.length - 1], { to: stage, ...more }); return d; };
  // Each case is a hub of its own, so the copies of the case before go first: an answered record never changes in one hub.
  const anew = () => ["state.good.js", "state.good.1.js", "state.good.2.js"].forEach(g => fs.rmSync(path.join(dir, g), { force: true }));
  const run = (decided, left, ids) => { anew(); put(dir, decided); assert.deepStrictEqual(check(dir).slice(0, 2), [0, OK(decided)]); put(dir, left); return check(dir, ["--moved", ids.join(",")]); };
  const no = (why, ids = NEW) => refused(...ids.map(id => `problem: ${id}: --moved: ${why}`));
  // Stage 1 is closed: its folder holds a state.js. Stage 2 is the hub's own.
  assert.deepStrictEqual(run(to(1), without(to(1)), NEW), no("stage 1 has started: its folder shop-s1-catalog holds a state.js"));
  assert.deepStrictEqual(run(to(4), without(to(4)), NEW), no("the `Order:` line of shop.project.md does not hold stage 4: a stage that is out of the order takes no item"));
  assert.deepStrictEqual(run(to(2), without(to(2)), NEW), no("stage 2 is this hub's own row in shop.project.md"));
  // A dropped stage whose number was left in the order: "Carried forward" says under its subheading that it is dropped.
  const inOrder = projectFile({ order: "1 → 2 → 6 → 3 → 4 → 5", rows: [row6()], needs3: "stage 6" }).replace(/about 10/g, `about 10, ${NEW.join(", ")}`);
  fs.writeFileSync(file, `${inOrder}\n### Stage 4\n\nDropped: the reports are not needed.\n`);
  assert.deepStrictEqual(run(to(4), without(to(4)), NEW), no('stage 4 is dropped: "Carried forward" in shop.project.md says so under its subheading'));
  fs.writeFileSync(file, `${inOrder}\n### Stage 4\n\nIt waits for the audit.\n\n### Stage 5\n\n- Dropped: taken back\n`);
  assert.deepStrictEqual(run(to(4), without(to(4)), NEW), [0, OK(without(to(4)))], "the line under another stage's subheading drops that stage");
  assert.deepStrictEqual(run(to(5), without(to(5)), NEW), no('stage 5 is dropped: "Carried forward" in shop.project.md says so under its subheading'));
  assert.deepStrictEqual(run(to(6, { status: "open" }), without(to(6, { status: "open" })), NEW), no(`no answered CUT-<k> decision with the verdict move or insert names it in moved: write the record first (${READ})`), "the developer has not answered");
  assert.deepStrictEqual(run(to(6, { verdict: "keep", by: undefined }), without(to(6, { verdict: "keep", by: undefined })), NEW), no(`no answered CUT-<k> decision with the verdict move or insert names it in moved: write the record first (${READ})`));
  // An item that has started stays. A record that names one is refused when it is written (the test before the case), so
  // these are the edits that come after it: W1, in work, is added to moved and taken out, and N1 got a worker meanwhile.
  const leftW = without(to(6, { moved: [...NEW, "W1"] }));
  leftW.lanes[0].items = leftW.lanes[0].items.filter(i => i.id !== "W1");
  leftW.workers = leftW.workers.filter(w => w.item !== "W1");
  assert.deepStrictEqual(run(to(6), leftW, [...NEW, "W1"]), refused('problem: W1: --moved: it was "active" in state.good.js: an item that has started does not move, so put it back'));
  const worked = without(to(6));
  worked.workers = [...worked.workers, row("N1")];
  assert.deepStrictEqual(run(to(6), worked, NEW), refused("problem: N1: --moved: it has a worker row, a branch or a PR: an item that has started does not move, so put it back"));
  const branched = to(6);
  branched.lanes[1].items[1].branch = "feat/n2";
  assert.deepStrictEqual(run(branched, without(branched), NEW), refused("problem: N2: --moved: it has a worker row, a branch or a PR: an item that has started does not move, so put it back"));
  // An id that is still there, and one that no record names.
  const decided = to(6);
  put(dir, decided);
  assert.deepStrictEqual(check(dir, ["--moved", "N1"]).slice(0, 3), refused("problem: N1: --moved: it is still in state.js: --moved names an item that left it"));
  assert.deepStrictEqual(check(dir, ["--moved", "Z9"]).slice(0, 3), refused(`problem: Z9: --moved: no answered CUT-<k> decision with the verdict move or insert names it in moved: write the record first (${READ})`));
});

test("an item in todo that leaves otherwise is a warning as before, so that the developer's own change of plan passes", t => {
  const { hub } = folders(t);
  const S = fourteen();
  S.lanes.push(lane("Later", [item("T2")]));
  const dir = hub("joined", S), one = fourteen();
  assert.deepStrictEqual(check(dir), [0, OK(S), `warn: planLimit: 16 PR items are planned through this hub, over its limit of 15, and no CUT-<k> decision is open and no STAGE-REVIEW marks a review: a stage review is owed (${READ})`]);
  put(dir, one);
  assert.deepStrictEqual(check(dir), [0, OK(one), 'warn: T2: it was "todo" in state.good.js and is in neither state.js nor archive.js']);
});

test("a hub that became stage 1 of a new project file moves its tail to row 2, under its own folder name", t => {
  const { top, hub } = folders(t);
  // Not part of a project: its developer confirmed the new stage, so the record has no `by`.
  const S = fifteen({ decisions: [REVIEW, cut(1, { verdict: "insert", count: 18, limit: 15, to: 2, moved: ["T2", "T3"] })] });
  S.lanes.push(lane("Later", [item("T2", "todo", { ext: "Moves to stage 2" }), item("T3", "todo", { ext: "Moves to stage 2" })]));
  const dir = hub("notify", S);
  assert.strictEqual(check(dir)[0], 0);
  const left = { ...S, project: "Notify", stage: 1, stages: 2, lanes: S.lanes.slice(0, 4) };
  put(dir, left);
  const MOVED = ["--moved", "T2,T3"], no = why => refused(...["T2", "T3"].map(id => `problem: ${id}: --moved: ${why}`));
  fs.writeFileSync(path.join(dir, "spec.md"), "# Spec\n\nG1: notifications.\n");
  assert.deepStrictEqual(check(dir, MOVED), no("the first line of spec.md names no project file: this hub is not part of a project"));
  fs.writeFileSync(path.join(dir, "spec.md"), "Project: notify.project.md · stage 1 of 2\n\n# Spec\n");
  assert.deepStrictEqual(check(dir, MOVED), no("notify.project.md cannot be read beside the hub folder (ENOENT)"));
  const table = rows => ["Status: open", "", "## Stages", "", "Order: 1 → 2", "", "| # | Outcome | Needs | PRs | Criteria | Deploy waits and non-PR steps | Hub folder |", "|---|---|---|---|---|---|---|", ...rows, ""].join("\n");
  const file = path.join(top, "notify.project.md"), second = "| 2 | The rest | stage 1 | T2 Title of T2, T3 Title of T3 | C4 | | notify-s2-rest |";
  fs.writeFileSync(file, table(["| 1 | Night settings | | A1, B1 | C1-C3 | | notify-s1-night |", second]));
  assert.deepStrictEqual(check(dir, MOVED), no("notify.project.md: no row of a table has this hub's folder in a cell"), "its folder has no -s1-, and the row must name the folder as it is");
  fs.writeFileSync(file, table(["| 1 | Night settings | | A1, B1 | C1-C3 | | notify |", second]));
  assert.deepStrictEqual(check(dir, MOVED), [0, OK(left)]);
});

// The scripts are shared with Stable: where a state.js has no planLimit and no CUT-<k>, the preview must say what Stable says.
test("for a state.js without planLimit and without a CUT-<k>, the preview's scripts print what the Stable ones print", t => {
  const { hub } = folders(t);
  let n = 0;
  // fn runs one channel's scripts in a folder of its own, made by make(), and gives what they printed.
  const same = (what, make, fn) => {
    const [stable, preview] = [STABLE, HUB].map(from => fn(make(`s${n++}`), from));
    assert.deepStrictEqual(preview, stable, what);
    return stable;
  };
  const plain = S => name => hub(name, S);
  const template = name => { const dir = path.join(folders(t).top, name); fs.mkdirSync(dir); fs.copyFileSync(path.join(STABLE, "templates", "state.js"), path.join(dir, "state.js")); return dir; };
  // The sample of Stable's template, the smallest state, and a plan of one run: checked, counted, and one item asked for.
  const small = { v: 2, lanes: [{ name: "Base", items: [{ id: "A_1-b", status: "todo" }] }], workers: [{ item: "A_1-b", tone: "active" }], decisions: [], log: [] };
  const plan = () => ({ v: 2, runId: "run_1", workerCap: 2, lanes: [{ name: "Base", countsAsPr: true, items: [{ id: "A1", status: "merged", phases: 8 }, { id: "A2", status: "active", phases: 2 }, { id: "A3", status: "todo" }] },
    { name: "UI", countsAsPr: true, items: [{ id: "A4", status: "todo" }] }], workers: [{ item: "A2", tone: "active" }], decisions: [], log: [] });
  const all = (dir, from) => [check(dir, [], from), check(dir, ["--resume"], from), places(dir, from), check(dir, [], from)];
  assert.match(same("the template's sample", template, all)[0][1], /^ok: 5 items in 3 lanes, 2 worker rows, 2 decisions$/);
  assert.deepStrictEqual(same("the smallest state", plain(small), all)[0], [0, "ok: 1 item in 1 lane, 1 worker row, 0 decisions"]);
  assert.deepStrictEqual(same("a plan", plain(plan()), all)[0], [0, "ok: 4 items in 2 lanes, 1 worker row, 0 decisions", ...["A3", "A4"].map(id => `warn: ${id}: it is in todo with an empty ext while a place under workerCap is free: start it, or write what it waits for`)]);
  // One start is given, a second asks for the place it holds, and an item that started is held.
  const asked = same("the starts", plain(plan()), (dir, from) => [start(dir, "A4", from), start(dir, "A2", from), places(dir, from), start(dir, "A9", from), node("startcheck.cjs", [dir, "A4"], from)]);
  assert.deepStrictEqual(asked[0], [0, starts("A4")]);
  assert.deepStrictEqual(asked[1], [1, "held: A2 is active, not todo: it started before, and an item starts once"]);
  // Twenty merged and more to come, with no limit written: an older hub, which only the count of the places tells apart.
  const older = plan();
  older.lanes[0].items.unshift(...many("M", 20, "merged"));
  same("an older hub's start", plain(older), (dir, from) => [check(dir, [], from), start(dir, "A4", from)]);
  // An item past todo that left, one in todo that left, a cut one, and a stub that only archive.js holds.
  const leaves = edit => (dir, from) => { const first = check(dir, [], from), S = plan(); edit(S, dir); put(dir, S); return [first, check(dir, [], from), check(dir, ["--gone", "A2"], from)]; };
  assert.strictEqual(same("an item in work left", plain(plan()), leaves(S => { S.lanes[0].items.splice(1, 1); S.workers = []; }))[1][0], 2);
  same("an item in todo left", plain(plan()), leaves(S => S.lanes.pop()));
  same("a merged stub in a lane that does not count left for archive.js", name => hub(name, { ...small, lanes: [{ name: "Base", items: [{ id: "M1", status: "merged" }] }], workers: [] }),
    (dir, from) => { const first = check(dir, [], from); archive(dir, { items: { M1: {} } }); put(dir, { ...small, lanes: [{ name: "Base", items: [] }], workers: [] }); return [first, check(dir, [], from)]; });
  const stubLeft = same("a merged stub in a lane that counts left for archive.js, where no limit is kept", plain(plan()),
    (dir, from) => { const first = check(dir, [], from), S = plan(); archive(dir, { items: { A1: {} } }); S.lanes[0].items.shift(); put(dir, S); return [first, check(dir, [], from)]; });
  assert.strictEqual(stubLeft[1][0], 0, "an older hub is refused nothing that Stable passes");
  same("a status the steps never write", plain({ ...small, lanes: [{ name: "Base", items: [{ id: "A1", status: "actve" }] }] }), all);
  // The one line that differs on purpose: the usage names the new argument.
  const usage = from => check(folders(t).top, ["--nope"], from);
  assert.deepStrictEqual(usage(STABLE), [2, "refused: usage: statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]]"]);
  assert.deepStrictEqual(usage(HUB), [2, "refused: usage: statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]] [--moved <id>[,<id>...]]"]);
});

test("the preview's template starts a hub at a limit of 15, and its sample passes both checks with nothing owed", t => {
  const template = read("templates/state.js");
  assert.match(template, /^  planLimit: 15, +\/\/ how many PR items may pass through this hub: [^\n]*CUT-<k>[^\n]*references\/staging\.md, "Stage review"\)$/m);
  assert.match(template, /^    \/\/ CUT-<k>: a stage review's conclusion[^\n]*verdict \("base" \| "keep" \| "move" \| "insert"\), count, limit,$/m);
  assert.match(template, /^    \/\/ STAGE-REVIEW: \{ id: "STAGE-REVIEW", status: "watching", cut: "CUT-<k>", text: "<what you review>" \}[^\n]*cut is the id\n    \/\/   its record takes\./m);
  assert.doesNotMatch(read("templates/state.js", STABLE), /planLimit|STAGE-REVIEW|CUT-/, "Stable's template is as it was");
  const { top } = folders(t), sample = (name, from) => { const dir = path.join(top, name); fs.mkdirSync(dir); fs.copyFileSync(path.join(from, "templates", "state.js"), path.join(dir, "state.js")); return dir; };
  const mine = sample("preview", HUB), theirs = sample("stable", STABLE);
  assert.strictEqual(check(mine)[1], "ok: 5 items in 3 lanes, 2 worker rows, 2 decisions");
  assert.deepStrictEqual(check(mine, ["--resume"]), check(theirs, ["--resume"], STABLE), "the limit adds no line to what the check says of the sample");
  assert.deepStrictEqual(places(mine), places(theirs, STABLE));
  assert.doesNotMatch(places(mine)[1], /plan:/);
  // The packager copies no script of its own: the three files are what the patch makes of Stable's.
  assert.ok(!fs.existsSync(path.join(STABLE, "scripts", "stageplan.cjs")), "Stable has no stageplan.cjs");
  assert.match(read("scripts/stageplan.cjs"), /^"use strict";\n\/\/ What a hub counts of its plan/);
});

// The rule itself: staging.md of the preview.
const staging = () => read("references/staging.md");
const section = (name, text = staging()) => (text.split(`\n## ${name}\n`)[1] || "").split("\n## ")[0];
const part = name => (section("Stage review").split(`\n### ${name}\n`)[1] || "").split("\n### ")[0];

test("staging.md has the section Stage review in place of A plan that grew, and nothing in the preview sends a hub to the old one", () => {
  const titles = staging().split("\n").filter(l => l.startsWith("## ")).map(l => l.slice(3));
  assert.deepStrictEqual(titles, ["When to stage", "Cutting the stages", "Showing the stages", "The project file", "Starting a stage", "While a stage runs", "Stage review", "Closing a stage"]);
  assert.deepStrictEqual(section("Stage review").split("\n").filter(l => l.startsWith("### ")).map(l => l.slice(4)),
    ["The order", "Who decides", "The record", "What you decided alone", "Moving the items", "Taking a move back", "A hub that is not part of a project", "A hub from an older version"]);
  for (const f of ["SKILL.md", ...fs.readdirSync(path.join(HUB, "references")).map(f => `references/${f}`)]) assert.doesNotMatch(read(f), /A plan that grew|plan grows past 15|more than 15 PR items/, f);
  assert.match(read("references/staging.md", STABLE), /^## A plan that grew$/m, "Stable keeps its rule until the experiment is promoted");
  assert.doesNotMatch(read("references/staging.md", STABLE) + read("SKILL.md", STABLE), /Stage review|planLimit/);
  for (const l of staging().split("\n")) assert.ok([...l].length <= 1500, `${[...l].length} characters: ${l.slice(0, 60)}`);
  assert.match(staging(), /^Read this when your estimate for a new project is over 12 PRs, when you start a stage of a project, before the plan of a hub that runs changes \("Stage review"\), and when you close a stage\./m);
});

test("Stage review says what is counted, and gives the order of a review in seven steps", () => {
  const head = section("Stage review").split("\n### ")[0], order = part("The order");
  assert.match(head, /\*\*Passed through\*\* is every PR item that has started or is done: an item past `todo` in a lane with `countsAsPr: true`, a merged item that `archive\.js` holds, and an item of another lane that has a worker row/);
  assert.match(head, /\*\*Planned\*\* is those and the `todo` items in the lanes with `countsAsPr: true`\. Both are held against `planLimit` in `state\.js`, which is 15 until a record moves it/);
  assert.match(head, /^A parked item that has a worker row is in both counts already: taking it up again adds nothing to planned, and its start is not held\.$/m);
  assert.match(head, /^- \*\*Planned over the limit: a review is owed\.\*\*/m);
  assert.match(head, /^- \*\*Passed through at the limit: the next start is held\*\*, and no other\. [^\n]*one item too many never stops a hub\.$/m);
  const steps = order.split("\n").filter(l => /^\d\. \*\*/.test(l)).map(l => l.slice(0, l.indexOf("**", 5) + 2));
  assert.match(order, /^When the plan is over its limit already and nothing is to be added, start at step 3\.$/m);
  assert.deepStrictEqual(steps, ["1. **Whose work is it.**", "2. **Inside the limit.**", "3. **Mark the review.**", "4. **A small overrun stays.**", "5. **Otherwise cut.**", "6. **No point has a destination.**", "7. **Decide, record, move**"]);
  assert.match(order, /   - It finishes no criterion of any row: write no criterion yourself, and add nothing\. At every level, ask the developer/);
  // Work of another row goes there with a record that moves no item, and a question of step 1 is marked before it is asked.
  assert.match(order, /^     - Work for a stage that has not started goes into that row's PRs with a record \(`verdict: "move"`, `to`, `moved: \[\]`\), by "Moving the items", whatever that row's estimate: [^\n]*Who decides is the row "Move it to the next row" of the table\.$/m);
  assert.match(order, /^   - Before a question or a record of this step, mark the review as step 3 does, with the question in its `text`: a compaction then keeps it\. Remove the mark when the review ends, with a record or without\.$/m);
  assert.match(order, /^2\. [^\n]*at or under `planLimit` \*\*after\*\* the addition, add the item here and write no record: nothing is cut inside the limit\./m);
  assert.match(order, /^3\. [^\n]*`\{ id: "STAGE-REVIEW", status: "watching", cut: "CUT-<k>", text: "[^"]+" \}`[^\n]*\n   `cut` is the id that this review's record takes \("The record"\), written before that record is\.$/m);
  assert.match(order, /^4\. [^\n]*at or under `planLimit` \+ 5, and this hub has not raised its limit alone before, the work stays here\.\n   A keep you take alone raises the limit by 5, exactly, and once\. The developer names any number, any number of times\.$/m);
  assert.match(order, /^5\. [^\n]*passes checks 1, 3 and 4 of "Cutting the stages" and leaves this hub at or under its limit\. Look at the points in this order, and take the first that has a destination:$/m);
  const points = order.split("\n").filter(l => /^   \d\. /.test(l)).map(l => /^   (\d\. [^:;.]+)/.exec(l)[1]);
  assert.deepStrictEqual(points, ["1. where one completion criterion of the row is finished", "2. where what the work needs from outside changes", "3. where the part of this stage that a later stage needs is finished, when it needs only a part", "4. where the fewest items move"]);
  assert.match(order, /^6\. [^\n]*Ask the developer, at every level\.[^\n]*\[handover\.md\]\(handover\.md\), "Moving a running hub"/m);
  assert.match(order, /^7\. [^\n]*Then remove `STAGE-REVIEW`\.$/m);
  assert.match(order, /The \*\*tail\*\* is all the work behind the point, the work that is not in `state\.js` yet included/);
  assert.match(order, /^Give that work ids as items get them, ids that neither `state\.js` nor `archive\.js` holds, and write those into the row\. `moved` names only what leaves `state\.js`: with no such item it is `\[\]`\.$/m);
  assert.match(order, /^- \*\*The next row\.\*\* The next stage in `Order:` has not started \(it has no folder\), and the estimate in its row plus the tail is 12 PRs or fewer\.$/m);
  assert.match(order, /^- \*\*A new stage right behind this one\*\*, otherwise, when the tail is 6 PRs or more\./m);
  assert.match(read("references/handover.md"), /^\*\*Moving a running hub\.\*\*/m);
});

test("Stage review says who decides each conclusion, as a table, and how the developer learns of what a hub decided alone", () => {
  const who = part("Who decides"), table = who.split("\n").filter(l => l.startsWith("|")).map(l => l.split("|").slice(1, -1).map(c => c.trim()));
  assert.deepStrictEqual(table, [
    ["The conclusion", "At `very-low`, `low` and `medium`", "A stage hub at `high`", "A hub that is not part of a project"], ["---", "---", "---", "---"],
    ["Add it here, inside the limit", "you", "you", "you"],
    ["Keep it here, 5 over the limit", "the developer confirms, and names any number", "you, once in this stage and by 5 exactly, and the dashboard shows it", "the developer, at every level"],
    ["Move it to the next row", "the developer confirms", "you, and the dashboard shows it", "no next row"],
    ["A new stage behind this one", "the developer confirms", "you, and the dashboard shows it", "the developer, at every level"],
    ["No destination (step 6)", "the developer", "the developer", "the developer"]]);
  assert.match(who, /^- While another stage of this project runs, a move and a new stage are the developer's at `high` too/m);
  assert.match(who, /^  - One runs when `node <this skill's folder>\/scripts\/findhub\.cjs` on the hub root prints that stage's folder as `open:`\.$/m);
  assert.match(who, /^- A hub that is not part of a project asks at every level, `high` included, because its developer never agreed to staging\.$/m);
  assert.match(who, /^- Once, and by 5, binds only a keep you take alone: /m);
  assert.match(who, /^- Ask as "Showing the stages" does, with no question tool: the last message of your turn[^\n]*In that turn write the record as `open`, with the choices as its `options`\.$/m);
  const alone = part("What you decided alone");
  assert.match(alone, /^At `high`, the developer learns on the dashboard what a stage hub decided alone\. Send no message for it, and write nothing in `ask`, which the page counts as a to-do\.$/m);
  assert.match(alone, /^1\. The record is `answered` with `by: "hub"`/m);
  assert.match(alone, /^2\. The first sentence of `summary` says the result, and what to tell you to undo it/m);
  assert.match(alone, /^3\. One line in `log`\.$/m);
  assert.match(alone, /^4\. That sentence stays first in `summary` until the developer next writes in the chat or answers on the page, or the hub closes\./m);
  assert.match(alone, /^5\. The final report of a stage in which you kept or moved work alone starts with that, and you write it there before `closed: true`\.$/m);
  assert.match(alone, /^When the work came from the developer's message, your answer to that message says where it went: "send no message" is for what you decided with nobody asking\.$/m);
});

test("Stage review gives the record, and the move in the order that loses no item: the record, the project file, --moved, the rest", () => {
  const record = part("The record"), move = part("Moving the items");
  assert.match(record, /^`\{ id: "CUT-<k>", status: "open" \| "answered", by: "hub", verdict: "base" \| "keep" \| "move" \| "insert", count: <[^>]+>, limit: <[^>]+>, to: <[^>]+>, moved: \[<[^>]+>\], items: \[<[^>]+>\], text: "<[^>]+>", answer: "<[^>]+>" \}`$/m);
  assert.match(record, /^- An answered record has `items: \[\]`, so that it stays in `state\.js`/m);
  assert.match(record, /^- `planLimit` changes only in the edit that writes the record with that `limit`\.[^\n]*a second raise of your own, or one of your own by another number than 5, and/m);
  assert.match(record, /count: <planned after the addition>/);
  assert.match(record, /^- \*\*While it is `open`:\*\* `verdict` is the conclusion you propose, and absent for the question of step 6\. It has no `limit` and no `by`\. `to` and `moved` name what would move, and `items` names the same items, so that no free place wakes you for them\.$/m);
  assert.match(record, /^- The work to add is not in `state\.js` while the record is open: it is in `text`\. It enters `state\.js` in the edit that writes the record that keeps it here\.$/m);
  assert.match(record, /^- \*\*With the answer:\*\* `status`, `verdict` and `answer` as they chose, `limit`, and `items: \[\]`\. Empty `to` and `moved` when their conclusion moves nothing\.$/m);
  assert.match(record, /^- \*\*The choices of a question:\*\* the conclusion you propose first, then the other one: keep it here up to a number, or the cut of step 5\. Step 6 has its three\.$/m);
  assert.match(record, /^- An answered record does not change: `statecheck\.cjs` refuses another `status`, `verdict`, `limit` or `by` in it\. A new conclusion is a new record\.$/m);
  assert.match(record, /Never set `hold` for a move: `hold` is the developer's, and only their message lifts it\.$/m);
  assert.match(move, /^Only an item that has not started moves: it is `todo` and has no worker row, no branch and no PR\./m);
  const steps = move.split("\n").filter(l => /^\d\. \*\*/.test(l));
  assert.strictEqual(steps.length, 4);
  assert.match(steps[0], /^1\. \*\*`state\.js`, in one edit:\*\* the record with `verdict`, `to` and `moved`, and the `ext` of each item that moves\. From this edit on, `startcheck\.cjs` holds those items\.$/);
  assert.match(steps[1], /^2\. \*\*The project file\*\*, one row or one line in each edit:$/);
  assert.match(steps[2], /^3\. \*\*Remove the items from `state\.js`\*\*, and run `node <this skill's folder>\/scripts\/statecheck\.cjs <hub> --moved <id>\[,<id>\.\.\.\]` with their ids\./);
  assert.match(steps[3], /^4\. \*\*The rest\.\*\* For a new stage, set `stages` in `state\.js` and `<total>` in the first line of `spec\.md` to the new total; this stage's own number stays in both\. [^\n]*remove `STAGE-REVIEW`\.$/);
  const lines = move.split("\n").filter(l => l.startsWith("   - ")).map(l => l.slice(5).split(/[.,]/)[0]);
  assert.deepStrictEqual(lines, ["The row", "Criteria", "Needs", "`Order:`", '"Carried forward"']);
  assert.match(move, /   - The row\. [^\n]*its number is the highest number in the table plus one, its Needs is this stage/);
  assert.match(move, /   - Needs\. [^\n]*"stage 2, C11" becomes "stage 6"\. A hub of an older version reads the order from Needs alone\.$/m);
  assert.match(move, /   - The row\. [^\n]*The work of the tail that is not in `state\.js` goes into that row too, under the ids you gave it\.\n     - Raise the estimate in that row's PRs by what went into it, so that the next review compares the right number\.$/m);
  assert.match(move, /^   - Criteria\. A criterion that a moved item is needed for moves to that row, also when items that merged here serve it: it is met where its last item merges, and "Carried forward" names those merged items\.$/m);
  assert.match(move, /^3\. [^\n]*never leave the id out\.\n   With `moved: \[\]` nothing leaves `state\.js`, and this step is done\.$/m);
  // A review that was cut off goes on by the record its mark names: the three states both scripts print.
  assert.match(move, /^\*\*After a compaction or a resume\*\*, a `STAGE-REVIEW` that is still there marks a review that was cut off\. Go by the record its `cut` names, as the `plan:` part and `statecheck\.cjs --resume` say:$/m);
  assert.deepStrictEqual(move.split("\n").filter(l => l.startsWith("- **")).map(l => l.slice(0, l.indexOf(":**") + 3)), ["- **No record has that id:**", "- **The record is `open`:**", "- **The record is `answered`:**"]);
  assert.match(move, /^- \*\*No record has that id:\*\* start the order again from step 1, with the work its `text` names, and ask again a question its `text` holds\.$/m);
  assert.match(move, /^- \*\*The record is `answered`:\*\* the conclusion stands\. Decide nothing again and ask nothing again\. Go through steps 2 to 4, and write only what is missing: a line the project file lacks, an item of `moved` that is still in `state\.js`, then step 4\.$/m);
  const back = part("Taking a move back");
  assert.match(back, /^\*\*The destination has no folder yet\*\*, and the developer says to take the move back\. Their words confirm that the work stays here\. Go in this order:$/m);
  assert.deepStrictEqual(back.split("\n").filter(l => /^\d\. /.test(l)).map(l => /^\d\. (?:\*\*)?([^:.*]+)/.exec(l)[1]), ["The mark", "`state", "The project file", "Remove the mark"]);
  assert.match(back, /^1\. \*\*The mark:\*\* `STAGE-REVIEW`, with `cut` the id of the new record and "taking CUT-<k> back" in its `text`\.$/m);
  assert.match(back, /^2\. [^\n]*the items back as `todo`, without the move's `ext`; their ids out of that record's `moved`; and the new record, with `verdict: "keep"`, no `by`, and as `limit` the number of PRs they name, or planned once the items are back\.$/m);
  assert.match(back, /^3\. [^\n]*also its number out of `Order:`, each Needs and each criterion written back, and "Dropped: taken back" under its subheading in "Carried forward"\. Never delete its row: `stages` and `<total>` stay, since the row stays\.$/m);
  assert.match(back, /^After a compaction, a mark with that `text` sends you through these steps again: write only what is missing\.$/m);
  assert.match(back, /^\*\*The destination has started\*\*: take nothing back here\. The developer decides it in that stage's hub\.$/m);
});

test("Stage review keeps what A plan that grew held for a hub that is not part of a project, and tells an older hub its limit", () => {
  const alone = part("A hub that is not part of a project"), older = part("A hub from an older version");
  assert.match(alone, /its developer decides that at every level/);
  assert.match(alone, /When the developer confirms a new stage and this hub was not part of a project, write the record first/);
  assert.match(alone, /run `findhub\.cjs` as "When to stage" does and choose a `<feature-slug>` that no `\.project\.md` file it prints uses \(never overwrite one\)/);
  assert.match(alone, /with itself as stage 1 under its own folder name, which it keeps/);
  assert.match(alone, /`project`, `stage: 1`, and `stages` to `state\.js`/);
  assert.match(older, /^A `state\.js` with no `planLimit` was started before this rule\. No start is held in it, and nothing here stops it\.$/m);
  assert.match(older, /On its resume, run `node <this skill's folder>\/scripts\/startcheck\.cjs <hub>`, and give the hub its limit in one edit\./);
  assert.match(older, /`status: "answered"`, `by: "hub"`, `verdict: "base"`[^\n]*With no such part, write `planLimit: 15` and no record\./);
  assert.match(older, /^That `base` is no raise: the one keep of your own is still yours after it\.$/m);
});

test("the project file has an order of its own and numbers that never change, and a stage closes by its criteria", () => {
  const file = section("The project file"), cut = section("Cutting the stages"), close = section("Closing a stage");
  assert.match(file, /^- `Order: 1 → 2 → 3`: one line right above the table of `## Stages`, the stages' numbers in the order they run\. Write it when you create the file\. A stage that is dropped is not in it\./m);
  assert.match(file, /A file without this line was written by an older version: its stages run in the order of their numbers\.$/m);
  assert.match(file, /^A stage's number is its name and never changes: a new stage takes the highest number in the table plus one, wherever it runs, and no row is ever deleted\./m);
  assert.match(file, /^So read the "next", the "previous" and the "last" stage from `Order:`, never from the numbers\. The "latest closed" stage is the nearest closed one before this stage in `Order:`\.$/m);
  assert.match(cut, /^The exception of check 2 is not for a stage that holds an item you sized without reading its code: such a stage holds 12 PRs or fewer\.$/m);
  assert.match(cut, /^- When more than one boundary passes the checks, take the first by points 1 to 3 of "Stage review", step 5\.$/m);
  assert.match(cut, /^- Say why each boundary is where it is: one sentence at the end of the Outcome, in the row of the stage it ends/m);
  assert.match(cut, /a stage that turns out over its limit is handled as "Stage review" says\.$/m);
  assert.match(section("Showing the stages"), /^  - For an estimate over 15, step 5 writes that decision as the `CUT-1` of "Stage review", "The record", and the estimate as `planLimit`\.$/m);
  assert.match(close, /^A stage closes when every completion criterion of its row has a verdict, not when no item is left\. A verdict is one of three: met · moved to stage <n>, whose row now lists it · left out in the developer's words\./m);
  assert.match(close, /^Dropping a stage also takes its number out of `Order:`, in the edit that writes "Dropped:"\.$/m);
});

test("every place that changes a running plan sends the hub to Stage review, with the sentence the rule gives", () => {
  const lines = f => read(f).split("\n"), TO = '[staging.md](staging.md), "Stage review"';
  const skill = lines("SKILL.md");
  assert.match(skill.find(l => l.startsWith("**While it runs.**")), /"While a stage runs", when a decision is made that a later stage depends on, yours included\. Any hub reads its "Stage review" before its plan changes\.$/);
  const resume = skill.slice(skill.findIndex(l => l.includes("**Resume** an existing hub:"))).filter(l => l.startsWith("   - "));
  assert.ok(resume.includes('   - No `planLimit`: write it by staging.md, "Stage review".'), "the Resume step gives an older hub its limit");
  assert.ok(resume[resume.length - 1].startsWith("   - Start the sync"), "before anything starts");
  // At high the developer also hears of a stage review that is theirs to decide: the level table and the checkpoint rule say so,
  // each before the words Stable's own test counts twice, so that a promotion leaves that count as it is.
  const HEARS = "a stage review that is theirs, a stop-list hit, a blocked item, and the end";
  assert.ok(skill.find(l => l.startsWith("| When the developer hears from you |")).endsWith(`| ${HEARS} |`));
  assert.ok(skill.find(l => l.startsWith("- Message the developer only at a **checkpoint**")).includes(`At \`high\`, only ${HEARS}. `));
  assert.strictEqual(read("SKILL.md").split("a stop-list hit, a blocked item, and the end").length, 3);
  const checking = skill.find(l => l.startsWith("**Checking `state.js`.**"));
  assert.ok(checking.includes('`--gone <id>` is only for an item the developer cut. `--moved <id>` is only for a move by staging.md, "Stage review".'), checking);
  // The one promise that a change of plan is said "in your next message" is gone: at high that message can be the final report.
  const start = lines("references/start.md");
  assert.doesNotMatch(read("SKILL.md") + read("references/start.md"), /say what changed in your next message/);
  assert.ok(start.some(l => l.endsWith(`Items added or cut again later in the run need no new approval: ${TO}, says what to check first and how the developer learns of it.`)));
  const zero = start.findIndex(l => l.startsWith("   0. "));
  assert.strictEqual(start[zero + 1], `      A \`held:\` that names the plan's limit sends you to ${TO}.`);
  assert.ok(start[zero + 2].startsWith("   1. "), start[zero + 2]);
  assert.ok(section("Writing the plan into state.js", read("references/splitting.md")).split("\n").includes(`- Before you add an item to a plan that runs, by a split, a missing step or new work, read ${TO}.`));
  const cleanup = lines("references/cleanup.md"), at = cleanup.indexOf(`When a parked or dropped item leaves a criterion of this stage with no item, read ${TO}.`);
  assert.ok(at > 0 && cleanup[at - 1] === "" && cleanup[at + 1] === "" && cleanup[at + 2] === "## Closing the hub", "a paragraph of its own at the end of Parking or dropping an item");
  const model = lines("references/worker-model.md"), old = model.findIndex(l => l.startsWith("- **The old pull request.**"));
  assert.strictEqual(model[old + 1], `- A parked item that is taken up again is an added item: ${TO}.`);
  const begin = section("Starting a stage").split("\n"), one = begin.findIndex(l => l.startsWith("1. "));
  assert.strictEqual(begin[one + 1], '   Hold what step 1 put under open questions against this stage\'s row by "Stage review" before you plan.');
  // Step 1 has bullets of its own for what a changed line of the spec leaves in the project file (spec-change.md): they stand between the line and step 2.
  const two = begin.findIndex(l => l.startsWith("2. "));
  assert.ok(two > one + 1 && begin.slice(one + 2, two).every(l => l.startsWith("   - **")), begin[one + 2]);
  const marks = read("references/dashboard.md").split("**Cut off between 2 and 3.**")[1].split("\n## ")[0].split("\n").filter(l => l.startsWith("- "));
  assert.strictEqual(marks[marks.length - 1], `- **A \`STAGE-REVIEW\` decision is \`watching\`**: the review was cut off. Go on with ${TO}.`);
  // What the scripts print names the same place, for a hub that never read the new text.
  for (const f of ["scripts/startcheck.cjs", "scripts/statecheck.cjs"]) assert.ok(read(f).includes('references/staging.md, "Stage review"'), f);
});

test("the experiment is listed where the preview's experiments are, and changes no file of Stable", () => {
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "canary", "profile.json"), "utf8"));
  assert.ok(profile.features.includes("stage-review"));
  assert.match(fs.readFileSync(path.join(ROOT, "canary", "README.md"), "utf8"), /^`stage-review` /m);
  const patch = fs.readFileSync(path.join(ROOT, "tools", "canary", "stage-review.patch"), "utf8");
  const files = [...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map(m => m[1]);
  assert.deepStrictEqual(files, ["SKILL.md", "references/cleanup.md", "references/dashboard.md", "references/spec-change.md", "references/splitting.md", "references/staging.md", "references/start.md", "references/worker-model.md",
    "scripts/stagecheck.cjs", "scripts/stageplan.cjs", "scripts/startcheck.cjs", "scripts/statecheck.cjs", "templates/state.js"].map(f => `skills/hub/${f}`));
  // spec-change.md is in it for one line: it names the section that this experiment replaces, and repeats the promise of start.md that it takes back.
  // Not the worker protocol, and not sync.cjs or a page: no running worker is sent a new protocol for this, and no hub folder gets a new copy.
  for (const f of ["references/worker-spec.md", "references/walkthrough.md", "references/claude-app.md", "templates/sync.cjs", "templates/dashboard.html"]) assert.ok(!files.includes(`skills/hub/${f}`), f);
});
