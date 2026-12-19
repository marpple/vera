#!/usr/bin/env node
"use strict";
// The merge preflight of one item as one command: is the commit about to be merged the one that was reviewed?
//   node <this skill's folder>/scripts/mergecheck.cjs <hub folder> <item-id> <repo path>
// Exit 0: "ok: <id> (#<n>) at <S>: the changed lines hash to <hash>, the hash the reviewer passed", and on the same line, when
//   the code changed after the walkthrough approval and a later round records it, "; the code changed after the walkthrough
//   approval <round>: ...". S is the commit it checked: `git rev-parse origin/<branch>` after a fetch, never the item's `head`.
// Exit 1: one "refused: <reason>" per reason. The item must not be merged as it is.
// Exit 2: "cannot check: <reason>": the command, state.js, git, or gh did not answer, which says nothing about the item. Every
//   item of a hub at very-low gets this line, because the script does not check yet that each commit was approved.
// It prints no command, runs no merge, and writes nothing in the hub folder. In the repo path it runs `git fetch origin`.
// Cheapest first, and the refusals of one step end the run there: state.js alone, which asks neither git nor gh; then
// `git fetch origin` in the repo path, and S; then one `gh pr view`; then this skill's own templates/diffhash.cjs at S (never
// the hub folder's copy); then `git merge-tree --write-tree`, which needs git 2.38 or newer.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run } = require("./statefile.cjs");

const DIFFHASH = path.join(__dirname, "..", "templates", "diffhash.cjs");
const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"], RUNNING = ["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"];
// One line per reason: a line break or another control character in a value from state.js, git, or gh becomes a space, so no
// value can start a line of its own with a first word.
const say = (code, word, lines) => { console.log(lines.map(l => `${word}: ${l.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")}`).join("\n")); process.exit(code); };
const cannot = why => say(2, "cannot check", [why]);

const args = process.argv.slice(2);
if (args.length !== 3 || args.some(a => !a)) cannot("usage: node mergecheck.cjs <hub folder> <item-id> <repo path>");
const [hub, id, repoPath] = args;

// Runs a command and gives its exit code and what it printed. An exit code the caller did not name is `cannot check:`.
function ask(what, cmd, a, codes = [0], cwd) {
  const r = spawnSync(cmd, a, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error || !codes.includes(r.status)) cannot(`${what} failed: ${r.error ? r.error.message : (r.stderr || r.stdout).trim().split("\n")[0] || `exit ${r.status}`}`);
  return { code: r.status, out: r.stdout.trim() };
}
const git = (what, a, codes) => ask(what, "git", ["-c", "core.quotePath=false", "-C", repoPath, ...a], codes);

// 1. state.js alone.
let state;
try { state = run(fs.readFileSync(path.join(hub, "state.js"), "utf8"), { exact: true }).HUB_STATE; }
catch (e) { cannot(e.step === "run" ? `state.js does not run (${e.message})` : e.step ? `state.js holds ${e.message}` : `state.js cannot be read (${e.code || e.message})`); }
const lanes = state && Array.isArray(state.lanes) ? state.lanes : [];
const items = lanes.flatMap(l => (l && l.items) || []).filter(i => i && typeof i === "object");
const found = items.filter(i => i.id === id);
if (state && state.autonomy === "very-low") cannot("the hub is at very-low, and this script does not check yet that every commit was approved (codereview.cjs check)");
if (found.length !== 1) cannot(`state.js holds ${found.length} items with the id ${id}, not one`);
const it = found[0], main = state.baseBranch || "main", no = [];
if (state.hashForm !== 2) no.push("the hashes are in the old form: resume first");
if (it.status !== "ready") no.push(`${id} is ${it.status}, not ready`);
for (const k of ["reviewPending", "walkPending"]) if (it[k]) no.push(`${id} has ${k}: that checkpoint comes first`);
if (!it.walkApproved) no.push(`${id} has no walkApproved: no walkthrough round was approved`);
if (!/^[0-9a-f]{40}$/.test(it.reviewedDiff)) no.push(`${id} has no reviewedDiff of 40 hex characters: no review passed its lines`);
if (it.base !== main) {
  // Only a base that another item's branch owns is a stack; any other is a wrong base, and says so.
  const parent = items.find(i => i !== it && it.base && i.branch === it.base);
  no.push(parent ? `${id} is stacked on ${parent.id}: its base is ${it.base}, not ${main}` : `its base is ${it.base || "not set"}, not ${main}`);
}
if (!Number.isInteger(it.pr) || it.pr < 1) no.push(`${id} has no pr number`);
if (typeof it.branch !== "string" || !it.branch) no.push(`${id} has no branch`);
if (no.length) say(1, "refused", no);

// 2. git: S is what origin holds now.
git("git fetch origin", ["fetch", "--quiet", "origin"]);
const S = git(`git rev-parse origin/${it.branch}`, ["rev-parse", "--verify", "--quiet", `origin/${it.branch}^{commit}`]).out;

// 3. GitHub: the same pull request, at the same commit, with no check that failed or still runs.
const repo = it.repo || state.repo, fields = ["state", "baseRefName", "headRefName", "headRefOid"];
const view = ask(`gh pr view ${it.pr}`, "gh", ["pr", "view", String(it.pr), ...(repo ? ["--repo", String(repo)] : []), "--json", [...fields, "statusCheckRollup"].join(",")], [0], repoPath);
let pr = null;
try { pr = JSON.parse(view.out); } catch {}
if (!pr || !Array.isArray(pr.statusCheckRollup) || fields.some(k => typeof pr[k] !== "string")) cannot(`gh pr view ${it.pr} did not answer with ${fields.join(", ")}, and statusCheckRollup`);
if (pr.state !== "OPEN") no.push(`#${it.pr} is ${pr.state} on GitHub, not open`);
if (pr.baseRefName !== it.base) no.push(`the base of #${it.pr} on GitHub is ${pr.baseRefName}, and state.js says ${it.base}`);
if (pr.headRefName !== it.branch) no.push(`the branch of #${it.pr} on GitHub is ${pr.headRefName}, and state.js says ${it.branch}`);
if (pr.headRefOid !== S) no.push(`GitHub's head of #${it.pr} is ${pr.headRefOid}, and origin/${it.branch} is ${S}: run this again once they agree`);
// A check is read as sync.cjs reads it: a run that is not completed still runs, and one that is neither passed nor running
// failed. A pull request with no check at all passes.
const failed = [], running = [];
for (const c of pr.statusCheckRollup.filter(Boolean)) {
  const st = c.__typename === "StatusContext" ? c.state : c.status !== "COMPLETED" ? "PENDING" : c.conclusion;
  if (!PASSED.includes(st)) (!st || RUNNING.includes(st) ? running : failed).push(c.name || c.context || "a check with no name");
}
if (failed.length) no.push(`a check of #${it.pr} failed or was cancelled: ${failed.join(", ")}`);
if (running.length) no.push(`a check of #${it.pr} still runs: ${running.join(", ")}`);
if (no.length) say(1, "refused", no);

// 4. The hash of the changed lines at S, against the one the reviewer passed.
const hash = ask("diffhash.cjs", process.execPath, [DIFFHASH, repoPath, `origin/${it.base}`, S]).out;
if (hash !== it.reviewedDiff) no.push(`the changed lines at ${S} hash to ${hash}, and the reviewer passed ${it.reviewedDiff}: the code changed after the review`);
// walkDiff stays at the approved round on purpose: a later round that lists the change is what the merge message carries.
const walked = Boolean(it.walkDiff) && it.walkDiff !== hash;
if (walked && it.walkthrough === it.walkApproved) no.push(`the changed lines hash to ${hash}, and walkDiff is ${it.walkDiff}: the code changed after the walkthrough approval ${it.walkApproved}, and no later round records the change`);
if (no.length) say(1, "refused", no);

// 5. A conflict with the base: exit 1, and the files after the tree's line.
const merged = git("git merge-tree --write-tree (it needs git 2.38 or newer)", ["merge-tree", "--write-tree", "--name-only", "--no-messages", `origin/${it.base}`, S], [0, 1]);
if (merged.code === 1) no.push(`${S} conflicts with origin/${it.base} in: ${merged.out.split("\n").slice(1).join(", ")}`);
if (no.length) say(1, "refused", no);
say(0, "ok", [`${id} (#${it.pr}) at ${S}: the changed lines hash to ${hash}, the hash the reviewer passed${walked ? `; the code changed after the walkthrough approval ${it.walkApproved}: list the changes of every later round` : ""}`]);
