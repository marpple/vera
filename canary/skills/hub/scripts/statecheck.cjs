#!/usr/bin/env node
"use strict";
// Refuses a hub's state.js that is wrong beyond its syntax: a value the hub's steps never write, which `node --check`
// accepts and the page then draws as something else, or not at all, and an item that left it. A pass keeps a copy.
// It warns about fields that do not fit an item's status, which the steps allow for a while.
//   node <this skill's folder>/scripts/statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]] [--moved <id>[,<id>...]]
// Exit 0: "ok: <n> items in <l> lanes, <w> worker rows, <d> decisions". A state.js without v: 2 is upgraded first, so it
// gets only the first check below, no warning, and no copy: "ok: state.js runs, and nothing else was checked: it has no
// v: 2, so upgrade it first (references/upgrade.md)".
// Exit 2: "refused: <k> problems in state.js", then one "problem: <id or field>: <sentence>" line for each; or
// "refused: <reason>" alone, for the usage or a copy that cannot be written.
// After either first line, one "warn: <id or field>: <sentence>" line for each warning; a warning changes neither the
// first line nor the exit code. One that state.good.js of the same run already had is printed again only with --resume:
// a parked item, for one, stays todo with its phases for the rest of the run. --resume also ends the copies' generation,
// so only the Resume step passes it. The ones about HIGH-TOLD, archive.js, and a stageOrder that is not the line Order:
// are printed on every run until they are done. It warns about:
//   - an archive.js that is gone, or that lacks merged items it held (statefile.cjs, lost), in one line for all of them;
//   - a ready item without reviewedDiff, unless reviewPending is set; walkApproved without walkDiff; a non-empty
//     reviewedDiff or walkDiff that is not 40 hex characters; an active item without a live worker row (tone not done);
//     a mergeApproved that is not the item's reviewedDiff;
//   - a stageOrder that is no list of whole numbers from 1 to stages (a whole number), each once and the hub's own stage among them;
//   - in an open stage hub, a stageOrder that is not the line Order: of the project file, or is missing where that line gives
//     this stage another place than its number: not while STAGE-REVIEW marks a move, which writes the two one after the other,
//     and not by a line that no list can copy, such as one without this stage, which was dropped;
//   - an open PLAN decision beside a live worker row; a worker row without tone; an approvals that is not a known choice;
//   - an item in todo with an empty ext that a free place could take (capacity in templates/sync.cjs, by state.js alone);
//   - the plan (references/staging.md, "Stage review"; counted as scripts/stageplan.cjs does): more PR items planned through
//     the hub than its planLimit while no CUT-<k> decision is open and no STAGE-REVIEW marks a review; an answered CUT-<k>
//     whose `moved` names items that are still in state.js, a move half done; with --resume a STAGE-REVIEW that is still
//     there, and how far the record it names in `cut` came; an item still in todo whose worker row state.good.js had and
//     neither file has now, which is then counted no longer; and an id of --gone that an answered move names. A state.js
//     with no planLimit, from an older version, gets none of them;
//   - what leaves a to-do on the dashboard without its button: an open decision whose chat names none of the three
//     stop-list steps, a walkthrough without reviewedDiff or reviewHead, a merge approval without head;
//   - a merge approval whose mergeAsked is not the item's head: a click cannot be told from one before your message;
//   - an ask with words while state.js holds nothing the page lists for the developer (a needs row with words, an open
//     decision, a blocked item, an own item that waits for their walkthrough or merge approval at this level or is on
//     hold there): the page counts such an ask as one to-do, whatever it says;
//   - a ghUser: the gh account this hub asks GitHub as, which a resumed hub has to use again (references/start.md,
//     "Another gh account"), or a value that is no login;
//   - at high, a HIGH-TOLD record with no `told` or one under the newest number of HIGH_NEWS: the developer heard an older text of
//     what High allows, and the line gives what is new in words to send. No record at all is no warning: a hub that starts
//     at high has none until its message with the plan (SKILL.md, "The record of it");
//   - a closed, hubWorktree or skill that the compaction hook or owncopy.cjs reads from the text (topFields) differently from
//     what running the file gives: written as an expression, after a quote inside a regular expression, or in a file
//     that does not start with window.HUB_STATE = {;
//   - against state.good.js of the same run: a reviewedDiff, walkDiff, walkApproved, walkthrough, pr, or branch of an
//     unmerged item that held a value there and is now empty, and a todo item that left (the last rule below). When the
//     item has worker rows and all are `done`, only the branch warns: its worker is cleaned up, and the edit before the
//     next one starts empties the others (worker-model.md, "A replacement worker"). A parked item is such an item, and a
//     blocked one whose worker is cleaned up: they go on only with a new worker, so none of these counts again. A blocked
//     item whose worker is still there has a live row, and warns.
// What it refuses:
//   - a state.js that cannot be read, does not run within statefile.cjs's timeout, sets no HUB_STATE object, or holds a
//     value JSON does not keep as it is: that is the one problem, since nothing else can be checked;
//   - `lanes`, `workers`, `decisions`, or `log` that is not a list; a lane, item, worker row, or decision that is not an
//     object; a lane without an `items` list;
//   - an item whose `id` is not letters, digits, - and _ only, or is the id of another item;
//   - an item's `status` outside the eight, a `phases` that is not a whole number from 0 to 8, and a `walkthrough` or
//     `walkApproved` that is not "<the item's id>-w<n>";
//   - an item's `risk` that is neither empty nor a list of texts, a single text too: the dashboard of an older version, which an
//     open hub may still hold, draws no card at all for a text;
//   - a `skill` that is no full path, as owncopy.cjs prints one;
//   - a worker row's `tone` outside the three, a decision's `status` outside the three, a `closed` that is not true or
//     false, and a `runtime` that is not "orca" or "claude-app";
//   - a `closing` that is not { left: <a whole number from 0> } with what handOver() below takes beside it, and in an open hub an item of a lane with countsAsPr beside it that is not merged;
//   - an item past todo in state.good.js that is now in neither state.js nor archive.js, unless --gone names it: an item
//     the developer cut. Only a copy of the same run counts (its runId, or its hubSession on the Claude app), so a copy
//     of the template's sample, saved before start.md step 5 filled it, refuses nothing.
//   - a CUT-<k> decision whose `verdict` is not base, keep, move or insert (an open one may have none), whose `by` is
//     there and is not "hub", or that is answered with a non-empty `items`, which archive.cjs would move out of state.js; a
//     STAGE-REVIEW whose `cut` is not the id of a CUT-<k>;
//   - two open decisions with one id, since the pages and sync.cjs take the first for both, and two CUT-<k> of one number, since
//     stageplan.cjs keeps the last. An answered one beside another of its id is right (references/spec-change.md, step 4), and
//     so is an id that archive.js holds too;
//   - a planLimit that is neither 15 nor what the answered CUT-<k> decisions give, in state.js and archive.js; a CUT-<k> the
//     hub took alone (any `by`) that moves the limit otherwise than one `keep` in a stage hub does, by 5, or that is a `keep`,
//     a `move` or an `insert` in a hub that is no stage hub (stageplan.cjs, limit), or a `base` where nothing has passed through;
//   - against the newest saved copy that runs, of whatever run, since a resume on the Claude app begins a new one: a
//     planLimit that the copy had and state.js lacks; a CUT-<k> that was answered in the copy and is gone from both files or
//     has another `status`, `verdict`, `limit` or `by`; and a `base` the hub took alone where the copy had a planLimit and
//     not that record. A copy of the template's sample holds planLimit: 15 and no record, so it refuses nothing a start writes;
//   - where a limit is kept, an item that was merged in a lane with countsAsPr in state.good.js and now stands in a lane
//     without it, unless --gone names it: the count never drops by itself. Its stub may go once archive.js holds it;
//   - a CUT-<k> that is open, or answered as a move or a new stage, whose `moved` names an item that has started: one past
//     todo, or with a worker row;
//   - an item that such a CUT-<k> names in `moved` and that left state.js without --moved or --gone; and each id of --moved
//     that is still in state.js, that no answered CUT-<k> with the verdict `move` or `insert` names, that had started (not
//     todo in state.good.js, or a worker row, a branch or a PR), or that does not stand, in the project file the first line
//     of spec.md names, in the row of another stage that is not dropped, whose number is in the line `Order:` and whose
//     folder does not exist.
// Any other field may be absent: the stub archive.cjs leaves of a merged item passes, and so do an item without `phases`,
// a worker row without `tone` (with its warning), and a state.js written before `closed` or `runtime` existed.
// The copies: an ok: run saves state.js, byte for byte, as state.good.js, through a temp file and a rename, and writes
// nothing else in the hub folder. The copies held from one --resume, or for ten minutes (VERA_GOOD_MS, for the tests),
// are one generation: state.good.js keeps as its mtime the time its generation began, not when its bytes were saved, so
// a tool that takes a file of the same size and mtime as unchanged may skip a new copy. A pass after that, or when that
// time is ahead of the clock, first moves state.good.1.js to state.good.2.js and state.good.js to state.good.1.js, so a
// slip that passed is still in an older copy. A copy that already holds state.js moves nothing; on --resume its time
// goes back to the limit before now, never forward, so the next pass that changes state.js moves the copies down. A
// refused run, and a state.js without v: 2, change no copy.
const fs = require("node:fs");
const path = require("node:path");
const { run, topFields, writeTemp, rename, lost } = require("./statefile.cjs");
const { capacity } = require("../templates/sync.cjs"); // loaded, it starts nothing
const planStarts = s => { const rows = x => (Array.isArray(x) ? x : []).filter(e => e && typeof e === "object"), all = rows(s.lanes).flatMap(l => rows(l.items)), own = rows(s.lanes).filter(l => l.countsAsPr), open = rows(s.decisions).filter(d => d.status === "open"), live = rows(s.workers).filter(w => w.tone !== "done"), is = (a, b) => String(a) === String(b); if (!open.some(d => d.id === "PLAN")) return []; const taken = new Set([...live.filter(w => w.tone === "active").map(w => String(w.item)), ...own.flatMap(l => rows(l.items)).filter(i => i.status === "active" && !live.some(w => is(w.item, i.id))).map(i => String(i.id))]); return own.flatMap(l => rows(l.items).filter((i, k, lane) => i.status === "todo" && !taken.has(String(i.id)) && !String(i.ext || "").trim() && !i.hold && !open.some(d => d.id !== "PLAN" && [].concat(d.items ?? []).some(id => is(id, i.id))) && ![].concat(i.after || [], k ? lane[k - 1].id : []).some(id => all.some(o => is(o.id, id) && o.status !== "merged")))).slice(0, Math.max((Number(s.workerCap) || Infinity) - taken.size, 0)).map(i => String(i.id)); }; // The items that start once the developer approves the open PLAN: in todo with no worker yet and no reason to wait (`ext`, `hold`, an open decision, an item before it that is not merged), as many as places are free. The page of the start, the dashboard and statecheck.cjs hold this line, each word alike.
const plan = require("./stageplan.cjs");

const STATUS = ["todo", "active", "review", "walk", "pr", "ready", "merged", "blocked"];
const TONE = ["active", "support", "done"];
const DECISION = ["open", "watching", "answered"];
const RUNTIME = ["orca", "claude-app"];
// What each number of the text "Telling the developer what High allows" (SKILL.md) added to the one before it, as the hub says
// it to the developer. The newest number is the one a record has to hold; tests/skill-text.test.cjs holds it to SKILL.md.
const HIGH_NEWS = {
  2: "An `rm` has an allow rule of its own, so in auto mode it runs without Claude Code's classifier. When only the whole of a worker's refused line matched a rule, I let the worker run a harmless `rm` by myself."
};
const VERDICT = ["base", "keep", "move", "insert"], CUT = /^CUT-\d+$/; // of a CUT-<k> decision
const GOOD = ["state.good.js", "state.good.1.js", "state.good.2.js"]; // newest first
const AGE_MS = Number(process.env.VERA_GOOD_MS) || 10 * 60000;
const USAGE = "usage: statecheck.cjs <hub folder> [--resume] [--gone <id>[,<id>...]] [--moved <id>[,<id>...]]";
const READ = '(references/staging.md, "Stage review")';

const problems = [], warnings = [];
// A value as JSON, which writes a line break as \n, and only as far as it tells the hub which value it is: one line each.
// The characters JSON leaves as they are and a reader may take for a line break or a control are escaped too.
const show = v => {
  const s = v === undefined ? "missing" : JSON.stringify(v).replace(/[\u007f-\u009f\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return s.length > 60 ? `${s.slice(0, 60)}...` : s;
};
const problem = (where, field, v, want) => { problems.push(`problem: ${where}: ${field} is ${show(v)}, not ${want}`); return false; };
const oneOf = (where, field, v, words) => words.includes(v) || problem(where, field, v, `one of ${words.join(", ")}`);
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const named = id => typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id);
const name = id => named(id) ? id : show(id);
const list = v => Array.isArray(v) ? v : [];
const filled = v => v !== undefined && v !== null && v !== "";
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Prints the run's lines and ends it. The exit code waits for them: process.exit right after a write can cut a pipe short.
// A reader that went away ends the run with the same code.
const END = Symbol("end");
function end(lines, code) {
  process.exitCode = code;
  process.stdout.on("error", () => process.exit());
  process.stdout.write(`${lines.join("\n")}\n`);
  throw END;
}
function finish(ok) {
  if (!problems.length) end([`ok: ${ok}`, ...warnings], 0);
  end([`refused: ${count(problems.length, "problem")} in state.js`, ...problems, ...warnings], 2);
}
const refuse = why => end([`refused: ${why}`], 2);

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

// Each item of the saved copy G that is in neither state.js (`ids`) nor archive.js, and that --gone does not name:
// refused past todo, a warning in todo. One that a CUT-<k> of `cuts` names in `moved` is refused in todo too: it leaves
// with --moved, whose ids are checked apart (`moved`), or with --gone when the developer cut it.
function left(dir, G, ids, gone, moved, cuts) {
  let lost;
  try { lost = G.lanes.flatMap(lane => lane.items).filter(item => !ids.has(item.id) && !gone.has(item.id) && !moved.has(item.id)); } catch { return; }
  if (!lost.length) return;
  let archived = [];
  try { archived = Object.keys(run(fs.readFileSync(path.join(dir, "archive.js"), "utf8")).HUB_ARCHIVE.items); } catch {}
  for (const { id, status } of lost.filter(item => !archived.includes(item.id))) {
    const where = `it was ${show(status)} in state.good.js and is in neither state.js nor archive.js`, cut = cuts.find(r => list(r.moved).map(String).includes(id));
    if (status === "todo" && cut) problems.push(`problem: ${name(id)}: ${cut.id} names it in moved, and it left state.js without --moved: put it back, run this with --moved ${name(id)} once the project file holds it, or pass --gone ${name(id)} if the developer cut it ${READ}`);
    else if (status === "todo") warnings.push(`warn: ${name(id)}: ${where}`);
    else problems.push(`problem: ${name(id)}: ${where}; put it back, or pass --gone ${name(id)} if the developer cut it`);
  }
}

// The ids that stand for one decision each and that several hold, with how many: of the open ones, as the page and sync.cjs
// read an id (decRef), and of the CUT-<k> records, whatever their status.
function shared(S) {
  const used = new Map();
  for (const d of list(S.decisions).filter(isObj)) {
    const id = String(d.id || "");
    if (named(id) && (d.status === "open" || CUT.test(id))) used.set(id, (used.get(id) || 0) + 1);
  }
  return [...used].filter(([, n]) => n > 1);
}

// What ends a shared id, for the hub that does just that. The limit goes by the numbers of the CUT-<k>, so the edit for them is one
// for the whole file, every record with its own limit, and it is named only when this script's own checks of the limit pass it on a
// copy of S and the limit stays. `copy` is the saved copy and its file, or nothing.
function apart(S, A, dir, copy, id) {
  const fixed = id === "PLAN" ? "plan" : id.startsWith("CODE-") ? "change that waits for its commit" : "", rows = list(S.decisions);
  if (!CUT.test(id)) return `an answer to one of them on the page counts for the first: ${fixed ? `keep the current one open, and set each other one to answered, with an answer that says it was replaced: ${id} is a fixed name, and under another id it is no ${fixed} to the pages` : "give each an id of its own"}`;
  const all = plan.records(S, A), last = all.filter(d => d.status === "answered" && d.limit !== undefined).pop();
  const planLimit = S.planLimit ?? (copy && copy[0].planLimit), force = planLimit ?? (last && last.limit), before = problems.length;
  let k = all[all.length - 1].k;
  const T = { ...S, planLimit, decisions: rows.map((d, n) => isObj(d) && CUT.test(d.id) && rows.findIndex(o => isObj(o) && o.id === d.id) < n ? { ...d, id: `CUT-${++k}` } : d) }, L = plan.limit(T, A, dir);
  if (copy) kept(T, ...copy, A);
  const safe = !problems.splice(before).length && !L.problems.length && (force === undefined || L.limit === force);
  return `the last one hides the others: ${safe ? "of each such number the first record in decisions keeps it, and every later one, in the order they stand, gets a number of its own, above the highest that state.js and archive.js hold" : "following a rule is not safe here: change no record and no limit, and ask the developer which record holds"} ${READ}`;
}

// The plan against the saved copy P, the newest that runs, of whatever run: a planLimit that went, an answered CUT-<k> that
// changed or went, and a base the hub wrote alone where the limit was already kept.
function kept(S, P, file, A) {
  if (P.planLimit !== undefined && S.planLimit === undefined) problems.push(`problem: planLimit: it was ${show(P.planLimit)} in ${file} and is missing now: put it back, since the limit moves only with a record ${READ}`);
  const now = new Map(plan.records(S, A).map(r => [r.id, r])), was = plan.records(P).filter(r => r.status === "answered");
  const twice = new Set([...shared(P), ...shared(S)].map(([id]) => id)); // two records of one number, there or here: no telling which of them kept it
  for (const old of was.filter(r => !twice.has(r.id))) {
    const r = now.get(old.id), k = r && ["status", "verdict", "limit", "by"].find(k => JSON.stringify(r[k]) !== JSON.stringify(old[k]));
    if (!r) problems.push(`problem: ${old.id}: it was answered in ${file} and is in neither state.js nor archive.js now: put it back, since an answered CUT-<k> does not change ${READ}`);
    else if (k) problems.push(`problem: ${old.id}: its ${k} was ${show(old[k])} in ${file} and is ${show(r[k])} now: an answered CUT-<k> does not change, so write a new one ${READ}`);
  }
  // A record that archive.js took before a check saw it is told from one written later by its limit: the copy's own.
  for (const r of P.planLimit === undefined ? [] : now.values()) {
    if (r.by !== undefined && r.verdict === "base" && r.status === "answered" && !was.some(old => old.id === r.id) && r.limit !== P.planLimit) problems.push(`problem: ${r.id}: the hub wrote a base alone, and ${file} had its planLimit: only a hub that started under an older version writes its first limit itself, so the developer decides this one ${READ}`);
  }
}

// The count against the saved copy G of the same run, where a limit is kept: a hub from an older version is refused nothing
// that it was not refused before. A merged item that now stands in a lane the count does not read, and a worker row that went.
function counted(dir, S, G, A, ids, gone) {
  if (plan.limit(S, A, dir).limit === null) return;
  const lanes = v => list(v.lanes).filter(lane => isObj(lane) && lane.countsAsPr).flatMap(lane => list(lane.items)).filter(isObj);
  const own = new Set(lanes(S).map(item => item.id));
  for (const { id } of lanes(G).filter(item => item.status === "merged" && named(item.id) && !own.has(item.id) && !gone.has(item.id) && ids.has(item.id))) {
    problems.push(`problem: ${id}: it was merged in a lane with countsAsPr in state.good.js and is in a lane without it now: put it back in its lane, since the PRs that passed through this hub are counted there ${READ}`);
  }
  const rows = v => new Set(list(v).filter(isObj).map(w => String(w.item))), has = new Set([...rows(S.workers), ...rows(A.workers)]);
  const waits = new Set(list(S.lanes).filter(isObj).flatMap(lane => list(lane.items)).filter(item => isObj(item) && item.status === "todo").map(item => item.id));
  for (const id of rows(G.workers)) {
    if (waits.has(id) && !has.has(id)) warnings.push(`warn: ${id}: it had a worker row in state.good.js, and neither state.js nor archive.js has one now: it is still todo, so it no longer counts as a PR that passed through this hub: put the row back ${READ}`);
  }
}

// A record whose `moved` counts and names an item that has started: such an item stays, and the move would never end.
function started(S, A) {
  const rows = new Set([...list(S.workers), ...list(A.workers)].filter(isObj).map(w => String(w.item)));
  const past = new Set(list(S.lanes).filter(isObj).flatMap(lane => list(lane.items)).filter(item => isObj(item) && (item.status !== "todo" || rows.has(String(item.id)))).map(item => String(item.id)));
  for (const r of plan.records(S).filter(plan.moves)) {
    const ids = list(r.moved).map(String).filter(id => past.has(id));
    if (ids.length) problems.push(`problem: ${r.id}: ${ids.map(name).join(", ")} ${ids.length > 1 ? "are in its moved and have" : "is in its moved and has"} started: an item that has started does not move, so take it out of moved ${READ}`);
  }
}

// Each id of --moved, an item that left state.js for another stage: it had not started, an answered CUT-<k> moves it, and the
// project file holds it in the row of that stage, which is in the order and has no folder (stageplan.cjs, destination).
// An id of --gone that such a record names passes, since the developer may cut it, and is told what a move needs.
function movedOut(dir, S, G, A, ids, moved, gone) {
  const rows = [...list(S.workers), ...list(A.workers), ...list(G && G.workers)].filter(isObj), cuts = plan.records(S, A).filter(r => r.status === "answered" && ["move", "insert"].includes(r.verdict));
  let before = new Map();
  try { before = new Map(G.lanes.flatMap(lane => lane.items).map(item => [item.id, item])); } catch {}
  for (const id of gone) {
    const cut = cuts.filter(r => list(r.moved).map(String).includes(id)).pop();
    if (cut && !ids.has(id)) warnings.push(`warn: ${name(id)}: --gone: ${cut.id} moves it to ${plan.whole(cut.to) ? `stage ${cut.to}` : "another stage"}: if it moves there, it has to stand in that row of the project file and leave with --moved ${name(id)}; --gone is for an item the developer cut ${READ}`);
  }
  for (const id of moved) {
    const no = why => problems.push(`problem: ${name(id)}: --moved: ${why}`), old = before.get(id), cut = cuts.filter(r => list(r.moved).map(String).includes(id)).pop();
    if (!named(id)) no("it is not the id of an item");
    else if (ids.has(id)) no("it is still in state.js: --moved names an item that left it");
    else if (!cut) no(`no answered CUT-<k> decision with the verdict move or insert names it in moved: write the record first ${READ}`);
    else if (isObj(old) && old.status !== "todo") no(`it was ${show(old.status)} in state.good.js: an item that has started does not move, so put it back`);
    else if (rows.some(w => String(w.item) === id) || (isObj(old) && (filled(old.branch) || filled(old.pr)))) no("it has a worker row, a branch or a PR: an item that has started does not move, so put it back");
    else if (!plan.whole(cut.to)) no(`${cut.id} names no stage in to`);
    else {
      const there = plan.destination(dir, cut.to);
      if (there.why) no(there.why);
      else if (!plan.holds(there.row, id)) no(`the row of stage ${cut.to} in ${there.name} does not name it: write it there first`);
    }
  }
}

// True for a list that can be a run order with stage `own` in it: whole numbers from 1, each once.
const runs = (v, own) => Array.isArray(v) && v.every((n, k) => Number.isInteger(n) && n >= 1 && v.indexOf(n) === k) && v.includes(own);

// A stageOrder that the project file's line Order: has left behind, or that was never written. It is the other file that changed, so
// the saved copy of state.js holds the same old list: this is printed on every run and not only when it is new.
function behind(S, dir) {
  const has = S.stageOrder, n = S.stages;
  if (S.closed === true || !S.project || !Number.isInteger(n) || !(S.stage <= n) || !(has === undefined || runs(has, S.stage)) || list(S.decisions).some(d => isObj(d) && d.id === "STAGE-REVIEW")) return [];
  const P = plan.project(dir), T = P.why ? P : plan.sheet(P.text), line = T.why ? null : plan.order(T.above);
  if (!runs(line, S.stage) || line.some(k => k > T.rows.length) || (has ? String(has) === String(line) : line.indexOf(S.stage) + 1 === S.stage)) return [];
  const more = line.some(k => k > n) ? ` and set stages (${n}) to ${T.rows.length}, the rows of its table` : "";
  return [`warn: stageOrder: it is ${has ? JSON.stringify(has) : "missing"}, and the line Order: of ${P.name} gives ${JSON.stringify(line)}: copy that line into stageOrder${more}, since the page's header says this stage's place from it (references/staging.md, "The project file")`];
}

// The warnings a state has by itself, each one line: run over state.js, and over the saved copy for what it already had.
function standing(S, src, A, dir) {
  const out = [], objs = v => list(v).filter(isObj), T = topFields(src, ["closed", "hubWorktree", "skill"]);
  for (const k of ["closed", "hubWorktree", "skill"]) {
    if (T[k] !== S[k]) out.push(`warn: ${k}: ${k === "skill" ? "owncopy.cjs" : "the compaction hook"} reads it from the text as ${show(T[k])}, and running state.js gives ${show(S[k])}: write it as a plain value in the window.HUB_STATE = { object the file starts with`);
  }
  // The hub's own commands do not read state.js: a hub that resumes is told again which account they ask as.
  if (S.ghUser !== undefined && S.ghUser !== null && S.ghUser !== "") {
    out.push(typeof S.ghUser === "string" && /^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(S.ghUser)
      ? `warn: ghUser: this hub asks GitHub as ${S.ghUser}, not as gh's active account: run preflight.cjs with --gh-user ${S.ghUser}, and start each gh command of yours with its token (references/start.md, "Another gh account")`
      : `warn: ghUser: it is ${show(S.ghUser)}, not a GitHub login: name an account that gh auth status lists`);
  }
  // The dashboard leaves the same lists out (stageOrder in templates/dashboard.html).
  const order = S.stageOrder, listed = runs(order, S.stage);
  if (listed && !Number.isInteger(S.stages)) out.push(`warn: stageOrder: stages is ${show(S.stages)}, not a whole number, and the page's header leaves this stage out without one: set stages to the number of rows in the project file's table (references/staging.md, "The project file")`);
  else if (order !== undefined && !(listed && order.every(n => n <= S.stages))) out.push(`warn: stageOrder: it is ${show(order)}, not the numbers of the line Order: of the project file, as a list with each of them once, this stage's (${show(S.stage)}) among them and none over stages (${show(S.stages)}): the page's header leaves this stage's place out (references/staging.md, "The project file")`);
  const live = new Set(objs(S.workers).filter(w => w.tone !== "done").map(w => String(w.item)));
  const own = new Set(objs(S.lanes).filter(lane => lane.countsAsPr).flatMap(lane => objs(lane.items))); // another owner's item has no merge row
  for (const item of objs(S.lanes).flatMap(lane => objs(lane.items)).filter(item => named(item.id))) {
    const id = item.id;
    if (item.status === "ready" && !item.reviewedDiff && !item.reviewPending) out.push(`warn: ${id}: it is ready with no reviewedDiff, and reviewPending is not set`);
    if (item.walkApproved && !item.walkDiff) out.push(`warn: ${id}: walkApproved is set, and walkDiff is empty`);
    if (item.mergeApproved && item.status !== "merged" && item.mergeApproved !== item.reviewedDiff) out.push(`warn: ${id}: mergeApproved is not its reviewedDiff, so it approves nothing and the page asks for the merge: remove it and ask again, and never copy the new hash into it`);
    for (const k of ["reviewedDiff", "walkDiff"]) {
      if (item[k] && !(typeof item[k] === "string" && /^[0-9a-f]{40}$/.test(item[k]))) out.push(`warn: ${id}: ${k} is ${show(item[k])}, not 40 hex characters`);
    }
    if (own.has(item) && item.status === "ready" && !item.hold && item.base === (typeof S.baseBranch === "string" && S.baseBranch || "main") && item.pr && S.autonomy !== "high" && !item.walkPending && !item.reviewPending && !(item.mergeApproved && item.mergeApproved === item.reviewedDiff) && !(item.head && item.mergeAsked === item.head)) out.push(`warn: ${id}: it waits for the merge approval, and mergeAsked is not its head: set it in the edit that goes with your approval message (merging.md), so that a click on the Merge button counts as the answer to it${item.head ? "" : ". It has no head either, and the page shows no button without one"}`);
    if (own.has(item) && item.status === "walk" && ["very-low", "low"].includes(S.autonomy || "low") && !item.walkApproved && !(item.reviewedDiff && item.reviewHead)) out.push(`warn: ${id}: it waits for the walkthrough approval without ${item.reviewedDiff ? "reviewHead" : "reviewedDiff"}: the page shows no Approve button until it is set`);
    if (item.status === "active" && !live.has(id)) out.push(`warn: ${id}: it is active, and no worker row for it is live (tone other than done)`);
  }
  const { free, next } = capacity(S);
  const held = id => objs(S.decisions).some(d => d.status === "open" && (d.id === "PLAN" || [].concat(d.items ?? []).map(String).includes(id))); // it cannot start yet
  // The plan: what stageplan.cjs counts. At the limit a free place starts nothing more, and an item that a record moves away never starts here.
  const V = plan.review(S, A, dir), away = plan.leaving(S, A), passed = plan.counts(S, A).passed, full = V.limit !== null && V.passed >= V.limit;
  const go = planStarts(S).filter(id => !away.has(id) && !(full && !passed.has(id))); // their reason is the plan that waits
  for (const { id } of free ? next.filter(i => named(i.id) && !String(i.ext || "").trim()) : []) {
    const waits = held(id) || away.has(id);
    if (go.includes(id)) continue;
    out.push(`warn: ${id}: it is in todo with an empty ext while a place under workerCap is free: ${!waits && full && !passed.has(id) ? `write what it waits for: the plan's limit of ${V.limit} is reached, so it starts only after a stage review ${READ}` : `${waits ? "" : "start it, or "}write what it waits for`}`);
  }
  for (const [c, ids] of S.closed === true ? [] : V.half) out.push(`warn: ${c.id}: ${ids.join(", ")} ${ids.length > 1 ? "are" : "is"} in its moved and still in state.js: go on from step 2 of the move, and decide nothing again ${READ}`);
  if (S.closed !== true && V.limit !== null && V.staying > V.limit && !V.open && !V.marked) out.push(`warn: planLimit: ${V.staying} PR items are planned through this hub, over its limit of ${V.limit}, and no CUT-<k> decision is open and no STAGE-REVIEW marks a review: a stage review is owed ${READ}`);
  if (live.size && objs(S.decisions).some(d => d.id === "PLAN" && d.status === "open")) out.push("warn: PLAN: it is open while a worker row is live");
  for (const d of objs(S.decisions)) {
    if (d.status === "open" && [].concat(d.options ?? []).some(o => !(typeof o === "string" ? o : Number.isFinite(o)))) out.push(`warn: ${d.id || "decisions"}: one of its options is not a text: the page draws no button for it`);
    if (d.status === "open" && String(d.id).startsWith("CODE-") && !d.unit) out.push(`warn: ${d.id}: it has no unit, so its row has no button: write the number that codereview.cjs start printed`);
    if (d.status === "open" && d.chat && !["data", "money", "secrets"].includes(d.chat)) out.push(`warn: ${d.id || "decisions"}: chat is ${show(d.chat)}, which names no stop-list step ("data", "money", "secrets"): the page cannot say which step it is. Write one of the three, or remove it when the decision asks for none`);
    if (d.status === "open" && ["data", "money", "secrets"].includes(d.chat) && [].concat(d.options ?? []).length !== 2) out.push(`warn: ${d.id || "decisions"}: it asks for a step of the stop list and has not two options: write one that confirms the step and one that refuses it`);
  }
  // The to-dos the page draws from state.js alone (templates/dashboard.html: needs, open decisions, walks, approvals, blocked items). The
  // others come from live.js, a terminal prompt and a hub that does not answer, and the rules keep both out of ask.
  const words = v => typeof v === "string" && v.trim() !== "", level = ["medium", "high"].includes(S.autonomy) ? S.autonomy : "low";
  const waitsMerge = i => i.status === "ready" && i.base === (typeof S.baseBranch === "string" && S.baseBranch || "main") && !i.walkPending && !i.reviewPending;
  const hubLed = i => !i.hold && ((level !== "low" && i.status === "walk") || (waitsMerge(i) && (level === "high" || (!!i.mergeApproved && i.mergeApproved === i.reviewedDiff))));
  const theirs = (typeof S.needs === "string" ? [S.needs] : list(S.needs)).some(n => words(isObj(n) ? n.text : n)) || objs(S.decisions).some(d => d.status === "open") || (isObj(S.closing) && S.closing.left > 0)
    || objs(S.lanes).flatMap(lane => objs(lane.items)).some(i => i.status === "blocked") || [...own].some(i => (i.status === "walk" || waitsMerge(i)) && !hubLed(i));
  if (String(S.ask || "").trim() !== "" && !theirs) out.push(`warn: ask: it is ${show(S.ask)}, and state.js holds nothing the page lists for the developer (a needs row, an open decision, a blocked item, a walkthrough or a merge that waits for them at this level): the page counts it as one to-do. Empty it, or move what only they can do to needs or an open decision`);
  if (S.approvals && !["plannotator", "chat"].includes(S.approvals)) out.push(`warn: approvals: it is ${show(S.approvals)}, not "plannotator", "chat", or "": the developer counts as not asked`);
  list(S.workers).forEach((w, n) => { if (isObj(w) && !("tone" in w)) out.push(`warn: workers[${n}]: it has no tone`); });
  return out;
}

// The message a hub at high owes a developer who heard an older text of what High allows. A sentence in SKILL.md alone was passed
// over, on a resume and after a compaction, so this is printed on every run and not only when it is new.
function owed(S) {
  const told = list(S.decisions).filter(isObj).filter(d => d.id === "HIGH-TOLD"), now = Math.max(...Object.keys(HIGH_NEWS)), heard = d => Number(d.told) || 1;
  if (S.autonomy !== "high" || S.closed === true || !told.length || told.some(d => heard(d) >= now)) return [];
  const last = Math.max(...told.map(heard)), news = Object.keys(HIGH_NEWS).filter(n => n > last).map(n => HIGH_NEWS[n]).join(" ");
  return [`warn: HIGH-TOLD: the developer heard an older text of what High allows (number ${last}, now ${now}), so you owe them a message: the one that ends this turn, with nothing to answer. It begins with what is new, in their language: "Since I last told you what the level high allows, it allows more. ${news}" Then it says the whole (SKILL.md, "Telling the developer what High allows"). In the turn of that message, and in no other, replace the record with one that holds told: ${now} (SKILL.md, "The record of it"): \`told\` without that message tells them nothing`];
}

// The merged items whose history archive.js held and holds no more. The hub goes on with its work, and archive.cjs moves nothing until this is done.
function unarchived(S, A, dir) {
  const ids = lost(S, A, dir);
  return ids.length ? [`warn: archive.js: it ${fs.existsSync(path.join(dir, "archive.js")) ? "lacks" : "is gone, and with it"} the history of ${ids.map(name).join(", ")}: it was the only copy, so go on with your work and do what references/lost-archive.md says, before the hub closes`] : [];
}

// Each field of an unmerged item of state.js that held a value in the saved copy G and is now empty: only its branch when
// no worker of the item is live, since the others then go for its next worker ("against state.good.js" above).
function emptied(S, G) {
  let before;
  try { before = new Map(G.lanes.flatMap(lane => lane.items).map(item => [item.id, item])); } catch { return []; }
  const out = [];
  for (const item of list(S.lanes).filter(isObj).flatMap(lane => list(lane.items))) {
    const old = isObj(item) && named(item.id) && item.status !== "merged" && before.get(item.id);
    const rows = list(S.workers).filter(w => isObj(old) && isObj(w) && String(w.item) === item.id);
    const live = !rows.length || rows.some(w => w.tone !== "done");
    for (const k of isObj(old) ? [...(live ? ["reviewedDiff", "walkDiff", "walkApproved", "walkthrough", "pr"] : []), "branch"] : []) {
      if (filled(old[k]) && !filled(item[k])) out.push(`warn: ${item.id}: ${k} was ${show(old[k])} in state.good.js and is now empty`);
    }
  }
  return out;
}

// Saves the bytes that passed as state.good.js, and moves the older copies down, as "The copies" above says.
function save(dir, buffer, saved, resume) {
  const copies = GOOD.map(f => path.join(dir, f));
  const temps = [];
  try {
    const began = saved && fs.statSync(copies[0]).mtime;
    if (saved && saved.equals(buffer)) {
      if (resume) { const back = new Date(Math.min(began, Date.now() - AGE_MS)); fs.utimesSync(copies[0], back, back); }
      return;
    }
    const tmp = writeTemp(copies[0], buffer, temps);
    if (saved && (resume || !(began <= Date.now() && Date.now() - began < AGE_MS))) {
      for (let i = copies.length - 1; i > 0; i--) if (fs.existsSync(copies[i - 1])) rename(copies[i - 1], copies[i]);
    } else if (saved) fs.utimesSync(tmp, began, began);
    rename(tmp, copies[0]);
  } catch (e) {
    for (const t of temps) { try { fs.rmSync(t, { force: true }); } catch {} }
    refuse(e.step === "write" ? e.message : `unexpected (${e.message})`);
  }
}

// What `closing` holds beside `left` (references/dashboard.md, "The close in state.js"): how the close goes on, and where its hand-over stands.
function handOver(c, closed, dir) {
  const on = c.then === "go-on", said = k => typeof c[k] === "string" && c[k].trim() !== "", bad = (k, want) => problem("closing", `"${k}"`, c[k], want);
  const odd = Object.keys(c).find(k => !["left", "then", "session", "line", "why"].includes(k));
  if (odd !== undefined) return bad(odd, "a field of closing: it holds left, then, session, line and why");
  if (c.left > 0) return !["then", "session", "line", "why"].some(k => k in c) || bad("left", "0, which it is once an answer says how the close goes on");
  if ("then" in c && !on && c.then !== "close") return bad("then", '"go-on" or "close"');
  if ("session" in c && !(on && ["opening", "taken", "failed"].includes(c.session))) return bad("session", 'one of "opening", "taken" and "failed", with then "go-on"');
  if ("line" in c && !("then" in c)) return bad("line", 'absent, which it is until "then" says how the close goes on');
  if (("session" in c || "line" in c) && !said("line")) return bad("line", "the line that starts a session with the document");
  if (("why" in c) !== (c.session === "failed") || "why" in c && !said("why")) return bad("why", 'a sentence beside session "failed", and absent beside anything else');
  if (closed && on && c.session !== "taken") return bad("session", '"taken", which it is before the hub closes');
  return c.session !== "taken" || fs.existsSync(path.join(dir, "handover.taken")) || bad("session", '"opening" or "failed" while no handover.taken is in this folder: nobody took the document');
}

function main() {
  const args = process.argv.slice(2), gone = new Set(), moved = new Set();
  let dir, resume = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--resume") resume = true;
    else if (args[i] === "--gone" && /^[^-]/.test(args[i + 1] || "")) args[++i].split(",").forEach(id => gone.add(id));
    else if (args[i] === "--moved" && /^[^-]/.test(args[i + 1] || "")) args[++i].split(",").forEach(id => moved.add(id));
    else if (dir === undefined && !args[i].startsWith("-")) dir = args[i];
    else refuse(USAGE);
  }
  if (dir === undefined) refuse(USAGE);
  require("./hubcopy.cjs").guard(dir);
  const [S, buffer] = load(path.join(dir, "state.js"));
  if (S.v !== 2) finish("state.js runs, and nothing else was checked: it has no v: 2, so upgrade it first (references/upgrade.md)");
  for (const k of ["lanes", "workers", "decisions", "log"]) if (!Array.isArray(S[k])) problem(k, "it", S[k], "a list");
  if ("skill" in S && S.skill !== "" && !(typeof S.skill === "string" && path.isAbsolute(S.skill))) problem("skill", "it", S.skill, "the full path owncopy.cjs printed after copy:");
  if ("closed" in S && typeof S.closed !== "boolean") problem("closed", "it", S.closed, "true or false");
  if ("runtime" in S) oneOf("runtime", "it", S.runtime, RUNTIME);
  if ("closing" in S && !(isObj(S.closing) && Number.isInteger(S.closing.left) && S.closing.left >= 0)) problem("closing", "it", S.closing, "{ left: <how many decisions wait for the developer> }");
  else if ("closing" in S && handOver(S.closing, S.closed === true, dir) && S.closed !== true) for (const i of list(S.lanes).filter(l => isObj(l) && l.countsAsPr).flatMap(l => list(l.items)).filter(i => isObj(i) && i.status !== "merged")) problem(name(i.id), "status", i.status, '"merged" while closing stands: take closing out before work goes on');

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
      if (filled(item.risk) && !(Array.isArray(item.risk) && item.risk.every(r => r && typeof r === "string"))) problem(where, "risk", item.risk, 'a list of texts, such as ["migration"]');
      // An empty one is not set, as the page reads it.
      for (const k of named(id) ? ["walkthrough", "walkApproved"] : []) {
        const round = item[k];
        if (round && !(typeof round === "string" && round.startsWith(`${id}-w`) && /^\d+$/.test(round.slice(id.length + 2)))) problem(id, k, round, `${id}-w<n>`);
      }
    });
  });
  for (const [id, n] of used) if (n > 1) problems.push(`problem: ${id}: id is used by ${n} items`);
  each(S.workers, "workers", (w, at) => "tone" in w && oneOf(at, "tone", w.tone, TONE));
  each(S.decisions, "decisions", (d, at) => {
    oneOf(at, "status", d.status, DECISION);
    if (d.id === "STAGE-REVIEW" && "cut" in d && !(typeof d.cut === "string" && CUT.test(d.cut))) problem(d.id, "cut", d.cut, "CUT-<k>, the id its record takes");
    if (!(typeof d.id === "string" && CUT.test(d.id))) return;
    // A question may propose no conclusion yet; an answer has one.
    if (d.status === "answered" || d.verdict !== undefined) oneOf(d.id, "verdict", d.verdict, VERDICT);
    if ("by" in d && d.by !== "hub") problem(d.id, "by", d.by, '"hub", or absent for what the developer decided');
    if (d.status === "answered" && [].concat(d.items ?? []).length) problems.push(`problem: ${d.id}: it is answered and its items is ${show(d.items)}: an answered CUT-<k> has items: [], so that archive.cjs leaves it in state.js ${READ}`);
  });
  // The plan's own checks read the newest copy that runs, whatever its run.
  const A = plan.archive(dir), twice = shared(S), copy = GOOD.map(f => { try { return [run(fs.readFileSync(path.join(dir, f), "utf8")).HUB_STATE, f]; } catch { return []; } }).find(([P]) => isObj(P));
  for (const [id, n] of twice) problems.push(`problem: ${id}: id is used by ${n} ${CUT.test(id) ? "" : "open "}decisions: ${apart(S, A, dir, copy, id)}`);
  // The newest copy's bytes, and its state when it is of the same run (its runId, or its hubSession on the Claude app):
  // a copy that is missing, does not run, or is of another run compares nothing.
  let saved = null, G = null;
  try { saved = fs.readFileSync(path.join(dir, GOOD[0])); } catch {}
  try {
    const key = S.runtime === "claude-app" ? "hubSession" : "runId", g = run(saved.toString("utf8")).HUB_STATE;
    if (isObj(g) && g[key] === S[key]) G = g;
  } catch {}
  // While two records share a number, the one that is hidden may hold the limit: what the others give is no word on planLimit.
  if (!twice.some(([id]) => CUT.test(id))) for (const [where, why] of plan.limit(S, A, dir).problems) problems.push(`problem: ${where}: ${why}`);
  if (copy) kept(S, ...copy, A);
  const had = new Set(G ? standing(G, saved.toString("utf8"), A, dir) : []);
  warnings.push(...standing(S, buffer.toString("utf8"), A, dir).filter(w => resume || !had.has(w)), ...(G ? emptied(S, G) : []));
  warnings.push(...behind(S, dir), ...owed(S), ...unarchived(S, A, dir));
  const mark = resume && plan.review(S, A, dir).mark;
  if (mark) warnings.push(`warn: STAGE-REVIEW: a stage review was cut off${mark.state === "answered" ? `, and ${mark.cut} is answered: finish it, and decide nothing again` : mark.state === "open" ? `, and ${mark.cut} is open: it waits for the developer, so show the question again` : mark.cut ? `, and it has no ${mark.cut} yet: go on with the review` : ": go on with it"} ${READ}`);
  // Items that left are looked for only when every item can be found by its id: a refused lane or id is fixed first.
  const found = lane => isObj(lane) && Array.isArray(lane.items) && lane.items.every(item => isObj(item) && named(item.id));
  if (G && Array.isArray(S.lanes) && S.lanes.every(found)) {
    left(dir, G, used, gone, moved, [...plan.records(G), ...plan.records(S, A)].filter(plan.moves));
    counted(dir, S, G, A, used, gone);
  }
  if (Array.isArray(S.lanes) && S.lanes.every(found)) { started(S, A); movedOut(dir, S, G, A, used, moved, gone); }
  if (!problems.length) save(dir, buffer, saved, resume);
  finish(problems.length ? "" : `${count(items, "item")} in ${count(S.lanes.length, "lane")}, ${count(S.workers.length, "worker row")}, ${count(S.decisions.length, "decision")}`);
}

try { main(); } catch (e) { if (e !== END) throw e; }
