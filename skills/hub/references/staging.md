# Staging: a project too large for one hub

Read this when your estimate for a new project is over 12 PRs, when you start a stage of a project, when a hub's plan grows past 15 open items, and when you close a stage. A hub is one session, and its context fills as PRs pass through it. A project too large for one hub is cut into **stages**, each run by its own hub in its own session, one after the other.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

Staging exists to keep each session small enough, and for no other reason. So cut the project into the fewest stages that pass the checks below. A stage is not a feature: one stage may deliver several things a user could get separately. The estimate is rough, so the developer confirms the stage table before anything starts, and may say the work is one hub after all.

## When to stage

Estimate the PRs first (the PR rules are at the end of the next section), counting only work that is not merged yet. Stage the work only when your estimate is over 12 PRs. Twelve or fewer is one hub, however many outcomes it has. The number of stages to aim for is the estimate divided by 12, rounded up. Use more only when a check below forces it, and say which check.

## Cutting the stages

A stage is a run of PRs in dependency order that ends at a point where the product is whole. Its outcome is one or two sentences saying what a user or an operator can do or see after its last PR that they could not before.

Check every stage. Move PRs between neighbouring stages until every answer is yes. When two rules pull apart, the checks come first, then the thin path in stage 1, then a boundary at a deploy wait:

1. **Whole at the end.** After its last PR merges, main is deployable and nothing half-built is in front of users: an entry point is complete, or hidden until a later stage. Something built in this stage that nothing uses yet (a table, a guard, a tool) is fine when it is invisible to users.
2. **Size.** It is 6 to 12 PRs. The last stage may be smaller, but not under 2: a single PR left over joins the stage before it. A stage may hold up to 15 only when 12 would leave it with nothing a user or an operator can do or see at its end. Over 15: split it.
3. **Merged code only.** It needs nothing from a later stage, and nothing from a PR that is still open when it starts, in this project or outside it. Work that waits on an open PR goes into the latest stage that can hold it, and that stage's row names what it waits for.
4. **Questions.** The product questions that shape it are answered, or the developer can answer them when it starts. A question for someone else (infrastructure, security) is named with who answers it, in the row of the first stage it blocks.

One check is for the whole cut: every completion criterion of the spec (its C lines) is delivered by the end of some stage, and each stage's row lists the criteria it finishes. A criterion that several stages must each keep (a limit, an invariant) is listed in the first stage that establishes it. Work the spec describes without any criterion is listed in its stage's row as "no criterion", and you ask the developer about it when they confirm the stages. Do not write a criterion yourself: a criterion you invent has no one who decided it.

Where to cut:

- Follow the dependency order of the PRs. A stage boundary goes between two PRs, where check 1 holds.
- Put the thinnest path a user can exercise through the main flow in stage 1, so the project is usable early. When the project has two unrelated halves, the second half does not have to start at a stage boundary: its thin path goes in the stage where that half begins.
- **Prefer a boundary at a deploy wait.** When a PR can merge only after earlier PRs are deployed (dropping an old column, switching readers to a new version), a boundary just before it lets the deploy happen between two sessions. When no boundary there passes checks 1 and 2, keep the wait inside the stage and name it in the row.
- Steps that are not PRs (running a migration, loading data, measuring a result) belong to the stage whose PRs they follow. List them in its row; they do not count toward its size.
- PRs in another repository (infrastructure) count like any other.
- Stages run in dependency order. Among stages that do not depend on each other, keep the order the spec presents the work in.

PR rules for the estimate: one PR has one outcome a reviewer can verify in one sentence and merges alone; at most 15 files / 300 changed lines; at most one risky area (a migration, a money or stock write, permissions, personal data, an irreversible send); mechanical moves separate from behaviour; tests ship with the code they test. A docs-only PR counts as one PR. Cut PRs in dependency order: mechanical prep, additive schema, domain logic, API contract, screens. List the PRs you expect in each stage by title only. Detailed PR planning happens when the stage starts, so the estimate may be off by a few PRs; a stage that turns out over 15 is re-cut then.

## The project file

Only the session that discussed the project can see that discussion, so write everything every stage needs into one file before the first stage starts: `<root>/_hub/<project-slug>.project.md` ([SKILL.md](../SKILL.md), "Hub folder", for `<root>`). It is a file, not a folder, so no hub's folder can collide with it and the search for open hubs (`<root>/_hub/*/state.js`) does not see it. Write it first, show the developer the spec summary and the stage table, and start stage 1 only once they confirm. If they answer that one hub is enough, do not write the file.

- `Status: open`, `closed`, or `dropped`: one line at the top.
- `## Spec`: the same sections and IDs as `spec.md` ([SKILL.md](../SKILL.md), "Start or resume", step 2). Each open question names the stages it affects.
- `## Stages`: a table with the columns `#`, Outcome, Needs (the stages it follows, and what it waits for outside), PRs (titles and the estimate), Criteria (the C lines it finishes), Deploy waits and non-PR steps, and Hub folder (`<project-slug>-s<n>-<stage-slug>`).
- `## Carried forward`: one subheading per stage, for what later stages must know: decisions, spec changes, work moved on.

A stage's state is not written in the table, because a hub from an older version of this skill may close a stage without updating the file. Read it from the hub folder: no folder means not started; a folder whose `state.js` does not say `closed: true` means running; `closed: true` means closed.

## Starting a stage

A stage can start when every stage it needs is closed and its hub folder does not exist yet. Start it only in a new session the developer opens ([Closing a stage](#closing-a-stage)). Then:

1. Write its `spec.md` from the project file's lines for this stage and the previous stages' entries under "Carried forward". The first line is `Project: <project-slug>.project.md · stage <n> of <total>`: the file's name only, so a documentation PR never holds a path on this computer.
2. Ask the developer to confirm that each deploy wait in the previous stage's row is done. A contract-cleanup step ([splitting.md](splitting.md), "Where to cut", step 6) whose deploy they confirm now may go into this stage.
3. Read the previous stage's `protocol.md` and its `state.js` (`autonomy`, `workerCap`, `lang`) and ask once "keep these?" in place of the standing-choices question. Stage 1 has no previous stage and asks as a new hub does.
4. Build the folder as a new hub does ([SKILL.md](../SKILL.md), "Start or resume"), with `project`, `stage`, and `stages` in `state.js`. Do not apply "Is a hub worth it here?" again: the stage is a hub by decision. Stage 1's documentation PR records the whole project spec; a later stage's updates that document.

## While a stage runs

A decision that affects a later stage goes into the project file's "Carried forward" as soon as it is made, together with `spec.md`. A session may end at any point, and the next stage's hub reads only the file.

## A plan that grew

When more than 15 items are not merged yet, ask the developer to confirm moving the items that have not started into the next stage (at `high`, decide it yourself and report it). Remove each moved item from `state.js` and record it in the project file's stage table. A hub that was not part of a project writes `<feature-slug>.project.md` now, records itself as stage 1, and keeps its folder name.

## Closing a stage

After the closing steps in [cleanup.md](cleanup.md), update the project file's "Carried forward". If this was the last stage, set `Status: closed`. End the final report with the stages that can start now and: "open a new session and run this skill". Never start the next stage yourself, at any autonomy level: a new session starts with an empty context, and the developer must confirm the deploys the stage waits for before it begins.
