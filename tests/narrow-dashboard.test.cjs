"use strict";
// What made the dashboard wider than a narrow window, or broke or cut a text in it, on both copies drawn from data (page.cjs) and in both locales: the
// labels of a summarized row, the names of the last two checkpoints, the sentence a talk words for a ticket's field, the names over the checkpoint table
// and under the steps, the buttons of a card, a suggested option, the hint of a field, and long ids. The stand-in has no layout, so a test reads what the
// page draws there and then every rule of its sheets for it, those of the preview's views too. The widths themselves were measured in a browser, from 360
// to 1440px, each word against the lines it stands on.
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
  assert.deepEqual(says(rules, ".sr-l > span:first-child", "flex"), ["@media (width > 37.5em) 1 1 14em"], "in a wide window a long sentence gives way before the labels do, but not to nothing");
  assert.deepEqual(says(rules, ".sr-l > span:first-child", "max-width"), ["@media (width > 37.5em) max-content"], "and the labels follow a short one at once");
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

// The widest word of a set of names in em, by the widths of the letters in the page's face ("Implementation" is 7.3em in a browser, and a Korean letter .87em).
const em = names => Math.max(...names.flatMap(n => n.split(/[ ·]+/)).map(w => [...w].reduce((n, c) => n + (/[가-힣]/.test(c) ? .87 : /[mwMW]/.test(c) ? .87 : /[iltfrjI]/.test(c) ? .3 : /[A-Z]/.test(c) ? .7 : .58), 0)));
// Up to which width of its box, in em, a rule in a container query of that name holds.
const upTo = (rules, box, end, prop) => says(rules, end, prop).flatMap(v => { const m = v.match(new RegExp(`^@container ${box} \\(max-width: (\\d+)em\\) (.*)$`)); return m ? [[Number(m[1]), m[2]]] : []; });

each("a name over the checkpoint table runs down its column where the column is narrower than its longest word, and breaks inside none", async ({ file, rules }, lang) => {
  const p = await draw(file, { state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "pr", 6)] }] } });
  const names = [...p.html().matchAll(/<span class="ph">(.*?)<\/span>/g)].map(m => m[1]), end = { ko: ".tablewrap .ph.ph", en: ".tablewrap .ph:lang(en)" }[lang];
  assert.equal(names.length, 8);
  assert.deepEqual([says(rules, ".tablewrap", "container"), says(rules, ".tablewrap .ph", "overflow-wrap"), says(rules, ".tablewrap:lang(ko) .ph", "overflow-wrap")], [["heads / inline-size"], ["normal"], ["normal"]], "no rule of any view lets a word of them break");
  const [[most, mode]] = upTo(rules, "heads", end, "writing-mode");
  assert.equal(mode, "vertical-rl");
  assert.ok(most >= 8 * em(names), `${most}em for eight columns of ${em(names).toFixed(1)}em`);
  assert.ok((most - 5.5) / 8 <= em(names) + .8, `${most}em: a name that fits its column is not turned`); // 5.5: the first column
  assert.deepEqual(upTo(rules, "heads", end, "white-space"), [[most, "nowrap"]], "on one line, as long as it is");
  assert.deepEqual(rules.filter(r => /\.tablewrap (thead|\.ph)/.test(r.selector) && /(^|[\s;])(max-)?height:/.test(r.body)), [], "and no height that larger letters would leave");
});

// "Walkthrough" is 3.925em wide in the narrow face without spacing, measured in a browser; a card's button is 9px narrower than the first column.
each("the longest word on a card's button is narrower than the button at every width of the first column", ({ rules }) => {
  const own = prop => says(rules, ":lang(en) .node .links > *", prop), cols = rules.filter(r => r.selector === ":root").flatMap(r => [...r.body.matchAll(/--col: ([\d.]+)rem/g)].map(m => [r.at.join(" "), 16 * m[1]]));
  assert.deepEqual([own("font"), cols], [["600 .75rem/1.4 var(--display)"], [["", 56], ["@media (width > 37.5em)", 64], ["@media (width > 56.25em)", 72]]]);
  const [wide, narrow] = own("letter-spacing").map(v => Number(v.match(/(-?[\d.]+)em$/)?.[1])), width = spacing => 12 * (3.925 + 11 * spacing);
  assert.ok(width(wide) <= 64 - 9, `${width(wide)}px from 601px on`);
  assert.ok(narrow !== undefined && own("letter-spacing")[1].startsWith("@media (max-width: 37.5em) ") && width(narrow) <= 56 - 9 - 1, `${width(narrow ?? wide)}px in the 47px of a narrow window`);
  // Roomy and Large set 13px, and Roomy has the same first column in a window up to 460px.
  for (const v of says(rules, ":lang(en) .node.node .links > *", "letter-spacing")) assert.ok(13 * (3.925 + 11 * Number(v.match(/(-?[\d.]+)(em)?$/)[1])) <= 56 - 9 - 1, v);
});

each("an option breaks a long name before it leaves its card, and in Large two stand side by side only where both have room for their ids", ({ name, rules }) => {
  const LARGE = "@container vw-todo (max-width: 47.5rem)", opt = rules.filter(r => /\.opts\b.*button\.opt(?![^ ]*::)[^ ]*$/.test(r.selector));
  assert.ok(opt.length > 5 && says(rules, "body", "overflow-wrap").includes("anywhere"), "what an option takes over from the page");
  assert.deepEqual(opt.filter(r => /overflow-wrap|word-break|white-space/.test(r.body) && !r.at.includes(LARGE)).map(r => r.selector), [], "the text of an option is free, and a name in it may be wider than the card");
  const pair = rules.filter(r => r.at.includes(LARGE) && r.selector.includes("ol.todo.todo > li:not(.tn-ask) .opts:has(button)")).map(r => [r.selector.split(".opts:has(button)")[1].trim(), r.body]);
  assert.deepEqual(new Map(pair), new Map(name === "Canary" ? [["", "display: flex; flex-wrap: wrap;"], ["> button.opt", "flex: 1 1 calc(50% - 4px); max-width: 100%; overflow-wrap: break-word;"], ["> button.opt.unsure", "flex-basis: 100%;"]] : []), "as wide as the longest part of its id, and never wider than the card");
});

each("the mark of a suggested option goes under its text before the text is narrower than its words", ({ rules }) => {
  const opt = "ol.todo .opts > button.opt:has(.tag)";
  assert.ok(says(rules, opt, "flex-wrap").includes("wrap"), "at every width");
  assert.ok(says(rules, `${opt} > span:not(.tag)`, "flex").includes("1 1 11em"));
});

each("the hint of an empty field is as high as its lines in a narrow window", ({ rules }) => {
  const hint = rules.filter(r => r.selector.endsWith("form.say.say textarea:not(:focus):placeholder-shown"));
  assert.deepEqual(hint.map(r => r.at), [["@media (max-width: 37.5em)", "@supports (field-sizing: content)"]]);
  assert.match(hint[0].body, /field-sizing: content; height: auto !important;/, "over the height of one line, which is !important too");
});

each("the hint of an empty talk is as high as its lines in a narrow window, also while the field has the focus, and one line keeps the height of a field that is written in", ({ rules }) => {
  const hint = rules.filter(r => /^\.qa-field textarea:.*placeholder-shown/.test(r.selector));
  assert.deepEqual(hint.map(r => [r.selector, r.at]), [[".qa-field textarea:placeholder-shown", ["@media (max-width: 37.5em)", "@supports (field-sizing: content)"]]]);
  assert.match(hint[0].body, /^field-sizing: content; height: auto !important; min-height: 2\.25rem; padding-bottom: 5px;$/, "over the height a text gave it");
});

each("in the list of what is under way the word for where an item stands is whole beside a long id", async ({ file, rules }, lang) => {
  const p = await draw(file, { state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [item("NIGHTLY-DEFAULT-3", "active", 2)] }] } });
  assert.match(p.html(), new RegExp(`<ul class="rn-n"><li><b>.*?NIGHTLY-DEFAULT-3.*?</b><em>${{ ko: "구현 단계", en: "Implementation" }[lang]}</em>`));
  assert.deepEqual(says(rules, ".rn-n", "grid-template-columns").filter(v => v.startsWith("@media (max-width: 28.75em)")), ["@media (max-width: 28.75em) auto minmax(min-content, 1fr)"], "the id gives way before the longest word does");
  assert.deepEqual([says(rules, ".rn-n em", "white-space"), says(rules, ".rn-n em", "overflow-wrap")], [["nowrap", "@media (max-width: 28.75em) normal"], ["@media (max-width: 28.75em) break-word"]], "several words take a second line, and none breaks inside while it fits");
});

each("a jump to a card leaves the room of its lane's band, as high as it is", async ({ file }, lang) => {
  const p = await draw(file, { state: { lang } }), set = [], heads = [50, 299, 0].map((offsetHeight, k) => ({ offsetHeight, parentNode: { style: { setProperty: (...a) => set.push([k, ...a]) } } }));
  p.app.querySelectorAll = q => q === ".lane-t" ? heads : [];
  p.run("fitIds()");
  assert.deepEqual(set, [[0, "--head", "50px"], [1, "--head", "299px"]], "one in a folded section has no height yet: unfolding it measures again");
});

each("an id wider than its place breaks at its hyphens, in smaller letters where a part is wider still, never under 11px of the usual text size, and inside a part only there", async ({ file, rules }, lang) => {
  // An id of the letters `text`, each half as wide as it is high, in a place `room` px wide, with the root at `root` px. The stand-in breaks as the page lets it: after a hyphen, and before one once the script made a place for it.
  const fit = async (text, room, { root = 16, full = 20, pad = 4 } = {}) => {
    const p = await draw(file, { state: { lang } }), size = () => parseFloat(b.style.fontSize) * (b.style.fontSize?.endsWith("rem") ? root : 1) || full;
    const b = { style: {}, textContent: text, children: [], parentNode: { clientWidth: room + pad }, matches: () => false, set innerHTML(h) { this.html = h; }, get innerHTML() { return this.html ?? this.textContent; },
      get offsetWidth() { const parts = this.html ? this.html.split("<wbr>").map(h => h.replace(/<[^>]*>/g, "")) : this.textContent.split(/(?<=-)/); return Math.max(...(this.style.width === "min-content" ? parts : [parts.join("")]).map(x => x.length)) * size() / 2; } };
    p.ctx.getComputedStyle = e => ({ fontSize: (e === b ? size() : root) + "px", paddingLeft: pad / 2 + "px", paddingRight: pad / 2 + "px" });
    p.app.querySelectorAll = q => q.startsWith("ol.todo .stub b") ? [b] : []; p.run("fitIds()");
    return [b.style.fontSize, b.style.overflowWrap, b.innerHTML.replace(/<[^>]*>/g, m => m === "<wbr>" ? "|" : "")];
  };
  assert.deepEqual(await fit("N1", 40), ["", "", "N1"], "one that fits is left as it is");
  assert.deepEqual(await fit("PLAN-12", 56), ["1rem", "", "PLAN-12"], "one line, in smaller letters");
  assert.deepEqual(await fit("SETTINGS-43", 54), ["0.75rem", "break-word", "SETTINGS-43"], "under 12px it takes two lines");
  assert.deepEqual(await fit("SETTINGS-43", 44), ["0.6875rem", "break-word", "SETTINGS|-43"], "its first part is wider than the place at 11px: the hyphen goes to the second line");
  assert.deepEqual(await fit("NOTIFICATIONS-7", 44), ["0.6875rem", "anywhere", "NOTIFICATIONS|-7"], "a part that is wider still breaks inside");
  // Twice the text size in twice the place is the same picture, twice as large. The size is in rem: a page that is open follows a change of the setting before it is drawn again.
  for (const [text, room, full] of [["PLAN-12", 56, 20], ["SETTINGS-43", 54, 20], ["SETTINGS-43", 44, 20], ["NOTIFICATIONS-7", 44, 20]]) {
    assert.deepEqual(await fit(text, room * 2, { full: full * 2, root: 32 }), await fit(text, room, { full }), text);
  }
  for (const [text, room] of [["NIGHTLY-DEFAULT-3", 300], ["SETTINGS-43", 44]]) assert.deepEqual(await fit(text, room, { root: 32, full: 44, pad: 28 }), await fit(text, room, { root: 32, full: 44 }), `${text}: the room is what the padding of its stub leaves, as in a window of 360px at 200%`);
  assert.deepEqual(await fit("SETTINGS-43", 44, { pad: 7 }), await fit("SETTINGS-43", 47), "at the usual size 4px are taken off, whatever the padding, so that no id there changes its size");
  const p = await draw(file, { state: { lang } }), marks = ["ul.decs .did", ".chip"].map(q => ({ q, style: {}, children: [], textContent: "AB", clientWidth: 60, parentNode: { clientWidth: 60 }, offsetWidth: 80, matches: s => q.endsWith(s) }));
  p.ctx.getComputedStyle = e => ({ fontSize: marks.includes(e) ? "20px" : "16px" });
  p.app.querySelectorAll = q => q === "ul.decs .did, .chip" ? marks : [];
  p.run("fitIds()");
  assert.deepEqual(marks.map(b => b.style.fontSize), ["0.9375rem", "0.9375rem"], "the id of a decision and those under a step");
  for (const box of [".rows", ".hb .plan"]) for (const v of says(rules, box, "grid-template-columns")) assert.match(v, /^max-content fit-content\(38%\) minmax\(0, 1fr\)/, `${box}: no id takes the row, or the page's width`);
  assert.deepEqual([says(rules, ".hb .plan dd b", "white-space"), says(rules, ".sr-t b", "white-space")], [["normal"], []]);
  assert.deepEqual(says(rules, ".sr-t span", "flex"), ["@media (max-width: 37.5em) 1 1 8em", "@media (max-width: 22em) 1 1 100%"], "on a narrow page the title goes under an id that leaves it less");
});

each("where the browser's text is larger than usual, a line that is shortened at the usual size takes the lines it needs", async ({ file, rules }, lang) => {
  const p = await draw(file, { state: { lang } }), root = p.ctx.document.documentElement; let size = 16;
  p.ctx.getComputedStyle = () => ({ fontSize: size + "px" });
  const large = px => { size = px; p.run("fitIds()"); return "large" in root.dataset; };
  assert.deepEqual([16, 20, 32, 16, 12].map(large), [false, true, true, false, false], "the page says so with each draw, and takes it back");
  const own = rules.filter(r => r.selector.startsWith(":root:root[data-large]")), whole = own.find(r => /white-space: normal;/.test(r.body));
  // Every text of the page that is cut after a line or two, but for the name in the bar at the top, which the header says whole, and the last words of a talk that is folded.
  const cut = rules.filter(r => /text-overflow: ellipsis|-webkit-line-clamp: \d/.test(r.body) && !/\.mini|\.qa-peek span$|summary\.qa-q span$|data-view|\.fd-s/.test(r.selector)).map(r => r.selector);
  if (/^canary/.test(file)) assert.deepEqual(says(rules, ":root[data-large] .fd-s", "white-space"), ["normal"], "the line of a folded section, which fold-sections adds");
  assert.deepEqual([...cut].sort(), [".hb-say", "ol.todo li:has(.sent:not(.fail)) .q", ".nw-t span", ".about .pulse:not(:has(.pill)) .sync", ".about .next span", ".hnow .w", ".facts .lives > * > :is(span, b)", ".nw-p", ".nw-f span", ".sr-t span", ".sr-l > span", ".bk-l label span", ".bk-l li > div span", ".qa-now span"].sort(), "a new one belongs in a rule below");
  for (const s of [".sync", ".next span", ".hnow .w", ".facts span", ".facts b", ".nw-p", ".nw-f span", ".sr-t span", ".sr-l > span", ".bk-l label span", ".bk-l li > div span", ".wn-text > *", ".qa-now span"]) assert.ok(whole?.selector.match(/is\((.*)\)/)[1].split(", ").includes(s), s);
  const more = own.find(r => r.body.includes("-webkit-line-clamp: none;")).selector.match(/is\((.*)\)$/)[1];
  for (const s of [".hb-say", ".sr-t span", ".nw-t span", "ol.todo li:has(.sent:not(.fail)) .q"]) assert.ok(more.split(", ").includes(s), `${s}: nor after two lines`);
  if (/^canary/.test(file)) assert.match(rules.find(r => r.selector.includes("[data-large]") && r.selector.endsWith(".wn-text")).body, /flex: 1 1 10em;/, "At a glance: how long a worker has been at it goes under a text that it leaves too little room");
  // Send's word stands upright between the two folds of its column, three letters high in Korean with its sign under it: a low ticket is as high as both.
  const [low, ...rest] = own.filter(r => r.at.length);
  assert.deepEqual([low?.at, low?.selector, low?.body.trim(), rest], [["@media (28.75em < width <= 56.25em)"], ":root:root[data-large] ol.todo.todo > li:has(button.send) > .request-body", "min-height: calc(4.3rem + 18px);", []]);
});

each("a text size that changes while the page is open holds from the page's next reading, also on a closed hub, and a reading that finds the same one does nothing", async ({ file }, lang) => {
  const now = "2026-12-24T10:00:00Z"; // five readings from here find the same files and the same half minute, so that none of them draws the page
  for (const closed of [false, true]) {
    const p = await draw(file, { now, live: { at: now, stateAt: now }, state: { lang, closed } }), root = p.ctx.document.documentElement; let size = 16, fits = 0;
    Object.assign(p.ctx, { getComputedStyle: () => ({ fontSize: size + "px" }), Event: class { constructor(type) { this.type = type; } }, dispatchEvent: e => p.tell(e.type) });
    const all = p.app.querySelectorAll; p.app.querySelectorAll = q => { if (q === ".lane-t") fits++; return all(q); };
    p.run("fitIds()");
    const look = async px => { size = px; fits = 0; await p.tick(); return ["large" in root.dataset, fits]; };
    assert.deepEqual([await look(16), await look(32), await look(32), await look(16), await look(16)], [[false, 0], [true, 1], [true, 0], [false, 1], [false, 0]], closed ? "closed" : "open");
  }
});

each("on a phone the header's words take a second line in place of an ellipsis", ({ rules }) => {
  assert.deepEqual(says(rules, ".about .next.next span", "white-space"), ["@media (max-width: 26.25em) normal"]);
  assert.equal(says(rules, ".about .pulse.pulse:not(:has(.pill))", "flex-wrap")[0], "@media (max-width: 26.25em) wrap");
});

each("the ring of a checkpoint's link stays off the marks beside it", ({ rules }) => assert.deepEqual(says(rules, ".tablewrap td > a:focus-visible", "outline-offset"), ["-1px"]));

// A browser drops a rule that names a pseudo-element inside :is(), :where() or :not().
each("no rule names a pseudo-element where a browser drops it", ({ rules }) => assert.deepEqual(rules.filter(r => /:(is|where|not)\([^()]*::/.test(r.selector)).map(r => r.selector), []));

// The names under the steps: one row with its line only while each step holds its longest word. Regular has them in a list.
for (const { file, name, rules } of PAGES.filter(p => p.name === "Canary")) for (const lang of ["ko", "en"]) test(`${name}, ${lang}: the steps stand in several rows where one is narrower than the longest word under it`, async () => {
  const p = await draw(file, { state: { lang } }), names = Object.values(JSON.parse(p.run("JSON.stringify(T.stage)"))), end = { ko: ".track", en: ".track:lang(en)" }[lang];
  assert.deepEqual([says(rules, ".sec-b:has(> .track)", "container"), says(rules, ".stage .lbl", "overflow-wrap")], [["steps / inline-size"], ["normal"]]);
  const [[most, columns]] = upTo(rules, "steps", end, "grid-template-columns"), [[, least]] = upTo(rules, "steps", end, "--step");
  assert.match(columns, /^repeat\(auto-fit, minmax\(max\(var\(--step\), 22%\), 1fr\)\)$/);
  assert.ok(parseFloat(least) >= em(names) && most >= 8 * em(names), `${least} and ${most}em for words of ${em(names).toFixed(1)}em`);
  assert.ok(most / 8 <= em(names) + 1.1, `${most}em: steps that hold their words keep one row and its line`);
  for (const line of { ko: [".beam", ".track::before"], en: [".beam:lang(en)", ".track:lang(en)::before"] }[lang]) assert.ok(rules.some(r => r.selector.endsWith(line) && r.at.includes(`@container steps (max-width: ${most}em)`) && r.body.includes("display: none")), `${line} is drawn for one row`);
});
