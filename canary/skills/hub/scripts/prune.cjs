#!/usr/bin/env node
"use strict";
// Says what a hub folder holds besides the record of its run, and deletes of it what the developer named, for the last
// step of "Closing the hub" (references/cleanup.md) and for a developer who runs it by hand on a closed hub.
//   node <this skill's folder>/scripts/prune.cjs <hub>                      lists, and writes nothing
//   node <this skill's folder>/scripts/prune.cjs <hub> --delete <name>...   deletes the candidates named
// The record is every entry the hub folder table of SKILL.md names (RECORD below) and every other entry a script or a
// step of the skill writes there (ALSO; tests/prune.test.cjs holds both against their sources), and everything named
// *.patch or *.bundle, wherever it lies: a leftover patch is in no pull request, and the bundle of a parked item is its
// only copy. Names are compared as a file system that ignores case compares them. A candidate is any other entry of the
// hub folder, and any other entry of handoff/, with 1 MB or more that a deletion would free, unless an entry of the
// record is a link into it. The script cannot know what a candidate is: a hub folder is in no git history, so only the
// developer's answer deletes one.
//   candidate: <name>: <n> MB in <n> files[; <n> patches and bundles in it stay][; holds a git repo]   largest first
//   total: <n> candidates, <n> MB of the folder's <n> MB
//   ok: <why there is nothing to ask>                                                no candidate
//   deleted: <name>: <n> MB in <n> files[; <n> patches and bundles in it stay]    only when a file was deleted
//   left: <path> (<why>)              a file of a named candidate that is still there
//   refused: <why>                    nothing was deleted: the hub is not closed, or a name is no candidate of this run
//   cannot check: <why>               the folder is no hub folder, or cannot be read
// --delete works only where state.js says closed: true both ways: in the text, read with statefile.cjs's topFields as
// findhub.cjs reads it, and as data when the file is run as the page runs it. Another session may be running an open
// hub. It deletes no entry of the record and no patch or bundle inside a candidate, follows no link (a link is removed,
// what it points to stays), and never removes the hub folder. A name is one a `candidate:` line printed; one that
// differs from it only in its Unicode form or its kind of space is taken for it when no other candidate reads the same.
// Exit 0: it answered, or deleted every name. Exit 1: refused:, or a left: line. Exit 2: the usage, or cannot check:.
const fs = require("node:fs");
const path = require("node:path");
const { run, topFields, skip } = require("./statefile.cjs");

const RECORD = [
  "dashboard.html", "sync.cjs", "walkthrough.html", "doc.html", "walkcheck.cjs", "diffhash.cjs", "highlight.min.js",
  "code-review", "spec.md", "spec-review", "approvals", "ready.md", "taken.md", "state.js", "log.md", "archive.js",
  "state.good.js", "state.good.1.js", "state.good.2.js", "starts.json", "report.md", "report.json", "live.js", "sync.pid", "sync.log",
  "sync.port", "wakes.json", "md", "protocol.md", "specs", "walkthroughs", "reviews", "handoff",
];
// What the sync, another script or a step writes into the hub folder beside the table's entries.
const ALSO = ["answers", "decisions", "talks", "walk-feedback", "reading.js", "wait.pid", "starts.lock", "protocol.new.md", "closing.html", "handover.json", "handover.md", "handover.taken"];
const MB = 1024 * 1024;
ALSO.push("start-page.html", "start-page.json", "start-page.js", "start-page.pid", "start-page.owner", "start-page.own.json", "start-page.facts.json", "start-page.chat.json", "start-page.note.json", "start-page.issues.json"); // pages.cjs: the start page; startserve.cjs: what the start page asked, what it reads, and its server, which takes its pid away; startsteps.cjs: what the questions were made of, what they become when the terminal asks, and the texts of the issues it files
const WORK = /\.(patch|bundle)$/i;
// A name as a file system that ignores case and Unicode form holds it.
const key = name => name.normalize("NFC").toLowerCase();
ALSO.push("move.json", "move.read", "moved.json"); // move.cjs: a change-over to a newer version
const KEPT = new Set([...RECORD, ...ALSO].map(key));

if (require.main !== module) { module.exports = { RECORD, ALSO }; return; }

const args = process.argv.slice(2);
const at = args.indexOf("--delete");
const names = at < 0 ? null : args.slice(at + 1);
const rest = at < 0 ? args : args.slice(0, at);
if (rest.length !== 1 || !rest[0] || rest[0].startsWith("--") || (names && !names.length)) {
  console.error("usage: node prune.cjs <hub> [--delete <name>...]");
  process.exit(2);
}
const hub = path.resolve(rest[0]);

// A path on one line: a control character in a name is written as its escape.
const show = p => p.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
// A name as someone who read it on a line may type it: one Unicode form, and a plain space for every kind of space.
const typed = name => name.normalize("NFC").replace(/\s/gu, " ");
const out = [];
function finish(code) {
  process.stdout.on("error", () => process.exit(code)); // a reader that went away
  process.stdout.write(out.join("\n") + "\n", () => process.exit(code));
}
const why = e => e.code || e.message;
const mb = bytes => Math.round(bytes / MB);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// What one entry holds, links not followed: the bytes and the files a deletion would remove, the patches and bundles
// that would stay (a folder of that name stays whole), and whether a git repo is in it. A folder that cannot be listed
// throws: a candidate is never measured in part.
function measure(file, m = { bytes: 0, files: 0, kept: 0, keptBytes: 0, repo: false }, kept = false) {
  const st = fs.lstatSync(file), work = kept || WORK.test(path.basename(file));
  if (work && !kept) m.kept++;
  if (path.basename(file) === ".git") m.repo = true;
  if (st.isDirectory()) { for (const name of fs.readdirSync(file)) measure(path.join(file, name), m, work); return m; }
  if (work) m.keptBytes += st.size; else { m.bytes += st.size; m.files++; }
  return m;
}

// Whether state.js says closed: true, in its text and when it is run, or why it cannot be read as data.
const HEAD = /window\.HUB_STATE\s*=\s*\{/y;
function closedOf(file) {
  let src;
  try {
    if (!fs.lstatSync(file).isFile()) return { why: "it is not a file" };
    src = fs.readFileSync(file, "utf8").replace(/^\ufeff/, "");
  } catch (e) { return { why: `it cannot be read (${why(e)})` }; }
  HEAD.lastIndex = Math.max(skip(src, 0), 0);
  if (!HEAD.test(src)) return { why: "it does not start with `window.HUB_STATE = {`" };
  let state;
  try { state = run(src, { exact: true }).HUB_STATE; } catch (e) { return { why: e.message }; }
  return { closed: topFields(src, ["closed"]).closed === true && Boolean(state) && state.closed === true };
}

// Every entry besides the record, measured, and the bytes of the whole folder.
function read() {
  const found = [], links = [];
  let all = 0;
  const add = file => { const m = measure(file); all += m.bytes + m.keptBytes; return m; };
  for (const name of fs.readdirSync(hub).sort()) {
    const file = path.join(hub, name), st = fs.lstatSync(file);
    if (key(name) === "handoff" && st.isDirectory()) {
      for (const inner of fs.readdirSync(file).sort()) found.push({ name: `${name}/${inner}`, file: path.join(file, inner), ...add(path.join(file, inner)) });
      continue;
    }
    const m = add(file);
    if (!KEPT.has(key(name))) found.push({ name, file, ...m });
    // An entry of the record that is a link: what it leads to is the record too. A link that leads nowhere holds nothing.
    else if (st.isSymbolicLink()) try { links.push(fs.realpathSync(file)); } catch {}
  }
  const inside = (dir, file) => file === dir || file.startsWith(dir + path.sep);
  const holdsRecord = c => { let real; try { real = fs.realpathSync(c.file); } catch { return false; } return links.some(l => inside(real, l) || inside(l, real)); };
  const candidates = found.filter(c => c.bytes >= MB && !holdsRecord(c)).sort((a, b) => b.bytes - a.bytes || (a.name < b.name ? -1 : 1));
  return { candidates, all };
}
const line = (word, c, bytes = c.bytes, files = c.files) =>
  `${word}: ${show(c.name)}: ${mb(bytes)} MB in ${count(files, "file", "files")}${c.kept ? `; ${count(c.kept, "patch or bundle in it stays", "patches and bundles in it stay")}` : ""}${word === "candidate" && c.repo ? "; holds a git repo" : ""}`;

// Removes what `file` holds but its patches and bundles, and each folder that is empty then, and counts it in `done`.
function remove(file, done) {
  const left = e => { out.push(`left: ${show(file)} (${why(e)})`); done.left++; };
  if (WORK.test(path.basename(file))) return;
  let st;
  try { st = fs.lstatSync(file); } catch (e) { if (e.code !== "ENOENT") left(e); return; }
  if (!st.isDirectory()) { try { fs.unlinkSync(file); done.bytes += st.size; done.files++; } catch (e) { left(e); } return; }
  let inner;
  try { inner = fs.readdirSync(file); } catch (e) { return left(e); }
  for (const name of inner) remove(path.join(file, name), done);
  // A folder that still holds a patch or a bundle stays, with the folders above it.
  try { fs.rmdirSync(file); } catch (e) { if (!["ENOTEMPTY", "EEXIST"].includes(e.code)) left(e); }
}

let state;
try {
  if (!fs.statSync(hub).isDirectory()) throw new Error("it is not a folder");
  fs.lstatSync(path.join(hub, "state.js"));
  state = closedOf(path.join(hub, "state.js"));
} catch (e) {
  out.push(e.code === "ENOENT" && fs.existsSync(hub)
    ? `cannot check: ${show(hub)} holds no state.js: give the folder of one hub, not the folder that holds the hub folders`
    : `cannot check: ${show(hub)} cannot be read (${why(e)})`);
  return finish(2);
}
let found;
try { found = read(); }
catch (e) { out.push(`cannot check: ${show(e.path || hub)} cannot be read (${why(e)}): nothing was measured, and nothing was deleted`); return finish(2); }
const { candidates, all } = found;

if (!names) {
  if (!candidates.length) out.push(`ok: nothing of 1 MB or more besides the record in ${show(hub)} (${mb(all)} MB)`);
  else {
    for (const c of candidates) out.push(line("candidate", c));
    out.push(`total: ${count(candidates.length, "candidate", "candidates")}, ${mb(candidates.reduce((n, c) => n + c.bytes, 0))} MB of the folder's ${mb(all)} MB`);
  }
  return finish(0);
}

if (state.why) { out.push(`refused: nothing was deleted: ${show(path.join(hub, "state.js"))} cannot be read as data (${state.why})`); return finish(1); }
if (!state.closed) { out.push(`refused: nothing was deleted: the hub of ${show(hub)} is not closed, and a session may be running it. Close it first (cleanup.md, "Closing the hub")`); return finish(1); }
// The candidate a name stands for: the one printed that way, or the only one that reads that way.
function named(n) {
  const exact = candidates.filter(c => show(c.name) === n);
  if (exact.length === 1) return exact[0];
  const alike = candidates.filter(c => typed(show(c.name)) === typed(n));
  return !exact.length && alike.length === 1 ? alike[0] : null;
}
const wanted = [...new Set(names.map(n => n.replace(/\/+$/, "")))];
const unknown = wanted.filter(n => !named(n));
if (unknown.length) {
  for (const n of unknown) out.push(`refused: nothing was deleted: ${show(n)} is not the name of one candidate of ${show(hub)}: give the names as the run without --delete prints them`);
  return finish(1);
}
const chosen = new Set(wanted.map(named));
let left = 0;
for (const c of candidates.filter(c => chosen.has(c))) {
  const done = { bytes: 0, files: 0, left: 0 };
  remove(c.file, done);
  // What was written into it meanwhile, or could not be told from a patch that stays.
  let after = null;
  try { after = measure(c.file); } catch (e) { if (e.code !== "ENOENT" && !done.left) { out.push(`left: ${show(c.file)} (${why(e)})`); done.left++; } }
  if (after && after.files && !done.left) { out.push(`left: ${show(c.file)} (${count(after.files, "file is", "files are")} still in it)`); done.left++; }
  left += done.left;
  if (done.files) out.push(line("deleted", c, done.bytes, done.files));
}
finish(left ? 1 : 0);
