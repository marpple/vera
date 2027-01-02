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
const { draw, cssRules, DASHBOARDS } = require("./page.cjs"), { copies } = require("./channel.cjs");

const PAGES = ["walkthrough.html", "doc.html"], ALL = ["", "canary/"].flatMap(root => PAGES.map(name => [root ? "the preview" : "Stable", root, name]));
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8"), sheets = html => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1]));
const said = (rules, selector, prop) => rules.filter(r => r.selector === selector).flatMap(r => [...r.body.matchAll(new RegExp(`(?:^|[;\\s])${prop}: ?([^;]+)`, "g"))].map(m => m[1].trim()));
const SIZE = /(?:^|[;\s])(?:font(?:-size)?|--(?:f1\d|h[12]|fig)): ?([^;]+)/g;
// What is drawn and holds no text may stay in px: dots, lines, arrows, the scrollbars' thumbs and the button back to the top.
const DRAWN = /::(?:before|after)|\.sb|#toTop|\.ind\b|\.hop|\bi(?::first-child)?$|^\.bye > i|^#vc i|\.pgm button$/, BOX = /(?:^|[;\s])(grid-template-columns|(?:min-|max-)?(?:width|height)|--(?:stub|rail|rl|tk|st|bar)): ?([^;]+)/g;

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
    }
    assert.deepEqual([said(rules, ".figs .rounds b", "display")[0], said(rules, ".figs .rounds b", "flex-wrap")[0]], ["flex", "wrap"], "ten rounds take a second line");
  });

  test(`${what}: the number leaves the bar at the top only where it has no room beside the links, and the layout alone decides it`, async () => {
    const state = { lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "OLD-1234567", title: "t", status: "pr", pr: 12345, prUrl: "https://github.com/a/b/pull/12345" }] }] }, draws = (page, search, more) => draw(root + "skills/hub/templates/" + page, { search, state, more });
    const walk = await draws("walkthrough.html", "?w=OLD-1234567-w1", { "walkthroughs/OLD-1234567-w1.js": ["HUB_WALK", { item: "OLD-1234567", round: 1, title: "t", kind: "docs", files: [], purpose: {} }] }), doc = await draws("doc.html", "?f=specs/OLD-1234567.md", { "md/specs/OLD-1234567.md.js": ["HUB_DOC", { path: "specs/OLD-1234567.md", at: "", text: "## A\nx\n## B\ny\n" }] });
    assert.match(walk.html(), /id="mini"><div><a class="home"[^>]*>.*?<\/a><div class="rest"><b>OLD-1234567<\/b><span class="nm">t<\/span><nav class="toc">.*?<\/nav><\/div><a class="pr"/, "the number has no class that another rule could reach");
    assert.match(doc.html(), /id="mini"><div><b>OLD-1234567<\/b><a class="home"[^>]*>.*?<\/a><nav class="toc">/);
    const page = sheets(read(root + "skills/hub/templates/doc.html"));
    for (const [all, row, back] of [[rules, ".mini .rest", [".mini .nm", ".mini .rest > b"]], [page, ".mini > div", [".mini .home", ".mini > div > b"]]]) {
      const the = (selector, prop) => said(all.filter(r => !r.at.length), selector, prop)[0];
      assert.deepEqual([the(row, "flex-flow"), the(row, "align-content"), the(row, "overflow")], ["row-reverse wrap", "flex-start", "clip"], "laid from the right: the first that has no room goes on a second line, which the bar does not show");
      assert.equal(the(all === page ? ".mini > div::before" : ".toc", "height"), "var(--bar)", "the first line is as high as the bar, so the second starts under it");
      assert.deepEqual(back.map(selector => the(selector, "order")), ["1", "2"], "so the number is the first to go, and stands where it is written");
      assert.deepEqual(all.filter(r => /\.mini\b.*\bb\b/.test(r.selector) && /display: none/.test(r.body)).map(r => r.selector), [], "no width and no count of letters hides it");
      if (all === page) assert.equal(the(".mini .nm", "max-height"), "round(down, var(--bar), 1lh)", "a document's name that wraps after a slash is no higher than the bar, and ends after a whole line");
      assert.deepEqual(all.filter(r => /\.rest\b/.test(r.selector) && !r.selector.startsWith(".mini .rest")).map(r => r.selector), [], "the bar's own class stands in no rule outside it");
      assert.ok(all.some(r => /^\.toc$/.test(r.selector) && /flex: 1 1 calc\(6rem - 96px\);/.test(r.body)), "the links keep a strip that is nothing at the usual text size, where no number may leave that had room");
    }
  });
}

// The dashboard, in both copies, with the four views and the experiments of the preview. Its words have the same units as those of the two pages above.
for (const file of DASHBOARDS) {
  const html = read(file), rules = sheets(html), what = file.startsWith("canary/") ? "the preview" : "Stable";

  test(`${what}, dashboard.html: no text has a size or a line in px, in the page's sheets, a view's or an experiment's`, () => {
    const sizes = rules.flatMap(r => [...r.body.matchAll(/(?:^|[;\s])(?:font(?:-size)?|line-height|--f1\d): ?([^;]+)/g)].map(m => [r.selector, m[1]]));
    assert.deepEqual(sizes.filter(([, v]) => /[1-9]px/.test(v)), []);
    assert.ok(sizes.filter(([, v]) => /[\d.]+rem/.test(v)).length > 150, "the scan reads the sheets");
    assert.doesNotMatch(html, /font(?:-size)?: ?(?:\d|\$\{)[^;"`]*px/, "nor in what the script writes");
  });

  // What is drawn and holds no text: the mascot and what it holds, the page's own scrollbars, the beam between two steps. And the narrowest page.
  const DRAWN_HERE = /\.bot\b|\.a-[a-z]|\.sb\b|\.beam/;
  test(`${what}, dashboard.html: what holds text is as wide and as high as the text needs, and a fold follows the browser's setting`, () => {
    const box = /(?:^|[;\s])((?:min-|max-)?width|(?:max-)?height|flex|flex-basis|grid-template-(?:columns|rows)|--(?:rail|stub|col|bar|in|send|fd|si|step)): ?([^;]+)/g;
    const px = rules.filter(r => !DRAWN_HERE.test(r.selector)).flatMap(r => [...r.body.matchAll(box)].filter(m => [...m[2].replace(/100(?:vw|cqi|%) - [\d.]+px|\+ [\d.]+px/g, "").matchAll(/([\d.]+)px/g)].some(n => n[1] >= 14)).map(m => `${r.selector} { ${m[1]}: ${m[2]} }`));
    assert.deepEqual(px, file.startsWith("canary/") ? ["html { min-width: 360px }"] : []);
    const folds = [...new Set(rules.flatMap(r => r.at))].filter(at => /width/.test(at));
    assert.ok(folds.length > 10, "the scan reads the folds");
    for (const at of folds) {
      assert.doesNotMatch(at, /px/, at);
      if (at.startsWith("@media")) { assert.match(at, /[\d.]em\)/, `${at}: em alone follows the setting in a fold of the window`); assert.doesNotMatch(at, /min-width/, `${at}: two folds at one width leave no window between them`); }
    }
  });

  const body = (selector, at = "") => rules.filter(r => r.at.join(" ") === at && r.selector.split(", ").includes(selector)).map(r => r.body).join(" ");
  test(`${what}, dashboard.html: what stands under or over a bar leaves it the height it has grown to`, () => {
    assert.match(body(".mini > .line"), /height: 3\.625rem;/);
    for (const [selector, prop] of [[":root", "--bar"], [":root:not(:has(.mprog))", "--bar"], ["html", "scroll-padding-top"], [".rail-h h2", "top"]]) assert.match(body(selector), new RegExp(`(?:^|\\s)${prop}: calc\\(3\\.625rem \\+ \\d+px\\)`), `${selector} ${prop}`);
    // Send lies along the foot of a narrow ticket: the ticket keeps its height free, in every view.
    const narrow = rules.filter(r => r.at.join() === "@media (max-width: 28.75em)"), last = (end, view, prop) => narrow.filter(r => r.selector.endsWith(end) && (!/data-view/.test(r.selector) || view && r.selector.includes(`"${view}"`))).map(r => r.body.match(new RegExp(`(?:^|\\s)${prop}: ([^;]+)`))?.[1]).filter(Boolean).at(-1);
    for (const view of file.startsWith("canary/") ? ["", "s", "r", "l"] : [""]) {
      const height = last("button.send", view, "height"), room = last("> .request-body", view, "padding(?:-bottom)?");
      assert.match(height, /^[\d.]+rem$/); assert.ok(room.includes(`calc(${height} + `), `${view || "the page"}: ${room} under a button ${height} high`);
    }
  });

  test(`${what}, dashboard.html: a mark that is drawn beside a text grows within the room kept for it`, () => {
    const has = (selector, text) => assert.ok(rules.some(r => r.selector.endsWith(selector) && r.body.includes(text)), `${selector} { ${text} }`);
    has("ul.decs .da", "padding-left: calc(.9375rem + 8px);"); // the arrow is a letter of the answer's own size
    has(".qa-go", "width: 1.75rem;"); has(".qa-field textarea", "padding: 7px calc(1.75rem + 14px) 7px 14px;");
    for (const notch of [".ticket::before", ".ticket::after", ".stub::before"]) has(notch, "width: .875rem;");
    for (const [selector, text] of [[".ticket::after", "left: calc(var(--stub) - .4375rem);"], [".ticket::before", "top: -.4375rem;"], [".ticket::after", "bottom: -.4375rem;"], [".stub::before", "left: -.4375rem; top: calc(50% - .4375rem);"]]) has(selector, text); // half of it, or it leaves the edge
    if (!file.startsWith("canary/")) return;
    assert.match(html, /button\.opt:has\(\.tag\) \{ flex-wrap: wrap; row-gap: 3px; padding-left: calc\(1\.125rem \+ 14px\);/, "At a glance: the letter stands over the padding of a choice with a mark");
    assert.match(html, /\.node \.t \{ padding-right: calc\(1\.125rem \+ 24px\);/, "and the badge over that of a title");
    assert.match(html, /--box: calc\(1\.3125rem \+ 10px\);/); assert.match(html, /--box: calc\(1\.5rem \+ 12px\);/);
    assert.ok(rules.some(r => r.at.join() === "@media (max-width: 22em)" && r.selector === 'html:is([data-view="r"], [data-view="l"])' && r.body.includes("--box: -2px;")), "and where a line holds some twenty letters the mark starts under the letter, or it leaves the choice");
  });

  test(`${what}, dashboard.html: where a line holds some twenty letters what stood beside a text stands over it`, () => {
    const at = "@media (max-width: 22em)", here = rules.filter(r => r.at.join() === at), one = here.find(r => r.selector.startsWith(":root:root :is(.ticket,"));
    assert.ok(22 * 16 < 360, "a fold that no window from 360px on meets at the usual text size");
    assert.ok(one, "the stubs stand over their texts");
    for (const grid of [".ticket", ".wn-row", ".tk", "ol.todo.todo > li", ".node", ".rn", "ul.decs li.dec", "ul.items li.logrow"]) assert.ok(one.selector.includes(grid), grid);
    assert.equal(one.body.trim(), "grid-template-columns: minmax(0, 1fr);");
    const says = (end, text) => assert.ok(here.some(r => r.selector.endsWith(end) && r.body.includes(text)), `${end} { ${text} }`);
    says("ol.todo.todo button.send", "left: 0;"); says(".bk button", "flex: 0 1 auto;"); says(".stage .what", "grid-area: auto / 2;"); says(".node > .st", "position: static;");
    says(".hb .plan :is(div, dd, dd span)", "display: block;"); says(".tablewrap tr", "repeat(8, minmax(0, 1fr))"); says(".lv-k", "grid-column: 1 / -1 !important;"); says(".rows", "display: block;"); says(".up-steps", "display: grid;"); says(".tablewrap thead th", "position: static;"); says(".sr-t", "flex: 1 1 66%;"); says(".sr-t b", "font-size: 1rem;"); says(".nw-g", "flex-wrap: wrap;"); says(".bk-l label", "flex-wrap: wrap;"); says(".bk-l label span", "flex: 1 1 60%;"); says(".nw-l li", "grid-template-columns: 1rem minmax(0, 1fr);"); says(".nw-l .nw-m", "grid-column: 2;"); says(".tree", "--in: calc(.5rem + 10px);"); // the square on the line of the workers, 9px wide, ends before their words
    assert.ok(here.some(r => r.selector === ":root:root:root .track"), "over the rule for English steps, which names a view and a language");
    if (file.startsWith("canary/")) { says(".ph > ol", "flex-wrap: wrap;"); says("#vw:nth-child(n) .vw-r", "grid-template-columns: minmax(0, 1fr);"); says(".td-nav", "display: none;"); says(".fd-c > small", "grid-area: 2 / 1 / auto / -1;"); }
    // At every width: the line of what runs now gives up the reason at its end, then takes a second line, and the reason of a prompt is as wide as its ticket.
    assert.match(body(".hnow"), /flex-wrap: wrap;/); assert.match(body(".hnow .w"), /flex: 1 1 0; min-width: 0; max-width: max-content;/);
    assert.match(body("ol.todo .prompt-info"), /grid-template-columns: minmax\(0, 1fr\);/);
    assert.match(body(".lv-two"), /flex-wrap: wrap;/, "the two buttons that answer for the highest level stand under each other before one leaves the window"); assert.match(body(".lv-confirm"), /grid-template-columns: minmax\(0, 1fr\);/);
    assert.match(body(".mini > .line > .sync", "@media (max-width: 37.5em)"), /max-width: none; white-space: normal;/, "how old the page is takes a second line of the bar before it is cut");
  });
}

// The start page and the closing page of the preview, with the sheet they share, before pages.cjs puts the dashboard's sheets before them.
for (const { name, root } of copies("closing-page")) for (const [file, least] of [["ticket.css", 50], ["closing.html", 8], ["start-page.html", 25]]) {
  const text = read(`${root}skills/hub/pages/${file}`), rules = file.endsWith(".css") ? cssRules(text) : sheets(text), title = `${name}, pages/${file}`, own = body => [...body.matchAll(/(?:^|[;\s])(?:font(?:-size)?|line-height|--u): ?([^;]+)/g)].map(m => m[1]);

  test(`${title}: no text has a size or a line in px, in the sheet or in what the script writes`, () => {
    const sizes = rules.flatMap(r => own(r.body).map(v => [r.selector, v]));
    assert.deepEqual(sizes.filter(([, v]) => /[1-9]px/.test(v)), []);
    assert.ok(sizes.filter(([, v]) => /[\d.]+rem|var\(--u\)/.test(v)).length >= least, "the scan reads the sheet");
    assert.doesNotMatch(text, /font(?:-size)?: ?(?:\d|\$\{)[^;"`]*px/);
  });

  test(`${title}: a fold follows the browser's text size and leaves no width between two rules, and what holds text has no measure in px`, () => {
    const folds = [...new Set(rules.flatMap(r => r.at).filter(at => /width/.test(at)))], DRAWN = /::(?:before|after)|\bi\b|svg|\.stall|\.all-in|\.cn-b$/;
    assert.ok(folds.length > 1, "the scan reads the folds");
    for (const at of folds) { assert.match(at, at.startsWith("@media") ? /[\d.]em\b/ : /[\d.]rem\b/, at); assert.doesNotMatch(at, /px/, at); if (at.startsWith("@media")) assert.doesNotMatch(at, /min-width/, `${at}: two folds at one width leave no window between them`); }
    const box = /(?:^|[;\s])((?:min-|max-)?(?:width|height)|flex|flex-basis|grid-template-(?:columns|rows)|padding-right|--(?:foot|col)): ?([^;]+)/g;
    const px = rules.filter(r => !DRAWN.test(r.selector)).flatMap(r => [...r.body.matchAll(box)].filter(m => [...m[2].replace(/100(?:d?v[wh]|%) - [\d.]+px|\+ [\d.]+px/g, "").matchAll(/([\d.]+)px/g)].some(n => n[1] >= 16)).map(m => `${r.selector} { ${m[1]}: ${m[2]} }`));
    assert.deepEqual(px, []);
  });
}

// Measured in Chrome at the usual text size in every view and both languages. Above 22em, where this number applies, the bar is 249px high at most, on the English closing page at 360px in "Large", after a failed send while the hub's session is closed, and 245px on the start page. Up to 22em it is higher, and the page keeps 60vh free (the next test).
for (const { name, root } of copies("closing-page")) test(`${name}, pages/ticket.css: the end of the page keeps free what the bar at the foot takes with its longest message`, () => {
  const start = read(`${root}skills/hub/pages/start-page.html`).match(/<style id="start-page">([\s\S]*?)<\/style>/)[1], room = [read(`${root}skills/hub/pages/ticket.css`), start].flatMap(cssRules).filter(r => r.selector.includes(".dock p[role]:not([hidden])")).map(r => Number((r.body.match(/--foot: ([\d.]+)rem/) || [0, NaN])[1]) * 16).filter(Number.isFinite);
  assert.ok(room.length && room.every(px => px >= 249), `${room}px`);
});

for (const { name, root } of copies("closing-page")) test(`${name}, pages/ticket.css: where a line holds some twenty letters no button is wider than the page, the bar at the foot leaves part of the window, and the window over the page scrolls as one`, () => {
  const few = cssRules(read(`${root}skills/hub/pages/ticket.css`)).filter(r => r.at.join() === "@media (max-width: 22em)"), says = (selector, text) => assert.ok(few.some(r => r.selector === selector && r.body.includes(text)), `${selector} { ${text} }`);
  says(".rec-b.rec-b", "flex: 0 1 auto; white-space: normal;"); says(".dock.dock", "max-height: 60vh; overflow-y: auto;"); says("html:has(.dock)", "--foot: 60vh !important;");
  says("#end#end", "overflow-y: auto;"); says("#end#end > div", "flex: none;"); says("#end#end section", "overflow: visible;"); says("#end#end .pair", "position: sticky; bottom: 0;");
  // The foot of the start page names what has to be decided one by one, so it is higher than that of the close. With a line of what went wrong the sheet's own number holds both.
  const start = sheets(read(`${root}skills/hub/pages/start-page.html`)).filter(r => r.at.join() === "@media (max-width: 37.5em)" && /--foot/.test(r.body)).map(r => [r.selector, r.body]); assert.deepEqual(start, [["html:root:root:has(.dock)", "--foot: 11.875rem;"]]);
  assert.deepEqual(cssRules(read(`${root}skills/hub/pages/ticket.css`)).filter(r => r.at.join() === "@media (max-width: 57.5em)").map(r => [r.selector, r.body]), [["html:root:has(.dock)", "--foot: 7.75rem;"]], "up to 920px the foot has a second line");
});

test("the preview: a view's sizes are measured in the browser's text size too, and the steps have room in each of them", () => {
  const rules = sheets(read("canary/skills/hub/templates/dashboard.html")), of = (selector, at) => rules.filter(r => r.at.join(" ") === at && r.selector.endsWith(selector)).map(r => r.body).join(" ");
  for (const view of ["s", "r", "l"]) { const own = rules.find(r => r.selector === `html[data-view="${view}"]` && /--f13/.test(r.body)).body; for (const size of ["--f13", "--f14", "--f15", "--f17"]) assert.match(own, new RegExp(`${size}: [\\d.]+rem;`), `${view} ${size}`); }
  assert.match(of(".track", "@media (max-width: 37.5em)"), /grid-template-columns: repeat\(auto-fit, minmax\(max\(var\(--step\), 22%\), 1fr\)\);/, "two rows of steps up to 600px, for the numbers under them");
  assert.match(of(".sync.sync", ""), /flex-wrap: wrap;/, "at a glance how old the page is takes a second line before it is cut");
  assert.match(of(".sync.sync > *", ""), /white-space: normal;/, "and a part that is longer than a line wraps too");
  assert.match(of(".sec-b:not(:has(.lane-h)) > .sm-all", ""), /position: static;/, "with no line over the flow the button has a row of its own, and not the first lane's");
});
