# Asking on the start page

Read this at step 3 of [start.md](start.md), and again after a compaction there. The developer answers the questions of that step on one page, and sends them all at once. What a question means, what you recommend and what a skipped one means stays in step 3: this file only says how the page asks it.

Some things stay in the terminal, since they come before the page: whether a hub is worth it, the stages of a project over 12 PRs, and a tool or a sign-in that is missing.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## Where the start stands

Run `node <this skill's folder>/scripts/startsteps.cjs <hub>` whenever you come here: for the first time, after a compaction, and in a session that goes on with a start that was cut off. It reads the hub folder and changes nothing. Go by its first word, not by what you remember:

| It prints | You |
|---|---|
| `write:` | Do "Write the questions" |
| `open:` | Do "Open the page and wait". When the facts it names are more than an hour old, do "Write the questions" first |
| `waits:` | The page takes answers. Do "Open the page and wait" from its step 1, which changes nothing that runs. Its step 2 makes the page this session's: the server ends some time after the session that ran it last |
| `take:` | Do "Take the answers" |
| `fix:` | Write each answer that it names once more, by "Ask in the terminal", step 3, and leave the old line as it is. Do nothing else before |
| `chat:` | Do "Ask in the terminal" from its step 2 |
| `settled:` | `spec.md` holds the answers. Ask none of them again. Do "Take the answers" from its step 3 |
| `prepared:` | Go on by [handover.md](handover.md), "A handover that was cut short" |
| `started:` | The hub runs: [SKILL.md](../SKILL.md), "Start or resume" |

## Write the questions

1. Read the facts anew: `node <this skill's folder>/scripts/startfacts.cjs <repo path> > <hub>/start-page.facts.json`, with `--gh-user <login>` where the hub uses another account.
2. Write `<hub>/start-page.own.json`. The head of `scripts/startserve.cjs` has its form. Leave out `facts` and the two questions about the workers: step 3 adds them. Ask in this order:

   | `id` | `group` | The question |
   |---|---|---|
   | `level` | `settings` | The autonomy level, with what step 3 recommends. The page itself says what workers and reviewers may delete with `rm` |
   | `defaults` | `settings` | The other defaults, each as a cell with its name and its value, without the worker agent. Add the cell "Where approvals are shown": Plannotator when `node <this skill's folder>/scripts/codereview.cjs tool` prints `ok:`, otherwise the chat. Options: start with these, or change some in their own words (`words: true`) |
   | `merge` | `settings` | What a merge does: each of the two lines as a cell, with the document it came from. Options: right, not right, or they do not know |
   | `deploy`, `deploy-2`, … | `settings` | Only for a later stage: one question for each deploy wait ([staging.md](staging.md), "Starting a stage") |
   | `built` | `made` | Whether the spec is right. `made` and `notMade` show its summary |
   | a name of your own | `yours` or `rest` | Each open question that the first items depend on: `yours` when the developer has to judge it, `rest` when your recommendation will do. The name never ends in a hyphen and a number: that says it is asked once more |

   What they answered in the conversation is not asked again. First write it into `spec.md` by "Ask in the terminal", step 3. Then put it under `settled`, with the same `id`, and leave out its question. `built` is asked all the same, except in stage 1 of a project, where they confirmed the spec with the stages.

   To ask a question once more on a new page, put a number behind its `id`: `built-2`, `merge-2`. It follows the same rules.
3. Run `node <this skill's folder>/scripts/startsteps.cjs <hub> --ask <hub>/start-page.own.json <hub>/start-page.facts.json <agent>`, where `<agent>` is the agent you run as, `claude` or `codex`. For each `problem:` line correct your file and run it again. When you cannot correct it, do "Ask in the terminal".

## What the last close handed over

Do this when this start took the document of a closed hub ([handover.md](handover.md), "Taking over from a closed hub"). The page shows it in a part of its own, which a script writes: you write no question for it, and no line of it in `spec.md`.

1. The hub folder of this start has to have that slug as its name, the one the document was taken with. The script finds the document by it, in a later session too.
2. File no issue before the page. An entry that asks for one stands there as decided and can be changed, and "File the issues" below says when it is filed. One that has its issue stands with its link.
3. Go on with "Write the questions". Below its first line, `--ask` prints one line `handed over:` for each hub. When a hub is missing there, see 1. When a `problem:` line says that a document cannot be read, say so, and ask how to go on.

The developer sees what was decided with its answer and can change it. Only what was put off or not answered is asked. Say in one or two sentences what you took over, and ask none of it in the chat.

**The lines that `--take` writes:**

- What they left as it was is a confirmed line of the spec. A line that says what it takes the place of holds the new answer. The folder of the closed hub stays as it is.
- A line with `open` is no yes, also where they chose to decide later. It is the Q line of that question. The `open` decision you make from it says the same: the last close left it open, and only the developer answers it, at High too.
- An answer that asks for an issue is no work of this hub: "File the issues" below.

**Before there is a hub.** Where the work makes no hub by itself, step 4 there asks in the chat. When it does become a hub, do "Write the questions", take each `id` from `start-page.json`, write the answers down by "Ask in the terminal", step 3, and run `--ask` again. The page then asks none of them.

**In the terminal.** `--chat` writes what was decided into `spec.md` and names each open one by its `id`, its hub and its number in the `handover.json` there. Ask those with their options, what the document recommends and why. Show what was decided in the summary of the spec, the issues to file among it by number and title, and say that each can still be changed. The issues are filed after they confirmed, by "File the issues". In `--note`, `answer` is the name of the option where they chose one.

**Right before you build the folder**, a stage looks for documents once more. When it took one, run `startsteps.cjs <hub> --take` again: it writes what was decided there, and `chat:` names what is open.

## File the issues

Only the session that builds the hub does this, once, after the plan is made and right before it builds the folder ([start.md](start.md), step 5); a stage looks for documents once more first, as above. A session that only prepares the hub and hands it over files none: the one that took it does.

1. Run `node <this skill's folder>/scripts/startsteps.cjs <hub>`. Each `file:` line under its first line names an issue that the developer decided on and that is still to be filed, by its `id`. Go by these lines and not by what you remember. Without one there is nothing to do here.
2. Where `their words` in a line ask for something else than an issue, ask the developer which of the two they mean before you file that one, and file the others. Write a change down by "Ask in the terminal", step 3.
3. Write `<hub>/start-page.issues.json` with your file tool: `[{ "id": "<id of the line>", "title": "<what is wrong>", "body": "<the text>" }]`. Write each in the PR language. What it says: [cleanup.md](cleanup.md), "Closing the hub", step 5. Write neither the slug nor a path of this computer into it; the place in the repo (`file:line`) stays. A line that says `filed as` needs no text.
4. Run `node <this skill's folder>/scripts/startsteps.cjs <hub> --file <hub>/start-page.issues.json`. It looks for each in the repo, files what is not there, and writes the link into the report of the closed hub and onto its page. Never file one yourself. For a `problem:` line nothing was filed: correct your file and run it again.
5. Give the developer the links. Say in one line what a `failed:` or a `not shown:` line says, and go on: it holds up nothing. "After the start" and the close of this hub try it again.

An issue that the developer takes back in the chat before it is filed is a change too: write it down the same way, at every step of the start and later.

## Open the page and wait

When a step here fails, do "Ask in the terminal".

1. Build it: `node <this skill's folder>/scripts/pages.cjs <hub> start-page`. `cannot build:` is a failure.
2. Start its server: `node <this skill's folder>/scripts/startserve.cjs <hub> --start`. Any exit code but 0 is a failure. In Codex run it outside the sandbox ([codex.md](codex.md), "The sandbox").
3. Look for it first: `orca tab list --worktree all --json`. Where a tab has this page as its `url`, a session before you may have opened it: load that one again with `orca reload --page <browserPageId>`, bring it to the front with `orca tab switch --page <browserPageId> --focus`, and open no second one. Otherwise open it in front: `orca tab create --url "file://<hub>/start-page.html" --split right --focus --json`. On the Claude app, open the address that step 2 printed with `mcp__Claude_Browser__preview_start`.
4. Say in one sentence that the start waits on that page, and that they can answer in the chat if they prefer. Ask nothing else, and hold no question open while the page waits.
5. Wait: `node <this skill's folder>/scripts/startserve.cjs <hub> --feedback --follow`. In Claude Code run it as a background command and end your turn: its end wakes you. In Codex run it in the foreground. When it ends, run `startsteps.cjs <hub> --take` as "Take the answers" says, whatever it printed. When that prints `open:`, no server runs any more: that is a failure.

**They write in the chat meanwhile.** When they answer one of the questions there, or would rather answer there, do "Ask in the terminal" before you record anything, so that no question has two answers. When they change what is made, ask for a new page, or made a worker agent ready, change `spec.md` where it needs it, then do "Write the questions" and "Open the page and wait" again. An answer to the old questions counts for nothing.

## Take the answers

1. Run `node <this skill's folder>/scripts/startsteps.cjs <hub> --take`. It writes each answer into `spec.md` as an S line and then marks the answer as handled. Never write those lines yourself, and never mark the answer with `--answered`.
2. Go by what it prints:
   - `stale:`: they answered questions that you changed since. Say so in one sentence, and wait again.
   - `chat:`: a question that the start waits for was left open. Ask it once more, by "Ask in the terminal" from its step 2. The level is never set without an answer of its own.
   - `problem:`: nothing was lost. Correct what it names and run it again.
   - `settled:`: go on with 3.
3. Read the S lines and do what they say. A `file:` line below `settled:` is an issue to file later: when its words ask for something else, ask now, by "File the issues", step 2. Where the developer's own words differ from the option, their words hold.
   - A line that says `open` is no yes: it goes the way step 3 gives a skipped question.
   - Where they said that the spec or what a merge does is not right, correct `spec.md`. Then ask only what they corrected once more: "Write the questions" with a number behind its `id` (`built-2`) and every answer so far under `settled`.
4. Ask nothing more of step 3: no Plannotator page for the spec, and no offer to install it. Go on with "**Hand over here**" in step 3.

## Ask in the terminal

1. Run `node <this skill's folder>/scripts/startsteps.cjs <hub> --chat`. It ends the page for this start, so that it can take no answer any more. When it prints `take:`, an answer came first: do "Take the answers".
2. Say in one sentence why the page is not used. Then ask by the subjects and the rules of step 3, only the questions that the `chat:` line names. Where it names none by its `id`, ask each that `spec.md` does not answer.
3. Before the next subject, write each answer into `spec.md`. Never write those lines yourself: a script reads them, and one mark that the developer typed could spoil a line.
   - Write `<hub>/start-page.note.json` with your file tool: `{ "lang": "en", "answers": [{ "id": "level", "ask": "<the question>", "answer": "<the option or their words>", "value": "low" }] }`. `lang` is `ko` or `en`, and `id` is the one that the `chat:` line or the table in "Write the questions" names.
   - `value` is for three questions alone: the level as `very-low`, `low`, `medium` or `high`, `worker-agent` as `claude` or `codex`, and `worker-count` as a number or `auto`.
   - `defaults` also needs `shown`, the values that stood in the question, where approvals are shown among them: `[{ "name": "<name>", "text": "<value>" }]`.
   - Put what they added to an option into `words`. For a question they skipped write `"skipped": true` in place of `answer`. A level they skip here is `low`, as step 3 says.
   - Run `node <this skill's folder>/scripts/startsteps.cjs <hub> --note <hub>/start-page.note.json`. For a `problem:` line nothing was written: correct your file and run it again.
4. Go on once it prints `settled:`. Where no question had an `id`, go on once step 3 is done.

## After the start

Step 5 of [start.md](start.md) takes these from the S lines. Where a question has more than one (`merge`, `merge-2`), the last holds:

- `autonomy` from `level: …`.
- The worker agent from `agent: …`. Without it, the default of step 3 holds.
- `workerCap` from `count: …`: a number is the developer's own (`workerCapBy: "developer"`), and `auto` is the machine's ([splitting.md](splitting.md), "How many workers at once").
- `approvals`, and the other defaults, from the line `defaults`, with the developer's own words first.

Once `state.js` and `dashboard.html` are in the hub folder, run `startsteps.cjs <hub>` once more. When a `file:` line is left, do "File the issues" again, once. Then:

1. Build the page again: `node <this skill's folder>/scripts/pages.cjs <hub> start-page`. It then leads to the dashboard whenever it is opened, and shows what was settled, to read. On `cannot build:` leave out step 2: nothing waits for this page any more.
2. See that a page which is still open leads there too:
   - In Orca, look whether `<hub>/start-page.js` says `"dashboard":true`. The server of the page writes it within seconds of the two files and ends, and the open page then makes the link by itself: leave its tab as it is. When the file does not say so within 15 seconds, that server was gone before: find the tab whose `url` is this page with `orca tab list --worktree all --json`, and load it again with `orca reload --page <browserPageId>`. When no tab has it, there is nothing to do.
   - On the Claude app, always open the page again once `sync.cjs` runs, from its port: `http://127.0.0.1:<port>/start-page.html` ([claude-app.md](claude-app.md), "Pages"). The address it had before is gone with its server. Then open the dashboard, again where it was open, so that it is the page in front. While `PLAN` is open, open the two the other way round: the start page is the one in front ("The plan on the page").

## The plan on the page

At `very-low` and `low` the start page shows the work plan while the decision `PLAN` is open, and takes its approval. It reads the plan from `state.js`, so write it nowhere else. At `medium` and `high` it shows nothing of the plan: leave this section out.

Do this each time you show the plan, with `PLAN` in `state.js` and `sync.cjs` running. A session that took the hub over does the same: nothing it needs is outside the hub folder.

1. Say in `state.js` which items start at once. An item that starts with the approval has an empty `ext`, and no more of them than `workerCap`. Every other item says in its `ext` what it waits for; where that is another item, name that one in its `after` too. Then run `statecheck.cjs`: it names an item that has no `ext` and could come next, but has no free place, or waits for an open decision or a pull request that is not merged. It does not name one that is on hold or behind an item in `todo`: look at those yourself. Your message, the page and the dashboard then say the same.
2. Build the page: `node <this skill's folder>/scripts/pages.cjs <hub> start-page`. On `cannot build:` leave out step 3 and the page in step 4: the message alone asks.
3. Bring it to the front, once for each plan you show:
   - In Orca, look for a tab whose `url` is this page with `orca tab list --worktree all --json`. When there is one, run `orca tab switch --page <browserPageId> --focus`: the open page shows the plan within seconds by itself. Only when `<hub>/start-page.js` does not say `"dashboard":true`, load it again with `orca reload --page <browserPageId>`. When no tab has it, run `orca tab create --url "file://<hub>/start-page.html" --split right --focus --json`.
   - On the Claude app, open `http://127.0.0.1:<port>/start-page.html`, with the port of `sync.cjs` ([claude-app.md](claude-app.md), "Pages").
   - When the tab does not open, go on: the message asks all the same.
4. End your turn with the plan message of [start.md](start.md), "The work plan". It still holds the whole plan. Add one sentence: the plan waits on the start page, and "start" in the chat does the same as its button.

The answer comes as every answer from the dashboard does ([dashboard.md](dashboard.md), "When an answer arrives"), with the `ref` `PLAN`:

- Only the first option is an approval. `text` alone says what to change, or asks something.
- With `stale`, the plan changed after they answered: it approves nothing. Show the plan again.
- No worker starts before `PLAN` is `answered` in `state.js`. A page that was closed, a sync that did not run and an answer that did not arrive are no approval.
- Once it is `answered`, the page shows the plan as approved by itself. Do not build it again for that.

With `approvals: "plannotator"` the plan also opens there ([approvals.md](approvals.md), "Showing one"). Bring the start page to the front first, so that the page of Plannotator is the one in front.
