#!/usr/bin/env node
"use strict";
// Moves the log lines after the 30th out of a hub's state.js into log.md in the same folder, so state.js stays small.
// Only the tail of the `log` array leaves state.js: every other byte of the file stays as the hub wrote it.
//   node <this skill's folder>/scripts/trimlog.cjs <hub folder>
// Exit 0: "ok: moved <n> log lines to log.md, kept 30", or "ok: nothing to move, <k> log lines".
// Exit 2: "refused: <reason>". Every refusal leaves state.js as it was and removes its own temp files.
// The refusal "state.js changed while the script ran" comes after log.md was replaced: log.md then holds the moved lines,
// and the next run adds them again (a duplicate, never a loss).
// The writes go in this order: the new state.js text to a temp file, log.md replaced (the moved lines go on top of it),
// state.js read again and compared with what the run started from, then the temp file renamed over state.js.
// Only a rename is left after log.md changed. A run interrupted after log.md was replaced leaves the moved lines in both
// files, and the next run writes them to log.md a second time: a duplicate, never a loss.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { run, scan, skip, writeTemp, rename } = require("./statefile.cjs");

const KEEP = 30;

const tmps = [];
const refuse = why => {
  for (const t of tmps) { try { fs.rmSync(t, { force: true }); } catch {} }
  console.log(`refused: ${why}`);
  process.exit(2);
};
const args = process.argv.slice(2);
if (args.length !== 1) refuse("usage: trimlog.cjs <hub folder>");
require("./hubcopy.cjs").guard(args[0], true);
const statePath = path.join(args[0], "state.js");
const mdPath = path.join(args[0], "log.md");

function read(file, missing) {
  try { return fs.readFileSync(file, "utf8"); }
  catch (e) { return e.code === "ENOENT" && missing !== undefined ? missing : refuse(`${path.basename(file)} cannot be read (${e.code || e.message})`); }
}

// state.js runs the way the page runs it; the result is the plain copy statefile.cjs makes, so that comparing it does not
// depend on the realm.
function parse(src, label) {
  try { return run(src).HUB_STATE; }
  catch (e) { return refuse(e.step === "copy" ? `HUB_STATE cannot be copied as JSON (${e.message})` : `${label} does not run (${e.message})`); }
}

const OPEN = "{[(", CLOSE = "}])";
const LOG_KEY = /(?:log|"log"|'log')\s*:\s*\[/y;

// The index of the "[" of the top object's `log` array.
function findLog(src) {
  let depth = 0, open = -1;
  scan(src, 0, (i, c) => {
    if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c)) depth--;
    else if (depth === 1 && !/[\w$.]/.test(src[i - 1] || " ")) {
      LOG_KEY.lastIndex = i;
      const m = LOG_KEY.exec(src);
      if (m) { open = i + m[0].length - 1; return false; }
    }
  });
  return open;
}

// The index of the "]" that closes the array opened at `open`, and the commas between its elements.
function elements(src, open) {
  let depth = 0, close = -1;
  const commas = [];
  scan(src, open, (i, c) => {
    if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c)) { depth--; if (depth === 0) { close = i; return false; } }
    else if (c === "," && depth === 1) commas.push(i);
  });
  return { close, commas };
}

function main() {
  const buffer = (() => {
    try { return fs.readFileSync(statePath); }
    catch (e) { return refuse(`state.js cannot be read (${e.code || e.message})`); }
  })();
  const src = buffer.toString("utf8");
  if (!Buffer.from(src, "utf8").equals(buffer)) refuse("state.js is not valid UTF-8");
  const before = parse(src, "state.js");
  if (before === undefined) refuse("state.js sets no HUB_STATE");
  if (before === null || typeof before !== "object" || Array.isArray(before)) refuse("HUB_STATE is not an object");
  if (!Array.isArray(before.log)) refuse("HUB_STATE has no log array");
  if (before.log.length <= KEEP) {
    console.log(`ok: nothing to move, ${before.log.length} log lines`);
    process.exit(0);
  }

  const open = findLog(src);
  if (open < 0) refuse("cannot find the log array in the text of state.js");
  const { close, commas } = elements(src, open);
  if (close < 0 || commas.length < KEEP) refuse(`cannot find the end of log line ${KEEP}`);
  if (![",", "}"].includes(src[skip(src, close + 1)])) refuse("cannot read the end of the log as a plain list");

  // Cut from the comma after the 30th element up to the whitespace that precedes the closing "]".
  const cutFrom = commas[KEEP - 1];
  let cutTo = close;
  while (/\s/.test(src[cutTo - 1])) cutTo--;
  if (cutTo <= cutFrom) refuse(`cannot find the end of log line ${KEEP}`);
  const out = src.slice(0, cutFrom) + src.slice(cutTo);

  const after = parse(out, "the result");
  const moved = before.log.slice(KEEP);
  const restAfter = { ...after };
  delete restAfter.log;
  const keptLog = (after || {}).log;
  const restBefore = { ...before };
  delete restBefore.log;
  let same = false;
  try {
    assert.deepStrictEqual(keptLog, before.log.slice(0, KEEP));
    assert.deepStrictEqual(restAfter, restBefore);
    same = true;
  } catch {}
  if (!same) refuse("the result did not match");

  // state.js's text goes to its temp file first, so a state.js that cannot be written changes nothing; log.md is replaced
  // before the rename, so a run cut short leaves the lines in both files and loses none.
  const line = e => "- " + (typeof e === "string" ? e : JSON.stringify(e)).replace(/\r\n|\r|\n/g, " ");
  const text = moved.map(line).join("\n") + "\n";
  const old = read(mdPath, "");
  const stateTmp = writeTemp(statePath, Buffer.from(out, "utf8"), tmps);
  rename(writeTemp(mdPath, text + old, tmps), mdPath);
  let now;
  try { now = fs.readFileSync(statePath); } catch (e) { now = null; }
  if (!now || !now.equals(buffer)) refuse("state.js changed while the script ran");
  rename(stateTmp, statePath);
  console.log(`ok: moved ${moved.length} log lines to log.md, kept ${KEEP}`);
}

try { main(); }
catch (e) { refuse(e && e.step === "write" ? e.message : `unexpected (${e && e.message})`); }
