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
//   "skipped: ..."              plannotator is not on PATH
//   "failed: ..."               it did not start; the reason and the end of its log follow. Exits 1
// When spec.md changed since the open round's page started, start ends that page and opens the next round on the new text.
// read prints "decision: approved|annotated|dismissed (round <n>...)", then "feedback:" and the developer's words when
// there are any; "decision: pending (round <n>) ..." when the page is still open with no decision, which it leaves open;
// or "decision: none ..." when the page ended with no decision. stop ends an open page and prints "stopped: ...",
// "nothing open: ...", or "decided: ..." when a decision came first. A usage error prints "refused: ..." and exits 2.
//   VERA_SPEC_REVIEW_WAIT_MS: how long start waits for the address, 10000 by default; VERA_SPEC_REVIEW_GRACE_MS: how
//   long read waits for a decision on its way from a page that is still open, 4000 by default (tests).
const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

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

// The plannotator executable on PATH, or null.
function which(name) {
  for (const d of (process.env.PATH || "").split(path.delimiter)) {
    if (!d) continue;
    const f = path.join(d, name);
    try {
      if (fs.statSync(f).isFile()) { fs.accessSync(f, fs.constants.X_OK); return f; }
    } catch { /* not here */ }
  }
  return null;
}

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

function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }

const sleep = ms => new Promise(r => setTimeout(r, ms));

// One request to the page; resolves { status, body } once it answers, or null on an error or after 2 s. Plannotator
// prints a localhost address but may listen on 127.0.0.1 alone, and Node 18 can resolve localhost to ::1 first, so both
// loopback forms are tried. Only a local http page is ever asked: the one start opened.
async function ask(url, route, method) {
  let u;
  try { u = new URL(route, url); } catch { return null; }
  if (u.protocol !== "http:") return null;
  const hosts = u.hostname === "localhost" ? ["127.0.0.1", "[::1]"] : [u.hostname];
  for (const host of hosts) {
    const v = new URL(u.href);
    v.hostname = host;
    const got = await new Promise(resolve => {
      let req;
      const timer = setTimeout(() => { if (req) req.destroy(); resolve(null); }, 2000);
      const done = r => { clearTimeout(timer); resolve(r); };
      try {
        req = require("node:http").request(v, { method }, res => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", c => { if (body.length < 65536) body += c; });
          res.on("end", () => done({ status: res.statusCode, body }));
        });
        req.on("error", () => done(null));
        req.end();
      } catch { done(null); }
    });
    if (got) return got;
  }
  return null;
}

// Does the page at url show this hub's spec.md? Plannotator's annotate page names its file at /api/plan.
async function pageShowsSpec(url) {
  if (!url) return false;
  const r = await ask(url, "/api/plan", "GET");
  if (!r || r.status !== 200) return false;
  try { return real(JSON.parse(r.body).filePath) === real(spec); } catch { return false; }
}

// Is pid the Plannotator session of round n? "ours" when ps shows its command line naming plannotator and this round's
// result file; "other" when ps shows something else (after a reboot the pid can belong to another program); "gone".
// Without ps to ask (a sandbox can refuse it), "page" when the round's page still answers with this spec.md: it counts
// as open, but it is only asked to end through its page, never signalled.
async function whose(pid, n, url) {
  if (!alive(pid)) return "gone";
  const r = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8", timeout: 5000 });
  if (!r.error && r.status === 0) return r.stdout.includes("plannotator") && r.stdout.includes(result(n)) ? "ours" : "other";
  return (await pageShowsSpec(url)) ? "page" : "gone";
}
const isOpen = async o => ["ours", "page"].includes(await whose(o.pid, o.round, o.url));

// Signals the process group start made pid the leader of: SIGTERM, then SIGKILL if it is still there after 2 s.
async function signalGroup(pid, stillThere) {
  try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { return; } }
  for (let i = 0; i < 20 && await stillThere(); i++) await sleep(100);
  if (await stillThere()) { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } } }
}

// Ends the open round: first through the page itself (POST /api/exit, what its own Close does), so Plannotator shuts down
// as it does when the developer closes it, then, when that does not end it and ps shows it is this round's session, with
// a signal. True when it ended.
async function end(o) {
  const w = await whose(o.pid, o.round, o.url);
  if (w !== "ours" && w !== "page") return false;
  await ask(o.url, "/api/exit", "POST");
  for (let i = 0; i < 40 && await isOpen(o); i++) await sleep(100);
  if (!await isOpen(o)) return true;
  if (await whose(o.pid, o.round, o.url) !== "ours") return false;
  await signalGroup(o.pid, async () => await whose(o.pid, o.round, o.url) === "ours");
  return true;
}

function tail(file, lines = 5) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return "(no log)"; }
  const t = text.split("\n").map(l => l.trim()).filter(Boolean).slice(-lines).join(" | ");
  return t || "(empty log)";
}

// The page's address: from the ready file Plannotator writes when PLANNOTATOR_READY_FILE is set, or, from a version that
// has none, the line "Plannotator session ready: <url>" in its output.
function address(n) {
  try {
    const first = fs.readFileSync(readyOf(n), "utf8").split("\n").find(Boolean);
    const url = first && JSON.parse(first).url;
    if (typeof url === "string" && /^https?:\/\//.test(url)) return url;
  } catch { /* not written yet, or no ready file in this version */ }
  try {
    const m = fs.readFileSync(logOf(n), "utf8").match(/Plannotator session ready:\s*(https?:\/\/\S+)/);
    if (m) return m[1];
  } catch { /* no log yet */ }
  return null;
}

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
  const bin = which("plannotator");
  if (!bin) return { out: "skipped: plannotator is not on PATH; confirm the spec in the chat", code: 0 };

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
  let exited = null;
  child.on("exit", (code, signal) => { exited = signal || code; });
  child.on("error", e => { exited = e.message; });
  child.unref();

  const until = Date.now() + WAIT_MS;
  let url = null;
  while (Date.now() < until) {
    url = address(n);
    if (url || exited !== null) break;
    await sleep(100);
  }
  fs.rmSync(readyOf(n), { force: true });
  if (!url) {
    const why = exited === null ? `no address within ${WAIT_MS} ms` : `it exited (${exited})`;
    // still this command's own child, not yet reaped, so its pid is no one else's: no ps needed to end it
    if (exited === null) await signalGroup(child.pid, async () => exited === null);
    return { out: `failed: plannotator gave no page address: ${why}. Its log ends: ${tail(logOf(n))}`, code: 1 };
  }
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
      await sleep(100);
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
  return { out: `decision: none (round ${n}): the session ended without a decision. Its log ends: ${tail(logOf(n))}`, code: 0 };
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
