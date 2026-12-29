# Working in this repo

Vera ships the hub skill for Claude Code and Codex as the stable plugin and a separate opt-in Canary plugin. Users get a stable change only through a release: see "Releasing" in `README.md`.

## Channel changes

- Before editing, classify the change as CORE, EXPERIMENT, PROMOTION or TOOLING. Read [Maintaining Stable and Canary](docs/maintaining-channels.md) for the source, verification, promotion and recovery paths. For a fix, identify the broken contract and reproduce it in each affected channel.
- Change shared behavior once in the root source and compare the regenerated preview. Keep experiments opt-in and preserve approval, permission and data-preservation rules in both channels.
- Promote only named, tested features the developer explicitly accepts. Keep channel identities and live hub data separate. Promotion and release are separate decisions.

## Check

- Before you push, run `node tools/test-changed.cjs` from the repo root: it runs the test files that changed, those that name a file you changed, and those that read the repo as a whole. The whole suite, `node --test`, is CI's to run. Run it yourself only where CI cannot, or to look for a failure CI showed: beside the test runs of other sessions it takes many minutes and fails in tests your change never touched.
- CI runs `node --test` on macOS, where the developers work, with Node 22 (the oldest `README.md` allows) and Node 26, each in two halves at the same time (`node --test --test-shard`), and there is no build step. The required check, `test`, passes when all four passed. No test runs on Linux.
- The oldest Node Vera supports is the oldest release line Node.js still maintains, and CI's other version is the newest LTS line. `MIN_NODE` in `skills/hub/scripts/preflight.cjs` holds the number and says when it moves; `tests/agents-md.test.cjs` fails until every place that repeats it follows.
- Many tests read the instruction text itself (`tests/skill-text.test.cjs`, `tests/readme.test.cjs`). When you reword a sentence a test quotes, change the test in the same commit and say why in the PR.
- `tests/size-budget.test.cjs` holds a ceiling for the bytes of `skills/hub/SKILL.md` and of the largest reference, for the characters of the longest line, and for the number of lines over 1,500 characters in them. A pull request that adds text there moves it to a reference, puts a new sentence in a paragraph or bullet of its own in place of the end of a long line, or raises the number in the same pull request with the reason under `## What`. It is a ceiling and not a ratchet: a pull request that only cuts never edits a number.
- A pull request that changes a file under `skills/` or `hooks/` needs a run of a real hub in the sandbox repo: the tests read the text and run the scripts, but cannot show what a hub does with them. It runs before it merges when it is a release, a promotion from Canary, or changes one of these five points. In doubt, it runs.
  1. What counts as an approval or an answer, or how one reaches the hub or a worker.
  2. What the hub checks before, or does at, the opening or the merge of a pull request or a deploy step.
  3. How work is saved, moved or deleted (worktrees, branches, patches, `state.js`).
  4. What a worker or the hub may run without asking.
  5. How a hub goes on after a compaction, a resume, a handover or an upgrade, the hooks included.
- Any other change runs at the next release of its channel. That is the usual case, and it needs nothing in the body, except for a new Canary experiment (below): the release's run covers it. A change that a script decides alone, and whose tests run that script on each side of it (a number it compares, a message it prints, a format it reads), is such a change unless one of the five points is what it decides.
- A run before the merge starts as soon as the review passed, if you asked for one, without waiting for CI. It is written up under `## Verification`, in a `### Sandbox run` part: a line `Ran on: <full hash>` that names the pull request's commit the copy under test held, then what the hub did and which cases the run did not reach. A passing `node --test` is not this step. Without access to the sandbox repo, a contributor says so in that part, and a maintainer runs the hub and fills it in. How to run one, and what a change to a long session (a compaction, a resume) must reach: "Trying a change in a real hub" in `tests/AGENTS.md`.
- A pull request whose run waits for the release may say what that run has to reach, with one line in that part in place of `Ran on:`: `Run at release: <reason>`. The reviewer checks a pull request without a run against the five points. The release's part names each pull request since the last release of its channel that had no run of its own, and what the run reached of it.
- A release whose every pull request since the last release of its channel ran before its merge needs no run of its own, when it changes nothing but its version. Its part names them on one line, `Each ran: #<number>, #<number>`, and the check reads in the history which ones it has to name.
- A release's `Ran on:` may name a commit whose files in its channel are its head's except for the version, such as the run of the last pull request before the release. The version is `VERSION` and the line `OWN_VERSION` of `sync.cjs`; in Canary also the manifest's `version` and the version its three pages show. A commit that differs in any other line is refused, and the part still names each pull request whose run was put off to the release and what the run reached of it.
- The `sandbox` check (`.github/workflows/sandbox.yml`) asks for a run of a release, a promotion, a new Canary experiment that is not only seen, and a change to the files its script lists as always risky; that list is a floor, not the whole rule. There it fails until the part names a commit whose changes under `skills/` and `hooks/` are the pull request's own, so a change pushed after the run needs a new run. The check cannot see the run itself: what the part says is the evidence, so write what the hub did.
- For changes to `canary/skills/`, `canary/hooks/` or `canary/.claude-plugin/plugin.json`, run the packaged preview separately and report it under `### Canary sandbox run` with the same format and the same rule for when it runs. A change to both runtimes needs both sections, including for releases; each is judged apart. One case needs no Canary section: every Canary file the pull request changes is, byte for byte, the root file it also changes, as the packager copies a shared script. The Stable part stands for those files. A Canary release and a change to `tools/canary/profile.json` keep their own run, with one exception, the next two points.
- A new Canary experiment that is only seen may wait for the next Canary release. The pull request then does nothing to the profile but add names, changes no file under `skills/` or `hooks/`, and changes nothing of the packaged preview but three files in `canary/skills/hub/`: `templates/dashboard.html`, `templates/doc.html` and, in `references/dashboard.md`, the section "What the page shows, and from which field". The other sections of that reference are the hub's steps for an answer, a permission prompt and a queued merge.
- Such a pull request never waits in silence: its `### Canary sandbox run` part holds the line `Run at release: <reason>`, which says why none of the five points applies and what the release's run has to look at. The check cannot tell one change of the dashboard from another, and the page also holds the to-do tickets, the permission prompts, the level table and the update notice, with the buttons an answer is sent with. A change to what one of them shows, offers or sends runs before the merge. The section of the reference also holds steps of the hub: clearing `askId` and `waiting`, and loading an open page again after a resume or an upgrade. A change to those runs before the merge too.

## Where things live

Three folders have their own guide, with a table of the files in them: `skills/AGENTS.md`, `tests/AGENTS.md`, and `.github/AGENTS.md`. Read the one for the folder you work in. There is none below `skills/hub/`, because what is in that folder is installed on users' machines.

- `skills/hub/SKILL.md` and `skills/hub/references/`: what the hub agent follows. Write them in English, examples included; the `ko` label tables in `skills/hub/templates/` are the Korean locale.
- `skills/hub/templates/`: files the hub copies into each hub folder. It never edits them there, except `state.js`, which it fills once and then edits after every event. When you add, rename, or remove a template, update all four copy lists: the hub folder table and "Resume" in `skills/hub/SKILL.md`, step 5 "Build the folder" in `skills/hub/references/start.md`, and step 1 of the second part of `skills/hub/references/upgrade.md`. Only step 5 copies `state.js`: copying it on a resume would overwrite the hub's live state. A list that misses a template leaves resumed hubs on the old copy. `tests/template-copies.test.cjs` fails when a list differs from the folder.
- `skills/hub/scripts/`: scripts the hub runs from this skill's folder, never copied.
- The worker protocol: the parts of `skills/hub/references/` that `skills/hub/scripts/protocolhash.cjs` hashes. A hub that resumes after one of them changed sends the new text to its live workers, so write each rule to hold for a worker that started under the old one.
- `docs/`: contributor guides and the images `README.md` shows. `docs/render.cjs` makes all of them from `skills/hub/templates/dashboard.html`, `skills/hub/templates/walkthrough.html`, and one sample feature. After a change that a user would see in either page, or in what the diagrams draw (the autonomy levels in `skills/hub/SKILL.md`, `skills/hub/references/review.md`), run `node docs/render.cjs` and commit the images with the change. Draw a new diagram in `docs/render.cjs`, in the pages' own style, not in Mermaid.
- `tools/`: what a maintainer runs, never installed. `package-canary.cjs` builds and checks the preview, `test-changed.cjs` is the check before a push, `review-stats.cjs` counts the review rounds a hub folder recorded, and with `--repo` what moved the head before each later round, to compare a change to the review rules with the runs before it, and `stage-stats.cjs` counts the pull requests that passed through each hub folder and the ones it planned, beside what its stage's row estimated, to hold the limits of a stage review against real runs, and `sandbox-run.cjs` does the mechanical steps of a sandbox run (the frozen copy and the lines to type, a free feature name, the wait on the hub folder, the frame of the pull request's part, the cleanup) and answers nothing. Its `seed` builds, from a fixture under `tools/sandbox-seeds/`, the state a hub left at a prepared point, for a run that starts there (`tests/AGENTS.md`, "Trying a change in a real hub").
- `hooks/`: the plugin's hooks, for Claude Code and Codex, which both read `hooks.json`; Codex runs a hook only once the user trusted it, and again after each update. It runs `skills/hub/scripts/compacted.cjs` after every compaction. A hook runs in every session of every user who has the plugin, so it must print nothing outside a hub and never fail.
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
- **A pull request merges by squash only**, with `test` and `sandbox` green and every review conversation resolved. Nobody bypasses this, admins included. The branch need not hold the newest `main`, except for a release: CI runs again on `main` after each merge, and a red `main` is fixed before the next merge and before any release.
- **An approval is not required to merge.** Ask for a review when the change is risky or you want a second reader, and resolve what the reviewer raises before the merge.
- **As an agent, never approve a pull request, and never merge one unless the developer asks you to in this conversation.** When a rule blocks a merge, say which one and stop: do not use `--admin`, change the ruleset, or push to `main` another way.
- **Only a maintainer merges**: an MCO developer with write access. Anyone else opens a pull request from a fork.

## Commits and pull requests

- One concern per pull request, branched from `origin/main`. The title becomes the commit subject on `main`.
- Titles and commit subjects are English sentences in the imperative mood with no type prefix, such as "Refuse gh pr merge in a Claude worker's worktree". The commit body says what changed and why.
- The pull request body fills `.github/PULL_REQUEST_TEMPLATE.md`: `## What` (the change and the reason, with a table when cases differ), `## Issue` (`Closes #<n>`), `## Verification` (the commands you ran and what they printed, such as the `node --test` count), and the checklist.
- Name no AI agent in commits or pull requests: no `Co-Authored-By` trailer for an agent and no "Generated with" line.
- A merged release pull request is tagged and published by `.github/workflows/release.yml`: do not create the tag by hand.
