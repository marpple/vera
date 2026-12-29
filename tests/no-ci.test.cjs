"use strict";
// Keeps true: where no check runs on a pull request, its item still goes from the worker's report to the merge, and "no
// checks" is never read as "CI passed". references/no-ci.md alone says what no checks means. Each case is played by its text,
// in both channels: its commands run in a real repo with a fake `gh`, and the first row of its table that holds is the case.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
// `gh <a> <b> ...` answers with the file <a>-<b> beside it, and fails as gh does when there is none.
const GH = '#!/bin/sh\nf="$(dirname "$0")/$1-$2"\n[ -f "$f" ] || { echo "error connecting to api.github.com" >&2; exit 1; }\ncat "$f"\n';
const FOR_TARGET = "on:\n  pull_request_target:\n", FOR_MAIN = "on:\n  push:\n    branches: [main]\n  pull_request:\n    branches: [main]\n", FOR_ALL = "on:\n  pull_request:\n";
// Copilot's code review as GitHub lists it on a public repo with no CI: it leaves no check on the pull request.
const COPILOT = { event: "dynamic", workflowName: "Copilot", status: "completed", conclusion: "success" };

// What each condition of the table asks of the facts, by words of its text: a row that no entry reads fails the case.
const HOLDS = [
  [/^A command failed, other than `merge-tree` with exit 1 or the rules call$/, f => f.failed],
  [/^`gh run list` shows a run whose conclusion is `action_required`$/, f => f.runs.some(r => r.conclusion === "action_required")],
  [/^`statusCheckRollup` has an entry that is not `EXPECTED`, or `gh run list` shows another run, Copilot's aside, that is not completed, that failed, or whose event is not `dynamic`$/,
    f => f.pr.statusCheckRollup.some(c => c.state !== "EXPECTED") || f.runs.some(r => r.status !== "completed" || r.conclusion === "failure" || r.event !== "dynamic")],
  [/^`merge-tree` exits 1$/, f => f.conflict],
  [/^A workflow runs for this PR, or the base is `\S+` and an app reported on earlier PRs$/, f => f.runsFor(f.pr.baseRefName) || (f.pr.baseRefName === f.trunk && f.apps)],
  [/^The base is another PR's branch, and a workflow would run if it were `\S+`, or an app reported on earlier PRs$/, f => f.pr.baseRefName !== f.trunk && (f.runsFor(f.trunk) || f.apps)],
  [/^None of these$/, () => true],
];

// trunk: the branch the hub's pull requests merge into, `main` when absent. defaultBranch: the repo's own, when it is another.
const CASES = {
  "a repo with no workflow": { is: "No CI runs here" },
  "a stacked pull request in a repo with no workflow": { base: "feat/a", is: "No CI runs here" },
  "a stacked pull request whose workflow runs only for main": { workflow: FOR_MAIN, base: "feat/a", is: "Runs after its parent" },
  "the same pull request once its base is main": { workflow: FOR_MAIN, is: "Not started yet" },
  "a workflow for this pull request that has not started": { workflow: FOR_ALL, base: "feat/a", is: "Not started yet" },
  "a check that an app reports on pull requests into main": { apps: "vercel\n", is: "Not started yet" },
  "a pull request that removes the only workflow, whose check main requires": { workflow: FOR_ALL, removes: true, apps: "workflow CI\n", is: "No CI runs here" },
  "a workflow run that waits for an approval": { workflow: FOR_ALL, runs: [{ event: "pull_request", status: "completed", conclusion: "action_required" }], is: "Waits for an approval" },
  "a run with no check yet": { workflow: FOR_ALL, runs: [{ event: "pull_request", status: "queued", conclusion: "" }], is: "CI started" },
  "Copilot's finished review in a repo with no workflow": { runs: [COPILOT], is: "No CI runs here" },
  "Copilot's review while it still runs": { runs: [{ ...COPILOT, workflowName: "Copilot code review", status: "in_progress", conclusion: "" }], is: "No CI runs here" },
  "Copilot's review that failed": { runs: [{ ...COPILOT, conclusion: "failure" }], is: "No CI runs here" },
  "a run of CodeQL's default setup that failed and left no check": { runs: [{ ...COPILOT, workflowName: "CodeQL", conclusion: "failure" }], is: "CI started" },
  "a workflow that never starts, once the developer answered that no CI runs": { workflow: FOR_ALL, answered: true, is: "No CI runs here" },
  "a run that waits for an approval in spite of that answer": { workflow: FOR_ALL, answered: true, runs: [{ event: "pull_request", status: "completed", conclusion: "action_required" }], is: "Waits for an approval" },
  "a workflow that is disabled": { workflow: FOR_ALL, disabled: true, is: "No CI runs here" },
  "a workflow with no file, CodeQL's default setup, on earlier pull requests": { apps: "workflow CodeQL\n", is: "Not started yet" },
  "the config of another CI service, before any pull request merged": { files: { ".circleci/config.yml": "version: 2.1\n" }, is: "Not started yet" },
  "a branch rule that runs a workflow of another repo": { rules: [{ type: "workflows" }], is: "Not started yet" },
  "a plan with no branch rules, whose rules call fails": { rules: null, is: "No CI runs here" },
  "a pull_request_target workflow that only the parent branch adds": { base: "feat/a", parent: "on:\n  pull_request_target:\n", is: "No CI runs here" },
  "a repo with no main and no workflow": { trunk: "develop", is: "No CI runs here" },
  "a stacked pull request whose workflow runs only for develop, where the hub merges": { trunk: "develop", workflow: FOR_MAIN.replaceAll("main", "develop"), base: "feat/a", is: "Runs after its parent" },
  "a check that an app reports on pull requests into develop": { trunk: "develop", apps: "vercel\n", is: "Not started yet" },
  "a pull_request_target workflow on the default branch, for a hub that merges into another": { trunk: "develop", defaultBranch: "main", target: "main", is: "Not started yet" },
  "a pull_request_target workflow only on the branch the hub merges into, not the default one": { trunk: "develop", defaultBranch: "main", target: "develop", is: "No CI runs here" },
  "a conflict with the base": { workflow: FOR_ALL, conflict: true, is: "Conflict" },
  "a gh that fails": { down: true, is: "Not known" },
};

for (const [channel, folder] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) {
  const read = file => { try { return fs.readFileSync(path.join(__dirname, "..", folder, file), "utf8"); } catch { return ""; } };
  const doc = read("references/no-ci.md"), part = title => (doc.split(`\n## ${title}\n`)[1] || "").split("\n## ")[0];
  const which = part("Which case it is"), commands = (which.match(/```bash\n([\s\S]*?)```/) || ["", ""])[1].trim().split("\n").filter(Boolean);
  const rows = [...which.matchAll(/^\| (.+) \| \*\*(.+)\*\* \|$/gm)].map(m => [m[1], m[2]]);
  const line = (file, start) => read(file).split("\n").find(l => l.includes(start)) || "";

  // The facts of one case, from the commands of the text alone.
  function facts(t, c) {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), "no-ci-")), repo = path.join(top, "repo"), bin = path.join(top, "bin"), trunk = c.trunk || "main", dflt = c.defaultBranch || trunk, base = c.base || trunk;
    t.after(() => fs.rmSync(top, { recursive: true, force: true }));
    const commit = (name, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); } git(repo, "add", "-A"); git(repo, "commit", "-qm", name); };
    git(top, "init", "-q", "--bare", "-b", dflt, "origin");
    git(top, "clone", "-q", "origin", repo); git(repo, "checkout", "-qB", trunk);
    commit("trunk", { "app.txt": "1\n", ...c.files, ...c.workflow && { ".github/workflows/ci.yml": c.workflow } });
    if (dflt !== trunk) git(repo, "branch", dflt);
    if (c.target) { git(repo, "checkout", "-q", c.target); commit("target", { ".github/workflows/target.yml": FOR_TARGET }); git(repo, "checkout", "-q", trunk); }
    git(repo, "checkout", "-qb", "feat/a"); if (c.parent) commit("a", { ".github/workflows/parent.yml": c.parent });
    git(repo, "push", "-q", "origin", ...new Set([trunk, dflt]), "feat/a"); git(repo, "checkout", "-qb", "feat/b", trunk);
    if (c.removes) fs.rmSync(path.join(repo, ".github"), { recursive: true });
    commit("b", { "app.txt": "1 of b\n" });
    const S = git(repo, "rev-parse", "HEAD");
    if (c.conflict) { git(repo, "checkout", "-q", trunk); commit("trunk moved", { "app.txt": "1 of the trunk\n" }); }
    git(repo, "push", "-q", "origin", trunk, "feat/b");
    const answer = (name, text) => c.down || fs.writeFileSync(path.join(bin, name), text);
    fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, "gh"), GH, { mode: 0o755 });
    answer("pr-view", JSON.stringify({ baseRefName: base, headRefOid: S, mergeStateStatus: c.removes ? "BLOCKED" : "CLEAN", reviewDecision: "", statusCheckRollup: c.removes ? [{ __typename: "StatusContext", context: "test", state: "EXPECTED" }] : [] }));
    answer("run-list", JSON.stringify(c.runs || []));
    answer("workflow-list", JSON.stringify([{ name: "CI", path: ".github/workflows/ci.yml", state: c.disabled ? "disabled_manually" : "active" }, ...[["CodeQL", "github-code-scanning/codeql"], ["Copilot", "agents/copilot-pull-request-reviewer"], ["Copilot code review", "copilot-pull-request-reviewer/copilot-pull-request-reviewer"]].map(([name, p]) => ({ name, path: `dynamic/${p}`, state: "active" }))]));
    if (c.rules !== null) answer("api---paginate", JSON.stringify(c.rules || []));
    answer("pr-list", c.apps || "");
    answer("repo-view", `${dflt}\n`);
    const out = { failed: false }, slots = { "<repo path>": repo, "<n>": "2", "<base>": base, "<S>": S, "<owner>/<repo>": "acme/app", "<baseBranch>": trunk };
    for (const command of commands) {
      const name = command.match(/gh \w+ [\w-]+|git -C <repo path> [\w-]+( -r --name-only \S+)?/)[0].replace(/git -C <repo path> | -r --name-only/g, "");
      const r = spawnSync("sh", ["-c", Object.entries({ ...slots, "<T>": (out["merge-tree"] || "").split("\n")[0], "<default-branch>": (out["gh repo view"] || "").trim() }).reduce((s, [slot, v]) => s.replaceAll(slot, v), command)],
        { cwd: repo, env: { ...env, PATH: `${bin}${path.delimiter}${env.PATH}` }, encoding: "utf8" });
      out[name] = r.stdout;
      if (name === "merge-tree" && r.status === 1) out.conflict = true; else if (r.status !== 0 && name !== "gh api --paginate") out.failed = true;
    }
    // GitHub reads a workflow from another tree for each event.
    const T = (out["merge-tree"] || "").split("\n")[0], list = JSON.parse(out["gh workflow list"] || "[]"), names = tree => (out[`ls-tree ${tree}`] || "").split("\n").filter(Boolean);
    const runsOn = (event, tree, slot, branch) => names(slot).filter(f => f.startsWith(".github/") && !list.some(w => w.path === f && w.state !== "active")).some(f => {
      const on = `${git(repo, "show", `${tree}:${f}`)}\n`.split(`  ${event}:\n`)[1], only = /^    branches: \[(.*)\]/.exec(on || "");
      return on !== undefined && (!only || only[1] === branch);
    });
    return { ...out, trunk, pr: JSON.parse(out["gh pr view"] || "null"), runs: JSON.parse(out["gh run list"] || "[]").filter(r => !list.some(w => w.name === r.workflowName && /^dynamic\/(agents\/)?copilot-pull-request-reviewer/.test(w.path))),
      doubt: names("<T>").some(f => !f.startsWith(".github/")) || JSON.parse(out["gh api --paginate"] || "[]").some(r => r.type === "workflows"),
      apps: (out["gh pr list"] || "").split("\n").some(l => l && (!l.startsWith("workflow ") || list.some(w => l === `workflow ${w.name}` && w.path.startsWith("dynamic/")))),
      runsFor: b => runsOn("pull_request", T, "<T>", b) || runsOn("pull_request_target", `origin/${dflt}`, "origin/<default-branch>", b) || runsOn("push", S, "<S>", "feat/b") };
  }

  for (const [name, c] of Object.entries(CASES))
    test(`${channel}: ${name}: ${c.is}`, t => {
      assert.ok(commands.length >= 10 && rows.length === HOLDS.length && rows.every(([says]) => HOLDS.some(([re]) => re.test(says))), "no-ci.md has the commands and the table that tell the cases apart");
      const f = facts(t, c), row = rows.find(([says]) => HOLDS.find(([re]) => re.test(says))[1](f));
      const read = f.doubt && row[1] === "No CI runs here" ? "Not started yet" : row[1];
      assert.strictEqual(c.answered && ["Not started yet", "Runs after its parent"].includes(read) ? "No CI runs here" : read, c.is);
      assert.match(which, /Copilot's code review is no CI, and its run never counts[^\n]*`dynamic\/agents\/copilot-pull-request-reviewer`[^\n]*`dynamic\/copilot-pull-request-reviewer\/`/);
      assert.match(which, /`pull_request` workflow from it, a `pull_request_target` workflow from the repo's default branch, which is not always `<baseBranch>`, and a `push` workflow from S/);
      assert.match(which, /`workflow <name>` that `gh workflow list` shows under a path that starts with `dynamic\/`/);
      assert.match(which, /In doubt[^\n]*`workflows`[^\n]*another CI service[^\n]*the case is \*\*Not started yet\*\*, never \*\*No CI runs here\*\*/);
    });

  test(`${channel}: the statuses in state.js say that a ready item may have no CI`, () => assert.match(read("templates/state.js"), /ready \(CI green, or none runs, on the reviewed and approved code/));

  test(`${channel}: a worker whose pull request shows no check reports it, and never as green CI`, () => {
    const rule = line("references/worker-spec.md", "   NO CHECKS. ");
    assert.match(rule, /When `gh pr checks <n>`, run again until then, still says "no checks reported" 5 minutes after the push/);
    assert.match(rule, /In every rule that waits for green CI, push nothing for it and send that rule's worker_done, `--outcome succeeded`, with "CI: no checks reported at <head SHA>"/);
    assert.match(rule, /never write that CI passed, and send no `ci-green`/);
    assert.match(rule, /fails for another reason[^\n]*"CI: not known" with the error/);
  });

  test(`${channel}: where no CI runs, the worker's verification or the hub's own run takes its place, and everyone reads that none ran`, () => {
    const none = part("No CI runs here");
    assert.match(none, /done by its worker's verification[^\n]*protocol rule 5's commands[^\n]*at S[^\n]*"After a green worker_done"/);
    assert.match(none, /Only in this case do you pass `--no-ci` to `mergecheck\.cjs`/);
    assert.match(none, /never "CI passed"[^\n]*every message, log line, and card[^\n]*the final report/);
    assert.match(none, /`phases` stay 6/);
    assert.match(none, /\*\*Below `high`\*\*[^\n]*the merge question[^\n]*"No CI ran on N1 \(#41\)/);
    // An update made by GitHub gives a head that no worker verified.
    assert.match(none, /\*\*After `gh pr update-branch`\*\*[^\n]*`--timeout-ms 60000`[^\n]*run the checks on it yourself, at every level/);
    assert.match(none, /\*\*At `high`\*\*[^\n]*run protocol rule 5's commands yourself, once for each S[^\n]*One fails: send the worker/);
    assert.match(none, /\*\*A required check that never reports\*\*, also when other checks passed\.[^\n]*Below `high` the item is `ready` all the same, and the merge question names the check[^\n]*At `high` the item is `blocked`[^\n]*never `--admin` for a check/);
    assert.match(none, /\*\*A required check that never reports\*\*[^\n]*One whose workflow or app does run for this PR is only late[^\n]*\*\*CI started\*\* or \*\*Not started yet\*\*[^\n]*merge queue[^\n]*in place of `--admin`/);
    // checkswait.cjs sees no check that has not reported, so its `ok:` came at once, again and again.
    assert.match(none, /\*\*A late required check\*\*[^\n]*`checkswait\.cjs` prints `ok: <S>, BLOCKED` at once[^\n]*does not end the wait[^\n]*start it again behind a `sleep 300`, within the same 60 minutes[^\n]*`answered` decision that no CI runs in this repo, and no check reported since, such a check never reports either/);
    assert.match(line("references/merging.md", "- No check in `statusCheckRollup`"), /`mergeStateStatus: BLOCKED`[^\n]*"A required check that never reports"/);
  });

  test(`${channel}: a merge through the queue is only queued, and merged once GitHub says so`, () => {
    assert.match(part("No CI runs here"), /names the queue in place of `--admin`\. A merge through it is only queued at first: the item is `merged` once GitHub says so \(\[merging\.md\]\(merging\.md\), "After the merge command"\)\./);
  });

  test(`${channel}: a check that has not started is waited for, and one that runs only after the parent merged comes before the merge question`, () => {
    assert.match(part("Not started yet"), /`gh pr close <n> && gh pr reopen <n>`[^\n]*checkswait\.cjs[^\n]*60 minutes after the reopening[^\n]*`blocked`/);
    assert.match(part("Runs after its parent"), /item `ready`[^\n]*Never ask for its merge[^\n]*decide again[^\n]*\*\*Not started yet\*\*[^\n]*needs green CI/);
    // A developer's answer holds for the whole repo, or every later head waits the hour again. A run that does show still counts.
    assert.match(which, /`answered` decision says that no CI runs in this repo[^\n]*\*\*Not started yet\*\* and \*\*Runs after its parent\*\* are \*\*No CI runs here\*\*[^\n]*every other row holds/);
    assert.match(part("Not started yet"), /`answered` decision[^\n]*with no `items`/);
    assert.match(part("Which case it is"), /When a check reports again, add to that decision's `answer` that CI runs again, with the PR/);
    const others = part("The other cases");
    assert.match(others, /\*\*CI started\*\*: log the time[^\n]*still runs[^\n]*start the script again[^\n]*decide again[^\n]*60 minutes after that line[^\n]*`blocked`[^\n]*url/);
    assert.match(others, /\*\*Waits for an approval\*\*[^\n]*never approve it yourself, at any level[^\n]*`needs`/);
    assert.match(others, /\*\*Conflict\*\*[^\n]*rebase/);
    assert.match(others, /\*\*Not known\*\*[^\n]*says nothing about CI[^\n]*second failure in a row[^\n]*`blocked`/);
  });

  // Every line of the instructions that waits for green CI, or for a green worker_done, names no-ci.md, except these.
  const ELSEWHERE = [
    ["SKILL.md", "| Merge | the developer approves each", "the summary of merging.md, \"At High\""],
    ["SKILL.md", "**After a green worker_done**", "the heading: its step 2 names it"],
    ["SKILL.md", "| Asking \"merge?\"", "CI is not a step the repo requires"],
    ["references/merging.md", "A PR that passed its review on green CI", "CI is not a step the repo requires"],
    ["references/merging.md", "A step is done only when the developer says so", "CI is not a step the repo requires"],
    ["references/splitting.md", "- **The cap**", "it names the rule on what can start above it"],
    ["references/splitting.md", "| Base | W2 |", "an example"],
    ["references/upgrade.md", "   - When it prints anything else", "it names SKILL.md, \"After a green worker_done\""],
    ["references/walkthrough.md", "- **Approved**", "it names SKILL.md, \"After a green worker_done\""],
  ];
  test(`${channel}: every place that waits for green CI sends the hub to no-ci.md`, () => {
    const files = ["SKILL.md", ...fs.readdirSync(path.join(__dirname, "..", folder, "references")).map(f => `references/${f}`)].filter(f => !/\/(no-ci|worker-spec)\.md$/.test(f));
    const waits = files.flatMap(f => read(f).split("\n").filter(l => /green CI|CI is green|green `?worker_done|green parent/.test(l) && !l.includes("no-ci.md")).map(l => [f, l]));
    assert.deepStrictEqual(waits.filter(([f, l]) => !ELSEWHERE.some(([file, start]) => file === f && l.startsWith(start))).map(([f, l]) => `${f}: ${l.slice(0, 80)}`), []);
    const PLACES = [["SKILL.md", "| `worker_done` succeeded, first report"], ["SKILL.md", "| `worker_done` succeeded, follow-up"], ["SKILL.md", "| `worker_done` failed |"], ["SKILL.md", "2. Compute the changed-lines hash at the pushed head"],
      ["references/splitting.md", "- An item **can start**"], ["references/review.md", "a green `worker_done` at this head"], ["references/cleanup.md", "Final report per item"],
      ["references/merging.md", "Ask for approval only for an item"], ["references/merging.md", "- No check in `statusCheckRollup`, or only `EXPECTED` ones"], ["references/merging.md", "says no check has reported yet"], ["references/merging.md", "the preflight passing on green CI"]];
    assert.deepStrictEqual(PLACES.filter(([f, words]) => !/no-ci\.md/.test(line(f, words))), []);
  });

  // #215 and #230 of this repo merged with a cancelled run of a required check beside a newer one that passed.
  test(`${channel}: a cancelled run holds the merge only while it is the newest of its check`, () => {
    const rule = line("references/merging.md", "`gh run rerun <run-id>`");
    // "The newest run counts" also hid a failed job behind a later job of the same name and run.
    assert.match(rule, /^- A run of a check that a newer run replaced does not count\. A required check whose newest run is `CANCELLED` blocks the merge[^\n]*An older cancelled run beside a newer one that passed blocks nothing: leave it\./);
  });

  test(`${channel}: walkthrough.md gives the hub the count command that it gives the worker`, () => {
    const counts = [...read("references/walkthrough.md").matchAll(/`(git diff --numstat [^`]+)`/g)].map(m => m[1]);
    assert.deepStrictEqual(counts, [counts[0], counts[0]]);
  });
}
