# Contributing to Vera

Vera is maintained by the development team at Marpple Corporation (MCO) and is open to everyone: issues and pull requests are welcome from any user. This page takes you from finding a problem to a change merged into `main`. The rules an agent follows are in [AGENTS.md](AGENTS.md); where the two differ, `AGENTS.md` holds.

Write issues, pull requests, commits, and review comments in English.

## The steps at a glance

| Step | What you do | What it takes to pass |
|---|---|---|
| 1. Issue | Open an [issue](https://github.com/marpple/vera/issues/new/choose) for the problem or the proposal | Every required field of the form is filled |
| 2. Branch | Branch from `origin/main`, or from your fork | One concern per pull request, or [several small fixes of one area](#4-open-the-pull-request) |
| 3. Change and test | Make the change and run the tests it concerns | Each of them passes |
| 4. Pull request | Open it with the template filled | The `test` and `sandbox` checks pass |
| 5. Review and full check | Ask for a review when the change is risky or you want a second reader; then run `node tools/test-changed.cjs` once, beside CI | Every review conversation is resolved, and every test it picks passes |
| 6. Merge | A maintainer squash-merges it | The checks are green, the full check passed on that head, and the conversations are resolved |

## 1. Open an issue first

- A bug, a wrong instruction, or a check that fails on `main`: the **Bug report** form.
- A new behaviour or a change to one: the **Feature request** form, before you start the work.
- A security vulnerability: never a public issue. Follow [SECURITY.md](SECURITY.md).
- A change that needs no explaining, such as a typo, may go straight to a pull request. Say so under its "Issue" heading.

## 2. Work on a branch

`main` is protected and takes no direct push. Every change goes through a branch and a pull request.

```sh
git fetch origin
git switch -c <branch name> origin/main
```

Without write access, fork the repo and open the pull request from a branch of your fork.

## 3. Change and test

Before editing, use [Maintaining Stable and Canary](docs/maintaining-channels.md) to classify the change, locate its source and choose the verification for each affected channel. Keep the change record in the issue or pull request.

```sh
node tools/test-changed.cjs
```

- That is the full check, and it runs once, beside CI: after the review passed, if you asked for one. Write its result and the commit it ran on under `## Verification`; no head merges without one. While you build and in every review round, run only the tests your change concerns: [The full check runs once](AGENTS.md#the-full-check-runs-once).
- It runs the test files your change can break: the ones that changed, the ones that name a file you changed, the ones that list a folder you changed a file in, and the ones that read the repo as a whole. The whole suite, `node --test`, is CI's to run; on a machine that runs other things it takes many minutes and can fail in tests you did not touch.
- There is no build step. CI runs `node --test` on macOS with Node 26 alone, in two halves at the same time, and the required check `test` passes when both passed. No test runs on Linux. CI does not run Node 22, the oldest version Vera supports: a fault that only an older Node shows is found by a report, and it is still a bug to fix.
- Many tests read the instruction text itself. When you reword a sentence a test quotes, change the test in the same pull request.
- A change to a file under `skills/` or `hooks/` also needs a run of a real hub in the sandbox repo. A release, a promotion, and a change to one of the five points in [AGENTS.md](AGENTS.md#check) run before they merge, written up under `### Sandbox run` in the pull request; the `sandbox` check waits for that part where the change is a release, a promotion, or touches a file on its list. A run before the merge starts as soon as the review passed, if you asked for one, without waiting for the full check or CI. One run may stand for several pull requests the hub ran together: each names the commit that ran and, under it, the others with `Ran with: #<number>, #<number>`. Any other change runs at the next release and needs nothing in the body, except for a new Canary experiment (below); the line `Run at release: <reason>` in that part may say what the release's run has to reach. A change the dashboard's script decides alone, with a test that draws the page on each side of it (`tests/page.cjs`), needs no run and no such line: the line `Page test: tests/<file>.test.cjs` in that part has the check hold it to that. The sandbox repo is private to the maintainers: without access, say so in that part, and a maintainer runs the hub and fills it in.
- For changes to `canary/skills/`, `canary/hooks/` or `canary/.claude-plugin/plugin.json`, run the packaged preview separately and report it under `### Canary sandbox run` with the same format and the same rule for when it runs. A change to both runtimes needs both sections, including for releases. One case needs no Canary section: every Canary file the pull request changes is, byte for byte, the root file it also changes, as the packager copies a shared script, or takes the same change as that root file (the same lines removed and added, in the same order). The Stable part stands for those files. A Canary release and a change to `tools/canary/profile.json` keep their own run, with two exceptions: the next two points, and a promotion that leaves the packaged preview as it was and names, under `### Sandbox run`, every pull request that changed its experiments and ran them in the preview: `Experiments ran: #<number>, #<number>` ([tests/AGENTS.md](tests/AGENTS.md#the-lines-of-the-part)).
- A new Canary experiment that is only seen may wait for the next Canary release. The pull request then does nothing to the profile but add names, changes no file under `skills/` or `hooks/`, and changes nothing of the packaged preview but three files in `canary/skills/hub/`: `templates/dashboard.html`, `templates/doc.html` and, in `references/dashboard.md`, the section "What the page shows, and from which field". The other sections of that reference are the hub's steps for an answer, a permission prompt and a queued merge.
- Such a pull request never waits in silence: its `### Canary sandbox run` part holds the line `Run at release: <reason>`, which says why none of the five points applies and what the release's run has to look at. The check cannot tell one change of the dashboard from another, and the page also holds the to-do tickets, the permission prompts, the level table and the update notice, with the buttons an answer is sent with. A change to what one of them shows, offers or sends runs before the merge. The section of the reference also holds steps of the hub: clearing `askId` and `waiting`, and loading an open page again after a resume or an upgrade. A change to those runs before the merge too.
- Everything under `skills/` runs on someone else's machine: no absolute paths, user names, or tools beyond the prerequisites in the README.
- `version` in `.claude-plugin/plugin.json`, `skills/hub/VERSION` and the line `OWN_VERSION` of `skills/hub/templates/sync.cjs` change only in a release pull request, together.

Before the first push and every update, run `node tools/check-publication.cjs` from a trusted checkout after committing. Follow the [publication checklist](SECURITY.md#checking-outgoing-commits) for forks, the optional Git hook and the material you still need to review by hand.

## 4. Open the pull request

- A pull request has one concern, but it may hold several small fixes when all of these are true: they are of one area (the same script or the same part of a page); each is small and has its own issue, and the pull request closes each (`Closes #a`, `Closes #b`), but small findings kept from reviews that passed may share one issue for their area; `## What` has a row for each fix, and each fix has its own test. A change stays alone in two cases, however small it is, a kept finding included: it changes one of the five points of `AGENTS.md`, "Check", so that its run and its revert stay its own; or it adds a behaviour, or is a release or a promotion. A fix that turns out wrong is taken out by a new pull request that removes that fix alone, not by a revert of the whole.
- The title is an English sentence in the imperative mood, with no type prefix such as `feat:`. After the squash merge it is the commit subject on `main`. With several fixes, the title names the area and what the fixes have in common, and the body of the squash commit lists each fix.
- Fill the four headings of the template: What, Issue, Verification, Checklist.
- A pull request that fixes an issue says `Closes #<number>` under "Issue", once for each issue.
- A pull request that changes no file under `skills/`, `hooks/` or `canary/` may give the change record as one line, and may delete the two checklist lines about the sandbox.
- Name no AI agent in commits or in the pull request.

## 5. Review

- For changes to workflows, checks, hooks or approval rules, follow the [human review procedure](SECURITY.md#when-to-request-human-review). A maintainer must allow workflow runs for all outside contributors to a fork pull request. Allowing a run does not approve the change.
- An approval is not required to merge. Ask for a review when the change is risky or you want a second reader; the maintainer is requested automatically on every pull request.
- GitHub folds the packaged Canary copy in the diff, and folded does not mean checked. Open those files and read them, except where the pull request changes neither `tools/canary/` nor `tools/package-canary.cjs` and the `sandbox` check says that they repeat the root files: [AGENTS.md](AGENTS.md#issues-branches-and-review) names the line to look for.
- A review that passed is over: what blocks is fixed in the pull request, and small findings are kept and fixed together later. That, and when a pull request is cut, is in [AGENTS.md](AGENTS.md#when-a-review-is-over).
- Every review conversation must be resolved before the merge.
- The checks and the other rules apply to everyone, admins included.

## 6. Merge

- Only a maintainer merges: an MCO developer with write access to this repo.
- Squash is the only merge method, and the branch is deleted after the merge.
- The branch need not hold the newest `main`: CI runs again on `main` after a merge, and of the runs that wait on `main` only the newest stays. A release is the exception, since what merges must be what its run saw, and it needs a green run of the newest `main`. What to do with a red `main` that stands for several merges is in [AGENTS.md](AGENTS.md#issues-branches-and-review).
- A merge alone does not reach an existing install, which gets a change through a release. A new install between two releases gets the plugin from `main` as it stands. See [Releasing](README.md#releasing) in the README.

## Repo settings

The rules for `main` and for release tags are GitHub rulesets, recorded as they are applied in `.github/rulesets/`. To change a rule, merge a pull request that changes that file, then apply it in the GitHub settings.
