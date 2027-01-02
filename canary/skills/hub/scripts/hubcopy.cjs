"use strict";
// Where a hub reads from: `skill` in its state.js, a copy that owncopy.cjs made, and nothing else says it (references/own-copy.md). Loaded by the scripts
// of a compaction and a resume and by allow.cjs, never run.
//   inForce(hub)    { folder } of a hub that names no copy: the folder this runs in, as before. { folder, copy: true } once the copy is compared with the
//                   sums of its origin.json. { folder, lost }, the client's folder, for one that is missing, damaged or no copy: `lost` is what was named
//   guard(hub)      ends a script that is in another folder than that one before it does anything: two versions never change the files of one hub. It never
//                   does so for a hub without a copy, or one whose copy is gone. With `tell` the script says of a lost one, after its own lines
//   runUse(hub)     the command that gives this session the hub's Run, "" for none
//   moveLine(hub)   the sentence on a change-over that was cut off (move.cjs, its record move.json), "" for none. A session that resumes the hub does not
//                   hold the Run yet when it reads that, and move.cjs works for no other. A guarded script says it with `tell`, and does
//                   nothing at all in the middle of a swap, when the folder holds two versions
//   whose(text, hub)   whose a process is
//   turnLine(hub)   the first part of a worker's line for a full check (checkturn.cjs), "" for none, undefined for a hub that names no copy, but for one that
//                   asks in its copy: a start writes the protocol before `skill`. It names turnline.cjs, put beside the copies as checkturn.cjs, and so no version
const fs = require("node:fs");
const path = require("node:path");
const { PLACE, SKILL, LINE, NAME, ORIGIN, onDisk, real, isFolder, json, whole, client, nameOf, own, isLine, LINE_TEXT } = require("./owncopy.cjs");
const { topFields } = require("./statefile.cjs");

// state.js lies where workers write, so what it names counts only as one of the copies, and is named by the folder of the copies, never by a link to it.
function isCopy(skill) {
  const dir = path.join(PLACE, nameOf(skill)), hub = path.join(dir, "hub");
  return path.isAbsolute(skill) && NAME.test(nameOf(skill)) && real(path.dirname(path.dirname(skill))) === real(PLACE) && path.basename(skill) === "hub"
    && isFolder(dir) && isFolder(hub) && whole(hub, json(path.join(dir, "origin.json")).files);
}
function inForce(hub) {
  let skill;
  try { ({ skill } = topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["skill"])); } catch { /* no state.js yet */ }
  if (!skill || typeof skill !== "string") return { folder: SKILL };
  return isCopy(skill) ? { folder: path.join(PLACE, nameOf(skill), "hub"), copy: true } : { folder: (ORIGIN && client()) || SKILL, lost: skill.replace(/\s+/g, " ").slice(0, 300) };
}
const lostLine = ({ folder, lost }) => `This hub's own copy of Vera, ${lost}, is missing or damaged, so it runs from ${folder}. Leave \`skill\` as it is, tell the developer in one sentence, and ask nothing.`;

const word = text => /^[\w./:=@%+,-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
const lineOf = (folder, script, ...args) => ["node", path.join(folder, "scripts", script), ...args].map(word).join(" ");
function runUse(hub) {
  let runId;
  try { ({ runId } = topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["runId"])); } catch { /* none then */ }
  return /^[\w.-]{1,80}$/.test(String(runId)) ? `orca orchestration run-use --id ${runId}` : "";
}
function moveLine(hub, at = inForce(hub)) {
  const { step } = at.copy ? json(path.join(hub, "move.json")) : {};
  return ["copy", "read", "swap", "swapped", "stuck", "rest"].includes(step) ? `A change-over of this hub was cut off. If another session took this hub over from you, run nothing of this and leave this hub alone.${runUse(hub) && ` Only when the developer's last message asks you to resume this hub here, first run \`${runUse(hub)}\`.`} Before anything else, run this, it says how that goes on: ${lineOf(at.folder, "move.cjs", hub)}` : "";
}
// Whose a process is, by its whole command line as ps shows it: the Node program, then a file, then only arguments that are known here. Never by a word found
// in the line or by an end of it: an editor, a tail or an agent session can name the same file.
//   sync, start, stop   this hub's sync, and the commands that start and stop it      move   move.cjs of a copy, at work on this hub
//   sync?, move?        one of these, or not: its Node is gone, or an argument or a folder is not known. Nobody ends such a process
//   ""                  another program, another hub, or a command that ends no sync. --feedback can start one, but none while the swap is at work (move.json)
function whose(text, hub) {
  const same = (a, b) => path.isAbsolute(a) && onDisk(a) === onDisk(b), isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  if (/\/(sync|scripts\/move)\.cjs( |$)/.test(text)) for (let i = text.indexOf(" "); i > 0; i = text.indexOf(" ", i + 1)) { // a path can hold spaces
    const program = text.slice(0, i), rest = text.slice(i + 1), known = ["node", process.execPath].includes(program);
    if (!known && !(path.isAbsolute(program) && program.endsWith("/node"))) continue; // the disk is asked only for a word that can be a Node: a prompt in the line has thousands
    const sure = known || isFile(program);
    const [, file = "", arg = ""] = rest.match(/^(.*?\/sync\.cjs)(?: (.*))?$/) || [], [, script = "", folder] = rest.match(/^(.*?\/scripts\/move\.cjs) (.*?)( --(swap|done|drop|held|child)| --(to|read) [\w.+-]+)?$/) || [];
    if (same(file, path.join(hub, "sync.cjs"))) return /^--(answered|busy|feedback|once|update-|wait)/.test(arg) ? "" : sure && { "": "sync", "--start": "start", "--stop": "stop" }[arg] || "sync?";
    if (path.isAbsolute(script) && !same(folder, hub)) return path.isAbsolute(folder) && isFolder(folder) ? "" : "move?";
    if (path.isAbsolute(script)) return sure && (same(script, path.join(SKILL, "scripts/move.cjs")) || isCopy(path.dirname(path.dirname(script)))) ? "move" : "move?";
    if (sure) return "";
  }
  return "";
}
function guard(hub, tell) {
  const at = inForce(hub), script = path.basename(process.argv[1]), cut = script === "move.cjs" ? "" : moveLine(hub, at);
  if (onDisk(at.folder) !== onDisk(SKILL)) {
    console.log(`wrong folder: ${at.lost ? lostLine(at) : `this hub runs from ${at.folder}, and this script is in ${SKILL}.`} Nothing was done. From now on that is this skill's folder: when its VERSION is not that of the text you hold, read its SKILL.md whole first. Run it there: ${lineOf(at.folder, script, ...process.argv.slice(2))}`);
    process.exit(2);
  }
  if (cut && /^swap/.test(json(path.join(hub, "move.json")).step)) { console.log(`cut off: nothing was done. ${cut}`); process.exit(2); }
  if (tell && (at.lost || cut)) process.on("exit", () => console.log(cut || lostLine(at)));
}

function turnLine(hub) {
  const at = inForce(hub), line = `node "${LINE}" "${onDisk(hub)}"`;
  if (!at.copy && !at.lost && !ORIGIN) return undefined;
  if (!fs.lstatSync(LINE, { throwIfNoEntry: false })) try { // named as a hold of no copy, so that a start removes what a dead run left
    const tmp = own(".used", "line");
    fs.mkdirSync(PLACE, { recursive: true }), fs.writeFileSync(tmp, LINE_TEXT, { mode: 0o444 }), fs.renameSync(tmp, LINE);
  } catch { /* no line then */ }
  return isLine() && /^[\p{L}\p{M}\p{N}_ .\/@+=,%"-]+$/u.test(line) && line.split('"').length === 5 ? line : "";
}
module.exports = { inForce, isCopy, lostLine, runUse, moveLine, whose, lineOf, guard, turnLine, COPIED: Boolean(ORIGIN) };
