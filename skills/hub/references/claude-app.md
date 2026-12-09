# Running the hub in the Claude desktop app

Read this first when the hub runs in the Claude desktop app (`runtime: "claude-app"`, [SKILL.md](../SKILL.md), "Runtime"). The rest of the skill is written for Orca. In the app, every rule, step, and check in it holds unchanged; only the Orca commands are replaced by the app's own tools, as this file says. Where this file names a step or a section, do what it says instead of the Orca command there.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## What differs, at a glance

| Orca | Claude app |
|---|---|
| `orca skills get orchestration` | nothing to load: this file is the command mechanics |
| `orca orchestration run-create`, `run-use`, `runId` | the hub's own session id, `hubSession` |
| `orca orchestration worker-start` | `mcp__ccd_session__start_session` ("Starting a worker") |
| `send`, `reply --id <askId>` | at `low` and `medium`, `SendMessage` to the worker's session; at `high`, a reply file the worker's `sync.cjs --wait-reply` reads ("Hub to worker") |
| a worker's `ask`, `question`, `status`, `worker_done` | a text in the worker's own turn whose first line starts with `VERA`, which `sync.cjs --wait` hands to the hub ("Worker to hub") |
| `escalation` with `stopReason` | a worker that went idle without `ask`, `question`, or `done` ("Escalations") |
| `orca orchestration worker-read` | `mcp__ccd_session_mgmt__list_events` on its session |
| `orca orchestration worker-stop` | `mcp__ccd_session_mgmt__stop_session` |
| `worker-release` and `orca worktree rm` | `mcp__ccd_session_mgmt__archive_session` ("Cleaning up a worker") |
| `orca orchestration inbox`, `lastMsgId` | the workers' transcripts, read by `sync.cjs`, and `lastMsgAt` |
| `orca worktree set` (parent, name, comment, status, unread) | session titles and the unread dot ("Sidebar") |
| `orca tab create --url "file://<hub>/<page>"` | the browser pane on `http://127.0.0.1:<port>/<page>` ("Pages") |
| Codex workers | not available: every worker is a Claude Code session |

## Hub folder

`<home>/.vera/workspaces/<repo>/_hub/<feature-slug>/`, where `<home>` is the home directory (`echo $HOME`) and `<repo>` is the name of the repo's main checkout folder. Everything SKILL.md, "Hub folder", says about it holds. `sync.cjs` also writes `sync.port` there ("Pages"), and `sync.cjs --wait` writes `wait.pid` ("Waking the hub"). At `high` you write each worker's replies under `replies/<item-id>/`, where its `sync.cjs --wait-reply` writes `seen` and `wait.pid` ("Hub to worker").

## The hub's identity

`mcp__ccd_session_mgmt__get_session` with `session_id: "self"` gives this session's id (`local_…`) and title. In [start.md](start.md) step 5, in place of `run-create`, store them in `state.js` as `hubSession` and `hubOldTitle`, with `runtime: "claude-app"`. Workers never message `hubSession`: they write their VERA messages into their own transcripts ("Worker to hub").

## Starting a worker

In [start.md](start.md) step 6, in place of `orca orchestration worker-start` and the `orca worktree` commands around it, call `mcp__ccd_session__start_session` once per item:

| Field | Value |
|---|---|
| `initiation` | `"user_asked"`: the developer invoked the hub, which is the request to start its workers |
| `context` | `"fresh"` |
| `use_worktree` | `true` (one worktree per item) |
| `branch_name` | `<branch-slug>` (the app adds its prefix and a suffix; the worker renames it: "Protocol on the Claude app") |
| `title` | `<id> · <short title>` |
| `name` | `<id>-<slug>` in lowercase, `[a-z0-9-]`, at most 24 characters |
| `prompt` | `You are the Vera worker for <id>. Read <hub>/specs/<id>.md in full before anything else and follow it exactly. Write every hub message as your own text, never with SendMessage.` |
| `background` | the feature's goal in two or three sentences from `spec.md` (at least 80 characters) |
| `model` | the alias you choose for this item ([worker-model.md](worker-model.md)); omit it only when the lookup there failed, to use the hub's model. The tool has no effort field here: that file says what a step is without one |
| `permission_mode` | omit it: the worker inherits the hub's mode. A worker in another mode holds the hub's messages for approval |

**Which turns can start a worker.** The app refuses `start_session` in a turn that another session's message or an automated event started (the exit of `sync.cjs --wait`, a message from a worker, or a `<side-sessions-event>` that does not follow the developer's own turn) and offers a proposal card instead. So start workers only in a turn the developer started: start.md step 6 on a new hub, a resume, or any turn where the developer answered or asked something. When a worker's message frees a slot (a `worker_done`, a merge approval you handled in that turn), do not call `start_session` and do not propose a card: set each item that can now start to `ext` "Starts at your next message", add one to-do to `ask` saying that any reply to the hub starts it ("Reply anything to the hub and N3 starts"), and start it in the developer's next turn. A refusal in a turn you thought was the developer's means the same: leave the item waiting as above, never retry in a loop.

The result gives the worker's session id. `mcp__ccd_session_mgmt__get_session` on that id gives its worktree path. Write `session`, `path`, and the item's `branch` into its `workers` row before you start the next worker. At `medium` or `high`, run `allow.cjs write <its path> <level>` ([allow-list.md](allow-list.md)) right after the receipt: the app creates the worktree as the session starts, so the list cannot exist before it, and a worker that still prompts is answered by the developer as at `low`.

## Worker to hub

A worker never calls `SendMessage`. In the app that tool always stops on a prompt the developer must allow, whatever the permission rules say (measured on 2026-11-23: an allow rule for it in the worktree's settings changed nothing, while a Bash allow rule written the same way took effect at once), and the prompt shows the worker's question with only Deny and Allow, where the developer cannot choose an answer. So every worker message is a text the worker writes in its own turn, alone in its text block. Its first line is:

```
VERA <kind> <item-id>[ phase=<phase>][ outcome=<succeeded|failed>][ reply=<n>]: <subject>
```

The body follows on the next lines. `sync.cjs` reads it from the worker's transcript. At `high` the line carries `reply=<n>`, the newest of your reply files the worker has handled (0 before the first): a hub reply then wakes the worker with a task notification, like any background command's, so the number is what tells a message sent after a reply from the same message written again in a later turn. `sync.cjs` counts an ask, question, or done as new when its kind, item, or `reply=` differs from the last one the worker sent in that turn or since, and at `high`, once you have written that item a reply file, also when either line lacks `reply=` and a task notification woke the worker between them: a worker that leaves the number out may then send you one message twice, never lose one. So at `high`, an ask, question, or done with no `reply=` on its wait line (the line shows the number the worker wrote) that matches the last one you handled from that item in kind, subject, and body is that message again, and needs nothing, only when you have sent that worker no reply, file or message, since you handled it; after a reply of yours it is a new message ("ready for review" again after `FIX-DOC`, word for word).

**Waking the hub.** From start.md step 5 on, once `sync.cjs` is in the hub folder, end every hub turn with `node <hub>/sync.cjs --wait` run in the background (Bash with `run_in_background`). One runs per hub folder: a new wait replaces the running one, which exits 3 and prints nothing, so after a compaction or in a new session start it again without checking. It exits once a worker has something for you, printing one line each, after the line's time, and under a VERA line the message's body, each line indented by four spaces (the options and recommendation of a question, a `SUMMARY:`): a VERA message newer than `lastMsgAt`, `stopped <id>: <its last text>` for a worker whose turn ended after `lastMsgAt` without `ask`, `question`, or `done`, whenever it ended ("Escalations"), or `unread <id> <n>: <its first line>` for a worker that rests idle while your reply `n` waits unread ("Hub to worker"). Its exit starts your next turn.

A line whose time is not after `lastMsgAt` was handled already (an earlier wait printed it too): skip it. Handle every other line as the loop says (the developer's answers to product questions go through AskUserQuestion, with options), set `lastMsgAt` to the newest time among the lines it printed, including a line that needs nothing, so a handled stop does not wake you again, and start the wait again before you end the turn.

When the loop's `question` row has you ask the developer, start from the (a), (b), (c) options in the body, keeping their words, add impact and your recommendation as that row says, and never offer an option the body does not give; at `high`, or for a technical question, decide as that row says.

| How the wait ended | What to do |
|---|---|
| Exit 0 with VERA, `stopped`, or `unread` lines | Handle them as above, then start the wait again. |
| Exit 0 with `closed` | Nothing: the hub is closed, so do not start it again. |
| Exit 0 with any other line, such as `sync already running (pid N)` | The hub folder holds a `sync.cjs` from before `--wait`: copy `sync.cjs` from this skill's `templates/` into it again, then start the wait. |
| Exit 1 | It could not read `state.js`: fix it, then start the wait again. |
| Exit 2 | This hub's `runtime` is not `claude-app`: do not start it again. |
| Exit 3 | A newer wait replaced it and is running: it needs nothing, and a turn that only its exit started ends without starting another wait (that would replace the running one, whose exit would wake you again). A turn that also brought lines to handle, or the developer's message, ends with the wait as usual. |
| Any other exit, such as 143 when something outside ended the wait | No wait is running: start it again. |

| Orca | Claude app | After writing it |
|---|---|---|
| `send --type status --phase <p>` | `VERA status <id> phase=<p>[ reply=<n>]: <subject>` | the worker keeps working |
| `ask --question "<q>"` | `VERA ask <id>[ reply=<n>]: <q>` | the worker ends its turn |
| a product `question` | `VERA question <id>[ reply=<n>]: <q>` | the worker ends its turn |
| `worker_done --outcome <o>` | `VERA done <id> outcome=<o>[ reply=<n>]: <subject>` | the worker ends its turn |

The worker's lines in this table carry `reply=<n>` at `high` only.

## Hub to worker

How a reply reaches a worker depends on the autonomy level ([SKILL.md](../SKILL.md), "Autonomy levels").

**At `low` and `medium`**, `reply --id <askId>` and `send` are both `SendMessage` with `to: <the worker's session id>`. The app asks the developer to allow each one in the hub's session, whatever the permission rules and modes of the two sessions say (seen on 2026-12-08 with both sessions in `bypassPermissions`); the prompt carries an answer already given, so it needs no choice, only Allow, and it is the developer's look at each instruction before it goes. The message arrives in the worker as a new turn and wakes it when it is idle.

**At `high`**, every `reply` and `send` to a worker that waits on you or is at work is a file, so no prompt stops the run:

1. Write the message, exactly as you would have sent it, to `<hub>/replies/<id>/<n>.md`, where `n` is one more than the highest number there (1 when there is none). One message per file. Never rewrite, rename, or delete a reply file, and never write `seen` or `wait.pid` there: they are the worker's wait's.
2. Nothing else. A worker that waits on you runs `node <hub>/sync.cjs --wait-reply <id>` in the background (protocol rule 0); it exits within seconds of the file, printing it, and its exit starts the worker's next turn. A worker at work reads it at its next checkpoint with `--wait-reply <id> --now`: `PARKED`, a rebase, or an environment quirk reaches it before its next push. A wait prints each reply once: it writes the newest number it printed to `seen` (only `--from`, below, prints a read reply again, and a `--now` that runs while an older wait is still alive can print the same reply that wait prints, so the worker skips a number it handled), and a new wait for the same item replaces the running one, as `--wait` does.
3. When no wait takes it, your `--wait` prints `unread <id> <n>` while the worker rests idle with reply `n` as its oldest unread reply, or with `n` as the first reply its last wait printed and no turn of the worker after that, three minutes after the later of two times: when `n` was written (for a printed reply, when the wait printed it) and when the worker's turn ended. Its wait ended with an app restart, or it stopped without starting one. The line comes once while the worker rests, and again if it ends another turn without taking the reply. Wake the worker with one `SendMessage`, which the developer allows: `<id>: the hub's reply <n> is waiting. Run node <hub>/sync.cjs --wait-reply <id> --now --from <n>, handle each reply it prints whose number you have not handled, then go on as the protocol says.` While the reply sits unread, the dashboard flags the worker's card in red.
4. A worker that stopped (a `stopped` line) runs no wait, so a file would reach it only through the `unread` line: answer it with `SendMessage` at once ("Escalations").
5. Before you start a replacement worker for an item ([worker-model.md](worker-model.md)), run `node <hub>/sync.cjs --wait-reply <id> --now` yourself and drop what it prints: it marks the replies the worker before it never took as read, so the new worker's first wait does not take an old `APPROVED` or `REVIEW` as yours to it.

At every level, two messages go by `SendMessage`: `AUTONOMY: <level>`, because it changes how the replies after it travel, and the full protocol text a resume sends to live workers ([SKILL.md](../SKILL.md), "Start or resume"), because a worker on an older protocol does not read reply files. On `AUTONOMY: high` a worker that waits on you starts its wait; on a lower level its running wait prints any reply it has not printed, then `autonomy <level>`, and exits, and your replies go by `SendMessage` from then on. A worker that waits on you and wakes for either ends its turn without a new message: the `stopped` line that follows needs nothing, and the ask or question it waited on still waits for your answer.

The allow list ([allow-list.md](allow-list.md)) names no `node <hub>/…` command, so a worker runs `--wait-reply` as it runs `walkcheck.cjs` and `diffhash.cjs`: without a prompt only when its permission mode lets such commands run. A worker starts in the hub's mode, so a hub in a mode that asks before commands gets a prompt in each worker at every wait, and `high` saves the developer nothing there.

**Who writes the hub folder.** The reply files rest on one assumption: only you and your workers write the hub folder. It sits under the developer's home, outside every repo and every worktree. A worker writes there only its own walkthrough rounds and handoff patches, and, through `--wait-reply <its own id>`, its own item's `seen` and `wait.pid`; never a reply file, and never another item's folder under `replies/`. A file there is read as your word without the app's check of messages between sessions: the developer who chooses `high` gives that check up.

`askId` holds the time of the ask being answered, the time that starts its `sync.cjs --wait` line; clear it when you reply, by either way. A session keeps its id however often you write to it, so the Loop's rule about the new dispatch id a `send` returns does not apply here.

## Protocol on the Claude app

When you write `protocol.md` and each task part from [worker-spec.md](worker-spec.md), make these changes, and keep every other word:

- Add this rule before rule 1: `0. MESSAGES. Never call SendMessage: in the app it stops on a prompt the developer cannot answer. Every message to the hub is a text you write, alone in its text block, whose first line is VERA <kind> <item-id>[ phase=<phase>][ outcome=<succeeded|failed>][ reply=<n>]: <subject>; the body follows on the next lines, and the hub reads it from your transcript. Kinds: status (keep working after it), ask and question (end your turn with it as your last text; the hub's reply wakes you), done (your worker_done; end your turn with it as your last text). For a question, list the options in the body as (a), (b), (c) with your recommendation; the hub asks the developer with them. Ending a turn without ask, question, or done tells the hub you are stuck. HUB REPLIES: at autonomy low and medium (rule 13) the hub's replies arrive as messages from its session. At high they are files the hub writes: whenever you end a turn while you wait on the hub (after ask, question, or done, and in any later turn before its reply comes), first run node <hub>/sync.cjs --wait-reply <item-id> in the background (Bash with run_in_background), then end the turn, with your VERA message as its last text when it has one. Its exit starts your next turn: each reply it printed comes under a line --- REPLY <item-id> <n> <time> and is the hub's reply as every rule here means it. A line autonomy <level> means the hub's replies come as messages again: handle any reply printed above it, else end that turn with no message, since what you sent still waits for its answer. closed means the hub closed. Exit 3 means a newer wait replaced it and is running: do not start another, and end that turn with no message. Exit 1 or 2 (it cannot read the hub's state.js, or the item is not in it): do not start it again; write VERA status <item-id>: --wait-reply exited <code>: <what it printed>, and end the turn. Any other exit with nothing printed: start the wait again and end the turn with no message. At high, while you work, the hub's other messages (PARKED, a rebase, an environment quirk) wait as files too: run node <hub>/sync.cjs --wait-reply <item-id> --now after each status and before every push and gh pr create, and handle what it prints first. Handle each reply number once: skip one you have handled. At high, every VERA line carries reply=<n>, the highest reply number you have handled for your item (0 before the first), even when the reply you handled was not the answer to what you sent; without a new reply handled, a message you write again keeps the same number, and the hub takes it as the same message. Never write under <hub>/replies/ yourself, and never run the wait for another item.`
- Write each `orca orchestration ask --question "<q>"` as `VERA ask <item-id>[ reply=<n>]: <q>`, and the product question in rule 8 as `VERA question <item-id>[ reply=<n>]: <q>` (reply=<n> at high, rule 0), with "the hub's reply wakes you (rule 0)" for "Orca wakes you".
- Write each `orca orchestration send --type status --phase <p> --subject "<item-id>: <s>" --body "<b>"` as `VERA status <item-id> phase=<p>[ reply=<n>]: <s>` (the id once, in the prefix) with `<b>` as the body, and `send --phase approval` as `VERA status <item-id> phase=approval[ reply=<n>]: <the command it waits on>`.
- Write each worker_done with `--outcome <o>`, and "the worker_done command from your Orca preamble", as `VERA done <item-id> outcome=<o>[ reply=<n>]: <subject>` (reply=<n> at high, rule 0).
- Rule 12: "its sync reads your session's transcript" for "Orca shows your current activity".
- Rule 13: leave out every sentence and clause about Codex, and add at its end: `The level also decides how the hub's replies reach you (rule 0). If you wait on the hub when AUTONOMY comes, at any level, end that turn with no message: the ask, question, or done you sent still waits for its answer (on AUTONOMY: high, first start the wait as rule 0 says).`
- Task part, "Base": in place of the worktree line, write: `The app created this worktree with its own branch name and base. Before any other work, and only while the branch has no commit of yours: git fetch origin && git branch -m <branch> && git reset --hard <base ref> (<sha>).` Keep the PR base and the rest.

## Escalations

`sync.cjs --wait` prints `stopped <id>` for a worker whose turn ended after `lastMsgAt` without `ask`, `question`, or `done`: handle that line as the loop's `escalation` row, reading the worker with `list_events`. Handle a stop only from that line, which carries the time to set `lastMsgAt` to. The app's own notes that a session you started finished a turn, or a `<side-sessions-event>`, carry nothing to handle by themselves: the wait prints the same worker's message or stop. So does a VERA message that reaches you as a message from a worker's session (a worker still on the old rule 0, right after an upgrade): handle it from its wait line. A `stopped` line at `high` from a worker whose ask, question, or done you have not answered yet, after its wait took a reply that was not that answer (a rebase, `PARKED`, an environment quirk), needs nothing: the worker handled it and waits on your answer still. At `high`, answer a `stopped` worker that needs your next step with `SendMessage` at once: a worker that stopped runs no wait, so a reply file would reach it only through the `unread` line three minutes later. An `unread <id> <n>` line is a worker that waits on a reply its wait did not take: wake it as "Hub to worker", step 3, says; when the same worker also has a `stopped` line, one message answers both. The dashboard judges by time instead: its card says the worker stopped once it has been idle for five minutes on an active item you have not marked `waiting`, so mark the item `waiting` while its question waits on the developer.

## Sidebar

- In [start.md](start.md) step 5, in place of the five sidebar sub-steps: rename this session to `<Hub> · <feature>` with `mcp__ccd_session_mgmt__set_session_title` (`"self"`), after recording `hubOldTitle`. If the old title already has a hub's `<Hub> · <feature>` form, ask the developer which title to give back and store their answer. Workers you start nest under this session by themselves, so the run is already one tree; `hubWorktree`, `hubWorktreeOldName`, and `hubWorktreeOldNameMode` stay "".
- On resume, in place of the sidebar bullet: rename this session again when its title differs from `<Hub> · <feature>`; record nothing.
- After every event, in place of the two `orca worktree set` bullets: set each live worker's title to `<id> · <short title> · <stage word>` (Working, In review, Walkthrough waiting, PR open, Ready to merge, Merged) with `set_session_title`, and mark the hub's session unread with `mcp__ccd_sidebar__set_unread` (`"self"`, `true`) when `ask` is not empty, read (`false`) when it is.

## Pages

The app's browser pane shows a `file://` page outside the project only as a static snapshot, which never re-reads `state.js`. So on the Claude app `sync.cjs` also serves the hub folder read-only on `127.0.0.1` and writes the port to `<hub>/sync.port`. Wherever the skill opens or links `file://<hub>/<page>`, use `http://127.0.0.1:<port>/<page>` instead, and open it with `mcp__Claude_Browser__preview_start` (`url`). Wait a second for `sync.port` after starting the sync; a restarted sync picks a new port, so open the pages again from the new one.

## Cleaning up a worker

In [cleanup.md](cleanup.md), "Cleaning up an item":

- Step 1: `stop_session` on its session if it is still working. Do not archive it yet.
- Step 4: only after step 3 saved the changes, `mcp__ccd_session_mgmt__archive_session` on its session (with a reason such as "PR #41 merged"); it stops the session and removes its worktree. Read its result: when it says the session was not archived (still working, pinned, open on screen, or declined), leave the worktree, log the reason, and tell the developer; never remove the worktree of a session that is still live. Only when it archived and `git -C <repo path> worktree list` still shows the path, run `git -C <repo path> worktree remove <path>`.
- Step 5: archiving keeps the local branch, as `orca worktree rm` does. `<repo path>` is the main checkout: `dirname "$(git -C <any worktree> rev-parse --path-format=absolute --git-common-dir)"`.

In "Closing the hub", step 1 checks `list_sessions` and `git worktree list` in place of the Orca lists, and step 3 gives this session `hubOldTitle` back with `set_session_title` and marks it read, in place of the `orca worktree set` commands. Never archive the hub's own session.

## Resume

In SKILL.md, "Start or resume", in place of the `run-use`, `worker-list`, and `inbox` bullet:

1. `mcp__ccd_session_mgmt__get_session` with `self`. When its id differs from `hubSession`, this is a new hub session: set `hubSession` (workers write their messages into their own transcripts, so they need no new id). Workers started by the old session stay nested under it in the sidebar.
2. `mcp__ccd_session_mgmt__list_sessions` with `linked: true` (empty in a new session: use the `session` ids in `workers`), `gh pr list --author @me --state open`, and `node <hub>/sync.cjs --wait --now`, which prints at once, as `--wait` does, every VERA message and every stop after `lastMsgAt` (nothing when none). Reconcile them as the Orca bullet says, then start the wait ("Waking the hub").

After a compaction (SKILL.md, "After a compaction"), the inbox reconcile is step 2 alone; skip step 1 unless `get_session` shows a new session id. First copy `sync.cjs` from this skill's `templates/` into the hub folder again: a plugin update may have left an older one there, which does not know `--wait` or `--wait-reply`.

At `high`, a worker's `--wait-reply` is the worker's own background command: a compaction of yours leaves it running, and an app restart ends it with the session's other commands. You restart none by hand. A reply the worker had not taken comes back as an `unread` line, which the reconcile above prints and you handle as "Hub to worker", step 3, says; a worker that waits on you with no reply written yet needs nothing until you write one, and the same line catches that reply if its wait is gone.

After every event, in place of `lastMsgId`, set `lastMsgAt` to the newest time among the `sync.cjs --wait` lines it printed, including a line that needs nothing ("Waking the hub"). Before you move it, run `node <hub>/sync.cjs --wait --now` and handle every line it prints that you have not handled, so a message or a stop that came meanwhile, from any worker, is not skipped. Never use the current time, which would mark those as handled.
