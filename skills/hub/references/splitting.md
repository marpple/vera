# Splitting work into PRs

Read this before you plan items, and again when a worker reports a diff over its budget. The repo's own PR rules (a PR workflow skill, CONTRIBUTING, `AGENTS.md`) come first where they are stricter.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

## One PR is one unit

A unit has **one outcome a reviewer can verify in one sentence** ("after this PR, an admin can adjust a user's points with a reason") and **merges alone**: main stays green and deployable, and the code already deployed keeps working on the new schema. Write that sentence as the item's `title`.

Check every candidate item. Split it when any answer is no:

1. Is its outcome one sentence without "and" joining two behaviours?
2. Can it merge alone, with main green and deployable?
3. Is its estimate within the size target (≤ 15 files / 300 changed lines, counting hand-written code and tests, not lockfiles, generated files, or snapshots)?
4. Does it touch at most one risky area: a migration, a money or stock write, permissions, personal data, an irreversible send to users or outside systems (push, email, webhook)? A risky change goes in its own small PR so the review can focus on it. A guard that belongs to the same write (the lock or idempotency key on a balance update) is the same area and stays with it.
5. Is it all behaviour or all mechanical? Moves, renames, and formatting go in their own PR with no behaviour change, so the reviewer can check "nothing else changed". Regenerated files (an API client, a schema client) go with the change that causes them and do not count toward the size.
6. Do its tests ship with it? Tests are never a later PR (TDD, protocol rule 4).
7. Does it leave users with nothing half-built? Entry points users see (screens, routes, menus, buttons) land after every item the flow behind them needs (for example, the apply button waits for the sending job), or stay hidden until then.

Estimate before you start a worker: list the files the task's Scope names and count. Split over-target items now. The handoff patch (protocol rule 2) is for surprises found mid-work, not for planning.

## Where to cut

Cut along the dependency order, so each PR builds on merged PRs or on one open PR:

0. **Product doc**: when the repo keeps product specs, a docs-only PR records `spec.md` there first (it has no code, so its evidence is the repo's doc checks). Answers that arrive later are collected in `spec.md` and recorded by one more docs-only PR before the last item, not inside code PRs, so parallel PRs never edit the same doc. In a stage hub the first stage's docs PR records the project's whole spec from the project file, without the `Project:` line, and a later stage's docs PR amends that document ([staging.md](staging.md)).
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

- An item **can start** when everything it needs is merged, or when it has exactly one unmerged dependency whose PR has green CI; it then stacks on that PR's branch. (Status `ready` on the dashboard means something else: reviewed, approved, and green, waiting for the merge.)
- Keep stacks at most two deep (`main ← A ← B`). A third level waits until A merges, because each level multiplies rebases.
- An item with two unmerged dependencies waits.
- Two items that change the same file (a schema file, a shared transaction, a generated client, a route table) do not run at the same time unless one stacks on the other. Append-only registries (an error-code list, an index export) are fine in parallel; the second PR rebases.
- Among items that can start, start first the one that most other items wait for, then the riskiest (it needs the most review), then the smallest.

## How many workers at once

Speed comes first: run as many workers as there are items that can go in parallel without overlapping, because each independent lane that waits is time lost. Overlap, not the developer's reading pace, is what makes parallel work expensive: two workers touching the same files or the same flow pay for it in conflicts, rebases, and new review rounds.

- **The cap** (`workerCap`) is the number of items that can start now and are independent of each other (the rules above: no unmerged dependency beyond one green parent, no shared file, stacks at most two deep), limited only by what the machine and CI hold: workers whose checks run at the same time without timing out or queueing for long. Propose it with the standing choices (start.md, step 3; estimate the independent items from the spec, and correct it after the plan in start.md step 4 in your next message) and let the developer set it. Without an answer, use that number, at most 4.
- **Backpressure.** Count the items waiting for the developer: status `walk`, plus `ready` items on `main` (the Walkthrough and Merge rows of the dashboard's to-do list), plus, at `very-low`, items with an open `CODE-<item-id>` decision ([code-review.md](code-review.md)). When that count reaches the cap, start no new worker; log once that new workers wait for n items the developer must check ("New workers held: <n> items wait for the developer"). Workers already running carry on. Start the next item when the count drops below the cap. Below that, waiting items never hold back an independent item.
- **Adjusting.** At a checkpoint message, propose a change, and change `workerCap` only when the developer agrees:
  - up when an independent item is held only by the cap and the machine and CI keep up (no check timing out, no long CI queue);
  - down when running items keep conflicting (two rebases in a row that resolved conflicts between them: they were not independent, so re-cut them), or when checks start timing out or queueing.

## Writing the plan into state.js

- A **lane** is a dependency chain: the dashboard draws an arrow between consecutive items, so each item in a lane waits for the one before it. Independent work goes in separate lanes.
- When one item feeds several, put it at the end of its own lane and list it in the dependent items' `after` (`after: ["N3"]`): the page links each dependent card to it.
- Each item: `id` (ASCII letters, digits, `-`, `_`: the walkthrough link and file names need it), `title` (the outcome sentence), `base`, `risk` (the risky area in the developer's words), `ext` (what it waits for, as one short sentence: [dashboard.md](dashboard.md)).
- Each item names the `spec.md` lines it implements (completion criteria, test scenarios). Every completion criterion belongs to some item; one that belongs to none is a missing item.
- `flowSummary`: the lanes in the order they unblock each other, for example "Earlier merges → Base lane → UI lane". The page shows it after the Work flow heading.

## Example

Feature "Wishlist" (save products to a wishlist), with a shared price formatter that has to move:

| Lane | Item | Outcome (title) | Base | Risk |
|---|---|---|---|---|
| Prep | W0 | Move the price formatter into the shared package (mechanical, 24 files) | main | |
| Base | W1 | Add the wishlist table | main | migration |
| Base | W2 | Build the rules for adding, removing, and listing wishlist items as a service | W1's branch, stacked once W1 has green CI | concurrency |
| Base | W3 | Expose the wishlist API (with the client regenerated) | W2's branch once W1 merged (two deep at most) | |
| UI | W4 | Add the wishlist button to the product screen and the My wishlist screen | main after W3 and W0 merge | |

W0 and W1 start together (cap 2: two independent items can start; W2 waits for W1). W4 waits for two parents, so it waits for both to merge instead of stacking.
