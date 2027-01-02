#!/usr/bin/env node
"use strict";
// Stands beside the copies of this skill as checkturn.cjs (hubcopy.cjs: turnLine), and is what a worker's line for a full check names:
//   node "<the folder of the copies>/checkturn.cjs" "<hub>"; <the full check>
// Below high a worker runs that line without a prompt, so it names no version and never changes: this finds the copy the hub runs from now, and takes the
// turn with the checkturn.cjs of that copy. It reads the hub's state.js, which lies where workers write, as text, and loads a script only when it
// lies in a copy beside this file, with no link on the way, and is the very file that copy was made with. Else the check runs without a turn. Exit 0.
// Two versions of Vera put this file in the same place, so its text stays as it is: one that has to change gets another name, and workers another line.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const PLACE = fs.realpathSync(__dirname), COPY = /^\d+\.\d+\.\d+(-[0-9a-f]{8})?$/;
function load(name, script) {
  const file = path.join(PLACE, name, "hub", "scripts", script);
  if (!COPY.test(name) || fs.realpathSync(file) !== file) throw Error(`${file} is no script of a copy`);
  const { files } = JSON.parse(fs.readFileSync(path.join(PLACE, name, "origin.json"), "utf8"));
  if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== files[`scripts/${script}`]) throw Error(`${file} changed since the copy was made`);
  return require(file);
}
try {
  const text = fs.readFileSync(path.join(process.argv[2], "state.js"), "utf8");
  let reader, why = Error("there is no copy of Vera");
  for (const name of fs.readdirSync(PLACE).filter(n => COPY.test(n))) try { reader = reader || load(name, "statefile.cjs"); } catch (e) { why = e; }
  if (!reader) throw why;
  const { skill } = reader.topFields(text, ["skill"]), copy = path.dirname(String(skill));
  if (fs.realpathSync(path.dirname(copy)) !== PLACE || path.basename(skill) !== "hub") throw Error("state.js names no copy of Vera");
  load(path.basename(copy), "checkturn.cjs").turn();
} catch (e) { process.stderr.write(`turn: ${String(e.message).replace(/\s*\n\s*/g, " ")}; the check runs without a turn\n`); }
