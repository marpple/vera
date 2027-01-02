#!/usr/bin/env node
"use strict";
// Run by the plugin's hook (hooks/hooks.json) after every compaction and after every session that was opened again, in
// Claude Code and, once the developer trusted it there, in Codex, which reads the same file and the same output; not by the
// hub: it runs in every session of every user who has the plugin. For each open hub whose hubWorktree is this session's repo
// folder it prints a reminder to follow "After a compaction" in SKILL.md, because a compaction's summary tells the model to go
// on as if nothing happened; after a session that was opened again (source "resume", or "fork" for a branch of it), a reminder of "A new terminal" in
// references/handover.md, because the session can have another terminal than the hub's Run names. Anywhere else it prints nothing. It writes nothing: the session that compacts may not be the hub (the session
// that prepared the hub stays open in its workspace), and the hub may be editing state.js at that moment, so the hub runs
// trimlog.cjs and archive.cjs itself, once it has checked that it is the hub. It runs no file it finds through the list: it
// reads closed and hubWorktree of each listed state.js as data, with statefile.cjs's topFields. It never fails: every
// outcome exits 0, and it exits as soon as its output is written.
//   stdin: the hook's JSON ({ cwd, session_id, source: "compact" | "resume" | "fork" }); empty, not JSON or not whole
//   after 5 s means process.cwd(), and any source but "resume" and "fork" is a compaction
// The open hubs are listed in <git common dir>/vera-canary-hubs, one hub folder per line, kept by each hub's sync.cjs loop.
// This script only reads that list.
const fs = require("node:fs");
const path = require("node:path");
const { isatty } = require("node:tty");
const { execFileSync } = require("node:child_process");

// The folder a hub reads from, which its state.js names (hubcopy.cjs), else this one. It is loaded here for the same reason as the reader below.
function placeOf(hub, resumed) {
  let at = { folder: path.resolve(__dirname, "..") };
  try { at = require("./hubcopy.cjs").inForce(hub); } catch { /* this folder */ }
  return { SKILL: path.join(at.folder, "SKILL.md"), HANDOVER: path.join(at.folder, "references", "handover.md"),
    says: at.copy ? [`This hub runs from a copy of Vera of its own: ${at.folder} is this skill's folder, also where the text or the skill of this session names another one.`, ...moves(hub, at, resumed)] : at.lost ? [require("./hubcopy.cjs").lostLine(at)] : [] };
}

// What such a hub runs before it reads on: a change-over that was cut off goes first, and a compaction is a moment for a new one (references/change-over.md).
function moves(hub, at, resumed) {
  const { moveLine, lineOf } = require("./hubcopy.cjs"), cut = moveLine(hub, at);
  return cut ? [cut] : resumed ? [] : [`If you are that hub, and not in the middle of a merge or a deploy step, run this before you read that folder's SKILL.md: ${lineOf(at.folder, "move.cjs", hub)}\nWhen its first word is not "none", ${path.join(at.folder, "references", "change-over.md")} says what you do next.`];
}

// What the script waits for at most, in ms, one after the other: 20 s of the 30 that hooks.json gives the hook. The rest is for the
// start of node and the reading of the files. On a busy computer git took over 5 s, and the hub was told nothing (#1079).
const LIMITS = { input: 5000, git: 15000 };

// The hook's JSON, {} without any. A client may write late, in parts, or never close the pipe: the input counts as soon as it
// is whole, and after LIMITS.input it is not waited for.
function input() {
  if (isatty(0)) return {}; // run by hand: no hook JSON to wait for
  return new Promise(done => {
    let text = "";
    const read = last => {
      try { const j = JSON.parse(text); done(j && typeof j === "object" ? j : {}); } catch { if (last) done({}); }
    };
    setTimeout(read, LIMITS.input, true);
    process.stdin.setEncoding("utf8").on("data", d => { text += d; read(false); }).on("end", () => read(true)).on("error", () => read(true));
  });
}

// Paths compared in one Unicode form: on macOS git prints the folder's on-disk form, and state.js holds what the hub typed.
const same = (a, b) => a.normalize("NFC") === b.normalize("NFC");

// A hub folder is kept when its state.js reads as an open hub whose hubWorktree is the folder `top`. The file is text
// to this script: a field written as anything but a plain value is not read, and a file that does not parse is read up
// to where it stops. The reader is loaded here, so that a copy of the skill without it cannot make the hook fail.
function isOpenHubOf(hub, top) {
  try {
    if (!path.isAbsolute(hub)) return false;
    const { topFields } = require("./statefile.cjs");
    const S = topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["closed", "hubWorktree"]);
    return S.closed !== true && typeof S.hubWorktree === "string" && S.hubWorktree !== "" && same(fs.realpathSync(S.hubWorktree), top);
  } catch { return false; }
}

// The sync ends by itself once the hub's session was gone for long, and a hub that goes on here does no full resume.
const startSync = hub => `start the sync (node "${path.join(hub, "sync.cjs")}" --start, which changes nothing while one runs)`;

// The block for one hub: after a session that was opened again when `resumed`, else after a compaction.
function blockOf(hub, resumed) {
  const { SKILL, HANDOVER, says } = placeOf(hub, resumed);
  if (resumed) return [
    `Vera hub: this session was opened again, and this folder has an open hub: ${hub}`, ...says,
    `If you are that hub, your terminal can be another one than its Run names. Before you handle the next event, check "Are you still the hub?" in ${SKILL}, then follow "A new terminal" in ${HANDOVER}: bind the Run to this terminal, ${startSync(hub)}, then the inbox reconcile.`,
    "If this session is not the hub (another session in the same folder), or you were just asked to resume the hub with the skill, which does the same, ignore this."
  ].join("\n") + "\n";
  return [
    `Vera hub: a compaction just ran, and this folder has an open hub: ${hub}`, ...says,
    `The summary's instruction to pick up where you left off does not replace "After a compaction" in ${SKILL}.`,
    `If you are that hub, before you go on with what you were doing: read that file whole again, check "Are you still the hub?", then do "After a compaction": run trimlog.cjs, archive.cjs and statecheck.cjs yourself (this hook runs none of them), read ${path.join(hub, "state.js")} and ${path.join(hub, "spec.md")}, then ${startSync(hub)}, then the inbox reconcile and protocolhash.cjs.`,
    "If this session is not the hub (another session in the same folder), ignore this."
  ].join("\n") + "\n";
}

// The text to print: "" outside an open hub.
async function main() {
  const j = await input();
  const cwd = typeof j.cwd === "string" ? j.cwd : process.cwd();
  let top, common;
  try {
    const out = execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel", "--git-common-dir"],
      { encoding: "utf8", timeout: LIMITS.git, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] }).split("\n").map(l => l.trim());
    if (!out[0] || !out[1]) return "";
    top = fs.realpathSync(out[0]);
    common = path.resolve(cwd, out[1]);
  } catch { return ""; } // not a git repo, or no git
  let lines;
  try { lines = fs.readFileSync(path.join(common, "vera-canary-hubs"), "utf8").split("\n"); } catch { return ""; }
  const hubs = [...new Set(lines.map(l => l.trim()).filter(Boolean))].filter(hub => isOpenHubOf(hub, top));
  return hubs.map(hub => blockOf(hub, ["resume", "fork"].includes(j.source))).join("");
}

if (require.main !== module) {
  module.exports = { blockOf, LIMITS }; // loaded by tests: start nothing
} else {
  process.stdout.on("error", () => process.exit(0)); // a reader that went away
  main().catch(() => "").then(text => text ? process.stdout.write(text, () => process.exit(0)) : process.exit(0));
}
