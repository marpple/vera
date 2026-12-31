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
}
