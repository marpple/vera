// Keeps the staging rules true: a stage is offered only when no feature was discussed, the close reads staging.md before the report and saves report.md, a project is cut into stages only above 12 PRs and into the fewest that pass the checks,
// the project file, the stage folder, and the first line of a stage's spec have one form, a stage starts only in a
// session the developer opens, and the section titles that SKILL.md and cleanup.md send the hub to exist.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const read = f => fs.readFileSync(path.join(__dirname, "..", "skills", "hub", f), "utf8");

test("staging starts only above 12 PRs, and aims for the fewest stages", () => {
  const s = read("references/staging.md");
  assert.match(s, /only when your estimate is over 12 PRs/);
  assert.match(s, /cut the project into the fewest stages that pass the checks below/);
  assert.match(s, /the estimate divided by 12, rounded up/);
  assert.match(s, /It is 6 to 12 PRs\. The last stage may be smaller, but not under 2/);
  assert.match(s, /the developer confirms the stage table before anything starts/);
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
test("a stage starts in a new session the developer opens, at every autonomy level", () => {
  const s = read("references/staging.md");
  assert.match(s, /Never start the next stage yourself, at any autonomy level/);
  assert.match(s, /only in a new session the developer opens/);
  assert.match(s, /Ask the developer[^\n]*confirm[^\n]*deploy wait/);
});
test("staging.md has the sections SKILL.md and cleanup.md send the hub to", () => {
  for (const h of ["When to stage", "Cutting the stages", "The project file", "Starting a stage", "While a stage runs", "A plan that grew", "Closing a stage"])
    assert.match(read("references/staging.md"), new RegExp(`^## ${h}$`, "m"));
});
test("the rules for the first stage, one stage at a time, deploy waits, growth, and dropping", () => {
  const s = read("references/staging.md");
  assert.match(s, /write the file only once they confirm/);
  assert.match(s, /write no file, record the answer, with the estimate it was given for, as an `answered` decision, and go on as one hub/);
  assert.match(s, /Stage 1 starts in the session that cut the project/);
  assert.match(s, /and no other stage of the project is running \(unless the developer asks to run both\)/);
  assert.match(s, /stays `todo` with an `ext` naming the wait/);
  assert.match(s, /items in lanes with `countsAsPr: true` are not merged yet/);
  assert.match(s, /bring this stage back to 12/);
  assert.match(s, /with itself as stage 1 under its own folder name/);
  assert.match(s, /`project`, `stage: 1`, and `stages` to `state\.js`/);
  assert.match(s, /write "Dropped: <reason>" under its subheading/);
  assert.match(s, /set `Status: dropped`/);
  assert.match(s, /When the developer confirms a move[^\n]*and this hub was not part of a project, first run `findhub\.cjs` as "When to stage" does and choose a `<feature-slug>` that no `\.project\.md` file it prints uses \(never overwrite one\)/);
  assert.match(s, /is dropped, whatever its folder shows/);
});

test("SKILL.md sends work over 12 PRs to staging.md, and a stage hub is not staged again", () => {
  const sec = read("SKILL.md").split("## Is a hub worth it here?")[1].split("\n## ")[0];
  assert.match(sec, /\*\*Stage it\*\* when your estimate is over 12 PRs: read \[references\/staging\.md\]\(references\/staging\.md\)/);
  assert.match(sec, /A hub whose `spec\.md` starts with a `Project:` line is a stage already: this bullet does not apply to it/);
  assert.match(sec, /more than 15 PR items that are not merged/);
  assert.match(sec, /"While a stage runs", when/);
  // the two bullets that were there stay (their opening words)
  assert.match(sec, /\*\*Use a hub\*\* when the work is two or more PRs by \[references\/splitting\.md\]/);
  assert.match(sec, /\*\*Say so and stop\*\* when it is one PR within the size target/);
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
  assert.match(close, /save the same report as `<hub>\/report\.md`/);
  assert.match(close, /\[staging\.md\]\(staging\.md\), "Closing a stage"/);
  assert.ok(close.indexOf('"Closing a stage"') < close.indexOf("Set `closed: true`"));
  assert.ok(close.indexOf("Set `closed: true`") < close.indexOf("Final report per item"));
  assert.match(close, /A stage hub \(its `spec\.md` starts with a `Project:` line\) first reads \[staging\.md\]/);
});
test("the hub folder table names the project file", () => {
  assert.match(read("SKILL.md"), /^\| `\.\.\/<project-slug>\.project\.md` \| you, for a project cut into stages/m);
});
test("a stage's hand-off is written before closed: true, and a hub the developer left whole is not staged again", () => {
  const s = read("references/staging.md");
  assert.match(s, /Before you set `closed: true` \(\[cleanup\.md\]\(cleanup\.md\), "Closing the hub", step 3\), update the project file's "Carried forward"/);
  assert.match(s, /Skip this section when an answered decision in `state\.js` says the developer keeps this work in one hub or declined a move, unless the count is now above the number that decision names/);
  assert.match(s, /A hub that was not part of a project asks at every autonomy level, `high` included/);
  assert.match(s, /Before you estimate, run `node <this skill's folder>\/scripts\/findhub\.cjs <root>\/_hub\/` and read every line that names a `\.project\.md` file, whatever its first word:/);
  assert.match(s, /Every stage of a project runs in the runtime and on the computer that hold this file/);
});
test("a stage start takes only autonomy and workerCap from the closed stage's state.js, with a command that prints just those", () => {
  const s = read("references/staging.md");
  assert.match(s, /take `autonomy` and `workerCap` from its `state\.js` with this command, never by reading the file/);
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
    assert.deepStrictEqual(run(read("templates/state.js")), { autonomy: "low", workerCap: 2 });
    // A hub that rewrote the file on one line, with a comment after it.
    assert.deepStrictEqual(run('window.HUB_STATE = {"lanes":[{"items":[{"id":"N1"}]}],"workerCap":3,"autonomy":"high"}; // end'), { autonomy: "high", workerCap: 3 });
    // An older hub without either field prints neither.
    assert.deepStrictEqual(run('window.HUB_STATE = {"lanes":[]};'), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
