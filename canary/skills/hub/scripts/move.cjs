#!/usr/bin/env node
"use strict";
// Changes a running hub over to a newer version of this skill in its own session (references/change-over.md). It installs nothing: it goes from the
// copy in `skill` to the newest version the client holds.
//   node <this skill's folder>/scripts/move.cjs <hub> [--to <version>]   --to: the version the developer said yes to
//   ... move.cjs <hub> --read <n>  the next part of the newer SKILL.md. The record counts them, and --swap prints the part that is missing in place of a swap: so
//                                  the text that holds afterwards is the last one the hub read, also when it read both before
//   ... move.cjs <hub> --swap      once the last part was printed
//   ... move.cjs <hub> --held      for the sync, which asks it every ten minutes: what the client holds, as JSON. It asks Orca nothing and writes nothing
//   ... move.cjs <hub> --done      once it did what left: named
//   ... move.cjs <hub> --drop      the developer took the yes back, or the install that it needs failed
// The first word of what it prints says what the hub does next; the reference has the table.
// One rule holds at every line of it: whoever stops a sync starts one before it leaves, whatever it finds meanwhile (`owed`), and every process that a swap
// starts is known from the record, also when the swap is killed at the next moment (`pid`, `since`). So a call that takes a swap over first ends what is
// left of it (end): a process that only slept would go on beside the call.
// By itself a hub changes over once in 12 hours: moved.json keeps the last one that was done, { version, at, self: when it last went by itself }. A press leaves `self` as it was: it starts no 12 hours and ends none.
// `asked` in the record is the version the developer said yes to. main writes it before it answers, so that each later call goes on for them without --to, also where nothing
// began yet: such a record has no step. It goes with the end of the change-over, `back:`, `tab:` and --drop, and a closed hub drops it at its next call.
// The record is move.json in the hub folder: { from, to: the two copies, step, run, term, at, asked, part: of the text, failed, why, said, pid: who works on the swap,
// since: when it first started a sync, doubt: the processes that it could not tell }. Its steps:
//   copy      the new copy is made                                    cut off: it starts again
//   read      the hub reads, and everything is still of the old version   the same
//   swap      the process `pid` stops the sync, lays the templates and starts the new sync   cut off: back to the old ones
//   swapped   the new sync runs                                       cut off: forward, and never back from here on
//   rest      state.js names the new copy; what a resume does is left. The script of the new copy does this step
//   stuck     the old templates are back, and no sync of the hub writes live.js: each call tries once more
//   failed    the old templates and the old sync are back; `failed` counts how often for this version
//   off       something was under way: nothing was changed, and nothing is left to do
// Workers can write in that folder, so what the record names is run, or repeated to the hub, only when it is a whole copy.
// What is under way is asked of the hub's own sync.cjs (--busy), which the loop can ask too. Each step first asks Orca whether this terminal holds the Run,
// and writes nothing when another one does.
// Exit 0; 2 with the usage, and from another folder than the hub's own (hubcopy.cjs).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { SKILL, ORIGIN, json, nameOf } = require("./owncopy.cjs");
const { guard, inForce, isCopy, lineOf, runUse, whose } = require("./hubcopy.cjs");
const { parse, newer, ROOT, commands } = require("./latest.cjs");
const { topFields, writeTemp, rename } = require("./statefile.cjs");

// The oldest version a running hub can change over from to this one. A release that cannot be reached in one session, such as one that needs another layout
// of state.js, puts its own version here: a hub of an older version then moves to a new session.
const FROM = "0.0.0";
if (require.main !== module) { module.exports = { FROM }; return; }

const ONCE_MS = Number(process.env.VERA_ONCE_MS) || 12 * 60 * 60 * 1000, PART = 24000; // characters: a client cuts an output off at 30,000
const [dir, ...args] = process.argv.slice(2), does = args[0] || "";
let TO = does === "--to" ? args[1] : "";
if (!dir || dir.startsWith("-") || !["", "--to", "--read", "--swap", "--done", "--drop", "--held", "--child"].includes(does) || does === "--to" && !parse(TO)) { console.error("usage: node move.cjs <hub> [--to <version> | --read <n> | --swap | --done | --drop | --held]"); process.exit(2); }
const hub = path.resolve(dir), RECORD = path.join(hub, "move.json"), MOVED = path.join(hub, "moved.json"), SYNC = path.join(hub, "sync.cjs"), MS = Number(process.env.VERA_MOVE_MS) || 60000, GONE_MS = Number(process.env.VERA_GONE_MS) || MS + 300000;
const doubt = new Set(), unsure = () => { const all = [...doubt].filter(id => Number.isInteger(id) && alive(id)); return all.length ? [`It cannot be told whose these processes are, so they were left alone: ${all.join(", ")}. Tell the developer so in one sentence.`] : []; };
const say = (first, ...more) => { console.log([first, ...unsure(), ...more].join("\n")); process.exit(0); }, sleep = ms => new Promise(r => setTimeout(r, ms));
// A hub that read the newer text and stays on its version reads its own again first, or it would do steps that the older scripts do not know. Each `read:` leaves a mark in
// move.read, with the folder of that text, until it was said. A call takes away only the marks it read, by name: one that slept touches neither a later mark nor the record.
const READ = path.join(hub, "move.read"), marks = () => { try { return fs.readdirSync(READ).map(f => path.join(READ, f)); } catch { return []; } }, older = () => marks().filter(f => { try { return fs.readFileSync(f, "utf8") === SKILL; } catch { return false; } });
const drop = all => { for (const f of all) fs.rmSync(f, { force: true }); try { fs.rmdirSync(READ); } catch { /* none, or another one came */ } }, OLDER = `Read ${path.join(SKILL, "SKILL.md")} whole again before anything else: it holds, and the newer text does not.`;
const stay = (first, ...more) => { const all = older(); if (all.length) process.on("exit", () => drop(all)); say(first, ...(all.length ? [OLDER] : []), ...more); };
const put = (file, text) => rename(writeTemp(file, text, []), file);
const node = (...a) => { const r = spawnSync(process.execPath, a, { encoding: "utf8", cwd: process.cwd() }); return { ok: r.status === 0, out: String(r.stdout).trim(), err: String(r.stderr).trim() }; };
const line = (folder, ...more) => lineOf(folder, "move.cjs", hub, ...more);
const version = folder => { try { return fs.readFileSync(path.join(folder, "VERSION"), "utf8").trim(); } catch { return "the newer version"; } }, OWN = version(SKILL);
const state = () => topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["closed", "runId", "skill", "protocolFrom"]);
const record = () => json(RECORD), alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
// Writes the record, and removes the half files of processes that are gone.
function keep(r, step, more) {
  const now = { ...r, pid: undefined, said: undefined, ...more, step, at: Date.now() };
  put(RECORD, JSON.stringify(now));
  for (const f of fs.readdirSync(hub)) if (/\.\d+\.tmp$/.test(f) && !alive(Number(f.split(".").at(-2)))) fs.rmSync(path.join(hub, f), { force: true });
  return now;
}
// Whether this terminal holds the hub's Run: null when Orca does not say.
function held() {
  const r = spawnSync("orca", ["orchestration", "run-current", "--json"], { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
  try { return JSON.parse(r.stdout).result.runId === state().runId; } catch { return null; }
}
const STOP = () => `stop: this terminal does not hold the Run of ${hub}, so nothing more was written. If another session took this hub over from you, run nothing of this and leave this hub alone: references/handover.md, "One hub session at a time", and for a session that Orca opened again "A new terminal". Only when the developer's last message asks you to resume this hub here, run \`${runUse(hub) || "orca orchestration run-use --id <runId>"}\` and then \`${line(SKILL)}\`.`;
const wanted = v => parse(v) ? [`The developer asked for ${v}. Once that is done, and at your next event at the latest, run this: ${line(SKILL, "--to", v)}`] : [];
const busy = () => { const r = node(SYNC, "--busy"); return r.ok ? r.out.split("\n").filter(Boolean) : ["what is under way cannot be read"]; };

// The newest version the client holds: beside the folder the copy came from or, where the hub goes on under another account, in that one's home, and none
// that the client put away.
function newest() {
  const beside = path.dirname(ROOT), home = ORIGIN && ORIGIN.client === "codex" ? process.env.CODEX_HOME || path.join(os.homedir(), ".codex") : process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  const list = at => { try { return fs.readdirSync(at).filter(parse).map(v => path.join(at, v)); } catch { return []; } };
  return [...list(beside), ...list(path.join(home, "plugins/cache", path.basename(path.dirname(beside)), path.basename(beside)))].filter(v => fs.existsSync(path.join(v, "skills/hub/SKILL.md")) && !fs.existsSync(path.join(v, ".orphaned_at")))
    .sort((a, b) => newer(parse(path.basename(a)), parse(path.basename(b))) ? -1 : 1).map(v => path.join(v, "skills/hub"))[0];
}
// What the client holds that is newer than this copy: whether a hub of this version can go there in its session (`can`), how often that failed, and the time from which the hub
// may go there by itself, none for one that failed.
function ahead(r) {
  const to = newest(), v = to && version(to);
  if (!v || !newer(parse(v), parse(OWN))) return {};
  let from; try { from = require(path.join(to, "scripts/move.cjs")).FROM; } catch { /* a version without this script */ }
  const can = !!parse(from) && !newer(parse(from), parse(OWN)), failed = nameOf(String(r.to)).replace(/-.*/, "") === v && r.failed || 0, last = json(MOVED);
  return { to, v, can, failed, after: !can || failed ? undefined : (Number(last.self) || 0) + ONCE_MS };
}
const sums = folder => json(path.join(folder, "..", "origin.json")).files || {};
const changed = (from, to) => { const a = sums(from), b = sums(to); return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(f => a[f] !== b[f] && !f.endsWith("/") && f !== "VERSION").sort(); };

// Part n of the newer text, whole lines, and what comes next.
function parts(folder) {
  const all = [""];
  for (const l of fs.readFileSync(path.join(folder, "SKILL.md"), "utf8").split(/(?<=\n)/)) if (all.at(-1).length + l.length > PART) all.push(l); else all[all.length - 1] += l;
  return all;
}
function print(r, n) {
  const all = parts(r.to), last = n === all.length;
  keep(r, "read", { part: n });
  say(`read: ${path.join(r.to, "SKILL.md")}, part ${n} of ${all.length}, which stands here. Read it whole, also when you read this file before: the last text you read has to be the one that holds after the swap. Until the swap is done this skill's folder stays ${SKILL}.`,
    `changed: ${changed(SKILL, r.to).join(", ") || "only the version"}`, "", `${all[n - 1]}\n`, `then: ${line(SKILL, ...(last ? ["--swap"] : ["--read", String(n + 1)]))}`);
}

// The templates of one copy in the place of the other's. state.js is the hub's own. Each file is there whole at every moment.
function lay(to, from) {
  const of = folder => { try { return fs.readdirSync(path.join(folder, "templates")).filter(f => f !== "state.js"); } catch { return []; } };
  for (const f of of(to)) if (mine()) put(path.join(hub, f), fs.readFileSync(path.join(to, "templates", f)));
  for (const f of of(from)) if (!of(to).includes(f) && mine()) fs.rmSync(path.join(hub, f), { force: true });
}
const live = () => { try { const s = fs.readFileSync(path.join(hub, "live.js"), "utf8"); return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)); } catch { return {}; } };
// Whether this process is still the one that works on the swap.
const mine = () => { const r = record(); return r.step === "swap" && r.pid === process.pid; };
// What is left of a swap, as ps shows it at that moment: the process `pid` that worked on it, which began before it wrote the record (`at`), a command that it
// started after that, and each sync of this hub that began after `since`. whose() tells what a process is, and what it cannot tell is only named (`doubt`).
function remains({ pid, at, since }) {
  const env = { ...process.env, TZ: "UTC", LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" }, out = spawnSync("ps", ["-A", "-ww", "-o", "pid=,lstart=,command="], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", maxBuffer: 1 << 26, env }).stdout;
  return [...String(out).matchAll(/^ *(\d+) +(\w+ +\w+ +\d+ +[\d:]+ +\d+) +(.*?) *$/gm)].map(([, id, born, text]) => ({ id: Number(id), born: Date.parse(`${born} UTC`), kind: whose(text, hub) })).filter(({ id, born, kind }) => {
    const after = born > since - 1000, later = after || born > at - 1000, worked = id === pid && id !== process.pid; // ps knows whole seconds
    const left = { sync: after, start: later, stop: later, move: worked && born < at + 1000, "sync?": later, "move?": worked }[kind];
    if (left && kind.endsWith("?")) doubt.add(id);
    return left && !kind.endsWith("?");
  });
}
// Ends all of that for certain, and no other process. It is the one place that sends a signal here; the sync that runs is stopped by `sync.cjs --stop`, which knows it by sync.pid. One of them can start another one meanwhile, so it looks again.
async function end(r) {
  for (let k = 0, all; k < 3 && (all = remains(r)).length; k++) for (const sign of ["SIGTERM", "SIGKILL"]) {
    const now = sign === "SIGTERM" ? all : remains(r).filter(p => all.some(a => a.id === p.id && a.born === p.born));
    for (const p of now) try { process.kill(p.id, sign); } catch { /* gone */ }
    for (let n = 0; n < 20 && now.some(p => alive(p.id)); n++) await sleep(100);
  }
}
let owed = false; // this process stopped a sync and started none since
const stop = () => { owed = true; return node(SYNC, "--stop").ok; };
process.on("exit", () => { if (owed) node(SYNC, "--start"); });
// Starts the sync and waits until it wrote live.js as version v: "", or why it does not run. A live.js from before the start says nothing, and a sync that
// another call ended is started once more.
async function start(v) {
  if (!mine()) return "another call goes on with it";
  const from = Date.now(), by = from + MS;
  keep(record(), "swap", { pid: process.pid, since: record().since || from });
  const wrote = () => { try { return fs.statSync(path.join(hub, "live.js")).mtimeMs >= from && live().syncVersion === v; } catch { return false; } };
  for (let tries = 0, pid, since = 0; ; await sleep(50)) {
    if (!tries || !alive(pid)) {
      if (tries++ > 1) return "its sync ended at once";
      const s = node(SYNC, "--start");
      owed = false, since = 0, pid = Number((s.out.match(/\(pid (\d+)\)/) || [])[1]);
      if (!s.ok) return `its sync did not start: ${s.out}`;
    }
    if (!since && wrote()) since = Date.now();
    if (since && Date.now() - since > MS / 30) return ""; // one that ends right after it wrote does not run
    if (!since && Date.now() > by) return `its sync (pid ${pid}) wrote no live.js`;
  }
}
// Back to the old version, from anywhere in the swap. Not while another session holds the Run: its own first script finds the record. The files come first, so
// that every sync that starts from here on is the old one. An old sync that does not end is left alone: this swap did not start it. `why` in the record:
// this failure is counted.
async function back(r, why) {
  if (held() === false) return r;
  r = keep(r, "swap", { pid: process.pid, asked: undefined, ...(!r.why && { why, failed: (r.failed || 0) + 1 }) });
  lay(SKILL, r.to);
  for (let k = 0, ended = false; k < 3 && !ended && mine(); k++) { ended = stop(); await end({ since: r.since }); }
  const no = await start(OWN), what = `the change-over to ${isCopy(String(r.to)) ? version(r.to) : "the newer version"} did not work: ${r.why}.`, left = [...doubt];
  if (!mine()) return record();
  return no ? keep(record(), "stuck", { said: `no sync: ${what} The files of ${OWN} are back, but no sync of this hub runs: ${no}. Tell the developer so in one sentence.`, doubt: left })
    : keep(record(), "failed", { said: `back: ${what} This hub runs ${OWN} as before, and its sync runs again.`, doubt: left });
}
// state.js names the new copy: only once its sync runs. The same text but for that one value.
function name(r) {
  if (held() !== true) return r;
  const file = path.join(hub, "state.js"), text = fs.readFileSync(file, "utf8"); // the key can stand in a comment or a sentence too: the one that counts is the one that is read
  const now = [...text.matchAll(/((?:\bskill|"skill"|'skill')\s*:\s*)(["'`])(?:(?!\2).)*\2/g)].map(m => text.slice(0, m.index) + m[1] + JSON.stringify(r.to) + text.slice(m.index + m[0].length)).find(t => topFields(t, ["skill"]).skill === r.to);
  if (!now) throw Error("state.js does not name its copy as plain text");
  put(file, now), node(path.join(r.to, "scripts/owncopy.cjs"), "--named", hub);
  return keep(r, "rest");
}
// The one detached process of a swap. It begins once the record names it, and looks at what is under way again after the old sync ended: what comes later is
// a file, or a message of Orca, that the new sync finds.
async function swap() {
  for (let k = 0; record().pid !== process.pid; k++) if (k > 100) return; else await sleep(50);
  if (held() !== true) return;
  let why = "", all = busy();
  const wait = () => keep(record(), "off", { said: `later: ${all.join("; ")}.` });
  if (!mine()) return;
  if (all.length) return wait();
  if (!stop() && mine()) return back(record(), "the old sync did not end");
  try {
    all = busy();
    if (!all.length) lay(record().to, SKILL);
    why = await start(all.length ? OWN : version(record().to));
  } catch (e) { why = e.message; }
  if (!mine()) return;
  if (why) return back(record(), why);
  if (all.length) return wait();
  name(keep(record(), "swapped", { pid: process.pid }));
}
// What a resume does and this hub still has to: asked of the new copy, whose script this is then.
function rest(r) {
  if (does === "--done") r = keep(r, "rest", { told: true });
  const hash = node(path.join(SKILL, "scripts/protocolhash.cjs")), turn = node(path.join(SKILL, "scripts/allow.cjs"), "turn", hub); // it fails where full checks take no turn, and no rule holds a line then
  const rules = (() => { try { return fs.readFileSync(path.join(hub, "protocol.md"), "utf8"); } catch { return ""; } })(), left = [];
  if (hash.ok && hash.out !== state().protocolFrom || turn.ok && !rules.includes(turn.out) || fs.existsSync(path.join(hub, "protocol.new.md"))) left.push("- Protocol, for each live worker.");
  if (!r.told && (!isCopy(r.from) || changed(r.from, SKILL).some(f => /^scripts\/(allow|mcpservers|hubcopy|turnline)\.cjs$/.test(f)))) left.push("- Allow list, for each live worker, and \"What High allows\" before it.");
  if (left.length) say(`left: this hub runs from ${SKILL} now, which is this skill's folder. Do these bullets of "Resume" in its SKILL.md, and then the last line:`, ...left, `then: ${line(SKILL, "--done")}`);
  put(MOVED, JSON.stringify({ version: OWN, at: Date.now(), self: r.asked ? json(MOVED).self : Date.now() })), drop(marks()), fs.rmSync(RECORD, { force: true });
  say(`done: this hub runs Vera ${OWN} now, from ${SKILL}. Say in one sentence to the developer that Vera ${OWN} runs and that everything goes on. Ask nothing.`);
}
async function main() {
  guard(hub);
  if (does === "--held") { const { v, after } = ahead(record()); say(JSON.stringify({ codex: ORIGIN?.client === "codex", version: v, after, line: line(SKILL) })); }
  const S = state(), copy = inForce(hub).copy;
  // A new session is opened at the developer's word alone: a compaction leaves the hub on its version.
  const tab = why => stay(TO ? `tab: ${why}. Move this hub to a new session, as references/update.md says.` : `none: ${why}. It stays on ${OWN} until the developer asks for the update.`);
  if (S.closed) { const r = record(); if (r.asked && !/^swap/.test(r.step) && held()) keep(r, r.step, { asked: undefined }); say("none: this hub is closed."); }
  if (!copy) tab("this hub has no copy of its own");
  const mine = held(), again = line(SKILL, ...args); // the same call, --to with it
  const UNKNOWN = `wait: Orca does not say who holds the Run. In Codex first do "The terminal's handle" and "The sandbox" of ${path.join(SKILL, "references/codex.md")}: then it does. Do nothing else for this hub until the first word is another one, and run this again: ${again}`;
  if (mine !== true) say(mine === false ? STOP() : UNKNOWN);
  let r = record();
  if (r.step === "read" && ["--read", "--swap"].includes(does) && isCopy(String(r.to))) {
    const all = parts(r.to).length, next = (Number(r.part) || 0) + 1;
    if (does === "--read" || next <= all) print(r, Math.min(Number(args[1]) || next, next, all));
    const child = spawn(process.execPath, [__filename, hub, "--child"], { detached: true, stdio: "ignore" });
    r = keep(r, "swap", { pid: child.pid }), child.unref();
  }
  const began = Date.now(), WAIT = `wait: the swap is still under way, and which text holds is not decided: do nothing for this hub until the first word is another one. Run this again: ${again}`, open = () => ["swap", "swapped", "stuck"].includes(r.step);
  if (open()) {
    while (open() && alive(r.pid) && Date.now() - r.at < GONE_MS) { if (Date.now() - began > 110000) say(WAIT); await sleep(50); r = record(); }
    if (open() && !(r.said && r.at >= began)) { // its process is gone, or slept
      await end({ pid: r.pid, at: r.at }), r = record();
      if (open()) r = r.step === "swapped" && isCopy(String(r.to)) ? name(r) : await back(r, "it was cut off");
    }
    if (/^swap/.test(r.step)) { const now = held(); say(now ? WAIT : now === false ? STOP() : UNKNOWN); } // another call goes on with it
    for (const id of Array.isArray(r.doubt) ? r.doubt : []) doubt.add(id); // the process of the swap could not say it
    if (r.said && !(does === "--drop" && r.step === "off")) stay(String(r.said).replace(/\s+/g, " ").slice(0, 600), ...(r.step === "off" ? [`Nothing was changed: this skill's folder is ${SKILL}.`, ...wanted(r.asked)] : []),
      ...(r.step === "stuck" ? [`At your next event run this, it tries once more: ${line(SKILL)}`] : []));
  }
  if (r.step === "rest" && isCopy(String(r.to))) {
    if (nameOf(String(r.to)) === nameOf(SKILL)) return rest(r);
    const next = node(path.join(r.to, "scripts/move.cjs"), hub); // state.js named the new copy: this script is the old one's
    say(...(next.out || next.err).split("\n"));
  }
  if (["copy", "read", "rest"].includes(r.step)) r = keep(r, "off"); // it starts again
  const { to, v, can, failed, after } = ahead(r);
  TO = does !== "--drop" && [TO, r.asked].find(a => parse(a) && newer(parse(a), parse(OWN))) || "";
  const lacks = TO && (!v || newer(parse(TO), parse(v))), asked = (lacks || can && failed < 2) && TO || undefined; // none once `tab:` answers it
  if (r.asked !== asked) r = keep(r, r.step, { asked });
  if (does === "--drop") stay("none: no request of the developer to change over is left.");
  if (lacks) stay(`install: the client holds no ${TO} yet. Run ${commands()}, as references/update.md says, and then this again: ${line(SKILL, "--to", TO)}`);
  if (!v) stay(`none: this hub runs ${OWN}, and the client holds nothing newer.`);
  if (!can) tab(`a hub of ${OWN} cannot change over to ${v} in its session`);
  if (failed > 1) tab(`the change-over to ${v} failed twice`);
  if (!TO && failed) stay(`none: the change-over to ${v} failed. This hub goes there only when the developer asks for it.`);
  if (!TO && Date.now() < after) stay(`none: this hub changed over by itself less than 12 hours ago. It goes to ${v} later, or when the developer asks for it.`);
  const all = busy();
  if (all.length) stay(`later: ${all.join("; ")}.`, ...wanted(TO));
  r = keep({ from: SKILL, run: S.runId, term: process.env.ORCA_TERMINAL_HANDLE, failed, to: failed ? r.to : undefined, asked: TO || undefined }, "copy"); // `to`: which one failed
  const [, word, folder] = node(path.join(to, "scripts/owncopy.cjs"), to).out.match(/^(\w+): (.*)/) || [];
  if (word !== "copy") { keep(r, "off", { asked: undefined }); tab(`no copy of ${v} could be made (${folder})`); }
  fs.mkdirSync(READ, { recursive: true }), fs.writeFileSync(path.join(READ, `${Date.now()}-${process.pid}`), SKILL);
  print({ ...r, to: folder }, 1);
}
(does === "--child" ? swap() : main()).catch(e => { console.error(`move.cjs: ${e.message}`); if (older().length) console.log(OLDER); process.exitCode = 1; });
