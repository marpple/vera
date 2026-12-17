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
// or "decision: none ..." when the page ended with no decision. stop ends an open page and prints "stopped: ...",
// "nothing open: ...", or "decided: ..." when a decision came first. A usage error prints "refused: ..." and exits 2.
//   VERA_SPEC_REVIEW_WAIT_MS: how long start waits for the address, 10000 by default; VERA_SPEC_REVIEW_GRACE_MS: how
//   long read waits for a decision on its way from a page that is still open, 4000 by default (tests).
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const pn = require("./plannotator.cjs");

const WAIT_MS = Math.min(Math.max(Number(process.env.VERA_SPEC_REVIEW_WAIT_MS) || 10000, 100), 60000);
const GRACE_MS = Math.min(Math.max(Number(process.env.VERA_SPEC_REVIEW_GRACE_MS) || 4000, 100), 60000);

function refuse(msg) {
  console.log(`refused: ${msg}`);
  process.exit(2);
}

const [cmd, hubArg, ...rest] = process.argv.slice(2);
const USAGE = "usage: node specreview.cjs start <hub> [--title <text>] | read <hub> | stop <hub>";
if (!["start", "read", "stop"].includes(cmd) || !hubArg) refuse(USAGE);
let title = null;
if (cmd === "start" && rest.length) {
  if (rest.length !== 2 || rest[0] !== "--title" || !rest[1]) refuse(USAGE);
  title = rest[1];
} else if (rest.length) refuse(USAGE);

const hub = path.resolve(hubArg);
const spec = path.join(hub, "spec.md");
const dir = path.join(hub, "spec-review");
const openFile = path.join(dir, "open.json");
const result = n => path.join(dir, `r${n}.json`);
const logOf = n => path.join(dir, `r${n}.log`);
const readyOf = n => path.join(dir, `r${n}.ready`);

const specHash = () => { try { return crypto.createHash("sha1").update(fs.readFileSync(spec)).digest("hex"); } catch { return null; } };
const real = f => { try { return fs.realpathSync(f); } catch { return f; } };

function readOpen() {
  try {
    const o = JSON.parse(fs.readFileSync(openFile, "utf8"));
    return Number.isInteger(o.pid) && Number.isInteger(o.round) ? o : null;
  } catch { return null; }
}

function decisionOf(n) {
  try {
    const d = JSON.parse(fs.readFileSync(result(n), "utf8"));
    return d && ["approved", "annotated", "dismissed"].includes(d.decision) ? d : null;
  } catch { return null; }
}

// A decision the developer made in the page. The page's own Close, and the exit this script asks for, record a plain
// "dismissed": after this script ends a page, only an approval, notes, or a closed tab came from the developer.
const theirs = d => d && !(d.decision === "dismissed" && !d.closedBy);

// Does the page at url show this hub's spec.md? Plannotator's annotate page names its file at /api/plan.
async function pageShowsSpec(url) {
  if (!url) return false;
  const r = await pn.ask(url, "/api/plan", "GET");
  if (!r || r.status !== 200) return false;
  try { return real(JSON.parse(r.body).filePath) === real(spec); } catch { return false; }
}

// An open round as plannotator.cjs knows it: its command line names this round's result file.
const session = o => ({ pid: o.pid, mark: result(o.round), url: o.url, shows: () => pageShowsSpec(o.url) });
const isOpen = o => pn.isOpen(session(o));
const end = o => pn.end(session(o));

function nextRound() {
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(/^r(\d+)\.(?:json|log|ready)$/);
      if (m) n = Math.max(n, Number(m[1]));
    }
  } catch { /* no folder yet */ }
  return n + 1;
}

const decidedLine = n => ({ out: `decided: round ${n} has a decision; run read`, code: 0 });

async function start() {
  if (!fs.existsSync(spec)) refuse(`no spec.md in ${hub}`);
  const bin = pn.find();
  if (!bin) return { out: "skipped: plannotator is not installed; confirm the spec in the chat", code: 0 };

  const open = readOpen();
  if (open) {
    if (decisionOf(open.round)) return decidedLine(open.round);
    if (await isOpen(open)) {
      if (open.spec === specHash()) return { out: `open: ${open.url} (round ${open.round})`, code: 0 };
      // spec.md changed since this page opened: end it and show the new text in the next round
      const ended = await end(open);
      if (theirs(decisionOf(open.round))) return decidedLine(open.round);
      if (!ended) return { out: `failed: round ${open.round}'s page shows an older spec.md and did not end when asked; it ends 30 s after its tab is closed`, code: 1 };
    }
    fs.rmSync(openFile, { force: true }); // its session ended without a decision, a reboot for one
  }

  fs.mkdirSync(dir, { recursive: true });
  const n = nextRound();
  const hash = specHash();
  const args = ["annotate", spec, "--gate", "--json", ...(title ? ["--title", title] : []), "--result-file", result(n)];
  const log = fs.openSync(logOf(n), "a");
  let child;
  try {
    child = spawn(bin, args, {
      cwd: hub, detached: true, stdio: ["ignore", log, log],
      // the hub opens the page itself, in a tab the developer sees
      env: { ...process.env, PLANNOTATOR_BROWSER: "none", PLANNOTATOR_READY_FILE: readyOf(n) },
    });
  } catch (e) {
    return { out: `failed: plannotator did not start: ${e.message}`, code: 1 };
  } finally {
    fs.closeSync(log);
  }
  const { url, why } = await pn.opened(child, readyOf(n), logOf(n), WAIT_MS);
  if (!url) return { out: `failed: ${why}`, code: 1 };
  fs.writeFileSync(openFile, JSON.stringify({ pid: child.pid, round: n, url, spec: hash }) + "\n");
  return { out: `open: ${url} (round ${n})`, code: 0 };
}

async function read() {
  const open = readOpen();
  const n = open ? open.round : nextRound() - 1;
  if (n < 1) return { out: `decision: none: no spec review was started in ${hub}`, code: 0 };
  let decided = decisionOf(n);
  // Plannotator writes the result file 1.5 s after the developer decides, and only just before it exits, so a page
  // that is still open, or one that has just ended, may hold a decision on its way: wait for it, a little past the
  // session's end.
  if (!decided && open) {
    const until = Date.now() + GRACE_MS;
    let endedAt = null;
    while (!decided && Date.now() < until) {
      if (endedAt === null && !await isOpen(open)) endedAt = Date.now();
      if (endedAt !== null && Date.now() - endedAt > 1000) break;
      await pn.sleep(100);
      decided = decisionOf(n);
    }
  }
  if (decided) {
    if (open) { await end(open); fs.rmSync(openFile, { force: true }); }
    const how = decided.closedBy === "tab" ? ", the page was closed" : "";
    const lines = [`decision: ${decided.decision} (round ${n}${how})`];
    const words = typeof decided.feedback === "string" ? decided.feedback.trim() : "";
    if (words) lines.push("feedback:", words);
    return { out: lines.join("\n"), code: 0 };
  }
  // A page still open is left open: the developer may be writing notes in it. stop ends it.
  if (open && await isOpen(open)) return { out: `decision: pending (round ${n}): the page is still open, with no decision yet`, code: 0 };
  fs.rmSync(openFile, { force: true });
  return { out: `decision: none (round ${n}): the session ended without a decision. Its log ends: ${pn.tail(logOf(n))}`, code: 0 };
}

async function stop() {
  const open = readOpen();
  if (!open) return { out: "nothing open: no spec review page is open", code: 0 };
  // A decision that came first, or that arrives while the page is asked to end, is kept for read.
  if (decisionOf(open.round)) return decidedLine(open.round);
  const ended = await end(open);
  if (theirs(decisionOf(open.round))) return decidedLine(open.round);
  const still = !ended && await isOpen(open);
  fs.rmSync(openFile, { force: true });
  if (ended) return { out: `stopped: round ${open.round}`, code: 0 };
  if (still) return { out: `nothing open: round ${open.round} is still open and did not end when asked; it ends 30 s after its tab is closed`, code: 0 };
  return { out: `nothing open: round ${open.round} had already ended`, code: 0 };
}

process.stdout.on("error", () => process.exit(0));
({ start, read, stop })[cmd]().then(
  ({ out, code }) => process.stdout.write(out + "\n", () => process.exit(code)),
  e => process.stdout.write(`failed: ${e.message}\n`, () => process.exit(1)),
);
