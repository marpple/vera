#!/usr/bin/env node
"use strict";
// Lets the full checks of workers and reviewers take turns on one machine. An agent runs one line of two parts,
//   node "<this skill's folder>/scripts/checkturn.cjs"; <the full check>
// and the check is its own command: this script takes no command, reads no argument and no input, and starts nothing but `ps`.
// It waits until one of the places is free (one, or VERA_CHECK_PLACES), takes it for the shell that runs the line, and ends. The place is
// free once that shell is gone and, where the shell leads a process group as an agent's tool starts it, no process of the group is left:
// a check that ended, was killed or was cut off gives its place back with no step of its own. First come, first served.
// Nobody waits and no place is held longer than VERA_CHECK_TURN_MINUTES (30): after that a check runs without a turn, so a shell that
// lives on after its check, or a process a check left behind, holds up nobody for good. Whatever fails, the script says so and exits 0.
// What it says goes to stderr: `turn: waiting ...` once for each check it waits behind, then `turn: taken ...`.
// The places are the user's, for every hub, repository and channel: <the user's cache folder>/vera-check-turns/turns.<n>.json, of which
// the newest holds the list in order, the first entries the places: [{ pid, born, group, cwd, since, at }]. An entry holds the folder
// and the times and nothing of the command. While it waits (`at` null) it names this process, afterwards the shell.
// No list is changed: the next one is linked under the next number, which one process alone can do, so there is no lock to break.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

// The first part of the line, for the protocol and for the rule allow.cjs writes: one string, and none for a path that holds anything but
// these plain characters: inside double quotes the shell reads $ ` \ and ", and a Bash rule reads a * as a wildcard and would allow other paths.
// In a hub's own copy of the skill (latest.cjs: ORIGIN) it names this file in the plugin's folder of Claude Code, which keeps that one for two weeks:
// the protocol and the rule hold one string then, also once the hub runs from that folder again. Codex deletes it at the next release.
const AT = (() => { try { const { root, client } = require("./latest.cjs").ORIGIN, f = path.join(root, "skills", "hub", "scripts", "checkturn.cjs"); return client !== "codex" && fs.existsSync(f) ? f : __filename; } catch { return __filename; } })();
const LINE = /^[\p{L}\p{M}\p{N}_ .\/@+=,%-]+$/u.test(AT) ? `node "${AT}"` : "";
if (require.main !== module) return void (module.exports = { LINE });

const PLACES = Math.max(1, Math.floor(Number(process.env.VERA_CHECK_PLACES)) || 1), LONGEST = (Number(process.env.VERA_CHECK_TURN_MINUTES) > 0 ? Number(process.env.VERA_CHECK_TURN_MINUTES) : 30) * 60000;
const xdg = process.env.XDG_CACHE_HOME, dir = path.join(process.env.VERA_CACHE_DIR || (xdg && path.isAbsolute(xdg) ? xdg
  : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Caches")
  : process.platform === "win32" && process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".cache")), "vera-check-turns");
const file = n => path.join(dir, `turns.${n}.json`), number = f => +(f.match(/^turns\.(\d+)\.json$/) || [])[1] || 0;
const say = text => process.stderr.write(`turn: ${text}\n`);

// The processes of these ids as ps knows them: when each began and its group, in the same words whatever the reader's locale and time
// zone. null where ps does not run, and from then on once it gave no answer in five seconds: a ps that hangs holds no check up.
let noPs = false;
function seen(pids) {
  let rows = "";
  if (noPs || !pids.length) return noPs ? null : new Map();
  try {
    rows = execFileSync("ps", ["-o", "pid=,pgid=,lstart=", "-p", pids.join(",")], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", TZ: "UTC" } });
  } catch (e) { if (e.status !== 1) return (noPs = true, null); rows = String(e.stdout); }
  return new Map(rows.split("\n").map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean).map(m => [+m[1], { group: +m[2], born: m[3] }]));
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

function main() {
  fs.mkdirSync(dir, { recursive: true });
  const began = Date.now(), since = new Date(began).toISOString(), ps = seen([process.pid, process.ppid]) || new Map(), shell = ps.get(process.ppid) || {};
  const me = { pid: process.pid, born: (ps.get(process.pid) || {}).born || "", group: false, cwd: process.cwd(), since, at: null };
  // A place this shell still holds is of a line it ran before: a shell that runs many lines waits for none of its own.
  const mine = e => e.pid === me.pid && e.since === since, earlier = e => e.at && e.pid === process.ppid && e.born === (shell.born || "");
  for (let told; ;) {
    const waited = Date.now() - began, list = change(l => (l.some(mine) ? l : [...l.filter(e => !earlier(e)), me])), k = list.findIndex(mine), [head] = list;
    if (k < PLACES) {
      change(l => l.map(e => (mine(e) ? { ...me, pid: process.ppid, born: shell.born || "", group: shell.group === process.ppid, at: new Date().toISOString() } : e)));
      return say(told ? `taken after ${Math.round(waited / 1000)} s` : "taken at once");
    }
    if (waited >= LONGEST) {
      change(l => l.filter(e => !mine(e)));
      return say(`waited ${LONGEST / 60000} min, the longest (VERA_CHECK_TURN_MINUTES); the check runs without a turn`);
    }
    if (told !== head.cwd + head.since) say(`waiting for the full check in ${head.cwd} since ${head.at || head.since}, ${k - PLACES} before this one`);
    told = head.cwd + head.since;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
  }
}
try { main(); } catch (e) { say(`cannot keep the places (${e.code || e.message}); the check runs without a turn`); }
