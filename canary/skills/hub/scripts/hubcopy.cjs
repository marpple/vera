"use strict";
// Where a hub reads from: `skill` in its state.js, a copy that owncopy.cjs made, and nothing else says it (references/own-copy.md). Loaded by the scripts
// of a compaction and a resume and by allow.cjs, never run.
//   inForce(hub)    { folder } of a hub that names no copy: the folder this runs in, as before. { folder, copy: true } once the copy is compared with the
//                   sums of its origin.json. { folder, lost }, the client's folder, for one that is missing, damaged or no copy: `lost` is what was named
//   guard(hub)      ends a script that is in another folder than that one before it does anything: two versions never change the files of one hub. It never
//                   does so for a hub without a copy, or one whose copy is gone. With `tell` the script says of a lost one, after its own lines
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
function guard(hub, tell) {
  const at = inForce(hub), script = path.basename(process.argv[1]);
  if (onDisk(at.folder) !== onDisk(SKILL)) {
    console.log(`wrong folder: ${at.lost ? lostLine(at) : `this hub runs from ${at.folder}, and this script is in ${SKILL}.`} Nothing was done. From now on that is this skill's folder: when its VERSION is not that of the text you hold, read its SKILL.md whole first. Run it there: ${["node", path.join(at.folder, "scripts", script), ...process.argv.slice(2)].map(word).join(" ")}`);
    process.exit(2);
  }
  if (tell && at.lost) process.on("exit", () => console.log(lostLine(at)));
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
module.exports = { inForce, lostLine, guard, turnLine, COPIED: Boolean(ORIGIN) };
