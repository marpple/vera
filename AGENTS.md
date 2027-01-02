# Working in this repo

Vera ships the hub skill for Claude Code and Codex as the stable plugin and a separate opt-in Canary plugin. An existing install gets a stable change only through a release: see "Releasing" in `README.md`.

## Channel changes

- Before editing, classify the change as CORE, EXPERIMENT, PROMOTION or TOOLING. Read [Maintaining Stable and Canary](docs/maintaining-channels.md) for the source, verification, promotion and recovery paths. For a fix, identify the broken contract and reproduce it in each affected channel.
- Change shared behavior once in the root source and compare the regenerated preview. Keep experiments opt-in and preserve approval, permission and data-preservation rules in both channels.
- Promote only named, tested features the developer explicitly accepts. Keep channel identities and live hub data separate. Promotion and release are separate decisions.

## Check

- Before a merge, `node tools/test-changed.cjs` has to pass, run from the repo root: it runs the test files that changed, those that name a file you changed, those that list a folder you changed a file in, and those that read the repo as a whole. This is the full check, and "The full check runs once" below says when it runs. The whole suite, `node --test`, is CI's to run. Run it yourself only where CI cannot, or to look for a failure CI showed: beside the test runs of other sessions it takes many minutes and fails in tests your change never touched.
- CI runs `node --test` on macOS, where the developers work, with Node 26 alone, in two halves at the same time (`node --test --test-shard`), and there is no build step. The required check, `test`, passes when both passed. No test runs on Linux.
- Node 26 is the newest LTS line. CI does not run Node 22, the oldest version Vera supports: a second version takes as many of the few macOS runners again, and pull requests wait for them. A fault that only an older Node shows is found by a report, and it is still a bug to fix.
- The oldest Node Vera supports is the oldest release line Node.js still maintains. `MIN_NODE` in `skills/hub/scripts/preflight.cjs` holds the number and says when it moves; `tests/agents-md.test.cjs` fails until every place that repeats it follows.
- Many tests read the instruction text itself (`tests/skill-text.test.cjs`, `tests/readme.test.cjs`). When you reword a sentence a test quotes, change the test in the same commit and say why in the PR.
- `tests/size-budget.test.cjs` holds a ceiling for the bytes of `skills/hub/SKILL.md` and of the largest reference, for the characters of the longest line, and for the number of lines over 1,500 characters in them. A pull request that adds text there moves it to a reference, puts a new sentence in a paragraph or bullet of its own in place of the end of a long line, or raises the number in the same pull request with the reason under `## What`. It is a ceiling and not a ratchet: a pull request that only cuts never edits a number.

### When a review is over

- **A pass ends the review.** A round without a blocking finding is a pass, and the pull request goes on to its merge. Its small findings are not fixed there, since each fix moves the head and asks for one more round.
- **The small findings of a pass are kept and fixed together**, in one pull request for each area, before the next release of their channel (of either channel, for a file of neither). Until then they stand in the list of the hub that runs the work, else in one issue for the area; a hub that closes moves what is left of its list into that issue. One that is not fixed is named there with its reason.
- **A finding about the description alone**, outside the repo, is corrected and checked against the code by whoever coordinates the work. It needs no new round.
- **From the second round on**, the reviewer reads what changed since the last round and the findings it answers: the rest was read.
- **A part that blocks in two rounds**, in a row or not, leaves the pull request where the rest stands alone. It gets a pull request of its own with its issue, its `Closes` line leaves this body, and the next round reads what the removal changed. Where the rest does not stand alone, the part stays and is fixed here.
- **Over 500 hand-written changed lines, a pull request is cut before its first review.** That is the limit; the 300 lines a hub plans with stay the target. Moves without a change, generated files and the packaged copy do not count. One where every cut leaves a broken state between two merges stays whole and says which state under `## What`.
- What stays: a blocking finding is fixed before its lines merge, and a line that changes after the pass is reviewed before it merges.

### The full check runs once

- While you build and in every review round, run the test files you changed, those that test a script or page you changed, and, when the preview is concerned, `node tools/package-canary.cjs --check`.
- Once the review passed, push the branch at once and open the pull request, if it is not open yet.
- Run the full check once: on the final head, after the review passed and after any rebase, beside CI.
- Merge no head without a full check that passed on exactly that head, also one that only took in a newer `main`. The result stands in the pull request's body under `## Verification` with the commit it ran on; until it has ended, the body says that it still runs.
- When it fails for the change, or a line changes after it, the fix is reviewed before its push, since a review stands only for the lines it read. Then the full check and CI both run again.
- When a test fails for load alone, in a file the change does not touch, run that file alone and report both results. If it passes alone, the full check counts as passed.
- Where a hub of Vera develops Vera, each rule of this section and of "When a review is over" goes before the worker protocol of a hub and its steps for a merge: the protocol asks for the full check before each review, and a hub merges on green CI without seeing the full check.
- The full checks of one user on one computer take turns. A run that waits says for which one and starts by itself, after 30 minutes at the latest. `--list` never waits, and `--now` starts at once, for a person who knows why. Runs that come later wait for it too; those already waiting do not. A test file that runs for over 20 minutes is ended and named, and the check fails.
- Nothing else is less than before: a test fails before its code is written, a review reads every line, CI runs the whole suite before a merge, and `test` and `sandbox` stay required.

### When a real hub runs

A pull request that changes a file under `skills/` or `hooks/` needs a run of a real hub in the sandbox repo: the tests read the text and run the scripts, but cannot show what a hub does with them. A passing `node --test` is not this step. The table says when the run is, and which line the pull request holds for it in a `### Sandbox run` part under `## Verification`. The first row that fits holds. What each line must name, how to run a hub, and what a change to a long session (a compaction, a resume) must reach: "Trying a change in a real hub" in `tests/AGENTS.md`.

| Kind of change | When a real hub runs | Line of the part |
|---|---|---|
| A release | Before the merge. None is needed when it changes nothing but its version and every pull request since the last release of its channel ran before its merge or is a change the page decides alone | `Ran on:`, in a Canary release with `Stable ran:` for what the Stable run reached of files both copies share. Without a run `Each ran:`. `Page tested:` beside either, or alone |
| A promotion from Canary | Before the merge. None is needed when the preview already ran what it moves: it leaves the packaged preview byte for byte as it was, changes no file that is always risky, the tests of what it promotes run both copies (`copies` in `tests/channel.cjs`), and the `sandbox` check held every pull request that changed the promoted experiments for a run of the preview before its merge | `Ran on:`, with `Ran with:` for a shared run. Without a run `Experiments ran:` |
| One of the five points below, or a file the `sandbox` check lists as always risky | Before the merge | `Ran on:`, with `Ran with:` for a shared run |
| A new Canary experiment that is only seen (below) | May wait for the next Canary release | Always `Run at release:` when it waits |
| Any other new Canary experiment, and any other change to `tools/canary/profile.json` | Before the merge | `Ran on:`, with `Ran with:` for a shared run |
| A change the dashboard's script decides alone, with a test that draws the page on each side of it | Not at all, before the merge or at the release | None, or `Page test:` to have the check hold it to that |
| Any other change | At the next release of its channel, whose run covers it. That is the usual case | None, or `Run at release:` to say what that run has to reach |

The five points:

1. What counts as an approval or an answer, or how one reaches the hub or a worker.
2. What the hub checks before, or does at, the opening or the merge of a pull request or a deploy step.
3. How work is saved, moved or deleted (worktrees, branches, patches, `state.js`).
4. What a worker or the hub may run without asking.
5. How a hub goes on after a compaction, a resume, a handover or an upgrade, the hooks included.

- In doubt, it runs before the merge. The reviewer checks a pull request without a run against the five points.
- A change that a script decides alone, and whose tests run that script on each side of it (a number it compares, a message it prints, a format it reads), is "any other change" unless one of the five points is what it decides. Whether one of them is what the page decides (what counts as an answer, what an approval sends) the check cannot tell: the reviewer reads it, and such a change runs.
- The `sandbox` check (`.github/workflows/sandbox.yml`) asks for a run of a release, a promotion, a new Canary experiment that is not only seen, and a change to the files its script lists as always risky; that list is a floor, not the whole rule.
- For changes to `canary/skills/`, `canary/hooks/` or `canary/.claude-plugin/plugin.json`, run the packaged preview separately and report it under `### Canary sandbox run` with the same format and the same rule for when it runs. A change to both runtimes needs both sections, including for releases; each is judged apart.
- One case needs no Canary section: every Canary file the pull request changes is, byte for byte, the root file it also changes, as the packager copies a shared script, or takes the same change as that root file: the same lines removed and added, in the same order, as `git diff -U0` shows them. The Stable part stands for those files. A file an experiment patches on other lines is such a file; where the patch touches a line the pull request changes, or the preview's file changes in one more place, the Canary section stays. A Canary release and a change to `tools/canary/profile.json` keep their own run, with two exceptions: a promotion that needs no run (above), and a new experiment that is only seen (the next two points).
- A new Canary experiment that is only seen may wait for the next Canary release. The pull request then does nothing to the profile but add names, changes no file under `skills/` or `hooks/`, and changes nothing of the packaged preview but three files in `canary/skills/hub/`: `templates/dashboard.html`, `templates/doc.html` and, in `references/dashboard.md`, the section "What the page shows, and from which field". The other sections of that reference are the hub's steps for an answer, a permission prompt and a queued merge.
- Such a pull request never waits in silence: its `### Canary sandbox run` part holds the line the table names. The check cannot tell one change of the dashboard from another, and the page also holds the to-do tickets, the permission prompts, the level table and the update notice, with the buttons an answer is sent with. A change to what one of them shows, offers or sends runs before the merge. The section of the reference also holds steps of the hub: clearing `askId` and `waiting`, and loading an open page again after a resume or an upgrade. A change to those runs before the merge too.
- The run of a Canary release need not reach again what the Stable release's run reached of a pull request whose Canary files repeat the root files it also changed (the one case above): the part names both runs (the table), and every pull request since the last Canary release stands on one of its lines.

## Where things live

Three folders have their own guide, with a table of the files in them: `skills/AGENTS.md`, `tests/AGENTS.md`, and `.github/AGENTS.md`. Read the one for the folder you work in. There is none below `skills/hub/`, because what is in that folder is installed on users' machines.

- `skills/hub/SKILL.md` and `skills/hub/references/`: what the hub agent follows. Write them in English, examples included; the `ko` label tables in `skills/hub/templates/` are the Korean locale.
- `skills/hub/templates/`: files the hub copies into each hub folder. It never edits them there, except `state.js`, which it fills once and then edits after every event. When you add, rename, or remove a template, update all four copy lists: the hub folder table and "Resume" in `skills/hub/SKILL.md`, step 5 "Build the folder" in `skills/hub/references/start.md`, and step 1 of the second part of `skills/hub/references/upgrade.md`. Only step 5 copies `state.js`: copying it on a resume would overwrite the hub's live state. A list that misses a template leaves resumed hubs on the old copy. `tests/template-copies.test.cjs` fails when a list differs from the folder.
- `skills/hub/scripts/`: scripts the hub runs from this skill's folder, never copied.
- The worker protocol: the parts of `skills/hub/references/` that `skills/hub/scripts/protocolhash.cjs` hashes. A hub that resumes after one of them changed sends the new text to its live workers, so write each rule to hold for a worker that started under the old one.
- `docs/`: contributor guides and the images `README.md` shows. `docs/render.cjs` makes all of them from `skills/hub/templates/dashboard.html`, `skills/hub/templates/walkthrough.html`, and one sample feature. After a change that a user would see in either page, or in what the diagrams draw (the autonomy levels in `skills/hub/SKILL.md`, `skills/hub/references/review.md`), run `node docs/render.cjs` and commit the images with the change. Draw a new diagram in `docs/render.cjs`, in the pages' own style, not in Mermaid.
- `tools/`: what a maintainer runs, never installed. `package-canary.cjs` builds and checks the preview, `test-changed.cjs` is the full check, `review-stats.cjs` counts the review rounds a hub folder recorded, and with `--repo` what moved the head before each later round, to compare a change to the review rules with the runs before it, and `stage-stats.cjs` counts the pull requests that passed through each hub folder and the ones it planned, beside what its stage's row estimated, to hold the limits of a stage review against real runs, and `sandbox-run.cjs` does the mechanical steps of a sandbox run (the frozen copy and the lines to type, a free feature name, the wait on the hub folder, the frame of the pull request's part, the cleanup) and answers nothing. Its `seed` builds, from a fixture under `tools/sandbox-seeds/`, the state a hub left at a prepared point, for a run that starts there (`tests/AGENTS.md`, "Trying a change in a real hub").
- `hooks/`: the plugin's hooks, for Claude Code and Codex, which both read `hooks.json`; Codex runs a hook only once the user trusted it, and again after each update. It runs `skills/hub/scripts/compacted.cjs` after every compaction, and `noprompt.cjs` beside it when Claude Code is about to ask for permission for a shell command. A hook runs in every session of every user who has the plugin, so it must print nothing outside a hub and never fail.
- `.claude-plugin/`: the plugin and marketplace manifests. Change `version` in `.claude-plugin/plugin.json` only in a release pull request, together with `skills/hub/VERSION` and the line `OWN_VERSION` of `skills/hub/templates/sync.cjs`, which must hold the same version.
- `skills/hub/agents/openai.yaml`: how Codex shows the skill. It keeps the hub direct-invocation only, as the frontmatter of `skills/hub/SKILL.md` does on Claude Code.

## Portability

Everything under `skills/` runs on someone else's machine: no absolute paths, user names, or local tools beyond the prerequisites in `README.md`. One kind of tool may go beyond them: an optional one that the skill uses only when it finds it, works without, and installs only after the developer said yes to that question. Today that is Plannotator, which `skills/hub/scripts/plannotator.cjs` finds; it never becomes a prerequisite, and `preflight.cjs` does not check it. `tests/skill-text.test.cjs` checks for the common cases. `README.md` holds no Hangul.

## Language

Vera is for users everywhere, so English is the language of the repo and of everything on GitHub. The developer may talk to you in another language: answer them in theirs, and still write these in English.

- Every file in the repo: skill text, scripts and their comments, tests, docs, and the forms and templates under `.github/`.
- Commit subjects and bodies, pull request titles and bodies, issues, review comments, and release notes.
- The manifests in `.claude-plugin/`, and the repo's description and topics on GitHub.

Another language belongs in the repo only as a locale the product supports or a test of one: the `ko` label tables in `skills/hub/templates/`, and the fixtures and tests for them. Do not translate these away, and do not add a file written in another language.

## Issues, branches, and review

The steps a person follows are in `CONTRIBUTING.md`. These are the rules, and GitHub enforces the ones about `main` with the ruleset recorded in `.github/rulesets/main.json`.

- **An issue first.** A bug, a wrong instruction, or a check that fails on `main` gets an issue from the bug form in `.github/ISSUE_TEMPLATE/` before the fix, and a new behaviour gets one from the feature form before the work. A change that needs no explaining, such as a typo, may go straight to a pull request that says so under its issue heading.
- **A security problem is never a public issue.** Follow `SECURITY.md`.
- **`main` takes no direct push.** Every change reaches it through a pull request from a branch.
- **A pull request merges by squash only**, with `test` and `sandbox` green, a full check that passed on its head, and every review conversation resolved. GitHub does not see the full check: whoever merges reads it in the body. Nobody bypasses this, admins included. The branch need not hold the newest `main`, except for a release: CI runs again on `main` after a merge, and a red `main` is fixed before the next merge and before any release.
- **`main` has at most one running and one waiting run of `ci`.** A run that started goes on to its end. Of the runs that wait only the newest stays, and it stands for every merge since the run before it; GitHub shows the ones it replaced as cancelled. A release needs a green run of the newest `main` on Node 26: wait for that run.
- **A red `main` can stand for several merges.** `gh run list --workflow ci --branch main --json conclusion,headSha,displayTitle` shows the red commit and the last green one before it, and `git log --oneline <green>..<red>` the merges between them. In a worktree of your own, run the test file that failed at each of those commits, oldest first: the first that fails is the one to fix. Do not re-run an older commit's run while a newer one waits, since it would take that one's place.
- **An approval is not required to merge.** Ask for a review when the change is risky or you want a second reader, and resolve what the reviewer raises before the merge: fix what blocks, and keep the rest ("When a review is over").
- **GitHub folds the packaged Canary copy in a diff, and folded does not mean checked.** `.gitattributes` marks the files that `tools/package-canary.cjs` writes under `canary/`. A reviewer may skip them only where the pull request changes neither a file under `tools/canary/` nor `tools/package-canary.cjs`, and the log of the `sandbox` check, for the head under review, holds a line that begins with `This pull request changes <n> file(s) of the packaged preview, each the same as the root file it changes`. The line may go on with `or changed by the same lines as that file`.
- **In every other case, open the folded files and read them**, above all where a patch or the profile changed. With a changed patch the check can print the line all the same: it does not read the patches, and it compares which lines changed, not where they stand. It prints the line for all the changed files of the preview together or not at all: one file that does not repeat its root file, a changed profile, or a `### Canary sandbox run` part in the body leaves it out, though other files repeat theirs. It never covers `canary/LICENSE`, which the check does not count. Do not go by the line where the pull request changes the check itself, which then runs as the pull request has it.
- **As an agent, never approve a pull request, and never merge one unless the developer asks you to in this conversation.** When a rule blocks a merge, say which one and stop: do not use `--admin`, change the ruleset, or push to `main` another way.
- **Only a maintainer merges**: an MCO developer with write access. Anyone else opens a pull request from a fork.

## Commits and pull requests

- A pull request has one concern, but it may hold several small fixes when all of these are true: they are of one area (the same script or the same part of a page); each is small and has its own issue, and the pull request closes each (`Closes #a`, `Closes #b`), but small findings kept from reviews that passed may share one issue for their area; `## What` has a row for each fix, and each fix has its own test. A change stays alone in two cases, however small it is, a kept finding included: it changes one of the five points of `AGENTS.md`, "Check", so that its run and its revert stay its own; or it adds a behaviour, or is a release or a promotion. A fix that turns out wrong is taken out by a new pull request that removes that fix alone, not by a revert of the whole.
- Branch from `origin/main`. The title becomes the commit subject on `main`.
- Titles and commit subjects are English sentences in the imperative mood with no type prefix, such as "Refuse gh pr merge in a Claude worker's worktree". The commit body says what changed and why. With several fixes, the title names the area and what the fixes have in common, and the body of the squash commit lists each fix.
- The pull request body fills `.github/PULL_REQUEST_TEMPLATE.md`: `## What` (the change and the reason, with a table when cases differ and a row for each fix when there are several), `## Issue` (`Closes #<n>`, one for each issue), `## Verification` (the commands you ran and what they printed, such as the `node --test` count), and the checklist.
- Name no AI agent in commits or pull requests: no `Co-Authored-By` trailer for an agent and no "Generated with" line.
- A merged release pull request is tagged and published by `.github/workflows/release.yml`: do not create the tag by hand.
