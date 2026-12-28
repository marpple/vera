"use strict";
// Keeps true what the hub does when a line of spec.md changes after the plan (references/spec-change.md), and that a project cut
// into stages loses no completion criterion between them (references/staging.md). The skill said that spec.md is "amended when the
// developer decides something" and nothing about the items the line touches: a worker's task spec holds the spec lines word for
// word, the reviewer reads that file, and only a level change or a new protocol ever wrote it again. A starting stage asked about
// what the latest closed stage left, so a criterion that two stages in a row did not meet stood in no row and in no question.
// Read in both channels, since the text is shared.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// The words the worker protocol gives a meaning when a message from the hub starts with them, or holds them (PARKED, rule 6c).
const PROTOCOL_WORDS = ["REVIEW:", "APPROVED", "QUESTION:", "FIX-DOC:", "CHANGES:", "PARKED", "WAIT", "COMMIT", "UNCOMMIT", "CODE-CHANGES:", "AUTONOMY:"];

for (const [channel, folder] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) {
  const read = f => fs.readFileSync(path.join(__dirname, "..", folder, f), "utf8");
  // The Canary experiment stage-review has the section "Stage review" in place of "A plan that grew", keeps a stage's number for good, and holds the
  // order the stages run in on the line `Order:`. Its patch gives the passages below that name the old section the wording that fits it.
  const stable = channel === "Stable", grew = stable ? "A plan that grew" : "Stage review";
  const section = (f, name) => (read(f).split(`\n## ${name}\n`)[1] || "").split("\n## ")[0];
  const change = () => read("references/spec-change.md");
  const row = start => change().split("\n").find(l => l.startsWith(`| ${start}`)) || "";
  const message = () => (change().match(/\n```text\n([\s\S]*?)\n```\n/) || [])[1] || "";

  test(`${channel}: SKILL.md sends the hub to spec-change.md, and its notes for the plan stay its own`, () => {
    const runs = read("SKILL.md").split("\n").find(l => l.startsWith("**While it runs.**")) || "";
    assert.match(runs, /When a line of `spec\.md` changes, read \[spec-change\.md\]\(references\/spec-change\.md\)\./);
    const file = read("SKILL.md").split("\n").find(l => l.startsWith("| `spec.md` |")) || "";
    assert.match(file, /amended with your notes for the plan \(H lines\), the rest by spec-change\.md \|$/);
    assert.match(change(), /^Read this when a line of `spec\.md` changes, is added, or no longer holds after the plan is written: the developer decides something else, an answer changes more than its own question, or a worker or a reviewer shows that a line cannot hold\./m);
    assert.match(change(), /^Do the four steps in order\. `spec\.md` and `state\.js` hold the change before any message goes to a worker/m);
    // A change to the plan alone stays what it was: the hub's, with no approval (start.md, "The work plan").
    assert.match(change(), /A change to the plan alone, with every line as it was \(an item added, split, or cut\), is not this file's: it is yours, needs no approval/);
    // A move to another stage is asked about (staging.md, "A plan that grew"), so it is not among the changes that need no approval.
    assert.ok(change().includes(`An item that moves to another stage is [staging.md](staging.md)'s, "${grew}".`), "a move is the staging reference's");
    if (stable) {
      assert.match(change(), /needs no approval, and you say it in your next message \(\[start\.md\]\(start\.md\), "The work plan"\)\./);
      assert.match(section("references/staging.md", grew), /Ask the developer to confirm, and record a refusal as an `answered` decision\./);
    } else {
      assert.ok(change().includes('needs no approval, and [staging.md](staging.md), "Stage review", says what to check first and how the developer learns of it ([start.md](start.md), "The work plan").'));
      assert.ok(section("references/staging.md", grew).includes("\n| Move it to the next row | the developer confirms |"), "a move is confirmed below high");
      assert.doesNotMatch(change() + read("references/staging.md"), /A plan that grew/);
    }
    assert.match(read("references/start.md"), /Items added or cut again later in the run need no new approval/);
  });

  test(`${channel}: what is built is the developer's line at every level, and at high an item that cannot follow it is blocked`, () => {
    const whose = section("references/spec-change.md", "1. Whose line it is");
    assert.match(whose, /\*\*The developer's\.\*\* Every line that says what is built or what they decided: the goal, who it is for, the flows, the policies, the completion criteria, the test scenarios, what is not in this feature, and the constraints\. Only their own words change one/);
    assert.match(whose, /When a worker, a reviewer, or the code shows that one cannot hold, ask them as you ask a product decision, with the line in the question\./);
    assert.match(whose, /Only their own words change one \(\[SKILL\.md\]\(\.\.\/SKILL\.md\), "Who can approve"\)/);
    assert.match(whose, /\*\*At `high` too\.\*\* There you answer what is still open \(a Q line\) by your recommendation, and you never change a line they confirmed, also when a worker's `question` or a reviewer's finding asks for it \(\[SKILL\.md\]\(\.\.\/SKILL\.md\), "Autonomy levels"\)\./);
    // "Autonomy levels" is the only place the rule about a level lives, and the two steps that decide at high point there or say it:
    // without the exception in them, a worker's question about a confirmed line is a product decision the hub answers alone.
    const levels = section("SKILL.md", "Autonomy levels");
    assert.match(levels, /\n\| Product decisions \|[^\n]*\| you answer by your recommendation and record it; a confirmed line: spec-change\.md \|\n/);
    assert.match(read("SKILL.md"), /Product or cross-owner contract \(at `high`, decide it: "Autonomy levels"\)/);
    assert.match(section("references/review.md", "After the verdict"), /at `high`, decide it by your recommendation and record it as a decision taken alone\. One that says a line the developer confirmed cannot hold goes to them at every level \(\[spec-change\.md\]\(spec-change\.md\), "1\. Whose line it is"\)\./);
    assert.match(whose, /An item that cannot be built as such a line says is `blocked`, with the line and what stands against it in its `ext`: report it, and the other items go on\./);
    // A finding that blocked twice is overruled at high, technical or not: not one that is right about a confirmed line, or the
    // hub would merge code that leaves the line undone and never have changed the line.
    const never = section("references/review.md", "After the verdict").split("\n").find(l => l.startsWith("   - One that is right that the code leaves undone")) || "";
    assert.strictEqual(never, '   - One that is right that the code leaves undone what a line the developer confirmed says is never overruled by this step, at any level: it goes to the worker (step 4), and when it also blocked the round before, the item is `blocked` as for a severe one ([spec-change.md](spec-change.md), "1. Whose line it is").');
    assert.ok(whose.includes("**Yours.** A note for the plan (an H line), whenever you learn something a later item needs. It needs no decision and no message: of the steps below, only step 2 is for it."), "a note for the plan");
    assert.match(whose, /\n- An open question \(a Q line\) is answered as the `question` row of the Loop says, and a standing choice \(an S line\) changes by its own rule \(\[SKILL\.md\]\(\.\.\/SKILL\.md\), "Autonomy levels"\)\./);
    assert.match(whose, /Neither is this file's, unless the answer changes one of the developer's lines\./);
    // What the developer reads about the level says it too.
    assert.match(fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8"), /\| the hub decides by its recommendation and records it, and changes no line you confirmed \|/);
  });

  test(`${channel}: the line is edited in place, and no ID is used a second time`, () => {
    const write = section("references/spec-change.md", "2. Write it where it stands");
    assert.match(write, /Edit the line in place and keep its ID, so that `spec\.md` always reads as what holds now/);
    assert.match(write, /A line that no longer holds keeps its ID and says so/);
    // A stage's spec.md holds its own row's lines, so its next number is a later stage's line in the project file.
    assert.match(write, /A new line takes the next number of its section\. In a stage hub that is the next number in the project file's `## Spec`, which holds the lines of every stage: the stage's `spec\.md` holds only its own\./);
    assert.match(write, /No ID is used a second time: task specs, walkthroughs, and verdicts cite it\./);
    assert.match(write, /The docs PR before the last item records the line in the repo, with the answers that arrived later/);
    assert.match(write, /In a stage hub, make the same edit in the project file \(\[staging\.md\]\(staging\.md\), "While a stage runs"\)\./);
  });

  test(`${channel}: the items are found in the task specs, where the template's own IDs do not count`, () => {
    const find = section("references/spec-change.md", "3. Find the items");
    assert.match(find, /`grep -lw '<ID>' <hub>\/specs\/\*\.md` names the task specs that hold the ID/);
    assert.match(find, /An item counts when the line stands in its `## Spec` part: the walkthrough template at the end of every task spec names IDs of its own\./);
    // The reason for that sentence: the template every task spec ends with holds an ID as its example.
    assert.match(read("references/walkthrough.md"), /spec: \[ \{ id: "C3", /);
    assert.match(read("references/worker-spec.md"), /\n## Spec\n<the lines of <hub>\/spec\.md this PR implements, copied word for word/);
    assert.match(find, /\*\*The plan\.\*\* Check it as \[splitting\.md\]\(splitting\.md\), "Writing the plan into state\.js", does\./);
    assert.match(find, /A criterion that is new or changed belongs to an item, in this hub or, in a stage hub, in the row of a later stage\./);
    // The template copies three kinds of line, so no grep finds the item a flow or a constraint belongs to.
    assert.match(read("references/worker-spec.md"), /copied word for word: its completion criteria, test scenarios, and the decided policies they rely on>/);
    assert.match(find, /A task spec need not hold the goal, a flow, a constraint, or what is not in the feature \(\[worker-spec\.md\]\(worker-spec\.md\)\): for such a line, read the `## Scope` and the `## Rules` of each started item and say which ones it changes\./);
    assert.match(find, /\*\*Not started\.\*\* Read the plan in `state\.js` for the items in `todo` that were to build the line\./);
    assert.match(find, /An item that only a dropped line asked for is parked or dropped \(\[cleanup\.md\]\(cleanup\.md\), "Parking or dropping an item"\)\./);
  });

  test(`${channel}: the change is an answered decision, and the task spec is written again before its worker is told`, () => {
    const tell = section("references/spec-change.md", "4. Record it, then tell each item");
    assert.match(tell, /Record the change as an `answered` decision in `state\.js`: the open one that asked about the line when there is one, otherwise a new one at the end of `decisions`, with the line's ID as `id`, their words as `answer`, and the items of step 3 as `items`\./);
    // Two real hubs met a line that changed twice: one recorded it under another line's ID, the other removed the first record.
    assert.match(tell, /One change may touch several lines: the decision takes the ID of the line their words change, and its `text` names the lines that changed with it\./);
    assert.match(tell, /A line that changes a second time gets a second decision under the same ID\. Never rewrite or remove the earlier one: each holds what the line said before its change\./);
    assert.match(tell, /Its `text` says what changed and what the line said before\./);
    assert.match(tell, /Then, for each started item that is not merged, write its task spec again: the lines of its `## Spec` part, and with them `## Scope` and `## Evidence required`, and `## Rules` when a constraint changed\./);
    assert.match(read("references/worker-spec.md"), /\n## Rules\n<repo docs to read first; files owned by others that must not change/, "where a constraint stands in a task spec");
    assert.match(tell, /In the message that answers the developer, say which items the change touches and what each one does now\./);
    assert.match(tell, /The reviewer reads that file and blocks on what "Evidence required" lists, and a worker reads it again after its own compaction\. Only then tell the worker, by where the item is:/);
    assert.match(read("references/reviewer.md"), /a behaviour in "Evidence required" has no test that fails without its code/, "what the reviewer blocks on");
    assert.match(read("references/worker-spec.md"), /\n## Scope \(this PR only\)\n[\s\S]*\n## Evidence required\n/, "the parts of a task spec");
    assert.ok(tell.indexOf("Record the change as an") < tell.indexOf("write its task spec again"), "the record comes before the task spec");
    assert.ok(tell.indexOf("write its task spec again") < tell.indexOf("| Where the item is |"), "the task spec comes before the message");
    // The record is read at the close: the final report names each line the developer changed.
    assert.match(tell, /That decision is the record of the change, and the final report names it \(\[cleanup\.md\]\(cleanup\.md\), "Closing the hub"\)\./);
    assert.ok(section("references/cleanup.md", "Closing the hub").includes("\n   - After the follow-ups and before the decisions you took alone, the report names each line of the spec the developer changed during the run, with what it said before ([spec-change.md](spec-change.md)).\n5. **Where the follow-ups go.**"), "the final report names the changed lines");
  });

  test(`${channel}: each item is told by where its worker is, on a path the protocol already has`, () => {
    assert.match(row("Not started (`todo`)"), /Send nothing: its task spec is written from `spec\.md` when it starts\./);
    const work = row("At work before `APPROVED`, with no \"ready for review\" ask open: coding, or fixing review findings |");
    assert.match(work, /`send` the worker the message below\. Never `CHANGES:` here: by `send` a worker reads that as a change after `APPROVED`, which it pushes \(protocol rule 6c\)/);
    // That is what rule 6c says of it, so a worker that has no approval yet must never get the word by send.
    assert.match(read("references/worker-spec.md"), /After `APPROVED` it comes by `send`: make each change test-first, push \(`git push`\)/);
    assert.match(work, /At `very-low`, an open "review before commit" of the item comes first: answer it as a change they asked for, `CODE-CHANGES:` with the lines, in place of the message below \(\[code-review\.md\]\(code-review\.md\)\)/);
    assert.match(read("references/code-review.md"), /changes → `codereview\.cjs stop <hub> <item-id>`, then `CODE-CHANGES: <their words>`/, "how a change they asked for is answered there");
    assert.match(row("Its review runs (`review`)"), /Wait for the verdict: its reviewer may have read the old lines\. A CHANGES verdict goes to the worker first, as \[review\.md\]\(review\.md\), "After the verdict", says\. Then the item is in the row above or in one of the two below, and a PASS starts nothing but that row/);
    assert.match(row("Waiting on its \"ready for review\" ask: `walk`, or `review` after a PASS |"), /Show no walkthrough of the old lines\. It is the developer's change request: reply `CHANGES:` as \[walkthrough\.md\]\(walkthrough\.md\), "The answer", \*\*Changes\*\*, says/);
    assert.match(read("references/walkthrough.md"), /\n- \*\*Changes\*\*: [^\n]*Then reply `CHANGES: <each change, with file:line>`/);
    const open = row("After `APPROVED`: the pull request is opening or open, `ready` included |");
    assert.match(open, /`CHANGES:` by `send` \(protocol rule 6c\)\. With its pull request open the item is `pr`, phases 6, as the first bullet of \[merging\.md\]\(merging\.md\), "Approval", says, and its `mergeApproved` goes; one that is still opening keeps its status until the pull request exists\./);
    // Until the pull request exists the item is "active", phases 5 (walkthrough.md, "The answer", Approved).
    assert.match(read("references/walkthrough.md"), /No PR yet: item `active`, phases 5/);
    assert.match((section("references/merging.md", "Approval").split("\n").find(l => l.startsWith("- ")) || ""), /`send` the worker `CHANGES: <each change, with file:line>` \(protocol rule 6c\)/, "the first bullet of Approval");
    assert.match(open, /Merge nothing of it until the changed lines passed a review, at `high` too: the review that passed read the old lines, and a `worker_done` that crossed your message is of the old head\. At `very-low` its worker asks before it commits the change, as before every commit \|$/);
    // After APPROVED a worker at very-low asks before each later commit too (protocol rule 14).
    assert.match(read("references/worker-spec.md"), /After `APPROVED`, every later change \(rules 6d, 6f, 9, 11\) is asked the same way, before its commit and its push\./);
    assert.match(section("references/merging.md", "Approval"), /Set the item `pr`, phases 6, and `send` the worker `CHANGES: <each change, with file:line>` \(protocol rule 6c\)/);
    assert.match(row("Merged"), /Never opened again\. A new item carries the change; a change to stored data goes as expand, switch, contract/);
    assert.match(row("Not started (`todo`)"), /Estimate it again, and split it when it no longer passes the seven checks of splitting\.md/);
    // An item that is stopped has a row too: one blocked on the line goes on, any other one hears nothing that goes on with the work.
    const stopped = row("`blocked`, parked, or on `hold`");
    assert.ok(stopped.includes('An item that was `blocked` on the line that changed goes on now: it is in the row above that fits where its worker stopped, with a "ready for review" ask open or with none; a `question` of its worker that the change answers gets the lines as its reply, in place of the message below.'), "a blocked item goes on");
    assert.ok(stopped.endsWith('Any other one hears nothing that goes on with the work (a `hold`: [dashboard.md](dashboard.md), "When an answer arrives"), and is told by its row when it goes on, before anything else of it is sent |'), "a stopped item is told first");
    assert.match(section("references/dashboard.md", "When an answer arrives"), /\*\*`hold` stops the item\*\* at every level, `high` included: while it is set, send its worker nothing that goes on with the work/);
    assert.strictEqual(change().split("\n").filter(l => l.startsWith("| ")).length, 8, "the heading row and seven places an item can be in");
    const tell = section("references/spec-change.md", "4. Record it, then tell each item");
    // A row that has the hub wait leaves a mark in state.js: a compaction keeps no memory of a message that is still owed.
    assert.ok(tell.includes("\n**A worker that is not told yet.** While a row has you wait (a review that runs, an answer that comes first, a `hold`, an item that is `blocked` on something else), say in the item's `ext` and in a log line that the change waits for its worker (\"M2: its worker hears your change after the review\"), and write another log line once the worker has heard it."), "the two log lines");
    // The mark in ext does not hold: the next step writes ext anew. What lasts is a pair of log lines, and the look fires on the one
    // that says a tell is owed, never on the absence of one that says it was made: an item told at once has no such line, and
    // trimlog.cjs moves old lines out of state.js. Two places look
    // there: the PASS step, before either of its branches (a walkthrough, or the way to a merge), and the list a hub goes through
    // after a resume or a compaction.
    assert.ok(tell.includes("and the next step writes `ext` anew: the two log lines are what lasts. A PASS looks for the first without the second before it goes on ([review.md](review.md), \"After the verdict\", step 3), and so does a hub after a resume or a compaction ([dashboard.md](dashboard.md), \"Cut off between 2 and 3\"). An item you told at once, or one that started after the change, has neither line and needs none. A worker that starts while the first line stands (a replacement worker, a parked item taken up again) starts from the task spec you wrote again: write the second line then."), "what lasts, and who looks for it");
    // A held item is skipped by the list a hub goes through after a compaction, so the row that lifts the hold sends the change first.
    assert.ok(section("references/dashboard.md", "When an answer arrives").includes("\n| They lift a hold | `hold` removed. A change of the spec that waited for the item's worker goes out first ([spec-change.md](spec-change.md), step 4). What they approve with the same words is an answer of its own row."), "a lifted hold sends the change first");
    const pass = section("references/review.md", "After the verdict").split("\n").find(l => l.startsWith("3. **PASS**")) || "";
    assert.ok(pass.includes("review again. Then look for a changed line of the spec that still waits for the item's worker: when its `ext` or a log line says so, and no later log line says that the worker heard it, this round read the old lines, so go on by [spec-change.md](spec-change.md), step 4, and by nothing below. Record `reviewedDiff` from the hash."), "the look of a PASS");
    assert.ok(pass.indexOf("and by nothing below") < pass.indexOf("Then:"), "the look comes before the two branches of a PASS");
    const cut = (read("references/dashboard.md").split("\n**Cut off between 2 and 3.** After a resume or a compaction, look at every item")[1] || "").split("\n## ")[0];
    assert.ok(cut.includes("\n- **The item's `ext` or a log line says that a changed line of the spec waits for its worker, and no later log line says that the worker heard it**: read [spec-change.md](spec-change.md), step 4, again and go on by the row the item is in.\n"), "the mark a hub looks for after a resume or a compaction");
    assert.match(tell, /A resume or a compaction reads `state\.js`, not what you remember/);
    // CHANGES is defined with a file:line for each change, which a changed line does not have: it hands over the task spec.
    assert.match(tell, /\n\*\*What a `CHANGES:` or a `CODE-CHANGES:` carries here\.\*\* The lines as they read now, and that `<hub>\/specs\/<item-id>\.md` holds them and is to be read again, with a `file:line` only where you know the code a line touches\./);
    assert.match(tell, /An approval page of the item that is still open is set aside first: their change is a change they asked for \(\[approvals\.md\]\(approvals\.md\), "The decision"\)\./);
    assert.match(section("references/approvals.md", "The decision"), /\*\*A chat message beats Approve\.\*\*/);
  });

  test(`${channel}: the message to a worker at work is plain text that no protocol word opens`, () => {
    const text = message();
    assert.match(text, /^<item-id>: your task changed\. <The developer> changed what this PR must do\. The parts below replace the same parts of your task, and <hub>\/specs\/<item-id>\.md holds them now: read it again\.\n<the Spec lines, the Scope and the Evidence required you wrote again, and the Rules when they changed>\nMake each behaviour/);
    assert.match(text, /<hub>\/specs\/<item-id>\.md holds them now: read it again\./);
    assert.match(text, /Make each behaviour that changed test-first \(rule 4\)/);
    assert.match(text, /take out the code and the tests that only the old lines asked for\. Over the size budget now: rule 1\. Rule 6 holds the push as before\. No reply needed: carry on/);
    assert.match(text, /keep waiting for an ask of yours that has no reply yet \(rule 8\)\.$/);
    for (const line of text.split("\n")) for (const word of PROTOCOL_WORDS)
      assert.ok(!line.startsWith(word), `a line of the message starts with ${word}, which the protocol gives a meaning`);
    assert.doesNotMatch(text, /PARKED/, "PARKED anywhere in a message stops the worker (rule 6c)");
    assert.match(change(), /It is agent-to-agent text: keep it in English/);
    // The rules the message names are the protocol's.
    const protocol = read("references/worker-spec.md");
    for (const rule of ["1. ONE PR.", "4. TDD IS REQUIRED.", "6. REVIEW AND WALKTHROUGH, THEN PUSH / PR.", "8. DECISIONS."]) assert.ok(protocol.includes(`\n${rule}`), rule);
  });

  test(`${channel}: every section spec-change.md sends the hub to exists`, () => {
    for (const [f, heading] of [["references/start.md", "The work plan"], ["references/staging.md", "While a stage runs"], ["references/splitting.md", "Where to cut"],
      ["references/splitting.md", "Writing the plan into state.js"], ["references/cleanup.md", "Parking or dropping an item"], ["references/cleanup.md", "Closing the hub"],
      ["references/review.md", "After the verdict"], ["references/walkthrough.md", "The answer"], ["references/merging.md", "Approval"], ["references/staging.md", grew], ["references/dashboard.md", "When an answer arrives"], ["references/approvals.md", "The decision"],
      ["SKILL.md", "Autonomy levels"], ["SKILL.md", "Language"]])
      assert.match(read(f), new RegExp(`^## ${heading}$`, "m"), `${f} has no "${heading}" section`);
    for (const lead of ["**The dashboard first.**", "**Who can approve.**"]) assert.ok(read("SKILL.md").includes(`\n${lead}`), lead);
    for (const name of [...change().matchAll(/\]\(([a-z-]+\.md)\)/g)].map(m => m[1])) assert.ok(fs.existsSync(path.join(__dirname, "..", folder, "references", name)), name);
  });

  test(`${channel}: a changed line changes in the project file's spec too, and an older hub's entry holds over the line`, () => {
    const runs = section("references/staging.md", "While a stage runs");
    assert.match(runs, /A line of the spec that changes \(\[spec-change\.md\]\(spec-change\.md\)\) changes in the project file too: edit it in `## Spec`, in place and under its ID/);
    assert.match(runs, /Edit that line alone, never the file as a whole: another stage's hub may be writing it\./);
    assert.match(runs, /A criterion that is new goes into the Criteria of the stage that finishes it, this one or a later one\./);
    assert.match(runs, /The entry under "Carried forward" still says which line changed and what it said before, so that a hub of an older version of this skill, which reads the entries, finds the change as well\./);
    const start = section("references/staging.md", "Starting a stage");
    assert.match(start, /\n   - \*\*An entry that changed a line\.\*\* A hub writes a changed line into `## Spec` itself \("While a stage runs"\)\. Where an entry under "Carried forward" says that a line changed and `## Spec` still holds the old one \(a hub of an older version of this skill wrote the entry alone\), the entry holds: edit the line in `## Spec` first, under the same ID\./);
    // Two stages may run at once, which is why one hub edits one line.
    assert.match(start, /and no other stage of the project is running \(unless the developer asks to run both\)/);
  });

  test(`${channel}: every criterion of a project has a place at each start, and the last close names what no stage met`, () => {
    const start = section("references/staging.md", "Starting a stage");
    const place = start.split("\n").find(l => l.startsWith("   - **Every criterion has a place.**")) || "";
    assert.match(place, /Before you write the open questions, hold each completion criterion of `## Spec` against the file\./);
    // An entry of the stage that left a criterion would otherwise deny it a place for good, and a dropped stage would keep its criteria.
    assert.match(place, /It has a place when the row of a closed stage lists it and no entry of that stage names it as not met, when the row of a stage that has neither closed nor been dropped lists it, this one included, or when its line says that it is dropped\./);
    assert.match(place, /Write their answer into the row that takes it, or into the line, and under this stage's subheading\./);
    assert.match(place, /A criterion with no place goes under open questions, whichever stage left it and not only the latest: the developer says whether this stage takes it, a later one does, or it is dropped\./);
    assert.match(place, /Do the same for an item of an earlier stage that did not merge and that they do not take now: it goes into a later stage's row, or it is dropped in their words\.$/);
    // The close of each stage is what names a criterion as not met.
    const close = section("references/staging.md", "Closing a stage");
    assert.match(close, /every criterion of its row that is not met/);
    assert.match(close, /\n\*\*The last stage to close\.\*\* When every other stage is closed or dropped, hold each completion criterion of `## Spec` against the file once more, as step 1 of "Starting a stage" does, with this stage counted as closed\./);
    assert.match(close, /The final report names, before its follow-ups, each criterion that no stage met and whose line does not say that it is dropped, with the stage that left it\./);
    assert.match(close, /`Status: closed` says that the stages ended, not that every criterion is met\./);
  });

  test(`${channel}: when the table changes, a stage that has a folder keeps its number and its folder`, () => {
    const file = section("references/staging.md", "The project file");
    if (stable) {
      assert.match(file, /\n\*\*When the table changes\.\*\* The developer may change the cut while the project runs, and "A plan that grew" changes it too\./);
      assert.match(file, /A stage that has a folder keeps its number and its folder, whatever is added, joined, moved, or dropped around it: its `state\.js` and the first line of its `spec\.md` name them\./);
      assert.match(file, /A row without a folder may take a new number, so that the numbers follow the order the stages run in: its folder name, its "Carried forward" subheading, and every Needs cell and line that names the stage take that number too\./);
      assert.match(file, /Write what changed under the subheading of the stage that runs, or of the next one to start when none runs, set `stages` and `<total>` as "A plan that grew" does when the count changed, and run the checks/);
    } else {
      // No row takes a new number there: the paragraph must not say what the experiment's own rule, two paragraphs above it, rules out.
      assert.ok(file.includes('\n**When the table changes.** The developer may change the cut while the project runs, and "Stage review" changes it too. No stage takes a new number, with a folder or without, whatever is added, joined, moved, or dropped around it: `Order:` takes the change, and a stage that leaves `Order:` keeps its row. Write what changed under the subheading of the stage that runs, or of the next one to start when none runs, set `stages` and `<total>` as "Moving the items" does when a row was added, and run the checks'));
      assert.match(file, /^A stage's number is its name and never changes: a new stage takes the highest number in the table plus one, wherever it runs, and no row is ever deleted\./m);
      assert.doesNotMatch(file, /may take a new number/);
    }
    assert.match(file, /run the checks of "Cutting the stages" over the rows that changed\.$/m);
    assert.match(read("references/staging.md"), /^## Cutting the stages$/m);
  });
}

test("spec-change.md is no part of the worker protocol, so a resume sends no live worker a new one for it", () => {
  const hash = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "scripts", "protocolhash.cjs"), "utf8");
  assert.doesNotMatch(hash, /spec-change/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "references", "worker-spec.md"), "utf8"), /your task changed/);
});
