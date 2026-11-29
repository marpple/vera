// Keeps the staging rules true: a project is cut into stages only above 12 PRs and into the fewest that pass the checks,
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
  assert.match(s, /write no file and go on as one hub/);
  assert.match(s, /Stage 1 starts in the session that cut the project/);
  assert.match(s, /Run one stage at a time/);
  assert.match(s, /stays `todo` with an `ext` naming the wait/);
  assert.match(s, /items in lanes with `countsAsPr: true` are not merged yet/);
  assert.match(s, /bring this stage back to 12/);
  assert.match(s, /with itself as stage 1 under its own folder name/);
  assert.match(s, /`project`, `stage: 1`, and `stages` to `state\.js`/);
  assert.match(s, /write "Dropped: <reason>" under its subheading/);
  assert.match(s, /set `Status: dropped`/);
  assert.match(s, /When the developer confirms a move[^\n]*and this hub was not part of a project, first write/);
  assert.match(s, /is dropped, whatever its folder shows/);
});
