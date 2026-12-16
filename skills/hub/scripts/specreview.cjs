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
//   "open: <url> (round <n>)"   the page is up; the same line again when that round's page is still open
//   "decided: round <n> ..."    that round already has a decision: run read
//   "skipped: ..."              plannotator is not on PATH
//   "failed: ..."               it did not start; the reason and the end of its log follow. Exits 1
// read prints "decision: approved|annotated|dismissed (round <n>...)", then "feedback:" and the developer's words when
// there are any, or "decision: none ..." when the page gave no decision. It stops a page that is still open, so a round
// ends with read. stop ends an open page and prints "stopped: ..." or "nothing open: ...".
// A usage error prints "refused: ..." and exits 2.
//   VERA_SPEC_REVIEW_WAIT_MS: how long start waits for the address, 10000 by default; VERA_SPEC_REVIEW_GRACE_MS: how
//   long read waits for a decision on its way from a page that is still open, 4000 by default (tests).
const { spawn, spawnSync } = require("node:child_process");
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

function readOpen() {
  try {
    const o = JSON.parse(fs.readFileSync(openFile, "utf8"));
    return Number.isInteger(o.pid) && Number.isInteger(o.round) ? o : null;
  } catch { return null; }
}

function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }

// Is pid the Plannotator session of round n? "ours", "gone", "other" (after a reboot the pid can belong to another
// program: only the session's own command line names its result file), or "unknown" when there is no ps to ask (a
// sandbox can refuse it), as sync.cjs does: a live pid then counts as running, but nothing is ended.
function whose(pid, n) {
  if (!alive(pid)) return "gone";
  const r = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8", timeout: 5000 });
  if (r.error || r.status !== 0) return "unknown";
  return r.stdout.includes("plannotator") && r.stdout.includes(result(n)) ? "ours" : "other";
}
const isOurs = (pid, n) => whose(pid, n) === "ours";
const running = (pid, n) => ["ours", "unknown"].includes(whose(pid, n));

const sleep = ms => new Promise(r => setTimeout(r, ms));

// POSTs to url; true once any answer comes, false on an error or after 2 s.
function post(url) {
  return new Promise(resolve => {
    let req;
    const timer = setTimeout(() => { if (req) req.destroy(); resolve(false); }, 2000);
    const done = ok => { clearTimeout(timer); resolve(ok); };
    try {
      req = require("node:http").request(url, { method: "POST" }, res => { res.resume(); res.on("end", () => done(true)); });
      req.on("error", () => done(false));
      req.end();
    } catch { done(false); }
  });
}

// Asks the page to end the way its own Close does (POST <url>/api/exit). Plannotator prints a localhost address but
// may listen on 127.0.0.1 alone, and Node 18 can resolve localhost to ::1 first, so both loopback forms are tried.
async function askExit(url) {
  let u;
  try { u = new URL("/api/exit", url); } catch { return; }
  if (u.protocol !== "http:") return; // the page start opened is local http; never send this elsewhere
  const hosts = u.hostname === "localhost" ? ["127.0.0.1", "[::1]"] : [u.hostname];
  for (const host of hosts) {
    const v = new URL(u.href);
    v.hostname = host;
    if (await post(v)) return;
  }
}

// Ends round n's session: first through the page itself, so Plannotator shuts down as it does when the developer closes
// it, then, when that does not end it, the process group start made it the leader of. Only a session that ps shows to
// be this round's is signalled; without ps, a live pid is only asked through its page. True when it ended.
async function kill(pid, n, url) {
  const w = whose(pid, n);
  if (w !== "ours" && w !== "unknown") return false;
  if (url) {
    await askExit(url);
    for (let i = 0; i < 40 && alive(pid); i++) await sleep(100);
    if (!alive(pid)) return true;
  }
  if (!isOurs(pid, n)) return false;
  try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { return false; } }
  for (let i = 0; i < 20 && isOurs(pid, n); i++) await sleep(100);
  if (isOurs(pid, n)) { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } } }
  return true;
}

function tail(file, lines = 5) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return "(no log)"; }
  const t = text.split("\n").map(l => l.trim()).filter(Boolean).slice(-lines).join(" | ");
  return t || "(empty log)";
}

// The page's address in the session's output: "Plannotator session ready: <url>".
function address(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return null; }
  const ready = text.match(/session ready:\s*(https?:\/\/\S+)/i);
  if (ready) return ready[1];
  const any = text.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\S*/);
  return any ? any[0] : null;
}

function nextRound() {
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(/^r(\d+)\.(?:json|log)$/);
      if (m) n = Math.max(n, Number(m[1]));
    }
  } catch { /* no folder yet */ }
  return n + 1;
}

async function start() {
  if (!fs.existsSync(spec)) refuse(`no spec.md in ${hub}`);
  const bin = which("plannotator");
  if (!bin) return { out: "skipped: plannotator is not on PATH; confirm the spec in the chat", code: 0 };

  const open = readOpen();
  if (open) {
    if (fs.existsSync(result(open.round))) return { out: `decided: round ${open.round} has a decision; run read`, code: 0 };
    if (running(open.pid, open.round)) return { out: `open: ${open.url} (round ${open.round})`, code: 0 };
    fs.rmSync(openFile, { force: true }); // its session ended without a decision, a reboot for one
  }

  fs.mkdirSync(dir, { recursive: true });
  const n = nextRound();
  const args = ["annotate", spec, "--gate", "--json", ...(title ? ["--title", title] : []), "--result-file", result(n)];
  const log = fs.openSync(logOf(n), "a");
  let child;
  try {
    child = spawn(bin, args, {
      cwd: hub, detached: true, stdio: ["ignore", log, log],
      env: { ...process.env, PLANNOTATOR_BROWSER: "none" }, // the hub opens the page itself, in a tab the developer sees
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
    url = address(logOf(n));
    if (url || exited !== null) break;
    await sleep(100);
  }
  if (!url) {
    if (exited === null) await kill(child.pid, n);
    const why = exited === null ? `no address within ${WAIT_MS} ms` : `it exited (${exited})`;
    return { out: `failed: plannotator gave no page address: ${why}. Its log ends: ${tail(logOf(n))}`, code: 1 };
  }
  fs.writeFileSync(openFile, JSON.stringify({ pid: child.pid, round: n, url }) + "\n");
  return { out: `open: ${url} (round ${n})`, code: 0 };
}

async function read() {
  const open = readOpen();
  const n = open ? open.round : nextRound() - 1;
  if (n < 1) return { out: `decision: none: no spec review was started in ${hub}`, code: 0 };
  const decision = () => { try { return JSON.parse(fs.readFileSync(result(n), "utf8")); } catch { return null; } };
  let decided = decision();
  // Plannotator writes the result file 1.5 s after the developer decides, and only just before it exits, so a page
  // that is still open, or one that has just ended, may hold a decision on its way: wait for it before closing the
  // page, and a little past the session's end.
  if (!decided && open) {
    const until = Date.now() + GRACE_MS;
    let endedAt = null;
    while (!decided && Date.now() < until) {
      if (endedAt === null && !running(open.pid, n)) endedAt = Date.now();
      if (endedAt !== null && Date.now() - endedAt > 1000) break;
      await sleep(100);
      decided = decision();
    }
  }
  if (decided && ["approved", "annotated", "dismissed"].includes(decided.decision)) {
    if (open) { await kill(open.pid, n, open.url); fs.rmSync(openFile, { force: true }); }
    const how = decided.closedBy === "tab" ? ", the page was closed" : "";
    const lines = [`decision: ${decided.decision} (round ${n}${how})`];
    const words = typeof decided.feedback === "string" ? decided.feedback.trim() : "";
    if (words) lines.push("feedback:", words);
    return { out: lines.join("\n"), code: 0 };
  }
  let why;
  if (open && await kill(open.pid, n, open.url)) why = "the page was still open; it is closed now";
  else if (open && running(open.pid, n)) why = "the page is still open and did not end when asked; it ends 30 s after its tab is closed";
  else why = `the session ended without a decision. Its log ends: ${tail(logOf(n))}`;
  fs.rmSync(openFile, { force: true });
  return { out: `decision: none (round ${n}): ${why}`, code: 0 };
}

async function stop() {
  const open = readOpen();
  if (!open) return { out: "nothing open: no spec review page is open", code: 0 };
  const killed = await kill(open.pid, open.round, open.url);
  const still = !killed && running(open.pid, open.round);
  fs.rmSync(openFile, { force: true });
  if (killed) return { out: `stopped: round ${open.round}`, code: 0 };
  if (still) return { out: `nothing open: round ${open.round} is still open and did not end when asked; it ends 30 s after its tab is closed`, code: 0 };
  return { out: `nothing open: round ${open.round} had already ended`, code: 0 };
}

process.stdout.on("error", () => process.exit(0));
({ start, read, stop })[cmd]().then(
  ({ out, code }) => process.stdout.write(out + "\n", () => process.exit(code)),
  e => process.stdout.write(`failed: ${e.message}\n`, () => process.exit(1)),
);
