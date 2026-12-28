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
// so only the Resume step passes it. It warns about:
//   - a ready item without reviewedDiff, unless reviewPending is set; walkApproved without walkDiff; a non-empty
//     reviewedDiff or walkDiff that is not 40 hex characters; an active item without a live worker row (tone not done);
//     a mergeApproved that is not the item's reviewedDiff;
//   - an open PLAN decision beside a live worker row; a worker row without tone; an approvals that is not a known choice;
//   - an item in todo with an empty ext that a free place could take (capacity in templates/sync.cjs, by state.js alone);
//   - the plan (references/staging.md, "Stage review"; counted as scripts/stageplan.cjs does): more PR items planned through
//     the hub than its planLimit while no CUT-<k> decision is open and no STAGE-REVIEW marks a review; an answered CUT-<k>
//     whose `moved` names items that are still in state.js, a move half done; and with --resume a STAGE-REVIEW that is still
//     there. A state.js with no planLimit, from an older version, gets none of them;
//   - what leaves a to-do on the dashboard without its button: an open decision whose chat names none of the three
//     stop-list steps, a walkthrough without reviewedDiff or reviewHead, a merge approval without head;
//   - a merge approval whose mergeAsked is not the item's head: a click cannot be told from one before your message;
//   - an ask with words while state.js holds nothing the page lists for the developer (a needs row with words, an open
//     decision, a blocked item, an own item that waits for their walkthrough or merge approval at this level or is on
//     hold there): the page counts such an ask as one to-do, whatever it says;
//   - a ghUser: the gh account this hub asks GitHub as, which a resumed hub has to use again (references/start.md,
//     "Another gh account"), or a value that is no login;
//   - a closed or hubWorktree that the compaction hook reads from the text (statefile.cjs's topFields) differently from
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
//   - a worker row's `tone` outside the three, a decision's `status` outside the three, a `closed` that is not true or
//     false, and a `runtime` that is not "orca" or "claude-app";
//   - an item past todo in state.good.js that is now in neither state.js nor archive.js, unless --gone names it: an item
//     the developer cut. Only a copy of the same run counts (its runId, or its hubSession on the Claude app), so a copy
//     of the template's sample, saved before start.md step 5 filled it, refuses nothing.
//   - a CUT-<k> decision whose `verdict` is not base, keep, move or insert;
//   - a planLimit that is neither 15 nor what the answered CUT-<k> decisions give, in state.js and archive.js, and one that
//     state.good.js had and state.js lacks; a CUT-<k> the hub took alone (by: "hub") that moves the limit otherwise than one
//     `keep` in a stage hub does, by 5, or that is a `keep`, a `move` or an `insert` in a state.js without `stage`, or a `base`
//     where nothing has started or where state.good.js had its planLimit;
//   - where a limit is kept, an item that was merged in a lane with countsAsPr in state.good.js and is in no such lane now,
//     unless --gone names it: the count never drops by itself;
//   - an item that a CUT-<k> names in `moved` and that left state.js without --moved; and each id of --moved that is still in
//     state.js, that no answered CUT-<k> with the verdict `move` or `insert` names, that had started (not todo in
//     state.good.js, or a worker row, a branch or a PR), or that does not stand, in the project file the first line of
//     spec.md names, in the row of another stage whose number is in the line `Order:` and whose folder does not exist.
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
const { run, topFields, writeTemp, rename } = require("./statefile.cjs");
const { capacity } = require("../templates/sync.cjs"); // loaded, it starts nothing
const plan = require("./stageplan.cjs");

const STATUS = ["todo", "active", "review", "walk", "pr", "ready", "merged", "blocked"];
const TONE = ["active", "support", "done"];
const DECISION = ["open", "watching", "answered"];
const RUNTIME = ["orca", "claude-app"];
const VERDICT = ["base", "keep", "move", "insert"]; // of a CUT-<k> decision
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
// with --moved, whose ids are checked apart (`moved`).
function left(dir, G, ids, gone, moved, cuts) {
  let lost;
  try { lost = G.lanes.flatMap(lane => lane.items).filter(item => !ids.has(item.id) && !gone.has(item.id) && !moved.has(item.id)); } catch { return; }
  if (!lost.length) return;
  let archived = [];
  try { archived = Object.keys(run(fs.readFileSync(path.join(dir, "archive.js"), "utf8")).HUB_ARCHIVE.items); } catch {}
  for (const { id, status } of lost.filter(item => !archived.includes(item.id))) {
    const where = `it was ${show(status)} in state.good.js and is in neither state.js nor archive.js`, cut = cuts.find(r => list(r.moved).map(String).includes(id));
    if (status === "todo" && cut) problems.push(`problem: ${name(id)}: ${cut.id} names it in moved, and it left state.js without --moved: put it back, or run this with --moved ${name(id)} once the project file holds it ${READ}`);
    else if (status === "todo") warnings.push(`warn: ${name(id)}: ${where}`);
    else problems.push(`problem: ${name(id)}: ${where}; put it back, or pass --gone ${name(id)} if the developer cut it`);
  }
}

// The limit of the plan against the saved copy G: a planLimit that went, a base the hub wrote alone where the limit was already
// kept, and a merged item that left the lanes the count reads.
function counted(S, G, A, ids, gone) {
  if (G.planLimit !== undefined && S.planLimit === undefined) problems.push(`problem: planLimit: it was ${show(G.planLimit)} in state.good.js and is missing now: put it back, since the limit moves only with a record ${READ}`);
  const before = new Set(plan.records(G).map(r => r.id));
  for (const r of G.planLimit === undefined ? [] : plan.records(S)) {
    if (r.by === "hub" && r.verdict === "base" && r.status === "answered" && !before.has(r.id)) problems.push(`problem: ${r.id}: the hub wrote a base alone, and state.good.js had its planLimit: only a hub that started under an older version writes its first limit itself, so the developer decides this one ${READ}`);
  }
  const lanes = v => list(v.lanes).filter(lane => isObj(lane) && lane.countsAsPr).flatMap(lane => list(lane.items)).filter(isObj);
  const own = new Set(lanes(S).map(item => item.id)), archived = Object.keys(isObj(A.items) ? A.items : {});
  // Only where a limit is kept: a hub from an older version is refused nothing that it was not refused before.
  for (const { id } of plan.limit(S, A).limit === null ? [] : lanes(G).filter(item => item.status === "merged" && named(item.id) && !own.has(item.id) && !gone.has(item.id))) {
    if (ids.has(id) || archived.includes(id)) problems.push(`problem: ${id}: it was merged in a lane with countsAsPr in state.good.js and is in ${ids.has(id) ? "a lane without it" : "no lane"} now: put it back in its lane, since the PRs that passed through this hub are counted there ${READ}`);
  }
}

// Each id of --moved, an item that left state.js for another stage: it had not started, an answered CUT-<k> moves it, and the
// project file holds it in the row of that stage, which is in the order and has no folder (stageplan.cjs, destination).
function movedOut(dir, S, G, A, ids, moved) {
  const rows = [...list(S.workers), ...list(A.workers), ...list(G && G.workers)].filter(isObj), cuts = plan.records(S, A).filter(r => r.status === "answered" && ["move", "insert"].includes(r.verdict));
  let before = new Map();
  try { before = new Map(G.lanes.flatMap(lane => lane.items).map(item => [item.id, item])); } catch {}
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

// The warnings a state has by itself, each one line: run over state.js, and over the saved copy for what it already had.
function standing(S, src, A) {
  const out = [], objs = v => list(v).filter(isObj), T = topFields(src, ["closed", "hubWorktree"]);
  for (const k of ["closed", "hubWorktree"]) {
    if (T[k] !== S[k]) out.push(`warn: ${k}: the compaction hook reads it from the text as ${show(T[k])}, and running state.js gives ${show(S[k])}: write it as a plain value in the window.HUB_STATE = { object the file starts with`);
  }
  // The hub's own commands do not read state.js: a hub that resumes is told again which account they ask as.
  if (S.ghUser !== undefined && S.ghUser !== null && S.ghUser !== "") {
    out.push(typeof S.ghUser === "string" && /^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(S.ghUser)
      ? `warn: ghUser: this hub asks GitHub as ${S.ghUser}, not as gh's active account: run preflight.cjs with --gh-user ${S.ghUser}, and start each gh command of yours with its token (references/start.md, "Another gh account")`
      : `warn: ghUser: it is ${show(S.ghUser)}, not a GitHub login: name an account that gh auth status lists`);
  }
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
    if (own.has(item) && item.status === "walk" && ["very-low", "low"].includes(S.autonomy || "low") && !item.pr && !item.walkApproved && !(item.reviewedDiff && item.reviewHead)) out.push(`warn: ${id}: it waits for the walkthrough approval without ${item.reviewedDiff ? "reviewHead" : "reviewedDiff"}: the page shows no Approve button until it is set`);
    if (item.status === "active" && !live.has(id)) out.push(`warn: ${id}: it is active, and no worker row for it is live (tone other than done)`);
  }
  const { free, next } = capacity(S);
  const held = id => objs(S.decisions).some(d => d.status === "open" && (d.id === "PLAN" || [].concat(d.items ?? []).map(String).includes(id))); // it cannot start yet
  // The plan: what stageplan.cjs counts. At the limit a free place starts nothing more, and an item that a record moves away never starts here.
  const V = plan.review(S, A), away = plan.leaving(S, A), passed = plan.counts(S, A).passed, full = V.limit !== null && V.passed >= V.limit;
  for (const { id } of free ? next.filter(i => named(i.id) && !String(i.ext || "").trim()) : []) {
    const waits = held(id) || away.has(id);
    out.push(`warn: ${id}: it is in todo with an empty ext while a place under workerCap is free: ${!waits && full && !passed.has(id) ? `write what it waits for: the plan's limit of ${V.limit} is reached, so it starts only after a stage review ${READ}` : `${waits ? "" : "start it, or "}write what it waits for`}`);
  }
  for (const [c, ids] of S.closed === true ? [] : V.half) out.push(`warn: ${c.id}: ${ids.join(", ")} ${ids.length > 1 ? "are" : "is"} in its moved and still in state.js: go on from step 2 of the move, and decide nothing again ${READ}`);
  if (S.closed !== true && V.limit !== null && V.staying > V.limit && !V.open && !V.marked) out.push(`warn: planLimit: ${V.staying} PR items are planned through this hub, over its limit of ${V.limit}, and no CUT-<k> decision is open and no STAGE-REVIEW marks a review: a stage review is owed ${READ}`);
  if (live.size && objs(S.decisions).some(d => d.id === "PLAN" && d.status === "open")) out.push("warn: PLAN: it is open while a worker row is live");
  for (const d of objs(S.decisions)) {
    if (d.status === "open" && [].concat(d.options ?? []).some(o => !(typeof o === "string" ? o : Number.isFinite(o)))) out.push(`warn: ${d.id || "decisions"}: one of its options is not a text: the page draws no button for it`);
    if (d.status === "open" && String(d.id).startsWith("CODE-") && !d.unit) out.push(`warn: ${d.id}: it has no unit, so its row has no button: write the number that codereview.cjs start printed`);
    if (d.status === "open" && d.chat && !["data", "money", "secrets"].includes(d.chat)) out.push(`warn: ${d.id || "decisions"}: chat is ${show(d.chat)}, which names no stop-list step ("data", "money", "secrets"): the page shows no button, and a click does nothing. Remove it, unless the decision asks for one of the three`);
  }
  // The to-dos the page draws from state.js alone (templates/dashboard.html: needs, open decisions, walks, approvals, blocked items). The
  // others come from live.js, a terminal prompt and a hub that does not answer, and the rules keep both out of ask.
  const words = v => typeof v === "string" && v.trim() !== "", level = ["medium", "high"].includes(S.autonomy) ? S.autonomy : "low";
  const waitsMerge = i => i.status === "ready" && i.base === (typeof S.baseBranch === "string" && S.baseBranch || "main") && !i.walkPending && !i.reviewPending;
  const hubLed = i => !i.hold && ((level !== "low" && i.status === "walk") || (waitsMerge(i) && (level === "high" || (!!i.mergeApproved && i.mergeApproved === i.reviewedDiff))));
  const theirs = (typeof S.needs === "string" ? [S.needs] : list(S.needs)).some(n => words(isObj(n) ? n.text : n)) || objs(S.decisions).some(d => d.status === "open")
    || objs(S.lanes).flatMap(lane => objs(lane.items)).some(i => i.status === "blocked") || [...own].some(i => (i.status === "walk" || waitsMerge(i)) && !hubLed(i));
  if (String(S.ask || "").trim() !== "" && !theirs) out.push(`warn: ask: it is ${show(S.ask)}, and state.js holds nothing the page lists for the developer (a needs row, an open decision, a blocked item, a walkthrough or a merge that waits for them at this level): the page counts it as one to-do. Empty it, or move what only they can do to needs or an open decision`);
  if (S.approvals && !["plannotator", "chat"].includes(S.approvals)) out.push(`warn: approvals: it is ${show(S.approvals)}, not "plannotator", "chat", or "": the developer counts as not asked`);
  list(S.workers).forEach((w, n) => { if (isObj(w) && !("tone" in w)) out.push(`warn: workers[${n}]: it has no tone`); });
  return out;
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
  each(S.decisions, "decisions", (d, at) => { oneOf(at, "status", d.status, DECISION); if (typeof d.id === "string" && /^CUT-\d+$/.test(d.id)) oneOf(d.id, "verdict", d.verdict, VERDICT); });
  // The newest copy's bytes, and its state when it is of the same run (its runId, or its hubSession on the Claude app):
  // a copy that is missing, does not run, or is of another run compares nothing.
  let saved = null, G = null;
  try { saved = fs.readFileSync(path.join(dir, GOOD[0])); } catch {}
  try {
    const key = S.runtime === "claude-app" ? "hubSession" : "runId", g = run(saved.toString("utf8")).HUB_STATE;
    if (isObj(g) && g[key] === S[key]) G = g;
  } catch {}
  const A = plan.archive(dir);
  for (const [where, why] of plan.limit(S, A).problems) problems.push(`problem: ${where}: ${why}`);
  const had = new Set(G ? standing(G, saved.toString("utf8"), A) : []);
  warnings.push(...standing(S, buffer.toString("utf8"), A).filter(w => resume || !had.has(w)), ...(G ? emptied(S, G) : []));
  if (resume && list(S.decisions).some(d => isObj(d) && d.id === "STAGE-REVIEW")) warnings.push(`warn: STAGE-REVIEW: a stage review was cut off: go on with it ${READ}`);
  // Items that left are looked for only when every item can be found by its id: a refused lane or id is fixed first.
  const found = lane => isObj(lane) && Array.isArray(lane.items) && lane.items.every(item => isObj(item) && named(item.id));
  if (G && Array.isArray(S.lanes) && S.lanes.every(found)) {
    left(dir, G, used, gone, moved, [...plan.records(G), ...plan.records(S, A)]);
    counted(S, G, A, used, gone);
  }
  if (Array.isArray(S.lanes) && S.lanes.every(found)) movedOut(dir, S, G, A, used, moved);
  if (!problems.length) save(dir, buffer, saved, resume);
  finish(problems.length ? "" : `${count(items, "item")} in ${count(S.lanes.length, "lane")}, ${count(S.workers.length, "worker row")}, ${count(S.decisions.length, "decision")}`);
}

try { main(); } catch (e) { if (e !== END) throw e; }
