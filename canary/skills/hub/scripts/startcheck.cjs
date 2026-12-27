#!/usr/bin/env node
"use strict";
// The check right before a worker starts, as one command: may this item start, and when it stacks on an open pull request,
// does that PR's head hold the lines a review passed?
//   node <this skill's folder>/scripts/startcheck.cjs <hub folder> <item-id> <repo path>
// With the hub folder alone it counts the places, from state.js and nothing else, for the look after every event:
//   node <this skill's folder>/scripts/startcheck.cjs <hub folder>
//   Exit 0: "places: <free> of <workerCap> free; taken by <ids or nobody>; next: <ids or none>". The count and the items that
//   come next are `capacity` of this skill's templates/sync.cjs, the one the sync wakes the hub by; a closed hub has none free.
// Exit 0: one "ok:" line. "<id> waits for no unmerged item: it starts from <baseBranch>", or "<id> can stack on <dep> (#<n>)
//   at <S>: ...", S being the head GitHub shows for the PR of its one unmerged dependency. S is the dependency's `reviewHead`,
//   or it moved (a rebase, a base update) and the changed lines at S still hash to its `reviewedDiff`.
// Exit 1: one "held: <reason>" per reason. The item stays in todo: it has started before, it is on hold, no place under the ceiling is free, it has two or more
//   unmerged dependencies, its dependency has no PR, no passed review or a review or walkthrough to come, the PR is not open,
//   or its head holds lines no review passed.
// Exit 2: "cannot check: <reason>": the command, state.js, git, or gh did not answer, or did not within STARTCHECK_TIMEOUT_MS
//   (120000 by default). It says nothing about the item, so the item stays in todo as well.
// It takes no flag: nothing passes over a `held:`, in a repo with CI or without, in a new session or a resumed one.
// The dependencies of an item are the ids in its `after` and the item before it in its lane, as templates/sync.cjs counts them
// for a free place; the ones whose status is not `merged` are unmerged.
// What it does not decide stays the hub's: the PR's CI (green, or references/no-ci.md), the stack depth, a shared file, the
// ceiling, backpressure, and an open decision (references/splitting.md).
// Its gh calls ask as the account state.js names in `ghUser`, as mergecheck.cjs does. It starts nothing and writes no file. Only
// when the head moved it runs `git fetch origin` in the repo path, and this skill's own templates/diffhash.cjs.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run } = require("./statefile.cjs");
const { capacity } = require("../templates/sync.cjs");

const DIFFHASH = path.join(__dirname, "..", "templates", "diffhash.cjs");
const TIMEOUT_MS = Number(process.env.STARTCHECK_TIMEOUT_MS) || 120000;
// One line per reason: a line break or another control character in a value from state.js, git, or gh becomes a space, so no
// value can start a line of its own with a first word.
const say = (code, word, lines) => { console.log(lines.map(l => `${word}: ${String(l).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")}`).join("\n")); process.exit(code); };
const cannot = why => say(2, "cannot check", [why]);

const pos = process.argv.slice(2);
if (![1, 3].includes(pos.length) || pos.some(a => !a || a.startsWith("--"))) cannot("usage: node startcheck.cjs <hub folder> [<item-id> <repo path>]");
const [hub, id, repoPath] = pos;

// 1. state.js alone.
let state;
try { state = run(fs.readFileSync(path.join(hub, "state.js"), "utf8"), { exact: true }).HUB_STATE; }
catch (e) { cannot(e.step === "run" ? `state.js does not run (${e.message})` : e.step ? `state.js holds ${e.message}` : `state.js cannot be read (${e.code || e.message})`); }
const lanes = (state && Array.isArray(state.lanes) ? state.lanes : []).map(l => ((l && Array.isArray(l.items) && l.items) || []).filter(i => i && typeof i === "object"));
const items = lanes.flat(), cap = Number(state && state.workerCap) || 0, { free, next } = capacity(state || {});
if (pos.length === 1) {
  const live = (Array.isArray(state.workers) ? state.workers : []).filter(w => w && typeof w === "object" && w.tone !== "done");
  const taken = [...new Set([...live.filter(w => w.tone === "active").map(w => String(w.item)), ...items.filter(i => i.status === "active" && !live.some(w => String(w.item) === String(i.id))).map(i => String(i.id))])];
  say(0, "places", [`${free} of ${cap} free; taken by ${taken.join(", ") || "nobody"}; next: ${next.map(i => i.id).join(", ") || "none"}`]);
}
const found = items.filter(i => String(i.id) === id);
if (found.length !== 1) cannot(`state.js holds ${found.length} items with the id ${id}, not one`);
const it = found[0], main = typeof state.baseBranch === "string" && state.baseBranch || "main", no = [];
if (it.status !== "todo") say(1, "held", [`${id} is ${it.status}, not todo: it started before, and an item starts once`]);
if (it.hold) no.push(`${id} is on hold: ${typeof it.hold === "string" ? it.hold : "the developer asked to wait"}`);
if (!free) no.push(`no place under the ceiling is free (workerCap ${cap}): ${id} starts when a worker ends`);
const lane = lanes.find(l => l.includes(it)), before = lane[lane.indexOf(it) - 1];
const behind = [...new Set([].concat(it.after || [], before ? [before.id] : []).map(String))], deps = [];
for (const d of behind) {
  const same = items.filter(i => String(i.id) === d);
  if (same.length !== 1) cannot(`${id} comes after ${d}, which state.js ${same.length ? "holds more than once" : "does not hold"}`);
  if (same[0].status !== "merged") deps.push(same[0]);
}
if (deps.length > 1) no.push(`${id} has two or more unmerged dependencies (${deps.map(d => d.id).join(", ")}): it waits until all but one are merged`);
if (no.length) say(1, "held", no);
if (!deps.length) say(0, "ok", [`${id} waits for no unmerged item: it starts from ${main}`]);

const dep = deps[0], hex = /^[0-9a-f]{40}$/;
if (!Number.isInteger(dep.pr) || dep.pr < 1 || typeof dep.branch !== "string" || !dep.branch) say(1, "held", [`${dep.id} is ${dep.status} and has no pull request yet: ${id} stacks only on an open PR`]);
if (dep.status === "review") no.push(`${dep.id} is in review round ${dep.reviewRound}: no review has passed the head an item would stack on`);
for (const k of ["reviewPending", "walkPending"]) if (dep[k]) no.push(`${dep.id} has ${k}: that checkpoint comes before an item stacks on it`);
if (!hex.test(dep.reviewedDiff)) no.push(`${dep.id} has no reviewedDiff of 40 hex characters: no review passed its lines`);
if (no.length) say(1, "held", no);

// 2. GitHub: the PR's head now. The hub's gh account first, as in mergecheck.cjs: `ghUser` in state.js names a login other than
// gh's active one. Its token goes into the environment of this script's gh and `git fetch` calls and nowhere else, and no line
// this prints holds it. The environment has neither variable that makes gh colour its JSON.
const repo = dep.repo || state.repo, on = repo ? ["--repo", String(repo)] : [];
const { CLICOLOR_FORCE, GH_FORCE_TTY, ...plain } = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
const account = { env: null, token: "" }, HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
if (state.ghUser !== undefined && state.ghUser !== null && state.ghUser !== "") {
  const user = state.ghUser;
  if (typeof user !== "string" || !/^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(user)) cannot("ghUser in state.js is not a GitHub login: name an account that gh auth status lists");
  const p = String(repo || "").split("/"), host = p.length === 3 && HOST.test(p[0]) ? p[0].toLowerCase() : HOST.test(process.env.GH_HOST || "") ? process.env.GH_HOST.toLowerCase() : "github.com";
  const bare = { ...plain };
  for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]) delete bare[k]; // with one set, gh answers with it for every account
  const r = spawnSync("gh", ["auth", "token", "--hostname", host, "--user", user], { encoding: "utf8", timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: bare });
  account.token = !r.error && r.status === 0 ? r.stdout.trim() : "";
  if (!account.token) cannot(r.error && r.error.code === "ENOENT" ? "gh is not installed" : `the gh account ${user} (ghUser in state.js) gave no token on ${host}: gh auth login, or name one that gh auth status lists`);
  account.env = { ...bare, [host === "github.com" || host.endsWith(".ghe.com") ? "GH_TOKEN" : "GH_ENTERPRISE_TOKEN"]: account.token };
}
// Runs a command and gives what it printed. Any exit code but 0 is `cannot check:`.
function ask(what, cmd, a, cwd) {
  const r = spawnSync(cmd, a, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: (account.env && (cmd === "gh" || a.includes("fetch"))) ? account.env : plain });
  if (r.error || r.status !== 0) {
    let said = r.error ? (r.error.code === "ETIMEDOUT" ? `no answer within ${TIMEOUT_MS} ms` : r.error.message) : (r.stderr || r.stdout).trim().split("\n")[0] || `exit ${r.status}`;
    if (account.token) said = said.split(account.token).join("***");
    cannot(`${what} failed: ${said}`);
  }
  return r.stdout.trim();
}
const view = ask(`gh pr view ${dep.pr}`, "gh", ["pr", "view", String(dep.pr), ...on, "--json", "state,headRefName,headRefOid"], fs.existsSync(repoPath) ? repoPath : undefined);
let pr = null;
try { pr = JSON.parse(view); } catch {}
if (!pr || typeof pr.state !== "string" || typeof pr.headRefName !== "string" || !hex.test(pr.headRefOid)) cannot(`gh pr view ${dep.pr} did not answer with state, headRefName, and a headRefOid of 40 hex characters`);
if (pr.state !== "OPEN") no.push(`#${dep.pr} of ${dep.id} is ${pr.state} on GitHub, not open: handle that first, and ${id} then starts from what state.js says`);
else if (pr.headRefName !== dep.branch) no.push(`the branch of #${dep.pr} on GitHub is ${pr.headRefName}, and state.js says ${dep.branch} for ${dep.id}`);
if (no.length) say(1, "held", no);

// 3. The head against the review. The same commit is the usual case and asks git nothing.
const S = pr.headRefOid, reviewed = typeof dep.reviewHead === "string" && /^[0-9a-f]{7,40}$/.test(dep.reviewHead) ? dep.reviewHead : "";
const ok = how => say(0, "ok", [`${id} can stack on ${dep.id} (#${dep.pr}) at ${S}: ${how}. Its CI is yours to read: green, or no-ci.md`]);
if (reviewed && S.startsWith(reviewed)) ok("the head the reviewer passed");

// 4. The head moved: only the hash of its changed lines, the one a merge compares, tells a rebase from new lines.
if (state.hashForm !== 2) cannot("the hashes are in the old form: resume first");
const base = typeof dep.base === "string" && dep.base || main;
const git = (what, a) => ask(what, "git", ["-c", "core.quotePath=false", "-C", repoPath, ...a]);
// A clone that does not fetch every branch gets no origin/<branch> of another: there the refs this reads are named in full.
const specs = spawnSync("git", ["-C", repoPath, "config", "--get-all", "remote.origin.fetch"], { encoding: "utf8", env: plain }).stdout.split("\n");
const whole = specs.includes("+refs/heads/*:refs/remotes/origin/*") && !specs.some(s => s.startsWith("^"));
git("git fetch origin", ["fetch", "--quiet", "origin", ...(whole ? [] : [dep.branch, base].map(b => `+refs/heads/${b}:refs/remotes/origin/${b}`))]);
const at = git(`git rev-parse origin/${dep.branch}`, ["rev-parse", "--verify", "--quiet", `origin/${dep.branch}^{commit}`]);
if (at !== S) cannot(`GitHub's head of #${dep.pr} is ${S}, and origin/${dep.branch} is ${at}: run this again once they agree`);
const hash = ask("diffhash.cjs", process.execPath, [DIFFHASH, repoPath, `origin/${base}`, S]);
if (hash === dep.reviewedDiff) ok(`the head moved from ${reviewed || "the reviewed one"}, and its changed lines still hash to ${hash}, the hash the reviewer passed`);
say(1, "held", [`#${dep.pr} of ${dep.id} is at ${S}, and the reviewer passed ${reviewed || "another head"}: its changed lines hash to ${hash}, not the reviewed ${dep.reviewedDiff}. Leave ${id} in todo until a review passes the new lines`]);
