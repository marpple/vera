# Dashboard: the whole run at a glance

Read this before you fill `state.js` the first time, and keep to it on every later edit. The reader is the developer coming back after an hour away, with none of your context. In five seconds, without asking you, they must know three things in this order: **what only they can do now**, **where every PR stands in the whole flow**, and **what matters that the cards do not show**. Then every claim on the page is one click from its source: the PR, the walkthrough, the task spec, the governing document.

`dashboard.html` is fixed and draws the layout. You control what it says through `state.js`, so the page is as clear as your sentences and as connected as your links.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## What the page shows, and from which field

| On the page, top to bottom | Comes from | You write |
|---|---|---|
| The header, a ticket: overall progress, reached steps and merged pull requests on its stub; beside them the project (repository fallback, with its stage in a project's run), the feature without a leading project name, and a link to the first request. Once everything is merged, a headline says so. With nothing to do the to-do section holds one ticket, a drawing on its stub, that says so. When the ticket has scrolled away, a bar of one line keeps the progress, the feature, the signal, the to-do count and the documents in view. The signal moves once with each new reading of the sync and is struck through, with how long, when they stop. Beside it stands how long ago you last wrote `state.js`, from the file's own time, amber when it is over 30 minutes old while a worker works and the developer has no to-do; without a live sync it shows `updatedAt` as you typed it. Then how many errors the sync has | `title`, `owner`, counts, `updatedAt`, `live.js`, and in a stage hub `project`, `stage`, `stages` | `title`: the feature's name in the developer's words; `owner`: the account the `ok:` line of `preflight.cjs` names, of whoever runs the hub (not the owner in `repo`, not the template's example name); `project`, `stage`, `stages`: only in a stage hub, and Work status then adds "stage 2 of 3 · name" |
| **Progress bar**, below the project and feature: the share of all checkpoints the owner's PRs reached (8 per PR, a merged PR counts 8; 100% only when every PR is merged) and the merged count | item `phases` and `status` | nothing more |
| **To-do list**: one ticket per thing only the developer can do, each with its link and how to answer. While a sync that takes answers runs (`live.js` holds `answers`), a ticket carries its answer as buttons and a text field, and shows an answer as sent until you handled it ([walkthrough.md](walkthrough.md), "Answers from the pages"); without one it says to answer in the hub chat | prompt waits (from `sync.cjs`), `needs`, open `decisions`, items in `walk`, `ready` items on `<baseBranch>`, `blocked` items; by autonomy level ([SKILL.md](../SKILL.md), "Autonomy levels"): at `very-low` each change that waits for its approval before a commit is an open `CODE-<item-id>` decision ([code-review.md](code-review.md)), at `medium` walkthroughs are not to-dos, at `high` neither walkthroughs nor merge approvals are, and the decisions you took alone are listed under their own heading | `ask`, `needs`, and each decision's `text`, `options`, `recommend`, `items`, `chat` on one of the three stop-list steps, which the page then shows without buttons, and `unit` on a `CODE-<item-id>`, which has no button before it; an item's `head` and `mergeAsked` for its Merge button |
| What to know now, the first thing in work status | `summary` | at most 3 sentences |
| **Stage strip**: how many PRs are in each stage, Waiting → Implementation → Review → Walkthrough waiting → PR open · CI → Ready to merge → Merged (the `ko` table in `templates/dashboard.html` has the Korean labels); each id jumps to its card | item `status` | nothing more: keep `status` true |
| Governing documents, behind the header's button that counts them | `spec.md`, `protocol.md`, `refs` | `refs` |
| **Worker activity**, in Agents: how many agents work, wait, need a look or are unknown, and how much of `workerCap` they hold, waiting ones too. A line per agent, which jumps to its card: its last sentence, its command and their age, or in review the status; a prompt wait first, in red. Below them, with their `state`, those that rest until an approval or the PR under them; cleaned-up ones (tone `done`) are gone. Its line ends in **Open session**, which brings that session up: on Orca the page asks the running `sync.cjs`, which runs `orca worktree activate` for the row's `path` (Orca's window stays where it is), and on the Claude app it is a `claude://` link to the row's `session`, which brings the app's window forward. The control is absent at tone `done`, without a `path` (Orca) or a `session` (Claude app), and on Orca while no sync runs. Absent when no agent is left | `workers` (with `path`, or `session` on the Claude app), item `status`, `live.js` | worker `state`: shown until the worker says something itself |
| **Flow**: lanes of tickets with connected milestones; each card has its status and its lane's name in the band on top, PR link, CI, what GitHub says about the PR when it is out of the ordinary (already merged, closed, behind its base, in conflict, changes requested), walkthrough, task spec, what the PR does so far, and the worker's live activity. A merge approval whose PR is merged, closed, in conflict, or red says so in the to-do list in place of how to approve. What `gh` could not read again, or what a stopped sync left behind, shows in grey with the time it was read | `lanes`, `live.js` (a worker's newest `SUMMARY:` line shows on its card within a sync cycle, until you handle that message; from then on your `done` shows, so a line you rewrote replaces the worker's) | item `title`, `done`, `ext`, `risk`, `after`, `waiting`, `pr`, `prUrl`, `walkthrough` |
| Checkpoint table: a row per PR with one column per checkpoint, linked to the walkthrough and the PR | `phases` | nothing more |
| What was decided, and the log under its own heading: the newest 5 of each, the rest behind a button. What you are still checking (`watching`) always shows. The page takes the last decision in the array as the newest, so add each new one at the end | answered `decisions`, `log` | `answer`, `log` |

When the sync stops, the page says so in a banner, keeps what `live.js` last said, and stops flagging workers by the age of that data. When `gh` cannot read a PR, its CI stays on the card in grey with the time it was read. When Orca does not answer `orca worktree ps`, what the workers did last stays, and none counts as running, stopped, or long on one step because of it. None of these needs a field from you. The banner asks the developer to have you start the sync again: do it with the command of [SKILL.md](../SKILL.md), "Start or resume", the last Resume bullet.

**What moves.** The dot of an agent's line and the reached checkpoint of a card say the same thing, from `status`, `hold`, `askId`, `waiting`, and `live.js`:

- Running (green on a line, a fast ping): `live.js` says that the worker works.
- Waiting for a result (yellow on a line, a slow ping): an open ask, or CI that runs, also while the worker watches for it inside a command; else `waiting`, a review, `walk`, `pr`, `ready`, a background command, or a message other than a status that you have not read.
- Not moving (a hollow ring on a line, no ping on a card): on hold, blocked, or stopped with none of the above. A stopped one says **Check session**: at once when Orca says its turn ended or cannot read its prompt, else after 5 minutes. While the sync is stopped only `state.js` counts; where it says nothing, **Activity unknown**.

So clear `askId` and `waiting` when you answer: an `askId` left behind shows a working agent as waiting, and a `waiting` left behind hides that an agent stopped. A merged card's row ends in a check mark. The id and the title of a card open its worker's session, where its line has **Open session**.

**A page left open.** A page that was open while you copied the templates (a resume, an upgrade) keeps the script it loaded, which may not read what the new `sync.cjs` writes: it can leave out what GitHub says about a PR and offer a merge that cannot go. So when the copy changed `dashboard.html` or `walkthrough.html`, or you cannot tell (a resume cut short), load that page again once the sync runs, and say so in one line:

- On Orca: `orca tab list --worktree all --json`, then `orca reload --page <browserPageId>` for each tab whose `url` is that page in this hub's folder.
- On the Claude app: open the page again in the browser pane ([claude-app.md](claude-app.md), "Pages").
- In the developer's own browser you cannot do it: tell them to reload the pages of this hub there.

## Worker permission prompts

1. On an escalation or close, match the reporting dispatch in `orca orchestration worker-list --run <runId> --json` by its `terminal` to `agents[].address` in a fresh `orca worktree ps --agent-wait --json`. A reviewer can share the implementer's worktree. Check each terminal's own `agentWait`, even when its state says `working`. A sibling's wait says nothing about this one. The dashboard lists each live prompt separately. Its Open session button asks the sync to check that terminal again before running `orca terminal switch` for it.
2. A named allow or deny ends that prompt. After a deny let the worker report how it proceeds without the command. An unnamed close (including `terminal-only` with `decision: none`) closes the notification only. Never infer approval or denial. If the same terminal's wait is gone, stop asking about it. A hook can linger. If it still reports a wait, check `orca terminal read --terminal <handle> --screen --json`. Only a current screen (`source: screen`) can confirm whether that prompt is still open. If it is, point the developer there. If work has resumed with no prompt, do not repeat the request. Missing terminal, failed read or ambiguous screen: keep the outcome unknown. Recheck any unresolved or lingering wait at the next event and on resume.
3. Keep prompts in live data only. Never copy one to `ask`, `needs`, a decision or a worker's `state`. On close or resume remove only that prompt's old reminder from `ask` or the worker's `state`, preserving unrelated questions and other waits. Keep a real human task in `needs` or a choice in an open decision if an old hub left it in `ask` alone. Refresh the sidebar from the remaining priorities. Do not change an answer, a hold or an approval.

The page recognizes common English and Korean terminal permission reminders from older hubs when Orca reports worker activity. Other wording can still look like a standalone request. Reconcile the actual text against the reporting terminal even when the page shows no ticket.

## Sentences

Write every field the way you would say it to a colleague who was not here.

1. **A whole plain sentence, in the developer's language.** Subject, verb, ending. "N2 is stacked on N1, so N1 has to merge first", not "N1 first". No clever or compressed phrasing.
2. **The page's own words for stages**: Test fails, Code passes, Full check, Review passed, Walkthrough OK, PR open, CI passed, Merged (the `ko` table has the Korean ones). Never the protocol's (`ci-green`, `worker_done`, `r2`, "phase 6"), a dispatch id, or a bare commit hash without what it is.
3. **Name the thing**: the item id, and the PR number once it exists ("N1 (#41)"). "That PR", "the task above" mean nothing on a page read alone.
4. **Say the consequence, not only the fact.** A wait says what it waits for and what starts after; a risk says what could break; a decision says what depends on the answer.
5. **Each fact once among what is current.** `ask` does not repeat the rows under it. `summary` does not repeat a card or a decision. Never copy what `sync.cjs` shows live: CI pass and fail counts, what GitHub says about the PR, the worker's current command. `log` is history, so an event appears there as well as in the field it changed.
6. **Short enough to scan**: `title`, `ext`, a log line: one line (about 12 words). `ask`, a `summary` line, a decision's `text`: at most two.
7. **Times from the clock.** Each `log` time and `updatedAt` is the local time you read from the clock in the command that writes `state.js` (for example `date '+%Y-%m-%d %H:%M'`), never a time you did not read: not one you estimate, not one from a message, not one you remember from an earlier command. When a file edit writes `state.js`, read the clock in a command right before that edit.

| Field | Write | Good | Not |
|---|---|---|---|
| item `title` | the outcome, as a sentence someone can check | "Add the notification settings table" | "DB work" |
| item `done` | what this PR does so far, one sentence in terms of the outcome; taken from the worker's `SUMMARY:` line at each status and rewritten when it breaks these rules; at the merge, what the PR delivered | "The function that decides night hours is written and 6 tests pass" | "green", "implemented" |
| item `ext` | why the item is where it is, or what it waits for; for a merge approval, what the merge sets off (a deploy, a release, nothing) and any required step not done or line `unknown`: its ticket shows this sentence above the Merge button, and nothing else on the page says it | "Starts once N2's PR is open" | "after N2 PR" |
| item `waiting` | "Decision: <the question in five words>" | "Decision: night notification default" | "ask pending" |
| `ask` | (the page shows it only while the to-do list has no ticket: with one, the tickets say it all. It still goes on the hub's sidebar card. What it says of a merge goes into that item's `ext` too, which its ticket shows) which to-do comes first, and why; empty with no to-do or only one (the row already says it), except a merge approval with a required step not done or either line `unknown`: then it says what the merge sets off and asks about that step or that line first (merging.md, "What a merge sets off"); never a to-do the list lacks (that is `needs`, or an open decision), since the page would not show it; never a walkthrough at `medium`, nor a walkthrough or merge approval at `high`, where it names a stop-list hit with its reason | "Approve the merge of N1 first. N2 is stacked on it." | a list of every to-do |
| decision `text` | the question, then what depends on it; `options` 2-4, `recommend` one of them, `items` waiting for it | "Should notifications be off by default from 10 pm to 8 am? N2's default follows this answer." | "night default TBD" |
| decision `answer` | the developer's choice in their words | "Off by default" | "A" |
| `summary` | what changed the plan, what is riskier or later than planned, what the developer would be surprised to learn at the merge | "N3 was larger than planned, so it is split in two. The second half is N5." | progress the stage strip already shows |
| `log` line | "HH:MM · <item> <what happened>", newest first, HH:MM from the clock (rule 7) | "14:20 · CI passed on N1 (#41), so I asked for the merge approval" | "14:20 N1 ci-green" |
| worker `state` | a status label of two to four words (it is drawn as a pill, the one field that is not a sentence); never CI | "Waiting for merge OK" | "support", "CI passed" |
| `needs` | what only a human can do and no status shows (a login, a secret): `text` what and where, `how` the way to do it, `chat: true` when only a message in the hub chat does it, which leaves its button out; remove it when done | "Put the staging DB secret into the N3 worker's terminal." | a decision, a walkthrough, a merge approval, or a prompt wait: the page lists those itself, by level (at `medium` and `high` it does not list walkthroughs; at `high` not merge approvals either) |

## Links: everything can be followed

- **PR**: set `pr` and `prUrl` in the same edit that records `pr-open`. A PR number without its URL is a dead end.
- **Walkthrough**: set `walkthrough` the moment the review passes (walkthrough.md); the card, the checkpoint table, and the to-do row all link to it.
- **Task spec**: the card links `specs/<id>.md` once the item has a `workers` row, so write that file before the row.
- **Governing documents**: `refs` holds what this run obeys beyond `spec.md` and `protocol.md`: the repo's `AGENTS.md`/`CLAUDE.md`, the product or design document the spec was written from, a ticket. `{ label, href }`, the label saying what the document is ("Repo rules"), the href `https://…` (the file on GitHub: `https://github.com/<repo>/blob/<baseBranch>/<path>`) or a path inside the hub folder. Add one when a decision or a review finding cites a rule the list lacks.
- **Dependencies across lanes**: `after: ["N3"]` on the dependent item, so its card links to the one it waits for. Keep it true when an item is split or dropped.

## When an answer arrives

The developer answered and looks at the page: it must not ask them again while you work on the answer. So the order is always the same, for an answer from the chat, a question tool, Plannotator, or a page:

1. Do only the checks that say whether the answer counts: the hub check ([SKILL.md](../SKILL.md), "When the answer comes"), the `read` of [approvals.md](approvals.md) or [code-review.md](code-review.md), the changed-lines hash of a walkthrough. One that does not count changes nothing below: ask again.
2. Write it into `state.js`, in one edit: the row below; for an answer that goes to a worker, the item's `reply`, the exact text you are about to send it; a `log` line that says what they decided and where (the page, Plannotator, the chat), `ask` and `summary` as they are now, and `updatedAt`. Run `statecheck.cjs`.
3. Do what the answer sets off: the `reply`, the `send`, the merge, the workers that can start.
4. Update `state.js` again with what that changed, as after every event. `reply` and `askId` stay until the text has gone out, and then go together.

| The answer | The edit before you act |
|---|---|
| A decision, `PLAN` included | `answered`, with their words as `answer`; the `waiting` of an item it held removed |
| A change before its commit (`CODE-<item-id>`), approved or sent back | the decision `answered`, the item's `waiting` removed |
| A walkthrough, approved or sent back | the item's fields as [walkthrough.md](walkthrough.md), "The answer", lists them |
| A merge approval | the item's `mergeApproved`: its `reviewedDiff`. The page then shows that the hub carries on |
| An answer taken back | what the answer had set, undone: its `reply` and `mergeApproved` removed, its decision `open` again, a walkthrough's item back in `walk` with the `waiting`, `walkApproved`, and `walkDiff` it had before; the rebase that this `reply` holds, if any, in `pendingRebase` again, and then `base` its parent's branch. In the same edit what they want instead: a change is the answer of its own row, sent back, with no `hold`; a wait is the row below. Then set the page's decision aside with the `void` of [approvals.md](approvals.md) or [code-review.md](code-review.md) |
| "Hold it", "wait until tomorrow" about an item, whether or not they had answered | the item's `hold`: their words. Only a wait sets it |
| They lift a hold | `hold` removed. What they approve with the same words is an answer of its own row. A `pendingRebase` goes out as [merging.md](merging.md), "A held rebase", says |
| A comment on a merge that asks for a change | item `pr`, phases 6, `mergeApproved` removed |
| Park or drop | the item in the on-hold lane, `todo`, with its reason ([cleanup.md](cleanup.md), "Parking or dropping an item"); `waiting`, `mergeApproved`, and `hold` removed |
| A `needs` row they did | the row removed |
| How to unblock an item | the item in the status it goes on in (`active`, `pr`), and an `ext` that says what you do now; `blocked` again when that did not work. One that waits on in GitHub's queue, whose GitHub answers again, or whose merge you run again: `ready`, its `ext` as it is. A `pendingRebase` goes out as [merging.md](merging.md), "A held rebase", says |

A question of theirs is no answer: the to-do stays open while you reply.

**`hold` stops the item** at every level, `high` included: while it is set, send its worker nothing that goes on with the work, and merge nothing of it. An answer that has already gone out cannot be taken back this way: tell the worker, or say that the merge ran. A merge that waits in GitHub's queue has not run: stop it as below.

**Stopped in GitHub's queue.** GitHub merges a PR that is in its queue, or has auto-merge on, whatever `state.js` says. So when the developer stops an item that may be there ("What GitHub says of a merge" below, "Stopped"), by a hold, an approval taken back, a change they want first, parking, or dropping, the edit of step 2 writes into its `ext`, beside what it says, that it may wait in GitHub's queue, in place of a wait that it names: a cut then leaves the mark below, and what you take out is no drop by the queue. For an item you park or drop this holds in place of what [cleanup.md](cleanup.md) says: the reason goes into the `ext` only once the PR is out. With a `hold`, the same edit makes an item that the wait or a failed read of GitHub had `blocked` `ready` again: the page shows no `hold` of a `blocked` item. Step 3 starts with these:

1. Read GitHub, and go on by the column "Stopped" there.
2. When that sends you here, read the PR's id with `gh pr view <n> --json id --jq .id`, and turn both off: `gh api graphql -f query='mutation($id:ID!){disablePullRequestAutoMerge(input:{pullRequestId:$id}){clientMutationId} dequeuePullRequest(input:{id:$id}){clientMutationId}}' -f id=<id>`. It reports an error for the one that was not on, which is no failure. Then do step 1 again.

**Cut off between 2 and 3.** After a resume or a compaction, look at every item with no `hold` for these marks, and for the mark of a merge also at one with a `hold` whose `ext` says that it waits, or may wait, in GitHub's queue:

- **No worker of the item is left** (its rows are all `done`, or its worktree is gone): send nothing, act on no saved verdict, and skip the marks of `reply`, `pendingRebase`, and `askId` below. They are about the old worker's code, and go before the item's next worker starts ([worker-model.md](worker-model.md), "A replacement worker").
- **`reply` sends the work back** (it starts with `CODE-CHANGES` or `CHANGES`): the approval that it took back may still stand. First do what [code-review.md](code-review.md) or [approvals.md](approvals.md) says for it after a resume, then the next bullet.
- **`reply` is set**: that text may not have reached the worker. Look before you send, since a worker that gets it twice does the work twice: its last output (`orca orchestration worker-read --dispatch <id>`; on the Claude app, `list_events`) and the messages after it, and for a `COMMIT: <tree>` whether that tree is in `git -C <worktree path> log --format=%T origin/<base>..HEAD`, which means that it committed. Never look with `codereview.cjs start`: it would open a review of what the worker does now. It has the text: remove `reply` and `askId`, and the `pendingRebase` that the text carried. When it has asked again since, `askId` is the new ask's: keep it. It does not: send it now, then remove them.
- **`pendingRebase` is set on an item in `review` whose round has a saved `CHANGES` verdict**: the `REVIEW:` that carries the rebase may have gone out. Look as for a `reply`, before you handle that verdict or a new message of its worker. It has the text: make the edit after the send now ([merging.md](merging.md), "A held rebase") and send nothing. It does not: go on with the verdict.
- **`pendingRebase` is set, with no `reply` and no `askId`, on an item that is `active`, `pr`, or `ready`**: a hold or an ask kept it, or the item was `blocked`, and the command has not gone out. Send it now ([merging.md](merging.md), "A held rebase"), unless the log says that its worker is correcting what a `FIX-DOC`, an `UNCOMMIT:`, or a `CODE-CHANGES` named. A `blocked` item keeps it until it is unblocked.
- **`askId` is set, with no `reply`**, and nothing of the item waits for the developer (no `waiting`, no open decision that names it, not in `walk`): an answer may be missing. Read the ask and your last log lines about the item, and answer it as they say.
- **The merge command may have run**: a `ready` item with `mergeApproved`, at `high` any `ready` item on `<baseBranch>`, and any item not yet `merged` whose `ext` says that it waits, or may wait, in GitHub's queue. Before any merge command, go on by "What GitHub says of a merge" below.
- **An item in the on-hold lane whose worker row is not `done`**: parking or dropping it was cut off. Go on with the steps of [cleanup.md](cleanup.md), "Parking or dropping an item".

## What GitHub says of a merge

This table alone says what an item becomes by GitHub's answer: right after the merge command, when the loop of its wait ends, on a later wake, once a hold is lifted, and after a resume. Read the `state` and ask the queue as [merging.md](merging.md), "After the merge command", does. A call that fails, or `MERGED` with no merge commit, is no answer: ask again a minute later. The last row holds when there is none again. The columns:

- **Stopped**: the item has a `hold`, or is neither `ready` nor `blocked`. The developer stopped it, and only `MERGED` changes the status it has. Read GitHub for one that fits the mark "The merge command may have run" above, or did before their answer, whatever its `ext` says: a cut can come before the `ext`. Any other is not read, and nothing about a wait goes into its `ext`.
- **Sent**: nobody stopped it, and you have just run the merge command, or its `ext` says that it waits in GitHub's queue.
- **Not sent**: every other item. One that only may wait there is one of these: nobody has seen it in the queue.

| GitHub says | Stopped | Sent | Not sent |
|---|---|---|---|
| `MERGED`, with a merge commit | It was too late: say so. Then go on as Sent, but ask before you run a deploy step for it | Only now is it `merged`, with the `oid` of its `mergeCommit` as its `mergeSha`. What follows a merge comes now, the children's rebases included | As Sent |
| `OPEN`, `waits` | It is not held yet: do step 2 of "Stopped in GitHub's queue", and read again. When a second try changes nothing, tell the developer, once, that GitHub may merge it, and do both steps again on each wake and when the loop of the wait ends | It keeps its status and its `mergeApproved`, and its `ext` says that it waits in GitHub's queue. Run no second merge command: go on by "The wait" of [merging.md](merging.md) | As Sent: the command ran, whatever the `ext` says |
| `OPEN`, `over` | Read the `state` once more. Still `OPEN`: both are off. Only now say that it is held, once, and take out of its `ext` that it may wait: the rest stays | Ask again a minute later. Still `over`: the queue dropped it, `blocked`, with the reason in place of the wait | No merge waits: take out of its `ext` that one may. At `high` check the stop list first: an item with an open decision about its merge waits for that answer. Then go on with that merge as [merging.md](merging.md) says, the preflight first, with no new question |
| `CLOSED` | Nothing can merge it now: say that it is held and that its PR is closed, in its `ext` too, in place of the wait | `blocked`, with the reason in place of the wait | As Sent |
| Nothing, twice a minute apart | As `waits`: GitHub may still merge it | `blocked`, its `ext` giving the error and, unless it says that it waits, that it may wait in GitHub's queue. Where the runtime reports its end, start the loop of the wait all the same | As Sent |

After the last row go on with the other items, and read GitHub again on each wake. Once it answers, an item that this row made `blocked` is `ready` again, and the row of the answer holds.

**No approval that holds.** Below `high`, an item under Sent or Not sent whose `mergeApproved` is missing or is not its `reviewedDiff` is not approved: while its PR is `OPEN`, remove what is there, take the PR out as for Stopped when it `waits`, take the wait out of its `ext`, and ask again, in place of the row.

## archive.js

On a resume and after a compaction, `scripts/archive.cjs` moves history you no longer edit from `state.js` to `<hub>/archive.js` (`window.HUB_ARCHIVE`), so the file you read whole stays small. It moves every field of a merged item with no live worker except `id`, `title`, `status`, `phases`, `pr`, `repo`, and `after` (that stub keeps its place in its lane), each answered decision whose `items` are all such items, and the `done` worker rows of those items (the rows of an item still in work stay: a replacement worker is chosen from them, [worker-model.md](worker-model.md)). The dashboard and the walkthrough pages draw the two files as one, so nothing on them changes. It moves nothing while `dashboard.html`, `walkthrough.html`, or `sync.cjs` in the hub folder is a copy from before `archive.js` (a skill update you have not resumed under yet), since that copy would drop what moved: its `ok: nothing moved` line names the file, and the next resume copies the templates.

- Never edit `archive.js`: only the script writes it.
- A stub is complete: do not write its `done`, `prUrl`, `walkthrough`, `ext`, `mergeSha`, `branch`, or any other moved field again. When you need an archived field (a merged item's `branch`, its `mergeSha`), read it from `archive.js`.
- To change an archived field, set it on the stub in `state.js`. The page shows the stub's value, and the next run moves it over the archived one.

## state.good.js

When "Checking `state.js`" in [SKILL.md](../SKILL.md) sends you here, copy back the newest copy that is there: `state.good.js`, else `state.good.1.js`, else `state.good.2.js` (`cp <hub>/state.good.js <hub>/state.js`). Then:

1. Tell the developer that you copied it back.
2. Ask the developer again for every approval or answer that the copy does not show: only `state.js` records them. The copy may also come from before they took something back, so remove every `mergeApproved` and ask for that merge again, and keep a hold that `log` or this session tells you of.
3. Reconcile the copy as the Resume bullet with `run-use` in SKILL.md does: the workers, the open PRs, the state of the PR of each item in `pr` or `ready` (`gh pr view <n> --json state`: a PR merged since the copy is merged), and the messages after its `lastMsgId` (`lastMsgAt` on the Claude app). Then redo the edit of the event you were handling.
4. Run the check again.

If a `problem:` line is back on the run right after your fix while you redo that event, do not copy back again: tell the developer what it says, and wait for their answer. With no copy there, tell the developer, and change nothing in the hub folder until they answer.

## Glance check, after every edit

Read the page as the developer would (`state.js` top to bottom is enough once you know the page; a merged stub's sentence and links are in `archive.js`):

1. Is everything only the developer can do in the to-do list, and nothing else? An answered decision still `open`, or a blocked item without the reason in its `ext`, fails.
2. Does `ask` name the one to do first? Is it empty when the list is empty? Have you kept terminal prompts out of it?
3. Can each card explain itself from `status` and `ext` alone, to someone who has not read your chat?
4. Is `summary` still true and still news? Drop a line once the developer has acted on it.
5. Does every PR, walkthrough, and cited rule have its link?
6. Any shorthand, protocol word, or fact said twice? Rewrite it.

## Design rules the pages hold

`dashboard.html` and `walkthrough.html` are never edited during a run. When this skill's templates are changed, or you build any other page for the developer, hold these, so every page of a hub reads the same way:

- **The first screen stands alone**: a header line saying what this is, for whom, and when; a headline that states the point; what the reader must do, once, with how to answer; then one visual of the whole.
- **Show it, then label it**: counts, a stage strip, a flow of cards, checkboxes, a diagram. Everything above the reference lists (what was decided, the log) is a visual with real data, linked to its source.
- **Colour means one thing each.** Red: the developer must act, or something is wrong. Amber: watch. Green: done or passed. Yellow: progress, navigation and the next request, never proof of approval. Blue: being checked, by the independent reviewer or CI. A card says its state in a band across its top, with an icon and a fill of its own beside the colour. Both pages use a near-black background, muted perforated section bands and the same focus outline.
- **Each number and each list once.** Detail the reader needs later sits one click away, never on the first screen.
- **No walls of text**: two lines per paragraph, about ten words per table cell, one label per thing. The only second line a thing gets is how to act on it.
- **Nothing breaks its box**: layouts that wrap, readable at 340 px and at 1440 px, with the same dark palette in both OS themes. What is wider than its card scrolls sideways inside it, and the page draws its own thin scrollbar, which shows only while something scrolls.
