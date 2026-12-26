# Answering an update notice

Read this when `latest.cjs` prints an `update:` line, at a new hub's start or at a resume ([SKILL.md](../SKILL.md), "A newer Vera"), and when `sync.cjs --feedback` lists an answer of the kind `update` ("An update asked for on the dashboard" below). The line names a newer version of this skill and the commands that update this install. It never blocks the hub.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Asking

When `needs` in `state.js` already holds an `update:` entry, replace it with this line and go on without asking. Otherwise relay the line in the developer's language and ask whether to update now, and run the commands only on their yes. On Claude Code and the Claude app, then run `claude plugin list --json` and repeat the update with `--scope <scope>` for each `vera-canary@mco` entry still at the old version.

## After the update

A session loads the new copy only after `/reload-plugins` (Claude Code and the Claude app) or when it starts, and you must not go on with this skill's old text beside the new scripts. So once the commands succeed, ask the developer to run `/reload-plugins` and invoke this skill again as this session was invoked, and end your turn; in another agent, a hub that has a `state.js` moves to a new session as [handover.md](handover.md), "Moving a running hub", says, and otherwise the developer invokes the skill in a new session. In Codex, tell them too that the new session asks them to trust Vera's compaction hook again (`/hooks`), and does not run it until they do.

An invocation after an update keeps this session's place in [handover.md](handover.md), "Who hands over". Invoked again, the hub starts or resumes on the new copy, and a resume carries it across the change (the templates, `protocolhash.cjs`).

## A no, or a failed update

On a no, or when the commands fail (relay what they printed), go on, and record the line in `needs` (`text` the `update:` line, `how` its commands; a new hub adds it when it builds `state.js`), so you do not ask again.

## An update asked for on the dashboard

A hub that runs for days hears of no release at its start. So a sync that holds its own version asks the repository once an hour, and the dashboard shows a newer version beside its own, with one button. A copy of `sync.cjs` whose `OWN_VERSION` is empty never asks, and its dashboard shows no such button: there the developer hears of a release at a hub's start alone. The click reaches you as an answer of the kind `update` ([walkthrough.md](walkthrough.md), "Answers from the pages"), whose `ref` is that version. It is the developer's yes to the question of "Asking", and their request to move this hub to a new session: ask neither again. When they ask for the update in the chat of a running hub, do the same.

An update can take this skill's folder away while you still run from it: Codex removes the old copy at once. So read this part to its end before step 1, and do the steps in order. What needs the folder comes before the commands, and nothing after them does.

For a page answer, keep its exact id and version. Check the installed version first, including after interruption. If it already covers the request, skip installation. If `--feedback` shows `installedAt`, never install or launch again: check the existing attempt (step 5), or finish as the receiving session below. A chat request for the same version joins that attempt, and so does a page answer for a version you already launched a session for: record it with `--update-installed <id>` and launch nothing. A different release needs its own approval.

1. **Before the commands.**
   - Read [handover.md](handover.md), "Moving a running hub" and "Launching the session" (on the Claude app, "Handing the hub over" in [claude-app.md](claude-app.md)): step 4 follows them, and you may not be able to read them then.
   - Finish what you are in the middle of: handle the events that wait, let a review that runs in this session return, and end a merge or a deploy step you began. Start no new worker and no new merge.
   - Bring `state.js` and `spec.md` up to date as "Moving a running hub" says, with a log line that says the update was asked for on the page, and check `state.js`. It is your last edit of it before the move.
   - Run `node <this skill's folder>/scripts/findhub.cjs <root>/_hub-canary/` and keep its `open:` lines other than this hub's for step 4.
   - Run `latest.cjs` and keep its `update:` line.
2. **Update.** Run the commands of that line, with the `--scope` repeat of "Asking", only for the requested version. When the line is missing or names another version, run `latest.cjs` once more. If it still does, close the request with `node <hub>/sync.cjs --update-failed <id>`, say why, and go on as the hub: the page offers what the sync reads next. Verify the installed version with the client's plugin list or the installed skill's `VERSION`. A command exit alone proves neither installation nor takeover.
3. **When the commands fail.** Relay the error. Only for a confirmed failed install with the old copy intact, close that page request with `--update-failed <id>` as in step 2 and continue. If the result is uncertain, pause and verify before retrying.
4. **Move.** For a verified install record `node <hub>/sync.cjs --update-installed <id>` for that page answer before launch. Keep it open. Never run `--answered` in the outgoing session. Launch once as in "Moving a running hub". Check ownership as below. Tell the developer which version is installed and which other hubs from step 1 still need to move.
5. **When the launch fails.** A launch receipt is not takeover. Poll `orca orchestration run-current --json` here every five seconds for up to two minutes. The same `runId` means no transfer yet. Inspect the launched terminal with `orca terminal read --terminal <handle> --screen`, or ask what the new tab shows. A failed or unreadable check leaves ownership unknown. On loss or uncertainty stop all hub actions, including writes, launches and `run-use`. Never reclaim the Run. On the Claude app check the change of `hubSession` instead.

If the old session still owns the Run, report installation and unconfirmed takeover separately, and go on as the hub while this skill's folder is there. With the old skill gone, pause all hub work, a "hub: overdue" wake included. A shell that exited (for example `session_pointer_unusable`, `stale-dead`) needs a working terminal. For `Hooks need review`, sign-in or permissions, have the developer inspect the existing tab and decide themselves (`/hooks` in Codex). Never approve or bypass trust. Only after confirming the failed attempt cannot resume and rechecking ownership, give the exact invocation with slug from "Launching the session" for one fresh session in the same workspace. Do not reinstall.

When the developer gives the move up in the chat, check again that you own the Run, close the request with `node <hub>/sync.cjs --update-withdrawn <id>`, and say that the hub stays on the copy it runs.

**An older `sync.cjs` in the hub folder.** Before any `--update-` command, run `grep -c -- --update-installed <hub>/sync.cjs`. At 0 that copy knows none of them and would take one for a start of its loop: leave out `--update-installed`, and close a failed or withdrawn request with `--answered <id>`.

**Receiving session.** Follow Resume, preserving approvals and `state.js`. For a pending installation, verify `run-current` here returns the saved `runId` after `run-use` (on the Claude app verify your own `hubSession`). Only this owner may run `node <hub>/sync.cjs --answered <id>` for the installed request. Never launch again for it. A request without `installedAt` may already be set aside by the copied `sync.cjs`: that proves no takeover. When `--answered` refuses because your own copy is older than the request, say so, and let the developer choose between another try and giving the move up. Check the copied `dashboard.html` and fresh `live.js`: a `syncVersion` that is missing or older than the copied `sync.cjs` means the old sync still runs, so run `node <hub>/sync.cjs --stop`, then `--start`. Then reload matching tabs as in [dashboard.md](dashboard.md), "A page left open". Verify the visible version in the actual tab or ask the developer to check it. Report an unverified or stale page separately even after takeover. A file copy or reload receipt cannot prove the visible version.

**When this skill's folder is gone before step 1.** Check the installed sibling copy and its version. Read [handover.md](handover.md) there, use its scripts for preparation and skip installation if it covers the request. If unavailable, pause and report the missing copy.

**On the Claude app** a click starts no turn of the developer's ([claude-app.md](claude-app.md), "Which turns can start a worker"). Record installation as in step 4, keep the answer open and record in `needs` that the move waits for "move the hub" in chat. Only that developer turn clears the entry and launches once. Until then go on as the hub while this skill's folder is there. A request made directly in chat already has that turn.
