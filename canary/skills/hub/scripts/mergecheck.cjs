#!/usr/bin/env node
"use strict";
// The merge preflight of one item as one command: is the commit about to be merged the one that was reviewed?
//   node <this skill's folder>/scripts/mergecheck.cjs <hub folder> <item-id> <repo path>
//     [--no-ci] [--for-merge --method squash|merge|rebase [--admin | --queue] [--child <branch>=<head>]...]
// Exit 0: "ok: <id> (#<n>) at <S>: the changed lines hash to <hash>, the hash the reviewer passed", and on the same line, when
//   the code changed after the walkthrough approval and a later round records it, "; the code changed after the walkthrough
//   approval <round>: ...". S is the commit it checked: `git rev-parse origin/<branch>` after a fetch, never the item's `head`.
//   Then one "note: <fact>" for each of these: the PR is BEHIND its base; GitHub's mergeStateStatus or reviewDecision blocks
//   it; an item of state.js or an open PR is built on its branch, directly or not. Only in a run with --for-merge (made after
//   the approval), and only when no note holds the merge back, the last line is "merge: gh pr merge <n> --repo <repo>
//   --<method> --match-head-commit <S>", with " --admin" at its end only when the hub passed --admin: the script never
//   decides a bypass. <repo> is OWNER/NAME, and HOST/OWNER/NAME for a repo that is not on github.com: the hub runs the line
//   as it is printed.
//   A note holds it back for BEHIND (in a run for the merge it names the `gh pr update-branch` step), for a state or a review
//   that blocks (with --admin, BLOCKED and reviewDecision do not: they are what the bypass passes over), and for a child whose
//   head the hub did not pass with --child. A child that no worker is on (`todo`, every worker row `done`) needs none: its
//   note says so and holds nothing back, and what is built on its old branch still needs its own. It needs one after all while
//   another item that is not merged and not waiting too names its branch, or an open PR that this walk finds has it as its head.
//   A PR with no check gets a note that holds it back too: CI may not have started, and only the hub can tell, by
//   references/no-ci.md. Where none runs it passes --no-ci: the note then says that no CI ran, and holds nothing back.
//   --queue is for a base whose merge queue runs a required check that never reports on the PR (references/no-ci.md, "A
//   required check that never reports"): BLOCKED holds nothing back then, and the line has no --admin, so GitHub still
//   holds the PR to every rule. It is for a merge the developer approved: at high, where none is asked, it changes nothing.
// Exit 1: one "refused: <reason>" per reason. The item must not be merged as it is. A method the repo does not allow is one.
//   A check is named with its conclusion, "test (CANCELLED)", or while it runs with its status, "test IN_PROGRESS", as
//   checkswait.cjs names them: a cancelled one is run again, one that waits for a person's approval (ACTION_REQUIRED) is
//   that person's, and any other failure is the worker's.
// Exit 2: "cannot check: <reason>": the command, state.js, git, or gh did not answer, or did not within MERGECHECK_TIMEOUT_MS
//   (120000 by default), or GitHub has not worked out whether the PR can merge (UNKNOWN); it says nothing about the item.
// Its gh calls ask as the account state.js names in `ghUser`, where it names one, and as gh's active account otherwise.
// It runs no merge, and writes no file in the hub folder: state.js and every file of the hub but the object store of
//   codereview.cjs (code-review/<id>/objects) stay as they were. That store is the cache of git objects that codereview.cjs
//   check, which this runs at very-low, creates and adds to, as at every check the hub runs. In the repo path it runs
//   `git fetch origin`, which in a clone that does not fetch every branch (--single-branch, --depth) names the item's and its base,
//   and which runs again for those two alone when it exits 1: what it could not fetch besides them says nothing about the item.
// Cheapest first, and the refusals of one step end the run there: state.js alone, which asks neither git nor gh; then
// `git fetch origin` in the repo path, and S; then one `gh pr view`; then this skill's own templates/diffhash.cjs at S (never
// the hub folder's copy); then `git merge-tree --write-tree`, which needs git 2.38 or newer; at very-low `codereview.cjs check`
// with S; then `cannot check:` for UNKNOWN; in a run for the merge `gh repo view` for the methods; then one `gh pr list` for
// the item's branch and one for each branch built on it, directly or not.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run } = require("./statefile.cjs");

const DIFFHASH = path.join(__dirname, "..", "templates", "diffhash.cjs");
const CODEREVIEW = path.join(__dirname, "codereview.cjs");
// A fetch of a large repo over a slow network takes a while; a call that outlives this hangs, and a SIGKILL ends it.
const TIMEOUT_MS = Number(process.env.MERGECHECK_TIMEOUT_MS) || 120000;
const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"], STILL = ["PENDING", "EXPECTED"];
// One line per reason: a line break or another control character in a value from state.js, git, or gh becomes a space, so no
// value can start a line of its own with a first word.
const print = (code, lines) => { console.log(lines.map(([word, l]) => `${word}: ${l.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")}`).join("\n")); process.exit(code); };
const say = (code, word, lines) => print(code, lines.map(l => [word, l]));
const cannot = why => say(2, "cannot check", [why]);

const USAGE = "usage: node mergecheck.cjs <hub folder> <item-id> <repo path> [--no-ci] [--for-merge --method squash|merge|rebase [--admin | --queue] [--child <branch>=<head>]...]";
const args = process.argv.slice(2), pos = [], heads = new Map(), flag = {};
while (args.length) {
  const a = args.shift();
  if (["--for-merge", "--admin", "--queue", "--no-ci"].includes(a)) flag[a] = true;
  else if (a === "--method" && /^(squash|merge|rebase)$/.test(args[0])) flag.method = args.shift();
  else if (a === "--child" && /^.+=[0-9a-f]{40}$/.test(args[0] || "")) { const v = args.shift(), at = v.lastIndexOf("="); heads.set(v.slice(0, at), v.slice(at + 1)); }
  else if (a.startsWith("--")) cannot(USAGE);
  else pos.push(a);
}
if (pos.length !== 3 || pos.some(a => !a) || (flag["--for-merge"] && !flag.method) || (flag["--queue"] && (flag["--admin"] || !flag["--for-merge"]))) cannot(USAGE);
const [hub, id, repoPath] = pos, forMerge = Boolean(flag["--for-merge"]), admin = Boolean(flag["--admin"]);

// The gh account of this hub, as templates/sync.cjs takes it: `ghUser` in state.js names a login other than gh's active one, for a
// repo that one cannot see. Its token goes into the environment of this script's gh and git calls and nowhere else, and no line
// this prints holds it: `git fetch` too, because over HTTPS it takes its password from gh and so asks as the same account. No other
// command this runs gets it. Nothing switches the active account, which every other session of the machine uses.
const GH_TOKENS = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];
const account = { env: null, token: "" };
// The environment of every command this runs, without two variables: with either set, gh colours its JSON, into a pipe too, and
// nothing here could read it.
const { CLICOLOR_FORCE, GH_FORCE_TTY, ...plain } = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
function useAccount(user, repo) {
  if (user === undefined || user === null || user === "") return;
  if (typeof user !== "string" || !/^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(user)) cannot("ghUser in state.js is not a GitHub login: name an account that gh auth status lists");
  const p = String(repo || "").split("/"), host = p.length === 3 && /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(p[0]) ? p[0].toLowerCase() : /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(process.env.GH_HOST || "") ? process.env.GH_HOST.toLowerCase() : "github.com";
  const bare = { ...plain };
  for (const k of GH_TOKENS) delete bare[k]; // with one set, gh answers with it for every account
  const r = spawnSync("gh", ["auth", "token", "--hostname", host, "--user", user], { encoding: "utf8", timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: bare });
  const token = !r.error && r.status === 0 ? r.stdout.trim() : "";
  if (!token) cannot(r.error && r.error.code === "ENOENT" ? "gh is not installed" : r.error && r.error.code === "ETIMEDOUT" ? `gh auth token failed: no answer within ${TIMEOUT_MS} ms`
    : /unknown flag: --user/.test(r.stderr || "") ? "this gh cannot name an account (gh auth token --user came with gh 2.40): update gh"
    : `the gh account ${user} (ghUser in state.js) is not logged in on ${host}: gh auth login, or name one that gh auth status lists`);
  account.token = token;
  account.env = { ...bare, [host === "github.com" || host.endsWith(".ghe.com") ? "GH_TOKEN" : "GH_ENTERPRISE_TOKEN"]: token };
}
// Runs a command and gives its exit code and what it printed. An exit code the caller did not name is `cannot check:`.
function ask(what, cmd, a, codes = [0], cwd) {
  const r = spawnSync(cmd, a, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: TIMEOUT_MS, killSignal: "SIGKILL", env: (account.env && (cmd === "gh" || (cmd === "git" && a.includes("fetch")))) ? account.env : plain });
  const why = () => r.error.code === "ETIMEDOUT" ? `no answer within ${TIMEOUT_MS} ms` : r.error.message;
  if (r.error || !codes.includes(r.status)) {
    let said = r.error ? why() : (r.stderr || r.stdout).trim().split(/\n(?! )/)[0] || `exit ${r.status}`; // a line that starts with a space goes on with the one before
    if (account.token) said = said.split(account.token).join("***");
    // The account in use may not read the repo: say how to see the accounts, and where this hub names its own.
    const denied = cmd === "gh" && !r.error && !/rate limit/i.test(r.stderr || "") && /Could not resolve to a Repository|HTTP 40[13]|Bad credentials|SAML|Resource not accessible|Resource protected by organization/.test(r.stderr || "");
    cannot(`${what} failed: ${said}${denied ? ` (the gh account in use cannot see the repo: gh auth status lists the accounts, and ghUser in state.js names the one this hub uses)` : ""}`);
  }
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
if (found.length !== 1) cannot(`state.js holds ${found.length} items with the id ${id}, not one`);
const it = found[0], main = typeof state.baseBranch === "string" && state.baseBranch || "main", no = [];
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
if (it.hold) no.push(`${id} is on hold: ${typeof it.hold === "string" ? it.hold : "the developer asked to wait"}`);
// Below high the developer approves each merge, for exactly the reviewed lines; at high the passing preflight is the approval.
if (forMerge && state.autonomy !== "high" && it.mergeApproved !== it.reviewedDiff) no.push(it.mergeApproved ? `mergeApproved of ${id} is for other lines than the reviewed ones: the approval came before they changed, so ask again` : `${id} has no mergeApproved: the developer has not approved this merge, or took it back`);
if (!Number.isInteger(it.pr) || it.pr < 1) no.push(`${id} has no pr number`);
if (typeof it.branch !== "string" || !it.branch) no.push(`${id} has no branch`);
if (no.length) say(1, "refused", no);

// 2. git: S is what origin holds now. The hub's gh account first: the fetch asks as it too.
const repo = it.repo || state.repo, on = repo ? ["--repo", String(repo)] : [];
useAccount(state.ghUser, repo);
// A clone that does not fetch every branch gets no origin/<branch> of another, nor from `git fetch origin <branch>`: there the refs
// this reads are named in full. In any other clone they are not: a branch that GitHub deleted after the merge would end the fetch.
const specs = git("git config remote.origin.fetch", ["config", "--get-all", "remote.origin.fetch"], [0, 1]).out.split("\n");
const whole = specs.includes("+refs/heads/*:refs/remotes/origin/*") && !specs.some(s => s.startsWith("^")); // ^<ref> leaves one out
const two = [it.branch, it.base].map(b => `+refs/heads/${b}:refs/remotes/origin/${b}`);
// Exit 1: a ref could not be written, such as origin/a/b while origin/a is still here of a branch deleted on GitHub or a tag that
// moved, or a submodule could not be fetched. That fails in every run until somebody repairs it, which is not this script's to do:
// the two refs it reads may be fine, and are asked for alone.
if (!whole || git("git fetch origin", ["fetch", "--quiet", "origin"], [0, 1]).code === 1) git("git fetch origin", ["fetch", "--quiet", "--no-tags", "origin", ...two]);
const S = git(`git rev-parse origin/${it.branch}`, ["rev-parse", "--verify", "--quiet", `origin/${it.branch}^{commit}`]).out;

// 3. GitHub: the same pull request, at the same commit, with no check that failed or still runs.
const fields = ["state", "baseRefName", "headRefName", "headRefOid", "mergeStateStatus", "reviewDecision"];
const view = ask(`gh pr view ${it.pr}`, "gh", ["pr", "view", String(it.pr), ...on, "--json", [...fields, "statusCheckRollup"].join(",")], [0], repoPath);
let pr = null;
try { pr = JSON.parse(view.out); } catch {}
if (!pr || !Array.isArray(pr.statusCheckRollup) || fields.some(k => typeof pr[k] !== "string")) cannot(`gh pr view ${it.pr} did not answer with ${fields.join(", ")}, and statusCheckRollup`);
if (pr.state !== "OPEN") no.push(`#${it.pr} is ${pr.state} on GitHub, not open`);
if (pr.baseRefName !== it.base) no.push(`the base of #${it.pr} on GitHub is ${pr.baseRefName}, and state.js says ${it.base}`);
if (pr.headRefName !== it.branch) no.push(`the branch of #${it.pr} on GitHub is ${pr.headRefName}, and state.js says ${it.branch}`);
if (pr.headRefOid !== S) no.push(`GitHub's head of #${it.pr} is ${pr.headRefOid}, and origin/${it.branch} is ${S}: run this again once they agree`);
// The entries that count: the same function as in checkswait.cjs, whose header says which ones do.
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
// A run that is not completed still runs, and one that is neither passed nor running failed. No check at all is step 8's, and
// with --no-ci, so are required checks that GitHub only expects. The rollup names no event, so a push run that failed is passed
// over for a pull_request run that started later and passed: GitHub's own mergeStateStatus, read below, is the second guard,
// but --admin passes over BLOCKED.
const all = flag["--no-ci"] && pr.statusCheckRollup.every(c => c && c.state === "EXPECTED") ? [] : checks(pr.statusCheckRollup);
const running = all.filter(c => !c.result).map(c => `${c.name} ${c.status}`);
const failed = all.filter(c => c.result && !PASSED.includes(c.result)).map(c => `${c.name} (${c.result}${c.past ? ` in ${c.past}: a newer run only skipped it` : ""})`);
if (failed.length) no.push(`a check of #${it.pr} failed or was cancelled: ${failed.join(", ")}`);
if (running.length) no.push(`a check of #${it.pr} still runs: ${running.join(", ")}`);
if (no.length) say(1, "refused", no);

// 4. The hash of the changed lines at S, against the one the reviewer passed.
const hash = ask("diffhash.cjs", process.execPath, [DIFFHASH, repoPath, `origin/${it.base}`, S]).out;
if (hash !== it.reviewedDiff) no.push(`the changed lines at ${S} hash to ${hash}, and the reviewer passed ${it.reviewedDiff}: the code changed after the review`);
// walkDiff stays at the approved round on purpose: a later round that lists the change is what the merge message carries.
const walked = Boolean(it.walkDiff) && it.walkDiff !== hash;
if (walked && (!it.walkthrough || it.walkthrough === it.walkApproved)) no.push(`the changed lines hash to ${hash}, and walkDiff is ${it.walkDiff}: the code changed after the walkthrough approval ${it.walkApproved}, and no later round records the change`);
if (no.length) say(1, "refused", no);

// 5. A conflict with the base: exit 1, and the files after the tree's line. These settings, the user's or the clone's, change what
// merge-tree calls a conflict, so each has git's default here: how renames are found (diff.renames and diff.renameLimit count only
// where merge's own are not set), and the merge of a file's lines, by default or by the user's own attributes file, since a union
// merge never conflicts. merge.default is empty and not text: by that name git would first take the user's merge.text.driver. What
// the repo's .gitattributes says still holds.
const MERGE = ["merge.renames=true", "merge.renameLimit=7000", "merge.directoryRenames=conflict", "merge.default=", "core.attributesFile=/dev/null"].flatMap(c => ["-c", c]);
const merged = git("git merge-tree --write-tree (it needs git 2.38 or newer)", [...MERGE, "merge-tree", "--write-tree", "--name-only", "--no-messages", `origin/${it.base}`, S], [0, 1]);
if (merged.code === 1) no.push(`${S} conflicts with origin/${it.base} in: ${merged.out.split("\n").slice(1).join(", ")}`);
if (no.length) say(1, "refused", no);

// 6. At very-low, every commit GitHub would merge was approved before it was made; a base update GitHub made needs none.
if (state.autonomy === "very-low") {
  const check = ask("codereview.cjs check", process.execPath, [CODEREVIEW, "check", hub, id, repoPath, `origin/${it.base}`, S], [0, 1]);
  const said = check.out.split("\n");
  if (check.code === 1 && said.every(l => l.startsWith("unapproved: "))) say(1, "refused", said.map(l => `at very-low, codereview.cjs check says ${l}`));
  if (check.code === 1) cannot(`codereview.cjs check failed: ${said[0] || "exit 1"}`);
}
if (pr.mergeStateStatus === "UNKNOWN") cannot(`GitHub has not worked out yet whether #${it.pr} can merge (mergeStateStatus UNKNOWN): run this again in a minute`);

// 7. In a run for the merge, the method asked for, if the repo allows it.
let name = "";
if (forMerge) {
  const rv = ask("gh repo view", "gh", ["repo", "view", ...(repo ? [String(repo)] : []), "--json", "nameWithOwner,url,squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed"], [0], repoPath);
  const allowed = { squash: "squashMergeAllowed", merge: "mergeCommitAllowed", rebase: "rebaseMergeAllowed" }[flag.method];
  let info = null, host = "";
  try { info = JSON.parse(rv.out); host = new URL(info.url).host.toLowerCase(); } catch {}
  if (!info || typeof info.nameWithOwner !== "string" || !host || typeof info[allowed] !== "boolean") cannot(`gh repo view did not answer with nameWithOwner, url, and ${allowed}`);
  // gh names a repo without its host, and `--repo OWNER/NAME` asks github.com where gh knows more than one host.
  name = host === "github.com" ? info.nameWithOwner : `${host}/${info.nameWithOwner}`;
  if (!info[allowed]) say(1, "refused", [`${name} does not allow --${flag.method} merges`]);
}

// 8. What comes first: each note says it, and one that holds the merge back leaves out the merge line. The queue is the
// developer's answer to a question, and at high none is asked (no-ci.md, "A required check that never reports").
const viaQueue = Boolean(flag["--queue"]) && state.autonomy !== "high";
const notes = [], note = (text, hold) => notes.push({ text, hold });
if (!all.length) note(flag["--no-ci"] ? `no CI ran on #${it.pr} at ${S}: the merge question says so (no-ci.md, "No CI runs here")`
  : `no check has reported on #${it.pr} at ${S}: pass --no-ci only when no CI runs there (no-ci.md, "Which case it is")`, !flag["--no-ci"]);
if (pr.mergeStateStatus === "BEHIND") note(`#${it.pr} is behind ${it.base}: ${forMerge ? `run gh pr update-branch ${it.pr} --repo ${name}, ${flag["--no-ci"] ? 'go on by no-ci.md, "No CI runs here"' : "wait for green CI"}, and run this again for its new head` : "it needs a base update before the merge"}`, true);
else if (!["CLEAN", "HAS_HOOKS"].includes(pr.mergeStateStatus)) note(`GitHub cannot merge #${it.pr} as it is: mergeStateStatus is ${pr.mergeStateStatus}`, !((admin || viaQueue) && pr.mergeStateStatus === "BLOCKED"));
if (!["APPROVED", ""].includes(pr.reviewDecision)) note(`#${it.pr} has no approving review on GitHub: reviewDecision is ${pr.reviewDecision}`, !admin);
// Built on its branch, directly or not, as merging.md's stack recipe records them: for each branch in turn, the items of
// state.js that have a branch of their own and are not merged, and the open pull requests.
// An item that waits for a new worker still names the old worker's branch (worker-model.md, "A replacement worker"): nobody
// rebases that branch, so its head is not asked for, but the walk goes on through it to what is built there.
const rows = Array.isArray(state.workers) ? state.workers.filter(w => w && typeof w === "object") : [];
const idle = i => { const own = rows.filter(w => String(w.item) === String(i.id)); return i.status === "todo" && own.length > 0 && own.every(w => w.tone === "done"); };
const waits = i => items.every(o => o.branch !== i.branch || o.status === "merged" || idle(o)); // every unmerged item on the branch waits
const kids = [], seen = new Set([it.branch]);
for (const queue = [it.branch]; queue.length;) {
  const b = queue.shift(), list = ask(`gh pr list --base ${b}`, "gh", ["pr", "list", ...on, "--base", b, "--state", "open", "--json", "number,headRefName"], [0], repoPath);
  let prs = null;
  try { prs = JSON.parse(list.out); } catch {}
  if (!Array.isArray(prs) || !prs.every(p => p && Number.isInteger(p.number) && typeof p.headRefName === "string")) cannot(`gh pr list --base ${b} did not answer with number and headRefName`);
  const built = items.filter(i => i !== it && i.base === b && i.status !== "merged" && typeof i.branch === "string" && i.branch)
    .map(i => ({ who: `${i.id}${Number.isInteger(i.pr) ? ` (#${i.pr})` : ""}`, branch: i.branch, pr: i.pr, on: b,
      waiting: waits(i) && !prs.some(p => p.number === i.pr || p.headRefName === i.branch) }));
  for (const p of prs) if (!built.some(k => k.pr === p.number || k.branch === p.headRefName)) built.push({ who: `#${p.number}`, branch: p.headRefName, on: b });
  for (const k of built) {
    if (!seen.has(k.branch)) { seen.add(k.branch); kids.push(k); queue.push(k.branch); continue; }
    const had = kids.find(x => x.branch === k.branch); // an open PR on another base than the item's
    if (had && !k.waiting) had.waiting = false;
  }
}
for (const k of kids) {
  if (k.waiting) { note(`${k.who} on ${k.branch} is built on ${k.on}: no worker is on it, and a new one starts over from the base, so its head is not needed`, false); continue; }
  const head = heads.get(k.branch);
  note(`${k.who} on ${k.branch} is built on ${k.on}: ${head ? `its head is recorded as ${head}` : `record its head and pass it with --child ${k.branch}=<head> (merging.md, "Merging the bottom of a stack")`}`, !head);
}

const lines = [["ok", `${id} (#${it.pr}) at ${S}: the changed lines hash to ${hash}, the hash the reviewer passed${walked ? `; the code changed after the walkthrough approval ${it.walkApproved}: list the changes of every later round` : ""}`],
  ...notes.map(n => ["note", n.text])];
if (forMerge && !notes.some(n => n.hold)) lines.push(["merge", `gh pr merge ${it.pr} --repo ${name} --${flag.method} --match-head-commit ${S}${admin ? " --admin" : ""}`]);
print(0, lines);
