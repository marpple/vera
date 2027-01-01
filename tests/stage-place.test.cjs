"use strict";
// Where a stage of a project runs, in the dashboard's header: a stage's number is its name, so a stage added later can have a higher number than one that
// runs after it. The header says the stage's place in the run order (`stageOrder` of state.js) only where that differs from its number, out of the length
// of the order and not out of `stages`, which counts a dropped stage too. In every other case it reads as it does without the field.
// Drawn from data (`page.cjs`), in both copies: skills/hub/templates/dashboard.html and canary/skills/hub/templates/dashboard.html.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, DASHBOARDS } = require("./page.cjs");

// The header's line over the feature's name, for a stage hub with these fields.
const line = async (file, lang, o) => (await draw(file, { now: "2027-01-01T10:00:00Z", state: { lang, project: "Night <mode>", ...o } })).html().match(/<div class="identity"><b>(.*?)<\/b>/)[1];
const NAME = "Night &lt;mode&gt;", upTo = n => Array.from({ length: n }, (_, k) => k + 1);

for (const file of DASHBOARDS) for (const lang of ["en", "ko"]) {
  const says = lang === "en" ? (n, at, of) => `stage ${n} (${at} of ${of}) · ${NAME}` : (n, at, of) => `${NAME} · ${n}단계 (${of}개 중 ${parseInt(at, 10)}번째)`;
  const today = lang === "en" ? (n, of) => `stage ${n} of ${of} · ${NAME}` : (n, of) => `${NAME} · 스테이지 ${n}/${of}`;

  test(`${file}, ${lang}: a stage that runs at another place than its number says so`, async () => {
    const stageOrder = [1, 4, 2, 3];
    assert.equal(await line(file, lang, { stage: 4, stages: 4, stageOrder }), says(4, "2nd", 4));
    assert.equal(await line(file, lang, { stage: 2, stages: 4, stageOrder }), says(2, "3rd", 4));
    assert.equal(await line(file, lang, { stage: 1, stages: 4, stageOrder }), today(1, 4), "the first stage runs first");
  });

  test(`${file}, ${lang}: a dropped stage is not in the order, so it is not counted there`, async () => {
    assert.equal(await line(file, lang, { stage: 5, stages: 5, stageOrder: [1, 5, 2, 4] }), says(5, "2nd", 4));
    assert.equal(await line(file, lang, { stage: 4, stages: 4, stageOrder: [1, 2, 4] }), says(4, "3rd", 3));
    assert.equal(await line(file, lang, { stage: 2, stages: 4, stageOrder: [1, 2, 4] }), today(2, 4), "the same place as its number: the count of before");
  });

  test(`${file}, ${lang}: every place has its own ordinal`, async () => {
    for (const at of ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]) {
      const stageOrder = upTo(29); // stage 30 runs at that place
      stageOrder.splice(parseInt(at, 10) - 1, 0, 30);
      assert.equal(await line(file, lang, { stage: 30, stages: 30, stageOrder }), says(30, at, 30));
    }
  });

  test(`${file}, ${lang}: without an order that can be the project file's the header is what it was`, async () => {
    const of = async o => (await draw(file, { now: "2027-01-01T10:00:00Z", state: { lang, project: "Night <mode>", stage: 4, stages: 4, ...o } })).html(), before = await of({});
    assert.ok(before.includes(`<b>${today(4, 4)}</b>`));
    for (const stageOrder of [[1, 2, 3, 4], [], [1, 4, 2, 2], [1, 4, 4, 3], [1, "4", 2, 3], ["1", 4, 2, 3], [1, 4, null, 3], [0, 4, 2, 3], [1, 4, 2.5, 3], [1, 4, 2, 5], [1, 2, 3], [, 4, 2, 3], "1 → 4 → 2 → 3", { 0: 1, 1: 4, length: 2 }, 4, null]) {
      assert.equal(await of({ stageOrder }), before, JSON.stringify(stageOrder));
    }
    // No number, or none that `stages` holds: the project's name alone, as before.
    for (const o of [{ stage: undefined, stages: 4 }, { stage: 5, stages: 4 }, { stage: 4, stages: undefined }]) assert.equal(await line(file, lang, { ...o, stageOrder: [1, 4, 2, 3] }), NAME);
  });
}

test("the dashboard's reference gives both forms of the header's line, in both copies", () => {
  for (const folder of ["skills", "canary/skills"]) {
    const row = fs.readFileSync(path.join(__dirname, "..", folder, "hub", "references", "dashboard.md"), "utf8").split("\n").find(l => l.startsWith("| The header, a ticket:"));
    assert.match(row, /for a stage hub, as "stage 2 of 3", or "stage 4 \(2nd of 4\)" if it runs 2nd \|$/, folder);
  }
});
