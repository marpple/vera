# Choosing a worker's model and effort

Read this before you start a worker: in step 6 of [start.md](start.md), for each later item, and for a worker that replaces another. Read "The reviewer" before you start a reviewer.

You choose the model and the reasoning effort for each item yourself, when you start its worker. Do not ask the developer, and do not leave the choice to the worker. If the developer names a model or an effort, for the run or for one item, use what they named and record it as an `answered` decision (and in `spec.md` when it is for the run); that is the only thing that overrides this file. A model that an older hub's standing choices listed as a default and the developer only kept is not one they named: choose by this file.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## What the agent offers

Look it up once in each hub session (a new hub, and again on every resume), and again whenever you no longer hold the result (after a compaction), so a model released since the last session is used without any change to this skill. Never take a model name from memory, from this file, or from an older `state.js`: a name you pass is one the lookup printed.

| Agent | Where to look | What to pass |
|---|---|---|
| Claude | `claude --help`: the `--model` line names aliases (its examples may not be all of them), and the `--effort` line lists the levels | An alias, never a full model name: an alias always starts the newest model of its family |
| Codex | `codex debug models`: each entry has `slug`, `description`, `visibility`, and `supported_reasoning_levels` | A `slug` whose `visibility` is `list` and whose description does not call it a previous generation or legacy model. Codex has no alias, so keep only the newest generation: the entries whose slug carries the highest version number in the list. Drop an entry whose description names a specialty other than coding |

Order the families from the lightest to the most capable. The names come from the lookup; the order comes from the descriptions, and where they do not say (Claude's help gives none), from what you know about the families. A name whose place you do not know counts as the most capable: a new family is usually the top one, and this mistake costs money, not quality. When the lookup fails, or the agent is another one, start the worker with neither `--model` nor `--effort` (it runs on the agent's own settings) and log that once.

## Baseline

The baseline is what an ordinary item gets, and every doubt resolves to it or above it.

- **Model**: the family one below the most capable one the agent offers. The most capable family is kept for the items that need it. When the agent offers a single family (Codex, when only one model carries the newest version), that one is the baseline and every step is an effort step.
- **Effort**: `high`.

## One step up or down

Judge each item as a whole from its spec: what it touches, what depends on it, and how its result is checked. Then move at most one step from the baseline, on one axis only: the model one family, or the effort one level (`xhigh` above `high`, `medium` below it). Never move both, never two steps, and so never the lightest effort or `max` (on the Claude app, a hub below `high` passes its own effort instead: "Starting and recording").

| Choice | When | What changes |
|---|---|---|
| Up | Any of: a risky area ([splitting.md](splitting.md), check 4); a contract, schema, or shared design that other items build on; concurrency, transactions, or a state machine; code no test covers yet | The effort, when the item needs more care on a known path (a migration, a money write). The model, when it needs more capability (a design other items build on, subtle concurrency, a wide unfamiliar area) |
| Baseline | Everything else | Nothing |
| Down | All of: mechanical (a move, rename, or format), docs-only, or a small configuration or wording change; no risky area; nothing stacks on its design; the existing suite or one new test checks the whole outcome | The effort. The model instead only for a mechanical or docs-only item, and only when the agent offers a family lighter than the baseline |

When you cannot decide between the baseline and down, use the baseline. When you cannot decide between the baseline and up, go up. When both reasons to go up fit one item (a migration on a schema other items build on), move the model.

These do not change the choice: the item's size (an item over the size target is split, not given a stronger model), how many items are left, the wish to finish sooner, and the autonomy level.

## A replacement worker

A running worker keeps the model and effort it started with: a `send` continues the same session. When an item gets a new worker because the first one failed at the work itself (not at the environment or a missing input), start it one step above what the first one had, still within one step of the baseline: an item that ran a step down gets the baseline, and an item at the baseline goes up. An item that was already one step up, or whose replacement also fails at the work, gets no further worker: set it `blocked` and tell the developer.

Whatever the reason for a new worker, no approval and no review of the old worker's code counts for the new code. It starts from the item's base, passes a review of its own, and gets a walkthrough of its own to approve ([walkthrough.md](walkthrough.md)).

A new session is a new worker, also when the old worker's session only ended and its commit still stands in its worktree. Never start one there to go on from that commit (no `worker-start --retry-of`), and never keep the review or the approval because the changed lines are the same.

An ended session alone needs no new worker: `send` to it first. A fresh session that Orca starts for the `send` would act on it before you can stop it, so when the message is a go-ahead (`APPROVED`, a rebase, a fix to push), end it with "If this conversation does not hold your earlier work on <item-id>, change and push nothing, and end your turn." The result says which worker you have:

- **`follow_up` or `reopened`**: the same one. Its review and approval hold as before.
- **`started_fresh`**: a new one, whatever it was given. Orca could not reopen the conversation and started a session in the old worktree with little of its task. Stop it at once (`worker-stop`, by the new `dispatchId`), and look whether it pushed or opened a pull request.
- **No worker answers** (`ok: false` once more after you did what its `next` line names, a refusal that says Orca has no worker to continue or that the workspace was removed, or an app session that is archived or gone): go on as for `started_fresh`, with nothing to stop. Any other refusal (the Run is held elsewhere, Orca did not answer, or it cannot tell whether the worker still runs) says nothing about the worker: clear its cause and send again. Never run a `worker-start` that a refusal names: a new worker starts only as below.

After the last two, what the item has decides:

- **No open pull request.** Tell the developer that the work starts over from the base, that you will ask for its approval again, and that the old branch is kept. Then clean up and start a new worker as below.
- **An open pull request.** Starting over would close it, so do not do that by yourself. Leave a `ready` item as it is: its merge needs no worker. Set any other item `blocked`, and ask the developer whether to start over or to finish that branch themselves.

A session on the Claude app that never ran is no worker, and the one after it is the item's first ([claude-app.md](claude-app.md)).

For an item that had a worker before, once that worker is cleaned up ([cleanup.md](cleanup.md)):

- **The old pull request.** The new worker leaves it alone and opens its own after its `APPROVED` (protocol rule 6d). When the old one is open, close it before the edit below: `gh pr close <n> --comment "<reason>"`. Its branch is kept ([cleanup.md](cleanup.md), step 5), so give the new worker a branch name that is not taken, and name the old branch and pull request in the log line. For a parked item that is taken up again, first tell the developer that the work starts over from the base and that the old branch is kept.
- A parked item that is taken up again is an added item: [staging.md](staging.md), "Stage review".
- **`state.js`, before the new worker starts.** Once the old worker's row is `done` (it stays), set the item `todo` in one edit, with an `ext` that says a new worker starts it again. In the same edit set its `phases` to 0 and an open `CODE-<item-id>` decision to `answered`, and remove these fields: `reviewedDiff`, `reviewHead`, `walkDiff`, `walkApproved`, `walkthrough`, `mergeApproved`, `mergeAsked`, `askId`, `reply`, `pendingRebase`, `waiting`, `walkPending`, `reviewPending`, `overruled`, `sinceWalk`, `pr`, `prUrl`, `head`, and `done`. So nothing of the old worker is left to act on while the item waits for a place, or when the session is cut off. `statecheck.cjs` takes a field emptied while a worker of the item is live for a slip: when you missed one, remove it all the same and do not put it back.
- **The start.** Then start it by step 6 of [start.md](start.md), as any other item: `startcheck.cjs` holds one that is not `todo`. The edit that sets it `active` (step 6, 2) sets its `branch` to the new worker's. Until that edit, `branch` still names the old worker's branch: leave it there, the new worker has none yet.
- **The base of a stacked item.** When the item's parent has merged, set its `base` to `<baseBranch>` in the edit that sets it `active`, and in the spec: a rebase that was held had left the parent's branch there. The new worker starts from `origin/<base>` as it is now, so it gets no held rebase ([merging.md](merging.md), "A held rebase").
- **`hold` stays**: it is the developer's word, and it still stops the item.
- **Round numbers go on**, so no file is written over and no answer about an old round is read as one about a new round. Keep `reviewRound`, so the next review is the round after it. The new worker's first walkthrough round is one above the highest `<id>-w<n>.js` in `<hub>/walkthroughs/`.
- **The spec.** Add to its Base section: "This item had another worker before you. Your first walkthrough round is <n>, not 1 (protocol rule 6a): write it as a first round, with `changes` empty and no `qa` to copy. The review rounds up to <r>, the branch <old branch>, and its pull request <#n, or none> are that worker's: push nothing there."
- **The first review of the new code** is a first round in all but its number ([review.md](review.md)). The brief has no "Round 2 or later" part, `verdict.cjs record` gets no `--from`, and CHANGES verdicts in a row are counted from it. The rounds before it are not written into the new walkthrough and not posted on the new pull request.

## The reviewer

The first review of a new worker's code follows the last point of "A replacement worker" above, whatever its round number.

Every reviewer ([review.md](review.md), "Who") gets a model and effort too, chosen on the reviewer's own agent: the baseline, or one step from it when the item's current worker ran one step from it, in the same direction and on the axis that worker used. So a reviewer steps down only for an item that stepped down. This skill asks you to set both. Log a choice that is not the baseline as you log a worker's.

- A subagent: pass them in your agent tool's model and effort fields. The tool's model choices are what this agent offers: order them as "What the agent offers" says. Without a model field it runs on its agent type's model, and without an effort field at the session's effort: a step on that axis becomes no step. Log that once.
- An Orca worker: `--model` and `--effort` as for any worker ("Starting and recording").
- A reviewer whose model reached a usage limit (its error names a rate limit, or a limit that was hit) gets, for that round, the nearest family that is not limited: one up when the agent offers it, else one down, at the same effort. This is no step: the next reviewer follows the rule above again. Log it with the reason, "Reviewed N1 round 2 one family down: the usual one is at its usage limit", and list it in the final report. With no family within one step, start none: write a `lookAgain` for the time the error gives for the reset, or 30 minutes on when it gives none, and say so at the next checkpoint.

## Starting and recording

- Pass both flags to `worker-start`: `--model <model> --effort <effort>`. Orca refuses `--effort` without `--model`, and refuses a level the model does not support; when it refuses the level, use the nearest level it accepts toward `high`.
- On the Claude app, set `model` and `effort` in `start_session` ([claude-app.md](claude-app.md), "Starting a worker"). The tool takes only a level at or below the hub session's own effort: read it with `get_session` (`self`) before each start, since the developer may change it during the run.
  - The hub's own effort is `high` or more: pass your choice. The one choice above it, `xhigh` from a hub at `high`, becomes `high` with the step taken on the model axis instead; log that move in the item's worker-start line.
  - The hub's own effort is below `high` or unknown, or the tool has no `effort` field (an older app): effort cannot carry the baseline, so steps go on the model axis alone. Pass the hub's own effort (nothing, when it is unknown or without the field); a step up is a model step, and a step down is a model step for a mechanical or docs-only item and the baseline for any other. Log "the hub's effort cap (<level>)" in the worker-start line, so the final report lists it.
- Write into the item's `workers` row in `state.js`, with the receipt, the `model` and `effort` the worker started with (leave `effort` out when you passed none), and `capped: true` when it started under the second case above. A replacement worker and the reviewer step from that row; in a row with `capped: true` the effort is the hub's cap, not a step, so they judge the worker's step by the model alone, whatever the hub's effort is now. A replacement started under the second case whose `model` and `effort` would equal the failed worker's takes its step on the model axis; with no family left to take, set the item `blocked` and tell the developer.
- Log a choice that is not the baseline with its reason, in the worker-start line: "Started the N1 worker one effort level up (xhigh): migration". List these choices in the final report ([cleanup.md](cleanup.md)).
