# A pull request with no checks

Read this when a pull request that should have green CI shows no check at all: `gh pr checks <n>` prints "no checks reported" (exit 1), a worker's report, a failed one included, says "CI: no checks reported" or "CI: not known", `checkswait.cjs` ends with "no check has reported yet" or names only `EXPECTED` checks, or the merge preflight notes that no check has reported or refuses for checks that are all `EXPECTED`. That is neither green nor red: either no CI runs here, or CI has not started. This file alone says which, and every rule that waits for green CI sends you here. A preflight that shows `mergeStateStatus: BLOCKED` although every check passed needs only "A required check that never reports".

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Which case it is

Decide by what these commands show, never by how long you waited, and decide again at each new head and each new base. S is the PR's head and `<base>` its base, both from the second command. T is the tree that the merge would give. GitHub reads a `pull_request` workflow from it, a `pull_request_target` workflow from the repo's default branch, which is not always `<baseBranch>`, and a `push` workflow from S.

```bash
git -C <repo path> fetch origin
gh pr view <n> --json baseRefName,headRefOid,mergeStateStatus,reviewDecision,statusCheckRollup
gh run list --commit <S> --json event,workflowName,status,conclusion,url
gh workflow list --all --limit 200 --json name,path,state
gh api --paginate repos/<owner>/<repo>/rules/branches/<base>    # fails where the plan has no rules
git -C <repo path> merge-tree --write-tree origin/<base> <S>          # T; exit 1 is a conflict
git -C <repo path> ls-tree -r --name-only <T> -- .github/workflows .circleci .buildkite .gitlab-ci.yml .travis.yml Jenkinsfile azure-pipelines.yml
git -C <repo path> ls-tree -r --name-only <S> -- .github/workflows
gh repo view --json defaultBranchRef --jq .defaultBranchRef.name    # <default-branch>
git -C <repo path> ls-tree -r --name-only origin/<default-branch> -- .github/workflows    # read a workflow: git show <tree>:<file>
gh pr list --state merged --base <baseBranch> --limit 10 --json statusCheckRollup --jq '[.[].statusCheckRollup[] | if (.workflowName // "") == "" then .name // .context else "workflow " + .workflowName end] | unique[]'
```

- A workflow **runs for this PR** when its `on` names `pull_request`, `pull_request_target`, or `push`, and no filter under that event leaves the PR out: `branches` (the PR's base, or under `push` its own branch), `paths` (the files it changes), `tags`, `types`, and the `-ignore` forms. One that `gh workflow list` shows as disabled runs for none.
- **An app reported on earlier PRs** when the last command prints the name of a check, such as another CI service's, or a `workflow <name>` that `gh workflow list` shows under a path that starts with `dynamic/`: GitHub's own, such as CodeQL's default setup, which has no file.
- Copilot's code review is no CI, and its run never counts, whatever its status or conclusion: the one whose workflow `gh workflow list` shows as `dynamic/agents/copilot-pull-request-reviewer` or under `dynamic/copilot-pull-request-reviewer/`.

Take the first row that holds:

| What you see | Case |
|---|---|
| A command failed, other than `merge-tree` with exit 1 or the rules call | **Not known** |
| `gh run list` shows a run whose conclusion is `action_required` | **Waits for an approval** |
| `statusCheckRollup` has an entry that is not `EXPECTED`, or `gh run list` shows another run, Copilot's aside, that is not completed, that failed, or whose event is not `dynamic` | **CI started** |
| `merge-tree` exits 1 | **Conflict** |
| A workflow runs for this PR, or the base is `<baseBranch>` and an app reported on earlier PRs | **Not started yet** |
| The base is another PR's branch, and a workflow would run if it were `<baseBranch>`, or an app reported on earlier PRs | **Runs after its parent** |
| None of these | **No CI runs here** |

In doubt (a filter you cannot judge, a rule of type `workflows`, which runs a workflow of another repo, or a config file of another CI service in T) the case is **Not started yet**, never **No CI runs here**.

Where an `answered` decision says that no CI runs in this repo, and no check has reported on a PR since, **Not started yet** and **Runs after its parent** are **No CI runs here**, for every PR and head; every other row holds. When a check reports again, add to that decision's `answer` that CI runs again, with the PR.

## No CI runs here

The item is done by its worker's verification: the report holds the summary of protocol rule 5's commands from a run at S. Without it, `send` the report back. Only in this case do you pass `--no-ci` to `mergecheck.cjs`, which otherwise prints no `merge:` line for a PR with no check. Then go on as after green CI ([SKILL.md](../SKILL.md), "After a green worker_done"), with these differences:

- **Say it.** No CI is never "CI passed" and never "green": every message, log line, and card says that no CI ran, and so does the final report for each such item. The item's `ext` says it while it waits, and its `done` once it merged. Its `phases` stay 6, because the page calls the next one "CI passed".
- **Below `high`**, the merge question says it right after the PR link, with what ran in its place: "No CI ran on N1 (#41): this repo has no workflow for it. The worker's `npm test` passed at a1b2c3d (212 tests)."
- **A required check that never reports**, also when other checks passed. When `mergeStateStatus` is `BLOCKED`, read the base's rules as [merging.md](merging.md), "At High", does. A required check that is not in `statusCheckRollup`, and that no workflow or app that runs for this PR gives, never reports. Below `high` the item is `ready` all the same, and the merge question names the check: "`main` requires the check `test`, and nothing runs it for N1 (#41), so GitHub holds the merge. It merges only with `--admin`, or once the rule no longer asks for that check." One whose workflow or app does run for this PR is only late: by the table it is **CI started** or **Not started yet**, with the bound of that case. Where the rules have a merge queue whose workflow (`merge_group`) runs the check, the question names the queue in place of `--admin`. A merge through it is only queued at first: the item is `merged` once GitHub says so ([merging.md](merging.md), "After the merge command"). The preflight's run for that merge takes `--queue` in place of `--admin`. At `high` the item is `blocked`, with that as its reason: never `--admin` for a check.
- **What rule 5 leaves to CI** has run nowhere here. Before the item is `ready`, `send` the worker to run at S each suite that its rule 5 names under LEFT TO CI, and the whole suite where a picked part stood in for it, and to report them. Your own run at `high`, below, holds them too. One that cannot run on this machine, or that the repository forbids there: below `high` the merge question names it as not run, and at `high` the item is `blocked`, with that as its reason.
- **A late required check**: `checkswait.cjs` prints `ok: <S>, BLOCKED` at once, since it sees only checks that have reported. That does not end the wait: start it again behind a `sleep 300`, within the same 60 minutes. With an `answered` decision that no CI runs in this repo, and no check reported since, such a check never reports either: the bullet above holds.
- **After `gh pr update-branch`**, start `checkswait.cjs` with `--timeout-ms 60000`: a `waiting:` that says no check has reported yet is the answer you expect. The worker did not verify that head, so run the checks on it yourself, at every level, as the next bullet says.
- **At `high`**, before the merge, run protocol rule 5's commands yourself, once for each S, in the worker's worktree, clean and at S (after `gh pr update-branch`: `git -C <path> fetch origin && git -C <path> merge --ff-only <S>`). Log the commands, how they ended, and S, and after a compaction read that line in place of a second run. All pass: that run stands where green CI would. One fails: send the worker its output, as for red CI.

## Runs after its parent

Take the report on the worker's verification, as above: item `ready`, `phases` 6, and an `ext` that says when its checks run ("The checks of N2 run once N1 (#41) has merged."). Never ask for its merge on that. Once the parent merged and the PR's base is `<baseBranch>` ([merging.md](merging.md), "Merging the bottom of a stack"), decide again: a new base alone starts no workflow, so the case is then **Not started yet**, and the item needs green CI.

## Not started yet

Item `pr`, `phases` 6. Close and reopen the PR once: `gh pr close <n> && gh pr reopen <n>`, which triggers the `pull_request` workflows at the current head. Log it with its time, and in the same turn start `node <this skill's folder>/scripts/checkswait.cjs <repo path> <n>`, as [merging.md](merging.md), "Preflight before asking for approval", starts it. When it ends, read `gh pr checks <n>`. Green: go on with the report. A failed check: `send` the worker its name, to fix by protocol rule 6d. One that still runs: **CI started**, below. Still none: start the script again, until 60 minutes after the reopening by the log; then the item is `blocked`, and its `ext` names what should have run ("`ci.yml` should run on N1 (#41), but it did not start within 60 minutes."). When the developer answers that no CI runs there, record that as an `answered` decision with no `items`, since it is about the repo and must outlive this item, and go on as in **No CI runs here**.

## The other cases

- **CI started**: log the time at which you found this for S, and wait with `checkswait.cjs` as above (`--timeout-ms 300000` while only a run shows), without reopening the PR. A check that still runs, or a run that has left none: start the script again, and decide again once the run ended, until 60 minutes after that line by the log; then the item is `blocked`, with the run's url. A run that failed with no check (`startup_failure`: the workflow file has an error) is red CI: `send` the worker its url. One whose event is `dynamic` has no file to fix: item `blocked`, with its url.
- **Waits for an approval**: a person has to let the workflow run, so never approve it yourself, at any level. Item `pr`, and a `needs` row with the run's url ("Approve the CI run of N1 (#41) on its page."). Then go on as for **CI started**.
- **Conflict**: GitHub starts no `pull_request` workflow until it is resolved. Send the worker its rebase (protocol rule 9).
- **Not known**: it says nothing about CI. Run the command again; a second failure in a row sets the item `blocked`, with the error as its reason.

## Before the worker's report

A worker reports that no check came only 5 minutes after its push (protocol rule 10). When an item in `todo` waits for nothing but this PR and a place under the ceiling is free ([splitting.md](splitting.md), "A free place"), decide the case at `pr-open` instead, with the commands above.

- **No CI runs here**, and `startcheck.cjs` prints `ok:` for the item behind it ([splitting.md](splitting.md), "The reviewed head"): it can start now, stacked on the PR's branch. Say in its `ext` and in the log that no CI ran on its parent. The PR's own item stays `pr` until its worker's report, and nothing else of this file is done for it yet.
- Any other case: wait for the report, and do not reopen the PR for it.
