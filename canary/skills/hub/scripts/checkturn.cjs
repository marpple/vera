#!/usr/bin/env node
"use strict";
// Lets the full checks of workers and reviewers take turns on one machine. An agent runs one line of two parts,
//   node "<this skill's folder>/scripts/checkturn.cjs"; <the full check>
// and the check is its own command: this script takes no command, reads no input, its arguments only to tell a launcher of node by them, and starts nothing but `ps` and `vm_stat`.
// It waits until one of the places is free (one, or VERA_CHECK_PLACES), takes it for the shell that runs the line, and ends. The place is
// free once that shell is gone and, where the shell leads a process group as an agent's tool starts it, no process of the group is left:
// a check that ended, was killed or was cut off gives its place back with no step of its own. First come, first served.
// Lines that one session starts in one worktree within a minute of the first are the groups of one full check (protocol rule 5, GROUPS) and share its place:
// up to three of them run at once, fewer on a machine with few cores, and a second or third only while the memory has room for it.
// Nobody waits and no place is held longer than VERA_CHECK_TURN_MINUTES (30): after that a check runs without a turn, so a shell that
// lives on after its check, or a process a check left behind, holds up nobody for good. Whatever fails, the script says so and exits 0.
// While it waits it looks every 2 seconds (VERA_CHECK_TURN_LOOK_MS), with one `ps` each time. Once the session that started the line is gone
// (owner.cjs), nobody is left for the check: the script gives its place in the list back and ends the line, its own shell, which goes on
// without the session and would begin the check.
// What it says goes to stderr: `turn: waiting ...` once for each check it waits behind, then `turn: taken ...`, or `turn: ended ...`.
// The places are the user's, for every hub, repository and channel: <the user's cache folder>/vera-check-turns/turns.<n>.json, of which
// the newest holds the list in order, the first entries the places: [{ pid, born, group, cwd, by, since, set, at }]. `by` is the process above the
// line's shell, which is the session that started it, and `set` the start of the first line it shares a place with. An entry holds the folder
// and the times and nothing of the command. While it waits (`at` null) it names this process, afterwards the shell.
// No list is changed: the next one is linked under the next number, which one process alone can do, so there is no lock to break.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

// The first part of the line, for the protocol and for the rule allow.cjs writes: one string, and none for a path that holds anything but
// these plain characters: inside double quotes the shell reads $ ` \ and ", and a Bash rule reads a * as a wildcard and would allow other paths.
// A hub that runs from a copy of its own has another line, without a version in it (hubcopy.cjs: turnLine), which leads to turn() below.
const LINE = /^[\p{L}\p{M}\p{N}_ .\/@+=,%-]+$/u.test(__filename) ? `node "${__filename}"` : "";

// A worker's line can lead here from beside the copies (turnline.cjs), which compares this file alone with the one its copy was made with. So it loads nothing of this folder,
// and holds the lines on who started a wait as owner.cjs has them: tests/waits-end.test.cjs compares them.
// The owner of a wait: the nearest process above this one that is no shell, { pid, born, line }. Its id alone does not tell it, since another program can get that, so the time it
// began stands beside it. line: what started this process, which for a line of a shell is that shell. A launcher of node between them is passed over: it ends with this process.
// Without pid none is known, nothing ends early, and the wait keeps its longest time. { line, asked: Infinity }: none will be, since the one above had ended and what adopts such
// processes stands there. { asked, missed }: ps gave no answer, as on a busy computer, or one in doubt, and ownerGone asks again. An owner found that way keeps missed: the session
// can have ended before the answer, so the longest time holds beside it. In the moments before a first answer that is as good as never, and a wait for a session that lives goes on.
// Linux reckons the time of ps from when it started, which moves with the clock: there the ticks since then stand for it, in /proc.
const ticks = pid => { try { return fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\)\s+/s, "").split(" ")[19]; } catch { return ""; } };
const OWNER_MS = Number(process.env.VERA_OWNER_MS) || 60000, SOON_MS = [5000, 15000, 30000]; // how often ps is asked for the owner, and before the first questions after one it gave no answer
const SHELL = /^-?(?:.*\/)?(?:sh|bash|zsh|dash|ash|ksh|mksh|csh|tcsh|fish|nu|pwsh)$/, NODE = /(?:^|\/)node$/, ADOPTS = /(?:^|\/)(?:launchd|systemd|init)$/;
const askPs = (args, time = 5000) => { try { return execFileSync("ps", args, { encoding: "utf8", timeout: time, killSignal: "SIGKILL", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", TZ: "UTC" } }).split("\n"); } catch { return []; } };
function processes(which, time) {
  return askPs([...which, "-o", "pid=,ppid=,stat=,lstart=,comm="], time)
    .map(l => l.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*\S)/)).filter(Boolean).map(([, pid, ppid, stat, at, comm]) => ({ pid: Number(pid), ppid: Number(ppid), stat, at, born: ticks(pid) || at, comm }));
}
// Whether the process right above is a launcher of node (Volta), which starts the real one as its child and ends with it. What it runs tells: it is named node, and its command
// ends with the script and the words of this one. What stands above it does not, since zsh replaces itself by the last command of a line. ps writes other letters in signs of its
// own, the same for both. null, a doubt: the words come after a flag, so that it may be a program that was given them, or ps does not give this command up to its last letters,
// and so may have cut or changed the other one too, or gives only the name of that one, in brackets. Nor do these letters tell it where the last word ends with a space, a slash,
// a backslash or a letter outside ASCII, though ps may have given both whole: such a wait below a node that is no launcher knows no session, and its longest time holds.
function launches(above) {
  if (!NODE.test(above.comm)) return false;
  const lines = askPs(["-ww", "-o", "pid=,args=", "-p", `${process.pid},${above.pid}`]), of = pid => (lines.map(l => l.match(/^\s*(\d+) (.*)$/)).find(m => m && Number(m[1]) === pid) || [])[2] || "";
  const mine = of(process.pid), its = of(above.pid), words = mine.split(" ").slice(process.argv0.split(" ").length).join(" "), last = process.argv.slice(1).join(" ").match(/[!-.0-[\]-~]*$/)[0];
  const before = its.slice(0, -words.length - 1), same = words && its.endsWith(" " + words) && NODE.test(before);
  if (same && !before.includes(" -")) return true;
  if (process.ppid !== above.pid) return false; // it ended meanwhile: whichever it was, nobody is left for this process
  return !same && /^[^(]/.test(its) && last && mine.endsWith(last) ? false : null;
}
function findOwner() {
  const all = new Map(processes(["-A"], 20000).map(p => [p.pid, p])), first = all.get(process.ppid), passed = first && launches(first); // on a busy computer the whole list takes a while
  const line = passed ? all.get(first.ppid) : first;
  let p = passed === null ? null : line;
  while (p && SHELL.test(p.comm)) p = all.get(p.ppid);
  if (!p) return { asked: Date.now(), missed: 0 };
  return p.pid > 1 && !ADOPTS.test(p.comm) ? { pid: p.pid, born: p.born, line: line.pid, asked: Date.now() } : { line: line.pid, asked: Infinity };
}
// Whether it is gone. Each look asks only whether the id still lives, which starts no program, and ps once a minute whether it is still the same process, and no zombie.
function ownerGone(o) {
  if (!o) return false;
  if (o.pid) try { process.kill(o.pid, 0); } catch (e) { if (e.code !== "EPERM") return true; }
  if (Date.now() - o.asked < (o.pid ? OWNER_MS : Math.min(OWNER_MS, SOON_MS[o.missed] || OWNER_MS))) return false;
  if (!o.pid) { Object.assign(o, findOwner(), { missed: o.missed + 1 }); return false; }
  o.asked = Date.now();
  const [p] = processes(["-p", String(o.pid)]);
  return !!p && (p.born !== o.born || p.stat.startsWith("Z"));
}
const OWNER_GONE = "ended: the session that started this is gone"; // what a wait says then, and it exits with 4
// End of the owner.

const PLACES = Math.max(1, Math.floor(Number(process.env.VERA_CHECK_PLACES)) || 1), LONGEST = (Number(process.env.VERA_CHECK_TURN_MINUTES) > 0 ? Number(process.env.VERA_CHECK_TURN_MINUTES) : 30) * 60000;
const TOGETHER = 60000, ATONCE = Math.min(3, Math.max(1, Math.floor(os.cpus().length / 2)));
const xdg = process.env.XDG_CACHE_HOME, dir = path.join(process.env.VERA_CACHE_DIR || (xdg && path.isAbsolute(xdg) ? xdg
  : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Caches")
  : process.platform === "win32" && process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".cache")), "vera-check-turns");
const file = n => path.join(dir, `turns.${n}.json`), number = f => +(f.match(/^turns\.(\d+)\.json$/) || [])[1] || 0;
const say = text => process.stderr.write(`turn: ${text}\n`), LOOK = Number(process.env.VERA_CHECK_TURN_LOOK_MS) || 2000;
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// The processes of these ids as ps knows them: when each began, its group and the process above it, in the same words whatever the reader's locale and time
// zone. null where ps does not run, and from then on once it gave no answer in five seconds: a ps that hangs holds no check up.
let noPs = false;
function seen(pids) {
  let rows = "";
  if (noPs || !pids.length) return noPs ? null : new Map();
  try {
    rows = execFileSync("ps", ["-o", "pid=,ppid=,pgid=,lstart=", "-p", pids.join(",")], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", TZ: "UTC" } });
  } catch (e) { if (e.status !== 1) return (noPs = true, null); rows = String(e.stdout); }
  return new Map(rows.split("\n").map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean).map(m => [+m[1], { above: +m[2], group: +m[3], born: ticks(m[1]) || m[4] }]));
}
const lives = pid => { try { return process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; } };
// An entry counts while its owner lives: the process that began when the entry says (another program that got its id did not), or,
// once the shell that led a group is gone, what is left of the group. A place counts no longer than LONGEST, and neither does an entry
// that waits: a script that is stopped and never takes its turn stands in front of nobody for longer.
function alive(e, ps) {
  if (!(Date.now() - Date.parse(e.at || e.since) < LONGEST)) return false;
  const p = ps ? ps.get(e.pid) : lives(e.pid) && {};
  return p ? !e.born || !p.born || p.born === e.born : Boolean(e.at && e.group && lives(-e.pid));
}
function read() {
  const n = Math.max(0, ...fs.readdirSync(dir).map(number));
  let list;
  try { list = n ? JSON.parse(fs.readFileSync(file(n), "utf8")) : []; } catch (e) { if (e.code === "ENOENT") return read(); }
  return { n, list: Array.isArray(list) ? list.filter(e => e && typeof e === "object") : [] };
}
// Makes the next list of the newest one without the entries whose owner is gone, until the newest list is what fn makes of it.
function change(fn) {
  for (;;) {
    const { n, list } = read(), ps = seen(list.map(e => e.pid).filter(Number.isInteger)), next = fn(list.filter(e => alive(e, ps)));
    if (JSON.stringify(next) === JSON.stringify(list)) return next;
    const tmp = path.join(dir, `tmp.${process.pid}`);
    fs.writeFileSync(tmp, JSON.stringify(next));
    try { fs.linkSync(tmp, file(n + 1)); } catch (e) { if (e.code !== "EEXIST") throw e; } finally { fs.rmSync(tmp, { force: true }); }
    for (const f of fs.readdirSync(dir)) if (number(f) && number(f) < n) fs.rmSync(path.join(dir, f), { force: true });
  }
}

// Ends the line: the shell that runs it, which cannot begin the check while this script still runs. Only the process that findOwner found above this one, and only while
// it still is: a parent that ended has another one in its place at once, so the id is never that of another program. With a session above it that is no shell, it is one
// (findOwner passes over shells alone), or it was the session itself and is gone. Behind a launcher of node it is the parent of that, which only ps can tell: where it gives
// no answer the line goes on. SIGKILL after 2 seconds, for a shell that takes no SIGTERM.
function endLine(shell) {
  const above = () => process.ppid === shell || (processes(["-p", String(process.ppid)])[0] || {}).ppid === shell;
  for (let n = 0; above(); n++) {
    try { process.kill(shell, n < 20 ? "SIGTERM" : "SIGKILL"); } catch { return; }
    sleep(100);
  }
}

// The lines that share a place: one worktree, one session, and the start of the first of them. An entry of an older script names no session and is its own.
// What a line that was cut off left behind is joined by nobody, nor is another group beside it: the check that runs again waits until it is gone.
const setOf = e => `${e.cwd}\n${e.by || ""}\n${e.set || e.since}`;
function join(list, me) {
  delete me.set; // from an attempt that another process was quicker than
  const first = me.by > 1 && list.find(e => e.cwd === me.cwd && e.by === me.by && Math.abs(Date.parse(me.since) - Date.parse(e.set || e.since)) < TOGETHER);
  const set = first ? list.filter(e => setOf(e) === setOf(first)) : [];
  if (!set.length || !set.every(e => lives(e.pid))) return [...list, me];
  me.set = first.set || first.since;
  const last = list.indexOf(set.at(-1));
  return [...list.slice(0, last + 1), me, ...list.slice(last + 1)];
}
// The memory a program can still get, in GB, or null, as ceiling.cjs reads it: a hub's own copy loads this file and no other beside it, so the lines stand here too.
const GB = 2 ** 30, WORKER = 1, KEEP = 3;
function available() {
  try {
    if (process.platform === "linux") return Number(/^MemAvailable:\s+(\d+) kB$/m.exec(fs.readFileSync("/proc/meminfo", "utf8"))[1]) * 1024 / GB;
    if (process.platform !== "darwin") return null;
    const out = execFileSync("vm_stat", { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] });
    const n = re => Number(re.exec(out)[1]);
    return (n(/^Pages free:\s+(\d+)\.$/m) + n(/^File-backed pages:\s+(\d+)\.$/m) + n(/^Pages purgeable:\s+(\d+)\.$/m)) * n(/page size of (\d+) bytes/) / GB;
  } catch { return null; } // the command failed, or a line is not there
}
// Whether the next group may run beside `n` others of its check: the memory holds a worker's share for each, with what stays for the hub and the developer.
function room(n) {
  if (n === 0 || n >= ATONCE) return n === 0;
  const free = available();
  return free === null || free >= KEEP + n * WORKER;
}

function main() {
  const owner = findOwner();
  fs.mkdirSync(dir, { recursive: true });
  const began = Date.now(), since = new Date(began).toISOString(), line = owner.line || process.ppid, ps = seen([process.pid, line]) || new Map();
  let shell = { pid: line, ...ps.get(line) };
  const me = { pid: process.pid, born: (ps.get(process.pid) || {}).born || "", group: false, cwd: process.cwd(), by: shell.above || 0, since, at: null };
  // A place this shell still holds is of a line it ran before: a shell that runs many lines waits for none of its own.
  const mine = e => e.pid === me.pid && e.since === since, earlier = e => e.at && e.pid === shell.pid && e.born === (shell.born || "");
  for (let told; ;) {
    if (ownerGone(owner)) {
      change(l => l.filter(e => !mine(e)));
      say(`${OWNER_GONE}, so its check does not run`);
      process.exitCode = 4;
      return endLine(owner.line);
    }
    // Told only now: until then a launcher of node, which ends with this script, can have stood for the shell, and a place in its name would be free before the check began.
    if (owner.line && owner.line !== shell.pid) {
      shell = { pid: owner.line, ...(seen([owner.line]) || new Map()).get(owner.line) }, me.by = shell.above || 0;
      // The session with it: the entry goes to those of its own check that stand before it, or stays where it is, and the next group finds it.
      change(l => { const i = l.findIndex(mine); return i < 0 ? l : [...join(l.slice(0, i), me), ...l.slice(i + 1)]; });
    }
    const waited = Date.now() - began, list = change(l => (l.some(mine) ? l : join(l.filter(e => !earlier(e)), me))), k = list.findIndex(mine);
    const own = setOf(list[k]), before = list.slice(0, k), sets = new Set(before.map(setOf).filter(s => s !== own)).size, beside = before.filter(e => setOf(e) === own).length;
    const head = before.find(e => setOf(e) !== own) || list[0];
    if (sets < PLACES && room(beside)) {
      // The place is the shell's. Where ps did not tell it, a launcher of node may stand for it, so ps is asked once more: a place in that one's name is free before the check began.
      if (owner.missed === 0 && !owner.line && Object.assign(owner, findOwner(), { missed: 1 }).line) continue;
      change(l => l.map(e => (mine(e) ? { ...me, pid: shell.pid, born: shell.born || "", group: shell.group === shell.pid, at: new Date().toISOString() } : e)));
      return say(told ? `taken after ${Math.round(waited / 1000)} s` : "taken at once");
    }
    if (waited >= LONGEST) {
      change(l => l.filter(e => !mine(e)));
      return say(`waited ${LONGEST / 60000} min, the longest (VERA_CHECK_TURN_MINUTES); the check runs without a turn`);
    }
    if (told !== head.cwd + head.since) say(sets < PLACES ? `waiting for a group of the same full check: ${beside} beside this one are as many as this machine carries` : `waiting for the full check in ${head.cwd} since ${head.at || head.since}, ${sets - PLACES} before this one`);
    told = head.cwd + head.since;
    sleep(LOOK);
  }
}
const turn = () => { try { main(); } catch (e) { say(`cannot keep the places (${e.code || e.message}); the check runs without a turn`); } };
if (require.main === module) turn(); else module.exports = { LINE, turn };
