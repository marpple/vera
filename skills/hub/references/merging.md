# Merging: preflight, stacked PRs, CI that will not start

Read this before you ask the developer to approve a merge, and again before you run the merge. The hub runs every merge; workers never do. No merge uses `--delete-branch`: the branch is still checked out in the worker's worktree, so gh's local delete fails and can skip the remote delete. Branches go in the cleanup ([cleanup.md](cleanup.md)).

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Preflight before asking for approval

Ask for approval only for an item that is `ready` (green CI on code the reviewer passed; `walkApproved` is set, by the developer at `low` and by you at `medium` and `high`, and anything changed since is listed in this message), whose PR's base is `main`, and that has no `walkPending` or `reviewPending` (those come first: [walkthrough.md](walkthrough.md)), and, at `very-low`, for which `codereview.cjs check` with `origin/<branch>` as its head prints `ok:` ([code-review.md](code-review.md), "Every commit approved"), and only with these facts in the same message:

```bash
gh pr view <n> --json url,baseRefName,headRefOid,mergeStateStatus,reviewDecision,statusCheckRollup
gh repo view --json deleteBranchOnMerge,squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed
git -C <repo path> fetch origin
git -C <repo path> rev-parse origin/<head-branch>                    # S: must equal headRefOid above
<the changed-lines hash at S, review.md>                             # must equal the item's reviewedDiff
git -C <repo path> merge-tree --write-tree origin/main S             # exit 0 = no conflict
```

S is the one commit the whole preflight is about: the commit GitHub shows as the PR's head, the commit you hash, and the commit you merge (`--match-head-commit S` below). Take it from `git rev-parse` here, never from a worker's message. If `headRefOid` is not S, fetch and start the preflight again; `--match-head-commit` then refuses a head pushed after it.

- Hash differs from `reviewedDiff`: the PR's own lines changed after the review. It gets a new walkthrough round and a review first ([walkthrough.md](walkthrough.md), "Changes after the approval").
- `mergeStateStatus: BEHIND`: say so. After approval (at `high`, at once, with nothing to say: "At High"), run `gh pr update-branch <n>`, and in the same turn start `node <this skill's folder>/scripts/checkswait.cjs <repo path> <n> --after <S>`, S being the head before the update, as a command the runtime reports when it ends where it has one, and otherwise as the turn's last command. When your command tool stops a command sooner than the script's 30 minutes, pass `--timeout-ms` below that limit, and start a wait that was cut off with no line again. The script asks GitHub again until the merge state is computed and every check at the new head has a conclusion, then prints one line:
  - `ok:`: run the preflight again for its new S, with all its bullets (a `CANCELLED` required check included): the state the line names is a hint, and the preflight's own `gh pr view` decides. Hash unchanged, merge S without asking again; changed (the update touched the PR's own lines), treat it as a change after the approval and ask again.
  - `behind:`: the base moved again; update again.
  - `failed:` names every check that did not pass, since the script cannot tell which ones the branch requires: look at whether a named check is a required one (from the base branch's rules, as "At High" reads them; a check run is named `<workflow> / <job>`, and the rules name the job) before you go on with the preflight or stop on the item.
  - `waiting:` names each check that did not conclude, with its status. When it says no check has reported yet, or names one whose status is not `IN_PROGRESS` (it never started), do what "CI did not start after a force-push" says, then start the script again; otherwise start it again. A second `waiting:` in a row sets the item `blocked`, with the line as its reason.
  - `cannot check:`: run it again once; a second one with the same reason sets the item `blocked`, with the line as its reason.
  - `mergeStateStatus: UNKNOWN`, which GitHub shows for a while after a merge into the base or a push to the branch, is not `BEHIND` and not mergeable: it is not known yet, so ask again, or let the script ask.
- `merge-tree` exits non-zero: name the conflicting files and send the rebase to the PR's worker.
- `reviewDecision` is not `APPROVED` while the repo requires review: name the reviewer to ask. When you cannot name one, say so and ask the developer who can review it, or whether to merge with `--admin`, which only an answer that names it approves ("Approval"). At `high` you ask neither: "At High" below decides. A force-push after an approval dismisses it; say it needs approval again ("Needs approval again").
- A required check shown as `CANCELLED` blocks the merge even when another run of the same check passed (CI ran twice and one run was cancelled). Re-run it: `gh run rerun <run-id>`.
- `deleteBranchOnMerge: true`: GitHub deletes the head branch at merge time no matter which flags you pass, so the stack steps below cannot keep it. Tell the developer before the first stacked merge and offer to have the setting turned off while the stack exists; at `high`, offer nothing and say it in the final report. If it stays on, check every child right after the merge with `gh pr view <child> --json state,baseRefName`; a child that closed is rebased as in step 3 and reopened as a new PR from the same branch (`gh pr create --base main`), with the new number in `state.js` and on its sidebar card.

The approval message opens with what the merge sets off and the required steps not yet done ("What a merge sets off" below), then gives the PR link and the walkthrough link (`file://<hub>/walkthrough.html?w=<item's walkthrough>`), then lists under a heading for code changed after the walkthrough approval ("Code changed after the walkthrough approval") the `changes` of every walkthrough round after `walkApproved` (CI fixes, conflict resolutions, review fixes, each with its `file:line`: [walkthrough.md](walkthrough.md), "Changes after the approval"; "None" when `walkthrough` equals `walkApproved`), any `sinceWalk` entries an upgraded item still carries, and every `overruled` finding with your reason. Above all of this, on its own first line, comes the waiting line ([SKILL.md](../SKILL.md), "The waiting line"). The dashboard lists the item under "Merge" by itself once it is `ready` on `main`.

## What a merge sets off

A PR that passed its review on green CI is ready for the question, not for the merge: what the merge does outside the repo is the developer's to weigh, and they can weigh only what you tell them. `spec.md` holds two constraint lines the developer confirmed at the start ([start.md](start.md), steps 2-3): what a merge into this base branch sets off (for example a production deploy that starts by itself), and what the repo requires before a merge (for example a check on a stage deploy, another team's sign-off, or a migration that runs first). Each repo asks for something different, and many ask for nothing: say only what this repo's documents and the developer's answer say, in their words, and never add a step of your own. A rule that only asks the developer to confirm the merge itself is a rule to ask for confirmation ([SKILL.md](../SKILL.md), "Precedence"), not a step; work to do first, or someone else's sign-off, is a step. Read them again before each merge question; a hub whose `spec.md` lacks them (it started before this rule) reads them as [start.md](start.md) step 2 does and confirms them as its step 3 does, once, before its next merge question, and adds the lines; at `high` it asks nothing and writes what the documents say, `unknown` where they say nothing ("At High"). Every message that asks for a merge or offers one, for one item or many, opens with both, before the PR link:

- What the merge sets off, in one sentence ("Merging puts this on `main`, and the production deploy starts at once.").
- Each step the repo requires before a merge, named as its document names it and with that document, and whether the developer has said it is done for these items ("`docs/deploy.md` asks for a check on stage before a merge. You have not said it is done."). A repo that requires nothing gets no such line and no question about one.

A line still `unknown`, either of the two, is said as unknown and asked, never left out: a missing line reads as "nothing", which is not what the developer was told.

While a required step is not done, or either line is `unknown`, the question is about that step or that line first and the merge second ("Do that first, or merge as it is?"), in the message and in `ask`; never "merge?" alone. Merging without the step is the developer's choice, and only theirs below `high` (at `high` you decide it: "At High"): when they choose it after reading both lines, it is an approval like any other ("Approval").

A step is done only when the developer says so ("it is checked", "the data team signed off"), or at `high` when you did it yourself as its document describes ("At High"). Green CI, a passed review, a worker's report, or your own reading of a deploy never makes one done. Record it as an `answered` decision with their words and the items it covers, each with the walkthrough round it was said at ("N1 at `N1-w2`"), and a choice to merge without the step the same way. The rounds go in `text` and the ids in `items`: `{ id: "K2", status: "answered", text: "Stage check before merging N1 at N1-w2, N2 at N2-w1", answer: "<their words>", items: ["N1", "N2"] }`. Their word covers the PR's own lines as they were: for an item whose `walkthrough` is now a later round than the one recorded, the step is open again, and the next message says so; a base update alone (`gh pr update-branch`) does not reopen it. Read it from that decision, never from memory, so it holds after a compaction or a resume.

## Approval

Only an explicit approval that names the items counts: "merge W1", choosing W1 in a question, or "merge all" in answer to a message that listed the items; the same intent in any language counts. "merge all" covers exactly the items listed in the approval message it answers, never an item that became ready after it. "looks good", silence, or approval given before the preflight facts were shown, or before what the merge sets off and the required steps not yet done were said ("What a merge sets off"), is not approval: ask. An answer to an offer of yours that left them out ("Start the batch merge?" answered "start merging") is not approval either: say them, then ask again. An item whose hash changed after the approval (an `update-branch` that touched its own lines, a new review fix), or that gained a walkthrough round the approval message did not list, needs a new approval.

An approval answers your question (a merge, or a stop-list hit) and agrees with it. A message that names an item but disagrees with what your question said (another base branch, another repo, a PR number that is not the item's), or that says what should happen without telling you to do it ("W1 should be merged soon"), is not approval: say what differs and ask. The developer may be talking about other work, because item ids repeat across hubs: "W1 should go to `develop` soon" while your W1 merges into `main` is about another W1.

Below `high`, a merge that bypasses branch protection (`--admin`) is approved only by an answer that names the bypass ("merge W1 with `--admin`"), or that chooses or says yes to an option that named it. "merge W1" approves the merge, not the bypass: say that the merge needs the bypass, and ask again. "merge all" and a bare "merge W1" never approve a bypass, even when your message named it: each item's bypass needs its own named answer, or a yes to that item's own bypass question. When you ask, name `--admin` and say that it merges past every rule of the branch the PR does not meet, a merge queue included, not only a missing review. Record an approved bypass as an `answered` decision with their words and the items, each with the walkthrough round it was given at, as a required step is recorded ("What a merge sets off"), and read it from there at the merge: an item with no such decision, whose `walkthrough` is now a later round, or whose preflight now names a reviewer or a review your bypass question did not show, is asked again. At `high` you decide the bypass yourself ("At High"). At `high`, a stop-list hit ([SKILL.md](../SKILL.md), "Stop list at High") is approved the same way: only by an answer that names the stopped step, or that chooses or says yes to an option that named it ("run it" after the question named the column the migration drops).

An approval that carries a comment ("merge W1, but rename the function") is read by what the comment asks for, and the comment is never dropped:

- A change to this PR before it merges, or you cannot tell whether they mean now or later: it is not an approval. Set the item `pr`, phases 6, and `send` the worker `CHANGES: <each change, with file:line>` (protocol rule 6c); the changed lines get a walkthrough round and a review ([walkthrough.md](walkthrough.md), "Changes after the approval"), and you ask again.
- Work for later ("in the next PR", "later"): the approval counts. Log the comment in their words and list it under follow-ups in the final report ([cleanup.md](cleanup.md)).
- A question: answer it from the code, then ask for the approval again.

## At High

At `high` ([SKILL.md](../SKILL.md), "Autonomy levels") check the stop list first: a hit becomes a to-do with its reason, and nothing below runs for that item. Otherwise the preflight passing on green CI is the approval: merge as below without asking, log it, then run the deploy steps the repo documents (its rule documents or a deploy document the spec names), checking the stop list before each; never invent a step. A branch that is `BEHIND` you update and wait for in the same turn, with `checkswait.cjs`, as the preflight's `BEHIND` bullet says. Never end a turn on a merge that waits for CI with no `checkswait.cjs` running for it: no worker message arrives when CI turns green. The developer reads about it in the final report.

**A required step, or a line `unknown`.** When a step the repo requires before a merge is not said to be done, or either line of "What a merge sets off" is `unknown` or missing from `spec.md`, ask nobody. Do each of those steps that the repo's documents describe and you can run yourself, as they describe it, checking the stop list before each as for a deploy step, and never one they do not; then merge, and record a decision taken alone ([SKILL.md](../SKILL.md), "Decisions you take alone") that names each step not done and each line `unknown`, with the item and its walkthrough round. The final report lists it.

**`--admin`.** Merge with `--admin` only when the preflight passes and the one rule of the base branch the PR does not meet is a required approving review: `reviewDecision` is `REVIEW_REQUIRED`, never `CHANGES_REQUESTED`. Before it, check the rest yourself from the base branch's rules: its rulesets, `gh api --paginate repos/<owner>/<repo>/rules/branches/<base>`, and its classic protection, `gh api repos/<owner>/<repo>/branches/<base> --jq .protection` (no admin needed), with `gh api repos/<owner>/<repo>/branches/<base>/protection` for the rest of it when it answers (it needs admin). When the rulesets call or the branch call fails (403, 404, or no answer), you cannot see the rules: the item is `blocked`. When the protection call does not answer and the branch shows protection enabled, check the up-to-date and conversation rules below as if both were required.

- Each required status check has reported at S with a conclusion that counts as passed, `SUCCESS`, `NEUTRAL`, or `SKIPPED`, as `mergecheck.cjs` counts it. Look for each by its name in `statusCheckRollup`: a required check that never reported is not in the rollup at all.
- When the rules require the branch to be up to date (`strict_required_status_checks_policy` in a ruleset, `strict` in the protection), `git -C <repo path> merge-base --is-ancestor origin/<base> S` exits 0 after the preflight's fetch.
- When the rules require conversation resolution, no review thread is unresolved, on every page: `gh api graphql --paginate -f query='query($o:String!,$r:String!,$n:Int!,$endCursor:String){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100,after:$endCursor){nodes{isResolved}pageInfo{hasNextPage endCursor}}}}}' -f o=<owner> -f r=<repo> -F n=<n> --jq '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)'` prints nothing.
- The branch requires nothing else that S does not meet: no merge queue (`--admin` skips it), and no deployment or signed commits that S lacks.
- No document of the repo forbids `--admin` ([SKILL.md](../SKILL.md), "Precedence").

When one of these fails, or the merge with `--admin` fails (the account cannot bypass) or your own session refuses it ([SKILL.md](../SKILL.md), "Precedence"), set the item `blocked` and report it with the reason. Record each bypass as a decision taken alone, with the item, its walkthrough round, and S.

## Merge method

Use the method the repo's PR rules name. Otherwise `--squash` when `squashMergeAllowed` is true, else `--merge` when `mergeCommitAllowed` is true, else `--rebase`. Write it below as `--<method>`. The stack recipe below works with any of them, because each child rebases only its own commits onto the recorded old parent head.

## Merging a PR with nothing stacked on it

`gh pr list --base <its branch> --state open` is empty and no active worker builds on its branch: `gh pr merge <n> --<method> --match-head-commit <S>` (the preflight's S), with `--admin` only for an item whose bypass the developer approved ("Approval") or, at `high`, that "At High" allows. Record `mergeSha` from `gh pr view <n> --json mergeCommit -q .mergeCommit.oid`, then clean up the item.

## Merging the bottom of a stack

A PR whose base is another PR's branch is **stacked**. If the parent's branch is deleted at merge time, GitHub closes every PR based on it, and a closed PR cannot change its base: it can only be replaced by a new PR from the same branch. So the parent's branch stays until its children are retargeted.

For a stack `main ← A ← B ← C`, plus `A ← D` where D's worker has not opened a PR yet:

1. Record the head SHA of every branch built on A, directly or not, with or without a PR: `old-A`, `old-B`, `old-C`, `old-D`.
2. `gh pr merge A --<method> --match-head-commit <old-A>`, where `old-A` is the S of A's preflight, with `--admin` only when the developer approved the bypass for A ("Approval") or, at `high`, "At High" allows it for A.
3. A squash or rebase merge gives A's commits new hashes, so a plain rebase would replay them as duplicates. Each child rebases only its own commits. Send each worker its command, with the SHA you recorded:
   - Direct child with a PR (B): `git fetch origin && git rebase --onto origin/main <old-A> <B-branch>`, re-verify, `git push --force-with-lease`; then you run `gh pr edit <B> --base main` and set B's `base` to `main` in `state.js`.
   - Grandchild (C), after B's force-push lands: `git rebase --onto origin/<B-branch> <old-B> <C-branch>`, `git push --force-with-lease`. Its PR base stays `<B-branch>`.
   - Direct child without a PR yet (D): the same rebase as B, re-verify, and no push (protocol rule 9); its task's PR base becomes `main`, and it opens the PR only after its walkthrough is approved (protocol rule 6).
   - Any child in `review` or `walk`, with or without a PR: hold its command, because a rebase would move the head under the reviewer or the developer. Write the full command with its SHAs into the item's `pendingRebase` now, so it survives a compaction, and send it with your `APPROVED` reply, or with the PASS verdict of a review after the approval ([review.md](review.md), "After the verdict").
   A worker that already closed reopens when you `send` to it.
4. Clean up A once its children have their instructions ([cleanup.md](cleanup.md); its step 5 deletes A's remote branch once no open PR is based on it).
5. Set each rebased child that has a PR to phases 6 and status `pr` until its follow-up `worker_done`. A rebase that resolved conflicts may have changed the child's own lines: its hash (against its new base) then differs from `reviewedDiff`, and it gets a new walkthrough round and a review ([walkthrough.md](walkthrough.md), "Changes after the approval"). Then run the preflight for B before asking to merge it.

When a parent gains commits before it merges (review fixes, `update-branch`), its children rebase the same way onto the parent's new head: `git rebase --onto origin/<parent-branch> <parent's previous head> <child-branch>`. A child without a PR does not push (protocol rule 9).

## CI did not start after a force-push

When `gh pr checks <n>` shows nothing for the new head a few minutes after a force-push or base change, close and reopen the PR (`gh pr close <n> && gh pr reopen <n>`). That triggers the `pull_request` workflows for the current head.
