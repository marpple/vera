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

A hub that runs for days hears of no release at its start. So the sync asks the repository once an hour, and the dashboard shows a newer version beside its own, with one button. The click reaches you as an answer of the kind `update` ([walkthrough.md](walkthrough.md), "Answers from the pages"), whose `ref` is that version. It is the developer's yes to the question of "Asking", and their request to move this hub to a new session: ask neither again. When they ask for the update in the chat of a running hub, do the same.

An update can take this skill's folder away while you still run from it: Codex removes the old copy at once. So read this part to its end before step 1, and do the steps in order. What needs the folder comes before the commands, and nothing after them does.

1. **Before the commands.**
   - Read [handover.md](handover.md), "Moving a running hub" and "Launching the session" (on the Claude app, "Handing the hub over" in [claude-app.md](claude-app.md)): step 4 follows them, and you may not be able to read them then.
   - Finish what you are in the middle of: handle the events that wait, let a review that runs in this session return, and end a merge or a deploy step you began. Start no new worker and no new merge.
   - Bring `state.js` and `spec.md` up to date as "Moving a running hub" says, with a log line that says the update was asked for on the page, and check `state.js`. It is your last edit of it before the move.
   - Run `node <this skill's folder>/scripts/findhub.cjs <root>/_hub-canary/` and keep its `open:` lines other than this hub's for step 4.
   - Run `latest.cjs` and keep its `update:` line.
2. **Update.** Run the commands of that line, with the `--scope` repeat of "Asking". When `latest.cjs` printed nothing, the lookup failed or this copy is not behind: mark the answers as step 4 does, say so, and go on as the hub.
3. **When the commands fail.** Mark the answers as step 4 does, relay what they printed, and go on as the hub with the copy you have. Record nothing in `needs`: the button stays on the page.
4. **Move.** Mark every `update` answer that `node <hub>/sync.cjs --feedback` lists (`node <hub>/sync.cjs --answered <id>...`): a second press for a still newer version leaves a second one, and both commands run from the hub folder. Then launch the new session and check that it took the hub, as "Moving a running hub" says, in every agent. It loads the new copy as it starts, so nobody runs `/reload-plugins`, and its resume copies the templates, starts the new sync, and reloads the page. Tell the developer in two or three sentences where the hub runs now. In Codex, tell them that the new session asks them to trust Vera's compaction hook again (`/hooks`). For each open hub that step 1 listed, tell them that it still runs the old copy and has the same button on its own dashboard.
5. **When the launch fails.** You are still the hub. Give the developer the line to type, as "Launching the session" says. When this skill's folder is gone by then, say that too, and handle no event until a new session took the hub: the scripts you would run are gone with it.

**When this skill's folder is gone before step 1.** Another session updated this install while you ran: the new copy is in a folder beside where yours was, named by its version. Read [handover.md](handover.md) there and run the scripts of step 1 from there, leave out `latest.cjs` and step 2, and go to step 4. When you find no such folder, do step 1 from what you know, and say so.

**On the Claude app** a click starts no turn of the developer's, and the app starts a session only in one ([claude-app.md](claude-app.md), "Which turns can start a worker"). So the move waits for them. After step 2, mark the answers as step 4 does, record in `needs` that version `<ref>` is installed and that the hub moves once they say "move the hub" in its chat, and tell them so. That turn takes the entry out and does the rest of step 4. Until then go on as the hub while this skill's folder is there, and as step 5 says once it is gone. An `update` answer that comes while `needs` holds the entry runs no command: mark it and say the same again. When they asked for the update in the chat, that turn is theirs: do step 4 in it.
