#!/usr/bin/env node
"use strict";
// Counts, from hub folders, how many pull requests passed through each hub, what it planned, and what its stage's row
// estimated, so that the limits of a stage review (#523) can be held against real runs.
//
//   node tools/stage-stats.cjs [--json] <folder>...
//
// <folder> is a hub folder (it holds state.js) or a folder of hub folders, such as a repo's _hub or _hub-canary: then
// each folder in it that holds a state.js is read. A hub folder named twice is read once. Nothing is written anywhere.
// state.js and archive.js are run as data, with run() of skills/hub/scripts/statefile.cjs: in a context of their own
// and under its timeout, and never loaded as code of this process.
// One line for each hub folder, with the same fields in the same order:
//   <folder name>: planned 59, passed 51, merged 49, todo 8; limit none; stage 2 of 5; autonomy high; closed no;
//   reviews keep 0 move 0 insert 0 (by hub 0); row estimate 15
// - planned, passed, merged: what tally() below counts, and todo is what is planned and has not passed;
// - limit: the planLimit of state.js when it is a number, else "none" (a hub from before the stage review has none);
// - stage: the stage and stages of state.js, or else the numbers of the first line of spec.md
//   ("Project: <project-slug>.project.md · stage <n> of <total>"); "none" for a hub that is no stage of a project;
// - autonomy: one of the four levels, "low" when state.js names none of them; closed: yes for closed: true;
// - reviews: the answered CUT-<k> decisions by their verdict (keep, move, insert), from state.js and archive.js, and
//   how many of those have by: "hub";
// - row estimate: for a stage hub, the estimate its row gives in a <project-slug>.project.md beside the hub folder.
//   The row is the one table row, in those files, with a cell that is the hub folder's name: the headers may be in the
//   developer's language, so no header is read. Of its other cells, the one that names the most of the hub's item ids
//   holds the pull requests. The estimate is the number there that an estimate's word stands before ("about 15",
//   "~15", "expected 6"), that "PRs" follows ("15 PRs"), or that ends the cell alone: as the whole cell, in brackets
//   ("(15)"), or after a semicolon, a middle dot or a line break. Of a range ("12-15") it is the upper end. Digits of a
//   word that also holds a letter, as an item id does, are no number. "?" when no row, no such cell or no such number
//   is found, when two numbers disagree, or when an item id of the hub holds no letter: it does not guess. "none" for
//   a hub that is no stage.
// A folder whose state.js or archive.js cannot be read is one line, "<folder name>: unreadable: <reason>", and the
// others are still read. Then a summary: how many hubs were read and how many were not; the lowest, the median and the
// highest count of passed; how many hubs passed more than 12, 15, 20 and 30; and, over the stage hubs with a row
// estimate, the lowest, the median and the highest of planned divided by the estimate.
// --json prints the same as one object, { hubs, summary }, and nothing else.
// What it prints of a hub folder is its name, numbers, and the level: no title, owner, path or sentence of the hub, and
// the reason for an unreadable file is in this tool's words, since an error's message may quote the file.
// Exit 0: at least one hub was read. Exit 2, with a "usage:" line: no folder, an option it does not know, or no hub
// folder in any of the folders. Exit 2 as well when no hub folder that was found could be read. A folder that holds
// no hub folder beside one that does is named on stderr, and the run goes on.
const fs = require("node:fs");
const path = require("node:path");
const { run } = require("../skills/hub/scripts/statefile.cjs");

const OVER = [12, 15, 20, 30];
const LEVELS = ["very-low", "low", "medium", "high"];
const VERDICTS = ["keep", "move", "insert"];

// What the stage review counts in a hub, as ids, from the values of state.js and archive.js. It names nothing outside
// itself, so that a script of the skill can hold the same definitions:
//   own lanes       the lanes with countsAsPr: true;
//   passed through  the items of the own lanes whose status is not "todo"; the ids archive.js holds whose stub is in an
//                   own lane or in no lane at all; and the items of the other lanes that a worker row names, in either
//                   file, since archive.cjs moves a done row with its merged item. Each id once;
//   planned         those, and the items of the own lanes with the status "todo";
//   merged          the planned ones with the status "merged", and an archived id with no stub, since archive.cjs
//                   moves only merged items.
// An item with pr: false, a job without a pull request, is in none of them, whatever its lane and its status.
function tally(state, archive) {
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
  const S = isObj(state) ? state : {}, A = isObj(archive) ? archive : {};
  const lanes = list(S.lanes), own = (lane) => lane.countsAsPr === true;
  // Where each id stands: in an own lane before any other, should a state.js hold an id twice.
  const place = new Map();
  for (const lane of [...lanes.filter(own), ...lanes.filter((l) => !own(l))]) for (const item of list(lane.items)) {
    if (typeof item.id !== "string" && typeof item.id !== "number") continue;
    if (!place.has(String(item.id))) place.set(String(item.id), { own: own(lane), status: item.status, job: item.pr === false });
  }
  const worked = new Set([...list(S.workers), ...list(A.workers)].map((w) => String(w.item)));
  const passed = new Set();
  for (const [id, at] of place) if (!at.job && (at.own ? at.status !== "todo" : worked.has(id))) passed.add(id);
  for (const id of Object.keys(isObj(A.items) ? A.items : {})) if (!place.has(id) || place.get(id).own && !place.get(id).job) passed.add(id);
  const planned = new Set(passed);
  for (const [id, at] of place) if (at.own && !at.job) planned.add(id);
  const merged = [...planned].filter((id) => !place.has(id) || place.get(id).status === "merged");
  return { planned: [...planned], passed: [...passed], merged };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);

// The answered records of a stage review, CUT-<k>, by their verdict, and how many of them the hub decided alone. A
// record archive.cjs moved keeps its fields in archive.js, and one that is in both files is read from state.js.
function reviews(state, archive) {
  const records = new Map();
  for (const d of [...list(archive.decisions), ...list(state.decisions)]) if (/^CUT-\d+$/.test(String(d.id))) records.set(String(d.id), d);
  const r = { keep: 0, move: 0, insert: 0, byHub: 0 };
  for (const d of records.values()) {
    if (d.status !== "answered" || !VERDICTS.includes(d.verdict)) continue;
    r[d.verdict]++;
    if (d.by === "hub") r.byHub++;
  }
  return r;
}

// The cells of a table row of Markdown: a `\|` is text and no border.
const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());
// The folder a cell names: without its code marks and without a path before the name.
const folderOf = (cell) => cell.replace(/`/g, "").trim().replace(/\/+$/, "").split("/").pop();

// The rows of a project file that hold the hub folder's name as one cell, each { cells, at } with the place of that cell.
function rowsOf(text, folder) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const cells = cellsOf(line), at = cells.findIndex((c) => folderOf(c) === folder);
    if (at >= 0) rows.push({ cells, at });
  }
  return rows;
}

// An item id where it stands as a word of its own: "N1" in "N1-N3" and in "N1:", and not in "N12".
const idIn = (id) => new RegExp(`(?<![A-Za-z0-9_])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`, "g");

// A number or a range that is no part of a word, of "#41" or of "1.5".
const NUMBER = String.raw`(?<![A-Za-z0-9_#.])(\d+)(?:\s*(?:-|–|~|to)\s*(\d+))?(?![A-Za-z0-9_]|[.,]\d)`;
const COUNTED = String.raw`(?:PRs?|pull requests?)(?![A-Za-z0-9_])`;
// The words a hub writes before its estimate, in English and in Korean, the two languages the pages speak; "~" too,
// where it joins no range.
const BEFORE = new RegExp(String.raw`(?:(?<!\p{L})(?:about|around|roughly|approximately|approx\.?|estimated?|est\.?|expected|약|대략|예상|추정)|(?<!\d\s*)[~≈])\s*:?\s*${NUMBER}`, "giu");
const AFTER = new RegExp(String.raw`${NUMBER}\s*${COUNTED}`, "giu");
// Alone at the end: the whole cell, or what follows a bracket, a semicolon, a middle dot or a line break, with its unit
// or none. A number that ends a sentence ("Raise the limit to 20") is not alone.
const LAST = new RegExp(String.raw`(?:^|[(\[;·])\s*${NUMBER}\s*(?:${COUNTED}|개|건)?[\s)\].]*$`, "iu");

// The estimate a cell of pull requests gives, or null when it gives none this can be sure of. `ids` are the hub's item
// ids: where one of them holds no letter, a number of the cell may be an item, so none is read.
function estimateIn(cell, ids) {
  if (ids.some((id) => !/[A-Za-z]/.test(id))) return null;
  let text = cell.replace(/<br\s*\/?>/gi, " ; ").replace(/[`*]/g, "").replace(/(\d)(?=PRs?(?![A-Za-z0-9_]))/gi, "$1 ");
  // A word with a letter and a digit is an id or a name, and so is what a dash joins to it ("B2-B4", "A1~12", "v2"):
  // its digits count nothing.
  text = text.replace(/[A-Za-z0-9_]+(?:[-–~][A-Za-z0-9_]+)*/g, (word) => (/[A-Za-z]/.test(word) && /\d/.test(word) ? " " : word));
  const found = new Set();
  const take = (m) => { if (m) found.add(Math.max(Number(m[1]), Number(m[2] || 0))); };
  for (const m of text.matchAll(BEFORE)) take(m);
  for (const m of text.matchAll(AFTER)) take(m);
  take(LAST.exec(text));
  const [n] = found;
  return found.size === 1 && n > 0 ? n : null;
}

// The estimate of a row: read from the one cell, beside the folder's, that names the most of the hub's ids.
function estimateOf({ cells, at }, ids) {
  const named = cells.map((cell, i) => (i === at ? 0 : ids.filter((id) => idIn(id).test(cell)).length));
  const most = Math.max(...named);
  if (!most || named.filter((n) => n === most).length > 1) return null;
  return estimateIn(cells[named.indexOf(most)], ids);
}

// What a file of a hub folder sets as window[global]: { value }, { missing: true }, or { why } in this tool's own words.
function load(dir, name, global) {
  let src, value;
  try {
    // Only a regular file is opened: reading a pipe would never return.
    if (!fs.statSync(path.join(dir, name)).isFile()) return { why: `${name} is not a file` };
    src = fs.readFileSync(path.join(dir, name), "utf8");
  } catch (e) { return e.code === "ENOENT" ? { missing: true } : { why: `${name} cannot be read (${e.code || "error"})` }; }
  try { value = run(src)[global]; }
  catch (e) { return { why: e.step === "copy" ? `${name} cannot be copied as JSON` : `${name} does not run` }; }
  return isObj(value) ? { value } : { why: `${name} sets no ${global} object` };
}

const whole = (v) => (Number.isInteger(v) && v > 0 ? v : null);

// One hub folder: its counts, or { folder, unreadable }. `projects` are the texts of the project files beside it.
function readHub(dir, projects) {
  const folder = path.basename(path.resolve(dir));
  const state = load(dir, "state.js", "HUB_STATE");
  if (!state.value) return { folder, unreadable: state.why || "state.js cannot be read (ENOENT)" };
  const archive = load(dir, "archive.js", "HUB_ARCHIVE");
  if (archive.why) return { folder, unreadable: archive.why };
  const S = state.value, A = archive.value || {};
  const t = tally(S, A);
  let stage = whole(S.stage), stages = whole(S.stages);
  if (stage === null) {
    let first = "";
    try { [first] = fs.readFileSync(path.join(dir, "spec.md"), "utf8").replace(/^\uFEFF/, "").split(/\r?\n/); } catch {}
    const m = /^Project: .*\.project\.md · stage (\d+) of (\d+)\s*$/.exec(first);
    if (m) { stage = whole(Number(m[1])); stages = stages || whole(Number(m[2])); }
  }
  let rowEstimate = null;
  if (stage !== null) {
    const rows = projects.flatMap((text) => rowsOf(text, folder));
    if (rows.length === 1) rowEstimate = estimateOf(rows[0], t.planned);
  }
  return { folder, planned: t.planned.length, passed: t.passed.length, merged: t.merged.length, todo: t.planned.length - t.passed.length,
    limit: typeof S.planLimit === "number" && Number.isFinite(S.planLimit) ? S.planLimit : null, stage, stages: stage === null ? null : stages,
    autonomy: LEVELS.includes(S.autonomy) ? S.autonomy : "low", closed: S.closed === true, reviews: reviews(S, A), rowEstimate };
}

// The lowest, the median and the highest of some numbers, to two decimals; null each for no number.
function spread(numbers) {
  const n = [...numbers].sort((a, b) => a - b);
  if (!n.length) return { min: null, median: null, max: null };
  const round = (x) => Math.round(x * 100) / 100;
  return { min: round(n[0]), median: round(n.length % 2 ? n[(n.length - 1) / 2] : (n[n.length / 2 - 1] + n[n.length / 2]) / 2), max: round(n[n.length - 1]) };
}

function summarize(hubs) {
  const read = hubs.filter((h) => !h.unreadable);
  const passed = read.map((h) => h.passed);
  const ratios = read.filter((h) => h.rowEstimate).map((h) => h.planned / h.rowEstimate);
  return { hubs: read.length, unreadable: hubs.length - read.length, passed: spread(passed),
    passedOver: Object.fromEntries(OVER.map((n) => [n, passed.filter((p) => p > n).length])),
    plannedPerEstimate: { hubs: ratios.length, ...spread(ratios) } };
}

// A name on one line: a control character in it is written as its escape.
const show = (name) => name.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

function line(h) {
  if (h.unreadable) return `${show(h.folder)}: unreadable: ${h.unreadable}`;
  const r = h.reviews, staged = h.stage !== null;
  return `${show(h.folder)}: planned ${h.planned}, passed ${h.passed}, merged ${h.merged}, todo ${h.todo}; limit ${h.limit === null ? "none" : h.limit}`
    + `; stage ${staged ? `${h.stage} of ${h.stages === null ? "?" : h.stages}` : "none"}; autonomy ${h.autonomy}; closed ${h.closed ? "yes" : "no"}`
    + `; reviews keep ${r.keep} move ${r.move} insert ${r.insert} (by hub ${r.byHub}); row estimate ${staged ? (h.rowEstimate === null ? "?" : h.rowEstimate) : "none"}`;
}

function showSummary(s) {
  // A count is printed as it is, and the median of an even number of counts may end in .5; a ratio has two decimals.
  const three = (v, digits) => (v.min === null ? "none" : `min ${v.min.toFixed(digits)}, median ${digits ? v.median.toFixed(digits) : v.median}, max ${v.max.toFixed(digits)}`);
  return [`summary: hubs ${s.hubs}, unreadable ${s.unreadable}`,
    `  passed through: ${three(s.passed, 0)}`,
    `  hubs that passed ${OVER.map((n) => `more than ${n}: ${s.passedOver[n]}`).join("; ")}`,
    `  planned / row estimate: ${three(s.plannedPerEstimate, 2)}; stage hubs with an estimate: ${s.plannedPerEstimate.hubs}`].join("\n");
}

const isDir = (dir) => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
const holdsState = (dir) => { try { fs.statSync(path.join(dir, "state.js")); return true; } catch { return false; } };

// The hub folders an argument names: itself when it holds a state.js, else the folders in it that do.
function hubsIn(dir) {
  if (holdsState(dir)) return [dir];
  let names = [];
  try { names = fs.readdirSync(dir).sort(); } catch {}
  return names.map((name) => path.join(dir, name)).filter((d) => isDir(d) && holdsState(d));
}

// The texts of the project files in a folder of hub folders.
function projectsIn(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((name) => name.endsWith(".project.md")).sort(); } catch {}
  return names.flatMap((name) => {
    try { return fs.statSync(path.join(dir, name)).isFile() ? [fs.readFileSync(path.join(dir, name), "utf8").replace(/^\uFEFF/, "")] : []; } catch { return []; }
  });
}

function main(argv) {
  const usage = () => { console.error("usage: node tools/stage-stats.cjs [--json] <hub folder, or a folder of hub folders>..."); return 2; };
  const json = argv.includes("--json");
  const folders = argv.filter((a) => a !== "--json");
  if (!folders.length || folders.some((a) => a.startsWith("-"))) return usage();
  const hubs = [], read = new Set(), projects = new Map();
  for (const folder of folders) {
    const found = hubsIn(folder);
    if (!found.length) console.error(`stage-stats: ${show(path.basename(path.resolve(folder)))} holds no hub folder (a folder with state.js in it)`);
    for (const dir of found) {
      let real = path.resolve(dir);
      try { real = fs.realpathSync(dir); } catch {}
      if (read.has(real)) continue;
      read.add(real);
      const beside = path.dirname(path.resolve(dir));
      if (!projects.has(beside)) projects.set(beside, projectsIn(beside));
      hubs.push(readHub(dir, projects.get(beside)));
    }
  }
  if (!hubs.length) return usage();
  const summary = summarize(hubs);
  console.log(json ? JSON.stringify({ hubs, summary }, null, 1) : `${hubs.map(line).join("\n")}\n\n${showSummary(summary)}`);
  if (summary.hubs) return 0;
  console.error("stage-stats: no hub folder could be read");
  return 2;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { tally, reviews, rowsOf, estimateIn, estimateOf };
