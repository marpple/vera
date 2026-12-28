# When a spec line changes

Read this when a line of `spec.md` changes, is added, or no longer holds after the plan is written: the developer decides something else, an answer changes more than its own question, or a worker or a reviewer shows that a line cannot hold. A change to the plan alone, with every line as it was (an item added, split, or cut), is not this file's: it is yours, needs no approval, and [staging.md](staging.md), "Stage review", says what to check first and how the developer learns of it ([start.md](start.md), "The work plan"). An item that moves to another stage is [staging.md](staging.md)'s, "Stage review".

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

Do the four steps in order. `spec.md` and `state.js` hold the change before any message goes to a worker ([SKILL.md](../SKILL.md), "The dashboard first").

## 1. Whose line it is

- **The developer's.** Every line that says what is built or what they decided: the goal, who it is for, the flows, the policies, the completion criteria, the test scenarios, what is not in this feature, and the constraints. Only their own words change one ([SKILL.md](../SKILL.md), "Who can approve"). When a worker, a reviewer, or the code shows that one cannot hold, ask them as you ask a product decision, with the line in the question.
- **At `high` too.** There you answer what is still open (a Q line) by your recommendation, and you never change a line they confirmed, also when a worker's `question` or a reviewer's finding asks for it ([SKILL.md](../SKILL.md), "Autonomy levels"). An item that cannot be built as such a line says is `blocked`, with the line and what stands against it in its `ext`: report it, and the other items go on.
- **Yours.** A note for the plan (an H line), whenever you learn something a later item needs. It needs no decision and no message: of the steps below, only step 2 is for it.
- An open question (a Q line) is answered as the `question` row of the Loop says, and a standing choice (an S line) changes by its own rule ([SKILL.md](../SKILL.md), "Autonomy levels"). Neither is this file's, unless the answer changes one of the developer's lines.

## 2. Write it where it stands

- Edit the line in place and keep its ID, so that `spec.md` always reads as what holds now. A new line takes the next number of its section. In a stage hub that is the next number in the project file's `## Spec`, which holds the lines of every stage: the stage's `spec.md` holds only its own.
- A line that no longer holds keeps its ID and says so ("C4: dropped. <their words>"). No ID is used a second time: task specs, walkthroughs, and verdicts cite it.
- In a stage hub, make the same edit in the project file ([staging.md](staging.md), "While a stage runs").
- The docs PR before the last item records the line in the repo, with the answers that arrived later ([splitting.md](splitting.md), "Where to cut", step 0).

## 3. Find the items

- **Started.** `grep -lw '<ID>' <hub>/specs/*.md` names the task specs that hold the ID. An item counts when the line stands in its `## Spec` part: the walkthrough template at the end of every task spec names IDs of its own. A task spec need not hold the goal, a flow, a constraint, or what is not in the feature ([worker-spec.md](worker-spec.md)): for such a line, read the `## Scope` and the `## Rules` of each started item and say which ones it changes.
- **Not started.** Read the plan in `state.js` for the items in `todo` that were to build the line.
- **The plan.** Check it as [splitting.md](splitting.md), "Writing the plan into state.js", does. A criterion that is new or changed belongs to an item, in this hub or, in a stage hub, in the row of a later stage. An item that only a dropped line asked for is parked or dropped ([cleanup.md](cleanup.md), "Parking or dropping an item").

## 4. Record it, then tell each item

Record the change as an `answered` decision in `state.js`: the open one that asked about the line when there is one, otherwise a new one at the end of `decisions`, with the line's ID as `id`, their words as `answer`, and the items of step 3 as `items`. Its `text` says what changed and what the line said before. That decision is the record of the change, and the final report names it ([cleanup.md](cleanup.md), "Closing the hub"). In the message that answers the developer, say which items the change touches and what each one does now.

One change may touch several lines: the decision takes the ID of the line their words change, and its `text` names the lines that changed with it. A line that changes a second time gets a second decision under the same ID. Never rewrite or remove the earlier one: each holds what the line said before its change.

Then, for each started item that is not merged, write its task spec again: the lines of its `## Spec` part, and with them `## Scope` and `## Evidence required`, and `## Rules` when a constraint changed. The reviewer reads that file and blocks on what "Evidence required" lists, and a worker reads it again after its own compaction. Only then tell the worker, by where the item is:

| Where the item is | What you do |
|---|---|
| Not started (`todo`) | Send nothing: its task spec is written from `spec.md` when it starts. Estimate it again, and split it when it no longer passes the seven checks of splitting.md |
| At work before `APPROVED`, with no "ready for review" ask open: coding, or fixing review findings | `send` the worker the message below. Never `CHANGES:` here: by `send` a worker reads that as a change after `APPROVED`, which it pushes (protocol rule 6c). At `very-low`, an open "review before commit" of the item comes first: answer it as a change they asked for, `CODE-CHANGES:` with the lines, in place of the message below ([code-review.md](code-review.md)) |
| Its review runs (`review`) | Wait for the verdict: its reviewer may have read the old lines. A CHANGES verdict goes to the worker first, as [review.md](review.md), "After the verdict", says. Then the item is in the row above or in one of the two below, and a PASS starts nothing but that row |
| Waiting on its "ready for review" ask: `walk`, or `review` after a PASS | Show no walkthrough of the old lines. It is the developer's change request: reply `CHANGES:` as [walkthrough.md](walkthrough.md), "The answer", **Changes**, says |
| After `APPROVED`: the pull request is opening or open, `ready` included | `CHANGES:` by `send` (protocol rule 6c). With its pull request open the item is `pr`, phases 6, as the first bullet of [merging.md](merging.md), "Approval", says, and its `mergeApproved` goes; one that is still opening keeps its status until the pull request exists. Merge nothing of it until the changed lines passed a review, at `high` too: the review that passed read the old lines, and a `worker_done` that crossed your message is of the old head. At `very-low` its worker asks before it commits the change, as before every commit |
| Merged | Never opened again. A new item carries the change; a change to stored data goes as expand, switch, contract (splitting.md, "Where to cut") |
| `blocked`, parked, or on `hold` | An item that was `blocked` on the line that changed goes on now: it is in the row above that fits where its worker stopped, with a "ready for review" ask open or with none; a `question` of its worker that the change answers gets the lines as its reply, in place of the message below. Any other one hears nothing that goes on with the work (a `hold`: [dashboard.md](dashboard.md), "When an answer arrives"), and is told by its row when it goes on, before anything else of it is sent |

**A worker that is not told yet.** While a row has you wait (a review that runs, an answer that comes first, a `hold`, an item that is `blocked` on something else), say in the item's `ext` and in a log line that the change waits for its worker ("M2: its worker hears your change after the review"), and write another log line once the worker has heard it. A resume or a compaction reads `state.js`, not what you remember, and the next step writes `ext` anew: the two log lines are what lasts. A PASS looks for the first without the second before it goes on ([review.md](review.md), "After the verdict", step 3), and so does a hub after a resume or a compaction ([dashboard.md](dashboard.md), "Cut off between 2 and 3"). An item you told at once, or one that started after the change, has neither line and needs none. A worker that starts while the first line stands (a replacement worker, a parked item taken up again) starts from the task spec you wrote again: write the second line then.

**What a `CHANGES:` or a `CODE-CHANGES:` carries here.** The lines as they read now, and that `<hub>/specs/<item-id>.md` holds them and is to be read again, with a `file:line` only where you know the code a line touches. An approval page of the item that is still open is set aside first: their change is a change they asked for ([approvals.md](approvals.md), "The decision").

The message to a worker that is at work before `APPROVED`. It is agent-to-agent text: keep it in English, with the parts you wrote again in place of the slot.

```text
<item-id>: your task changed. <The developer> changed what this PR must do. The parts below replace the same parts of your task, and <hub>/specs/<item-id>.md holds them now: read it again.
<the Spec lines, the Scope and the Evidence required you wrote again, and the Rules when they changed>
Make each behaviour that changed test-first (rule 4), and take out the code and the tests that only the old lines asked for. Over the size budget now: rule 1. Rule 6 holds the push as before. No reply needed: carry on, and keep waiting for an ask of yours that has no reply yet (rule 8).
```
