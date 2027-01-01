# Approvals in Plannotator

Read this before you first ask the developer to approve something, on a resume too, and again whenever you show an approval or an answer to one arrives while they chose Plannotator. An approval is the scope and the stages of a project over 12 PRs, the spec, the work plan, a change before its commit (`very-low`), a walkthrough, or a merge. The autonomy level decides which of them the developer is asked for ([SKILL.md](../SKILL.md), "Autonomy levels"); this file only decides where they are shown.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Where, asked once

[Plannotator](https://github.com/backnotprop/plannotator) shows a text or a change as a page the developer approves or annotates line by line. It is optional. `approvals` in `state.js` holds the developer's choice: `"plannotator"` or `"chat"`; any other value, or no such field, means they have not been asked. Before there is a `state.js`, the answer is an S line of `spec.md`.

When they have not been asked, run `node <this skill's folder>/scripts/codereview.cjs tool`:

- `ok:`: Plannotator is on this machine. Ask, once for this hub: "Plannotator is installed here. Open everything that needs your approval in it?" Options: "Always in Plannotator" (recommended): "The spec, the work plan, each walkthrough, and each merge open as a page you approve or annotate." "In the chat": "You read and answer each of them here." In a new hub it is the first question of the subject "What is built", in a call of its own before the one about the spec, since its answer decides how the spec is shown ([start.md](start.md), step 3). For a project over 12 PRs it comes before the stages, with "The scope and the stages" in place of "The spec" ([staging.md](staging.md), "Showing the stages"). A hub that was started before this question existed asks it right before the next approval.
- `missing:`: do not ask this question. Show every approval in the chat, leave the field `""`, and offer the install as below.

Record the answer, in `spec.md` at the start (for the first stage of a project, in the project file, once the stages are confirmed) and in `state.js` once it exists. A skipped or unclear answer is `"chat"`. The developer changes it at any time by saying so ("show approvals in the chat"): set the field, end an open page with `approval.cjs stop <hub>`, and show in the chat what waited there (a change before its commit: `codereview.cjs start` again, with `--chat`, which ends its page).

## When it is not installed

Offer the install once for each hub, at every level but `high`, where nobody waits for an approval that could open as a page. In a new hub ask right after the developer chose the level ([start.md](start.md), step 3); in a hub that was never asked, one whose level comes down from `high` for one, right before the next approval. First run `codereview.cjs tool` again:

- `ok:`: ask nothing about installing.
- `missing:`: ask, with all of this in the question itself: "Install Plannotator, a page where you approve or mark the lines to change? <What they approve at this level> would open there. Its installer runs with `--minimal`: one binary goes into `~/.local/bin`, and no hook, skill, or setting is added to any agent." Options: install it (recommended), or answer in the chat. What they approve is, at `very-low`, the work plan, each change before its commit, each walkthrough, and each merge; at `low`, the work plan, each walkthrough, and each merge; at `medium`, each merge. Record the answer as an S line of `spec.md` and never ask again in this hub, whatever its level becomes.

Install only on an explicit yes to this question: a skipped or unclear answer is "answer in the chat", and so is every answer to another question. On yes, run `curl -fsSL https://plannotator.ai/install.sh | bash -s -- --minimal`, then `codereview.cjs tool` again. `ok:` means it is used from now on, with no restart: record the choice `"plannotator"` as above, so nobody asks again. When the install fails or `tool` still prints `missing:`, say so in one line with the last line the installer printed, and go on in the chat: never retry by yourself, and never install it another way.

## What opens where

| Approval | With `"plannotator"` | With `"chat"` |
|---|---|---|
| Scope and stages of a project | `approval.cjs`, key `STAGES` ([staging.md](staging.md), "The stages in Plannotator") | the message of [staging.md](staging.md), "Showing the stages" |
| Spec | `specreview.cjs` ([start.md](start.md), step 3) | the question about its summary; do not run `specreview.cjs` |
| Change before its commit | `codereview.cjs start` ([code-review.md](code-review.md)) | the same command with `--chat` |
| Work plan | `approval.cjs`, key `PLAN` | the message of [start.md](start.md), "The work plan" |
| Walkthrough | `approval.cjs`, key `WALK-<item-id>-w<n>` | the message of [walkthrough.md](walkthrough.md), "Show it to the developer" |
| Merge | `approval.cjs`, key `MERGE-<item-id>-<head>`, or `MERGE-ALL-<head>-<head>` for one message that lists several items | the message of [merging.md](merging.md), "Preflight before asking for approval" |

The key names the walkthrough round, or the first 7 characters of each head the message is about, so what they decided about an earlier round or head never answers a later one.

These stay out of the page at every choice, because Approve cannot answer them: a product decision or any other question with options, a merge while a required step is not done or a constraint line is `unknown`, a bypass with `--admin`, a stop-list hit, and a worker's permission prompt.

## Showing one

1. Write `<hub>/approvals/<key>.md` in the developer's language: a heading that names the item and what is asked, then everything the chat message of that approval holds by its own file, in that order, and as the last line what Approve does ("Approve opens the PR of N1." "Approve merges N1 and N2 into `main`, and the production deploy starts."). Links are absolute, the walkthrough page's included. For a merge, name the head the preflight passed for each item.
2. Run `node <this skill's folder>/scripts/approval.cjs start <hub> <key> --title "<the heading>" --run <runId>` (on the Claude app, without `--run`), and act on its first word:
   - `open: <url> (round <n>)`: open the URL in front (`orca tab create --url "<url>" --split right --focus --json`, keeping the page id it prints; on the Claude app, `mcp__Claude_Browser__preview_start` with that `url`). Without `--focus`, Orca opens a tab behind the visible one, and the developer misses that something waits for them. When you opened this page before, bring its tab to the front in place of a second one: `orca tab switch --page <page id> --focus`.
   - `decided:`: they decided already (you are here again after a compaction): go to "The decision".
   - `skipped:` or `failed:`: show it in the chat as with `"chat"`. After `failed:`, say in one line that the page did not open and why; when the line says to run it again outside the sandbox, or to have a page closed, do that first.
3. End your turn at once, with nothing running that watches for the decision, with a short message and no question tool: the waiting line ([SKILL.md](../SKILL.md), "The waiting line"), what the page asks, and that they approve or annotate it in that tab or answer here instead (on the Claude app, where nothing wakes you when they decide in the tab: ask them to say so here once they have). One approval at a time, oldest first.

What `state.js` holds while an approval waits (the open `PLAN`, an item in `walk` or `ready`) is the same with a page and without one.

## The decision

On Orca, a decision in the page, or a page the developer closed, sends the run a message "<item-id>: approval decided (<key>)", which wakes you. It comes from this skill's script, not from a worker, so it needs no reply, and its id is the next `lastMsgId`. Everywhere, the developer may answer in the chat. Either way do the check of [SKILL.md](../SKILL.md), "When the answer comes", then run `node <this skill's folder>/scripts/approval.cjs read <hub> <key>`.

**A chat message beats Approve.** When the developer also wrote in the chat about this approval, that they object to it, want something changed, or want to wait, it is not approved, whatever the page says, before or after Approve: do what they wrote. Only a message you had already acted on when they approved, such as "wait, still reading", no longer counts. Notes from the page and from the chat both count. When `read` printed a decision that the chat overrides, first undo in `state.js` what the decision had set ([dashboard.md](dashboard.md), "When an answer arrives", the row for an answer taken back), then run `approval.cjs void <hub> <key>`: it sets the decision aside. Without it, `read` gives the same `approved` again after a compaction, when their "hold it until tomorrow" is out of your context. A page with no decision yet stays open while they ask to wait: they may be writing notes in it. Log what they said, and run `start` again when they are ready; log that too, since a resume reads from the last line whether it is taken back. A change before its commit has `codereview.cjs void <hub> <item-id>` for this ([code-review.md](code-review.md), "Taken back in the chat"). The spec has no such command: write the hold into an S line of `spec.md`, and follow it over what `read` prints. Otherwise act on the `decision:` line. What it decides goes into `state.js` first, and only then to a worker or into a merge ([dashboard.md](dashboard.md), "When an answer arrives"):

| `decision:` | You |
|---|---|
| `approved` | An explicit approval of exactly what the page showed, and of nothing else. Do what the approval's own file says for an approval. Lines after `feedback:` are a comment on it: read them as [merging.md](merging.md), "Approval", says, for every kind of approval, so a change they want now is not an approval |
| `annotated` | Not an approval. A note that asks a question: answer it as the approval's own file says, then show the approval again. A note that asks for a change, or to park or drop the item: that file's step for it. Pass on the developer's own words and the place each note marks |
| `changed` | They approved, but the file is not the text the page opened with, so nothing is approved. The line names the copy of that text: compare the two. What you rewrote: run `start` again and say why. What the developer edited in the page: a change they ask for, as below. Lines after `feedback:` count as notes |
| `pending` | The page is still open. A chat answer that approves or asks for a change decides: run `approval.cjs stop <hub> <key>`, then act on that answer (when `stop` prints `decided:`, they decided in the page just then: run `read`, and weigh the two as above). A question: answer it and leave the page open |
| `dismissed` or `none` | There is no answer to this text: the page ended without one, or you read its decision before and wrote the text new since, or you set it aside with `void`. That is not an approval. After `void`, do what they said in the chat (your log line holds it), with the lines after `feedback:`, which they wrote in the page: a hold lasts until they lift it, and lifting it is no answer to this approval ([walkthrough.md](walkthrough.md), "A lifted hold"). A chat answer about this approval decides; without one, ask whether they approve it here or want the page again (`start`) |

The developer can also edit the text in the page. The notes then hold a diff that says it is already applied: it is, but only to `approvals/<key>.md`, never to the plan, the code, or the PR. Take it as a change they ask for, do that file's step for a change, and write `approvals/<key>.md` new before the next `start`.

Close the page's tab after a decision (`orca tab close --page <the page id>`). Approving in the page changes no check: the changed-lines hash, the merge preflight, and `--match-head-commit` hold as they do for a chat approval.

Every page of Plannotator, the spec's and a code review's too, ends by itself once its hub is closed, its folder is gone, or its session is lost ([handover.md](handover.md), "A lost hub"), and never for its age. A decision that came before is kept.

After a resume or a compaction, run `read` for each approval that still waits. Where it says "set aside", follow the hold in your log and open nothing. Where it still says `approved` but the item has a `hold`, or `PLAN` is `open` and the last log line about it says that they took it back, you were cut off before `void`: run it now, then the same. Otherwise run `start` again: it prints the same page's `open:` line while the page is up, and opens the next round when it is not. End a page once nothing waits for it: `approval.cjs stop <hub>` at the close of the hub and when a new autonomy level no longer asks for what is open, and `approval.cjs stop <hub> <item-id>` when an item is parked or dropped or its approval was settled in the chat. With an item id it also ends an open `MERGE-ALL` page, which may list that item: show that one again without it.

An item whose `reply` starts with `CHANGES` waits for no approval any more, so the paragraph above does not find it. Run `read` for the approval it was sent back from, too: `WALK-<its walkthrough>` for an item that is `active`, and for one that is `pr` the `MERGE-<item-id>-<head>`, or the `MERGE-ALL-…` with that head. On `approved` or `pending`, run `void`. Then, whatever it printed, open nothing for this item and go on with the `reply` ([dashboard.md](dashboard.md), "Cut off between 2 and 3"). Notes after `feedback:` that the `reply` lacks go into it before you send it. After a `MERGE-ALL-…`, show the items that still wait again without this one.
