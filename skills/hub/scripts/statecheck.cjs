#!/usr/bin/env node
"use strict";
// Refuses a hub's state.js that is wrong beyond its syntax: a value the hub's steps never write, which `node --check`
// accepts and the page then draws as something else, or not at all, and an item that left it. A pass keeps a copy.
//   node <this skill's folder>/scripts/statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]]
// Exit 0: "ok: <n> items in <l> lanes, <w> worker rows, <d> decisions". A state.js without v: 2 is upgraded first, so it
// gets only the first check below, and no copy: "ok: state.js runs, and nothing else was checked: it has no v: 2, so
// upgrade it first".
// Exit 2: "refused: <k> problems in state.js", then one "problem: <id or field>: <sentence>" line for each; or
// "refused: <reason>" alone, for the usage or a copy that cannot be written.
// After either first line, one "warn: <id>: <sentence>" line for each todo item that left (the last rule below, which
// refuses the others); a warning changes no exit code.
// What it refuses:
//   - a state.js that cannot be read, does not run within statefile.cjs's timeout, sets no HUB_STATE object, or holds a
//     value JSON does not keep as it is: that is the one problem, since nothing else can be checked;
//   - `lanes`, `workers`, `decisions`, or `log` that is not a list; a lane, item, worker row, or decision that is not an
//     object; a lane without an `items` list;
//   - an item whose `id` is not letters, digits, - and _ only, or is the id of another item;
//   - an item's `status` outside the eight, a `phases` that is not a whole number from 0 to 8, and a `walkthrough` or
//     `walkApproved` that is not "<the item's id>-w<n>";
//   - a worker row's `tone` outside the three, a decision's `status` outside the three, a `closed` that is not true or
//     false, and a `runtime` that is not "orca" or "claude-app";
//   - an item past todo in state.good.js that is now in neither state.js nor archive.js, unless --gone names it: an item
//     the developer cut. Only a copy of the same run counts (its runId, or its hubSession on the Claude app), so a copy
//     of the template's sample, saved before start.md step 5 filled it, refuses nothing.
// Any other field may be absent: the stub archive.cjs leaves of a merged item passes, and so do an item without `phases`,
// a worker row without `tone`, and a state.js written before `closed` or `runtime` existed.
// The copies: an ok: run saves state.js, byte for byte, as state.good.js, through a temp file and a rename, and writes
// nothing else in the hub folder. First, on --resume (the Resume step passes it) or once state.good.js is ten minutes old
// (VERA_GOOD_MS, for the tests), state.good.1.js becomes state.good.2.js and state.good.js becomes state.good.1.js, so a
// slip that passed is still in an older copy. A copy that already holds state.js moves nothing; on --resume it is dated
// back by the limit, so the next pass that changes state.js moves the copies down. A refused run, and a state.js
// without v: 2, change no copy.
const fs = require("node:fs");
const path = require("node:path");
const { run, writeTemp, rename } = require("./statefile.cjs");

const STATUS = ["todo", "active", "review", "walk", "pr", "ready", "merged", "blocked"];
const TONE = ["active", "support", "done"];
const DECISION = ["open", "watching", "answered"];
const RUNTIME = ["orca", "claude-app"];
const GOOD = ["state.good.js", "state.good.1.js", "state.good.2.js"]; // newest first
const AGE_MS = Number(process.env.VERA_GOOD_MS) || 10 * 60000;
const USAGE = "usage: statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]]";

const problems = [], warnings = [];
// A value as JSON, which writes a line break as \n, and only as far as it tells the hub which value it is: one line each.
const show = v => { const s = v === undefined ? "missing" : JSON.stringify(v); return s.length > 60 ? `${s.slice(0, 60)}...` : s; };
const problem = (where, field, v, want) => { problems.push(`problem: ${where}: ${field} is ${show(v)}, not ${want}`); return false; };
const oneOf = (where, field, v, words) => words.includes(v) || problem(where, field, v, `one of ${words.join(", ")}`);
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const named = id => typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id);
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function finish(ok) {
  if (!problems.length) console.log([`ok: ${ok}`, ...warnings].join("\n"));
  else console.log([`refused: ${count(problems.length, "problem")} in state.js`, ...problems, ...warnings].join("\n"));
  process.exit(problems.length ? 2 : 0);
}
const refuse = why => { console.log(`refused: ${why}`); process.exit(2); };

// The bytes of a file, or null when it cannot be read.
function bytes(file) {
  try { return fs.readFileSync(file); } catch { return null; }
}

// HUB_STATE as the plain copy statefile.cjs makes, and the bytes it ran from. A file that gives none is the run's one
// problem.
function load(file) {
  const stop = why => { problems.push(`problem: state.js: ${why.replace(/\s*\n\s*/g, " ")}`); finish(); };
  let buffer, S;
  try { buffer = fs.readFileSync(file); } catch (e) { stop(`it cannot be read (${e.code})`); }
  try { S = run(buffer.toString("utf8"), { exact: true }).HUB_STATE; }
  catch (e) {
    stop(e.step === "copy" ? `its HUB_STATE cannot be copied as JSON (${e.message})`
      : e.step === "exact" ? "it holds a value that JSON does not keep as it is" : `it does not run (${e.message})`);
  }
  if (S === undefined) stop("it sets no HUB_STATE");
  if (!isObj(S)) stop("its HUB_STATE is not an object");
  return [S, buffer];
}

// Calls fn(row, where) for each object of a list, and names each entry that is not one. A list that is not one was named.
function each(list, name, fn) {
  if (Array.isArray(list)) list.forEach((v, n) => { if (isObj(v) || problem(`${name}[${n}]`, "it", v, "an object")) fn(v, `${name}[${n}]`); });
}

// Each item of a saved copy of this run that is in neither state.js (`ids`) nor archive.js, and that --gone does not
// name: refused past todo, a warning in todo. A copy that is missing, does not run, or is of another run compares nothing.
function left(dir, S, saved, ids, gone) {
  const key = S.runtime === "claude-app" ? "hubSession" : "runId";
  let lost;
  try {
    const G = run(saved.toString("utf8")).HUB_STATE;
    if (G[key] !== S[key]) return;
    lost = G.lanes.flatMap(lane => lane.items).filter(item => !ids.has(item.id) && !gone.has(item.id));
  } catch { return; }
  if (!lost.length) return;
  let archived = [];
  try { archived = Object.keys(run(fs.readFileSync(path.join(dir, "archive.js"), "utf8")).HUB_ARCHIVE.items); } catch {}
  for (const { id, status } of lost.filter(item => !archived.includes(item.id))) {
    const where = `it was ${show(status)} in state.good.js and is in neither state.js nor archive.js`;
    if (status === "todo") warnings.push(`warn: ${id}: ${where}`);
    else problems.push(`problem: ${id}: ${where}; put it back, or pass --gone ${id} if the developer cut it`);
  }
}

// Saves the bytes that passed as state.good.js through a temp file, after moving the older copies down a place on a
// resume or once the newest is AGE_MS old. A newest copy that already holds these bytes stays; a resume dates it back, so
// that the resume still ends a generation and a second one moves nothing.
function save(dir, buffer, saved, resume) {
  const copies = GOOD.map(f => path.join(dir, f));
  const temps = [];
  try {
    if (saved && saved.equals(buffer)) {
      if (resume) { const back = new Date(Date.now() - AGE_MS); fs.utimesSync(copies[0], back, back); }
      return;
    }
    const tmp = writeTemp(copies[0], buffer, temps);
    if (saved && (resume || Date.now() - fs.statSync(copies[0]).mtimeMs >= AGE_MS)) {
      for (let i = copies.length - 1; i > 0; i--) if (fs.existsSync(copies[i - 1])) rename(copies[i - 1], copies[i]);
    }
    rename(tmp, copies[0]);
  } catch (e) {
    for (const t of temps) { try { fs.rmSync(t, { force: true }); } catch {} }
    refuse(e.step === "write" ? e.message : `unexpected (${e.message})`);
  }
}

function main() {
  const args = process.argv.slice(2), gone = new Set();
  let dir, resume = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--resume") resume = true;
    else if (args[i] === "--gone" && /^[^-]/.test(args[i + 1] || "")) args[++i].split(",").forEach(id => gone.add(id));
    else if (dir === undefined && !args[i].startsWith("-")) dir = args[i];
    else refuse(USAGE);
  }
  if (dir === undefined) refuse(USAGE);
  const [S, buffer] = load(path.join(dir, "state.js"));
  if (S.v !== 2) finish("state.js runs, and nothing else was checked: it has no v: 2, so upgrade it first (references/upgrade.md)");
  for (const k of ["lanes", "workers", "decisions", "log"]) if (!Array.isArray(S[k])) problem(k, "it", S[k], "a list");
  if ("closed" in S && typeof S.closed !== "boolean") problem("closed", "it", S.closed, "true or false");
  if ("runtime" in S) oneOf("runtime", "it", S.runtime, RUNTIME);

  const used = new Map();
  let items = 0;
  each(S.lanes, "lanes", (lane, at) => {
    if (!Array.isArray(lane.items)) return problem(at, "items", lane.items, "a list");
    each(lane.items, `${at}.items`, (item, place) => {
      items++;
      // An item is named by its id, and by its place in the file while the id is not one.
      const id = item.id, where = named(id) ? id : place;
      if (named(id)) used.set(id, (used.get(id) || 0) + 1);
      else problem(place, "id", id, "letters, digits, - and _ only");
      oneOf(where, "status", item.status, STATUS);
      const p = item.phases;
      if (p !== undefined && !(Number.isInteger(p) && p >= 0 && p <= 8)) problem(where, "phases", p, "a whole number from 0 to 8");
      // An empty one is not set, as the page reads it.
      for (const k of named(id) ? ["walkthrough", "walkApproved"] : []) {
        const round = item[k];
        if (round && !(typeof round === "string" && round.startsWith(`${id}-w`) && /^\d+$/.test(round.slice(id.length + 2)))) problem(id, k, round, `${id}-w<n>`);
      }
    });
  });
  for (const [id, n] of used) if (n > 1) problems.push(`problem: ${id}: id is used by ${n} items`);
  each(S.workers, "workers", (w, at) => "tone" in w && oneOf(at, "tone", w.tone, TONE));
  each(S.decisions, "decisions", (d, at) => oneOf(at, "status", d.status, DECISION));
  const saved = bytes(path.join(dir, GOOD[0]));
  // Items that left are looked for only when every item can be found by its id: a refused lane or id is fixed first.
  const found = lane => isObj(lane) && Array.isArray(lane.items) && lane.items.every(item => isObj(item) && named(item.id));
  if (Array.isArray(S.lanes) && S.lanes.every(found)) left(dir, S, saved, used, gone);
  if (!problems.length) save(dir, buffer, saved, resume);
  finish(problems.length ? "" : `${count(items, "item")} in ${count(S.lanes.length, "lane")}, ${count(S.workers.length, "worker row")}, ${count(S.decisions.length, "decision")}`);
}

main();
