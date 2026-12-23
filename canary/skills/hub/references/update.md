# Answering an update notice

Read this when `latest.cjs` prints an `update:` line, at a new hub's start or at a resume ([SKILL.md](../SKILL.md), "A newer Vera"). The line names a newer version of this skill and the commands that update this install. It never blocks the hub.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Asking

When `needs` in `state.js` already holds an `update:` entry, replace it with this line and go on without asking. Otherwise relay the line in the developer's language and ask whether to update now, and run the commands only on their yes. On Claude Code and the Claude app, then run `claude plugin list --json` and repeat the update with `--scope <scope>` for each `vera-canary@mco` entry still at the old version.

## After the update

A session loads the new copy only after `/reload-plugins` (Claude Code and the Claude app) or when it starts, and you must not go on with this skill's old text beside the new scripts. So once the commands succeed, ask the developer to run `/reload-plugins` and invoke this skill again as this session was invoked, and end your turn; in another agent, a hub that has a `state.js` moves to a new session as [handover.md](handover.md), "Moving a running hub", says, and otherwise the developer invokes the skill in a new session. In Codex, tell them too that the new session asks them to trust Vera's compaction hook again (`/hooks`), and does not run it until they do.

An invocation after an update keeps this session's place in [handover.md](handover.md), "Who hands over". Invoked again, the hub starts or resumes on the new copy, and a resume carries it across the change (the templates, `protocolhash.cjs`).

## A no, or a failed update

On a no, or when the commands fail (relay what they printed), go on, and record the line in `needs` (`text` the `update:` line, `how` its commands; a new hub adds it when it builds `state.js`), so you do not ask again.
