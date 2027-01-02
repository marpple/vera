# .github

**Parent context:** `../AGENTS.md`
**Generated:** 2026-11-24 · **Updated:** 2026-12-30

## Purpose

How the repo itself is run on GitHub: the forms an issue starts from, the pull request template, who is asked to review, the checks, the release, and a record of the rulesets. Nothing here is part of what users install.

## Key Files

| File | Description |
|------|-------------|
| `PULL_REQUEST_TEMPLATE.md` | The body of every pull request: What, Issue, Verification, Checklist |
| `CODEOWNERS` | Who is asked to review each pull request |
| `dependabot.yml` | A weekly check of the actions the workflows use |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `ISSUE_TEMPLATE/` | `bug.yml` and `feature.yml`, the two forms; `config.yml` turns blank issues off and sends a vulnerability to a private report |
| `workflows/` | `ci.yml` runs `node --test` on macOS with Node 26 alone, in two halves, and its `test` job passes when both passed; `sandbox.yml` runs `scripts/sandboxcheck.cjs` on every pull request; `release.yml` tags and publishes a release when `version` in the plugin manifest changes on `main` |
| `scripts/` | `sandboxcheck.cjs`, the `sandbox` check: it fails a release, a promotion, and a change to the files in the script's `RISKY` list until the body names, under `### Sandbox run`, a commit whose changes under `skills/` and `hooks/` are the pull request's own; a release may name one that differs from its head only in the version. Any other change to them passes without a part, and the line `Run at release: <reason>` in one says what the release's run has to reach. It independently checks packaged Canary skills, hooks and the plugin manifest under `### Canary sandbox run`, and asks for no such part where every changed Canary file is the root file the pull request also changes, or takes the same change as it (the lines `git diff -U0` shows removed and added, in their order). A named commit that holds more than the pull request counts with a line `Ran with: #<number>` under it: the script lays the pull request's change onto that commit with `git merge-tree` and passes when nothing changes there; whose the rest of the commit is, it takes from the line. A change to the Canary profile keeps its run, unless it only adds experiments that change nothing but the files in the script's `SEEN` list, and of the dashboard's reference only the section on what the page shows: such a pull request may wait, and fails until its part says so with `Run at release: <reason>`. A release may name every pull request merged into its channel since the last release in place of a run, `Each ran: #<number>`: the script reads those numbers from the subjects on the base branch. A part may name a test in place of a run, `Page test: tests/<file>.test.cjs`: the script passes it when `templates/dashboard.html` is the only file of the channel the pull request changes, the profile is untouched, and the named test changed with it, is there at the head, requires `./page.cjs` and names the dashboard; a release names such pull requests on `Page tested: #<number>`, which the script holds against the same reading of each one's commit. A Canary release may add under its own run `Stable ran: #<number> on <full hash>`: the script then asks that every pull request since the last Canary release stands on one line, and reads in the commits that both copies took the change of each one on this line and that the Stable release's run held it. A promotion may name the pull requests that ran its experiments in place of a run, `Experiments ran: #<number>`: the script passes it when the profile only loses names with their patches, nothing of the packaged preview or of the `RISKY` list changes, and every commit on the base branch that changed the lines an experiment's patch adds or removes since the patch was added is a numbered pull request the line names and one the script's own rule held for a Canary run. It reads no pull request's body. `AGENTS.md`, "Check", says when a real hub runs, and `tests/AGENTS.md`, "The lines of the part", what each line must name. It replays that commit's change onto the pull request's fork point with `git merge-tree`, so it needs git 2.40 or newer. Where that conflicts, it leaves out the commits of a stacked parent whose whole change the fork point already holds, and its output names the last one left out. The check cannot see the run itself: whoever reads the pull request reads what that part says the hub did |
| `rulesets/` | `main.json` and `release-tags.json`, the rulesets as they are applied in the GitHub settings |

## For AI Agents

### Working In This Directory

- The files in `rulesets/` are a record, not what GitHub reads. A rule changes in two steps: a pull request that changes the file, then the same change in the GitHub settings. Do not change the settings alone.
- The checks `rulesets/main.json` requires are the `test` job of `workflows/ci.yml` and the `sandbox` job of `workflows/sandbox.yml`. `test` runs no test: it passes only when every job of the suite passed, on macOS, for each half of the matrix. So the matrix changes without a change to the ruleset. A job's name is the required context: a renamed `test` or `sandbox` blocks every pull request until the ruleset in the GitHub settings names it.
- `workflows/sandbox.yml` runs on `pull_request` with a read-only token, as `ci.yml` does: GitHub blocks `pull_request_target` in a public repository unless an Actions policy allows it, and this repo has none. So a pull request that changes the workflow or `scripts/sandboxcheck.cjs` is judged by its own copy, as one that changes a test is: whoever reviews a change under `.github/` reads it as a change to a check. The script only reads commits with git and reads the body from the event file. Keep it so: no `${{ }}` of text the author writes, and actions pinned to commits. A pull request could also add a job named `sandbox` to another workflow and report a passing check of that name; `tests/repo-setup.test.cjs` refuses that name elsewhere, which catches a mistake, not an intent.
- `workflows/ci.yml` runs one command on the repo, `node --test` with the half of the files that job has, and reads the repo only. No run of it holds a runner: a test fails after ten minutes (`--test-timeout`), and a job of the suite ends after 30 minutes (`timeout-minutes`), which alone ends a file whose tests are over while a process it started lives. Do not add `--test-force-exit` for that: on Node 22.24.0 it lost the last results of a file, and the run stayed green. A new push to a pull request ends the run of the push before it. On `main` a run that started goes on to its end, and of the runs that wait on `main` only the newest stays: all of them share one concurrency group, and a run that is started again joins it too. CI does not run Node 22, the oldest version Vera supports (`AGENTS.md`, "Check"). A workflow that needs to write declares its own `permissions`.
- Do not tag a release by hand: `workflows/release.yml` does it, and skips a version that already has a tag.
- Write the forms and the template in English.

### Testing Requirements

`tests/repo-setup.test.cjs` reads these files, and `tests/sandboxcheck.test.cjs` runs `scripts/sandboxcheck.cjs`: run these two while you build, and run `node tools/test-changed.cjs` from the repo root once, beside CI (`AGENTS.md`, "The full check runs once").

## Dependencies

### Internal

- `AGENTS.md` and `CONTRIBUTING.md` state the rules these files carry out.
- `.claude-plugin/plugin.json` holds the `version` the release workflow reads; `skills/hub/VERSION` holds the same version for the hub's update check, and the line `OWN_VERSION` of `skills/hub/templates/sync.cjs` for the sync's.

## Manual Notes

Notes under this heading are written by people and kept when this file is regenerated.
