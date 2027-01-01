"use strict";
// page-marks, a part of Stable and of the preview: small signs of the dashboard and the walkthrough page. What opens a session shows two
// corners under the pointer, a line of the log is a card, the work flow has an icon of its own, and the walkthrough page's
// last section and narrow layout line up. All but the icon is style: how it looks is checked in a real browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { unchannel, asPreview } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const page = (hub, name) => fs.readFileSync(path.join(ROOT, hub, "templates", name), "utf8");
const DASH = page("canary/skills/hub", "dashboard.html"), WALK = page("canary/skills/hub", "walkthrough.html");
const line = (text, start) => { const l = text.split("\n").filter(x => x.startsWith(start)); assert.strictEqual(l.length, 1, start); return l[0]; };

test("a stub and a card's id show a corner at the lower left and one at the upper right, and no words over the id", () => {
  for (const start of [".opens::after {", ".node .id .sess::after {"]) {
    const l = line(DASH, start);
    assert.strictEqual((l.match(/var\(--c\) left bottom/g) || []).length, 2, start);
    assert.strictEqual((l.match(/var\(--c\) right top/g) || []).length, 2, start);
    assert.match(l, /content: "";/);
    assert.match(l, /:is\(:hover, :focus-visible(?:, \[data-fail\])?\)::after \{ opacity: 1;/);
  }
  // A session that did not open still says so in words, without the corners behind them.
  assert.match(line(DASH, ".node .id .sess:disabled::after {"), /content: attr\(data-tip\);.* background: none;.* opacity: 1;/);
  assert.match(line(DASH, ".opens[data-fail]::after {"), /content: attr\(data-fail\);.* background: none;/);
});

test("a line of the log is a card as a decision is: a stub behind the dashed line, on the card's ground", () => {
  const card = line(DASH, "ul.items li.logrow {"), dec = line(DASH, "ul.decs li.dec {");
  for (const part of ["grid-template-columns: var(--col) minmax(0, 1fr);", "gap: 0;", "align-items: stretch;", "padding: 0;", "border: 0;", "background: var(--card);"]) assert.ok(card.includes(part) && dec.includes(part), part);
  assert.match(line(DASH, "li.logrow time {"), /border-right: 1px dashed var\(--perf\);/);
});

test("the work flow has one icon on both pages, and every icon is drawn", () => {
  const PARTS = ["M6.7 6H11q3 0 3 3t3 3", "M6.7 18H11q3 0 3-3"];
  for (const [name, text] of [["dashboard", DASH], ["walkthrough", WALK]]) { for (const d of PARTS) assert.strictEqual(text.split(d).length, 2, name); assert.ok(!text.includes("M6 15Q18 15 18 3"), name); }
  // Each name of the list has its drawing: a comment in the middle of a line would take the next one with it.
  const list = DASH.match(/const icons = \{([\s\S]*?)\n  \};/)[1];
  const icons = new Function("part", `return {${list}\n};`)(d => d);
  assert.deepStrictEqual(Object.keys(icons), ["ask", "status", "agents", "flow", "check", "decision", "log"]);
});

test("the walkthrough page: the last section ends with its rail, and a narrow window keeps the marks clear of the stub", () => {
  assert.match(WALK, /\.sec:last-of-type > \.sec-b \{ padding-bottom: 0; \}/);
  const wide = WALK.indexOf(".sec:last-of-type > .sec-b"), narrow = WALK.match(/@media \(max-width: 37\.5em\) \{ main[\s\S]*?\n\}/);
  assert.ok(narrow && wide > 0);
  assert.match(narrow[0], /\.in \{ padding: 12px 14px 12px calc\(\.875rem \+ 11px\); \}/);
  assert.match(WALK, /\.pf > summary::before \{ content: "✓"; position: absolute; left: -\.875rem;/, "so the mark keeps 11px between the dashed edge and its line, whatever the text size");
  assert.ok(narrow[0].includes(".figs > b + span { border-top: 0; }"), "no line over the first figure, under the dashed one");
});

test("Stable's two pages have the same signs", () => {
  for (const has of [/var\(--c\) left bottom/, /M6\.7 6H11q3/]) assert.match(page("skills/hub", "dashboard.html"), has);
  for (const has of [/M6\.7 6H11q3/, /figs > b \+ span/]) assert.match(page("skills/hub", "walkthrough.html"), has);
  // The packager adds one strip under the preview's body tag, in place of the root dashboard's own lines there.
  for (const [name, text] of [["dashboard.html", DASH], ["walkthrough.html", WALK]]) assert.ok(unchannel(text) === unchannel(asPreview(`templates/${name}`)), `${name}: the two differ by the channel's strip and the preview's experiments alone`);
});

test("the walkthrough and the preview's page of a Markdown file keep the dashboard's seam between two pieces", () => {
  const DOC = page("canary/skills/hub", "doc.html"), gap = css => css.match(/--gap: ([^;]+);/)[1];
  assert.deepEqual([DASH, WALK, DOC].map(gap), ["2px", "2px", "2px"]);
  for (const rule of [".rows { display: grid; gap: var(--gap); }", ".fold { margin-top: var(--gap); }", ".fold[open] > summary { margin-bottom: var(--gap) !important; }"]) assert.ok(WALK.includes(rule), rule);
  assert.match(WALK, /\n\.stats \{[^}]* gap: var\(--gap\); margin-bottom: var\(--gap\); \}/);
  for (const [css, name] of [[WALK, "walkthrough"], [DOC, "doc"]]) assert.match(css, /\n\.ticket \{[^}]* margin-bottom: 7px; \}/, `${name}: the first section hangs on the header as on the dashboard`);
});

test("checkpoint links have 24px targets without enlarging the marks", async () => {
  const { draw, DASHBOARDS } = require("./page.cjs");
  for (const file of DASHBOARDS) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    const rule = line(text, ".tablewrap td > a {");
    assert.match(rule, /width: 1\.5rem; height: 1\.5rem; margin-inline: -3px;/);
    assert.match(rule, /align-items: center; justify-content: center; vertical-align: middle;/);
    assert.match(line(text, ".box { border-radius: 50%;"), /width: 1\.125rem; height: 1\.125rem;/);
    for (const lang of ["en", "ko"]) {
      const p = await draw(file, { state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [
        { id: "N1", title: "One", status: "ready", phases: 7, base: "main", pr: 1,
          prUrl: "https://example.invalid/pull/1", walkthrough: "N1-w1" },
        { id: "N2", title: "Two", status: "todo", phases: 0, base: "main" }
      ] }] } });
      const table = p.html().match(/<div class="tablewrap"[\s\S]*?<\/table>/)[0];
      assert.strictEqual((table.match(/<td><a /g) || []).length, 3, lang);
      assert.match(table, /<td><a href="walkthrough.html\?w=N1-w1#6"/);
      assert.match(table, /<td><a href="walkthrough.html\?w=N1-w1#1"/);
      assert.match(table, /<td><a href="https:\/\/example.invalid\/pull\/1"/);
      assert.strictEqual((table.match(/<td><span role="img"/g) || []).length, 13, lang);
    }
  }
});
