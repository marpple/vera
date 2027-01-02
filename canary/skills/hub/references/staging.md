# Staging: a project too large for one hub

Read this when your estimate for a new project is over 12 PRs, when you start a stage of a project, before the plan of a hub that runs changes ("Stage review"), and when you close a stage. A hub is one session, and its context fills as PRs pass through it. A project too large for one hub is cut into **stages**, each run by its own hub in its own session, one at a time.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

Staging exists to keep each session small enough, and for no other reason. So cut the project into the fewest stages that pass the checks below. A stage is not a feature: one stage may deliver several things a user could get separately. The estimate is rough, so the developer confirms the stages before anything starts, and may say the work is one hub after all.

## When to stage

Before you estimate, run `node <this skill's folder>/scripts/findhub.cjs <root>/_hub-canary/` and read every line that names a `.project.md` file, whatever its first word: when one is this project, go on from it ("Starting a stage") and cut nothing; when a file with your slug is another project, choose another slug. Estimate the PRs (the PR rules are at the end of the next section), counting only work that is not merged yet (a PR of this project that is already open counts as work that is not merged). Stage the work only when your estimate is over 12 PRs. Twelve or fewer is one hub, however many outcomes it has. The number of stages to aim for is the estimate divided by 12, rounded up. Use more only when a check below forces it, and say which check.

## Cutting the stages

A stage is a run of PRs in dependency order that ends at a point where the product is whole. Its outcome is one or two sentences saying what a user or an operator can do or see after its last PR that they could not before.

Check every stage. Move PRs between neighbouring stages until every answer is yes. When two rules pull apart, the checks come first, then the thin path in stage 1, then a boundary at a deploy wait:

1. **Whole at the end.** After its last PR merges, the base branch is deployable and nothing half-built is in front of users: an entry point is complete, or hidden until a later stage. Something built in this stage that nothing uses yet (a table, a guard, a tool) is fine when it is invisible to users.
2. **Size.** It is 6 to 12 PRs. The last stage may be smaller, but not under 2: a single PR left over joins the stage before it. A stage may hold up to 15 only when 12 would leave it with nothing a user or an operator can do or see at its end. Over 15: split it.
3. **Merged code only.** It needs nothing from a later stage, and nothing from a PR that is still open when it starts, in this project or outside it. Work that waits on an open PR, in this project or outside it, goes into the latest stage that can hold it, and that stage's row names what it waits for.
4. **Questions.** The product questions that shape it are answered, or the developer can answer them when it starts. A question for someone else (infrastructure, security) is named with who answers it, in the row of the first stage it blocks.

The exception of check 2 is not for a stage that holds an item you sized without reading its code: such a stage holds 12 PRs or fewer.

One check is for the whole cut: every completion criterion of the spec (its C lines) is delivered by the end of some stage, and each stage's row lists the criteria it finishes. A criterion is listed in the stage at whose end it can be checked; one that several stages must each keep (a limit, an invariant) is listed in the first stage where it can be checked. Work the spec describes without any criterion is listed in its stage's row as "no criterion", and you ask the developer about it when they confirm the stages. Do not write a criterion yourself: a criterion you invent has no one who decided it.

Where to cut:

- Follow the dependency order of the PRs. A stage boundary goes between two PRs, where check 1 holds.
- Put the thinnest path a user can exercise through the main flow in stage 1, so the project is usable early. A half is a part of the project with its own user flow, whether or not it shares code with the other. When the project has two halves, the second half does not have to start at a stage boundary: its thin path goes in the stage where that half begins. When a half's own order puts what the user sees last, follow that order and place no thin path for it.
- **Prefer a boundary at a deploy wait.** When a PR can merge only after earlier PRs are deployed (dropping an old column, switching readers to a new version), a boundary just before it lets the deploy happen between two sessions. Name a wait at a boundary in the Deploy waits column of the stage before the boundary. When no boundary there passes checks 1 and 2, keep the wait inside the stage and name it in the row.
- Steps that are not PRs (running a migration, loading data, measuring a result) belong to the stage whose PRs they follow. List them in its row; they do not count toward its size.
- PRs in another repository (infrastructure) count like any other.
- Stages run in dependency order. Among stages that do not depend on each other, keep the order the spec presents the work in.
- When more than one boundary passes the checks, take the first by points 1 to 3 of "Stage review", step 5.
- Say why each boundary is where it is: one sentence at the end of the Outcome, in the row of the stage it ends, that names which of those points it is.

PR rules for the estimate: one PR has one outcome a reviewer can verify in one sentence and merges alone; at most 15 files / 300 changed lines; at most one risky area (a migration, a money or stock write, permissions, personal data, an irreversible send); mechanical moves separate from behaviour; tests ship with the code they test. A docs-only PR counts as one PR. Cut PRs in dependency order: mechanical prep, additive schema, domain logic, API contract, screens. List the PRs you expect in each stage by id and title only. Detailed PR planning happens when the stage starts, so the estimate may be off by a few PRs; a stage that turns out over its limit is handled as "Stage review" says.

## Showing the stages

The developer confirms the spec summary and the stages together, at every autonomy level and before you write the project file or a `spec.md`. First ask where approvals are shown, when Plannotator is installed ([approvals.md](approvals.md), "Where, asked once"): with the answer `"plannotator"`, go by "The stages in Plannotator" below. Every other question of [start.md](start.md), step 3, comes after their answer about the stages: another cut changes what there is to ask.

The stages belong to the subject "What is built" of that step. The question about where approvals are shown names that subject and its place, and so does the message that shows the stages or sends the developer to their page, right after its waiting line. The open questions of stage 1 and the other subjects follow in their order once the stages are confirmed.

Never ask about the stages with a question tool: it renders no Markdown, and it cuts the top off a question this long. Show them as the last message of your turn ([SKILL.md](../SKILL.md), "Asking without stalling"), with no tool call after it, in this order:

1. The waiting line ([SKILL.md](../SKILL.md), "The waiting line"): "Waiting for you: the scope and the stages".
2. The spec summary, 3-6 lines, one fact on each: the goal, the decided policies that shape the work, how many PRs you expect, and why one session does not hold them. With more stages than the estimate divided by 12, also what forces them.
3. Each stage, under a bold line of its own with its number, its outcome, and how many PRs it has. One line for each PR of every stage: its id and its title, in words the developer knows from the discussion. A range of ids ("A1-A12"), or a count in place of the titles, tells them nothing they could confirm. Then what the stage waits for, and its steps that are not PRs, when it has any.
4. What is not in this project; the open questions, each with the stage it affects, which you ask when that stage starts, or with who answers it when that is not the developer; and the work without a criterion, for which you ask here what would show that it is done.
5. The choices as a numbered list: go on with these stages (recommended), and stage 1 is prepared · change something, and all of it is shown again · one hub for all of it, one long session with every PR.

Leave out what only you need: the C lines, the hub folders, and the project file's path. Then end your turn, and act on the answer, a number or their own words:

- **They confirm**, also with an answer to what point 4 asks, or a setting, beside it: record that, write the project file, and start stage 1. Work still without a criterion goes in as an open question of its stage. When they take it back before the handover, delete the project file and stage 1's folder: they would offer the stage to a later session.
- **A change to the spec or the cut**, even with "go on" beside it: make it and estimate again. Twelve PRs or fewer are one hub: say so, and go on as one. Otherwise run the checks of "Cutting the stages" again, and show the whole message again, with what changed right after the waiting line.
- **One hub is enough**: write no project file, since a file left behind would offer a stage to every later session. Go on as one hub from [start.md](start.md), step 2, its question about the spec included. Record the answer, with the estimate it was given for, as an S line of `spec.md`, which step 5 writes into `state.js` as an `answered` decision.
  - For an estimate over 15, step 5 writes that decision as the `CUT-1` of "Stage review", "The record", and the estimate as `planLimit`.
- **Anything else**, a question or silence: not a confirmation. Answer it, end with the choices again, and write nothing.
- **After a compaction**, act on an answer only while you still hold the message you showed, word for word, and the developer's own answer. Otherwise show the whole message again and wait: a confirmation that only your summary holds is not one.

### The stages in Plannotator

Show them as [approvals.md](approvals.md), "Showing one" and "The decision", say, with the key `STAGES` and these differences:

- **The folder.** `<hub>` is `<root>/_hub-canary/<project-slug>/`, with a slug that no hub there has (`ls` it: `findhub.cjs` names no closed hub). A folder with `approvals/` alone is an earlier session's try at this project: run `approval.cjs void` with the key, so that no answer to its cut counts for yours, and use it again. Until they answer, put `approvals/` in it and nothing else, no `spec.md` above all: `findhub.cjs` then offers it to no later session, whether they say no, close the page, or never answer. It becomes the hub folder when one hub is enough; otherwise it stays as it is, the record of what they confirmed.
- **The text.** Points 2 to 4 above, under the heading. In place of the choices, the last lines say that Approve goes on with these stages and prepares stage 1; that they mark a line to change it, or to answer what point 4 asks; and that they write "one hub" in a note or in the chat to have all of it in one long session.
- **The answer.** There is no Run yet, so leave out `--run`: nothing wakes you when they decide in the page. The message that ends your turn asks them to approve or annotate it there and then say so here. When they write, skip the check for the Run and run `read`. With no decision there, a "done" approves nothing: tell them so and wait. `approved` is "They confirm" above. A note is their own words, as a message is: act on the bullet above that it fits. A note that only answers what point 4 asks changes no stage, but it is no approval: put it into the text.
- **The next round.** Write `STAGES.md` new, with what changed right under the heading, and run `start` again, also when you only answered a question that they asked in a note.
- **After a compaction**, while the page is the last form you showed, take what they saw from `approvals/STAGES.md` and what they decided from `read`, not from your summary.

## The project file

Only the session that discussed the project can see that discussion, so one file holds everything every stage needs: `<root>/_hub-canary/<project-slug>.project.md`, in the folder that holds the hub folders ([SKILL.md](../SKILL.md), "Hub folder"; on the Claude app, the folder [claude-app.md](claude-app.md), "Hub folder", names). Choose `<project-slug>` as you would a feature slug, and `<stage-slug>` as one or two words for the stage's outcome; both are lowercase English words joined by `-`. The project file is a file, not a folder, so no hub's folder can collide with it and the search for open hubs (`findhub.cjs`, which reads a `state.js` only inside a folder) does not take it for one. Write it only once the developer confirmed the stages ("Showing the stages"). Every stage of a project runs in the runtime and on the computer that hold this file and the stages' hub folders: the other runtime keeps its hub folders elsewhere. To go on elsewhere, the developer copies the file and the closed stages' folders first; tell them so when they ask.

- `Status: open`, `closed`, or `dropped`: one line at the top. Write `Status: open` when you create the file.
- `## Spec`: the same sections and IDs as `spec.md` ([start.md](start.md), step 2). Each open question names the stages it affects.
- `## Stages`: a table with the columns `#`, Outcome, Needs (the stages it follows, and what it waits for outside), PRs (the ids and titles you showed, and the estimate), Criteria (the C lines it finishes), Deploy waits and non-PR steps, and Hub folder (`<project-slug>-s<n>-<stage-slug>`: the stage's hub folder is `<root>/_hub-canary/` followed by that name).
- `## Carried forward`: one subheading per stage, for what later stages must know: decisions, spec changes, work moved on.
- `Order: 1 → 2 → 3`: one line right above the table of `## Stages`, the stages' numbers in the order they run. Write it when you create the file. A stage that is dropped is not in it. A file without this line was written by an older version: its stages run in the order of their numbers.

A stage's number is its name and never changes: a new stage takes the highest number in the table plus one, wherever it runs, and no row is ever deleted. `stage` in a hub's `state.js` and `<n>` in the first line of its `spec.md` are that number.

`stageOrder` in `state.js` is the line `Order:` as a list of its numbers, such as `[1, 4, 2, 3]`: the dashboard says from it that stage 4 is the 2nd of 4. Write it with `stages`, and again each time `Order:` changes while this stage runs, also when another stage is dropped. Leave it as it is when this stage itself is dropped, and out where the file has no such line.

So read the "next", the "previous" and the "last" stage from `Order:`, never from the numbers. The "latest closed" stage is the nearest closed one before this stage in `Order:`.

`node <this skill's folder>/scripts/stagecheck.cjs <project file>` checks the table's form and prints each stage's state: it reads a stage in Needs as `stage <n>`, a criterion as `C<n>`, and never a heading.

A stage's state is not written in the table, because a hub from an older version of this skill may close a stage without updating the file. Read it from the hub folder, except that a stage whose subheading in "Carried forward" says it was dropped is dropped, whatever its folder shows. Otherwise: no folder means not started; a folder whose `state.js` does not say `closed: true` means running; `closed: true` means closed. A folder with no `state.js` is a start that was cut short: the stage counts as not started, and it starts in that folder: its files say from where ([handover.md](handover.md), "A handover that was cut short"). When you read a project file with `Status: open` whose stages are all closed or dropped, set `Status: closed`.

**When the table changes.** The developer may change the cut while the project runs, and "Stage review" changes it too. A stage that has a folder keeps its number and its folder, whatever is added, joined, moved, or dropped around it: its `state.js` and the first line of its `spec.md` name them. A row without a folder keeps its number as well, and a new row takes the highest number plus one: its `Needs` says which stages it follows, so the numbers need not follow the order the stages run in. Write what changed under the subheading of the stage that runs, or of the next one to start when none runs, set `stageOrder` to the new `Order:`, set `stages` and `<total>` as "Moving the items" does when a row was added, and run the checks of "Cutting the stages" over the rows that changed.

## Starting a stage

**The newest Vera first.** Before you ask, write or take anything for a later stage, run the preflight and `updatefirst.cjs` of [SKILL.md](../SKILL.md), "Start or resume", step 1. With a newer Vera out, the session that starts on it starts the stage: its line names this stage's folder ([update.md](update.md), "Before a new hub starts").

A stage can start when every stage it needs is closed and its hub folder does not exist yet or holds no `state.js`, and no other stage of the project is running (unless the developer asks to run both). Stage 1 starts in the session that cut the project, once the developer confirms the stages: that session prepares it and hands it over ([handover.md](handover.md)). If that session ends before stage 1's folder exists, stage 1 starts like a later stage. Start every later stage only in a new session: the developer opens it, or you open it for them when they ask ([Closing a stage](#closing-a-stage)).

**What was handed over to it.** Before you hold this stage against that, take what other stages of the project left for it: `node <this skill's folder>/scripts/takeover.cjs <root>/_hub-canary/ <this stage's folder name> --project <project file> --take`. It goes by what is in their folders and not by `Order:`: it takes the document of the hub that hands over to this stage, and each one that a closed stage left and nobody took. It can take more than one: act on the first word of each, one after the other, as [handover.md](handover.md), "Taking over from a closed hub", says, but for this:
- `took:`: a hub that is still open closes once it sees that you took its document. Wait for that before anything else: `for i in $(seq 20); do node <this skill's folder>/scripts/takeover.cjs <root>/_hub-canary/ <this stage's folder name> --project <project file> | grep '^ready:' && break; sleep 5; done`, up to three times. `ready:` says that each hub whose document you took is closed, also of one that was dropped. When it does not come, say so, name what the hub shows that the line `waits for:` names, and start nothing.
- `settled:` names each stage whose document a session took, you or another one. What the developer decided there is not asked again, and what was left open there is asked by the session that took it. Step 1 below leaves out the follow-ups of each, in its `report.md` and under "Carried forward".
- Of a document you took, what leads to work is a confirmed line of this stage, and only what was put off or not answered goes under open questions. An item that did not merge is asked about as step 1 says. The steps 3 and 6 there do not decide whether this stage is built: it is a hub by decision.
- `none:`: no stage left one for this stage, and step 1 reads the `report.md` it names, but for a stage that `settled:` names.
- **Right before you build the folder**, run it once more: a stage that still runs beside this one, or one that closed before it had its answer, can have left a document meanwhile.

Before you build a stage's folder, run `node <this skill's folder>/scripts/stagecheck.cjs <project file>`, and start only a stage that its `next:` part names: on a `problem:`, fix the project file first, and never start from a refused one.

When the developer asks for a stage that cannot start, name what it waits for (the stages it needs that are not closed, or the stage of the project that is running), offer to resume a running one or start a startable one, and build no folder.

Do not apply the bullets of "Is a hub worth it here?" ([SKILL.md](../SKILL.md)): the stage is a hub by decision. Then:

1. When the stage's folder already holds a `spec.md`, do not write it again: it holds answers the project file lacks. Go on by [handover.md](handover.md), "A handover that was cut short", instead. Otherwise write its `spec.md` from the project file's lines for this stage, the previous stages' entries under "Carried forward", and the follow-ups in the latest closed stage's `report.md` when it exists (a hub of an older version wrote none), but never the follow-ups of a stage that `settled:` names above. Put those follow-ups, and every item of that stage that did not merge, under open questions, for the developer to decide whether this stage takes them. Lines that carry no stage (goal G, who W, decided policies P, not in this feature N, constraints K) are copied whole; flows F, completion criteria C, test scenarios T, and open questions Q go by the stage's row. Notes for the plan H go by the stage's row too, and are copied whole when they name no stage; standing choices S are copied for stage 1 only: the developer gave those with the stages, and step 4 asks about them again for a later stage. The first line is `Project: <project-slug>.project.md · stage <n> of <total>`: the file's name only, so a documentation PR never holds a path on this computer.
   Hold what step 1 put under open questions against this stage's row by "Stage review" before you plan.
   - **An entry that changed a line.** A hub writes a changed line into `## Spec` itself ("While a stage runs"). Where an entry under "Carried forward" says that a line changed and `## Spec` still holds the old one (a hub of an older version of this skill wrote the entry alone), the entry holds: edit the line in `## Spec` first, under the same ID.
   - **Every criterion has a place.** Before you write the open questions, hold each completion criterion of `## Spec` against the file. It has a place when the row of a closed stage lists it and no entry of that stage names it as not met, when the row of a stage that has neither closed nor been dropped lists it, this one included, or when its line says that it is dropped. A criterion with no place goes under open questions, whichever stage left it and not only the latest: the developer says whether this stage takes it, a later one does, or it is dropped. Write their answer into the row that takes it, or into the line, and under this stage's subheading. Do the same for an item of an earlier stage that did not merge and that they do not take now: it goes into a later stage's row, or it is dropped in their words.
2. Ask the developer, at every autonomy level, to confirm that each deploy wait in the rows of the stages this one needs, and each wait in this stage's Needs, is done, and record each wait they confirm under the stage's subheading in "Carried forward". An item that needs a wait they do not confirm stays `todo` with an `ext` naming the wait, and starts only once they confirm it. A contract-cleanup step ([splitting.md](splitting.md), "Where to cut", step 6) whose deploy they confirm now may go into this stage. This question belongs to the subject "What is built" ([start.md](start.md), step 3) and comes before its other questions, in a call of its own, since the answer decides what this stage can take.
3. For the two settings questions of step 4 ([start.md](start.md), "The settings questions"), read the latest closed stage's `protocol.md`, and take `autonomy`, `workerCap`, `workerCapBy` and the answer to its plan from its `state.js` with this command, never by reading the file, which holds every item of that stage. `node -e 'const c={window:{}};require("vm").runInNewContext(require("fs").readFileSync(process.argv[1],"utf8"),c);const s=c.window.HUB_STATE||{};const p=(s.decisions||[]).find(d=>d&&d.id==="PLAN")||{};console.log(JSON.stringify({autonomy:s.autonomy,workerCap:s.workerCap,workerCapBy:s.workerCapBy,plan:p.answer}))' <that stage's folder>/state.js`. An `autonomy` it does not print, or one other than `very-low`, `low`, `medium`, and `high`, is `low`. In the level question, recommend that `autonomy` in place of `low` and put its option first; a skipped answer is still `low`. The other defaults start from that stage's values. Set `lang` by [SKILL.md](../SKILL.md), "Language". Stage 1 has no closed stage before it and asks as a new hub does.
   - That `workerCap` is not a setting to ask about, and this stage takes it over only when the developer named it: `workerCapBy` is `"developer"`, or it is absent (an older version) and an S line of that stage's `spec.md` or the answer to its plan (`plan`) gives the number. Write it, in their words, as an S line in `spec.md`. Otherwise write no S line, and step 5 works it out again with `ceiling.cjs` ([splitting.md](splitting.md), "How many workers at once").
   - **A number nobody can place.** Without `workerCapBy`, an S line or such an answer, nothing shows who set the number. Say so in one sentence of the plan message, with the number, and that naming it again brings it back. Ask nothing. With `"machine"` say nothing.
4. Go on with [SKILL.md](../SKILL.md), "Start or resume", as a new hub does from the preflight in step 1 and on through steps 2-6 in [start.md](start.md), with these changes: in step 2 read the repo, but keep the `spec.md` from step 1 above; in step 3 ask by the same subjects in the same order: the spec-summary question for this stage's lines and its open questions (for stage 1, skip the spec-summary question and each question that an S line answers, the one about where approvals are shown for one: the developer answered them with the stages), with the settings questions as step 3 above fills them; in step 4 plan only this stage's items; in step 5 add `project` (the project's name, as the dashboard shows it), `stage` (this stage's number), `stages` (the number of stages, both integers), and `stageOrder` ("The project file") to `state.js`. When the repo keeps product specs ([splitting.md](splitting.md), "Where to cut", step 0), stage 1's documentation PR records the whole project spec, and each later stage's documentation PR updates that document.

## While a stage runs

A decision that affects a later stage goes into the project file's "Carried forward" as soon as it is made, together with `spec.md`. To tell what a later stage depends on, read the later stages' rows in the project file. A session may end at any point, and the next stage's hub reads only the file.

A line of the spec that changes ([spec-change.md](spec-change.md)) changes in the project file too: edit it in `## Spec`, in place and under its ID, whichever stage it belongs to, because the next stage copies its lines from there. Edit that line alone, never the file as a whole: another stage's hub may be writing it. The entry under "Carried forward" still says which line changed and what it said before, so that a hub of an older version of this skill, which reads the entries, finds the change as well. A criterion that is new goes into the Criteria of the stage that finishes it, this one or a later one.

## Stage review

Read this before you add an item to a plan that runs: by a split, a missing step, new work, or a parked item that is taken up again. Read it also when the line of `startcheck.cjs <hub>` has a `plan:` part, when a `held:` names the plan's limit, when `statecheck.cjs` warns about `planLimit`, a `CUT-<k>` or `STAGE-REVIEW`, and when a criterion of this stage is left with no item. The first cut of a project uses only the order of step 5 ("Cutting the stages").

A hub counts two numbers, and `scripts/stageplan.cjs` counts them for both checks. **Passed through** is every PR item that has started or is done: an item past `todo` in a lane with `countsAsPr: true`, a merged item that `archive.js` holds, and an item of another lane that has a worker row, such as a parked one. **Planned** is those and the `todo` items in the lanes with `countsAsPr: true`. Both are held against `planLimit` in `state.js`, which is 15 until a record moves it ("The record").

A parked item that has a worker row is in both counts already: taking it up again adds nothing to planned, and its start is not held.

- **Planned over the limit: a review is owed.** The `places:` line says so after every event, and `statecheck.cjs` warns once.
- **Passed through at the limit: the next start is held**, and no other. `startcheck.cjs` holds it. Every start under the limit goes on while you review and while the developer's answer is open: one item too many never stops a hub.

### The order

When the plan is over its limit already and nothing is to be added, start at step 3.

1. **Whose work is it.** Does the work to add finish a completion criterion of this stage's row? A hub that is not part of a project reads the C lines of its `spec.md` for this.
   - It does: step 2.
   - It finishes a criterion of another row: it is that stage's work while that stage has not started, and you add nothing here. When that stage is closed, running or dropped, ask the developer.
     - Work for a stage that has not started goes into that row's PRs with a record (`verdict: "move"`, `to`, `moved: []`), by "Moving the items", whatever that row's estimate: that stage plans its PRs when it starts, and holds them against its own limit. Who decides is the row "Move it to the next row" of the table.
   - It finishes no criterion of any row: write no criterion yourself, and add nothing. At every level, ask the developer what would show that it is done and which stage takes it. Write their answer as a C line, and go on from step 2 in that stage.
   - Before a question or a record of this step, mark the review as step 3 does, with the question in its `text`: a compaction then keeps it. Remove the mark when the review ends, with a record or without.
2. **Inside the limit.** When planned is at or under `planLimit` **after** the addition, add the item here and write no record: nothing is cut inside the limit. Say what changed the plan in `summary` and in a `log` line, so that the developer reads it on the dashboard and not first in the final report.
3. **Mark the review.** Otherwise add `{ id: "STAGE-REVIEW", status: "watching", cut: "CUT-<k>", text: "<what you review, and the work to add>" }` to `decisions`, before anything else: it is what a compaction in the middle leaves.
   `cut` is the id that this review's record takes ("The record"), written before that record is.
4. **A small overrun stays.** When planned after the addition is at or under `planLimit` + 5, and this hub has not raised its limit alone before, the work stays here.
   A keep you take alone raises the limit by 5, exactly, and once. The developer names any number, any number of times.
5. **Otherwise cut.** Go along the dependency order of the items that have not started. A point there counts when it passes checks 1, 3 and 4 of "Cutting the stages" and leaves this hub at or under its limit. Look at the points in this order, and take the first that has a destination:
   1. where one completion criterion of the row is finished;
   2. where what the work needs from outside changes: a deploy wait, the developer on site or with a device, another person's answer or approval;
   3. where the part of this stage that a later stage needs is finished, when it needs only a part;
   4. where the fewest items move.
6. **No point has a destination.** Ask the developer, at every level. The choices: go on in this stage up to a number of PRs you name · go on up to that number and move the hub to a new session ([handover.md](handover.md), "Moving a running hub") · split off a small stage.
7. **Decide, record, move**, by the parts below. Then remove `STAGE-REVIEW`.

The **tail** is all the work behind the point, the work that is not in `state.js` yet included, such as the items of a split you have not written. That work never enters `state.js`: it goes into the destination's row only.

Give that work ids as items get them, ids that neither `state.js` nor `archive.js` holds, and write those into the row. `moved` names only what leaves `state.js`: with no such item it is `[]`.

A destination is one of two:

- **The next row.** The next stage in `Order:` has not started (it has no folder), and the estimate in its row plus the tail is 12 PRs or fewer.
- **A new stage right behind this one**, otherwise, when the tail is 6 PRs or more. That the last stage may be as small as 2 holds for the first cut only.

**A criterion left with no item**, because its item was parked or dropped, still needs its verdict before this stage closes ("Closing a stage"). A new item for it goes through the order. Moving the criterion to another row is a move ("Who decides"), with the lines of step 2 of "Moving the items". Leaving it out is the developer's to say.

### Who decides

| The conclusion | At `very-low`, `low` and `medium` | A stage hub at `high` | A hub that is not part of a project |
|---|---|---|---|
| Add it here, inside the limit | you | you | you |
| Keep it here, 5 over the limit | the developer confirms, and names any number | you, once in this stage and by 5 exactly, and the dashboard shows it | the developer, at every level |
| Move it to the next row | the developer confirms | you, and the dashboard shows it | no next row |
| A new stage behind this one | the developer confirms | you, and the dashboard shows it | the developer, at every level |
| No destination (step 6) | the developer | the developer | the developer |

- While another stage of this project runs, a move and a new stage are the developer's at `high` too: both change the project file, and two hubs would write it.
  - One runs when `node <this skill's folder>/scripts/findhub.cjs` on the hub root prints that stage's folder as `open:`.
- A hub that is not part of a project asks at every level, `high` included, because its developer never agreed to staging.
- Once, and by 5, binds only a keep you take alone: six PRs are the smallest stage, so work that ran six over is a stage nobody cut.
- Ask as "Showing the stages" does, with no question tool: the last message of your turn, with the waiting line, the numbers you compared, the point and why it is there, each item that would move by id and title, and the choices as a numbered list. In that turn write the record as `open`, with the choices as its `options`.

### The record

Every conclusion but "add it here" is one decision in `state.js`. Its id is `CUT-<k>`, with `k` one above the highest that `state.js` and `archive.js` hold:

`{ id: "CUT-<k>", status: "open" | "answered", by: "hub", verdict: "base" | "keep" | "move" | "insert", count: <planned after the addition>, limit: <planLimit after this record>, to: <the stage's number>, moved: [<the ids that leave state.js>], items: [<while it is open: the items not started that wait for the answer>], text: "<the question while it is open; the numbers you compared, and why the cut is at this point>", answer: "<the conclusion>" }`

- `by: "hub"` only when you decided alone. `to` and `moved` only for `move` and `insert`.
- **While it is `open`:** `verdict` is the conclusion you propose, and absent for the question of step 6. It has no `limit` and no `by`. `to` and `moved` name what would move, and `items` names the same items, so that no free place wakes you for them.
- The work to add is not in `state.js` while the record is open: it is in `text`. It enters `state.js` in the edit that writes the record that keeps it here.
- **With the answer:** `status`, `verdict` and `answer` as they chose, `limit`, and `items: []`. Empty `to` and `moved` when their conclusion moves nothing.
- **The choices of a question:** the conclusion you propose first, then the other one: keep it here up to a number, or the cut of step 5. Step 6 has its three.
- An answered record does not change: `statecheck.cjs` refuses another `status`, `verdict`, `limit` or `by` in it. A new conclusion is a new record.
- An answered record has `items: []`, so that it stays in `state.js`: `archive.cjs` moves an answered decision once its items are merged. The checks read both files.
- `planLimit` changes only in the edit that writes the record with that `limit`. `keep` raises it. `move` and `insert` leave it as it is. `statecheck.cjs` refuses a limit without its record, a second raise of your own, or one of your own by another number than 5, and a `keep`, a `move` or an `insert` of your own in a hub that is not part of a project.
- `base` writes down where a limit starts. There are two: the developer's "one hub is enough" for an estimate over 15, with no `by` and the estimate as `limit`, and the first limit of a hub from an older version ("A hub from an older version").
- Give each item that moves an `ext` that says so ("Moves to stage 6"). Never set `hold` for a move: `hold` is the developer's, and only their message lifts it.

### What you decided alone

At `high`, the developer learns on the dashboard what a stage hub decided alone. Send no message for it, and write nothing in `ask`, which the page counts as a to-do.

1. The record is `answered` with `by: "hub"`: the page lists it with what you decided alone. The numbers and the reason are in its `text`.
2. The first sentence of `summary` says the result, and what to tell you to undo it: "N14 to N21 moved to a new stage 6, which runs right after this one. Tell me "keep them here" to take that back." For a `keep`: "This stage now runs up to 20 PRs, 5 more than planned. Tell me "split it" to cut it instead." Do not repeat the record's sentence.
3. One line in `log`.
4. That sentence stays first in `summary` until the developer presses **I have seen this** under the record (a `seen` answer: [walkthrough.md](walkthrough.md), "Answers from the pages"), writes in the chat or answers something else on the page, or the hub closes. Without one of these you do not know that they read it, so this is yours to keep. The edit that takes the sentence out sets `seen: true` on the record: the button then leaves the page. On a press, set it also when the sentence is gone already.
5. The final report of a stage in which you kept or moved work alone starts with that, and you write it there before `closed: true`.

When the work came from the developer's message, your answer to that message says where it went: "send no message" is for what you decided with nobody asking.

### Moving the items

Only an item that has not started moves: it is `todo` and has no worker row, no branch and no PR. An item that has started stays, or is parked and carried forward ([cleanup.md](cleanup.md), "Parking or dropping an item"). Go in this order, so that a cut in the middle loses no item and starts none twice:

1. **`state.js`, in one edit:** the record with `verdict`, `to` and `moved`, and the `ext` of each item that moves. From this edit on, `startcheck.cjs` holds those items.
2. **The project file**, one row or one line in each edit:
   - The row. For a move, add each item's id and title to the PRs of the row `to`. For a new stage, add a row: its number is the highest number in the table plus one, its Needs is this stage, and its hub folder has the name "The project file" gives. The work of the tail that is not in `state.js` goes into that row too, under the ids you gave it.
     - Raise the estimate in that row's PRs by what went into it, so that the next review compares the right number.
   - Criteria. A criterion that a moved item is needed for moves to that row, also when items that merged here serve it: it is met where its last item merges, and "Carried forward" names those merged items.
   - Needs. Each row that names this stage because it comes right after it, or that names a criterion that moved, now names the new stage: "stage 2, C11" becomes "stage 6". A hub of an older version reads the order from Needs alone.
   - `Order:`. The new stage's number goes right behind this stage's. A file that has no such line gets it now, with every stage that is not dropped.
   - "Carried forward", under this stage's subheading: the numbers and the reason of the review, each Needs you rewrote, and for each moved item its title, the spec lines it implements, its open decisions, and the path of any handoff patch that names it.

   Then run `node <this skill's folder>/scripts/stagecheck.cjs <project file>`: a `problem:` is a line the move left behind, so fix the project file, and never go on from a refused one.
3. **Remove the items from `state.js`**, and run `node <this skill's folder>/scripts/statecheck.cjs <hub> --moved <id>[,<id>...]` with their ids. It passes only when each item had not started and stands in the row of another stage that is in `Order:` and has no folder. On a `problem:`, fix what it names; never leave the id out.
   With `moved: []` nothing leaves `state.js`, and this step is done.
4. **The rest.** For a new stage, set `stages` in `state.js` and `<total>` in the first line of `spec.md` to the new total; this stage's own number stays in both. Set `stageOrder` to the new `Order:`. Write `summary` and `log` ("What you decided alone"), and remove `STAGE-REVIEW`.

**After a compaction or a resume**, a `STAGE-REVIEW` that is still there marks a review that was cut off. Go by the record its `cut` names, as the `plan:` part and `statecheck.cjs --resume` say:

- **No record has that id:** start the order again from step 1, with the work its `text` names, and ask again a question its `text` holds.
- **The record is `open`:** the question waits for the developer. Show it again.
- **The record is `answered`:** the conclusion stands. Decide nothing again and ask nothing again. Go through steps 2 to 4, and write only what is missing: a line the project file lacks, an item of `moved` that is still in `state.js`, then step 4.

### Taking a move back

**The destination has no folder yet**, and the developer says to take the move back. Their words confirm that the work stays here. Go in this order:

1. **The mark:** `STAGE-REVIEW`, with `cut` the id of the new record and "taking CUT-<k> back" in its `text`.
2. **`state.js`, in one edit:** a new stage's number out of `stageOrder`; the items back as `todo`, without the move's `ext`; their ids out of that record's `moved`; and the new record, with `verdict: "keep"`, no `by`, and as `limit` the number of PRs they name, or planned once the items are back.
3. **The project file:** the ids out of the row. For a new stage, also its number out of `Order:`, each Needs and each criterion written back, and "Dropped: taken back" under its subheading in "Carried forward". Never delete its row: `stages` and `<total>` stay, since the row stays.
   Then run `scripts/stagecheck.cjs <project file>` as step 2 of the move does, and fix each `problem:` before you remove the mark.
4. Remove the mark.

After a compaction, a mark with that `text` sends you through these steps again: write only what is missing.

**The destination has started**: take nothing back here. The developer decides it in that stage's hub.

### A hub that is not part of a project

It has no row and no next row, so its tail can only become a new stage, and its developer decides that at every level.

When the developer confirms a new stage and this hub was not part of a project, write the record first (step 1 of "Moving the items", with `to: 2`). Then run `findhub.cjs` as "When to stage" does and choose a `<feature-slug>` that no `.project.md` file it prints uses (never overwrite one), and write `<root>/_hub-canary/<feature-slug>.project.md` in the form "The project file" gives (the answer just given is the developer's confirmation), from its `spec.md`, with itself as stage 1 under its own folder name, which it keeps. Then add the `Project:` first line to `spec.md`, and `project`, `stage: 1`, and `stages` to `state.js`. Only then go on with step 2, where the new stage is row 2.

### A hub from an older version

A `state.js` with no `planLimit` was started before this rule. No start is held in it, and nothing here stops it.

On its resume, run `node <this skill's folder>/scripts/startcheck.cjs <hub>`, and give the hub its limit in one edit. When the line has a `plan:` part, write what that part says: `planLimit`, and when it names a `CUT-<k>`, that decision with `status: "answered"`, `by: "hub"`, `verdict: "base"`, the number of `planLimit` as `count` and as `limit`, and `items: []`. With no such part, write `planLimit: 15` and no record. Do the same whenever that line names `planLimit` later.

From that edit on, this section holds for it as for every hub, and what it has in work is inside its limit.

That `base` is no raise: the one keep of your own is still yours after it.

## Closing a stage

A stage waits for the developer before it closes, as every hub does ([cleanup.md](cleanup.md), "A hub that waits"). Leave `Status:` as it is while `closing` still waits: the project is closed when this hub is.

**Going on with the next stage.** Write the verdicts below and run `stagecheck.cjs <project file> --close <n>` before the question of the close. Its `ok:` line names the state of each stage, and then what can start:

- **`next:` names stages.** `go-on` hands over to the first of them, or to the one the developer names. Its session starts with `/vera-canary:hub <project-slug>-s<n>-<stage-slug>`: write that as `line` in place of the document's, since that stage finds the document by it. That answer is the developer's word to open it. Right before each launch, a retry included, run `stagecheck.cjs <project file> --close <n>` again: the stage's line holds only while that stage is `not started` and can start. Else write the document's own line as `line`, bring the document up to date as the point on `close` says, and open a session with that line.
- **No stage can start, or none is left.** That holds whatever still runs, and where the project is dropped. Ask and hand over as in every hub, `go-on` included, with the document's own line, and bring `next` up to date before the document is written, as the point on `close` says. The run before the question decides that this point holds. When a stage can start since then, still use the document's own line, write the stage into `next`, and tell the developer that it can start now. Say in the question and at the close in one sentence what the stages that are left wait for. The session that goes on does what was decided and nothing of a stage: tell the developer so with where it is. A stage that starts later learns from `settled:` that the document was taken.
- **With `close`** `line` is the document's own line, as in every hub, also after a `go-on` that failed. Before `handover.cjs` writes the document, run `stagecheck.cjs` again and bring `next` in `report.json` up to date: `""` when no stage is `not started`. Do both again after a `go-on` that failed or fell back to this line, while `<hub>/handover.taken` is not there. Only while one is, say in one sentence that a stage that starts later takes the document by itself, and that this line takes it without one.
- **The answer comes after the close** when the page could not be built. When another stage started meanwhile, it asked these itself: write no document, and tell the developer to say it there.

Before you set `closed: true` ([cleanup.md](cleanup.md), "Closing the hub", step 3), update the project file's "Carried forward", checking it against the amendments in `spec.md` and the answered decisions in `state.js`, `archive.js`, and `log.md`. It names every item of this stage that did not merge (parked, dropped), every criterion of its row that is not met, and the follow-ups the final report will list. When every other stage is closed or dropped, set `Status: closed` right before `closed: true`. Otherwise the final report names, before its last sentence, the stages that can start now (when none can, say what each remaining stage waits for) and: "open a new session and run this skill, or ask me to open it". Never start the next stage yourself, at any autonomy level: a new session starts with an empty context, and the developer must confirm the deploys the stage waits for before the items that need them start.

**Opening the next stage's session.** Open it only when the developer asks you to in this session, at every autonomy level: never because a stage closed, and never for a stage that cannot start ("Starting a stage"), for which you name what it waits for and open nothing. Launch it as [handover.md](handover.md), "Launching the session", does, with the stage's hub folder name as the slug (`/vera-canary:hub <project-slug>-s<n>-<stage-slug>`); on the Claude app, in the turn in which they asked, with the stage's outcome from the project file as `background`. On Orca keep `--focus`: without it the tab opens behind the one the developer looks at, and they do not see that anything opened.

You prepare nothing for that session: no folder, no `spec.md`, and no `ready.md`, so there is none to wait for. About a minute after the launch, look at what the new session shows (`orca terminal read --terminal <handle> --screen`; a chat has no handle, so ask the developer what the new tab shows). Then tell the developer where the session is, and that its questions are theirs to answer there: it asks them about the stage's spec, the deploy waits, and the settings. A prompt that waits there is theirs too. When the launch failed, or the session does not run this skill, say what went wrong in one sentence and give them the line to type. You are not that stage's hub: answer none of its questions, and send it nothing more.

A stage closes when every completion criterion of its row has a verdict, not when no item is left. A verdict is one of three: met · moved to stage <n>, whose row now lists it · left out in the developer's words. Write each under this stage's subheading in "Carried forward" before `closed: true`, and ask the developer about a criterion that has none.

Write each verdict as a bullet of its own that starts with the criterion's id: `- C4: met`, `- C7: left out: <the developer's words>`, `- C9: moved to stage 4`.

A criterion that moved stands in the Criteria of the row it moved to and no longer in this row's, so the check asks for no bullet of it.

Then run `node <this skill's folder>/scripts/stagecheck.cjs <project file> --close <n>` with this stage's number, and set `closed: true` only after its `ok:`, whose `next:` part names the stages that can start then: on a `problem:`, fix the project file and run it again.

**The last stage to close.** When every other stage is closed or dropped, hold each completion criterion of `## Spec` against the file once more, as step 1 of "Starting a stage" does, with this stage counted as closed. The final report names, before its follow-ups, each criterion that no stage met and whose line does not say that it is dropped, with the stage that left it. `Status: closed` says that the stages ended, not that every criterion is met.

When the developer drops a stage, first write "Dropped: <reason>" under its subheading in "Carried forward", then close its hub early as [cleanup.md](cleanup.md) says if it has one. A stage that needs a dropped stage cannot start until the developer changes the table. When they drop the project, set `Status: dropped`; a dropped project starts no stage.

Dropping a stage also takes its number out of `Order:`, in the edit that writes "Dropped:".

**A dropped stage that took a document.** What it did not do of it goes into the follow-ups of its own report before its hub closes: its close asks about it and hands it over like everything else. When it had no hub yet, `node <this skill's folder>/scripts/takeover.cjs <root>/_hub-canary/ <that stage's folder name> --project <project file>`, without `--take`, names it after `taken:`. Give the developer the line of that document, which its `handover.md` names: a session started with it says who took it, and goes on from it once the developer says so.
