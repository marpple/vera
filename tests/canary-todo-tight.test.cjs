"use strict";
// todo-tight, an experiment of the preview: the tickets of the dashboard's to-do list with less air, fitted to the width the list
// has. Styles alone, in a sheet of its own, so the test reads the sheet; the look was checked in a browser at 380, 620 and 1296px.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const page = dir => read(dir, "skills/hub/templates/dashboard.html"), CANARY = page("canary"), STABLE = page(".");
const sheet = (CANARY.match(/<style>\n\/\* Tight tickets on the to-do list, in a sheet of its own[\s\S]*?<\/style>/) || [""])[0];

test("the preview's page has the tight tickets in a sheet of its own, and Stable's page has none of it", () => {
  assert.ok(sheet, "the sheet is in the preview's page");
  assert.ok(!STABLE.includes("Tight tickets on the to-do list"));
  assert.ok(!STABLE.includes("container: todo"));
});

test("the sizes follow the width of the list itself, and an answer keeps a row of its own", () => {
  assert.match(sheet, /ol\.todo\.todo \{ container: todo \/ inline-size; \}/);
  assert.match(sheet, /\.q \{ font-size: clamp\(14px, [^)]*cqi, 15\.5px\)/);
  // Nothing lays the answers side by side: the list of answers keeps the page's own layout, a row each.
  assert.ok(!/\.opts \{[^}]*(display|flex|grid-template)/.test(sheet), "the sheet gives the answers no layout of its own");
});

test("the field for their own words is one line until they go into it or it holds words, and grows over a moment", () => {
  assert.match(sheet, /form\.say textarea:not\(:focus\):placeholder-shown \{ height: 32px !important; min-height: 32px;/);
  assert.match(sheet, /form\.say textarea \{ transition: height 200ms var\(--ease\), min-height 200ms var\(--ease\)/);
  assert.match(sheet, /@media \(prefers-reduced-motion: reduce\) \{ ol\.todo\.todo form\.say textarea \{ transition: none; \} \}/);
});

test("a wide list has the field beside the answers, and a narrow window a lower Send with room kept for it", () => {
  const wide = sheet.match(/@container todo \(min-width: 900px\) \{([\s\S]*?)\n\}/)[1];
  assert.match(wide, /> \.opts \{ grid-column: 1; order: 3; \}/);
  assert.match(wide, /> form\.say \{ grid-column: 2; order: 4; align-self: stretch; \}/);
  assert.match(wide, /:has\(\.opts > button\):has\(form\.say textarea\)/, "only a ticket with answers and a field");
  const narrow = sheet.match(/@media \(max-width: 460px\) \{([\s\S]*?)\n\}/)[1];
  assert.match(narrow, /li:has\(button\.send\) > \.request-body \{ padding-bottom: 44px; \}/);
  assert.match(narrow, /button\.send \{ height: 36px; \}/);
});

test("the experiment is in the profile and the README, and its patch touches the dashboard alone", () => {
  assert.ok(require(path.join(ROOT, "tools/canary/profile.json")).features.includes("todo-tight"));
  assert.match(read("canary", "README.md"), /^`todo-tight` /m);
  const files = read("tools/canary/todo-tight.patch").match(/^\+\+\+ b\/.*$/gm);
  assert.deepEqual(files, ["+++ b/skills/hub/templates/dashboard.html"]);
});
