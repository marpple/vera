# Dashboard: the whole run at a glance

Read this before you fill `state.js` the first time, and keep to it on every later edit. The reader is the developer coming back after an hour away, with none of your context. In five seconds, without asking you, they must know three things in this order: **what only they can do now**, **where every PR stands in the whole flow**, and **what matters that the cards do not show**. Then every claim on the page is one click from its source: the PR, the walkthrough, the task spec, the governing document.

`dashboard.html` is fixed and draws the layout. You control what it says through `state.js`, so the page is as clear as your sentences and as connected as your links.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## What the page shows, and from which field

| On the page, top to bottom | Comes from | You write |
|---|---|---|
| The header, a ticket: overall progress, reached steps and merged pull requests on its stub; beside them the project (repository fallback, with its stage in a project's run), the feature without a leading project name, and a link to the first request. Once everything is merged, a headline says so. With nothing to do the to-do section holds one ticket, a drawing on its stub, that says so. When the ticket has scrolled away, a bar of one line keeps the progress, the feature, the signal, the to-do count and the documents in view. The signal moves once with each new reading of the sync and is struck through, with how long, when they stop. Beside it stands how long ago you last wrote `state.js`, from the file's own time, amber when it is over 30 minutes old while a worker works and the developer has no to-do; without a live sync it shows `updatedAt` as you typed it. Then how many errors the sync has | `title`, `owner`, counts, `updatedAt`, `live.js`, and in a stage hub `project`, `stage`, `stages` | `title`: the feature's name in the developer's words; `owner`: the account the `ok:` line of `preflight.cjs` names, of whoever runs the hub (not the owner in `repo`, not the template's example name); `project`, `stage`, `stages`: only in a stage hub, and Work status then adds "stage 2 of 3 · name" |
| A newer version of this skill, as a mark beside the page's own version in the strip above the header, where a packaged copy shows it; a press opens a note that says what an update does, with one button | `update` in `live.js`: the sync asks the repository when it starts and once an hour after that | nothing: the button is an `update` answer ([update.md](update.md), "An update asked for on the dashboard") |
| **Progress bar**, below the project and feature: the share of all checkpoints the owner's PRs reached (8 per PR, a merged PR counts 8; 100% only when every PR is merged) and the merged count | item `phases` and `status` | nothing more |
| **To-do list**: one ticket per thing only the developer can do, each with its link and how to answer. While a sync that takes answers runs (`live.js` holds `answers`), a ticket carries its answer as buttons and a text field, and shows an answer as sent until you handled it ([walkthrough.md](walkthrough.md), "Answers from the pages"); without one it says to answer in the hub chat | prompt waits (from `sync.cjs`), `needs`, open `decisions`, items in `walk`, `ready` items on `<baseBranch>`, `blocked` items; by autonomy level ([SKILL.md](../SKILL.md), "Autonomy levels"): at `very-low` each change that waits for its approval before a commit is an open `CODE-<item-id>` decision ([code-review.md](code-review.md)), at `medium` walkthroughs are not to-dos, at `high` neither walkthroughs nor merge approvals are, and the decisions you took alone are listed under their own heading | `ask`, `needs`, and each decision's `text`, `options`, `recommend`, `items`, `chat` on one of the three stop-list steps, which the page then shows without buttons, and `unit` on a `CODE-<item-id>`, which has no button before it; an item's `head` and `mergeAsked` for its Merge button |
| **Your session does not answer** (`stalled`): the first to-do, for how long and why, and what helps: type "continue" in your session, open a new one when it is closed, or look at it when it gives no sign; then how many worker messages wait. Its stub opens your session. It leaves by itself, when you take a turn | `hubSession` in `live.js` | nothing: do not repeat it in `needs` or `ask` |
| **Summary**, the first thing in work status: a stub with a dot for each PR item, filled for each merged one, and when you last wrote `state.js`; your sentences, the first of them in bold; and at `high` a foot that leads to what you decided alone | `summary`, `decisions` | at most 3 sentences |
| **Stage track**: how many PRs are in each stage, a station for each stage on one track, Waiting → Working → Review → Walkthrough waiting → PR open · CI → Ready to merge → Merged (the `ko` table in `templates/dashboard.html` has the Korean labels), and blocked items at a station of their own; a station is hollow when empty and red when it waits for the developer; each id is a chip that jumps to its card and moves to its new station when the status changes, and from a station at work a signal runs to the next | item `status` | nothing more: keep `status` true |
| Governing documents, behind the header's button that counts them | `spec.md`, `protocol.md`, `refs` | `refs` |
| **HUB card**, the first thing in Agents: whether your session works, waits, is late, or does not answer, with its last line or the worker messages it has not handled, for how long, and how often the sync woke it; around the HUB on its stub, and in its foot, a place for each worker `workerCap` allows, filled for each one at work; then the newest `log` line, who works now, which items come next and what each waits for (its `ext`), and which come later. The stub opens your session on Orca, through the running `sync.cjs`. The header says the same state, in place of how long ago you last wrote `state.js` (the first row), and in amber while your session works and you have written nothing for over 30 minutes though a worker works and the developer has no to-do. With no session to read (the Claude app, one that Orca does not list, a stopped sync) it says what `state.js` holds: that you wait for the developer when `ask` still applies (see "Worker permission prompts"), else when you last wrote it. Absent once the hub is closed | `hubSession` in `live.js`, `workerCap`, `workers`, `log`, `ask`, `hubWorktree`, item `status`, `after`, `ext`, `hold` | nothing: the sync and the page make it |
| **Workers**, in Agents, as branches of the HUB card: a heading that says how many there are, how many work and how many wait, then a row for each worker that is there, and for an item in review. A worker works when its row's tone is `active` or the sync just found it started: its branch is yellow, and the count is the one on the card. A row holds the item's title and under it the last sentence, the command it runs, and how long ago; in review it is the item's `ext` in place of that sentence; one that rests, waiting for an approval or for the PR under it, shows its `state`. One at a permission prompt comes first, in red. One that is cleaned up (tone `done`) is not listed. The id opens that worker's session: on Orca the page asks the running `sync.cjs`, which runs `orca worktree activate` for the row's `path` (Orca shows the worktree and its window stays where it is), and on the Claude app it is a `claude://` link to the row's `session`, which brings the app's window forward. It opens nothing when the row has no `path` (Orca) or no `session` (Claude app), and on Orca while no sync runs. Absent when no worker is left | `workers` (with `path`, or `session` on the Claude app), item `status`, `live.js` | worker `state`: shown until the worker says something itself |
| **Flow**: `flowSummary` as its headline, the steps set apart where you wrote arrows; then a band for each lane, with its name and how many of its PRs are merged, that stays at the top of the window while the lane's cards pass under it. Each card has its status in a short label, on a badge at the right end of its top line; PR link, walkthrough and task spec as buttons under its id; its checkpoints, each of which names its step under the pointer; CI, what GitHub says about the PR when it is out of the ordinary (already merged, closed, behind its base, in conflict, changes requested), what the PR does so far, and the worker's live activity. A merge approval whose PR is merged, closed, in conflict, or red says so in the to-do list in place of how to approve. What `gh` could not read again, or what a stopped sync left behind, shows in grey with the time it was read | `lanes`, `live.js` (a worker's newest `SUMMARY:` line shows on its card within a sync cycle, until you handle that message; from then on your `done` shows, so a line you rewrote replaces the worker's) | item `title`, `done`, `ext`, `risk`, `after`, `waiting`, `pr`, `prUrl`, `walkthrough` |
| Checkpoint table: a row per PR with one column per checkpoint, linked to the walkthrough and the PR; its head row stays in view while the rows scroll by | `phases` | nothing more |
| What was decided, each list under a heading that stays in view while the list scrolls by, and the log under its own heading: the newest 5 of each, the rest behind a button. What you are still checking (`watching`) always shows. The page takes the last decision in the array as the newest, so add each new one at the end | answered `decisions`, `log` | `answer`, `log` |

**Your own session.** The sync writes what your session does into `live.js`, as `hubSession`; you write nothing for it. `working`: in your turn. `waiting`: your turn ended, or you are at a prompt. `late`: something of yours is overdue (a worker message after `lastMsgId`, an answer or a request from a page that is 3 minutes old, a `lookAgain` whose time came, or a place under `workerCap` that stayed free for 10 minutes while an item waits) while your session is idle, closed, or says it works and gave no sign for 3 minutes (15 while a tool is named). An idle one gets a "hub: overdue" message then, again 5 minutes later, and after that with growing gaps until it is done; a `lookAgain` gets its first one at its time, and it, a walkthrough request and a free place get no more once you took a turn after one ([SKILL.md](../SKILL.md), "Loop"). `stalled`: you do not answer. No turn of yours ended well within 5 minutes of the second of these wakes or a later one, or no wake could reach you for as long: 13 minutes after the thing became yours (10 after a free place was due) and your session closed or fell silent. It ends with a turn that ends well, or once nothing is overdue. On the Claude app, or with no `runId`, there is no `hubSession` and no wake, and only `state.js` says how the run stands.

When the sync stops, the page says so in a banner, keeps what `live.js` last said, and stops flagging workers by the age of that data. When `gh` cannot read a PR, its CI stays on the card in grey with the time it was read. Neither needs a field from you. The banner asks the developer to have you start the sync again: do it with the command of [SKILL.md](../SKILL.md), "Start or resume", the last Resume bullet.

**What moves.** The dot of an agent's line and the reached checkpoint of a card say the same thing, from `status`, `hold`, `askId`, `waiting`, and `live.js`:

- Running (green on a line, a fast ping): `live.js` says that the worker works.
- Waiting for a result (yellow on a line, a slow ping): an open ask, or CI that runs, also while the worker watches for it inside a command; else `waiting`, a review, `walk`, `pr`, `ready`, a background command, or a message other than a status that you have not read.
- Not moving (a hollow ring on a line, no ping and no signal on a card): on hold, blocked, or stopped with none of the above. While the sync is stopped, only what `state.js` says counts.

So clear `askId` and `waiting` when you answer: an `askId` left behind shows a working agent as waiting, and a `waiting` left behind hides that an agent stopped. A merged card's row ends in a check mark. The id and the title of a card open its worker's session, where the id of its row does.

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
| item `ext` | why the item is where it is, or what it waits for: in `todo`, the HUB card shows it beside the id once nothing before the item is still in `todo`; in `review`, the row of its worker shows it as what happens now; for a merge approval, what the merge sets off (a deploy, a release, nothing) and any required step not done or line `unknown`: its ticket shows this sentence above the Merge button, and nothing else on the page says it | "Starts once N2's PR is open" | "after N2 PR" |
| item `waiting` | "Decision: <the question in five words>" | "Decision: night notification default" | "ask pending" |
| `ask` | (the page shows it only while the to-do list has no ticket: with one, the tickets say it all. It still goes on the hub's sidebar card. What it says of a merge goes into that item's `ext` too, which its ticket shows) which to-do comes first, and why; empty with no to-do or only one (the row already says it), except a merge approval with a required step not done or either line `unknown`: then it says what the merge sets off and asks about that step or that line first (merging.md, "What a merge sets off"); never a to-do the list lacks (that is `needs`, or an open decision), since the page would not show it; never a walkthrough at `medium`, nor a walkthrough or merge approval at `high`, where it names a stop-list hit with its reason | "Approve the merge of N1 first. N2 is stacked on it." | a list of every to-do |
| decision `text` | the question, then what depends on it; `options` 2-4, `recommend` one of them, `items` waiting for it | "Should notifications be off by default from 10 pm to 8 am? N2's default follows this answer." | "night default TBD" |
| decision `answer` | the developer's choice in their words | "Off by default" | "A" |
| `summary` | what changed the plan, what is riskier or later than planned, what the developer would be surprised to learn at the merge | "N3 was larger than planned, so it is split in two. The second half is N5." | progress the stage track already shows |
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
| They lift a hold | `hold` removed. What they approve with the same words is an answer of its own row |
| A comment on a merge that asks for a change | item `pr`, phases 6, `mergeApproved` removed |
| Park or drop | the item in the on-hold lane, `todo`, with its reason ([cleanup.md](cleanup.md), "Parking or dropping an item"); `waiting`, `mergeApproved`, and `hold` removed |
| A `needs` row they did | the row removed |
| How to unblock an item | the item in the status it goes on in (`active`, `pr`), and an `ext` that says what you do now; `blocked` again when that did not work |

A question of theirs is no answer: the to-do stays open while you reply.

**`hold` stops the item** at every level, `high` included: while it is set, send its worker nothing that goes on with the work, and merge nothing of it. An answer that has already gone out cannot be taken back this way: tell the worker, or say that the merge ran.

**Cut off between 2 and 3.** After a resume or a compaction, look at every item with no `hold` for these marks:

- **No worker of the item is left** (its rows are all `done`, or its worktree is gone): send nothing, act on no saved verdict, and skip the marks of `reply`, `pendingRebase`, and `askId` below. They are about the old worker's code, and go before the item's next worker starts ([worker-model.md](worker-model.md), "A replacement worker").
- **`reply` sends the work back** (it starts with `CODE-CHANGES` or `CHANGES`): the approval that it took back may still stand. First do what [code-review.md](code-review.md) or [approvals.md](approvals.md) says for it after a resume, then the next bullet.
- **`reply` is set**: that text may not have reached the worker. Look before you send, since a worker that gets it twice does the work twice: its last output (`orca orchestration worker-read --dispatch <id>`; on the Claude app, `list_events`) and the messages after it, and for a `COMMIT: <tree>` whether that tree is in `git -C <worktree path> log --format=%T origin/<base>..HEAD`, which means that it committed. Never look with `codereview.cjs start`: it would open a review of what the worker does now. It has the text: remove `reply` and `askId`, and the `pendingRebase` that the text carried. When it has asked again since, `askId` is the new ask's: keep it. It does not: send it now, then remove them.
- **`pendingRebase` is set on an item in `review` whose round has a saved `CHANGES` verdict**: the `REVIEW:` that carries the rebase may have gone out. Look as for a `reply`, before you handle that verdict or a new message of its worker. It has the text: make the edit after the send now ([merging.md](merging.md), "A held rebase") and send nothing. It does not: go on with the verdict.
- **`askId` is set, with no `reply`**, and nothing of the item waits for the developer (no `waiting`, no open decision that names it, not in `walk`): an answer may be missing. Read the ask and your last log lines about the item, and answer it as they say.
- **`mergeApproved` is set** on a `ready` item. It equals `reviewedDiff`: first `gh pr view <n> --json state,mergeCommit`, whose `MERGED` means that the merge ran: record it and clean up. Otherwise go on with that merge as [merging.md](merging.md) says, the preflight first, with no new question. It does not: the lines changed after the approval, so it approves nothing. Remove it and ask again.
- **An item in the on-hold lane whose worker row is not `done`**: parking or dropping it was cut off. Go on with the steps of [cleanup.md](cleanup.md), "Parking or dropping an item".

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
- **Show it, then label it**: counts, a stage track, a flow of cards, checkboxes, a diagram. Everything above the reference lists (what was decided, the log) is a visual with real data, linked to its source.
- **Colour means one thing each.** Red: the developer must act, or something is wrong. Amber: watch. Green: done or passed. Yellow: progress, navigation and the next request, never proof of approval. Blue: being checked, by the independent reviewer or CI. A card says its state in words on its badge, with an icon beside the colour. Both pages use a near-black background, muted perforated section bands and the same focus outline.
- **Each number and each list once.** Detail the reader needs later sits one click away, never on the first screen.
- **No walls of text**: two lines per paragraph, about ten words per table cell, one label per thing. The only second line a thing gets is how to act on it.
- **Nothing breaks its box**: layouts that wrap, readable at 340 px and at 1440 px, with the same dark palette in both OS themes. What is wider than its card scrolls sideways inside it, and the page draws its own thin scrollbar, which shows only while something scrolls.
