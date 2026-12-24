<!-- The title is an English sentence in the imperative mood. After the squash merge it is the commit subject on main. Example: Refuse gh pr merge in a Claude worker's worktree -->

## What

<!-- The change and the reason for it. Use a table when cases differ. Include the change record from docs/maintaining-channels.md#change-record. -->

## Issue

<!-- The issue this closes, such as: Closes #12. When there is none (a release, a typo), say why in one line. -->

## Verification

<!-- The commands you ran and what they printed. Example: `node --test` → tests 236, pass 236, fail 0 -->

<!-- A pull request that changes a file under skills/ or hooks/, a release included, adds this part, without the comment marks; the sandbox check reads it (tests/AGENTS.md, "Trying a change in a real hub"):
### Sandbox run
Ran on: <the full hash of this pull request's commit that the sandbox hub ran>
What the hub did and printed, and which cases the run did not reach.
Or, when this is no release and no promotion and none of the five points in AGENTS.md, "Check", applies, this one line in place of both:
Run at release: <why none of the five applies, and what the release's run has to reach>
-->

<!-- For packaged Canary skills, hooks or plugin manifest changes, include this section too. Keep only the sections for the runtimes you changed.
### Canary sandbox run
Ran on: <full commit hash>
What the preview hub did and printed, and which cases the run did not reach.
Or, when this is no release and no promotion and none of the five points in AGENTS.md, "Check", applies, this one line in place of both:
Run at release: <why none of the five applies, and what the release's run has to reach>
-->

## Checklist

- [ ] This pull request has one concern.
- [ ] I ran `node --test` from the repo root and every test passed.
- [ ] Where this pull request changes `skills/` or `hooks/`, a real hub ran it in the sandbox repo and `### Sandbox run` names that commit, or this is no release and no promotion and none of the five points in `AGENTS.md`, "Check", applies, and its `Run at release:` line says why.
- [ ] Where the packaged Canary runtime changed, `### Canary sandbox run` records the separate preview run, or puts it off the same way.
- [ ] Where I reworded a sentence a test quotes, I changed the test here and said why above.
- [ ] Where I added, renamed, or removed a template, I updated all four copy lists.
- [ ] `version` in `.claude-plugin/plugin.json` and `skills/hub/VERSION` change only in a release pull request.
- [ ] No commit and no text here names an AI agent.
