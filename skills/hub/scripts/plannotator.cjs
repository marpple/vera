"use strict";
// What filereview.cjs (the spec and every approval text), approval.cjs, and codereview.cjs share: finding Plannotator,
// starting, recognising, and ending the detached process that shows one of its pages, and waking the hub with a decision.
// Required by the scripts, never run by the hub. Plannotator is optional, and this installs nothing.
// A session is { pid, mark, url, shows }: the process start made; a path only this session's command line holds; the
// page's address; and shows(), which asks the page whether it is this session's (null: it does not answer), for a machine
// where ps is refused.
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// The plannotator executable on PATH, else in ~/.local/bin, where its installer puts it and which may not be on PATH.
// Null when there is none.
function find() {
  for (const d of [...(process.env.PATH || "").split(path.delimiter), path.join(os.homedir(), ".local", "bin")]) {
    if (!d) continue;
    const f = path.join(d, "plannotator");
    try {
      if (fs.statSync(f).isFile()) { fs.accessSync(f, fs.constants.X_OK); return f; }
    } catch { /* not here */ }
  }
  return null;
}

function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Wakes the hub: sends its Orca run a question, because a status wakes no one (Orca). Tried again for about a minute while
// wanted() holds, since a decision nobody hears leaves the hub asleep. Every try carries one request id: Orca may have stored
// the message although its answer was lost, and it answers the same id from its receipt in place of a second message. An
// Orca that does not know the option gets the message without it. operation_unknown (Orca quit in between, so nobody knows):
// once more under a new id. request_mismatch: an earlier try was accepted. sync.cjs has the same rules for the pages' clicks.
// VERA_WAKE_RETRY_MS: the first wait between tries, VERA_WAKE_TIMEOUT_MS: how long one may take (tests).
async function wake(run, subject, body, wanted = () => true) {
  let id = crypto.randomUUID(), renewed = false;
  for (let n = 0, ms = Number(process.env.VERA_WAKE_RETRY_MS) || 4000; wanted(); n++, ms *= 2) {
    const r = spawnSync("orca", ["orchestration", "send", "--to", `run:${run}`, "--type", "question", "--subject", subject, "--body", body, ...(id ? ["--retry-request", id] : [])],
      { encoding: "utf8", timeout: Number(process.env.VERA_WAKE_TIMEOUT_MS) || 30000, killSignal: "SIGKILL" }); // a signal it cannot ignore
    if (!r.error && r.status === 0) return true;
    const [, code, unknown] = /^error: (\w+):(.*unknown (?:flag|option).*--retry-request)?/im.exec(r.stderr) || [];
    if (code === "request_mismatch") return true;
    if (id && unknown) { id = null; continue; }
    if (code === "operation_unknown" && !renewed) { id = crypto.randomUUID(); renewed = true; continue; }
    console.error(`orca send failed: ${String((r.error && r.error.message) || r.stderr).trim().split("\n")[0]}`);
    if (n >= 4 || code === "operation_unknown") return false;
    await sleep(ms);
  }
  return false;
}

// One request to the page; resolves { status, body } once it answers, or null on an error or after 2 s. Plannotator
// prints a localhost address but may listen on 127.0.0.1 alone, and Node 18 can resolve localhost to ::1 first, so both
// loopback forms are tried. Only a local http page is ever asked: the one start opened. The body is cut at max characters.
async function ask(url, route, method, max = 65536) {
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
          res.on("data", c => { if (body.length < max) body += c; });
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

// ps escapes the bytes of a path outside ASCII unless its locale is UTF-8, and a shell started from a GUI app may have
// none: so ps runs with one, en_US.UTF-8 on macOS, where it is always there, and C.UTF-8 elsewhere.
const PS_ENV = { ...process.env, LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" };

// Is the session's process still the one start made? "ours" when ps shows its command line naming plannotator and the
// session's mark; "other" when ps shows something else (after a reboot the pid can belong to another program); "gone".
// Without ps to ask (a sandbox can refuse it), "page" when the page still answers as this session's: it counts as open,
// but it is only asked to end through its page, never signalled. "unsure" when the page does not answer either: the process
// runs, and this command, in a sandbox for one, cannot see whose it is. A machine that has no ps at all is never unsure,
// or a page that is gone would stay there for good.
async function whose(s) {
  if (!alive(s.pid)) return "gone";
  const r = spawnSync("ps", ["-ww", "-p", String(s.pid), "-o", "command="], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", env: PS_ENV });
  if (!r.error && r.status === 0) {
    // macOS reaches one folder by its name in NFC or in NFD, so both sides are compared in NFC.
    const cmd = r.stdout.normalize("NFC");
    return cmd.includes("plannotator") && cmd.includes(s.mark.normalize("NFC")) ? "ours" : "other";
  }
  const own = await s.shows();
  return own ? "page" : own === null && !(r.error && r.error.code === "ENOENT") ? "unsure" : "other";
}
const isOpen = async s => ["ours", "page"].includes(await whose(s));

// Signals the process group start made pid the leader of: SIGTERM, then SIGKILL if it is still there after 2 s.
async function signalGroup(pid, stillThere) {
  try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { return; } }
  for (let i = 0; i < 20 && await stillThere(); i++) await sleep(100);
  if (await stillThere()) { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } } }
}

// Ends the session: first through the page itself (POST /api/exit, what its own Close does), so Plannotator shuts down
// as it does when the developer closes it, then, when that does not end it and ps shows it is this session, with a
// signal. True when it ended.
async function end(s) {
  const w = await whose(s);
  if (w !== "ours" && w !== "page") return false;
  await ask(s.url, "/api/exit", "POST");
  for (let i = 0; i < 40 && await isOpen(s); i++) await sleep(100);
  if (!await isOpen(s)) return true;
  if (await whose(s) !== "ours") return false;
  await signalGroup(s.pid, async () => await whose(s) === "ours");
  return true;
}

// The last lines of a log, as one line.
function tail(file, lines = 5) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return "(no log)"; }
  const t = text.split("\n").map(l => l.trim()).filter(Boolean).slice(-lines).join(" | ");
  return t || "(empty log)";
}

// The page's address: from the ready file Plannotator writes when PLANNOTATOR_READY_FILE is set, or, from a version that
// has none, the line "Plannotator session ready: <url>" in its output. Null while there is neither.
function address(readyFile, logFile) {
  try {
    const first = fs.readFileSync(readyFile, "utf8").split("\n").find(Boolean);
    const url = first && JSON.parse(first).url;
    if (typeof url === "string" && /^https?:\/\//.test(url)) return url;
  } catch { /* not written yet, or no ready file in this version */ }
  try {
    const m = fs.readFileSync(logFile, "utf8").match(/Plannotator session ready:\s*(https?:\/\/\S+)/);
    if (m) return m[1];
  } catch { /* no log yet */ }
  return null;
}

// Waits up to ms for a just spawned child's page address. Ends the child when there is none: it is still this command's
// own child, not yet reaped, so its pid is no one else's and no ps is needed. { url } or { why }.
async function opened(child, readyFile, logFile, ms) {
  let exited = null;
  child.on("exit", (code, signal) => { exited = signal || code; });
  child.on("error", e => { exited = e.message; });
  child.unref();
  const until = Date.now() + ms;
  let url = null;
  while (Date.now() < until) {
    url = address(readyFile, logFile);
    if (url || exited !== null) break;
    await sleep(100);
  }
  fs.rmSync(readyFile, { force: true });
  if (url) return { url };
  const why = exited === null ? `no address within ${ms} ms` : `it exited (${exited})`;
  if (exited === null) await signalGroup(child.pid, async () => exited === null);
  return { why: `plannotator gave no page address: ${why}. Its log ends: ${tail(logFile)}` };
}

module.exports = { find, alive, sleep, ask, whose, isOpen, end, tail, opened, wake };
