#!/usr/bin/env node
"use strict";
// Finds the document a closing hub handed over for a new session, and takes it for that session (handover.md, "Taking over from a closed hub").
//   node <this skill's folder>/scripts/takeover.cjs <hub root> <slug> [--from <folder name>] [--take]
// <hub root> holds the hub folders. <slug> is the name the session was started with, so of the hub that takes over. It looks for that name as
// `begin.slug` in the handover.json of each folder (handover.cjs writes it). A stage's document names no slug while another stage follows, so no slug
// finds it: --from names its folder in place of the search, and <slug> stays the one that takes.
// Without --take it writes nothing. With it, it writes <folder>/handover.taken, { at, slug, id }, and no other file, for one session only.
//   found: <folder>                         it is there, and nobody took it
//   took: <folder>                          this run took it
//   taken: <folder>: at <time> by <slug>    a session took it before
//   id: <8 hexadecimal characters>, or none    after took and taken: random, so it marks an issue of this hand-over and says nothing of the machine
//   holds: <n> to do, <n> put off, <n> not answered, <n> done      last, after each of these three. What was decided against is not counted
//   none: <what>                            no document names the slug, or none is in that folder
//   several: <n> <what>: <folder>, ...      more than one names it, and none is taken
//   cannot read: <file>: <why>              no document that can be read names it, so this one may
//   cannot take: <folder>: <why>            nothing was taken
// Exit 0: found, took or none. Exit 1: taken or several. Exit 2: cannot, or the usage on stderr.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { writeTemp } = require("./statefile.cjs");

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

// Who took it, { by, id }: what the lines say of it, or null while nobody did. A mark that cannot be read is one all the same.
function takenBy(dir) {
  try {
    const { at, slug, id } = JSON.parse(fs.readFileSync(path.join(dir, "handover.taken"), "utf8"));
    return { by: [at, slug].every(v => typeof v === "string") ? `at ${at} by ${slug}` : MUTE, id: /^[0-9a-f]{8}$/.test(id) ? id : "none" };
  } catch (e) { return e.code === "ENOENT" ? null : { by: MUTE, id: "none" }; }
}

// The mark gets its name with its content in it, and only where the name is free: one run alone takes the document, and none reads half a mark. It returns the id, or "".
function take(dir, slug) {
  const file = path.join(dir, "handover.taken"), id = crypto.randomBytes(4).toString("hex"), now = new Date(), at = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace("T", " "), temps = [];
  try { fs.linkSync(writeTemp(file, JSON.stringify({ at, slug, id }) + "\n", temps), file); return id; }
  catch (e) { if (e.code === "EEXIST") return ""; throw e; }
  finally { for (const tmp of temps) fs.rmSync(tmp, { force: true }); }
}

function main(root, slug, from, wants) {
  let names = [];
  try { names = fs.readdirSync(root).sort(); }
  catch (e) { if (e.code !== "ENOENT") { say(`cannot read: ${root}: ${e.code || e.message}`); return 2; } }
  const all = (from ? [from] : names).map(name => documentOf(path.join(root, name))).filter(Boolean), mine = all.filter(d => d.data && (from || d.data.begin.slug === slug)), unread = all.filter(d => d.why);
  if (mine.length > 1) { say(`several: ${mine.length} hand-over documents name ${slug}: ${mine.map(d => d.dir).join(", ")}`); return 1; }
  if (!mine.length) {
    for (const d of unread) say(`cannot read: ${path.join(d.dir, "handover.json")}: ${d.why}`);
    if (!unread.length) say(from ? `none: no hand-over document in ${path.join(root, from)}` : `none: no hand-over document in ${root} names ${slug}`);
    return unread.length ? 2 : 0;
  }
  const [{ dir, data }] = mine;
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

const [root, slug, ...flags] = process.argv.slice(2), wants = flags.at(-1) === "--take" && !!flags.pop(), [flag, from] = flags;
if (!root || !slug || slug.startsWith("-") || flags.length && !(flag === "--from" && flags.length === 2 && from && from !== ".." && from === path.basename(from))) {
  console.error("usage: node takeover.cjs <hub root> <slug> [--from <folder name>] [--take]");
  process.exitCode = 2;
} else {
  process.exitCode = main(path.resolve(root), slug, from, wants);
  console.log(out.join("\n"));
}
