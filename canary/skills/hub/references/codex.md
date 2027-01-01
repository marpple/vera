# Running the hub in Codex

Read this first when the hub's own session is a Codex session, and again after every compaction ([SKILL.md](../SKILL.md), "Runtime"). Every rule, step, and check of the skill holds in Codex. This file only says which of your tools does a step, where that tool behaves differently from Claude Code's. A Codex worker does not need it: it follows its spec, and the rules it runs under are in [allow-list.md](allow-list.md).

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Commands

- A command that runs longer than one call of your command tool waits (30 s) is not stopped: the call returns a session id, and the command runs on. Read that session with empty input until it gives an exit code, waiting at most 60 s in each read so that Orca mail reaches you between two of them, and do not end your turn before that. So pass every time limit as this skill writes it, `checkswait.cjs`'s included ([merging.md](merging.md)).
- Never run a command that waits for the developer, such as a loop that watches for their decision in a page. A wait for the developer is the end of your turn: only that notifies them, and their decision, their click, or their message starts your next turn.
- A process that a command leaves behind with `&` or `nohup` ends with that command. Start nothing that way. `sync.cjs --start` and the scripts that open a page put their process in a session of its own, so those live on.

## The terminal's handle

Orca knows this hub by the `ORCA_TERMINAL_HANDLE` of its terminal. Some Codex settings keep it from the commands you run, and every `orca orchestration` command then fails with `no_active_sender_terminal`, though the session runs in an Orca terminal.

- `preflight.cjs` finds this and says so in a `missing:` line. When the line gives an `export`, do not relay it: start every command of this hub with that export, the preflight's next run included. That holds for the scripts of this skill, `sync.cjs --start`, and the reviewer's Orca command below too. After a compaction or a resume, run the preflight again in the repo's folder: it gives the line back, and it says so when the session now runs in another terminal than the export names.
- Take the handle from that line alone, never from a terminal list or another process: with another terminal's handle you would take that terminal's mail.
- When the line asks to start Codex again instead, stop and give the developer that command.

## The sandbox

Codex runs a command in its sandbox unless the session's settings or the developer let it run outside, and in there neither Orca nor GitHub answers, and the hub folder may be read-only.

- When a `missing:` line of `preflight.cjs` says that it ran inside the sandbox, do not relay it. Run the script again outside the sandbox, with your command tool's own way to ask for that; the developer may have to approve it.
- From then on, run every command that reaches Orca, GitHub, or the hub folder the same way, `sync.cjs --start` above all: a process started inside the sandbox stays inside, and its dashboard gets no live data.
- When the request is refused, stop and tell the developer what the hub needs: a session that may run `orca`, `gh`, and `git` outside the sandbox and write to the hub folder. Never change their sandbox or approval settings yourself.

## Questions

Where the skill says AskUserQuestion, ask with Codex's own prompt, `request_user_input`: the developer moves through the options with the arrow keys and picks one, or types an answer, and your turn waits for it. `request_user_input_async` is another tool: it only prints the question and returns at once, so do not ask with it.

Your tool list may not show the prompt. Look for it once in each session, in `exec` (without `exec`, with your tool search):

```js
text(ALL_TOOLS.filter(t => t.name.endsWith("request_user_input")).map(t => t.name + ": " + t.description.slice(0, 200)));
```

**Its description names Default mode**: use it wherever the skill asks with AskUserQuestion, one question in each call, and the next one only after the answer. At the start that means whether a small feature needs a hub at all, then the four subjects of [start.md](start.md), step 3, in their order, each question in a prompt of its own whose `question` opens with the subject and its place.

```js
// @exec: {"yield_time_ms": 3600000}
const r = await tools.message_user__request_user_input({ questions: [{ id: "autonomy", header: "Autonomy", question: "<the question>", options: [{ label: "<option>", description: "<what it leads to>" }] }] });
text(r);
```

- Keep the first line: it holds the call open until the answer. Without it `exec` returns after 30 s with a cell id while the prompt still stands: `wait` on that cell, and never ask again beside it.
- `question` may hold several lines, so what the developer needs for the answer goes there. `header` is at most 12 characters, and every option has a description. Four options work, although the tool asks for two or three, and the options keep the order this skill gives them, the level question's too. Add no "Other": the prompt adds "None of the above" with room for a note.
- `r` is a string that holds JSON, not an object. Print it whole: `r.answers` is `undefined`, and an answer read that way is lost, so the developer would be asked twice.
- The answer is the option's label. A `user_note:` beside it holds the developer's own words, and they decide. "None of the above" without a note is an unclear answer.
- Outside Plan mode the prompt closes by itself when the developer does not touch it for two minutes, and returns `{"answers":{}}`. They were away: that is no answer, and no skipped one either, so no default of this skill applies to it, `low` for the level included. Codex tells you to go on with your best judgment then. Do not: record nothing and take no step that needs the answer. A second prompt would close the same way, so ask that question in the message that ends your turn, with its options and your recommendation, and go on when they answer there. The next question is a prompt again.
- An interrupted prompt (`aborted by user`) is no answer. The question is still open: ask it again in the next turn the developer starts, not in one that worker mail starts.
- Codex tells you to assume rather than ask, and to ask for a required answer in plain text. The developer invoked this skill to be asked these questions, so ask them in the prompt.

**Its description names Plan mode alone**, or there is no such tool: the setting that allows it outside Plan mode is off. Never switch the session to Plan mode for it. Before your first question, ask in the message that ends your turn, once for this hub: "Turn on questions you pick an answer from? It runs `codex features enable default_mode_request_user_input`, one line in your Codex settings, which Codex calls a feature under development." Options: turn it on (recommended), or go on in the chat.

- Only on an explicit yes, run that command. Then ask the developer to leave this session, run `codex resume --last` in the same folder, which keeps this conversation and has the prompt, and invoke this skill again there.
- Otherwise record the answer as an S line of `spec.md`, once there is one, do not ask about it again in this hub, and ask each question as one numbered list with options and a recommendation, one question in each message, as the message that ends your turn.

## The reviewer

The default reviewer ([review.md](review.md), "Who") is a subagent you start with `spawn_agent`:

| Field | Value |
|---|---|
| `fork_turns` | `"none"`, always. The default, `all`, gives the reviewer this whole conversation, and one that has read your plan and your view of the code is not a fresh reviewer. With `all` the tool also refuses the next two fields |
| `model`, `reasoning_effort` | your choice by [worker-model.md](worker-model.md), "The reviewer", among the models `codex debug models` lists. The tool says to set a model only when the user asks for one: this skill, which the developer invoked, asks for both |
| `task_name` | `review_<id>_r<n>` in lowercase, such as `review_n1_r2` |
| `message` | the brief of [review.md](review.md), its slots filled, with the line below added at its end (with the export of "The terminal's handle" in front of its command, when this hub needs it) |

```text
Right before you give that answer, whether or not you could write the file, run this one Orca command and no other: `orca orchestration send --to run:<runId> --type question --subject "<id>: review done" --body "The hub's own reviewer sent this, not a worker: it needs no reply. Its answer follows."`
```

**Hearing the verdict.** A subagent that ends does not wake you once your turn has ended: its answer only stands at the start of your next turn, whatever starts that turn. The Orca command in the brief is what wakes you. Its message comes from your reviewer, not from a worker: send no reply, and take its id as the next `lastMsgId`. It comes a moment before the answer, so when the answer is not in your conversation yet, call `wait_agent` first. Then go on as [review.md](review.md), "After the verdict", says.

**When only the review can wake you.** With nothing pending and nothing the developer has to do, do not end your turn while a reviewer runs: call `wait_agent` with `timeout_ms: 3600000`. It returns when the reviewer ends, one that failed included, and sooner when Orca mail or a message of the developer's comes: handle that, then wait again. When the developer has something to do, end your turn with the waiting line instead, because the end of a turn is what notifies them.

**A reviewer that is gone.** Each time you wake, an item in `review` whose reviewer `list_agents` no longer shows as running, with no `reviews/<id>-r<reviewRound>.md` and no answer of its own in your conversation, starts that round again (same `reviewRound`).

Codex runs only a few agents at once, you included. When it refuses another reviewer, start that review once one ends.

## After a compaction, or in a session opened again

This plugin brings no hook to Codex, so nothing reminds you there. After every compaction do the steps of "After a compaction" ([SKILL.md](../SKILL.md)) by yourself, before anything else. After this session was opened again do those of "A new terminal" ([handover.md](handover.md)) the same way. Where another file says that the plugin's hook tells you something, it means Claude Code.

A session that stops at `Hooks need review` all the same asks about a hook that is not this plugin's, such as one of another Vera plugin in the same Codex: leave it to the developer.
