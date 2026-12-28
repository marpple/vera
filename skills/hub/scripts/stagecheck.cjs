#!/usr/bin/env node
"use strict";
// Checks the stage table of a project file (references/staging.md, "The project file"): the lines a move, a new stage or
// a close can leave behind, which no hub sees until a later stage starts from them. It reads the file, and of each
// stage's hub folder only whether its state.js is there and says closed: true. It runs no file and writes nothing.
//   node <this skill's folder>/scripts/stagecheck.cjs <project file> [--close <n>]
// Exit 0: "ok: <k> stages in the order 1 → 4 → 2 → 3: 1 closed, 4 not started, 2 not started, 3 not started; next: 4",
// then one "warn: <where>: <sentence>" line for each warning. The `next:` part names the stages that can start now: each
// stage they need is closed, and no stage of the project is running. With --close <n> it names the ones that can start
// once stage n is closed. A `dropped:` part before it names the dropped stages.
// Exit 1: "refused: <k> problems in <file>", then one "problem: <where>: <sentence>" line for each, then the warnings.
// Exit 2: "cannot check: <reason>" when the file cannot be read or holds no table, or the usage on stderr.
//
// The table is found by what its cells hold, never by its headings, which may be in any language (stageplan.cjs, sheet):
// the folder column holds names of the form <project-slug>-s<n>-<stage-slug>, and the number column whole numbers. Of the
// other columns, Criteria is the one where the most cells start with a criterion's id (`C<n>`, or a range `C1-C3`), and
// Needs the one where the most cells start with a stage, named as `stage <n>` or `stages <n>, <m>`: an Outcome may name
// a stage too, in the middle of its sentence. A table with no such column is not checked for what that column holds, and
// a stage that Needs names in other words is not read: nothing is refused for either.
// A stage's state is read as findhub.cjs reads a hub's: dropped when a line under its subheading of "Carried forward"
// starts with `Dropped:`; else not started with no folder or no state.js in it, closed when the text of state.js gives
// closed: true, and running otherwise.
//
// A problem:
//   - no row with a stage's number and its hub folder; a row with a hub folder and no number; two rows with one number; a
//     folder name whose s<n> is not the row's number;
//   - with a line `Order:` above the table: a number in it that no row has, a number twice, a dropped stage in it, and a
//     stage that is not dropped and not in it;
//   - a Needs that names a stage no row has, a dropped stage, the stage itself, or a stage that runs after it (by `Order:`,
//     or by number in a file without that line);
//   - a Needs that names a criterion which no stage it needs finishes: the Criteria of none of the stages it names, or
//     that those need in turn, hold it. For a Needs that names no stage, the Criteria of no stage before it in the order;
//   - a criterion that the Criteria of two stages hold;
//   - a stage that is running or closed while a stage it needs is not closed;
//   - with --close <n>, for the hub that is about to close stage n: no row n, and each criterion of row n without its
//     verdict under the stage's subheading in "Carried forward": a bullet that starts with the id and then `met` or
//     `left out`. A bullet with `moved to stage <k>` is no verdict while row n still holds the criterion.
// A warning: no line `Order:` (a file of an older version: its stages run by number), a stage whose state cannot be read,
// and more than one stage running.
// Dropped stages are checked for their number and for `Order:` only.
const fs = require("node:fs");
const path = require("node:path");
const { topFields, skip } = require("./statefile.cjs");
const plan = require("./stageplan.cjs");

const USAGE = "usage: node stagecheck.cjs <project file> [--close <n>]";
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const and = list => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
// A name on one line: a control character is written as its escape.
const show = s => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// Prints the run's lines and ends it. The exit code waits for them: process.exit right after a write can cut a pipe short.
const END = Symbol("end");
function end(lines, code, to = process.stdout) {
  process.exitCode = code;
  to.on("error", () => process.exit());
  to.write(`${lines.join("\n")}\n`);
  throw END;
}
const cannot = why => end([`cannot check: ${why}`], 2);

// The criteria a cell names: C7, and each id of a range such as C1-C3.
const CRITERION = /(?<![A-Za-z0-9_])C(\d+)(?:[ \t]*[-–~][ \t]*C?(\d+)(?![A-Za-z0-9_]))?(?![A-Za-z0-9_])/g;
function criteria(cell) {
  const out = new Set();
  for (const m of String(cell || "").matchAll(CRITERION)) {
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
    out.add(`C${a}`);
    if (b > a && b - a <= 500) for (let k = a + 1; k <= b; k++) out.add(`C${k}`);
    else if (m[2] !== undefined) out.add(`C${b}`);
  }
  return [...out];
}
// The stages a cell names: `stage 2`, `stages 1, 2 and 3`.
const STAGES = /(?<![A-Za-z0-9_])stages?[ \t]+(\d+(?:[ \t]*(?:,|&|\+|\/|and|or)[ \t]*\d+)*)/gi;
const needed = cell => [...new Set([...String(cell || "").matchAll(STAGES)].flatMap(m => m[1].match(/\d+/g).map(Number)))];

// "closed" or "running" from the text of a state.js, as findhub.cjs reads it; { why } when it cannot be read as data.
const HEAD = /window\.HUB_STATE\s*=\s*\{/y;
function stateOf(dir) {
  const file = path.join(dir, "state.js");
  let src;
  try {
    if (!fs.existsSync(dir)) return { state: "not started" };
    if (!fs.statSync(dir).isDirectory()) return { why: "it is not a folder" };
    if (!fs.existsSync(file)) return { state: "not started" };
    if (!fs.statSync(file).isFile()) return { why: "its state.js is not a file" };
    src = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  } catch (e) { return { why: `its state.js cannot be read (${e.code || "no file"})` }; }
  HEAD.lastIndex = Math.max(skip(src, 0), 0);
  if (!HEAD.test(src)) return { why: "its state.js does not start with `window.HUB_STATE = {`" };
  return { state: topFields(src, ["closed"]).closed === true ? "closed" : "running" };
}

function check(file, close) {
  const name = show(path.basename(file)), problems = [], warnings = [];
  const problem = (where, why) => problems.push(`problem: ${where}: ${why}`), warn = (where, why) => warnings.push(`warn: ${where}: ${why}`);
  const finish = ok => problems.length ? end([`refused: ${count(problems.length, "problem")} in ${name}`, ...problems, ...warnings], 1) : end([`ok: ${ok}`, ...warnings], 0);
  let text;
  try {
    if (!fs.statSync(file).isFile()) cannot(`${name} is not a file`);
    text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  } catch (e) { if (e === END) throw e; cannot(`${name} cannot be read (${e.code || "no file"})`); }
  const T = plan.sheet(text);
  if (T.why) cannot(`${name}: ${T.why}: the stages stand in a table, one row for each (references/staging.md, "The project file")`);
  for (const folder of T.unnumbered) problem(show(folder), "its row has no whole number in the column of the stages' numbers: write the stage's number there");
  if (!T.rows.length) {
    if (!T.unnumbered.length) problem("the table", "no row holds a stage: write one row for each stage, with its number and its hub folder, <project-slug>-s<n>-<stage-slug>");
    finish();
  }

  // One stage for each number, in the table's order: the first row of a number stands for it.
  const stages = new Map();
  for (const row of T.rows) {
    if (!stages.has(row.n)) stages.set(row.n, { n: row.n, row, rows: [] });
    stages.get(row.n).rows.push(row);
  }
  const all = [...stages.values()], notes = plan.carried(text, T.rows);
  const slug = (/^(.+)\.project\.md$/.exec(path.basename(file)) || [])[1];
  for (const s of all) {
    const folders = s.rows.map(r => SAFE.test(r.folder) ? r.folder : "a row with no folder");
    if (s.rows.length > 1) problem(`stage ${s.n}`, `${s.rows.length} rows have this number (${folders.join(", ")}): a stage's number is its name, so give the row that came later the highest number in the table plus one`);
    s.folder = SAFE.test(s.row.folder) ? s.row.folder : "";
    // The s<n> of the name: the one right behind the project's slug, or any of the name when it does not start with that slug.
    const own = slug !== undefined && s.folder.startsWith(`${slug}-s`) && /^(\d+)-/.exec(s.folder.slice(slug.length + 2));
    const named = own ? [Number(own[1])] : [...s.folder.matchAll(/-s(\d+)(?=-)/g)].map(m => Number(m[1]));
    if (named.length && !named.includes(s.n)) problem(`stage ${s.n}`, `its hub folder is ${s.folder}, whose s${named[0]} is not its number: a stage's folder is named <project-slug>-s${s.n}-<stage-slug>, so write the number or the folder that is right`);
    s.dropped = plan.saysDropped(notes.get(s.n));
    s.needs = []; s.asks = []; s.criteria = [];
  }
  const live = all.filter(s => !s.dropped), cellsOf = live.map(s => s.row.cells.map((c, k) => k === s.row.num || k === s.row.col ? "" : c));
  // The column in which the most of those cells pass the test: the first of them on a tie, or the last; -1 when none does.
  const column = (test, { not = -1, last = false } = {}) => {
    let best = -1, top = 0;
    for (let k = 0; k < Math.max(0, ...cellsOf.map(c => c.length)); k++) {
      const n = k === not ? 0 : cellsOf.filter(c => test(c[k])).length;
      if (n > top || (last && n && n === top)) { top = n; best = k; }
    }
    return best;
  };
  // Criteria: the column where the most cells start with a criterion's id, the last of them on a tie, since the PRs stand
  // before it. Needs: of the others, the first where the most cells start with a stage.
  const crit = column(c => /^[^A-Za-z0-9]*C\d+(?![A-Za-z0-9_])/.test(c || ""), { last: true });
  const need = column(c => /^[^A-Za-z0-9]*stages?[ \t]+\d/i.test(c || ""), { not: crit });
  for (const s of live) {
    if (crit >= 0) s.criteria = criteria(s.row.cells[crit]);
    if (need >= 0) { s.needs = needed(s.row.cells[need]); s.asks = crit < 0 ? [] : criteria(s.row.cells[need]); }
  }

  // The order the stages run in.
  const line = plan.order(T.above), seen = new Set(), twice = new Set();
  if (line === null) warn("Order", `${name} has no \`Order:\` line, as a file of an older version: its stages run in the order of their numbers. Write the line right above the table when you next change the table`);
  for (const n of line || []) {
    const s = stages.get(n);
    if (seen.has(n)) { if (!twice.has(n)) problem("Order", `it holds ${n} more than once: write each stage once, where it runs`); twice.add(n); continue; }
    seen.add(n);
    if (!s) problem("Order", `it holds ${n}, and no row has that number: take it out, or write the row of that stage`);
    else if (s.dropped) problem(`stage ${n}`, "it is dropped and still in `Order:`: take its number out of that line");
  }
  if (line) for (const s of live) if (!seen.has(s.n)) problem(`stage ${s.n}`, "it is not in `Order:`: write its number where it runs, or \"Dropped: <reason>\" under its subheading in \"Carried forward\" when it is dropped");
  const seq = line ? [...[...seen].filter(n => stages.has(n) && !stages.get(n).dropped), ...live.filter(s => !seen.has(s.n)).map(s => s.n)] : live.map(s => s.n).sort((a, b) => a - b);
  const at = new Map(seq.map((n, k) => [n, k])), by = line ? "in `Order:`" : "by its number";

  // Needs: the stages, then the criteria.
  const holders = new Map();
  for (const s of live) for (const c of s.criteria) holders.set(c, [...(holders.get(c) || []), s.n]);
  const good = s => s.needs.filter(n => n !== s.n && stages.has(n) && !stages.get(n).dropped);
  const behind = s => { const out = new Set(), todo = [...good(s)]; while (todo.length) { const n = todo.pop(); if (!out.has(n)) { out.add(n); todo.push(...good(stages.get(n))); } } return out; };
  for (const s of live) {
    for (const n of s.needs) {
      const t = stages.get(n);
      if (!t) problem(`stage ${s.n}`, `its Needs names stage ${n}, and no row has that number: write the stage it needs`);
      else if (t === s) problem(`stage ${s.n}`, "its Needs names the stage itself: write the stages it follows");
      else if (t.dropped) problem(`stage ${s.n}`, `its Needs names stage ${n}, which is dropped: write what it needs now, since a stage that needs a dropped stage cannot start`);
      else if (at.get(n) > at.get(s.n)) problem(`stage ${s.n}`, `its Needs names stage ${n}, which runs after it ${by}: a stage runs after every stage it needs, so change its Needs${line ? " or `Order:`" : ", or write a line `Order:` above the table"}`);
    }
    const reach = behind(s);
    for (const c of s.asks) {
      const has = holders.get(c) || [];
      if (s.needs.length ? has.some(n => reach.has(n)) : has.some(n => at.get(n) < at.get(s.n))) continue;
      const there = has.filter(n => n !== s.n);
      problem(`stage ${s.n}`, there.length ? `its Needs names ${c}, which stands in the Criteria of stage ${there[0]} now, and its Needs does not lead to that stage: write stage ${there[0]} in its Needs`
        : `its Needs names ${c}, and the Criteria of no ${has.length ? "other " : ""}stage hold it: write the stage that finishes what it waits for`);
    }
  }
  for (const [c, has] of holders) if (has.length > 1) problem(c, `the Criteria of stages ${and(has)} hold it: a criterion stands in one row, the stage's where its last item merges`);

  // Each stage's state, from its hub folder beside the project file.
  const root = path.dirname(path.resolve(file));
  for (const s of all) {
    if (s.dropped) { s.state = "dropped"; continue; }
    const r = s.folder ? stateOf(path.join(root, s.folder)) : { why: "its row names no hub folder" };
    s.state = r.state || "not known";
    if (r.why) warn(`stage ${s.n}`, `its state cannot be read: ${s.folder ? `${s.folder}: ` : ""}${r.why}. It counts as neither closed nor startable`);
  }
  for (const s of live) if (["running", "closed"].includes(s.state)) for (const n of good(s)) {
    const t = stages.get(n);
    if (["running", "not started"].includes(t.state)) problem(`stage ${s.n}`, `it is ${s.state}, and stage ${n}, which its Needs names, is ${t.state}: a stage starts once every stage it needs is closed, so write what it needs in fact, as the developer says`);
  }
  const running = live.filter(s => s.state === "running").map(s => s.n);
  if (running.length > 1) warn("stages", `${and(running.map(String))} are running: one stage of a project runs at a time, unless the developer asked for both`);

  // The close of stage n: a verdict for each criterion its row still holds.
  let closing = "";
  if (close !== undefined) {
    const s = stages.get(close);
    if (!s) problem(`stage ${close}`, "--close: no row has that number");
    else if (!s.dropped) {
      const lines = notes.get(s.n) || [];
      for (const c of s.criteria) {
        const m = lines.map(l => new RegExp(`^[ \\t]*[-*+][ \\t]+[\`*_]*${c}[\`*_]*(?![A-Za-z0-9_])[ \\t]*[:：—–-]?[ \\t]*[\`*_]*(met|left out|moved to stage[ \\t]+(\\d+))(?![A-Za-z0-9_])`, "i").exec(l)).filter(Boolean);
        if (m.some(v => !/^moved/i.test(v[1]))) continue;
        if (m.length) problem(`stage ${s.n}`, `--close: ${c} is "moved to stage ${Number(m[0][2])}" under its subheading in "Carried forward", and its own row still holds ${c}: write ${c} into the Criteria of the row it moved to and take it out of this row's`);
        else problem(`stage ${s.n}`, `--close: ${c} has no verdict under the stage's subheading in "Carried forward": write a bullet "- ${c}: met" or "- ${c}: left out: <the developer's words>", or move ${c} to the Criteria of the stage that finishes it`);
      }
      closing = `; stage ${s.n} can close: ${s.criteria.length ? `${s.criteria.length === 1 ? "its criterion has" : `each of its ${s.criteria.length} criteria has`} a verdict` : "its row holds no criterion"}`;
    } else closing = `; stage ${s.n} is dropped: its criteria need no verdict`;
  }

  // What can start now. For the hub that is about to close its stage, what can start once it is closed.
  const status = (/^Status:[ \t]*(.*?)[ \t]*$/m.exec(text.replace(/\r/g, "")) || [])[1];
  const closes = close !== undefined && stages.has(close) && stages.get(close).state === "running", after = closes ? `, once stage ${close} is closed` : "";
  const state = s => closes && s.n === close ? "closed" : s.state, runs = running.filter(n => !(closes && n === close));
  const waits = s => good(s).filter(n => state(stages.get(n)) !== "closed");
  const idle = seq.map(n => stages.get(n)).filter(s => s.state === "not started"), free = idle.filter(s => !waits(s).length).map(s => s.n);
  const next = status === "dropped" ? "none: the project is dropped"
    : runs.length ? `none while stage ${and(runs.map(String))} ${runs.length > 1 ? "run" : "runs"}${free.length ? ` (${and(free.map(String))} after that, or beside it only if the developer asks for both)` : ""}`
    : free.length ? `${free.join(", ")}${after}`
    : idle.length ? `none (${idle.map(s => `${s.n} waits for ${and(waits(s).map(String))}`).join("; ")})`
    : `none: no stage is left to start${after}`;
  const gone = all.filter(s => s.dropped).map(s => s.n);
  finish(`${count(seq.length, "stage")}${seq.length ? ` in the order ${line ? "" : "of their numbers "}${seq.join(" → ")}: ${seq.map(n => `${n} ${stages.get(n).state}`).join(", ")}` : ""}${gone.length ? `; dropped: ${gone.join(", ")}` : ""}${closing}; next: ${next}`);
}

try {
  const args = process.argv.slice(2), k = args.indexOf("--close");
  const n = k < 0 ? [] : args.splice(k, 2).slice(1);
  if (args.length !== 1 || !args[0] || args[0].startsWith("--") || (k >= 0 && !(n.length && /^[1-9]\d{0,8}$/.test(n[0])))) end([USAGE], 2, process.stderr);
  check(args[0], k < 0 ? undefined : Number(n[0]));
} catch (e) {
  if (e !== END) {
    process.exitCode = 2;
    try { process.stdout.write(`cannot check: ${show(e && e.message || "an error with no message")}\n`); } catch {}
  }
}
