#!/usr/bin/env node
"use strict";
// Waits for a pull request's checks after its branch was updated, so the hub does not have to:
//   node <this skill's folder>/scripts/checkswait.cjs <repo path> <pr> [--after <old head>] [--timeout-ms <n>]
// It runs `gh pr view <pr> --json headRefOid,mergeStateStatus,statusCheckRollup` in the repo path, and again every 15 s,
// until GitHub computed the merge state and every check at the head has a conclusion; then it prints one line and exits.
// Exit 0: "ok: <head>, <mergeStateStatus>": every check concluded and passed, and the state is not BEHIND, in two answers in a
//   row at least 15 s apart with the same head and the same checks. A check not created yet (a job behind `needs`, an app that
//   reports late) is not in the rollup, and the script cannot see it: the second answer gives it that long to appear. The state
//   is a hint: the merge preflight reads BLOCKED, DIRTY, and the rest itself.
// Exit 1: "behind: <head>": the branch is behind its base. Or "failed: <check> (<conclusion>), ...; at <head>, <state>": every
//   entry that counts (below) and concluded without passing. The script cannot tell which checks the branch requires.
// Exit 3: "waiting: after <n> ms at <head>: ...": the timeout came first (30 minutes), with what had not concluded and its status.
// Exit 2: "cannot check: <reason>": the command or gh did not answer, which says nothing about the checks. A gh call that
//   does not end within 60 s is ended and is this answer.
// Exit 4: "ended: the session that started this is gone": nobody is left to hear an answer (owner.cjs). It looks for that every 2 seconds.
// Never an answer: a state GitHub has not computed (UNKNOWN, or none), an empty rollup (GitHub shows none right after a push,
// so a pull request with no check at all ends in waiting:), a check with no conclusion yet, and with --after, any answer whose
// head is that old head (GitHub may show the update a moment late).
// A check passed when its conclusion is SUCCESS, NEUTRAL, or SKIPPED. An entry is a check run (status, conclusion), named
// "<workflowName> / <name>" when it has a workflow, or a status context (state), named by its context. When one check has
// several entries, all count but those of a run that a newer one replaced, whose own entries of this check all started later: two
// jobs of one workflow run may share a name, two runs may overlap (the rollup does not name the event, so a push run and a
// pull_request run of one workflow are two runs of one check), and one that failed or still runs must not hide behind another. A
// run whose entries of this check were all skipped replaces none: it ran nothing, so it says nothing about the one before. The
// link of a check run (detailsUrl) names its workflow run; an entry whose link names none is a run of its own. An entry started at
// its startedAt, or completedAt for a completed one that never started; one not completed with no start time (gh gives year 1 for a
// run still queued) is later than any that started. A rerun starts later, in the same workflow run: should GitHub list the attempt
// before it too, both count.
// The wait between two questions, the timeout, and the time one gh call may take are VERA_CHECKSWAIT_INTERVAL_MS,
// VERA_CHECKSWAIT_TIMEOUT_MS (or --timeout-ms), and VERA_CHECKSWAIT_GH_TIMEOUT_MS in the environment.
// It runs no merge and no update-branch, no gh command but pr view, and writes nothing.
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const { findOwner, ownerGone, OWNER_GONE } = require("./owner.cjs");

const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"], STILL = ["PENDING", "EXPECTED"], FIELDS = ["headRefOid", "mergeStateStatus", "statusCheckRollup"];
// One line: a line break or another control character in a value from gh becomes a space, so no value starts a line.
const say = (code, word, line) => { console.log(`${word}: ${line.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")}`); process.exit(code); };
const cannot = why => say(2, "cannot check", why);
const USAGE = "usage: node checkswait.cjs <repo path> <pr> [--after <old head>] [--timeout-ms <n>]";
const ms = (v, fallback) => v === undefined || v === "" ? fallback : /^\d+$/.test(v) ? Number(v) : cannot(USAGE);

const env = process.env, opts = {}, args = [];
// With one of these set, gh colours its JSON, into a pipe too, and nothing here could read it.
const { CLICOLOR_FORCE, GH_FORCE_TTY, ...ghEnv } = env;
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  if (a[i] === "--after" || a[i] === "--timeout-ms") { if (i + 1 >= a.length) cannot(USAGE); opts[a[i]] = a[++i]; } else args.push(a[i]);
}
const [repoPath, n] = args, after = opts["--after"];
if (args.length !== 2 || !repoPath || !/^[1-9]\d*$/.test(n) || (after !== undefined && !/^[0-9a-f]{40,64}$/.test(after)) || opts["--timeout-ms"] === "") cannot(USAGE);
const interval = ms(env.VERA_CHECKSWAIT_INTERVAL_MS, 15000), ghTimeout = ms(env.VERA_CHECKSWAIT_GH_TIMEOUT_MS, 60000);
const timeout = ms(opts["--timeout-ms"] ?? env.VERA_CHECKSWAIT_TIMEOUT_MS, 30 * 60000);
if (!fs.statSync(repoPath, { throwIfNoEntry: false })?.isDirectory()) cannot(`no folder at ${repoPath}`);

function view() {
  const r = spawnSync("gh", ["pr", "view", n, "--json", FIELDS.join(",")], { cwd: repoPath, encoding: "utf8", timeout: ghTimeout, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024, env: ghEnv });
  if (r.error && r.error.code === "ETIMEDOUT") cannot(`gh pr view ${n} did not answer within ${ghTimeout} ms`);
  if (r.error || r.status !== 0) cannot(`gh pr view ${n} failed: ${r.error ? r.error.message : (r.stderr || r.stdout).trim().split("\n")[0] || `exit ${r.status}`}`);
  let pr = null;
  try { pr = JSON.parse(r.stdout); } catch {}
  if (!pr || typeof pr.headRefOid !== "string" || !pr.headRefOid || !Array.isArray(pr.statusCheckRollup) || (pr.mergeStateStatus != null && typeof pr.mergeStateStatus !== "string"))
    cannot(`gh pr view ${n} did not answer with headRefOid, mergeStateStatus, and statusCheckRollup`);
  return pr;
}

// The entries that count, each with its result (a conclusion, or "" while it has none) and its status. mergecheck.cjs and
// templates/sync.cjs hold the same function; tests/mergecheck.test.cjs holds the three to the same answers.
function checks(rollup) {
  const time = t => typeof t === "string" && !t.startsWith("0001-") ? Date.parse(t) || 0 : 0;
  const runs = new Map(); // the entries of each run of each check, and when the first and the last of them started
  rollup.filter(c => c && typeof c === "object").forEach((c, i) => {
    const context = c.__typename === "StatusContext" || (c.state !== undefined && c.status === undefined);
    const name = String(c.name || c.context || "a check with no name"), key = !context && c.workflowName ? `${c.workflowName} / ${name}` : name;
    const result = context ? (STILL.includes(c.state) ? "" : c.state || "") : c.status === "COMPLETED" ? c.conclusion || "" : "";
    const status = String(context ? c.state || "PENDING" : c.status || "PENDING");
    const at = time(c.startedAt) || (context || c.status === "COMPLETED" ? time(c.completedAt) : Infinity);
    const link = !context && /\/actions\/runs\/(\d+)/.exec(c.detailsUrl), id = `${key}\n${link ? link[1] : `#${i}`}`, group = runs.get(id) || { key, run: link ? `run ${link[1]}` : "an older run", first: at, last: at, entries: [] };
    group.entries.push({ name: key, result, status });
    if (at < group.first) group.first = at;
    if (at > group.last) group.last = at;
    runs.set(id, group);
  });
  const all = [...runs.values()];
  const later = old => all.filter(l => l.key === old.key && l.first > old.last);
  // An older run that later ones only skipped still counts, and its entries say which one it is: `gh pr checks` shows the later one.
  return all.filter(old => !later(old).some(l => l.entries.some(e => e.result !== "SKIPPED"))).flatMap(old => later(old).length ? old.entries.map(e => ({ ...e, past: old.run })) : old.entries);
}

const owner = findOwner(), start = Date.now(), deadline = start + timeout, pause = new Int32Array(new SharedArrayBuffer(4));
let seen = null; // the first of the two answers ok needs: { sig, at }
for (;;) {
  const pr = view(), asked = Date.now(), state = pr.mergeStateStatus || "", all = checks(pr.statusCheckRollup);
  const open = all.filter(c => !c.result), computed = state && state !== "UNKNOWN", old = pr.headRefOid === after;
  if (!old && computed && all.length && !open.length) {
    if (state === "BEHIND") say(1, "behind", pr.headRefOid);
    const failed = all.filter(c => !PASSED.includes(c.result));
    if (failed.length) say(1, "failed", `${failed.map(c => `${c.name} (${c.result}${c.past ? ` in ${c.past}: a newer run only skipped it` : ""})`).join(", ")}; at ${pr.headRefOid}, ${state}`);
    const sig = JSON.stringify([pr.headRefOid, all.map(c => c.name).sort()]);
    if (seen && seen.sig === sig && asked - seen.at >= interval) say(0, "ok", `${pr.headRefOid}, ${state}`);
    if (!seen || seen.sig !== sig) seen = { sig, at: asked };
  } else seen = null;
  const now = Date.now();
  if (now >= deadline) {
    const why = old ? ["the head is still the one from before the update"] : seen ? ["every check concluded, and a second answer did not come before the timeout"] :
      [computed ? "" : "the merge state is not computed yet", all.length ? "" : "no check has reported yet", open.length ? `not concluded: ${open.map(c => `${c.name} ${c.status}`).join(", ")}` : ""];
    say(3, "waiting", `after ${timeout} ms at ${pr.headRefOid}: ${why.filter(Boolean).join("; ")}`);
  }
  for (let left; (left = Math.min(now + interval, deadline) - Date.now()) > 0;) {
    if (ownerGone(owner)) say(4, ...OWNER_GONE.split(": "));
    Atomics.wait(pause, 0, 0, Math.min(left, 2000));
  }
}
