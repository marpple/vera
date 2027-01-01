#!/usr/bin/env node
"use strict";
// Finds the document a closing hub handed over for a new session, and takes it for that session (handover.md, "Taking over from a closed hub").
//   node <this skill's folder>/scripts/takeover.cjs <hub root> <slug> [--project <project file>] [--take]
// <hub root> holds the hub folders. <slug> is the name the session was started with, so of the hub that takes over. It looks for that name as
// `begin.slug` in the handover.json of each folder (handover.cjs writes it). A stage that starts has a slug of its own. With
// --project it looks in the folders of that project's other stages instead, in the order of its table, for each document nobody took whose hub hands
// over to <slug> by the line in its state.js (`closing.line`) or is closed: a stage that closed alone leaves its document to the stage that starts next,
// or to a session started with the document's own slug. So it can find several, and each gets its own three lines. What <slug> took before is said as taken, and what another stage took is not said.
// Without --take it writes nothing. With it, it writes <folder>/handover.taken, { at, slug, id }, and no other file, for one session only.
//   found: <folder>                         it is there, and nobody took it
//   took: <folder>                          this run took it
//   taken: <folder>: at <time> by <slug>    a session took it before
//   id: <8 hexadecimal characters>, or none    after took and taken: random, so it marks an issue of this hand-over and says nothing of the machine
//   holds: <n> to do, <n> put off, <n> not answered, <n> done      last, after each of these three. What was decided against is not counted
//   settled: <folder name>, ...            with --project: a session took the document of each of these stages, this one or another: what was decided there is not asked again
//   waits for: <folder name>, ...          with --project, last: the hubs of the documents named above that are not closed, or
//   ready: <what>                           when each of them is, a dropped stage's too
//   none: <what>                            no document names the slug, or no stage left one for it
//   several: <n> <what>: <folder>, ...      more than one names it, and none is taken
//   cannot read: <file>: <why>              no document that can be read names it, so this one may. With --project also a state.js, and beside what was taken
//   cannot take: <folder>: <why>            nothing was taken
// Exit 0: found, took or none. Exit 1: taken or several. Exit 2: cannot, or the usage on stderr.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { run, writeTemp } = require("./statefile.cjs");
const { sheet } = require("./stageplan.cjs");

const STATES = { work: "to do", later: "put off", open: "not answered", done: "done", none: "" }, MUTE = "handover.taken does not say when";
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const out = [];
// Every line goes through here: a control character in a name or a reason is written as its escape, so no text begins a line of its own.
const say = line => out.push(line.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")));

// The document of a folder: { dir, data }, { dir, why } when it is there and cannot be read, or null when there is none.
function documentOf(dir) {
  const file = path.join(dir, "handover.json");
  try {
    if (!fs.statSync(file).isFile()) return { dir, why: "it is not a file" };
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const fits = isObj(data) && isObj(data.begin) && typeof data.begin.slug === "string" && Array.isArray(data.entries) && data.entries.every(e => isObj(e) && Object.hasOwn(STATES, e.state));
    return fits ? { dir, data } : { dir, why: "it is no hand-over document" };
  } catch (e) { return ["ENOENT", "ENOTDIR"].includes(e.code) ? null : { dir, why: e.code || e.message }; }
}

// Who took it, { by, id, slug }: what the lines say of it, or null while nobody did. A mark that cannot be read is one all the same.
function takenBy(dir) {
  try {
    const { at, slug, id } = JSON.parse(fs.readFileSync(path.join(dir, "handover.taken"), "utf8"));
    return { by: [at, slug].every(v => typeof v === "string") ? `at ${at} by ${slug}` : MUTE, id: /^[0-9a-f]{8}$/.test(id) ? id : "none", slug };
  } catch (e) { return e.code === "ENOENT" ? null : { by: MUTE, id: "none" }; }
}

// The mark gets its name with its content in it, and only where the name is free: one run alone takes the document, and none reads half a mark. It returns the id, or "".
function take(dir, slug) {
  const file = path.join(dir, "handover.taken"), id = crypto.randomBytes(4).toString("hex"), now = new Date(), at = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace("T", " "), temps = [];
  try { fs.linkSync(writeTemp(file, JSON.stringify({ at, slug, id }) + "\n", temps), file); return id; }
  catch (e) { if (e.code === "EEXIST") return ""; throw e; }
  finally { for (const tmp of temps) fs.rmSync(tmp, { force: true }); }
}

// Takes one document, or says who did, in its three lines. It returns the exit code.
function one({ dir, data }, slug, wants) {
  let mark = takenBy(dir), took = "";
  if (wants && !mark) {
    try { took = take(dir, slug); } catch (e) { say(`cannot take: ${dir}: ${e.code || e.message}`); return 2; }
    if (!took) mark = takenBy(dir) || { by: MUTE, id: "none" };
  }
  say(mark ? `taken: ${dir}: ${mark.by}` : `${took ? "took" : "found"}: ${dir}`);
  if (mark || took) say(`id: ${mark ? mark.id : took}`);
  say(`holds: ${Object.entries(STATES).filter(([, word]) => word).map(([state, word]) => `${data.entries.filter(e => e.state === state).length} ${word}`).join(", ")}`);
  return mark ? 1 : 0;
}

// What the stages of a project left for the stage <slug>.
function ofProject(root, slug, project, wants) {
  let table;
  try { table = sheet(fs.readFileSync(project, "utf8")); } catch (e) { table = { why: e.code || e.message }; }
  if (table.why) { say(`cannot read: ${project}: ${table.why}`); return 2; }
  const rows = table.rows.map(r => ({ n: r.n, name: /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(r.folder) ? r.folder : "" })), at = (name, file) => path.join(root, name, file);
  const names = [...new Set(rows.map(r => r.name))].filter(name => name && name !== slug), mine = [], open = [];
  const unread = [...table.unnumbered.map(name => [project, `the row of ${name} has no stage number`]), ...rows.filter(r => !r.name).map(r => [project, `the row of stage ${r.n} names no hub folder`])];
  for (const name of names) {
    const doc = documentOf(path.join(root, name)), mark = doc && takenBy(path.join(root, name));
    if (!doc || mark && mark.by !== MUTE && mark.slug !== slug) continue;
    let state = null;
    try { state = run(fs.readFileSync(at(name, "state.js"), "utf8")).HUB_STATE; if (!isObj(state)) throw new Error("it sets no HUB_STATE"); }
    catch (e) { state = null; unread.push([at(name, "state.js"), e.code || e.message]); }
    const { closing, closed } = state || {}, left = closed === true || isObj(closing) && typeof closing.line === "string" && closing.line.trim().split(/\s+/).at(-1) === slug;
    if (!mark && !left) continue;
    if (doc.why) { unread.push([at(name, "handover.json"), doc.why]); continue; }
    mine.push(doc);
    if (closed !== true) open.push(name);
  }
  const codes = mine.map(d => one(d, slug, wants)), settled = names.filter(name => takenBy(path.join(root, name)));
  for (const [file, why] of unread) say(`cannot read: ${file}: ${why}`);
  if (!out.length) say(`none: no stage in ${project} handed anything over to ${slug}`);
  if (settled.length) say(`settled: ${settled.join(", ")}`);
  if (mine.length) say(open.length ? `waits for: ${open.join(", ")}` : "ready: each hub that left one of these is closed");
  return Math.max(0, ...codes, unread.length ? 2 : 0);
}

function main(root, slug, wants) {
  let names = [];
  try { names = fs.readdirSync(root).sort(); }
  catch (e) { if (e.code !== "ENOENT") { say(`cannot read: ${root}: ${e.code || e.message}`); return 2; } }
  const all = names.map(name => documentOf(path.join(root, name))).filter(Boolean), mine = all.filter(d => d.data && d.data.begin.slug === slug), unread = all.filter(d => d.why);
  if (mine.length > 1) { say(`several: ${mine.length} hand-over documents name ${slug}: ${mine.map(d => d.dir).join(", ")}`); return 1; }
  if (!mine.length) {
    for (const d of unread) say(`cannot read: ${path.join(d.dir, "handover.json")}: ${d.why}`);
    if (!unread.length) say(`none: no hand-over document in ${root} names ${slug}`);
    return unread.length ? 2 : 0;
  }
  return one(mine[0], slug, wants);
}

const [root, slug, ...flags] = process.argv.slice(2), wants = flags.at(-1) === "--take" && !!flags.pop(), [flag, project] = flags;
if (!root || !slug || slug.startsWith("-") || flags.length && !(flag === "--project" && flags.length === 2 && project)) {
  console.error("usage: node takeover.cjs <hub root> <slug> [--project <project file>] [--take]");
  process.exitCode = 2;
} else {
  process.exitCode = project ? ofProject(path.resolve(root), slug, path.resolve(project), wants) : main(path.resolve(root), slug, wants);
  console.log(out.join("\n"));
}
