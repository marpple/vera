# Running the hub in the Claude desktop app

Read this first when the hub runs in the Claude desktop app (`runtime: "claude-app"`, [SKILL.md](../SKILL.md), "Runtime"). The rest of the skill is written for Orca. In the app, every rule, step, and check in it holds unchanged; only the Orca commands are replaced by the app's own tools, as this file says. Where this file names a step or a section, do what it says instead of the Orca command there.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## What differs, at a glance

| Orca | Claude app |
|---|---|
| `orca skills get orchestration` | nothing to load: this file is the command mechanics |
| `orca orchestration run-create`, `run-use`, `runId` | the hub's own session id, `hubSession` |
| `orca orchestration worker-start` | `mcp__ccd_session__start_session` ("Starting a worker") |
| `send`, `reply --id <askId>` | `SendMessage` to the worker's session ("Hub to worker") |
| a worker's `ask`, `question`, `status`, `worker_done` | a message in the worker's own transcript whose first line starts with `VERA`, which `sync.cjs --wait` hands to the hub ("Worker to hub") |
| `escalation` with `stopReason` | a worker that went idle without `ask`, `question`, or `done` ("Escalations") |
| `orca orchestration worker-read` | `mcp__ccd_session_mgmt__list_events` on its session |
| `orca orchestration worker-stop` | `mcp__ccd_session_mgmt__stop_session` |
| `worker-release` and `orca worktree rm` | `mcp__ccd_session_mgmt__archive_session` ("Cleaning up a worker") |
| `orca orchestration inbox`, `lastMsgId` | the workers' transcripts, read by `sync.cjs`, and `lastMsgAt` |
| `orca worktree set` (parent, name, comment, status, unread) | session titles and the unread dot ("Sidebar") |
| `orca tab create --url "file://<hub>/<page>"` | the browser pane on `http://127.0.0.1:<port>/<page>` ("Pages") |
| Codex workers | not available: every worker is a Claude Code session |

## Hub folder

`<home>/.vera/workspaces/<repo>/_hub-canary/<feature-slug>/`, where `<home>` is the home directory (`echo $HOME`) and `<repo>` is the name of the repo's main checkout folder. Everything SKILL.md, "Hub folder", says about it holds. `sync.cjs` also writes `sync.port` there ("Pages"), and `sync.cjs --wait` writes `wait.pid` ("Waking the hub").

## The hub's identity

`mcp__ccd_session_mgmt__get_session` with `session_id: "self"` gives this session's id (`local_…`) and title. In [start.md](start.md) step 5, in place of `run-create`, store them in `state.js` as `hubSession` and `hubOldTitle`, with `runtime: "claude-app"`. Workers never message `hubSession`: they write their VERA messages into their own transcripts ("Worker to hub").

## Handing the hub over

In [handover.md](handover.md), "Launching the session", in place of `orca agent launch`, call `mcp__ccd_session__start_session` once, in a turn the developer started (the one in which they answered step 3 of [start.md](start.md), or asked to move the hub), since the app refuses it in any other ("Starting a worker"):

| Field | Value |
|---|---|
| `initiation` | `"user_asked"`: the developer invoked the hub, and its session is part of that request |
| `context` | `"fresh"` |
| `use_worktree` | `false`: the hub edits no code |
| `title` | `<feature>`: the new session gives itself the hub's name, and this one back at the close |
| `name` | `hub-<slug>`, cut to 24 characters |
| `prompt` | the invocation alone, such as `/vera-canary:hub notify-settings` |
| `background` | the feature's goal in two or three sentences from `spec.md` (at least 80 characters) |
| `permission_mode` | omit it |

A proposal card in place of a session: ask the developer to accept it. The new session's first turn was started by this one, so the app may refuse its `start_session` for the first workers: it then does what "Starting a worker" says of a refusal, and the workers start at the developer's first message there.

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
| `prompt` | `You are the Vera worker for <id>. Read <hub>/specs/<id>.md in full before anything else and follow it exactly. Write every hub message as rule 0 of that file says, never with SendMessage.` |
| `background` | the feature's goal in two or three sentences from `spec.md` (at least 80 characters) |
| `model` | the alias you choose for this item ([worker-model.md](worker-model.md)); omit it only when the lookup there failed, to use the hub's model |
| `effort` | the level you choose for this item ([worker-model.md](worker-model.md)), capped at your own: the app takes only a level at or below the hub session's own effort, which `get_session` with `self` gives. That file, "Starting and recording", says what to do when the cap lowers your choice. Omit it with `model` when the lookup failed, and omit it when the tool has no `effort` field (an older app) or `get_session` gives no effort |
| `permission_mode` | omit it: the worker inherits the hub's mode. A worker in another mode may never run the hub's messages, with no prompt in either session (measured on 2026-12-15, from auto to bypass permissions) |

**Which turns can start a worker.** The app refuses `start_session` in a turn that another session's message or an automated event started (the exit of `sync.cjs --wait`, a message from a worker, or a `<side-sessions-event>` that does not follow the developer's own turn) and offers a proposal card instead. So start workers only in a turn the developer started: start.md step 6 on a new hub, a resume, or any turn where the developer answered or asked something. When a worker's message frees a slot (a `worker_done`, a merge approval you handled in that turn), do not call `start_session` and do not propose a card: set each item that can now start to `ext` "Starts at your next message", add one row to `needs` saying that any reply to the hub starts it (`text` "Reply anything to the hub and N3 starts", `chat: true`), and start it in the developer's next turn. A refusal in a turn you thought was the developer's means the same: leave the item waiting as above, never retry in a loop.

The result gives the worker's session id. `mcp__ccd_session_mgmt__get_session` on that id gives its worktree path. Write `session`, `path`, and the item's `branch` into its `workers` row before you start the next worker. At every level, run `allow.cjs write <its path> <level> <baseBranch>` ([allow-list.md](allow-list.md)) right after the receipt: the app creates the worktree as the session starts, so the list cannot exist before it, and a worker that still prompts is answered by the developer as at `low`.

**A session that failed to start.** `start_session` can answer "Started session" while `get_session` on that id shows `state: failed` and no worktree path, as it does in a repository the app does not trust yet. The app may add a note that the session never received its task, or say nothing (both seen): go by `get_session`, not by the note. Write the item's `workers` row as usual, with `session`, `branch`, `tone: "active"`, `state: "Waiting for repository trust"`, and no `path`, set the item's `waiting` to "Repository trust", and do not call `start_session` again for this item or for any other while that session has not run: when the developer presses **Trust repository** in the failed session, the app starts that same session with its original task, so any session you started for the item meanwhile runs it twice, and one item had three workers this way (measured on 2026-12-15). Trusting the folder some other way did not help then: a new session failed the same way. Give each item you have not started `ext` "Starts once <id>'s session runs".

While that session waits, set the item's `ext` to "Waiting for you to trust the repository" and add one entry to `needs` (`text`: "Trust the repository so <id> can start", `how`: "Press Trust repository in the <its title> session"), and say the same in your answer with a link to that session (`[<its title>](#<its session id>)`). When the app's note gives a reason other than trust, write that reason in place of the trust wording (the row's `state`, the item's `waiting` and `ext`, the entry, your answer), and ask the developer what to do.

Send that session nothing while its row has no `path`: what the app does with a message to a session that never ran was not measured, and it needs none. When the level or the protocol changes meanwhile ([SKILL.md](../SKILL.md), "Choosing and changing" and "Start or resume"), change its `specs/<id>.md` as for every live worker: it reads that file when it starts. Its allow list is written once it has a worktree path, as the next paragraph says, at the level `state.js` holds then. When the level or the protocol changed while it waited, send it that change once at that step: it may have read the file before the change.

In every later turn, read `get_session` on that session first. Right after a sign that it may run, the developer saying they pressed the button or the app's note about that session, it can still show `failed` for half a minute (measured on 2026-12-21): read it once more after `sleep 30`, and when it still shows `failed`, end the turn with the item waiting and start nothing. Once its state is anything but `failed` and it has a worktree path (a worker may already be `idle` on its first ask), write `path` into the row and set its `state` to "Working", clear the item's `waiting` and `ext`, remove the `needs` entry, run `allow.cjs` as above, and read the worker with `list_events`, handling each VERA message it wrote at or before `lastMsgAt`: `sync.cjs` did not read it while its row had no path, so such a message would never print. A later one the wait prints from now on: handle it from that line only, so no message is answered twice. Run no `allow.cjs` before the row has a path.

A **Done** on that `needs` row from the page ([walkthrough.md](walkthrough.md), "Answers from the pages") is such a sign and no more: `get_session` says whether the session runs, not the press. When it still shows `failed` after the second read, mark the answer and keep the row, in place of removing it as that file's table says, and tell the developer that the session has not started.

Then start the items still waiting, if this turn is one the developer started. In any other turn, such as one the app's note about that worker started, do what "Which turns can start a worker" says of a freed slot: `ext` "Starts at your next message" on each, and one row in `needs` with `chat: true`.

A session that `get_session` shows archived or cannot find will not start. Start a new session for the item only when that is so or the developer says the failed one will not start; skip `archive_session` for one already archived or gone, and otherwise call `archive_session` on it first, so it can never run beside the new one. Read its result: when it says the session was not archived (open on screen, pinned, or declined), start nothing, tell the developer the reason and that the session must be closed or archived first, and leave the item waiting, with its `needs` entry asking for that in place of the trust.

Once it is archived or gone, write that into `state.js` in one edit: its row gets `tone: "done"` and `state: "Did not start"`, the item goes back to `todo` with an `ext` that says it starts again, and its `waiting` and its `needs` entry go. Then start the item by step 6 of [start.md](start.md), as any other: `startcheck.cjs` holds an item that is not `todo`, and counts a place for a row that is not `done`. The new session gets a row of its own. The failed one wrote nothing, so this is no replacement worker ([worker-model.md](worker-model.md)): the spec and the branch name stay. These paragraphs hold for the new session as for the first: check it for a failed start. The items the first one held keep their `ext` until a session of this item runs.

## Worker to hub

A worker never calls `SendMessage`. The app itself does not ask before it in auto or bypass permissions mode (measured on 2026-12-15, between two sessions in the same mode; manual mode was not measured), but a hook or an ask rule in the developer's own settings can, and an allow rule in the worktree does not lift it. That prompt shows the worker's question with only Deny and Allow, where the developer cannot choose an answer. So every worker message is written into the worker's own transcript. Its first line is:

```
VERA <kind> <item-id>[ phase=<phase>][ outcome=<succeeded|failed>]: <subject>
```

The body follows on the next lines. `sync.cjs` reads it from the worker's transcript.

An `ask`, a `question`, and a `done` end the worker's turn, and each is a text, the last one of that turn, alone in its text block. A `status` the worker keeps working after is not a text: a model can give back what it wrote before a tool call as a summary of it, or as no text at all, and the hub would read words the worker never wrote, or none. The worker carries it in a Bash call whose whole command is `echo '<the message>'`, because the transcript keeps the input of a call as it was written. `echo` is one of the read-only commands Claude Code runs without asking, so the call needs no allow rule at any level, `low` included (measured on 2026-12-29 with Claude Code 2.1.358 in manual mode and no allow rule, where a message of several lines ran with no prompt; not measured in the app). Only an ask rule or a hook of the developer's own that covers `echo` can still ask, and that prompt needs no choice, only Allow. `sync.cjs` goes on reading a status written as a text, as a worker that started under the earlier rule 0 writes it, and a status that one message holds both ways counts once, in the call's words.

**Waking the hub.** Before each wait, run `node <hub>/sync.cjs --start`: it changes nothing while a sync runs, and a sync ends by itself after 6 hours in which no wait ran ([handover.md](handover.md), "A lost hub"). From start.md step 5 on, once `sync.cjs` is in the hub folder, end every hub turn with `node <hub>/sync.cjs --wait` run in the background (Bash with `run_in_background`). One runs per hub folder: a new wait replaces the running one, which exits 3 and prints nothing, so after a compaction or in a new session start it again without checking. It exits once a worker has something for you, printing one line each, after the line's time, and under a VERA line the message's body, each line indented by four spaces (the options and recommendation of a question, a `SUMMARY:`): a VERA message newer than `lastMsgAt`, or `stopped <id>: <its last text>` for a worker whose turn ended after `lastMsgAt` without `ask`, `question`, or `done`, whenever it ended, while no background command, agent, or workflow it started still runs (one with no end after an hour counts as gone) ("Escalations"). Its exit starts your next turn.

The rule against ending a `sync.cjs` process yourself (SKILL.md, "Common mistakes") holds for the wait too: never end it, by any means (`pkill`, `killall`, `kill`, stopping its background task). A pattern such as `sync.cjs --wait` ends the wait of every hub on this machine, and each spends a turn starting its wait again. A wait that seems quiet is replaced by starting one again, and `--wait --now` reads the lines without touching the running one.

A line whose time is not after `lastMsgAt` was handled already (an earlier wait printed it too): skip it. Handle every other line as the loop says (product questions are asked as [SKILL.md](../SKILL.md), "Asking without stalling", says), set `lastMsgAt` to the newest time among the lines the wait printed, including a line that needs nothing, so a handled stop does not wake you again, and start the wait again before you end the turn.

When the loop's `question` row has you ask the developer, start from the (a), (b), (c) options in the body, keeping their words, add impact and your recommendation as that row says, and never offer an option the body does not give; at `high`, or for a technical question, decide as that row says.

| How the wait ended | What to do |
|---|---|
| Exit 0 with VERA or `stopped` lines | Handle them as above, then start the wait again. |
| Exit 0 with `closed` | Nothing: the hub is closed, so do not start it again. |
| Exit 0 with `Walkthrough feedback: run sync.cjs --feedback` or `Page answers: run sync.cjs --feedback` | Run it, handle what it lists ([walkthrough.md](walkthrough.md), "Walkthrough inbox" and "Answers from the pages"), then start the wait again. |
| Exit 0 with any other line, such as `sync already running (pid N)` | The hub folder holds a `sync.cjs` from before `--wait`: copy `sync.cjs` from this skill's `templates/` into it again, then start the wait. |
| Exit 1 | It could not read `state.js`: fix it, then start the wait again. |
| Exit 2 | This hub's `runtime` is not `claude-app`: do not start it again. |
| Exit 3 | A newer wait replaced it and is running: it needs nothing, and a turn that only its exit started ends without starting another wait (that would replace the running one, whose exit would wake you again). A turn that also brought lines to handle, or the developer's message, ends with the wait as usual. |
| Any other exit, such as 143 when something outside ended the wait | No wait is running: start it again. |

| Orca | Claude app | After writing it |
|---|---|---|
| `send --type status --phase <p>` | `VERA status <id> phase=<p>: <subject>` | the worker keeps working |
| `ask --question "<q>"` | `VERA ask <id>: <q>` | the worker ends its turn |
| a product `question` | `VERA question <id>: <q>` | the worker ends its turn |
| `worker_done --outcome <o>` | `VERA done <id> outcome=<o>: <subject>` | the worker ends its turn |

## Hub to worker

`reply --id <askId>` and `send` are both `SendMessage` with `to: <the worker's session id>`. When the worker is in the hub's own mode, and that mode is auto or bypass permissions, it goes through with no prompt, unless a hook or an ask rule in the developer's own settings asks ("Worker to hub"); manual mode was not measured and may ask. When a prompt does appear in the hub's session, it carries an answer already given, so it needs no choice, only Allow. The message arrives in the worker as a new turn and wakes it when it is idle. When the result reads `delivery: unconfirmed`, the worker may not have the message: do not send it again, because it may still run the first one, and tell the developer in the same turn that the message may not have arrived. `askId` holds the time of the ask being answered, the time that starts its `sync.cjs --wait` line; clear it when you reply. A session keeps its id however often you write to it, so the Loop's rule about the new dispatch id a `send` returns does not apply here.

## Protocol on the Claude app

When you write `protocol.md` and each task part from [worker-spec.md](worker-spec.md), make these changes, and keep every other word:

- Add this rule before rule 1: `0. MESSAGES. Never call SendMessage: it can stop on a prompt the developer cannot answer. Every message to the hub starts with the line VERA <kind> <item-id>[ phase=<phase>][ outcome=<succeeded|failed>]: <subject>; the body follows on the next lines, and the hub reads it from your transcript. Kinds: status (keep working after it), ask and question (end your turn with it as your last text; the hub's reply wakes you), done (your worker_done; end your turn with it as your last text). An ask, a question, and a done are a text you write, alone in its text block. A status you keep working after is never a text, because a text you write before a tool call can reach the transcript as a summary of it, or not at all: run a Bash call whose whole command is echo '<the message>', the message between one pair of single quotes with its lines as they are and each ' in it written as '\'', and nothing before or after it. Only a status your turn ends with is a text, your last one. For a question, list the options in the body as (a), (b), (c) with your recommendation; the hub asks the developer with them. Ending a turn without ask, question, or done tells the hub you are stuck.`
- Rule 5, ONCE: in place of "After the ask, wait for the end of the check first and for the reply then.", write "Your ask ends your turn (rule 0), and the end of the check wakes you: do then what this rule says for its result, and end your turn again. A reply that comes while the check still runs waits for its end, `PARKED` excepted: until then change nothing in the worktree, and then do what the reply asks."
- Write each `orca orchestration ask --question "<q>"` as `VERA ask <item-id>: <q>`, and the product question in rule 8 as `VERA question <item-id>: <q>`. Rule 8: in place of everything from "WAITING FOR A REPLY" to the end of the rule, write "WAITING FOR A REPLY, for every ask and question of this protocol: end your turn with it as your last text (rule 0); the hub's reply wakes you. An ask or question you already wrote is never written again: when a message wakes you before its reply, do what it says, then end your turn. For a decision of this rule, write the question as your last text when you reach the part it blocks." Rule 14: leave out the parenthesis about Orca's notice. The app has no command that waits, and a turn that ends on a VERA ask is not a stop ("Escalations").
- Write each `orca orchestration send --type status --thread-id <item-id> --phase <p> --subject "<item-id>: <s>" --body "<b>"` as `VERA status <item-id> phase=<p>: <s>` (the id once, in the prefix) with `<b>` as the body, the one without `--phase` in rule 6c as `VERA status <item-id>: <s>`, and `send --phase approval` as `VERA status <item-id> phase=approval: <the command it waits on>`.
- Rule 7: leave out the sentence that starts "Keep `--thread-id <item-id>` on every status you send": a VERA line has no thread id.
- Write each worker_done with `--outcome <o>`, and "the worker_done command from your Orca preamble", as `VERA done <item-id> outcome=<o>: <subject>`.
- Rule 12: "its sync reads your session's transcript" for "Orca shows your current activity".
- Rule 13: leave out every sentence and clause about Codex.
- Task part, "Base": in place of the worktree line, write: `The app created this worktree with its own branch name and base. Before any other work, and only while the branch has no commit of yours: git fetch origin && git branch -m <branch> && git reset --hard <base ref> (<sha>).` Keep the PR base and the rest.

## Escalations

`sync.cjs --wait` prints `stopped <id>` for a worker whose turn ended after `lastMsgAt` without `ask`, `question`, or `done`: handle that line as the loop's `escalation` row, reading the worker with `list_events`. Handle a stop only from that line, which carries the time to set `lastMsgAt` to. The app's note that a worker "reported that it was waiting on the user" is the app's guess from how its turn ended, not a prompt: a worker that ended its turn to wait for its own background check gets it too. Never tell the developer to open a worker's session or allow something there from such a note: only a worker whose `state` in `mcp__ccd_session_mgmt__list_sessions` is `needs_input` has a prompt waiting for the developer; when the row has no `state`, read the worker with `list_events` before you say anything about it. The app's own notes that a session you started finished a turn, or a `<side-sessions-event>`, carry nothing to handle by themselves: the wait prints the same worker's message or stop. So does a VERA message that reaches you as a message from a worker's session (a worker still on the old rule 0, right after an upgrade): handle it from its wait line. The dashboard judges by time instead: its card says the worker stopped once it has been idle for five minutes, with no background task of its own running, on an active item you have not marked `waiting`, so mark the item `waiting` while its question waits on the developer.

A worker that asked and then reports a `status`, because its background check ended and woke it, still waits for your answer: no `stopped` line comes for it. A `status` after a `done` says that it works again, so a stop after that one is printed.

The app's notes above do carry something for a session whose `workers` row has no `path` and is not `done`: `sync.cjs` does not read it, so a note about it may be the only sign that it runs. Do the `get_session` check of "Starting a worker" for it.

## Sidebar

- In [start.md](start.md) step 5, in place of the five sidebar sub-steps: rename this session to `<Hub> · <feature>` with `mcp__ccd_session_mgmt__set_session_title` (`"self"`), after recording `hubOldTitle`. If the old title already has a hub's `<Hub> · <feature>` form, ask the developer which title to give back and store their answer. Workers you start nest under this session by themselves, so the run is already one tree; `hubWorktree`, `hubWorktreeOldName`, and `hubWorktreeOldNameMode` stay "".
- On resume, in place of the sidebar bullet: rename this session again when its title differs from `<Hub> · <feature>`; record nothing.
- After every event, in place of the two `orca worktree set` bullets: set each live worker's title to `<id> · <short title> · <stage word>` (Working, In review, Walkthrough waiting, PR open, Ready to merge, Merged) with `set_session_title`, and mark the hub's session unread with `mcp__ccd_sidebar__set_unread` (`"self"`, `true`) while the dashboard lists a to-do, one alone included, read (`false`) with none.
- A row in `needs` is such a to-do too: "Reply anything to the hub and N3 starts" ("Which turns can start a worker"), or "Trust the repository so <id> can start" ("A session that failed to start"). `ask` stays empty with it.

## Pages

The app's browser pane shows a `file://` page outside the project only as a static snapshot, which never re-reads `state.js`. So on the Claude app `sync.cjs` also serves the hub folder read-only on `127.0.0.1` and writes the port to `<hub>/sync.port`. Wherever the skill opens or links `file://<hub>/<page>`, use `http://127.0.0.1:<port>/<page>` instead while the hub is open, and open it with `mcp__Claude_Browser__preview_start` (`url`).

- **The port.** After starting the sync, read the port only once `<hub>/sync.port` is there again: a starting sync removes the `sync.port` an earlier one left, and writes its own after its first cycle, which takes a few seconds, or up to a minute while GitHub is slow. When none comes, `<hub>/sync.log` says why.
- **After every restart of the sync** the pages have a new address, also when no copy changed one ([dashboard.md](dashboard.md), "A page left open"): open them again from the new port. A page in the developer's own browser finds nothing when it is reloaded, so give them its new address.
- **A hub that waits at its close.** While `closing` holds the hub open, link the closing page and the walkthroughs through the server, as in any open hub. The answer is given there as on the dashboard: opened as `file://`, it takes none. A `go-on` that came from the page starts no turn of the developer's, so the app refuses `start_session`: go by "It did not take it" in [cleanup.md](cleanup.md). **Try again** on the page starts no such turn either, so let `why` ask them to answer in the chat, which does. The `file://` links of the next point are for the message that says the hub is closed.
- **A closed hub.** The server ends about a minute after `closed: true`. So in "Closing the hub" ([cleanup.md](cleanup.md)), the final report, in the chat and in `<hub>/report.md`, links each walkthrough as `file://<hub>/walkthrough.html?w=<round>`, and so does every link you give after it: the static snapshot is right for a hub that no longer changes. A page left open says by itself that the hub closed.

## Cleaning up a worker

In [cleanup.md](cleanup.md), "Cleaning up an item":

- Step 1: `stop_session` on its session if it is still working. Do not archive it yet.
- Step 4: only after step 3 saved the changes, `mcp__ccd_session_mgmt__archive_session` on its session (with a reason such as "PR #41 merged"); it stops the session and removes its worktree. Read its result: when it says the session was not archived (still working, pinned, open on screen, or declined), leave the worktree, log the reason, and tell the developer; never remove the worktree of a session that is still live. Only when it archived and `git -C <repo path> worktree list` still shows the path, run `git -C <repo path> worktree remove <path>`.
- A row with a `session` and no `path` that is not `done` (a session that failed to start, "Starting a worker") has no worktree to save: skip steps 1 to 3 and call `archive_session` on it at once, reading its result as step 4 says. Left unarchived, it could still start its task later with no hub watching it. In "Parking or dropping an item", step 1, such a row has nothing to stop or save: send no `PARKED` and make no bundle. Once its session is archived or gone, remove its `needs` entry and write again the `ext` of each item it held: they wait for it no more. When the archive is refused, the row stays as it is and the entry asks for the session to be closed or archived: try again in a later turn, and start no session for the item.
- Step 5: archiving keeps the local branch, as `orca worktree rm` does. `<repo path>` is the main checkout: `dirname "$(git -C <any worktree> rev-parse --path-format=absolute --git-common-dir)"`.

In "Closing the hub", step 1 checks `list_sessions` and `git worktree list` in place of the Orca lists, and that the session of every `workers` row with no `path` that is not `done` is archived or gone (archive it as above; when it is not archived, tell the developer and do not set `closed`), and step 3 gives this session `hubOldTitle` back with `set_session_title` and marks it read, in place of the `orca worktree set` commands. Never archive the hub's own session.

## Resume

In SKILL.md, "Start or resume", in place of the `run-use`, `worker-list`, and `inbox` bullet:

1. `mcp__ccd_session_mgmt__get_session` with `self`. When its id differs from `hubSession`, this is a new hub session: set `hubSession` (workers write their messages into their own transcripts, so they need no new id), store this session's own title as `hubOldTitle`, and rename the session, as step 5 does ("In [start.md](start.md) step 5" above). Workers started by the old session stay nested under it in the sidebar.
2. `mcp__ccd_session_mgmt__list_sessions` with `linked: true` (empty in a new session: use the `session` ids in `workers`), `gh pr list --author @me --state open`, and `node <hub>/sync.cjs --wait --now`, which prints at once, as `--wait` does, every VERA message and every stop after `lastMsgAt` (nothing when none). Reconcile them as the Orca bullet says, then start the wait ("Waking the hub"). A `workers` row with a `session` and no `path` that is not `done` is a session that failed to start (a `done` one never started and is over): handle it as "Starting a worker" says, before you start anything.

After a compaction (SKILL.md, "After a compaction"), the inbox reconcile is step 2 alone; skip step 1. An id from `get_session` that is not `hubSession` means that another session resumed the hub: stop before anything else here ([handover.md](handover.md), "One hub session at a time"). First copy `sync.cjs` from this skill's `templates/` into the hub folder again: a plugin update may have left an older one there, which does not know `--wait`.

After every event, in place of `lastMsgId`, set `lastMsgAt` to the newest time among the `sync.cjs --wait` lines it printed, including a line that needs nothing ("Waking the hub"). Before you move it, run `node <hub>/sync.cjs --wait --now` and handle every line it prints that you have not handled, so a message or a stop that came meanwhile, from any worker, is not skipped. Never use the current time, which would mark those as handled.
