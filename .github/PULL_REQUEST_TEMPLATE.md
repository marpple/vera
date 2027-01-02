<!-- The title is an English sentence in the imperative mood. After the squash merge it is the commit subject on main. Example: Refuse gh pr merge in a Claude worker's worktree -->

## What

<!-- Left out of the body: the story of the review rounds and what each found, lists of mutations, and earlier versions of the change. The review's record holds those. -->

<!-- The change and the reason for it, with a table only when cases differ or when there are several fixes, a row for each. Include the change record from docs/maintaining-channels.md#change-record; for a pull request that changes no file under skills/, hooks/ or canary/, one line of it is enough, and the two checklist lines about the sandbox may go. -->

## Issue

<!-- The issue this closes, such as: Closes #12. With several fixes, a line for each: Closes #12, then Closes #13. When there is none (a release, a typo), say why in one line. -->

## Verification

<!-- The commands you ran and what they printed. Example: `node tools/test-changed.cjs` at a1b2c3d → tests 236, pass 236, fail 0. It may run beside CI: until it has ended, say here that it still runs. The `test` check runs the whole suite. -->

<!-- A release, a promotion, and a change to one of the five points in AGENTS.md, "Check", add this part, without the comment marks; the sandbox check reads it. The table there says which line each kind of change holds, and tests/AGENTS.md, "The lines of the part", what the line must name:
### Sandbox run
Ran on: <the full hash of this pull request's commit that the sandbox hub ran>
What the hub did and printed, and which cases the run did not reach.
A run of several pull requests together names the commit that holds them and, under it, the others:
Ran with: <#number, #number>
Any other change to skills/ or hooks/ runs at the next release and needs no part, except for a new Canary experiment (below). To say what that run has to reach, this one line in place of both:
Run at release: <what the release's run has to reach>
A release whose every pull request since the last one ran before its merge, this one line in place of both:
Each ran: <#number, #number>
A promotion that leaves the packaged preview as it was, and whose experiments each ran there before their merge, this one line in place of both:
Experiments ran: <#number, #number>
A change the dashboard's script decides alone, with a test that draws the page on each side of it (tests/page.cjs), needs no run and no Run at release line. To have the check hold it to that, this one line in place of both:
Page test: <tests/file.test.cjs>
A release names such pull requests apart from the ones that ran, beside or in place of Each ran:
Page tested: <#number, #number>
-->

<!-- For packaged Canary skills, hooks or plugin manifest changes that run before the merge, and for a new experiment that waits, include this section too, unless every changed Canary file is, byte for byte, the root file this pull request also changes, or takes the same change as that root file (the same lines removed and added). Keep only the sections for the runtimes you changed.
### Canary sandbox run
Ran on: <full commit hash>
What the preview hub did and printed, and which cases the run did not reach.
The two lines above for a run at the release and for a release work here in the same way:
Run at release: <what the release's run has to reach>
A new experiment that is only seen (AGENTS.md, "Check") needs that line, and says on it:
Run at release: <why none of the five points applies, and what the release's run has to look at>
A Canary release may name under its own run the pull requests of files both copies share that the Stable release's run stands for, and then the ones its own run reached:
Stable ran: <#number, #number> on <full commit hash of the Stable run>
Ran with: <#number, #number>
-->

## Checklist

- [ ] This pull request follows this rule: A pull request has one concern, but it may hold several small fixes when all of these are true: they are of one area (the same script or the same part of a page); each is small and has its own issue, and the pull request closes each (`Closes #a`, `Closes #b`), but small findings kept from reviews that passed may share one issue for their area; `## What` has a row for each fix, and each fix has its own test. A change stays alone in two cases, however small it is, a kept finding included: it changes one of the five points of `AGENTS.md`, "Check", so that its run and its revert stay its own; or it adds a behaviour, or is a release or a promotion. A fix that turns out wrong is taken out by a new pull request that removes that fix alone, not by a revert of the whole.
- [ ] I checked the commits and public evidence for private data using the [security checklist](https://github.com/marpple/vera/blob/main/SECURITY.md#reviewing-a-public-contribution).
- [ ] For changes to workflows, checks, hooks or approval rules, I described the permission impact and requested human review, or none of these changed.
- [ ] `node tools/test-changed.cjs` ran from the repo root on the head that is to merge, which the result above names, and every test it picked passed, or failed for load alone in a file this pull request does not touch and passed when that file ran alone, with both results above. Ticked once it has ended: nothing merges before.
- [ ] Where this pull request changes `skills/` or `hooks/`, a real hub ran it in the sandbox repo and `### Sandbox run` names that commit, or this is no release and no promotion and none of the five points in `AGENTS.md`, "Check", applies, so its run waits for the release.
- [ ] Where the packaged Canary runtime changed, `### Canary sandbox run` records the separate preview run, or the run waits for the release the same way, or every changed Canary file is the root file this pull request also changes or takes the same change as it.
- [ ] Where I reworded a sentence a test quotes, I changed the test here and said why above.
- [ ] Where I added, renamed, or removed a template, I updated all four copy lists.
- [ ] `version` in `.claude-plugin/plugin.json`, `skills/hub/VERSION` and the line `OWN_VERSION` of `skills/hub/templates/sync.cjs` change only in a release pull request.
- [ ] No commit and no text here names an AI agent.
