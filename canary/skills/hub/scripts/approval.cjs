#!/usr/bin/env node
"use strict";
// Shows the developer one text to approve in Plannotator, and reads their decision (references/approvals.md): the scope and
// the stages of a project, the work plan, a walkthrough, or a merge, when they chose Plannotator for their approvals. The
// hub writes the text first, as <hub>/approvals/<key>.md. A key names what the approval is of, so the decision about an
// earlier walkthrough round or head never answers a later one: STAGES, PLAN, WALK-<item id>-w<n>, MERGE-<item id>-<head>,
// or MERGE-ALL-<head>-<head>... for one message that lists several items, where <head> is at least the first 7 characters
// of the commit. Nothing else has to be in <hub>: the stages are confirmed before there is a hub. Installs nothing.
//   node <this skill's folder>/scripts/approval.cjs start <hub> <key> [--title <text>] [--run <runId>]
//   node <this skill's folder>/scripts/approval.cjs read <hub> <key>
//   node <this skill's folder>/scripts/approval.cjs void <hub> <key>
//   node <this skill's folder>/scripts/approval.cjs stop <hub> [<key> | <item id>]
// start opens the page detached and prints one line: "open: <url> (round <n>)", the same line again while that page shows
// the same text; "decided: ..." when that page already has a decision; "skipped: ..." without Plannotator; "failed: ..."
// and exit 1. read prints "decision: approved|annotated|dismissed (round <n>...)", with "feedback:" and the developer's
// words when there are any; "decision: pending ..." while the page is open; "decision: none ..." when it ended without
// one, or when its decision was read before and the file was rewritten since; or "decision: changed ..." when the file no
// longer holds the text the page opened with, which approves nothing. void sets the decision of that key aside, when the
// developer took it back in the chat, and ends its page: read then prints "decision: none ..." until start shows the text
// again. stop ends the page of that key; with an item id,
// that item's pages and one that lists several items; without either, every open page of the hub: one line for each. A
// usage error prints "refused: ...", exit 2.
// With --run, a decision in the page, or a page the developer closed, sends the Orca run a message, which wakes the hub.
// A page the hub ended, and a decision it has read already, send none.
//   VERA_APPROVAL_WAIT_MS: how long start waits for the address, 10000 by default; VERA_APPROVAL_GRACE_MS: how long read
//   waits for a decision on its way from a page that is still open, 4000 by default (tests).
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const filereview = require("./filereview.cjs");
const pn = require("./plannotator.cjs");

const ms = (name, byDefault) => Math.min(Math.max(Number(process.env[name]) || byDefault, 100), 60000);

function refuse(msg) {
  console.log(`refused: ${msg}`);
  process.exit(2);
}

const KEY = /^(?:STAGES|PLAN|WALK-([A-Za-z0-9_-]+)-w\d+|(MERGE-ALL)(?:-[0-9a-f]{7,40})+|MERGE-([A-Za-z0-9_-]+)-[0-9a-f]{7,40})$/;
const itemOf = key => { const m = KEY.exec(key) || []; return m[1] || m[2] || m[3] || key; };

const reviewOf = (hub, key) => filereview({
  hub, file: path.join(hub, "approvals", `${key}.md`), dir: path.join(hub, "approvals", key), what: "approval",
  inChat: "ask for the approval in the chat", sameText: true, waitMs: ms("VERA_APPROVAL_WAIT_MS", 10000), graceMs: ms("VERA_APPROVAL_GRACE_MS", 4000),
});

// Runs detached beside an open page until the developer decides, closes it, or it ends, then wakes the hub. It leaves
// without a word once the round is no longer the open one: the hub read the decision, or ended the page.
async function watch(hub, key, round, pid, run) {
  const r = reviewOf(hub, key);
  const ours = () => { const o = r.readOpen(); return !!o && o.round === round; };
  while (ours() && !r.decisionOf(round) && pn.alive(pid)) await pn.sleep(500);
  // A page that ends may still have its decision on the way, and one the hub ended is no longer the open round in a moment.
  if (!r.theirs(r.decisionOf(round))) await pn.sleep(1000);
  if (!ours()) return;
  await pn.wake(run, `${itemOf(key)}: approval decided (${key})`, `The developer decided in the page, or closed it. Run approval.cjs read for ${key}, and write the decision into state.js before anything it sets off. The hub's own script sent this, not a worker: it needs no reply.`, ours);
}

async function start(hub, key, opt) {
  const r = reviewOf(hub, key);
  const { out, code, opened } = await r.start(opt.title);
  if (opened && opt.run) {
    const log = fs.openSync(r.logOf(opened.round), "a");
    spawn(process.execPath, [__filename, "watch", hub, key, String(opened.round), String(opened.pid), opt.run], { cwd: hub, detached: true, stdio: ["ignore", log, log] }).unref();
    fs.closeSync(log);
  }
  return { out, code };
}

// Every open page, or those of one item: an approval that lists several items may list it too.
async function stopSome(hub, item) {
  let keys = [];
  try { keys = fs.readdirSync(path.join(hub, "approvals")).filter(k => fs.existsSync(path.join(hub, "approvals", k, "open.json"))).sort(); } catch { /* no folder yet */ }
  const said = [];
  for (const key of keys.filter(k => !item || itemOf(k) === item || itemOf(k) === "MERGE-ALL")) said.push(`${key}: ${(await reviewOf(hub, key).stop()).out}`);
  return { out: said.join("\n") || `nothing open: no approval page${item ? ` of ${item}` : ""} is open`, code: 0 };
}

const USAGE = "usage: node approval.cjs start <hub> <key> [--title <text>] [--run <runId>] | read <hub> <key> | void <hub> <key> | stop <hub> [<key> | <item id>]; <key>: STAGES, PLAN, WALK-<item id>-w<n>, MERGE-<item id>-<head>, or MERGE-ALL-<head>-<head>...";
async function main([cmd, hubArg, key, ...rest]) {
  if (!["start", "read", "void", "stop"].includes(cmd) || !hubArg || (cmd === "stop" ? key && !/^[A-Za-z0-9_-]+$/.test(key) : !KEY.test(key || ""))) refuse(USAGE);
  const opt = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (cmd !== "start" || !["--title", "--run"].includes(rest[i]) || !rest[i + 1]) refuse(USAGE);
    opt[rest[i].slice(2)] = rest[i + 1];
  }
  const hub = path.resolve(hubArg);
  if (cmd === "stop" && !KEY.test(key || "")) return stopSome(hub, key);
  if (cmd !== "start") return reviewOf(hub, key)[cmd === "void" ? "drop" : cmd]();
  if (!fs.existsSync(path.join(hub, "approvals", `${key}.md`))) refuse(`no approvals/${key}.md in ${hub}`);
  return start(hub, key, opt);
}

if (process.argv[2] === "watch") {
  const [hub, key, round, pid, run] = process.argv.slice(3);
  watch(hub, key, Number(round), Number(pid), run).catch(e => { console.error(e.message); process.exit(1); });
} else {
  process.stdout.on("error", () => process.exit(0));
  main(process.argv.slice(2)).then(
    ({ out, code }) => process.stdout.write(out + "\n", () => process.exit(code)),
    e => process.stdout.write(`failed: ${e.message}\n`, () => process.exit(1)),
  );
}
