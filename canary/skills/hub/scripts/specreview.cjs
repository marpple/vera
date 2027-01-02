#!/usr/bin/env node
"use strict";
// Opens a hub's spec.md in Plannotator for the developer to approve or annotate, and reads their decision
// (references/start.md, step 3). Optional: Plannotator is not a prerequisite, and this installs nothing.
//   node <this skill's folder>/scripts/specreview.cjs start <hub> [--title <text>]
//   node <this skill's folder>/scripts/specreview.cjs read <hub>
//   node <this skill's folder>/scripts/specreview.cjs stop <hub>
// start runs `plannotator annotate <hub>/spec.md --gate --json --result-file <hub>/spec-review/r<n>.json` detached, so
// no runtime has to keep a command open or wake the session when the developer decides: the hub reads the result when
// the developer answers in the chat. It waits for the page's address and prints one line:
//   "open: <url> (round <n>)"   the page is up; the same line again while that round's page is open on the same spec.md
//   "decided: round <n> ..."    that round already has a decision: run read
//   "skipped: ..."              plannotator is not installed: neither on PATH nor in ~/.local/bin
//   "failed: ..."               it did not start; the reason and the end of its log follow. Exits 1
// When spec.md changed since the open round's page started, start ends that page and opens the next round on the new text.
// read prints "decision: approved|annotated|dismissed (round <n>...)", then "feedback:" and the developer's words when
// there are any; "decision: pending (round <n>) ..." when the page is still open with no decision, which it leaves open;
// or "decision: none ..." when the page ended with no decision. In place of approved it prints "decision: changed (round
// <n>): ..." when spec.md, at the first read of that approval, was not the text the page opened with, which
// spec-review/r<n>.md keeps: nothing is approved. A later read prints the same, whatever spec.md holds by then. stop ends
// an open page and prints "stopped: ...", "nothing open: ...", or "decided: ..." when a decision came first. A page whose hub
// is closed or gone is ended by its keeper, which start leaves behind it (pagewatch.cjs). A usage error
// prints "refused: ..." and exits 2.
//   VERA_SPEC_REVIEW_WAIT_MS: how long start waits for the address, 10000 by default; VERA_SPEC_REVIEW_GRACE_MS: how
//   long read waits for a decision on its way from a page that is still open, 4000 by default (tests).
const fs = require("node:fs");
const path = require("node:path");
const filereview = require("./filereview.cjs");

const ms = (name, byDefault) => Math.min(Math.max(Number(process.env[name]) || byDefault, 100), 60000);

function refuse(msg) {
  console.log(`refused: ${msg}`);
  process.exit(2);
}

const [cmd, hubArg, ...rest] = process.argv.slice(2), keeper = cmd === "watch";
const USAGE = "usage: node specreview.cjs start <hub> [--title <text>] | read <hub> | stop <hub>";
if (!keeper && !["start", "read", "stop"].includes(cmd) || !hubArg) refuse(USAGE);
let title = null;
if (cmd === "start" && rest.length) {
  if (rest.length !== 2 || rest[0] !== "--title" || !rest[1]) refuse(USAGE);
  title = rest[1];
} else if (rest.length && !keeper) refuse(USAGE);

const hub = path.resolve(hubArg);
const file = path.join(hub, "spec.md");
if (cmd === "start" && !fs.existsSync(file)) refuse(`no spec.md in ${hub}`);
const spec = filereview({
  hub, file, dir: path.join(hub, "spec-review"), what: "spec review", inChat: "confirm the spec in the chat", script: __filename,
  waitMs: ms("VERA_SPEC_REVIEW_WAIT_MS", 10000), graceMs: ms("VERA_SPEC_REVIEW_GRACE_MS", 4000),
});

process.stdout.on("error", () => process.exit(0));
if (keeper) spec.watch(rest.slice(1)).catch(e => { console.error(e.message); process.exit(1); });
else spec[cmd](title).then(
  ({ out, code }) => process.stdout.write(out + "\n", () => process.exit(code)),
  e => process.stdout.write(`failed: ${e.message}\n`, () => process.exit(1)),
);
