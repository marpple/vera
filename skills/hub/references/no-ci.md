# A pull request with no checks

Read this when a pull request that should have green CI shows no check at all: `gh pr checks <n>` prints "no checks reported" (exit 1), a worker's report, a failed one included, says "CI: no checks reported" or "CI: not known", `checkswait.cjs` ends with "no check has reported yet", or `statusCheckRollup` holds no check, or only `EXPECTED` ones, in the merge preflight. That is neither green nor red: either no CI runs here, or CI has not started. This file alone says which, and every rule that waits for green CI sends you here.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Which case it is

Decide by what these commands show, never by how long you waited, and decide again at each new head and each new base. S is the PR's head and `<base>` its base, both from the second command. T is the tree that the merge would give, and GitHub reads a `pull_request` workflow from it. A `pull_request_target` workflow comes from the base: when the PR changes `.github/workflows`, read `origin/<base>` too.

```bash
git -C <repo path> fetch origin
gh pr view <n> --json baseRefName,headRefOid,mergeStateStatus,reviewDecision,statusCheckRollup
gh run list --commit <S> --json workflowName,status,conclusion,url
git -C <repo path> merge-tree --write-tree origin/<base> <S>          # T; exit 1 is a conflict
git -C <repo path> ls-tree -r --name-only <T> -- .github/workflows    # read each: git show <T>:<file>
gh pr list --state merged --base main --limit 10 --json statusCheckRollup --jq '[.[].statusCheckRollup[] | select((.workflowName // "") == "") | .name // .context] | unique[]'
```

- A workflow **runs for this PR** when its `on` names `pull_request`, `pull_request_target`, or `push`, and no filter under that event leaves the PR out: `branches` (the PR's base, or under `push` its own branch), `paths` (the files it changes), `tags`, `types`, and the `-ignore` forms.
- **An app reported on earlier PRs** when the last command prints a name: a check that comes from no workflow file, such as another CI service.

Take the first row that holds:

| What you see | Case |
|---|---|
| A command failed, other than `merge-tree` with exit 1 | **Not known** |
| `gh run list` shows a run whose conclusion is `action_required` | **Waits for an approval** |
| `statusCheckRollup` has an entry that is not `EXPECTED`, or `gh run list` shows any other run | **CI started** |
| `merge-tree` exits 1 | **Conflict** |
| A workflow runs for this PR, or the base is `main` and an app reported on earlier PRs | **Not started yet** |
| The base is another PR's branch, and a workflow would run if it were `main`, or an app reported on earlier PRs | **Runs after its parent** |
| None of these | **No CI runs here** |

In doubt (a filter you cannot judge, a branch rule that runs a workflow of another repo) the case is **Not started yet**, never **No CI runs here**.

## No CI runs here

The item is done by its worker's verification: the report holds the summary of protocol rule 5's commands from a run at S. Without it, `send` the report back. Only in this case do you pass `--no-ci` to `mergecheck.cjs`, which otherwise prints no `merge:` line for a PR with no check. Then go on as after green CI ([SKILL.md](../SKILL.md), "After a green worker_done"), with these differences:

- **Say it.** No CI is never "CI passed" and never "green": every message, log line, and card says that no CI ran, and so does the final report for each such item. The item's `ext` says it while it waits, and its `done` once it merged. Its `phases` stay 6, because the page calls the next one "CI passed".
- **Below `high`**, the merge question says it right after the PR link, with what ran in its place: "No CI ran on N1 (#41): this repo has no workflow for it. The worker's `npm test` passed at a1b2c3d (212 tests)."
- **A required check that never reports.** When `mergeStateStatus` is `BLOCKED`, read the base's rules as [merging.md](merging.md), "At High", does. A required check that nothing here runs never reports, also when other checks did. Below `high` the item is `ready` all the same, and the merge question names the check: "`main` requires the check `test`, and nothing runs it for N1 (#41), so GitHub holds the merge. It merges only with `--admin`, or once the rule no longer asks for that check." At `high` the item is `blocked`, with that as its reason: never `--admin` for a check.
- **After `gh pr update-branch`**, start `checkswait.cjs` with `--timeout-ms 60000`: a `waiting:` that says no check has reported yet is the answer you expect. The worker did not verify that head, so run the checks on it yourself, at every level, as the next bullet says.
- **At `high`**, before the merge, run protocol rule 5's commands yourself, once for each S, in the worker's worktree, clean and at S (after `gh pr update-branch`: `git -C <path> fetch origin && git -C <path> merge --ff-only <S>`). Log the commands, how they ended, and S, and after a compaction read that line in place of a second run. All pass: that run stands where green CI would. One fails: send the worker its output, as for red CI.

## Runs after its parent

Take the report on the worker's verification, as above: item `ready`, `phases` 6, and an `ext` that says when its checks run ("The checks of N2 run once N1 (#41) has merged."). Never ask for its merge on that. Once the parent merged and the PR's base is `main` ([merging.md](merging.md), "Merging the bottom of a stack"), decide again: a new base alone starts no workflow, so the case is then **Not started yet**, and the item needs green CI.

## Not started yet

Item `pr`, `phases` 6. Close and reopen the PR once: `gh pr close <n> && gh pr reopen <n>`, which triggers the `pull_request` workflows at the current head. Log it with its time, and in the same turn start `node <this skill's folder>/scripts/checkswait.cjs <repo path> <n>`, as [merging.md](merging.md), "Preflight before asking for approval", starts it. When it ends, read `gh pr checks <n>`. Green: go on with the report. A failed check: `send` the worker its name, to fix by protocol rule 6d. Still none: start the script again, until 60 minutes after the reopening by the log; then the item is `blocked`, and its `ext` names what should have run ("`ci.yml` should run on N1 (#41), but it did not start within 60 minutes."). When the developer answers that no CI runs there, record that as an `answered` decision and go on as in **No CI runs here**.

## The other cases

- **CI started**: wait for it as above, without reopening the PR. A run that failed with no check (`startup_failure`: the workflow file has an error) is red CI: `send` the worker its url.
- **Waits for an approval**: a person has to let the workflow run, so never approve it yourself, at any level. Item `pr`, and a `needs` row with the run's url ("Approve the CI run of N1 (#41) on its page."). Then go on as for **CI started**.
- **Conflict**: GitHub starts no `pull_request` workflow until it is resolved. Send the worker its rebase (protocol rule 9).
- **Not known**: it says nothing about CI. Run the command again; a second failure in a row sets the item `blocked`, with the error as its reason.
