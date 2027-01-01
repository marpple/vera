#!/usr/bin/env node
"use strict";
// Changes a running hub over to a newer version of this skill in its own session (references/change-over.md). It installs nothing: it goes from the
// copy in `skill` to the newest version the client holds.
//   node <this skill's folder>/scripts/move.cjs <hub> [--to <version>]   --to: the version the developer said yes to
//   ... move.cjs <hub> --swap      once the hub read what read: named
//   ... move.cjs <hub> --done      once it did what left: named
// The first word of what it prints says what the hub does next; the reference has the table.
// The record is move.json in the hub folder: { from, to: the two copies, step, run, term, at, failed, said, pid }. Its steps:
//   copy      the new copy is made                                    cut off: it starts again
//   read      the hub reads, and everything is still of the old version   the same
//   swap      the process `pid` stops the sync, lays the templates and starts the new sync   cut off: back to the old ones
//   swapped   the new sync runs                                       cut off: forward, and never back from here on
//   rest      state.js names the new copy; what a resume does is left. The script of the new copy does this step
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
const { guard, inForce, isCopy, lineOf } = require("./hubcopy.cjs");
const { parse, newer, ROOT, commands } = require("./latest.cjs");
const { topFields, writeTemp, rename } = require("./statefile.cjs");

// The oldest version a running hub can change over from to this one. A release that cannot be reached in one session, such as one that needs another layout
// of state.js, puts its own version here: a hub of an older version then moves to a new session.
const FROM = "0.0.0";
if (require.main !== module) { module.exports = { FROM }; return; }

const [dir, ...args] = process.argv.slice(2), TO = args[0] === "--to" ? args[1] : "", does = args[0] || "";
if (!dir || dir.startsWith("-") || !["", "--to", "--swap", "--done", "--child"].includes(does) || does === "--to" && !parse(TO)) { console.error("usage: node move.cjs <hub> [--to <version> | --swap | --done]"); process.exit(2); }
const hub = path.resolve(dir), RECORD = path.join(hub, "move.json"), SYNC = path.join(hub, "sync.cjs"), MS = Number(process.env.VERA_MOVE_MS) || 60000, GONE_MS = MS + 300000;
const say = (...lines) => { console.log(lines.join("\n")); process.exit(0); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const put = (file, text) => rename(writeTemp(file, text, []), file);
const node = (...a) => { const r = spawnSync(process.execPath, a, { encoding: "utf8", cwd: process.cwd() }); return { ok: r.status === 0, out: String(r.stdout).trim(), err: String(r.stderr).trim() }; };
const line = (folder, ...more) => lineOf(folder, "move.cjs", hub, ...more);
const version = folder => { try { return fs.readFileSync(path.join(folder, "VERSION"), "utf8").trim(); } catch { return "the newer version"; } }, OWN = version(SKILL);
const state = () => topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["closed", "runId", "skill", "protocolFrom"]);
const record = () => json(RECORD), keep = (r, step, more) => { const now = { ...r, pid: undefined, said: undefined, ...more, step, at: Date.now() }; put(RECORD, JSON.stringify(now)); return now; };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
// Whether this terminal holds the hub's Run: null when Orca does not say.
function held() {
  const r = spawnSync("orca", ["orchestration", "run-current", "--json"], { encoding: "utf8", timeout: 15000 });
  try { return JSON.parse(r.stdout).result.runId === state().runId; } catch { return null; }
}
const STOP = `stop: this terminal does not hold the Run of ${hub}, so nothing more was written. Do nothing to this hub: references/handover.md, "One hub session at a time", and for a session that Orca opened again "A new terminal".`;
const busy = () => { const r = node(SYNC, "--busy"); return r.ok ? r.out.split("\n").filter(Boolean) : ["what is under way cannot be read"]; };

// The newest version the client holds: beside the folder the copy came from or, where the hub goes on under another account, in that one's home, and none
// that the client put away.
function newest() {
  const beside = path.dirname(ROOT), home = ORIGIN && ORIGIN.client === "codex" ? process.env.CODEX_HOME || path.join(os.homedir(), ".codex") : process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  const list = at => { try { return fs.readdirSync(at).filter(parse).map(v => path.join(at, v)); } catch { return []; } };
  return [...list(beside), ...list(path.join(home, "plugins/cache", path.basename(path.dirname(beside)), path.basename(beside)))].filter(v => fs.existsSync(path.join(v, "skills/hub/SKILL.md")) && !fs.existsSync(path.join(v, ".orphaned_at")))
    .sort((a, b) => newer(parse(path.basename(a)), parse(path.basename(b))) ? -1 : 1).map(v => path.join(v, "skills/hub"))[0];
}
const sums = folder => json(path.join(folder, "..", "origin.json")).files || {};
const changed = (from, to) => { const a = sums(from), b = sums(to); return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(f => a[f] !== b[f] && !f.endsWith("/") && f !== "VERSION").sort(); };

// The templates of one copy in the place of the other's. state.js is the hub's own. Each file is there whole at every moment.
function lay(to, from) {
  const of = folder => { try { return fs.readdirSync(path.join(folder, "templates")).filter(f => f !== "state.js"); } catch { return []; } };
  for (const f of of(to)) put(path.join(hub, f), fs.readFileSync(path.join(to, "templates", f)));
  for (const f of of(from)) if (!of(to).includes(f)) fs.rmSync(path.join(hub, f), { force: true });
}
const live = () => { try { const s = fs.readFileSync(path.join(hub, "live.js"), "utf8"); return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)); } catch { return {}; } };
// Back to the old version, from anywhere in the swap. Not while another session holds the Run: its own first script finds the record.
function back(r, why) {
  if (held() === false) return r;
  for (let k = 0; k < 3 && !node(SYNC, "--stop").ok; k++);
  lay(SKILL, r.to);
  const s = node(SYNC, "--start");
  return keep(r, "failed", { failed: (r.failed || 0) + 1, said: `back: the change-over to ${isCopy(String(r.to)) ? version(r.to) : "the newer version"} did not work: ${why}. This hub runs ${OWN} as before, and its sync ${s.ok ? "runs again" : `did not start: ${s.out}`}.` });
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
  let r = record(), why = "";
  if (held() !== true) return;
  const wait = all => keep(r, "off", { said: `later: ${all.join("; ")}.` });
  let all = busy();
  if (all.length) return wait(all);
  if (!node(SYNC, "--stop").ok) return back(r, "the old sync did not end");
  try {
    if ((all = busy()).length) return node(SYNC, "--start"), wait(all);
    lay(r.to, SKILL);
    const s = node(SYNC, "--start"), pid = Number((s.out.match(/pid (\d+)/) || [])[1]), by = Date.now() + MS;
    let since = 0; // when it was first seen to write: one that ends right after that is none
    if (!s.ok) why = `its sync did not start: ${s.out}`;
    while (!why && !(since && Date.now() - since > MS / 30)) {
      if (!since && live().syncVersion === version(r.to)) since = Date.now();
      if (!alive(pid)) why = "its sync ended at once"; else if (!since && Date.now() > by) why = "its sync wrote no live.js"; else await sleep(50);
    }
  } catch (e) { why = e.message; }
  if (why) return back(r, why);
  name(keep(r, "swapped", { pid: process.pid }));
}
// What a resume does and this hub still has to: asked of the new copy, whose script this is then.
function rest(r) {
  if (does === "--done") r = keep(r, "rest", { told: true });
  const hash = node(path.join(SKILL, "scripts/protocolhash.cjs")), turn = node(path.join(SKILL, "scripts/allow.cjs"), "turn", hub).out;
  const rules = (() => { try { return fs.readFileSync(path.join(hub, "protocol.md"), "utf8"); } catch { return ""; } })(), left = [];
  if (hash.ok && hash.out !== state().protocolFrom || !rules.includes(turn) || fs.existsSync(path.join(hub, "protocol.new.md"))) left.push("- Protocol, for each live worker.");
  if (!r.told && (!isCopy(r.from) || changed(r.from, SKILL).some(f => /^scripts\/(allow|mcpservers|hubcopy|turnline)\.cjs$/.test(f)))) left.push("- Allow list, for each live worker, and \"What High allows\" before it.");
  if (left.length) say(`left: this hub runs from ${SKILL} now, which is this skill's folder. Do these bullets of "Resume" in its SKILL.md, and then the last line:`, ...left, `then: ${line(SKILL, "--done")}`);
  fs.rmSync(RECORD, { force: true });
  say(`done: this hub runs Vera ${OWN} now, from ${SKILL}. Say in one sentence to the developer that Vera ${OWN} runs and that everything goes on. Ask nothing.`);
}
async function main() {
  guard(hub);
  const S = state(), copy = inForce(hub).copy;
  // A new session is opened at the developer's word alone: a compaction leaves the hub on its version.
  const tab = why => say(TO ? `tab: ${why}. Move this hub to a new session, as references/update.md says.` : `none: ${why}. It stays on ${OWN} until the developer asks for the update.`);
  if (S.closed) say("none: this hub is closed.");
  if (!copy) tab("this hub has no copy of its own");
  const mine = held(), UNKNOWN = `later: Orca does not say who holds the Run. Until it does, do nothing to this hub, and then run: ${line(SKILL)}`;
  if (mine !== true) say(mine === false ? STOP : UNKNOWN);
  let r = record();
  if (r.step === "read" && does === "--swap" && isCopy(String(r.to))) {
    const child = spawn(process.execPath, [__filename, hub, "--child"], { detached: true, stdio: "ignore" });
    r = keep(r, "swap", { pid: child.pid }), child.unref();
  }
  const began = Date.now(), swaps = () => r.step === "swap" || r.step === "swapped";
  if (swaps()) {
    while (swaps() && alive(r.pid) && Date.now() - r.at < GONE_MS) { if (Date.now() - began > 110000) say(`wait: the swap is still under way. Run this again: ${line(SKILL)}`); await sleep(50); r = record(); }
    if (swaps()) r = r.step === "swapped" && isCopy(String(r.to)) ? name(r) : back(r, "it was cut off"); // its process is gone
    if (swaps()) say(held() === false ? STOP : UNKNOWN);
    if (r.said) say(String(r.said).replace(/\s+/g, " ").slice(0, 600), r.step === "failed" ? `Read ${path.join(SKILL, "SKILL.md")} whole again: it holds, and the newer text does not.` : `Nothing was changed: this skill's folder is ${SKILL}, and its text holds.`);
  }
  if (r.step === "rest" && isCopy(String(r.to))) {
    if (nameOf(String(r.to)) === nameOf(SKILL)) return rest(r);
    const next = node(path.join(r.to, "scripts/move.cjs"), hub); // state.js named the new copy: this script is the old one's
    say(next.out || next.err);
  }
  if (["copy", "read", "rest"].includes(r.step)) r = keep(r, "off"); // it starts again
  const to = newest(), v = to && version(to);
  if (TO && newer(parse(TO), parse(OWN)) && (!v || newer(parse(TO), parse(v)))) say(`install: the client holds no ${TO} yet. Run ${commands()}, as references/update.md says, and then this again: ${line(SKILL, "--to", TO)}`);
  if (!v || !newer(parse(v), parse(OWN))) say(`none: this hub runs ${OWN}, and the client holds nothing newer.`);
  let from; try { from = require(path.join(to, "scripts/move.cjs")).FROM; } catch { /* a version without this script */ }
  if (!parse(from) || newer(parse(from), parse(OWN))) tab(`a hub of ${OWN} cannot change over to ${v} in its session`);
  const failed = nameOf(String(r.to)).replace(/-.*/, "") === v && r.failed || 0;
  if (failed > 1) tab(`the change-over to ${v} failed twice`);
  const all = busy();
  if (all.length) say(`later: ${all.join("; ")}.`);
  r = keep({ from: SKILL, run: S.runId, term: process.env.ORCA_TERMINAL_HANDLE, failed }, "copy");
  const [, word, folder] = node(path.join(to, "scripts/owncopy.cjs"), to).out.match(/^(\w+): (.*)/) || [];
  if (word !== "copy") { fs.rmSync(RECORD, { force: true }); tab(`no copy of ${v} could be made (${folder})`); }
  keep(r, "read", { to: folder });
  say(`read: ${path.join(folder, "SKILL.md")} whole. Until the swap is done this skill's folder stays ${SKILL}.`, `changed: ${changed(SKILL, folder).join(", ") || "only the version"}`, `then: ${line(SKILL, "--swap")}`);
}
(does === "--child" ? swap() : main()).catch(e => { console.error(`move.cjs: ${e.message}`); process.exitCode = 1; });
