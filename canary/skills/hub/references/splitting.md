# Splitting work into PRs

Read this before you plan items, and again when a worker reports a diff over its budget. The repo's own PR rules (a PR workflow skill, CONTRIBUTING, `AGENTS.md`) come first where they are stricter.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## One PR is one unit

A unit has **one outcome a reviewer can verify in one sentence** ("after this PR, an admin can adjust a user's points with a reason") and **merges alone**: the base branch stays green and deployable, and the code already deployed keeps working on the new schema. Write that sentence as the item's `title`.

Check every candidate item. Split it when any answer is no:

1. Is its outcome one sentence without "and" joining two behaviours?
2. Can it merge alone, with the base branch green and deployable?
3. Is its estimate within the size target (≤ 15 files / 300 changed lines, counting hand-written code and tests, not lockfiles, generated files, or snapshots)?
4. Does it touch at most one risky area: a migration, a money or stock write, permissions, personal data, an irreversible send to users or outside systems (push, email, webhook)? A risky change goes in its own small PR so the review can focus on it. A guard that belongs to the same write (the lock or idempotency key on a balance update) is the same area and stays with it.
5. Is it all behaviour or all mechanical? Moves, renames, and formatting go in their own PR with no behaviour change, so the reviewer can check "nothing else changed". Regenerated files (an API client, a schema client) go with the change that causes them and do not count toward the size.
6. Do its tests ship with it? Tests are never a later PR (TDD, protocol rule 4).
7. Does it leave users with nothing half-built? Entry points users see (screens, routes, menus, buttons) land after every item the flow behind them needs (for example, the apply button waits for the sending job), or stay hidden until then.

Estimate before you start a worker: list the files the task's Scope names and count. Split over-target items now. The handoff patch (protocol rule 2) is for surprises found mid-work, not for planning.

## Where to cut

Cut along the dependency order, so each PR builds on merged PRs or on one open PR:

0. **Product doc**: when the repo keeps product specs, a docs-only PR records `spec.md` there first (it has no code, so its evidence is the repo's doc checks). Answers that arrive later are collected in `spec.md` and recorded by one more docs-only PR before the last item, not inside code PRs, so parallel PRs never edit the same doc. No code item waits for a docs PR by itself: its spec holds the `spec.md` lines it implements. Give the docs PR a lane of its own, and name it in an item's `after` only when a rule of the repo wants the document merged first or the item changes that document. In a stage hub the first stage's docs PR records the project's whole spec from the project file, without the `Project:` line, and a later stage's docs PR amends that document ([staging.md](staging.md)).
1. **Mechanical prep**: a move or rename the later PRs need (for example, a helper moved into a shared package).
2. **Schema expand**: additive migrations only (new tables, nullable or defaulted columns), alone in a PR.
3. **Domain logic** with its tests: services, rules, transactions. One risky area per PR.
4. **Contract**: API endpoints or events, with the regenerated client in the same PR. Generated files do not count toward the size.
5. **Screens**: the entry point last.
6. **Contract cleanup**: dropping old columns or code. It needs the earlier PRs *deployed*, not just merged. Keep it out of this run as a follow-up in the final report, unless the developer confirms the deploy during the run. In a stage hub, it may go into this run once the developer confirmed its deploy at the stage's start ([staging.md](staging.md), "Starting a stage", step 2).

A rename of something stored is expand → switch → contract: add the new name (and backfill), move the readers and writers to it, then drop the old name later (step 6). A rename in code only (an ORM field mapped to the old column) is a mechanical PR.

Walk the user's flow end to end (data → logic → API → screen → operations) and check that every step has an item. A missing step (for example, the read API a screen needs) is a new item, not a surprise for a worker.

## Size exceptions

- **Mechanical PR**: may exceed the file target (a move touching 29 imports) when `git diff -M --stat` shows only renames and one-line import changes. Say "mechanical" in its Scope; its evidence is the existing suite green before and after.
- **Known small overage**: an item 1-3 files over the target that cannot be cut without breaking "merges alone" may go ahead. Write its budget and the reason in the spec.
- Over the hard cap (30 files / 600 lines of behaviour): always split.

## Stacking and running in parallel

- An item **can start** when everything it needs is merged, or when it has exactly one unmerged dependency whose PR has green CI, or for which no CI runs ([no-ci.md](no-ci.md)); it then stacks on that PR's branch. (Status `ready` on the dashboard means something else: reviewed, approved, and green, waiting for the merge.)
- **The reviewed head.** An item stacks only on a PR whose head holds the lines a review passed. Right before each start, at every level, from the loop, a resume or a wake, with green CI or with none ([no-ci.md](no-ci.md)), run `node <this skill's folder>/scripts/startcheck.cjs <hub> <item-id> <repo path>`: it reads in `state.js` what the item waits for, and asks GitHub for the head of the PR it would stack on. Start the item only on an `ok:` it printed in this turn. `held:` and `cannot check:` leave the item in `todo`: write the reason into its `ext`, start nothing on that branch, and run it again after the next event; when the head holds lines no review passed, those lines go to review first ([walkthrough.md](walkthrough.md), "Changes after the approval"). Your own reading of the head, of a message or of `state.js` never stands in for it, and no flag passes over it.
- Keep stacks at most two deep (`<baseBranch> ← A ← B`). A third level waits until A merges, because each level multiplies rebases.
- An item with two unmerged dependencies waits.
- Two items that change the same file (a schema file, a shared transaction, a generated client, a route table) do not run at the same time unless one stacks on the other. Append-only registries (an error-code list, an index export) are fine in parallel; the second PR rebases.
- Among items that can start, start first the one that most other items wait for, then the riskiest (it needs the most review), then the smallest.
- **How long their checks take.** The full checks of this machine take turns, and each `verified` says how long one took. Between two items that nothing above tells apart, start first the one whose full check is shorter, as the checks of its kind were before in this hub, so that its result does not wait behind a long one.

## How many workers at once

Speed comes first: run as many workers as there are items that can go in parallel without overlapping, because each independent lane that waits is time lost. Overlap, not the developer's reading pace, is what makes parallel work expensive: two workers touching the same files or the same flow pay for it in conflicts, rebases, and new review rounds.

- **The cap** (`workerCap`) is a ceiling on the workers at work at once, and you never ask for it. Under it, run as many workers as there are items that can start now and are independent of each other (the rules above: no unmerged dependency beyond one green parent, no shared file, stacks at most two deep).
  - Without a number from the developer, the ceiling comes from the machine: `node <this skill's folder>/scripts/ceiling.cjs <hub>` prints it and what set it. It is half its cores, at least 2 and at most 4, and fewer when the memory that is available or the workers of other open hubs leave less room. Write it as `workerCap`, with `workerCapBy: "machine"`, when you fill `state.js` (start.md, step 5).
  - A number the developer names, before the start (an S line in `spec.md`), in their answer to the plan, or at any time later, is the ceiling from then on: write it as `workerCap`, with `workerCapBy: "developer"`, and, in their words, as an S line of `spec.md`, and say so. They know what you cannot see: what else runs on this machine, and how fast they want the account's usage spent. Run the script with `--named <n>` then: it never lowers the number, and where its line says "above", tell the developer once, with its reason, and keep their number.
  - When the developer takes their number back ("decide it yourself", "as many as the computer carries"), the machine sets the ceiling again: write `workerCapBy: "machine"`, and as `workerCap` the number `ceiling.cjs` prints without `--named`, or the number of workers at work when that is higher: nobody is stopped for it. The S line of `spec.md` then says, in their words, that the number was taken back.
  - A `workerCap` that `state.js` already holds when you resume is the ceiling in force: keep it, and do not work it out again. A new stage takes over only a number that the developer named ([staging.md](staging.md), "Starting a stage", step 3). One without `workerCapBy` is from an older version: add nothing, and the machine holds no start of that hub.
  - Never go over the ceiling or change it by yourself, at any level, except upward ("What the machine carries now"). The plan message names it, and that another number changes it (start.md, "The work plan"). When an independent item is held only by the ceiling while checks pass at their usual time, log it once, and say it in your next checkpoint message or the final report.
- **A free place.** While a place under the ceiling is free, an item that waits for nothing starts, and the `ext` of each of the others says what it waits for, in words the developer can check ("Starts once N6 is merged"): write it again when that changes.
  - When a place stays free for 10 minutes while an item waits, the sync asks you once, with "hub: overdue" ([SKILL.md](../SKILL.md), "Loop"), and again only when the items that come next change, also because one of them started, or when one they wait for is merged or ready.
  - **When to look.** After every event you handle, not only a merge or a `worker_done`: a `pr-open` or `ci-green` status, a report, an approval, a merge, an answered decision, a park or a drop, a changed ceiling or level, an item that became `blocked`, a worker you just started, a worker that ended. Also as the last step of a resume and of the steps after a compaction, and before you end a turn to wait. Each time, count the places first: `node <this skill's folder>/scripts/startcheck.cjs <hub>` prints how many are free under the ceiling, which items hold the others, and which come next. Then hold the items in `todo` in `state.js` against the rules above, and start each one that can start by step 6 of [start.md](start.md), until no place is free or none can start. The sync's wake is what is left when you did not look, never the moment to wait for.
  - **Count after the edit.** The count says what `state.js` says. After a worker's start or end, write it into `state.js` first (the row's tone, the item's status), then count: a count taken before that edit still gives the place to a worker that ended, and the item that waits for the place is passed over until the sync's wake. A line that ends with `count again` means that the sync saw a `worker_done` that `state.js` does not hold yet: write the end, and count again. After an end, go through the `next:` of that count at once, each item by step 6, before what else the event asks for that can wait (a comment, a card, a message to the developer).
  - **One `ok:`, one start, within 60 seconds.** An `ok:` of `startcheck.cjs` holds the item's place for 60 s and says so. The script keeps it in `starts.json`, and holds every other item that would need that place until `state.js` shows the start or the `ok:` ran out. So never ask for the `ok:` of several items and start them afterwards: check one, start it by step 6, then check the next. An `ok:` older than 60 s is none: run the check again before you set the item `active`. The script also holds an item for which the sync found a worker in the Run that `state.js` does not name: record that worker ("Once each" below).
  - **A PR that just opened.** With checks that run, the item behind it waits for them, and that wait loses no place: the worker's `ci-green` status or its report is the next look. When `gh pr checks <n>` shows no check at `pr-open`, and an item in `todo` waits for nothing but this PR, read the table of [no-ci.md](no-ci.md) now, not at the worker's report, which comes minutes later (its "Before the worker's report"). Only **No CI runs here** lets the item start, and only on the `ok:` of `startcheck.cjs` ("The reviewed head" above). For every other case do nothing of that file yet, and do not reopen the PR: the worker's report starts that.
  - **Once each.** An item starts only from `todo`, and step 6 sets it `active` in `state.js` before its worktree exists: read `state.js` before each start, and after a resume or a compaction start none before the worker list is reconciled. An item past `todo`, or one whose branch has a worktree or a worker in `orca worktree list` or `worker-list`, has started: record that worker, and never start a second one.
  - **Never to fill a place.** A free place is no reason to cut a new item, to split one, to start one before its condition holds, or to pass over what holds a start: an unmerged dependency, a shared file, the stack depth, the ceiling, what the machine carries, backpressure, an open decision, `PLAN`, or something only one worker can use at a time (a device, a port, a test database). When nothing can start, the place stays free and each `ext` says why.
- **Backpressure.** Count the items waiting for the developer: status `walk`, plus `ready` items on `<baseBranch>` whose merge they have not approved yet (the Walkthrough and Merge rows of the dashboard's to-do list), plus, at `very-low`, items with an open `CODE-<item-id>` decision ([code-review.md](code-review.md)). When that count reaches the cap, start no new worker; log once that new workers wait for n items the developer must check ("New workers held: <n> items wait for the developer"). Workers already running carry on. Start the next item when the count drops below the cap. Below that, waiting items never hold back an independent item.
- **Holding back under the ceiling.** At every level, without asking, start no new worker in these two cases; workers already running carry on:
  - while a check times out under load, in a running worker's own run or in CI: log it once ("New workers held: checks time out"), and start again once the checks pass at their usual time;
  - after running items conflicted twice (two rebases in a row that resolved conflicts between them): they were not independent. Log it once ("New workers held: <ids> conflicted"), and start again once you re-cut them or one of them merged.
- **What the machine carries now.** The free memory and the other hubs change while you run. With `workerCapBy: "machine"`, `startcheck.cjs` reads them at each count and each start: a `machine:` part in its `places:` line says why fewer places are free than the ceiling leaves, and a `held:` that names the machine starts nothing. With no worker of yours at work, one may always start.
  - A `ceiling:` part in that line names a number above `workerCap`. When one of `next:` waits for nothing but a place, write that number as `workerCap`, keep `workerCapBy: "machine"`, log it, and start. The ceiling never goes down: what the machine does not carry later is held as above.
  - Write into the item's `ext` what it waits for, with the numbers of that line: "Starts once this machine has room: 3.9 GB of memory are free, and one more worker needs 4".
  - Nothing tells you when the machine has room again. Before you end your turn, set `lookAgain` 30 minutes ahead, unless an earlier one stands ([SKILL.md](../SKILL.md), "Loop"), and count again then and after every event.
  - The sync counts places by the ceiling alone, so its "hub: overdue" can name such an item once: run the check, and leave the item in `todo` while it is still held.

## Writing the plan into state.js

- A **lane** is a dependency chain: the dashboard draws an arrow between consecutive items, so each item in a lane waits for the one before it. Independent work goes in separate lanes.
- When one item feeds several, put it at the end of its own lane and list it in the dependent items' `after` (`after: ["N3"]`): the page links each dependent card to it.
- Each item: `id` (ASCII letters, digits, `-`, `_`: the walkthrough link and file names need it), `title` (the outcome sentence), `base`, `risk` (a list, also for one: the risky area in the developer's words, `["migration"]`), `ext` (what it waits for, as one short sentence: [dashboard.md](dashboard.md)).
- A job that ends without a pull request, such as a review in a session of its own that ends in a report, or a check after other items merged, is an item with `pr: false`, in a lane with `countsAsPr: true`; `after` names the items it waits for. It takes a place while it runs and holds the close while it is open, and is in neither count of [staging.md](staging.md), "Stage review", whose limit never holds its start. When its worker has reported and you have read the report, write the result in `done`, and set `status: "merged"` and its worker row's `tone: "done"`: the page calls it finished. Never mark a parked pull request this way.
- Each item names the `spec.md` lines it implements (completion criteria, test scenarios). Every completion criterion belongs to some item; one that belongs to none is a missing item.
- `flowSummary`: the lanes in the order they unblock each other, for example "Earlier merges → Base lane → UI lane". The page shows it after the Work flow heading.
- Before you add an item to a plan that runs, by a split, a missing step or new work, read [staging.md](staging.md), "Stage review".

## Example

Feature "Wishlist" (save products to a wishlist), with a shared price formatter that has to move:

| Lane | Item | Outcome (title) | Base | Risk |
|---|---|---|---|---|
| Prep | W0 | Move the price formatter into the shared package (mechanical, 24 files) | main | |
| Base | W1 | Add the wishlist table | main | migration |
| Base | W2 | Build the rules for adding, removing, and listing wishlist items as a service | W1's branch, stacked once W1 has green CI | concurrency |
| Base | W3 | Expose the wishlist API (with the client regenerated) | W2's branch once W1 merged (two deep at most) | |
| UI | W4 | Add the wishlist button to the product screen and the My wishlist screen | main after W3 and W0 merge | |

W0 and W1 start together (two independent items can start, under a ceiling of 4; W2 waits for W1). W4 waits for two parents, so it waits for both to merge instead of stacking.
