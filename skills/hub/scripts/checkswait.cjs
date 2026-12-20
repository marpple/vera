#!/usr/bin/env node
"use strict";
// Waits for a pull request's checks after its branch was updated, so the hub does not have to:
//   node <this skill's folder>/scripts/checkswait.cjs <repo path> <pr> [--timeout-ms <n>]
// It runs `gh pr view <pr> --json headRefOid,mergeStateStatus,statusCheckRollup` in the repo path, and again every 15 s,
// until GitHub computed the merge state and every check at the head has a conclusion; then it prints one line and exits.
// Exit 0: "ok: <head>, <mergeStateStatus>": every check concluded and passed, and the state is not BEHIND. Any other computed
//   state is one the merge preflight goes on from: it reads BLOCKED, DIRTY, and the rest itself.
// Exit 1: "behind: <head>": the branch is behind its base. Or "failed: <name> (<conclusion>), ...; at <head>, <state>": every
//   check whose newest entry concluded without passing. The script cannot tell which checks the branch requires.
// Exit 3: "waiting: after <n> ms at <head>: ...": the timeout came first (30 minutes), with what had not concluded.
// Exit 2: "cannot check: <reason>": the command or gh did not answer, which says nothing about the checks. A gh call that
//   does not end within 60 s is ended and is this answer.
// Never an answer: a state GitHub has not computed (UNKNOWN, or none), an empty rollup (GitHub shows none right after a push,
// so a pull request with no check at all ends in waiting:), and a check with no conclusion yet.
// A check passed when its conclusion is SUCCESS, NEUTRAL, or SKIPPED. An entry is a check run (status, conclusion) or a status
// context (state). When one name has several entries, the newest counts: the one with the latest startedAt, where an entry
// with no start time (gh gives year 1 for a run still queued) is newer than any that started, and of two alike, the later
// one in the rollup.
// The wait between two questions, the timeout, and the time one gh call may take are VERA_CHECKSWAIT_INTERVAL_MS,
// VERA_CHECKSWAIT_TIMEOUT_MS (or --timeout-ms), and VERA_CHECKSWAIT_GH_TIMEOUT_MS in the environment.
// It runs no merge and no update-branch, no gh command but pr view, and writes nothing.
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");

const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"], STILL = ["PENDING", "EXPECTED"], FIELDS = ["headRefOid", "mergeStateStatus", "statusCheckRollup"];
// One line: a line break or another control character in a value from gh becomes a space, so no value starts a line.
const say = (code, word, line) => { console.log(`${word}: ${line.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")}`); process.exit(code); };
const cannot = why => say(2, "cannot check", why);
const USAGE = "usage: node checkswait.cjs <repo path> <pr> [--timeout-ms <n>]";
const ms = (v, fallback) => v === undefined || v === "" ? fallback : /^\d+$/.test(v) ? Number(v) : cannot(USAGE);

const args = process.argv.slice(2), env = process.env;
let timeoutArg = env.VERA_CHECKSWAIT_TIMEOUT_MS;
const flag = args.indexOf("--timeout-ms");
if (flag >= 0) [timeoutArg] = args.splice(flag, 2).slice(1).concat([""]);
const [repoPath, n] = args;
if (args.length !== 2 || !repoPath || !/^[1-9]\d*$/.test(n) || (flag >= 0 && !timeoutArg)) cannot(USAGE);
const interval = ms(env.VERA_CHECKSWAIT_INTERVAL_MS, 15000), ghTimeout = ms(env.VERA_CHECKSWAIT_GH_TIMEOUT_MS, 60000);
const timeout = ms(timeoutArg, 30 * 60000);
if (!fs.statSync(repoPath, { throwIfNoEntry: false })?.isDirectory()) cannot(`no folder at ${repoPath}`);

function view() {
  const r = spawnSync("gh", ["pr", "view", n, "--json", FIELDS.join(",")], { cwd: repoPath, encoding: "utf8", timeout: ghTimeout, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === "ETIMEDOUT") cannot(`gh pr view ${n} did not answer within ${ghTimeout} ms`);
  if (r.error || r.status !== 0) cannot(`gh pr view ${n} failed: ${r.error ? r.error.message : (r.stderr || r.stdout).trim().split("\n")[0] || `exit ${r.status}`}`);
  let pr = null;
  try { pr = JSON.parse(r.stdout); } catch {}
  if (!pr || typeof pr.headRefOid !== "string" || !pr.headRefOid || !Array.isArray(pr.statusCheckRollup) || (pr.mergeStateStatus != null && typeof pr.mergeStateStatus !== "string"))
    cannot(`gh pr view ${n} did not answer with headRefOid, mergeStateStatus, and statusCheckRollup`);
  return pr;
}

// The newest entry of each name, with its result: a conclusion, or "" while it has none.
function checks(rollup) {
  const started = c => !c.startedAt || c.startedAt.startsWith("0001-") ? Infinity : Date.parse(c.startedAt) || 0;
  const newest = new Map();
  rollup.filter(c => c && typeof c === "object").forEach(c => {
    const name = String(c.name || c.context || "a check with no name"), old = newest.get(name);
    if (!old || started(c) >= started(old)) newest.set(name, c);
  });
  return [...newest].map(([name, c]) => {
    const context = c.__typename === "StatusContext" || (c.state !== undefined && c.status === undefined);
    const result = context ? (STILL.includes(c.state) ? "" : c.state || "") : c.status === "COMPLETED" ? c.conclusion || "" : "";
    return { name, result };
  });
}

const start = Date.now(), deadline = start + timeout, pause = new Int32Array(new SharedArrayBuffer(4));
for (;;) {
  const pr = view(), state = pr.mergeStateStatus || "", all = checks(pr.statusCheckRollup);
  const open = all.filter(c => !c.result), computed = state && state !== "UNKNOWN";
  if (computed && all.length && !open.length) {
    if (state === "BEHIND") say(1, "behind", pr.headRefOid);
    const failed = all.filter(c => !PASSED.includes(c.result));
    if (failed.length) say(1, "failed", `${failed.map(c => `${c.name} (${c.result})`).join(", ")}; at ${pr.headRefOid}, ${state}`);
    say(0, "ok", `${pr.headRefOid}, ${state}`);
  }
  const now = Date.now();
  if (now >= deadline) {
    const why = [computed ? "" : "the merge state is not computed yet", all.length ? "" : "no check has reported yet", open.length ? `not concluded: ${open.map(c => c.name).join(", ")}` : ""];
    say(3, "waiting", `after ${timeout} ms at ${pr.headRefOid}: ${why.filter(Boolean).join("; ")}`);
  }
  Atomics.wait(pause, 0, 0, Math.min(interval, deadline - now));
}
