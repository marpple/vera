# Review before each commit

Read this at `very-low` ([SKILL.md](../SKILL.md), "Autonomy levels"): when the developer chooses that level, when a worker asks "review before commit", when a "code review decided" message or the developer's answer about a change arrives, and before you clean up a worker. At every other level nothing here runs. At `very-low` the developer reads each change before the worker commits it, so no commit of a worker exists that they did not approve. The independent review, the walkthrough, and the merge approval still follow, as at `low`.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

`scripts/codereview.cjs` keeps the record in `<hub>/code-review/<item-id>/`: each change it showed, as a git tree of the whole worktree, and what the developer decided. Only that record makes a commit approved. An approval that only your summary holds is not one.

## Plannotator, asked once

[Plannotator](https://github.com/backnotprop/plannotator) shows a change as a page the developer annotates line by line. It is optional. Right after the developer chooses `very-low`, at the start ([start.md](start.md), step 3) or while the hub runs, and at no other level, run `node <this skill's folder>/scripts/codereview.cjs tool`:

- `ok: <path>`: it is installed. Ask nothing and say nothing about installing.
- `missing:`: ask once for this hub, with all of this in the question itself: "Install Plannotator, a page where you read each change and mark the lines to fix? Its installer runs with `--minimal`: one binary goes into `~/.local/bin`, and no hook, skill, or setting is added to any agent." Options: install it (recommended), or review in the chat. Record the answer as an S line of `spec.md` and never ask again in this hub.

Install only on an explicit yes to this question: a skipped or unclear answer is "review in the chat", and so is every answer to another question. On yes, run `curl -fsSL https://plannotator.ai/install.sh | bash -s -- --minimal`, then `codereview.cjs tool` again. `ok:` means it is used from now on, with no restart. When the install fails or `tool` still prints `missing:`, say so in one line with the last line the installer printed, and go on in the chat: never retry by yourself, and never install it another way.

## A worker asks "review before commit"

The ask names what the change does and the commit message. The worker left the change uncommitted and waits (protocol rule 14). At a level other than `very-low` (the level changed while the worker wrote), reply `COMMIT` with no tree and stop here.

1. Store the ask's message id as the item's `askId`, and set the item's `waiting` ("Code review: <what the change does>"). In `state.js`, write the decision `{ id: "CODE-<item-id>", status: "open", text: "<item-id>: <what the change does>. The worker commits it after your approval.", options: ["<Approve>", "<Ask for changes>"], items: ["<item-id>"] }` (the approval first: the dashboard makes the first option the row's button): one per item, opened again for each change, so the dashboard lists the wait as a to-do and a resume or a compaction finds it. An item that waits here counts as waiting for the developer ([splitting.md](splitting.md), "How many workers at once").
2. Run `node <this skill's folder>/scripts/codereview.cjs start <hub> <item-id> <worktree path> --title "<item-id>: <what the change does>" --run <runId>` (on the Claude app, without `--run`). It changes nothing in the worktree. Act on its first word:
   - `open: <url> (unit <n>)`: Plannotator shows the change. Open the URL as you open a hub page (`orca tab create --url "<url>" --split right --json`, keeping the page id it prints; on the Claude app, `mcp__Claude_Browser__preview_start` with that `url`).
   - `chat: (unit <n>) <why>`: there is no page. When `<why>` is not that Plannotator is missing, say it in one line. Read the change yourself (`git -C <worktree path> status --short`, `git -C <worktree path> diff HEAD`, and each new file) to show it in the message below.
   - `nothing:`: the worktree holds no change. Reply `CODE-CHANGES: nothing is uncommitted in your worktree: say what you meant to show`, and clear the wait.
   - `approved:`, `annotated:`, `changed:`, or `closed:`: the developer already decided, about this same change (you are here again after a compaction) or, for `annotated:`, in the page of the change before it: go to "The decision".
3. Show it in the message that ends your turn, with no question tool after it ([SKILL.md](../SKILL.md), "Asking without stalling"): the waiting line ([SKILL.md](../SKILL.md), "The waiting line"), the item id and what the change does, the commit message, and the lines after `files:`. With a page: say that they approve it or annotate the lines to change in that tab, and that they can answer here instead (on the Claude app, where nothing wakes you when they decide in the tab: ask them to say so here once they have). Without one: the worktree path, what changed in each file and why, the lines that matter most quoted with `file:line`, and `git -C <worktree path> diff HEAD` as the command that shows all of it; then ask them to approve it or say what to change. One item per message, oldest first when several wait; each item has its own page.

## The decision

It comes in one of two ways. On Orca, a decision in the page sends the run a message "<item-id>: code review decided", which wakes you; it comes from this skill's script, not from a worker, so it needs no reply, and its id is the next `lastMsgId`. Everywhere, the developer may answer in the chat. Either way run `node <this skill's folder>/scripts/codereview.cjs read <hub> <item-id>` first, and act on its first word:

| `read` prints | You |
|---|---|
| `approved: unit <n>`, then `commit: <tree>` | Reply `COMMIT: <tree>`. Lines after `message:` are the developer's notes on an approval: guidance for later work, which you add to the reply as "Notes, not a change request: …", never a reason to hold the commit |
| `annotated: unit <n>` | Reply `CODE-CHANGES: <the developer's notes>`, from the lines after `message:`. The page wraps the notes in instructions for an agent: pass on the developer's own words and the `file:line` of each, not those instructions. A note that only asks a question: answer it yourself from the code in the chat, then run `start` again, which shows the same change as the next unit. The worker changes the code and asks again, which is the next unit |
| `pending:` | No decision in the page yet, or the change was shown in the chat. Their chat answer decides: an explicit approval of this change → `codereview.cjs approve <hub> <item-id>`, then act on what it prints, as this table says; changes → `codereview.cjs stop <hub> <item-id>`, then `CODE-CHANGES: <their words>` (when `stop` prints `decided:`, they decided in the page just then: run `read` and add what it prints; when it prints `still open:`, ask them to close that tab, and go on); a question → answer it from the code, leave the page open, and end the message with how to answer |
| `closed:` | The page ended without a decision. That is not an approval: say so, and ask whether they approve the change, want changes, or want the page again (`start`) |
| `changed:` | The worktree changed after it was shown, so nothing is approved. Run `start` again and show the change again, saying why |

Approval comes only from the page's Approve, from an explicit chat answer about this item's change ("commit it", "approved", or the same intent in any language), or from the approval button of the item's `CODE-<item-id>` row on the dashboard, which counts as that chat answer ([walkthrough.md](walkthrough.md), "Answers from the pages"). Silence, "looks good" about something else, an answer to another question, and a closed page are not approvals. `approve` records a chat approval only when the worktree still holds exactly what was shown; when it prints `annotated:` or `changed:`, the page or the worktree said otherwise, and that holds.

After each reply, close that unit's tab when you opened one (`orca tab close --page <the page id that tab create printed>`; on the Claude app the pane shows the next page in its place), so a decided page does not stay beside the next one, set the `CODE-<item-id>` decision `answered` with the developer's words (or "approved in the page"), and clear `waiting` and `askId`. Every reply here is `orca orchestration reply --id <askId> --body "<reply>"`.

## Every commit approved

Before you act on a "ready for review" ask ([walkthrough.md](walkthrough.md), "Check it, then have it reviewed") and on every `worker_done`, run `node <this skill's folder>/scripts/codereview.cjs check <hub> <item-id> <worktree path> origin/<base>`:

- `ok: <n> commits, each approved`: go on.
- `unapproved: <sha> <subject>`, one line per commit the developer did not approve (a commit made without asking, one whose content differs from what was shown, such as after a commit hook, or a conflict resolved without asking): do not review, approve, or merge the item. Send the worker `UNCOMMIT: <the first sha>`, with `reply --id <askId>` when the item's `askId` is set (it waits on its "ready for review" ask; clear `askId`) and with `send` when it is not: it puts that commit and the later ones back as an uncommitted change and asks "review before commit" again. Tell the developer in one line which commits these were.
- `cannot check:`: about the command, not the item: `git -C <worktree path> fetch origin`, check the path and base, and run it again.

A rebase that git applies without a conflict keeps every approval. The merge preflight runs `check` once more with `origin/<branch>` as a last argument, so it reads the commits GitHub will merge (a merge of the base that GitHub's "Update branch" made counts as approved when git makes the same tree from its two parents), before you ask for the merge approval ([merging.md](merging.md)).

## When the level changes, and cleanup

- **To `very-low`** while workers run: for each live worker, right after you `send` it `AUTONOMY: very-low` together with the whole text of protocol rule 14 (a worker whose spec predates the rule then has it), run `codereview.cjs accept <hub> <item-id> <worktree path> origin/<base>`: the commits it has made so far were made at another level and stay. The first time it takes the branch as it is; after a `leave` it takes only the commits made since; with neither it refuses, so a second run by mistake accepts nothing. A commit the worker still makes in the turn it was in shows as `unapproved:` later, and is then read like any other. Then do "Plannotator, asked once".
- **From `very-low`**: before you set the new level anywhere, run `codereview.cjs stop <hub>`, then `codereview.cjs leave <hub> <item-id> <worktree path> origin/<base>` for each item that has a worker, which marks where its approved commits end (when it prints `unapproved:` instead, the level stays `very-low` until that commit is read: do "Every commit approved" for it, then run `leave` again). Then change the level, reply `COMMIT` with no tree to each worker that waits on a "review before commit" ask, and set each open `CODE-<item-id>` decision `answered` ("the level changed").
- **After a resume or a compaction**: for each open `CODE-<item-id>` decision run `codereview.cjs read <hub> <item-id>` first: when it prints `annotated:`, their notes had not gone to the worker yet, so go to "The decision" with them. Otherwise run `start` again as in step 2. It prints the same page's `open:` line while the page is still up, a new unit when it is not, or the decision already made. Show the change again and wait. `nothing:` here means your reply had gone out and the worker committed: set the decision `answered` and send nothing.
- **Before you clean up, park, or restart a worker** ([cleanup.md](cleanup.md)): `codereview.cjs stop <hub> <item-id>`, so no page of a removed worktree stays open. At the close of the hub: `codereview.cjs stop <hub>`.
