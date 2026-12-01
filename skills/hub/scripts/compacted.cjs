#!/usr/bin/env node
"use strict";
// Run by the plugin's Claude Code hook (hooks/hooks.json) after every compaction, not by the hub: it runs in every session
// of every user who has the plugin. For each open hub whose hubWorktree is this session's repo folder it runs trimlog.cjs
// and prints a reminder to follow "After a compaction" in SKILL.md, because a compaction's summary tells the model to go
// on as if nothing happened. Anywhere else it prints nothing. It never fails: every outcome exits 0.
//   stdin: the hook's JSON ({ cwd, session_id, source: "compact" }); empty or not JSON means process.cwd()
// The open hubs are listed in <git common dir>/vera-hubs, one hub folder per line, kept by each hub's sync.cjs loop.
// This script only reads that list.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawnSync } = require("node:child_process");

const SKILL = path.resolve(__dirname, "..", "SKILL.md");
const TRIMLOG = path.join(__dirname, "trimlog.cjs");

function input() {
  if (process.stdin.isTTY) return {}; // run by hand: no hook JSON to wait for
  try {
    const j = JSON.parse(fs.readFileSync(0, "utf8"));
    return j && typeof j === "object" ? j : {};
  } catch { return {}; }
}

// A hub folder is kept when its state.js reads as an open hub whose hubWorktree is the folder `top`.
function isOpenHubOf(hub, top) {
  try {
    if (!path.isAbsolute(hub)) return false;
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ctx, { timeout: 1000 });
    const S = ctx.window.HUB_STATE;
    return !!S && typeof S === "object" && S.closed !== true && typeof S.hubWorktree === "string" && S.hubWorktree !== "" &&
      fs.realpathSync(S.hubWorktree) === top;
  } catch { return false; }
}

function main() {
  const j = input();
  const cwd = typeof j.cwd === "string" ? j.cwd : process.cwd();
  let top, common;
  try {
    const out = execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel", "--git-common-dir"],
      { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).split("\n").map(l => l.trim());
    if (!out[0] || !out[1]) return;
    top = fs.realpathSync(out[0]);
    common = path.resolve(cwd, out[1]);
  } catch { return; } // not a git repo, or no git
  let lines;
  try { lines = fs.readFileSync(path.join(common, "vera-hubs"), "utf8").split("\n"); } catch { return; }
  const hubs = [...new Set(lines.map(l => l.trim()).filter(Boolean))].filter(hub => isOpenHubOf(hub, top));
  const blocks = hubs.map(hub => {
    let first = "";
    try {
      const r = spawnSync(process.execPath, [TRIMLOG, hub], { encoding: "utf8", timeout: 20000, stdio: ["ignore", "pipe", "ignore"] });
      first = String(r.stdout || "").split("\n")[0].trim();
    } catch {}
    return [
      `Vera hub: a compaction just ran, and this folder has an open hub: ${hub}`,
      `The summary's instruction to pick up where you left off does not replace "After a compaction" in ${SKILL}.`,
      `If you are that hub, before you go on with what you were doing: read that file whole again, then ${path.join(hub, "state.js")} and ${path.join(hub, "spec.md")}, then do the rest of that paragraph (the inbox reconcile and protocolhash.cjs).`,
      `trimlog.cjs already ran: ${first || "trimlog.cjs did not run"}`,
      "If this session is not the hub (another session in the same folder), ignore this."
    ].join("\n") + "\n";
  });
  if (blocks.length) process.stdout.write(blocks.join(""));
}

try { main(); } catch {}
process.exitCode = 0;
