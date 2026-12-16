#!/usr/bin/env node
"use strict";
// Moves the history a hub no longer edits out of its state.js into archive.js in the same folder, so the state.js the hub
// reads whole on a resume and after a compaction stays small. dashboard.html reads both files and draws the same page.
//   node <this skill's folder>/scripts/archive.cjs <hub folder>
// What moves (a live worker is a `workers` row whose tone is not "done"):
//   - an item with status "merged" and no live worker for its id: every field but id, title, status, phases, pr, repo, and
//     after goes to items[<id>] in archive.js; the rest stays in its lane as a stub, so its card and the arrows still draw;
//   - an answered decision whose `items` names at least one item, every one of them such a merged item;
//   - a worker row with tone "done" whose item is such a merged item. The done rows of an item still in work stay: the
//     hub chooses a replacement worker from them (references/worker-model.md).
// It moves nothing while dashboard.html, walkthrough.html, or sync.cjs in the hub folder does not read archive.js: a copy
// from before archive.js (a skill update the hub has not resumed under yet) would drop what moved from the page.
// State wins: the hub never edits archive.js. A field it sets on a stub shows on the page over the archived one, and the
// next run moves it, replacing the archived value.
// Exit 0: "ok: moved <a> items, <b> decisions, and <c> worker rows to archive.js"; or "ok: nothing to move", or "ok: nothing
// moved: <files> in the hub folder do not read archive.js yet (...)", which write no byte and create no archive.js.
// Exit 2: "refused: <reason>". A refusal leaves both files as they were and removes its own temp files, except the
// refusal for a state.js that cannot be renamed into place, which comes after archive.js was replaced (below).
// state.js is written again whole: its leading comment stays, comments inside the object do not, and every array of
// records takes one record per line. The new texts are checked by running them: each must give the old value back,
// minus what moved. The writes go in this order: both new texts to temp files, both files read again and compared with
// what the run started from, archive.js renamed into place, then state.js. A run cut short between the two renames
// leaves the moved entries in both files, and the next run moves them again without a second copy: a decision or worker
// row identical to one already in archive.js is not added again, and an item's fields replace its archived ones.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const KEEP = ["id", "title", "status", "phases", "pr", "repo", "after"];
// The hub folder's copies that draw or read what moves: each must read archive.js before anything moves.
const PAGES = ["dashboard.html", "walkthrough.html", "sync.cjs"];
const HEAD = [
  "/* Hub archive: what scripts/archive.cjs moved out of state.js. A merged item's fields (its stub stays in state.js),",
  "   the answered decisions about merged items, and their done worker rows. Only archive.cjs writes this file; dashboard.html",
  "   draws it under state.js. To change an archived field, set it on the item's stub in state.js. */"
];

const tmps = [];
const refuse = why => {
  for (const t of tmps) { try { fs.rmSync(t, { force: true }); } catch {} }
  console.log(`refused: ${String(why).replace(/\s*\n\s*/g, " ")}`); // one line: the hub relays the reason as it was printed
  process.exit(2);
};
const args = process.argv.slice(2);
if (args.length !== 1) refuse("usage: archive.cjs <hub folder>");
const statePath = path.join(args[0], "state.js");
const archivePath = path.join(args[0], "archive.js");

const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);

// The file's bytes and text; null when it does not exist and may be missing.
function read(file, mayBeMissing) {
  let buffer;
  try { buffer = fs.readFileSync(file); }
  catch (e) { return e.code === "ENOENT" && mayBeMissing ? null : refuse(`${path.basename(file)} cannot be read (${e.code || e.message})`); }
  const text = buffer.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(buffer)) refuse(`${path.basename(file)} is not valid UTF-8`);
  return { buffer, text };
}

// True when v holds only what JSON gives back as it was: strings, finite numbers, booleans, null, arrays without holes,
// and plain objects. Anything else would read back different from the text this script writes.
function plain(v) {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (!(i in v) || !plain(v[i])) return false; return true; }
  if (typeof v !== "object" || Object.prototype.toString.call(v) !== "[object Object]") return false;
  return Object.keys(v).every(k => plain(v[k]));
}

// Runs a file the way the page runs it and returns the object it assigns to window[global], copied through JSON so that
// comparing it does not depend on the realm. afterEvaluate keeps the file's promise jobs inside the timeout.
function evaluate(src, global, label) {
  const ctx = { window: {} };
  try { vm.runInNewContext(src, ctx, { timeout: 1000, microtaskMode: "afterEvaluate" }); }
  catch (e) { return refuse(`${label} does not run (${e.message})`); }
  const v = ctx.window[global];
  if (v === undefined) refuse(`${label} sets no ${global}`);
  if (!isObj(v)) refuse(`${global} is not an object`);
  let copy;
  try { copy = JSON.parse(JSON.stringify(v)); }
  catch (e) { return refuse(`${global} cannot be copied as JSON (${e.message})`); }
  if (!plain(v)) refuse(`${label} holds a value that JSON does not keep as it is`);
  return copy;
}

// Walks the code of src from `from`, skipping strings and comments. onCode(i, c) gets each code character, and a string's
// opening quote; returning false stops the walk.
function scan(src, from, onCode) {
  const n = src.length;
  let i = from;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { i = src.indexOf("\n", i); if (i < 0) return; continue; }
    if (c === "/" && d === "*") { i = src.indexOf("*/", i + 2); if (i < 0) return; i += 2; continue; }
    if (onCode(i, c) === false) return;
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      i = j + 1;
    } else i++;
  }
}

// The index of the first code character at or after i, past whitespace and comments; src.length at the end, -1 inside
// a comment that never closes.
function skip(src, i) {
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src.startsWith("//", i)) { i = src.indexOf("\n", i); if (i < 0) return src.length; }
    else if (src.startsWith("/*", i)) { i = src.indexOf("*/", i + 2); if (i < 0) return -1; i += 2; }
    else return i;
  }
}

// The comments before `window.HUB_STATE = {`, which stay, after checking that the file holds that one assignment and
// nothing else: the script writes the file again from its value, so any other code would be lost.
function header(src) {
  const start = skip(src, 0);
  const m = /window\.HUB_STATE\s*=\s*\{/y;
  m.lastIndex = start;
  if (start < 0 || !m.exec(src)) refuse("state.js is not one window.HUB_STATE = {...} assignment");
  let depth = 0, close = -1;
  scan(src, m.lastIndex - 1, (i, c) => {
    if ("{[(".includes(c)) depth++;
    else if ("}])".includes(c) && --depth === 0) { close = i; return false; }
  });
  let end = close < 0 ? -1 : skip(src, close + 1);
  if (end >= 0 && src[end] === ";") end = skip(src, end + 1);
  if (end !== src.length) refuse("state.js holds code beside its window.HUB_STATE = {...} assignment");
  return src.slice(0, start).replace(/\s+$/, "");
}

// A value as one line of JSON, except that an array holding an object takes one line per element, while the object that
// holds the array keeps its own line around it (a lane around its items).
function nested(v, ind, eol) {
  if (Array.isArray(v) && v.some(isObj)) return "[" + eol + v.map(e => " ".repeat(ind + 2) + nested(e, ind + 2, eol)).join("," + eol) + eol + " ".repeat(ind) + "]";
  if (isObj(v)) return "{" + Object.keys(v).map(k => JSON.stringify(k) + ":" + nested(v[k], ind, eol)).join(",") + "}";
  return JSON.stringify(v);
}

// `window.<global> = {...};` with one key of the top object per line, and an array or object under it one entry per line.
function assignment(global, v, eol) {
  const entry = x => Array.isArray(x) && x.length ? "[" + eol + x.map(e => "    " + nested(e, 4, eol)).join("," + eol) + eol + "  ]"
    : isObj(x) && Object.keys(x).length ? "{" + eol + Object.keys(x).map(k => "    " + JSON.stringify(k) + ": " + nested(x[k], 4, eol)).join("," + eol) + eol + "  }"
    : nested(x, 2, eol);
  return `window.${global} = {` + eol + Object.keys(v).map(k => "  " + JSON.stringify(k) + ": " + entry(v[k])).join("," + eol) + eol + "};" + eol;
}

// Writes data to a temp file next to `file` and flushes it to disk; the caller renames it over `file`.
function writeTemp(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  tmps.push(tmp);
  try {
    const fd = fs.openSync(tmp, "w");
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (e) { refuse(`${path.basename(file)} cannot be written (${e.code || e.message})`); }
  return tmp;
}

function rename(tmp, file) {
  try { fs.renameSync(tmp, file); }
  catch (e) { refuse(`${path.basename(file)} cannot be written (${e.code || e.message})`); }
}

// True when the file still holds `buffer`, or still does not exist when buffer is null.
function unchanged(file, buffer) {
  let now = null;
  try { now = fs.readFileSync(file); } catch (e) { if (e.code !== "ENOENT") return false; }
  return buffer ? !!now && now.equals(buffer) : now === null;
}

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function main() {
  const st = read(statePath, false);
  const S = evaluate(st.text, "HUB_STATE", "state.js");
  if (S.v !== 2) refuse("state.js has no v: 2, so it is upgraded first (references/upgrade.md)");
  for (const k of ["lanes", "decisions", "workers"]) if (!Array.isArray(S[k])) refuse(`HUB_STATE has no ${k} array`);
  const ids = new Set();
  S.lanes.forEach((lane, n) => {
    if (!isObj(lane) || !Array.isArray(lane.items)) refuse(`lane ${n + 1} has no items array`);
    for (const i of lane.items) {
      if (!isObj(i) || typeof i.id !== "string" || !i.id || i.id === "__proto__") refuse(`an item in lane ${n + 1} has no usable id`);
      if (ids.has(i.id)) refuse(`two items have the id ${i.id}`);
      ids.add(i.id);
    }
  });
  if (!S.decisions.every(isObj)) refuse("a decision is not an object");
  if (!S.workers.every(isObj)) refuse("a worker row is not an object");
  const head = header(st.text);

  const ar = read(archivePath, true);
  const A = ar ? evaluate(ar.text, "HUB_ARCHIVE", "archive.js") : { items: {}, decisions: [], workers: [] };
  if (!isObj(A.items) || !Object.values(A.items).every(isObj)) refuse("archive.js has no items object");
  for (const k of ["decisions", "workers"]) if (!Array.isArray(A[k]) || !A[k].every(isObj)) refuse(`archive.js has no ${k} array`);

  const live = new Set(S.workers.filter(w => w.tone !== "done").map(w => String(w.item)));
  const merged = new Set(S.lanes.flatMap(l => l.items).filter(i => i.status === "merged" && !live.has(i.id)).map(i => i.id));
  const items = {};
  const lanes = S.lanes.map(l => ({ ...l, items: l.items.map(i => {
    const moved = merged.has(i.id) ? Object.keys(i).filter(k => !KEEP.includes(k)) : [];
    if (!moved.length) return i;
    items[i.id] = Object.fromEntries(moved.map(k => [k, i[k]]));
    return Object.fromEntries(Object.keys(i).filter(k => KEEP.includes(k)).map(k => [k, i[k]]));
  }) }));
  const leaves = d => d.status === "answered" && Array.isArray(d.items) && d.items.length > 0 && d.items.every(x => typeof x === "string" && merged.has(x));
  const decisions = S.decisions.filter(d => leaves(d));
  // A done row moves with its item: the rows of an item still in work are what a replacement worker is chosen from.
  const goes = w => w.tone === "done" && merged.has(String(w.item));
  const workers = S.workers.filter(goes);
  const n = Object.keys(items).length;
  if (!n && !decisions.length && !workers.length) {
    console.log("ok: nothing to move");
    process.exit(0);
  }
  const old = PAGES.filter(f => { try { return !fs.readFileSync(path.join(args[0], f), "utf8").includes("archive.js"); } catch { return true; } });
  if (old.length) {
    console.log(`ok: nothing moved: ${old.join(", ")} in the hub folder ${old.length === 1 ? "does" : "do"} not read archive.js yet (a resume copies the templates)`);
    process.exit(0);
  }

  const out = { ...S, lanes, decisions: S.decisions.filter(d => !leaves(d)), workers: S.workers.filter(w => !goes(w)) };
  const had = list => new Set(list.map(e => JSON.stringify(e)));
  const hadDecisions = had(A.decisions), hadWorkers = had(A.workers);
  const next = { ...A, items: { ...A.items },
    decisions: A.decisions.concat(decisions.filter(d => !hadDecisions.has(JSON.stringify(d)))),
    workers: A.workers.concat(workers.filter(w => !hadWorkers.has(JSON.stringify(w)))) };
  for (const [id, fields] of Object.entries(items)) next.items[id] = { ...next.items[id], ...fields };

  const eol = st.text.includes("\r\n") ? "\r\n" : "\n";
  const stateText = (head ? head + eol : "") + assignment("HUB_STATE", out, eol);
  const archiveText = HEAD.join(eol) + eol + assignment("HUB_ARCHIVE", next, eol);
  let same = false;
  try {
    assert.deepStrictEqual(evaluate(stateText, "HUB_STATE", "the new state.js"), out);
    assert.deepStrictEqual(evaluate(archiveText, "HUB_ARCHIVE", "the new archive.js"), next);
    same = true;
  } catch {}
  if (!same) refuse("the result did not match");

  // Both texts go to temp files first, so a file that cannot be written changes nothing. archive.js is replaced before
  // state.js, so a run cut short holds the moved entries in both files and loses none.
  const archiveTmp = writeTemp(archivePath, Buffer.from(archiveText, "utf8"));
  const stateTmp = writeTemp(statePath, Buffer.from(stateText, "utf8"));
  if (!unchanged(statePath, st.buffer) || !unchanged(archivePath, ar && ar.buffer)) refuse("state.js or archive.js changed while the script ran");
  rename(archiveTmp, archivePath);
  rename(stateTmp, statePath);
  console.log(`ok: moved ${count(n, "item")}, ${count(decisions.length, "decision")}, and ${count(workers.length, "worker row")} to archive.js`);
}

try { main(); }
catch (e) { refuse(`unexpected (${e && e.message})`); }
