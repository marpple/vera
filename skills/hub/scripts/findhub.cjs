#!/usr/bin/env node
"use strict";
// Finds the hubs of one hub root, for "Find the hub" (SKILL.md, "Start or resume"), in place of a shell glob: in zsh a
// glob that matches nothing fails the whole command, and a hub root holds nothing before a repo's first hub.
//   node <this skill's folder>/scripts/findhub.cjs <hub root>
// <hub root> is the folder that holds the hub folders and the project files (SKILL.md, "Hub folder"), not a hub folder.
// One line per finding, each with an absolute path, in this order, by name inside a kind:
//   open: <folder>            its state.js does not say closed: true
//   saved: <folder>           no state.js, and a state.good.js that does not say closed: true
//   prepared: <folder>        a spec.md and neither file: a hub that was prepared and has not started
//   unreadable: <file>: <why> a state.js, a state.good.js, a spec.md, or a project file that cannot be reached or read as
//                             data; its folder is neither open nor closed until someone reads the file
//   project: <file>           a *.project.md whose Status: is open
//   past-project: <file>      a *.project.md whose Status: is closed or dropped; its name is still taken
//   closed: <n>               how many folders hold a closed hub; they are not listed
//   none: <what>              no line above closed: was printed: nothing to resume or start
// A folder with none of the three files is not a hub folder and prints nothing.
// It runs no file: closed is read from the text with statefile.cjs's topFields, as the compaction hook reads it, and a
// closed the text does not give as plain true counts as not closed, so that the hub is offered and never hidden.
// It writes nothing.
// Exit 0: it answered, a root that does not exist or is empty included. Exit 2: the usage on stderr, or one line
// "cannot check: <reason>" when the root cannot be listed: that is no answer, and never "no hub".
const fs = require("node:fs");
const path = require("node:path");
const { topFields, skip } = require("./statefile.cjs");

const args = process.argv.slice(2);
if (args.length !== 1 || !args[0]) { console.error("usage: node findhub.cjs <hub root>"); process.exit(2); }
const root = path.resolve(args[0]);

// A path on one line: a control character in a name is written as its escape.
const show = p => p.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const out = [];
function finish(code) {
  process.stdout.on("error", () => process.exit(code)); // a reader that went away
  process.stdout.write(out.join("\n") + "\n", () => process.exit(code));
}

const cannotRead = e => `it cannot be read (${e.code || e.message})`;
// The text of a file, or why it cannot be read. Only a regular file is opened: reading a pipe would never return.
function textOf(file) {
  try {
    if (!fs.statSync(file).isFile()) return { why: "it is not a file" };
    return { text: fs.readFileSync(file, "utf8").replace(/^\ufeff/, "") };
  } catch (e) { return { why: cannotRead(e) }; }
}
const HEAD = /window\.HUB_STATE\s*=\s*\{/y;
// Whether the state file says closed: true, or why it cannot be read as data.
function closedOf(file) {
  const { text: src, why } = textOf(file);
  if (why) return { why };
  HEAD.lastIndex = Math.max(skip(src, 0), 0);
  if (!HEAD.test(src)) return { why: "it does not start with `window.HUB_STATE = {`" };
  return { closed: topFields(src, ["closed"]).closed === true };
}
// The status of a project file, from its first Status: line, or why it has none.
function statusOf(file) {
  const { text, why } = textOf(file);
  if (why) return { why };
  const m = text.match(/^Status:[ \t]*(.*?)[ \t]*\r?$/m);
  if (!m) return { why: "it has no `Status:` line" };
  if (!["open", "closed", "dropped"].includes(m[1])) return { why: "its `Status:` is not open, closed, or dropped" };
  return { status: m[1] };
}

let entries = [];
try { entries = fs.readdirSync(root, { withFileTypes: true }); }
catch (e) {
  if (e.code !== "ENOENT") { out.push(`cannot check: ${show(root)} cannot be listed (${e.code || e.message}): tell the developer, and do not take this for "no hub"`); return finish(2); }
}
const names = entries.map(e => e.name).sort();
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
// Whether the folder holds the entry: true, false, or the error that kept it from being reached (a folder without
// access may hold an open hub, so it is never taken for an empty one).
function has(dir, f) {
  try { fs.statSync(path.join(dir, f)); return true; }
  catch (e) { return e.code === "ENOENT" || e.code === "ENOTDIR" ? false : e; }
}

const found = { open: [], saved: [], prepared: [], unreadable: [], project: [], "past-project": [] };
let closed = 0;
for (const name of names) {
  const dir = path.join(root, name);
  if (!isDir(dir)) continue;
  const held = ["state.js", "state.good.js", "spec.md"].map(f => has(dir, f));
  const at = held.findIndex(h => h !== false);
  if (at < 0) continue;
  const file = path.join(dir, ["state.js", "state.good.js", "spec.md"][at]);
  if (held[at] !== true) { found.unreadable.push(`${file}: ${cannotRead(held[at])}`); continue; }
  if (at === 2) { found.prepared.push(dir); continue; }
  const copy = at === 1, r = closedOf(file);
  if (r.why) found.unreadable.push(`${file}: ${r.why}`);
  else if (r.closed) closed++;
  else found[copy ? "saved" : "open"].push(dir);
}
for (const name of names) {
  const file = path.join(root, name);
  if (!name.endsWith(".project.md") || isDir(file)) continue;
  const r = statusOf(file);
  if (r.why) found.unreadable.push(`${file}: ${r.why}`);
  else found[r.status === "open" ? "project" : "past-project"].push(file);
}

for (const [kind, list] of Object.entries(found)) for (const what of list) out.push(`${kind}: ${show(what)}`);
if (closed) out.push(`closed: ${closed}`);
if (!["open", "saved", "prepared", "unreadable", "project"].some(k => found[k].length)) out.push(`none: nothing to resume or start in ${show(root)}`);
finish(0);
