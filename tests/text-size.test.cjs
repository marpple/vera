"use strict";
// The walkthrough's page and a document's (walkthrough.html, doc.html, under skills/ and canary/) follow the text size set in the browser: every size of a
// text is in rem, and so is what holds it. The widths at which a page folds are in em, which in a media query is the browser's own setting. A stand-in
// window has no layout, so what stands here is what the sheets and the script say; that no text is cut or lies over another from 360px to 1440px at 100,
// 125, 150 and 200%, and that nothing moved at 100%, was measured in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules } = require("./page.cjs");

const PAGES = ["walkthrough.html", "doc.html"], ALL = ["", "canary/"].flatMap(root => PAGES.map(name => [root ? "the preview" : "Stable", root, name]));
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8"), sheets = html => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1]));
const said = (rules, selector, prop) => rules.filter(r => r.selector === selector).flatMap(r => [...r.body.matchAll(new RegExp(`(?:^|[;\\s])${prop}: ?([^;]+)`, "g"))].map(m => m[1].trim()));
const SIZE = /(?:^|[;\s])(?:font(?:-size)?|--(?:f1\d|h[12]|fig)): ?([^;]+)/g;
// What is drawn and holds no text may stay in px: dots, lines, arrows, the scrollbars' thumbs and the button back to the top.
const DRAWN = /::(?:before|after)|\.sb|#toTop|\.ind\b|\.hop|\bi(?::first-child)?$|^\.bye > i|^#vc i/, BOX = /(?:^|[;\s])(grid-template-columns|(?:min-|max-)?(?:width|height)|--(?:stub|rail|rl|tk|st|bar)): ?([^;]+)/g;

for (const [what, root, name] of ALL) {
  const html = read(`${root}skills/hub/templates/${name}`), rules = sheets(html), title = `${what}, ${name}`;

  test(`${title}: no text has a size in px, in a sheet or in what the script writes`, async () => {
    const sizes = rules.flatMap(r => [...r.body.matchAll(SIZE)].map(m => [r.selector, m[1]]));
    assert.deepEqual(sizes.filter(([, v]) => /\dpx/.test(v)), []);
    assert.ok(sizes.filter(([, v]) => /[\d.]+rem/.test(v)).length > 25, "the scan reads the sheets");
    const state = { lanes: [{ name: "Lane", countsAsPr: true, items: [] }] }, long = "OLD-1234567", p = name === "doc.html" ? await draw(root + "skills/hub/templates/" + name, { search: `?f=specs/${long}.md`, state, more: { [`md/specs/${long}.md.js`]: ["HUB_DOC", { path: "", at: "", text: "# A\n" }] } })
      : await draw(root + "skills/hub/templates/" + name, { search: `?w=${long}-w1`, state, more: { [`walkthroughs/${long}-w1.js`]: ["HUB_WALK", { item: long, round: 1 }] } });
    assert.ok(p.html().includes(`<b style="font-size:1.6875rem">${long}</b>`), "a long id is written smaller, and grows too");
    assert.doesNotMatch(html, /font-size: ?\$\{[^`]*px/);
  });

  test(`${title}: the page folds by the browser's text size, and no width falls between two rules`, () => {
    const folds = [...new Set(rules.flatMap(r => r.at).filter(a => /width/.test(a)))];
    assert.ok(folds.length > 0);
    assert.deepEqual(folds.filter(a => /px|rem/.test(a)), [], "rem and em are the same there, and one word is enough");
    // At 125% a width of 751px is over 37.5em and under 37.5625em: a rule for "wider" names the same number as the one for "up to".
    assert.deepEqual(folds.filter(a => /min-width/.test(a)), []);
  });

  test(`${title}: what holds text has no width and no height in px`, () => {
    const inPx = rules.filter(r => !DRAWN.test(r.selector)).flatMap(r => [...r.body.matchAll(BOX)].map(m => [`${r.selector} { ${m[1]} }`, m[2].replace(/calc\((?:[^()]|\([^()]*\))*(?:%|vw|rem)(?:[^()]|\([^()]*\))*\)/g, "")])).filter(([, v]) => /[1-9]\d*px/.test(v)).map(([where, v]) => `${where}: ${v}`);
    assert.deepEqual(inPx, root ? ["#vc { min-height }: 36px"] : [], "the preview's strip only starts at that height");
  });

  test(`${title}: the bar at the top grows with its words, and what is scrolled to stops under it`, () => {
    assert.deepEqual(said(rules, ":root", "--bar"), ["calc(2.25rem + 20px)"], "56px at 100%");
    assert.deepEqual(said(rules, ".mini > div", "height"), ["var(--bar)"]);
    assert.match(said(rules, "html", name === "doc.html" ? "scroll-padding-top" : "scroll-padding")[0], /^calc\(var\(--bar\) \+ 18px\)/);
    assert.deepEqual(said(rules, name === "doc.html" ? ".rail-h > div" : ".rail-h h2", "top"), ["calc(var(--bar) + 4px)"], "and so does the number of a section");
  });
}

for (const root of ["", "canary/"]) {
  const rules = sheets(read(root + "skills/hub/templates/walkthrough.html")), what = root ? "the preview" : "Stable", few = "@media (max-width: 22em)";
  const at = (selector, prop) => said(rules.filter(r => r.at[0] === few), selector, prop)[0];

  test(`${what}: where a line holds some twenty letters, a row's stub stands over its text, and code keeps one column of numbers`, () => {
    for (const row of [".rows > li:not(.ch, .fi)", ".chh", ".fold > summary"]) assert.equal(at(row, "grid-template-columns"), "minmax(0, 1fr)", row);
    assert.equal(at(".bye", "grid-template-columns"), "minmax(0, 1fr)", "the count after an approval");
    assert.deepEqual([at(".stub", "grid-row"), at(".end", "grid-column"), at(".st", "white-space")], ["auto", "1", "normal"]);
    assert.deepEqual([at(".cd .r", "grid-template-columns"), at(".cd .r > .o", "display")], ["2.625rem 1rem minmax(0, 1fr)", "none"]);
    assert.deepEqual([at(".r > code", "padding-left"), at(".r > code", "text-indent")], ["2ch !important", "-2ch !important"], "a line that goes on starts two characters in, not under its own indent");
  });

  test(`${what}: there the bar at the foot leaves the page part of the window, and its buttons stay in sight`, () => {
    assert.deepEqual([at("#reviewDock", "max-height"), at("#reviewDock", "overflow-y")], ["60vh", "auto"], "what it says is scrolled in the bar");
    assert.deepEqual([at("#reviewDock .commands", "position"), at("#reviewDock .commands", "bottom")], ["sticky", "0"]);
    assert.equal(at("#reviewDock .mail > div", "position"), "static", "what waits opens in the bar: over it, the bar would cut it off");
  });

  test(`${what}: the mark of a test has its own width free at the left of its line`, () => {
    assert.deepEqual([said(rules, ".pf > summary::before", "left"), said(rules, ".in", "padding")[0]], [["-.875rem"], "11px var(--pad) 11px calc(.875rem + 6px)"]);
    assert.equal(said(rules, ".gt", "padding")[0], "12px var(--pad) 13px calc(5.875rem + 6px)", "a chapter's words start where its title does");
    assert.equal(said(rules, ".ch > .chh > .end", "padding")[0], "0 var(--pad) 10px calc(.875rem + 6px)", "and so do the names of its files, where they stand under it");
  });

  test(`${what}: the yellow box of a header holds its longest number, figure and list of rounds, at every width`, async () => {
    for (const [file, page] of [["walkthrough.html", rules], ["doc.html", sheets(read(root + "skills/hub/templates/doc.html"))]]) {
      const wide = (selector, prop) => said(page.filter(r => !r.at.length), selector, prop)[0], thin = (width, selector, prop) => said(page.filter(r => r.at[0] === `@media (max-width: ${width}em)`), selector, prop)[0];
      assert.deepEqual([wide(".figs > b", "white-space"), wide(".figs > b", "overflow-wrap")], [undefined, "anywhere"], `${file}: the number breaks before it leaves the box`);
      assert.deepEqual([wide(".figs span", "flex-wrap"), wide(".figs span b", "white-space"), wide(".figs span b", "margin-left")], ["wrap", "normal", "auto"], `${file}: a figure stands under its label, and goes on between its words`);
      assert.equal(thin(37.5, ".figs", "grid-template-columns"), "auto minmax(min-content, 1fr)", `${file}: beside a long number the figures keep their longest word`);
      assert.deepEqual([thin(22, ".figs", "grid-template-columns"), thin(22, ".figs > b", "grid-row"), thin(22, ".figs span", "grid-column")], ["minmax(0, 1fr)", "auto !important", "1"], `${file}: the number stands over the figures`);
      assert.equal(thin(file === "doc.html" ? 22 : 37.5, ".mini b.id", "display"), "none !important", `${file}: a long number leaves the bar at the top its links`);
    }
    assert.deepEqual([said(rules, ".figs .rounds b", "display")[0], said(rules, ".figs .rounds b", "flex-wrap")[0]], ["flex", "wrap"], "ten rounds take a second line");
    assert.equal(said(rules.filter(r => r.at[0] === "@media (max-width: 27.125em)"), ".mini b.tight", "display")[0], "none !important", "a number leaves the bar where it and the link to its pull request have no room together");
    const bar = async (item, pr) => (await draw(root + "skills/hub/templates/walkthrough.html", { search: `?w=${item}-w1`, state: { lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: item, title: "t", status: "pr", pr, prUrl: "https://github.com/a/b/pull/" + pr }] }] }, more: { [`walkthroughs/${item}-w1.js`]: ["HUB_WALK", { item, round: 1, title: "t", kind: "docs", files: [], purpose: {} }] } })).html().match(/id="mini">.*?<\/a>(<b[^>]*>)/)[1];
    assert.deepEqual([await bar("A3", 14), await bar("D11", 905), await bar("OLD-1234567", 1)], ["<b>", '<b class="tight">', '<b class="id">']);
    const round = { item: "OLD-1234567", round: 1, title: "t", kind: "mechanical", files: [], purpose: {} }, state = { lanes: [{ name: "Lane", countsAsPr: true, items: [] }] };
    const walk = await draw(root + "skills/hub/templates/walkthrough.html", { search: "?w=OLD-1234567-w1", state, more: { "walkthroughs/OLD-1234567-w1.js": ["HUB_WALK", round] } }), doc = await draw(root + "skills/hub/templates/doc.html", { search: "?f=specs/OLD-1234567.md", state, more: { "md/specs/OLD-1234567.md.js": ["HUB_DOC", { path: "specs/OLD-1234567.md", at: "", text: "## A\nx\n" }] } });
    for (const p of [walk, doc]) assert.ok(p.html().includes('<b class="id">OLD-1234567</b>'));
  });
}
