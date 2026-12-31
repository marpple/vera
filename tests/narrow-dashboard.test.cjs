"use strict";
// Three rows of the dashboard that made it wider than a narrow window, or cut a text in it, on both copies drawn from data (page.cjs) and in both
// locales: the labels of a summarized row, the names of the last two checkpoints, and the sentence a talk words for a ticket's field. The stand-in has no
// layout, so a test reads what the page draws there and then every rule of its sheets for it, those of the preview's views too. The widths themselves
// were measured in a browser at every 20px from 360 to 760px and at 1440px.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, item, DASHBOARDS } = require("./page.cjs");

const PAGES = DASHBOARDS.map(file => { const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8"); return { file, name: file.startsWith("canary") ? "Canary" : "Stable", rules: cssRules([...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n")) }; });
const each = (name, fn) => { for (const page of PAGES) for (const lang of ["ko", "en"]) test(`${page.name}, ${lang}: ${name}`, () => fn(page, lang)); };
// What the rules whose selector ends in `end` say of a property, in the order of the sheets: ["@-rules value"], a rule of every width without the first part.
const says = (rules, end, prop) => rules.filter(r => r.selector.endsWith(end)).flatMap(r => [...r.body.matchAll(/([\w-]+): ([^;]+)/g)].filter(m => m[1] === prop).map(m => [...r.at, m[2]].join(" ")));

const LABELS = { ko: ["CI 통과", "기준 브랜치보다 뒤처짐", "GitHub에서 변경 요청", "migration"], en: ["CI passed", "Behind its base", "Changes requested on GitHub", "migration"] };
each("the labels of a summarized row take as many lines as they need, under its sentence where both do not fit", async ({ file, rules }, lang) => {
  const p = await draw(file, { state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "pr", 6, { pr: 7, ext: "Waits for N2.", risk: ["migration"] })] }] }, live: { prs: { N1: { pr: 7, ci: "pass", pass: 3, merge: "BEHIND", review: "CHANGES_REQUESTED" } } } });
  p.run("SUM.Lane = true; render()");
  const [, sentence, labels] = p.html().match(/<div class="sr-l"><span>(.*?)<\/span><span class="pills">(.*?)<\/span><\/div>/);
  assert.deepEqual([sentence, [...labels.matchAll(/<span class="pill \w+">(?:<svg.*?<\/svg>)?([^<]*)/g)].map(m => m[1])], ["Waits for N2.", LABELS[lang]]);
  assert.deepEqual(says(rules, ".sr-l", "flex-wrap"), ["wrap"], "the labels go under the sentence at any width");
  assert.equal(says(rules, ".sr-l .pills", "flex-wrap")[0], "wrap", "and take more lines than one");
  assert.deepEqual(says(rules, ".sr-l .pills", "flex").filter(v => /none|^\S+ 0\b/.test(v)), [], "their box gives way to the window");
  assert.deepEqual(says(rules, ".sr-l .pill.pill", "white-space"), [], "a label longer than the row breaks between its words");
  assert.deepEqual(says(rules, ".sr-l > span:first-child", "flex"), ["@media (min-width: 601px) 1 1 14em"], "in a wide window a long sentence gives way before the labels do, but not to nothing");
  assert.deepEqual(says(rules, ".sr-l > span:first-child", "max-width"), ["@media (min-width: 601px) max-content"], "and the labels follow a short one at once");
});

each("the names of the last two checkpoints hang to the left of their dots, hidden and shown, at every width", async ({ file, rules }, lang) => {
  const p = await draw(file, { state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "merged", 8)] }] } }), last = ".rail i:nth-last-child(-n+2) > span", on = ".rail i:nth-last-child(-n+2):hover > span";
  assert.deepEqual([...p.html().match(/<div class="rail"[^>]*>(.*?)<\/div>/)[1].matchAll(/<span>(.*?)<\/span><\/i>/g)].map(m => m[1]).slice(-2), { ko: ["CI 통과", "병합"], en: ["CI passed", "Merged"] }[lang], "the names the rule is for");
  // Without a width of its own: a window made narrow would else turn the names with a transition, and Chrome keeps the width the page had before it.
  assert.deepEqual(says(rules, last, "transform"), ["translateX(-100%) rotate(32deg) scale(.6)"], "the box ends at the dot also while it cannot be seen");
  assert.deepEqual(says(rules, on, "transform"), ["translateX(-100%) rotate(32deg)"]);
  assert.deepEqual(says(rules, last, "transform-origin"), ["right bottom"], "it turns about the end that is at the dot");
});

each("the sentence a talk words for the field keeps a width to be read at, and the button goes under it", async ({ file, rules }, lang) => {
  const p = await draw(file, { state: { lang } });
  assert.match(p.run('qaAnswer({ a: "Yes.\\n\\u270e Send no email." })'), /<div class="qa-put"><small>[^<]+<\/small><span>Send no email\.<\/span><button type="button" data-qa-put="Send no email\.">[^<]+<\/button><\/div>$/);
  assert.deepEqual(says(rules, ".qa-put", "flex-wrap"), ["wrap"], "at every width, not in a narrow window alone");
  assert.deepEqual(says(rules, ".qa-put span", "flex"), ["1 1 14em"], "what does not fit beside this much of the sentence takes another line");
  assert.deepEqual(says(rules, ".qa-put button", "margin-left"), ["auto"], "the button stands at the right, on whichever line");
  for (const box of [".qa", ".qa-form"]) assert.deepEqual(says(rules, box, "grid-template-columns"), ["minmax(0, 1fr)"], `${box} is no wider than the ticket, whatever width the field under it asks for`);
});
