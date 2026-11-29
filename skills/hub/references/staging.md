# Staging: a project too large for one hub

Read this when your estimate for a new project is over 12 PRs, when you start a stage of a project, when a hub's plan grows past 15 unmerged items, and when you close a stage. A hub is one session, and its context fills as PRs pass through it. A project too large for one hub is cut into **stages**, each run by its own hub in its own session, one at a time.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

Staging exists to keep each session small enough, and for no other reason. So cut the project into the fewest stages that pass the checks below. A stage is not a feature: one stage may deliver several things a user could get separately. The estimate is rough, so the developer confirms the stage table before anything starts, and may say the work is one hub after all.

## When to stage

Before you estimate, list `<root>/_hub/*.project.md`: when one is this project, go on from it ("Starting a stage") and cut nothing; when a file with your slug is another project, choose another slug. Estimate the PRs (the PR rules are at the end of the next section), counting only work that is not merged yet (a PR of this project that is already open counts as work that is not merged). Stage the work only when your estimate is over 12 PRs. Twelve or fewer is one hub, however many outcomes it has. The number of stages to aim for is the estimate divided by 12, rounded up. Use more only when a check below forces it, and say which check.

## Cutting the stages

A stage is a run of PRs in dependency order that ends at a point where the product is whole. Its outcome is one or two sentences saying what a user or an operator can do or see after its last PR that they could not before.

Check every stage. Move PRs between neighbouring stages until every answer is yes. When two rules pull apart, the checks come first, then the thin path in stage 1, then a boundary at a deploy wait:

1. **Whole at the end.** After its last PR merges, main is deployable and nothing half-built is in front of users: an entry point is complete, or hidden until a later stage. Something built in this stage that nothing uses yet (a table, a guard, a tool) is fine when it is invisible to users.
2. **Size.** It is 6 to 12 PRs. The last stage may be smaller, but not under 2: a single PR left over joins the stage before it. A stage may hold up to 15 only when 12 would leave it with nothing a user or an operator can do or see at its end. Over 15: split it.
3. **Merged code only.** It needs nothing from a later stage, and nothing from a PR that is still open when it starts, in this project or outside it. Work that waits on an open PR, in this project or outside it, goes into the latest stage that can hold it, and that stage's row names what it waits for.
4. **Questions.** The product questions that shape it are answered, or the developer can answer them when it starts. A question for someone else (infrastructure, security) is named with who answers it, in the row of the first stage it blocks.

One check is for the whole cut: every completion criterion of the spec (its C lines) is delivered by the end of some stage, and each stage's row lists the criteria it finishes. A criterion is listed in the stage at whose end it can be checked; one that several stages must each keep (a limit, an invariant) is listed in the first stage where it can be checked. Work the spec describes without any criterion is listed in its stage's row as "no criterion", and you ask the developer about it when they confirm the stages. Do not write a criterion yourself: a criterion you invent has no one who decided it.

Where to cut:

- Follow the dependency order of the PRs. A stage boundary goes between two PRs, where check 1 holds.
- Put the thinnest path a user can exercise through the main flow in stage 1, so the project is usable early. A half is a part of the project with its own user flow, whether or not it shares code with the other. When the project has two halves, the second half does not have to start at a stage boundary: its thin path goes in the stage where that half begins. When a half's own order puts what the user sees last, follow that order and place no thin path for it.
- **Prefer a boundary at a deploy wait.** When a PR can merge only after earlier PRs are deployed (dropping an old column, switching readers to a new version), a boundary just before it lets the deploy happen between two sessions. Name a wait at a boundary in the Deploy waits column of the stage before the boundary. When no boundary there passes checks 1 and 2, keep the wait inside the stage and name it in the row.
- Steps that are not PRs (running a migration, loading data, measuring a result) belong to the stage whose PRs they follow. List them in its row; they do not count toward its size.
- PRs in another repository (infrastructure) count like any other.
- Stages run in dependency order. Among stages that do not depend on each other, keep the order the spec presents the work in.

PR rules for the estimate: one PR has one outcome a reviewer can verify in one sentence and merges alone; at most 15 files / 300 changed lines; at most one risky area (a migration, a money or stock write, permissions, personal data, an irreversible send); mechanical moves separate from behaviour; tests ship with the code they test. A docs-only PR counts as one PR. Cut PRs in dependency order: mechanical prep, additive schema, domain logic, API contract, screens. List the PRs you expect in each stage by title only. Detailed PR planning happens when the stage starts, so the estimate may be off by a few PRs; a stage that turns out over 15 is handled as "A plan that grew" says.

## The project file

Only the session that discussed the project can see that discussion, so one file holds everything every stage needs: `<root>/_hub/<project-slug>.project.md`, in the `_hub` folder that holds the hub folders ([SKILL.md](../SKILL.md), "Hub folder"; on the Claude app, the folder [claude-app.md](claude-app.md), "Hub folder", names). Choose `<project-slug>` as you would a feature slug, and `<stage-slug>` as one or two words for the stage's outcome; both are lowercase English words joined by `-`. The project file is a file, not a folder, so no hub's folder can collide with it and the search for open hubs (`<root>/_hub/*/state.js`) does not see it. Show the developer the spec summary and the stage table, and write the file only once they confirm; then start stage 1. If they answer that one hub is enough, write no file, record the answer, with the estimate it was given for, as an `answered` decision, and go on as one hub: a file left behind would offer a stage to every later session. Every stage of a project runs in the runtime and on the computer that hold this file and the stages' hub folders: the other runtime keeps its `_hub` elsewhere. To go on elsewhere, the developer copies the file and the closed stages' folders first; tell them so when they ask.

- `Status: open`, `closed`, or `dropped`: one line at the top. Write `Status: open` when you create the file.
- `## Spec`: the same sections and IDs as `spec.md` ([SKILL.md](../SKILL.md), "Start or resume", step 2). Each open question names the stages it affects.
- `## Stages`: a table with the columns `#`, Outcome, Needs (the stages it follows, and what it waits for outside), PRs (titles and the estimate), Criteria (the C lines it finishes), Deploy waits and non-PR steps, and Hub folder (`<project-slug>-s<n>-<stage-slug>`: the stage's hub folder is `<root>/_hub/` followed by that name).
- `## Carried forward`: one subheading per stage, for what later stages must know: decisions, spec changes, work moved on.

A stage's state is not written in the table, because a hub from an older version of this skill may close a stage without updating the file. Read it from the hub folder, except that a stage whose subheading in "Carried forward" says it was dropped is dropped, whatever its folder shows. Otherwise: no folder means not started; a folder whose `state.js` does not say `closed: true` means running; `closed: true` means closed. A folder with no `state.js` is a start that was cut short: the stage counts as not started, and it starts in that folder. When you read a project file with `Status: open` whose stages are all closed or dropped, set `Status: closed`.

## Starting a stage

A stage can start when every stage it needs is closed and its hub folder does not exist yet or holds no `state.js`, and no other stage of the project is running (unless the developer asks to run both). Stage 1 starts in the session that cut the project, once the developer confirms the table. If that session ends before stage 1's folder exists, stage 1 starts like a later stage. Start every later stage only in a new session the developer opens ([Closing a stage](#closing-a-stage)).

When the developer asks for a stage that cannot start, name what it waits for (the stages it needs that are not closed, or the stage of the project that is running), offer to resume a running one or start a startable one, and build no folder.

Do not apply the bullets of "Is a hub worth it here?" ([SKILL.md](../SKILL.md)): the stage is a hub by decision. Then:

1. Write its `spec.md` from the project file's lines for this stage, the previous stages' entries under "Carried forward", and the follow-ups in the latest closed stage's `report.md` when it exists (a hub of an older version wrote none). Put those follow-ups, and every item of that stage that did not merge, under open questions, for the developer to decide whether this stage takes them. Lines that carry no stage (goal G, who W, decided policies P, not in this feature N, constraints K) are copied whole; flows F, completion criteria C, test scenarios T, and open questions Q go by the stage's row. The first line is `Project: <project-slug>.project.md · stage <n> of <total>`: the file's name only, so a documentation PR never holds a path on this computer.
2. Ask the developer, at every autonomy level, to confirm that each deploy wait in the rows of the stages this one needs, and each wait in this stage's Needs, is done, and record each wait they confirm under the stage's subheading in "Carried forward". An item that needs a wait they do not confirm stays `todo` with an `ext` naming the wait, and starts only once they confirm it. A contract-cleanup step ([splitting.md](splitting.md), "Where to cut", step 6) whose deploy they confirm now may go into this stage.
3. Read the latest closed stage's `protocol.md` and its `state.js` (`autonomy` and `workerCap`; set `lang` by [SKILL.md](../SKILL.md), "Language") for the "keep these?" question of step 4. Stage 1 has no closed stage before it and asks as a new hub does.
4. Go on with [SKILL.md](../SKILL.md), "Start or resume", as a new hub does from the preflight in step 1, with these changes: in step 2 read the repo, but keep the `spec.md` from step 1 above; in step 3 ask the spec-summary question for this stage's lines and its open questions (for stage 1, skip the spec-summary question: the developer confirmed it with the table), with "keep these?" in place of the standing-choices question; in step 4 plan only this stage's items; in step 5 add `project` (the project's name, as the dashboard shows it), `stage` (this stage's number), and `stages` (the number of stages, both integers) to `state.js`. When the repo keeps product specs ([splitting.md](splitting.md), "Where to cut", step 0), stage 1's documentation PR records the whole project spec, and each later stage's documentation PR updates that document.

## While a stage runs

A decision that affects a later stage goes into the project file's "Carried forward" as soon as it is made, together with `spec.md`. To tell what a later stage depends on, read the later stages' rows in the project file. A session may end at any point, and the next stage's hub reads only the file.

## A plan that grew

Skip this section when an answered decision in `state.js` says the developer keeps this work in one hub or declined a move, unless the count is now above the number that decision names.

When more than 15 items in lanes with `countsAsPr: true` are not merged yet, propose moving the fewest items that have not started, from the end of the dependency order, that bring this stage back to 12, and check that the stage still passes check 1 without them. Ask the developer to confirm, and record a refusal as an `answered` decision. Only a stage hub may decide the move itself at `high` (record it as a decision you took alone: [SKILL.md](../SKILL.md), "Autonomy levels"). A hub that was not part of a project asks at every autonomy level, `high` included, because its developer never agreed to staging.

When the developer confirms a move and this hub was not part of a project, first list `<root>/_hub/*.project.md` and choose a `<feature-slug>` that no file uses (never overwrite one), then write `<root>/_hub/<feature-slug>.project.md` in the form "The project file" gives (the move just confirmed is the developer's confirmation), from its `spec.md`, with itself as stage 1 under its own folder name, which it keeps; then add the `Project:` first line to `spec.md`, and `project`, `stage: 1`, and `stages` to `state.js`. Only then move the items.

Once the move is confirmed (at `high`, decided), remove each moved item from `state.js` and add it to the next stage's row in the project file, and write under this stage's "Carried forward", for each moved item, its title, the spec lines it implements, its open decisions, and the path of any handoff patch that names it. A criterion only moved items finish moves to that stage's row. In the last stage, the moved items become a new last stage: add its row, and set `stages` in `state.js` and `<total>` in the first line of `spec.md` to the new total.

## Closing a stage

Before you set `closed: true` ([cleanup.md](cleanup.md), "Closing the hub", step 3), update the project file's "Carried forward", checking it against the amendments in `spec.md` and the answered decisions in `state.js` and `log.md`. It names every item of this stage that did not merge (parked, dropped), every criterion of its row that is not met, and the follow-ups the final report will list. With the final report (step 4), if every stage is now closed or dropped, set `Status: closed`; otherwise end the report with the stages that can start now (when none can, say what each remaining stage waits for) and: "open a new session and run this skill". Never start the next stage yourself, at any autonomy level: a new session starts with an empty context, and the developer must confirm the deploys the stage waits for before the items that need them start. Never open its session yourself either (no `start_session`, no Orca worker or terminal for it), also when the developer asks in this session: tell them to open one.

When the developer drops a stage, first write "Dropped: <reason>" under its subheading in "Carried forward", then close its hub early as [cleanup.md](cleanup.md) says if it has one. A stage that needs a dropped stage cannot start until the developer changes the table. When they drop the project, set `Status: dropped`; a dropped project starts no stage.
