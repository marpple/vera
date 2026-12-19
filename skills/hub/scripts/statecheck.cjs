#!/usr/bin/env node
"use strict";
// Refuses a hub's state.js that is wrong beyond its syntax: a value the hub's steps never write, which `node --check`
// accepts and the page then draws as something else, or not at all. It reads state.js and writes nothing.
//   node <this skill's folder>/scripts/statecheck.cjs <hub folder>
// Exit 0: "ok: <n> items in <l> lanes, <w> worker rows, <d> decisions". A state.js without v: 2 is upgraded first, so it
// gets only the first check below: "ok: state.js runs, and nothing else was checked: it has no v: 2, so upgrade it first".
// Exit 2: "refused: <k> problems in state.js", then one "problem: <id or field>: <sentence>" line for each.
// What it refuses:
//   - a state.js that cannot be read, does not run within statefile.cjs's timeout, sets no HUB_STATE object, or holds a
//     value JSON does not keep as it is: that is the one problem, since nothing else can be checked;
//   - `lanes`, `workers`, `decisions`, or `log` that is not a list; a lane, item, worker row, or decision that is not an
//     object; a lane without an `items` list;
//   - an item whose `id` is not letters, digits, - and _ only, or is the id of another item;
//   - an item's `status` outside the eight, a `phases` that is not a whole number from 0 to 8, and a `walkthrough` or
//     `walkApproved` that is not "<the item's id>-w<n>";
//   - a worker row's `tone` outside the three, a decision's `status` outside the three, a `closed` that is not true or
//     false, and a `runtime` that is not "orca" or "claude-app".
// Any other field may be absent: the stub archive.cjs leaves of a merged item passes, and so do an item without `phases`,
// a worker row without `tone`, and a state.js written before `closed` or `runtime` existed.
const fs = require("node:fs");
const path = require("node:path");
const { run } = require("./statefile.cjs");

const STATUS = ["todo", "active", "review", "walk", "pr", "ready", "merged", "blocked"];
const TONE = ["active", "support", "done"];
const DECISION = ["open", "watching", "answered"];
const RUNTIME = ["orca", "claude-app"];

const problems = [];
// A value as JSON, which writes a line break as \n, and only as far as it tells the hub which value it is: one line each.
const show = v => { const s = v === undefined ? "missing" : JSON.stringify(v); return s.length > 60 ? `${s.slice(0, 60)}...` : s; };
const problem = (where, field, v, want) => { problems.push(`problem: ${where}: ${field} is ${show(v)}, not ${want}`); return false; };
const oneOf = (where, field, v, words) => words.includes(v) || problem(where, field, v, `one of ${words.join(", ")}`);
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function finish(ok) {
  if (!problems.length) console.log(`ok: ${ok}`);
  else console.log([`refused: ${count(problems.length, "problem")} in state.js`, ...problems].join("\n"));
  process.exit(problems.length ? 2 : 0);
}

// HUB_STATE as the plain copy statefile.cjs makes. A file that gives none is the run's one problem.
function load(file) {
  const stop = why => { problems.push(`problem: state.js: ${why.replace(/\s*\n\s*/g, " ")}`); finish(); };
  let src, S;
  try { src = fs.readFileSync(file, "utf8"); } catch (e) { stop(`it cannot be read (${e.code})`); }
  try { S = run(src, { exact: true }).HUB_STATE; }
  catch (e) {
    stop(e.step === "copy" ? `its HUB_STATE cannot be copied as JSON (${e.message})`
      : e.step === "exact" ? "it holds a value that JSON does not keep as it is" : `it does not run (${e.message})`);
  }
  if (S === undefined) stop("it sets no HUB_STATE");
  if (!isObj(S)) stop("its HUB_STATE is not an object");
  return S;
}

// Calls fn(row, where) for each object of a list, and names each entry that is not one. A list that is not one was named.
function each(list, name, fn) {
  if (Array.isArray(list)) list.forEach((v, n) => { if (isObj(v) || problem(`${name}[${n}]`, "it", v, "an object")) fn(v, `${name}[${n}]`); });
}

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1) { console.log("refused: usage: statecheck.cjs <hub folder>"); process.exit(2); }
  const S = load(path.join(args[0], "state.js"));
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
      const id = item.id, named = typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id), where = named ? id : place;
      if (named) used.set(id, (used.get(id) || 0) + 1);
      else problem(place, "id", id, "letters, digits, - and _ only");
      oneOf(where, "status", item.status, STATUS);
      const p = item.phases;
      if (p !== undefined && !(Number.isInteger(p) && p >= 0 && p <= 8)) problem(where, "phases", p, "a whole number from 0 to 8");
      // An empty one is not set, as the page reads it.
      for (const k of named ? ["walkthrough", "walkApproved"] : []) {
        const round = item[k];
        if (round && !(typeof round === "string" && round.startsWith(`${id}-w`) && /^\d+$/.test(round.slice(id.length + 2)))) problem(id, k, round, `${id}-w<n>`);
      }
    });
  });
  for (const [id, n] of used) if (n > 1) problems.push(`problem: ${id}: id is used by ${n} items`);
  each(S.workers, "workers", (w, at) => "tone" in w && oneOf(at, "tone", w.tone, TONE));
  each(S.decisions, "decisions", (d, at) => oneOf(at, "status", d.status, DECISION));
  finish(problems.length ? "" : `${count(items, "item")} in ${count(S.lanes.length, "lane")}, ${count(S.workers.length, "worker row")}, ${count(S.decisions.length, "decision")}`);
}

main();
