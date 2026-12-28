"use strict";
// What a hub counts of its plan, the limit it holds that count against, and the project file of a stage hub
// (references/staging.md, "Stage review"). Required by startcheck.cjs and statecheck.cjs, never run by the hub. It is given
// state.js as its caller read it, reads archive.js, spec.md and the project file itself, and writes nothing.
//   archive(hub)           archive.js as plain data; {} when it is missing or does not run.
//   counts(S, A, started)  the two counts, each a Set of item ids.
//                          passed: the PR items that have started or are done. An item past todo in a lane with countsAsPr; an
//                          id of archive.js whose stub is in such a lane or in no lane; an item of any lane with a worker row, in
//                          state.js or archive.js (a parked item, one that waits for its next worker); and each id of `started`
//                          that is an item: a start state.js does not hold yet.
//                          planned: those, and the items in todo of the lanes with countsAsPr.
//   records(S, A)          the CUT-<k> decisions of both files, oldest first. state.js wins for an id both hold.
//   limit(S, A, hub)       { limit, from, problems }. `limit` is the number of PRs that may pass through this hub, or null for
//                          a hub that started before this rule: no planLimit, and no CUT-<k> in either file. It starts at 15
//                          and moves with the answered records in their order. A record with a `by`, which the hub took
//                          alone, moves it only as the rules allow: one `keep` in a hub, by 5, in a stage hub; a `move` or an
//                          `insert` leaves it; a `base` sets it only as the first record of a hub that something has passed
//                          through. A stage hub has a whole number as `stage`, and the first line of its spec.md names a
//                          project file that is there. A record that breaks a rule moves nothing and is a line of `problems`
//                          ([where, why]). A planLimit that is neither 15 nor what the records give is a problem too, and is
//                          not in force.
//   moves(record)          true for a record whose `moved` counts: one that is not answered yet, and an answered `move` or
//                          `insert`. An answered `keep` moves nothing, whatever the question left in it.
//   leaving(S, A)          a Map from each item of state.js that such a record names in `moved` to the latest such record.
//   review(S, A, hub)      what both checks say of the plan: the limit and its problems, `passed` and `planned` as numbers,
//                          `staying` (planned, less the items not started that an answered record moves away), `open` (the
//                          first open record), `marked` (a STAGE-REVIEW decision is there), `half` ([record, ids] for each
//                          answered record whose moved items are still in state.js), `next` (the k of the next record),
//                          `fresh` (nothing has passed through), and `mark`: null, or { cut, state } for the STAGE-REVIEW
//                          decision. `cut` is the id its `cut` names, the record this review writes, and `state` says how far
//                          the review came: "none" (no such record yet), "open" (it waits for the developer), "answered"
//                          (the conclusion stands, and what it decided is not finished). A mark without `cut`, from the first
//                          form of the rule, is "open" beside an open record and "none" otherwise.
//   destination(hub, to)   the row of stage `to` in the project file, when an item may move there: { row, name }, or { why }.
//                          The file is <the hub folder's parent>/<the name in the first line of spec.md>. The hub's own row is
//                          the one with a cell that is its folder's name, whatever the table's headings say; the same column
//                          gives every other row's folder, and the first column of that row that is a number gives every
//                          row's number. A row takes an item when it is another stage's, no line `Dropped:` stands under
//                          the subheading of "Carried forward" that holds its number, its number stands in the line `Order:`
//                          above the table, and its folder does not exist.
//   holds(row, id)         true when a cell of that row names the item, as a word of its own.
const fs = require("node:fs");
const path = require("node:path");
const { run } = require("./statefile.cjs");

const LIMIT = 15, RAISE = 5;
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const objs = v => (Array.isArray(v) ? v : []).filter(isObj);
const whole = n => Number.isInteger(n) && n > 0;
const ids = v => (Array.isArray(v) ? v : []).map(String);
// A value on one line, and only as far as it tells which value it is.
const show = v => {
  const s = v === undefined ? "missing" : JSON.stringify(v).replace(/[\u007f-\u009f\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return s.length > 60 ? `${s.slice(0, 60)}...` : s;
};

function archive(hub) {
  try {
    const A = run(fs.readFileSync(path.join(hub, "archive.js"), "utf8")).HUB_ARCHIVE;
    if (isObj(A)) return A;
  } catch {}
  return {};
}
const archived = A => Object.keys(isObj(A.items) ? A.items : {});

function counts(S, A = {}, started = []) {
  const all = new Set(), own = new Set(), passed = new Set(), planned = new Set();
  for (const lane of objs(S.lanes)) for (const item of objs(lane.items)) {
    const id = String(item.id);
    all.add(id);
    if (!lane.countsAsPr) continue;
    own.add(id);
    planned.add(id);
    if (item.status !== "todo") passed.add(id);
  }
  for (const id of archived(A)) if (own.has(id) || !all.has(id)) passed.add(id);
  for (const id of [...objs(S.workers), ...objs(A.workers)].map(w => String(w.item)).concat(ids(started))) if (all.has(id)) passed.add(id);
  for (const id of passed) planned.add(id);
  return { passed, planned };
}

function records(S, A = {}) {
  const byId = new Map();
  for (const d of [...objs(A.decisions), ...objs(S.decisions)]) {
    const m = typeof d.id === "string" && /^CUT-(\d+)$/.exec(d.id);
    if (m) byId.set(d.id, { ...d, k: Number(m[1]) });
  }
  return [...byId.values()].sort((a, b) => a.k - b.k);
}

const fresh = (S, A = {}) => !counts(S, A).passed.size;

function limit(S, A = {}, hub) {
  const problems = [], all = records(S, A);
  // Why this hub is no stage hub, or "": read only for a record the hub took alone.
  let why;
  const single = () => why !== undefined ? why : (why = !whole(S.stage) ? "state.js names no stage" : hub === undefined ? "" : (project(hub).why || "").replace(/: this hub is not part of a project$/, ""));
  let now = LIMIT, from = null, keeps = 0, first = true;
  for (const r of all.filter(r => r.status === "answered")) {
    const opens = first, to = r.limit;
    first = false;
    if (to !== undefined && !whole(to)) { problems.push([r.id, `its limit is ${show(to)}, not a whole number of PRs`]); continue; }
    if (r.by !== undefined) { // any `by` is the hub's: only a record without one is the developer's
      const alone = ["keep", "move", "insert"].includes(r.verdict) ? r.verdict : "";
      if (alone && single()) { problems.push([r.id, `the hub took ${alone === "insert" ? "a new stage" : `a ${alone}`} alone, and ${single()}: a hub that is not part of a project asks the developer at every level`]); continue; }
      if (alone === "keep" && ++keeps > 1) { problems.push([r.id, "it is the second keep the hub took alone: a hub raises its limit alone once, so the developer decides this one"]); continue; }
      if (alone === "keep" && to !== now + RAISE) { problems.push([r.id, `its limit is ${show(to)}, and a keep the hub took alone raises the limit by ${RAISE}, from ${now} to ${now + RAISE}`]); continue; }
      if (r.verdict === "base" && fresh(S, A)) { problems.push([r.id, "the hub wrote a base alone, and nothing has started here: only a hub that started under an older version writes its first limit itself, so the developer decides a limit over 15"]); continue; }
      if (alone !== "keep" && !(r.verdict === "base" && opens) && to !== undefined && to !== now) { problems.push([r.id, `its limit is ${show(to)}, and only a keep moves the limit, which is ${now}`]); continue; }
    }
    if (to !== undefined) { now = to; from = r.id; }
  }
  const own = S.planLimit;
  if (own === undefined) return { limit: all.length ? now : null, from, problems };
  if (own !== LIMIT && own !== now) problems.push(["planLimit", `it is ${show(own)}, not 15 or ${from === null ? "the limit of an answered CUT-<k> decision" : `the ${now} that ${from} gives`}: the limit moves only with a record (references/staging.md, "Stage review")`]);
  return { limit: own === LIMIT || own === now ? own : now, from, problems };
}

const moves = r => r.status !== "answered" || ["move", "insert"].includes(r.verdict);
function leaving(S, A = {}) {
  const here = new Set(objs(S.lanes).flatMap(lane => objs(lane.items)).map(item => String(item.id))), out = new Map();
  for (const r of records(S, A).filter(moves)) for (const id of ids(r.moved)) if (here.has(id)) out.set(id, r);
  return out;
}

function review(S, A = {}, hub) {
  const C = counts(S, A), all = records(S, A), half = new Map();
  let going = 0;
  for (const [id, r] of leaving(S, A)) {
    if (r.status !== "answered") continue;
    half.set(r.id, [r, [...(half.get(r.id) || [r, []])[1], id]]);
    if (!C.passed.has(id) && C.planned.has(id)) going++;
  }
  const open = all.find(r => r.status === "open"), m = objs(S.decisions).find(d => d.id === "STAGE-REVIEW");
  let mark = null;
  if (m) {
    const cut = typeof m.cut === "string" && /^CUT-\d+$/.test(m.cut) ? m.cut : "", r = cut ? all.find(r => r.id === cut) : open;
    mark = { cut: r ? r.id : cut, state: !r ? "none" : r.status === "answered" ? "answered" : "open" };
  }
  return { ...limit(S, A, hub), passed: C.passed.size, planned: C.planned.size, staying: C.planned.size - going, open, marked: !!m, mark,
    half: [...half.values()], next: (all.length ? all[all.length - 1].k : 0) + 1, fresh: fresh(S, A) };
}

// The first line of spec.md names the project file: `Project: <project-slug>.project.md · stage <n> of <total>`.
function project(hub) {
  let first;
  try { first = fs.readFileSync(path.join(hub, "spec.md"), "utf8").replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0]; }
  catch (e) { return { why: `spec.md cannot be read (${e.code || "no file"})` }; }
  const m = /^Project:[ \t]*([A-Za-z0-9][A-Za-z0-9._-]*\.project\.md)(?=[ \t]|$)/.exec(first);
  if (!m) return { why: "the first line of spec.md names no project file: this hub is not part of a project" };
  const file = path.join(path.dirname(path.resolve(hub)), m[1]);
  try { return { name: m[1], file, text: fs.readFileSync(file, "utf8") }; }
  catch (e) { return { why: `${m[1]} cannot be read beside the hub folder (${e.code || "no file"})` }; }
}

// The cells of a table row, each without the marks around a name.
const cells = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(c => c.trim().replace(/^[`*]+|[`*]+$/g, "").trim());
// The rows of the table that holds the hub's own row, each { n, folder, cells, col, num, own }.
function stages(text, own) {
  const lines = text.split(/\r?\n/), isRow = l => /^[ \t]*\|/.test(l || "");
  const mine = lines.map((l, i) => [l, i]).filter(([l]) => isRow(l) && cells(l).includes(own));
  if (mine.length !== 1) return { why: mine.length ? "more than one row has this hub's folder" : "no row of a table has this hub's folder in a cell" };
  let from = mine[0][1], to = from;
  while (isRow(lines[from - 1])) from--;
  while (isRow(lines[to + 1])) to++;
  const mineCells = cells(mine[0][0]), col = mineCells.indexOf(own), num = mineCells.findIndex(c => /^\d+$/.test(c));
  if (num < 0) return { why: "this hub's row has no number" };
  return { above: lines.slice(0, from), rows: lines.slice(from, to + 1).map((l, k) => ({ c: cells(l), own: from + k === mine[0][1] })).filter(r => /^\d+$/.test(r.c[num] || ""))
    .map(r => ({ n: Number(r.c[num]), folder: r.c[col] || "", cells: r.c, col, num, own: r.own })) };
}
// The stages in the order they run, from the line `Order: 1 → 2 → 6 → 3` nearest above the table; null when there is none.
function order(above) {
  const line = above.filter(l => /^Order:/.test(l)).pop();
  return line === undefined ? null : (line.match(/\d+/g) || []).map(Number);
}

// True when "Carried forward" says the stage is dropped: a line that starts with `Dropped:` under the subheading whose first
// number is the stage's.
function dropped(text, n) {
  const lines = text.split(/\r?\n/), at = lines.findIndex(l => /^##[ \t]+Carried forward[ \t]*$/.test(l));
  let mine = false;
  for (const l of at < 0 ? [] : lines.slice(at + 1)) {
    if (/^#{1,2}[ \t]/.test(l)) break;
    if (/^#{3,}[ \t]/.test(l)) mine = Number((/\d+/.exec(l) || [""])[0] || NaN) === n;
    else if (mine && /^[ \t]*(?:[-*][ \t]+)?Dropped:/.test(l)) return true;
  }
  return false;
}

function destination(hub, to) {
  const P = project(hub);
  if (P.why) return P;
  const T = stages(P.text, path.basename(path.resolve(hub)));
  if (T.why) return { why: `${P.name}: ${T.why}` };
  const rows = T.rows.filter(r => r.n === to);
  if (rows.length !== 1) return { why: `${P.name} has ${rows.length ? "more than one row" : "no row"} for stage ${to}` };
  const [row] = rows, line = order(T.above);
  if (row.own) return { why: `stage ${to} is this hub's own row in ${P.name}` };
  if (dropped(P.text, to)) return { why: `stage ${to} is dropped: "Carried forward" in ${P.name} says so under its subheading` };
  if (!line) return { why: `${P.name} has no \`Order:\` line: write it above the table, the stages in the order they run` };
  if (!line.includes(to)) return { why: `the \`Order:\` line of ${P.name} does not hold stage ${to}: a stage that is out of the order takes no item` };
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(row.folder)) return { why: `the row of stage ${to} in ${P.name} names no hub folder` };
  const dir = path.join(path.dirname(P.file), row.folder);
  if (fs.existsSync(path.join(dir, "state.js"))) return { why: `stage ${to} has started: its folder ${row.folder} holds a state.js` };
  if (fs.existsSync(dir)) return { why: `stage ${to} is prepared: its folder ${row.folder} exists, and what it holds was written without the item` };
  return { row, name: P.name };
}
const holds = (row, id) => row.cells.some((c, k) => k !== row.num && k !== row.col && new RegExp(`(?<![A-Za-z0-9_-])${String(id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_-])`).test(c));

module.exports = { LIMIT, RAISE, archive, counts, records, limit, moves, leaving, review, destination, holds, whole };
