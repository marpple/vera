// Keeps the staging rules true: a stage is offered only when no feature was discussed, the close reads staging.md before the report and saves report.md, a project is cut into stages only above 12 PRs and into the fewest that pass the checks,
// the project file, the stage folder, and the first line of a stage's spec have one form, a stage starts only in a
// session the developer opens, and the section titles that SKILL.md and cleanup.md send the hub to exist.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { stableHas } = require("./channel.cjs");

const read = f => fs.readFileSync(path.join(__dirname, "..", "skills", "hub", f), "utf8");
const section = name => read("references/staging.md").split(`\n## ${name}\n`)[1].split("\n## ")[0];

test("staging starts only above 12 PRs, and aims for the fewest stages", () => {
  const s = read("references/staging.md");
  assert.match(s, /only when your estimate is over 12 PRs/);
  assert.match(s, /cut the project into the fewest stages that pass the checks below/);
  assert.match(s, /the estimate divided by 12, rounded up/);
  assert.match(s, /It is 6 to 12 PRs\. The last stage may be smaller, but not under 2/);
  assert.match(s, /the developer confirms the stages before anything starts/);
  assert.match(s, /Do not write a criterion yourself/);
});
test("the project file, the stage folder, and the first line of a stage's spec have one form", () => {
  const s = read("references/staging.md");
  assert.match(s, /`<root>\/_hub\/<project-slug>\.project\.md`/);
  assert.match(s, /`<project-slug>-s<n>-<stage-slug>`/);
  assert.match(s, /`Project: <project-slug>\.project\.md · stage <n> of <total>`/);
  assert.match(s, /`Status: open`[^\n]*`closed`[^\n]*`dropped`/);
  assert.match(s, /A stage's state is not written in the table/);
});
test("a stage starts in a new session, which a hub opens only when the developer asks, at every autonomy level", () => {
  const s = read("references/staging.md");
  assert.match(s, /Never start the next stage yourself, at any autonomy level/);
  assert.match(s, /only in a new session: the developer opens it, or you open it for them when they ask/);
  // The developer asked for this on 2026-12-25: a hub may open the next stage's session, but only on their word,
  // never for a stage that cannot start, and it stays out of that session.
  const open = s.split("\n").find(l => l.startsWith("**Opening the next stage's session.**"));
  assert.match(open, /Open it only when the developer asks you to in this session, at every autonomy level: never because a stage closed, and never for a stage that cannot start/);
  assert.match(open, /\[handover\.md\]\(handover\.md\), "Launching the session"[^\n]*`\/vera:hub <project-slug>-s<n>-<stage-slug>`/);
  assert.match(open, /On Orca keep `--focus`/);
  assert.match(s, /You prepare nothing for that session: no folder, no `spec\.md`, and no `ready\.md`/);
  assert.match(s, /You are not that stage's hub: answer none of its questions, and send it nothing more\./);
  assert.doesNotMatch(s, /Never open its session yourself/);
  assert.match(read("references/handover.md"), /\| A later stage of a project \| Stay\. Its session is a new one already: the developer opened it, or a session opened it when they asked/);
  assert.match(s, /Ask the developer[^\n]*confirm[^\n]*deploy wait/);
});
test("staging.md has the sections SKILL.md and cleanup.md send the hub to", () => {
  for (const h of ["When to stage", "Cutting the stages", "The project file", "Starting a stage", "While a stage runs", "Stage review", "Closing a stage"])
    assert.match(read("references/staging.md"), new RegExp(`^## ${h}$`, "m"));
});
test("the rules for the first stage, one stage at a time, deploy waits, growth, and dropping", () => {
  const s = read("references/staging.md");
  assert.match(s, /Write it only once the developer confirmed the stages/);
  assert.match(s, /write no project file, since a file left behind would offer a stage to every later session\. [^\n]*Record the answer, with the estimate it was given for, as an S line of `spec\.md`, which step 5 writes into `state\.js` as an `answered` decision/);
  assert.match(s, /Stage 1 starts in the session that cut the project/);
  assert.match(s, /and no other stage of the project is running \(unless the developer asks to run both\)/);
  assert.match(s, /stays `todo` with an `ext` naming the wait/);
  // Growth is "Stage review" (tests/canary-stage-review.test.cjs holds its order, its record and its scripts): what a hub counts, and that a cut leaves it inside its limit.
  assert.match(s, /\*\*Planned\*\* is those and the `todo` items in the lanes with `countsAsPr: true`\. Both are held against `planLimit` in `state\.js`, which is 15 until a record moves it/);
  assert.match(s, /and leaves this hub at or under its limit/);
  assert.match(s, /with itself as stage 1 under its own folder name/);
  assert.match(s, /`project`, `stage: 1`, and `stages` to `state\.js`/);
  assert.match(s, /write "Dropped: <reason>" under its subheading/);
  assert.match(s, /set `Status: dropped`/);
  assert.match(s, /When the developer confirms a new stage and this hub was not part of a project, write the record first[^\n]*Then run `findhub\.cjs` as "When to stage" does and choose a `<feature-slug>` that no `\.project\.md` file it prints uses \(never overwrite one\)/);
  assert.match(s, /is dropped, whatever its folder shows/);
});

// #523: the page's header says where a stage runs, and knows it only from the copy of `Order:` in state.js.
for (const folder of ["skills", "canary/skills"]) test(`${folder}: the hub copies the line Order: into state.js wherever it writes stages, and each time the line changes`, () => {
  const of = f => fs.readFileSync(path.join(__dirname, "..", folder, "hub", f), "utf8"), s = of("references/staging.md"), part = (from, to) => s.split(from)[1].split(to)[0];
  const rule = part("\n## The project file\n", "\n## ").split("\n").find(l => l.startsWith("`stageOrder` in "));
  assert.match(rule, /is the line `Order:` as a list of its numbers, such as `\[1, 4, 2, 3\]`/);
  assert.match(rule, /Write it with `stages`, and again each time `Order:` changes while this stage runs, also when another stage is dropped/);
  assert.match(rule, /Leave it as it is when this stage itself is dropped, and out where the file has no such line/);
  assert.match(part("**When the table changes.**", "\n"), /when none runs, set `stageOrder` to the new `Order:`, set `stages` and `<total>` as/);
  assert.match(part("\n## Starting a stage\n", "\n## "), /`stage` \(this stage's number\), `stages` \(the number of stages, both integers\), and `stageOrder` \("The project file"\) to `state\.js`/);
  assert.match(part("\n### Moving the items\n", "\n### ").split("\n").find(l => l.startsWith("4. ")), /^4\. \*\*The rest\.\*\* For a new stage, .* Set `stageOrder` to the new `Order:`\. .*remove `STAGE-REVIEW`\.$/);
  // A hub that becomes stage 1 writes `stage` and `stages` before its project file holds the new stage's row, and ends with that step 4.
  assert.match(part("\n### A hub that is not part of a project\n", "\n### "), /and `stages` to `state\.js`\. Only then go on with step 2, where the new stage is row 2\./);
  assert.match(part("\n### Taking a move back\n", "\n### ").split("\n").find(l => l.startsWith("2. ")), /^2\. \*\*`state\.js`, in one edit:\*\* a new stage's number out of `stageOrder`;/);
  assert.match(of("templates/state.js"), /\/\/ project, stage, stages, stageOrder: only in a stage hub [^\n]* such as \[1, 4, 2, 3\]/);
});

// In a real project of 21 PRs the hub asked "is this scope and stage split right?" with a question tool: one paragraph, the
// PRs as "A1-A12" without a title, and three questions that depended on the cut in the same call. Claude Code cuts the top
// off a question that long, so the stages are a message that ends the turn, as the plan and the walkthrough are.
test("the scope and the stages are the last message of a turn, with every PR's title", () => {
  const show = section("Showing the stages").split("\n### ")[0];
  assert.match(show, /at every autonomy level and before you write the project file or a `spec\.md`\. First ask where approvals are shown, when Plannotator is installed [^\n]*Every other question of \[start\.md\]\(start\.md\), step 3, comes after their answer about the stages/);
  assert.match(show, /Never ask about the stages with a question tool/);
  assert.match(show, /as the last message of your turn \(\[SKILL\.md\]\(\.\.\/SKILL\.md\), "Asking without stalling"\), with no tool call after it/);
  assert.match(show, /Then end your turn, and act on the answer/);
  const steps = show.split("\n").filter((l) => /^\d\. /.test(l));
  assert.strictEqual(steps.length, 5);
  assert.match(steps[0], /^1\. The waiting line .*"Waiting for you: the scope and the stages"/);
  assert.match(steps[1], /^2\. The spec summary, 3-6 lines, one fact on each: the goal, .*how many PRs you expect, and why one session does not hold them\./);
  assert.match(steps[2], /^3\. Each stage, .*its number, its outcome, and how many PRs it has\. One line for each PR of every stage: its id and its title/);
  assert.match(steps[2], /A range of ids \("A1-A12"\), or a count in place of the titles, tells them nothing they could confirm\. Then what the stage waits for/);
  assert.match(steps[3], /^4\. What is not in this project; the open questions, .*and the work without a criterion, for which you ask here what would show that it is done/);
  assert.match(steps[4], /^5\. The choices as a numbered list: go on with these stages \(recommended\).* · change something.* · one hub for all of it/);
  assert.match(show, /Leave out what only you need: the C lines, the hub folders, and the project file's path/);
  // The project file's own section sends the hub here, and says nothing else about how to ask.
  const file = section("The project file");
  assert.match(file, /Write it only once the developer confirmed the stages \("Showing the stages"\)/);
  assert.doesNotMatch(file, /Show the developer|AskUserQuestion|question tool/);
});
test("only a confirmation of the stages writes the project file", () => {
  const answers = section("Showing the stages").split("\n### ")[0].split("\n").filter((l) => l.startsWith("- **"));
  assert.strictEqual(answers.length, 5);
  // An answer to the question about a criterion, or a number of workers, beside the yes is no change to the stages.
  assert.match(answers[0], /^- \*\*They confirm\*\*, also with an answer to what point 4 asks, or a setting, beside it: record that, write the project file, and start stage 1\./);
  assert.match(answers[0], /When they take it back before the handover, delete the project file and stage 1's folder/);
  assert.match(answers[1], /^- \*\*A change to the spec or the cut\*\*, even with "go on" beside it: make it and estimate again\. Twelve PRs or fewer are one hub: .*Otherwise run the checks of "Cutting the stages" again, and show the whole message again/);
  assert.match(answers[2], /^- \*\*One hub is enough\*\*: write no project file/);
  assert.match(answers[3], /^- \*\*Anything else\*\*, a question or silence: not a confirmation\. Answer it, end with the choices again, and write nothing\.$/);
  // Nothing is on disk while the stages wait. Claude Code 2.1.357 kept the message word for word through a compaction, and
  // the sandbox hub went on from a "1" with every title in the project file; a runtime that keeps only a summary cannot.
  assert.match(answers[4], /^- \*\*After a compaction\*\*, act on an answer only while you still hold the message you showed, word for word, and the developer's own answer\. Otherwise show the whole message again and wait: a confirmation that only your summary holds is not one\.$/);
  for (const a of answers.slice(1)) assert.doesNotMatch(a, /(?<!no )project file, and start|write the project file/, a);
});

// The stages were shown in the chat even when the developer had chosen "Always in Plannotator" (#255).
test("with the choice for Plannotator the stages open as a page, before there is a hub", () => {
  assert.match(section("Showing the stages").split("\n### ")[0], /with the answer `"plannotator"`, go by "The stages in Plannotator" below/);
  const page = section("Showing the stages").split("\n### The stages in Plannotator\n")[1];
  assert.match(page, /with the key `STAGES`/);
  const [folder, text, answer, next, compacted, ...more] = page.split("\n").filter((l) => l.startsWith("- **"));
  assert.deepStrictEqual(more, []);
  // A spec.md there would make findhub.cjs offer the folder as a prepared hub.
  assert.match(folder, /`<hub>` is `<root>\/_hub\/<project-slug>\/`/);
  // Notes that nobody read before the first session ended must not be taken for an answer to another cut.
  assert.match(folder, /A folder with `approvals\/` alone is an earlier session's try at this project: run `approval\.cjs void` with the key/);
  assert.match(folder, /Until they answer, put `approvals\/` in it and nothing else, no `spec\.md` above all/);
  // Approve can answer one of the three choices, so the page says how to give the other two.
  assert.match(text, /Points 2 to 4 above/);
  assert.match(text, /Approve goes on with these stages and prepares stage 1; that they mark a line to change it, or to answer what point 4 asks; and that they write "one hub" in a note or in the chat/);
  assert.match(answer, /leave out `--run`: nothing wakes you when they decide in the page\. The message that ends your turn asks them to approve or annotate it there and then say so here/);
  assert.match(answer, /With no decision there, a "done" approves nothing: tell them so and wait\. `approved` is "They confirm" above/);
  assert.match(answer, /it is no approval: put it into the text/);
  assert.match(next, /Write `STAGES\.md` new, .*and run `start` again/);
  assert.match(compacted, /^- \*\*After a compaction\*\*, while the page is the last form you showed, take what they saw from `approvals\/STAGES\.md` and what they decided from `read`/);
});
// #749: a project cut into stages, and each later stage, ask by the subjects of start.md, step 3.
test("the stages and a later stage's start ask by the subjects of start.md", () => {
  const show = section("Showing the stages").split("\n### ")[0];
  assert.match(show, /\nThe stages belong to the subject "What is built" of that step\. The question about where approvals are shown names that subject and its place, and so does the message that shows the stages or sends the developer to their page, right after its waiting line\. The open questions of stage 1 and the other subjects follow in their order once the stages are confirmed\.\n/);
  const start = section("Starting a stage");
  assert.match(start, /\n2\. Ask the developer, at every autonomy level, [^\n]* This question belongs to the subject "What is built" \(\[start\.md\]\(start\.md\), step 3\) and comes before its other questions, in a call of its own, since the answer decides what this stage can take\.\n/);
  assert.match(start, /in step 3 ask by the same subjects in the same order: the spec-summary question for this stage's lines and its open questions/);
});
test("stage 1 asks nothing that the developer answered with the stages, where approvals are shown included", () => {
  const start = section("Starting a stage");
  assert.match(start, /standing choices S are copied for stage 1 only/);
  assert.match(start, /\(for stage 1, skip the spec-summary question and each question that an S line answers, the one about where approvals are shown for one:/);
  assert.match(read("references/approvals.md"), /for the first stage of a project, in the project file, once the stages are confirmed/);
});

test("SKILL.md sends work over 12 PRs to staging.md, and a stage hub is not staged again", () => {
  const sec = read("SKILL.md").split("## Is a hub worth it here?")[1].split("\n## ")[0];
  assert.match(sec, /\*\*Stage it\*\* when your estimate is over 12 PRs: read \[references\/staging\.md\]\(references\/staging\.md\)/);
  assert.match(sec, /A hub whose `spec\.md` starts with a `Project:` line is a stage already: this bullet does not apply to it/);
  assert.match(sec, /A stage hub reads staging\.md, "While a stage runs", when a decision is made that a later stage depends on, yours included\. Any hub reads its "Stage review" before its plan changes\./);
  // the two bullets that were there stay (their opening words)
  assert.match(sec, /\*\*Use a hub\*\* when the work is two or more PRs by \[references\/splitting\.md\]/);
  assert.match(sec, /\*\*Say so and ask\*\* when it is one PR within the size target/);
});
test("a stage is offered only when this conversation has not discussed a feature", () => {
  const step1 = read("SKILL.md").split("\n").find(l => l.startsWith("1. **Find the hub.**"));
  assert.match(step1, /take its `project:` lines/);
  assert.match(step1, /\*\.project\.md` with `Status: open`/);
  assert.match(step1, /only when this conversation has discussed no new feature to build/);
  assert.match(step1, /none, this is a new hub/); // the sentence that was there stays
});
test("the close writes report.md, and a stage's close goes to staging.md", () => {
  const close = read("references/cleanup.md").split("## Closing the hub")[1];
  assert.match(close, /\[staging\.md\]\(staging\.md\), "Closing a stage"/);
  assert.ok(close.indexOf('"Closing a stage"') < close.indexOf("Set `closed: true`"));
  assert.ok(close.indexOf("Set `closed: true`") < close.indexOf("4. **The final report.**"));
  assert.match(close, /A stage hub \(its `spec\.md` starts with a `Project:` line\) first reads \[staging\.md\]/);
});
// A session that ended between `closed: true` and the report left a closed hub without one, which no new session is offered.
for (const folder of ["skills", "canary/skills"]) test(`${folder}: the final report is saved before closed: true, given after it, and ends by saying that the session may be closed`, () => {
  const of = f => fs.readFileSync(path.join(__dirname, "..", folder, "hub", "references", f), "utf8");
  const lines = of("cleanup.md").split("\n## Closing the hub\n")[1].split("\n"), step = n => lines.findIndex(l => l.startsWith(n + ". ")), two = lines.slice(step(2), step(3)), three = lines[step(3)], report = lines.slice(step(4), step(5)).join("\n");
  assert.ok(two.includes("   - Then make the final report, `<hub>/report.md`, as step 4 says, before step 3 sets `closed: true`. A stage hub first reads [staging.md](staging.md), \"Closing a stage\", which adds to the report. What the first `--feedback` of step 3 brings, such as work for later, goes into the report too, before `closed: true`."), "a line of its own, before the step that closes");
  assert.ok(three.includes("Set `closed: true`"));
  assert.ok(report.includes("The report is saved before `closed: true` (step 2), so that a session that ends in between leaves an open hub, which a new session finishes, and never a closed one with no report. Once step 3 is done, give the same report in the chat."));
  assert.doesNotMatch(report, /and save the same report/);
  // With closing-page a hub can wait for the developer after the report is written, so the report's last sentence holds before the close too.
  assert.ok(report.includes(folder === "canary/skills" || stableHas("closing-page")
    ? "\n   - The last sentence of the report says that this session may be closed once the hub is. In the chat, when a question of step 5 or 6 follows the report, say that it is closed after the answer to the last one."
    : "\n   - The last sentence of the report says that the hub is closed and that this session may be closed. In the chat, when a question of step 5 or 6 follows the report, say it after the answer to the last one."));
  // The last stage: the project file says closed before its hub does, and no report ends with it.
  const stage = of("staging.md").split("\n## Closing a stage\n")[1];
  assert.ok(stage.includes("When every other stage is closed or dropped, set `Status: closed` right before `closed: true`. Otherwise the final report names, before its last sentence, the stages that can start now"));
  assert.doesNotMatch(stage, /With the final report \(step 4\)/);
});
test("the hub folder table names the project file", () => {
  assert.match(read("SKILL.md"), /^\| `\.\.\/<project-slug>\.project\.md` \| you, for a project cut into stages/m);
});
test("a stage's hand-off is written before closed: true, and a hub the developer left whole is not staged again", () => {
  const s = read("references/staging.md");
  assert.match(s, /Before you set `closed: true` \(\[cleanup\.md\]\(cleanup\.md\), "Closing the hub", step 3\), update the project file's "Carried forward"/);
  // The developer's "one hub is enough" is where that hub's limit starts: a review is owed only above the estimate they agreed to.
  assert.match(s, /`base` writes down where a limit starts\. There are two: the developer's "one hub is enough" for an estimate over 15, with no `by` and the estimate as `limit`/);
  assert.match(s, /A hub that is not part of a project asks at every level, `high` included, because its developer never agreed to staging/);
  assert.match(s, /Before you estimate, run `node <this skill's folder>\/scripts\/findhub\.cjs <root>\/_hub\/` and read every line that names a `\.project\.md` file, whatever its first word:/);
  assert.match(s, /Every stage of a project runs in the runtime and on the computer that hold this file/);
});
test("a stage start takes only autonomy, workerCap, who set it and the answer to the plan from the closed stage's state.js, with a command that prints just those", () => {
  const s = read("references/staging.md");
  assert.match(s, /take `autonomy`, `workerCap`, `workerCapBy` and the answer to its plan from its `state\.js` with this command, never by reading the file/);
  assert.match(s, /An `autonomy` it does not print, or one other than `very-low`, `low`, `medium`, and `high`, is `low`/);
  const cmd = s.match(/`node -e '([^']+)' <that stage's folder>\/state\.js`/);
  assert.ok(cmd, "staging.md step 3 has no node -e command for the closed stage's state.js");
  const os = require("node:os");
  const { execFileSync } = require("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-stage-fields-"));
  try {
    const run = text => {
      const f = path.join(dir, "state.js");
      fs.writeFileSync(f, text);
      return JSON.parse(execFileSync(process.execPath, ["-e", cmd[1], f], { encoding: "utf8" }));
    };
    // The template's form: one field per line, with comments, and a large lanes list the command must not print.
    assert.deepStrictEqual(run(read("templates/state.js")), { autonomy: "low", workerCap: 2, workerCapBy: "machine" });
    // A hub that rewrote the file on one line, with a comment after it.
    assert.deepStrictEqual(run('window.HUB_STATE = {"lanes":[{"items":[{"id":"N1"}]}],"workerCap":3,"autonomy":"high"}; // end'), { autonomy: "high", workerCap: 3 });
    // What the developer said to the plan, which may name the number of workers.
    assert.deepStrictEqual(run('window.HUB_STATE = {decisions: [null, {id: "Q1", answer: "no"}, {id: "PLAN", answer: "Start, with 2 workers"}], workerCap: 2, autonomy: "low"};'), { autonomy: "low", workerCap: 2, plan: "Start, with 2 workers" });
    // An older hub without either field prints neither.
    assert.deepStrictEqual(run('window.HUB_STATE = {"lanes":[]};'), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
