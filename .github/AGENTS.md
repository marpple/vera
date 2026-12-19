# .github

**Parent context:** `../AGENTS.md`
**Generated:** 2026-11-24 · **Updated:** 2026-12-19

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
| `workflows/` | `ci.yml` runs `node --test` on Linux with Node 18 and 26, and on macOS with Node 26; `sandbox.yml` runs `scripts/sandboxcheck.cjs` on every pull request; `release.yml` tags and publishes a release when `version` in the plugin manifest changes on `main` |
| `scripts/` | `sandboxcheck.cjs`, the `sandbox` check: it fails a pull request that changes `skills/` or `hooks/` until its body names, under `### Sandbox run`, a commit whose changes there are the pull request's own. It replays that commit's change onto the pull request's fork point with `git merge-tree`, so it needs git 2.40 or newer. The check cannot see the run itself: whoever reads the pull request reads what that part says the hub did |
| `rulesets/` | `main.json` and `release-tags.json`, the rulesets as they are applied in the GitHub settings |

## For AI Agents

### Working In This Directory

- The files in `rulesets/` are a record, not what GitHub reads. A rule changes in two steps: a pull request that changes the file, then the same change in the GitHub settings. Do not change the settings alone.
- The checks `rulesets/main.json` requires are the Linux jobs of `workflows/ci.yml`, one for each Node version in its matrix, and the `sandbox` job of `workflows/sandbox.yml`. The macOS job reports but is not required. When the Node matrix changes, change both.
- `workflows/sandbox.yml` runs on `pull_request_target`: GitHub runs it, and the script, as they are on `main`, so a pull request cannot change what the check runs, and a change to the check applies once it merges. It reads the pull request's commits with git, reads the body from the event file, and runs nothing from the pull request. Keep it so: no checkout of the pull request's head, no `${{ }}` of text the author writes, and actions pinned to commits. A pull request could still add a job named `sandbox` to a workflow of its own and report a passing check of that name. `tests/repo-setup.test.cjs` refuses that name in any other workflow, but it runs from the pull request's own copy, so it only catches a mistake: the reviewer of a change under `.github/` is the guard.
- `workflows/ci.yml` runs exactly one command, and reads the repo only. A workflow that needs to write declares its own `permissions`.
- Do not tag a release by hand: `workflows/release.yml` does it, and skips a version that already has a tag.
- Write the forms and the template in English.

### Testing Requirements

`tests/repo-setup.test.cjs` reads these files, and `tests/sandboxcheck.test.cjs` runs `scripts/sandboxcheck.cjs`: run `node --test` from the repo root.

## Dependencies

### Internal

- `AGENTS.md` and `CONTRIBUTING.md` state the rules these files carry out.
- `.claude-plugin/plugin.json` holds the `version` the release workflow reads; `skills/hub/VERSION` holds the same version for the hub's update check.

## Manual Notes

Notes under this heading are written by people and kept when this file is regenerated.
