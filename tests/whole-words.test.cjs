"use strict";
// The walkthrough's page and a document's (walkthrough.html, doc.html, under skills/ and canary/) keep every word and every button whole in a narrow
// window: a word goes to the next line, a path wraps after a slash, the buttons take a second line, and a flow whose columns are too narrow for a word
// is drawn as a list. A stand-in window has no layout, so what stands here is what the pages draw and the rules that hold it; that nothing breaks or
// leaves the window from 360px to 1440px, in both languages and every view, was measured in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, item } = require("./page.cjs");

const WALK = "skills/hub/templates/walkthrough.html", DOC = "skills/hub/templates/doc.html", COPIES = ["", "canary/"];
const LONG = "apps/backend/saved-searches/saved-search-repository.service.ts", NAME = 'saved<span class="hy">-s</span>earch<span class="hy">-r</span>epository.service.ts', CUT = `apps/<wbr>backend/<wbr>saved<span class="hy">-s</span>earches/<wbr>${NAME}`;
const rulesOf = file => [...fs.readFileSync(path.join(__dirname, "..", file), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1]));
// What the rules of one selector say of a property, in the sheet's order; `narrow`: those of a window up to 600px alone, 37.5em at the usual text size.
const says = (rules, selector, prop, narrow) => rules.filter(r => r.selector === selector && (narrow ? r.at.includes("@media (max-width: 37.5em)") : !r.at.length)).flatMap(r => [...r.body.matchAll(new RegExp(`(?:^|[;\\s])${prop}: ([^;]+)`, "g"))].map(m => m[1].trim()));
// Every rule that sets a property on something under `within`, also in a view of the display settings.
const setBy = (rules, within, prop, value) => rules.filter(r => within.test(r.selector) && new RegExp(`(?:^|[;\\s])${prop}: ${value}`).test(r.body)).map(r => r.selector);

const STEP = (title, node, line) => ({ title, file: LONG, line, code: "one();\ntwo();", node });
const ROUND = { item: "N1", round: 1, head: "abc1234", title: "Adds one", owner: "Dev", worker: "W", date: "2027-01-01", base: "main", branch: "b", kind: "behaviour",
  purpose: { why: `See ${LONG} first.`, after: "Right.", spec: [{ id: "C1", title: "One more", text: `It is in \`${LONG}\`.` }] },
  map: { layers: ["code"], nodes: ["a", "b", "c", "d"].map(id => ({ id, label: `Part ${id}`, layer: "code", file: LONG, state: "changed" })), links: [] },
  flow: ["a", "a", "a", "b", "b", "c", "d", "d"].map((node, k) => STEP(`Step ${k}`, node, 1 + 2 * k)), edges: [{ name: "Apart", steps: [{ title: "elsewhere", file: LONG, line: 40 }] }],
  guide: [{ title: "How", text: "Here.", parts: [{ file: LONG, from: 1, to: 60 }] }], design: [{ decision: "One", why: "Short", rule: "docs/saved-searches/limits.md" }], data: [{ table: "saved_searches", stores: "Each search" }],
  risks: [{ area: "concurrency", guard: "One at a time." }, { area: "permissions", guard: "None new." }], files: [{ path: LONG, added: 1, removed: 0, role: "sum" }], tests: [{ spec: "C1", test: "adds", file: LONG, line: 9, asserts: "two" }], injections: [{ broke: "One", red: [`other ${LONG}`] }], verify: { command: `node --test ${LONG}`, summary: "All pass." },
  review: [{ round: 1, verdict: "PASS", head: "abc1234", findings: [{ level: "non-blocking", file: LONG, line: 2, what: "A note" }] }], qa: [{ q: `Why ${LONG}?`, a: "So.", refs: [`${LONG}:3`] }] };
const open = (root, round = {}, o = {}) => draw(root + WALK, { search: "?w=N1-w1", state: { lang: "en", lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "walk", 4, { walkthrough: "N1-w1" })] }] }, more: { "walkthroughs/N1-w1.js": ["HUB_WALK", { ...ROUND, ...round }] }, ...o });

for (const root of COPIES) {
  const walk = rulesOf(root + WALK), doc = rulesOf(root + DOC), what = root ? "the preview" : "Stable";

  test(`${what}: the chapter number of an exception's row is set at 13px at the usual text size, whatever the size of the row around it`, async () => {
    assert.match((await open(root)).html(), /<li class="fi eg"><button class="chh" data-e="0">.*?<span class="end"><small>ch\. 1<\/small><\/span><\/button><\/li>/, "the number stands bare in the row's end");
    assert.deepEqual(says(walk, ".end > small", "font-size"), [".8125rem"]);
    assert.deepEqual(walk.filter(r => /\.end (?:> )?small/.test(r.selector) && /font/.test(r.body)).length, 1, "no other rule, and none of a view, gives it a size");
  });

  test(`${what}: the buttons of the bar go on a second line where one line is too short, and none is held on one line or to a share of it`, () => {
    assert.deepEqual(says(walk, "#reviewDock .commands", "flex-wrap"), ["wrap"]);
    assert.deepEqual(says(walk, "#reviewDock .commands button", "flex", true), ["1 1 auto"], "as wide as its words, so that the row knows when they no longer fit");
    assert.deepEqual(setBy(walk, /#reviewDock \.commands/, "white-space", "nowrap"), [], "words larger than the window wrap in their button");
    assert.match(says(walk, "#reviewDock .strip", "grid-template-columns")[0], /^minmax\(min-content, 1fr\)/, "the count beside them keeps the room of its longest words");
    // The button of a note leaves the note's words their room, in the first section and at the end of a finding's row.
    assert.deepEqual(says(walk, ".pl.few > li.fxr", "flex-wrap"), ["wrap"]);
    assert.ok(walk.some(r => r.at[0] === "@media (max-width: 40em)" && r.selector === ".end" && r.body.includes("white-space: normal")));
    assert.ok(walk.some(r => r.at[0] === "@media (max-width: 40em)" && r.selector === ".end > .fx" && r.body.includes("margin-left: 0")), "on a second line it stands at the left");
  });

  test(`${what}: the row under the field goes on a second line, with the names of the keys and the plane whole`, () => {
    assert.deepEqual(says(walk, "#composer .commands", "flex-wrap"), ["wrap"]);
    assert.deepEqual([says(walk, "kbd", "white-space"), says(walk, "#composer .commands svg", "flex")], [["nowrap"], ["none"]]);
  });

  test(`${what}: a word goes to the next line whole, and only a line of code may break anywhere`, () => {
    for (const [page, rules] of [["walkthrough", walk], ["document", doc]]) {
      assert.deepEqual(says(rules, "body", "overflow-wrap"), ["break-word"], `${page}: a box counts its longest word as the least it needs`);
      assert.deepEqual(says(rules, ".hy", "white-space"), ["nowrap"], `${page}: a hyphen of a name holds the letter after it`);
    }
    // Code wraps between its words too: no box sets back the rule that keeps a Korean word whole.
    assert.deepEqual([walk, doc].map(rules => rules.flatMap(r => [...r.body.matchAll(/word-break: ([\w-]+)/g)].map(m => m[1])).filter(v => v !== "keep-all")), [[], []]);
    assert.deepEqual(says(walk, ".cd", "word-break"), ["keep-all"]);
    // A card beside the flow is as wide as its longest word; a name in it does not count, or the card would leave its column.
    assert.deepEqual([setBy(walk, /./, "overflow-wrap", "anywhere"), setBy(doc, /./, "overflow-wrap", "anywhere")], [[".figs > b", ".lrow .ifc :is(code, .mono)", ".r > code"], [".figs > b", ".md td code"]]);
    assert.deepEqual(says(walk, ".lrow .ifc", "min-width"), ["min-content"]);
  });

  test(`${what}: a path is cut after its slashes and nowhere in a name, wherever the walkthrough writes one`, async () => {
    const p = await open(root), html = p.html();
    for (const [where, part] of [["prose", `See ${CUT} first.`], ["code in prose", `<code class="q">${CUT}</code>`], ["a place", `<span class="mono dim" title="${LONG}">${NAME}:40</span>`], ["the head of a part", `title="${LONG}"><b>${NAME}</b><span>apps/<wbr>`],
      ["a file's row", `<span class="tt mono">${NAME}</span>`], ["a rule", 'docs/<wbr>saved<span class="hy">-s</span>earches/<wbr>limits.md'], ["a question", `Why ${CUT}?</summary>`], ["a reference", `:3">${NAME}:3</a>`], ["the head of a column", `<span class="mono">${NAME}</span>`]])
      assert.ok(html.includes(part), where);
    assert.ok(!html.includes('class="warn"'), "every section is drawn");
    for (const [where, part] of [["the command that ran", `>node <span class="hy">--t</span>est ${CUT}</p>`], ["a test's name", `<dd>other ${CUT}</dd>`], ["a chapter's files", `<span class="mono">${NAME}</span></span></button>`]]) assert.ok(html.includes(part), where);
    assert.ok(html.replace(/<[^>]*>/g, "").includes(`See ${LONG} first.`), "the text is the path as it was");
    assert.deepEqual([p.run('unbroken("a.js")'), p.run('unbroken("a < b")')], ["a.js", "a &lt; b"], "a name that has no place to wrap stays as it is");
  });

  test(`${what}: a chapter of five files wraps their names beside its title at every width, each name whole`, async () => {
    const parts = ["one", "two", "three", "four", "five"].map(f => ({ file: `src/${f}.js`, from: 1, to: 2 })), html = (await open(root, { guide: [{ title: "How", text: "Here.", parts }] })).html();
    assert.ok(html.includes('<span class="end"><span class="mono">one.js · two.js · three.js · four.js · five.js</span></span></button>'));
    const end = walk.find(r => r.selector === ".chh > .end" && r.at[0] === "@media (width > 40em)")?.body ?? "";
    assert.match(end, /white-space: normal/, "in a window up to 640px every row's end wraps already");
    assert.match(end, /max-width: 24em/, "the title keeps its room, and a usual name is not wider than this");
    const under = Object.fromEntries(walk.filter(r => r.at[0] === "@media (width > 40em) and (max-width: 47.5em)").map(r => [r.selector, r.body]));
    assert.match(under[".ch > .chh"] ?? "", /grid-template-columns: var\(--st, 5rem\) minmax\(0, 1fr\);/, "up to 760px the title has the whole row, in a view with a stub of its own width too");
    assert.match(under[".ch > .chh > .stub"], /grid-row: 1 \/ 3/);
    assert.match(under[".ch > .chh > .end"], /grid-column: 2; max-width: none;.*text-align: left/, "and the names stand under it");
    assert.match(under[".rows > li:not(.ch, .fi) > .end"] ?? "", /max-width: 13em; white-space: normal/, "the link and the button of a finding stand one under the other, so that its words keep their room");
    assert.match(under[".rows > li:not(.ch, .fi) > .end > .fx"] ?? "", /margin-left: 0/, "and the button stays inside that column");
  });

  test(`${what}: a line of code goes on after a mark between two names, not inside a name`, async () => {
    const p = await open(root);
    assert.equal(p.run('pieces([["", "searches."], ["f", "countBy"], ["", "(userId, 0.5) < a[b]"]])'), 'searches.<wbr><span class="f">countBy</span>(<wbr>userId, 0.5) &lt; a[<wbr>b]');
    assert.equal(p.run('pieces([["", "a.b.c"]], [2, 3])'), 'a.<wbr><mark class="">b</mark>.<wbr>c', "beside a mark of what changed");
  });

  test(`${what}: a Korean particle keeps to the mark before it, and a mark inside a tag is left alone`, async () => {
    const p = await open(root), d = await draw(root + DOC, { search: "?f=a.md", more: { "md/a.md.js": ["HUB_DOC", { path: "a.md", at: "", text: "‘전체’를 (둘)은\n" }] } });
    p.run('draw(app, "<p>‘전체’를</p>")');
    assert.ok(p.html().includes('‘전체<span class="hy">’를</span></p>'), "what the page writes itself goes through it, its labels too");
    assert.equal(p.run('hold("‘전체’를 <b title=\\"a/b’를\\">50%가</b>")'), '‘전체<span class="hy">’를</span> <b title="a/b’를">50<span class="hy">%가</span></b>');
    assert.ok(d.html().includes('‘전체<span class="hy">’를</span> (둘<span class="hy">)은</span>'));
  });

  test(`${what}: a document's path is cut the same way, in code, in prose and in an address`, async () => {
    const text = `# A\n\n## One\n\n\`${LONG}\` and ${LONG} and https://github.com/marpple/vera and <b>a/b</b>, well-known\n`, p = await draw(root + DOC, { search: "?f=notes/a-b.md", more: { "md/notes/a-b.md.js": ["HUB_DOC", { path: "notes/a-b.md", at: "", text }] } }), html = p.html();
    for (const part of [`<code>${CUT}</code>`, `and ${CUT} and`, 'rel="noopener">https://<wbr>github.com/<wbr>marpple/<wbr>vera</a>', '<span class="mono">notes/<wbr>a<span class="hy">-b</span>.md</span>', "well-known"]) assert.ok(html.includes(part), part);
    assert.ok(!html.includes("<b>a/b</b>") && html.replace(/<[^>]*>/g, "").includes("&lt;b&gt;a/b&lt;/b&gt;"), "nothing of the file becomes markup");
  });

  test(`${what}: a flow is a list while its narrowest column is too narrow for a word, by the number of its parts and their shares`, async () => {
    const at = async flow => (await open(root, { flow })).html().match(/<div class="ln-s"><style>@container \(max-width: ([\d.]+)rem\) \{/)?.[1];
    assert.deepEqual([await at(ROUND.flow), await at(ROUND.flow.slice(0, 4)), await at(ROUND.flow.slice(0, 3))], ["67.1875", "36", "36"], "four parts with shares of 5 to 1; two and one, as in a narrow window before");
    assert.deepEqual([says(walk, ".ln-s", "container-type"), says(walk, ".fcs", "flex-wrap")], [["inline-size"], ["wrap"]], "and the chapter number of a step goes under its words");
    assert.match((await open(root)).html(), /@container \(max-width: 67\.1875rem\) \{[^\n]*\.lrow > div \{[^}]*justify-items: start/, "the steps stand at the left, on the line that joins them");
  });

  test(`${what}: the column at the left holds the page's own labels whole, and a name longer than it stands over its text`, async () => {
    const html = (await open(root)).html(), narrow = walk.filter(r => r.at.some(a => /max-width: (?:37\.5|40)em/.test(a)) && /^(?:\.rows > li:not\(\.ch, \.fi\)|\.chh|\.fold > summary)$/.test(r.selector) && /grid-template-columns/.test(r.body));
    assert.deepEqual([...new Set(narrow.map(r => r.selector + " " + r.body.match(/columns: (\S+)/)[1]))], [".rows > li:not(.ch, .fi) 4rem", ".chh 4rem", ".fold > summary 4rem"]);
    assert.deepEqual(walk.filter(r => r.selector.includes(":has(> .stub:is(.word, .long))") && /grid-template-columns/.test(r.body)).map(r => [r.at[0], r.body.match(/columns: ([^;]+)/)[1]]), [["@media (max-width: 40em)", "minmax(0, 1fr)"]]);
    for (const list of ['<ul class="rows nm"><li><span class="stub word">Concurrency</span>', '<ul class="rows nm"><li><span class="stub long">saved_searches</span>']) assert.ok(html.includes(list), list);
    assert.deepEqual(says(walk, ".rows.nm > li:not(.ch, .fi)", "grid-template-columns"), ["8.25rem minmax(0, 1fr) auto"]);
    assert.ok(!fs.readFileSync(path.join(__dirname, "..", root + WALK), "utf8").includes("\\u00AD"), "no name is written to be hyphenated");
  });

  test(`${what}: the note beside a term is measured with the whole window to its right, not from where the last one stood`, async () => {
    const box = { style: { left: "290px" }, getBoundingClientRect: () => ({ width: Math.min(270, 360 - parseFloat(box.style.left)), height: 60 }) }, p = await open(root, {}, { parts: { tip: box } });
    p.ctx.innerWidth = 360;
    p.ctx.near = { type: "mouseover", target: { closest: () => ({ dataset: { tip: "C1 · a promise" }, getBoundingClientRect: () => ({ left: 280, top: 300, bottom: 320 }) }) } };
    p.run("hint(near)");
    assert.equal(box.style.left, "82px");
  });

  test(`${what}: what has no place to wrap stays in the window: a long file name, a long run of hyphens, wide code before a particle, a path in a document's table`, async () => {
    for (const part of [".fh > b", ".fh > span"]) assert.deepEqual(says(walk, part, "min-width"), ["0"], part);
    assert.deepEqual(says(walk, ".pl.few > li.fxr > span", "max-width"), ["100%"], "beside its button, or alone on the line");
    assert.deepEqual(says(walk, ".pr.none", "white-space"), ["normal"], "the words in the header while there is no pull request");
    const p = await open(root), d = await draw(root + DOC, { search: "?f=a.md", more: { "md/a.md.js": ["HUB_DOC", { path: "a.md", at: "", text: "`-----a --b c-`\n" }] } }), cut = '--<span class="hy">---a</span> <span class="hy">--b</span> c<span class="hy">-</span>';
    assert.equal(p.run('unbroken("-----a --b c-")'), cut, "a flag is held whole, and a longer run by its last three hyphens");
    assert.ok(d.html().includes(`<code>${cut}</code>`), "in a document too");
    const held = text => p.run(`say(${JSON.stringify("`" + text + "`를")})`).startsWith('<span class="hy">');
    assert.deepEqual([held("abcdefghijklmnopqrstuvwx)"), held("abcdefghijklmnopqrstuvwxy)"), held("가나다라마바사아자차카타)"), held("가나다라마바사아자차카타파)")], [true, false, true, false], "a letter of Hangul is as wide as two others");
    assert.deepEqual(doc.filter(r => r.selector === ".md td code").map(r => [r.at[0], r.body.trim()]), [["@media (max-width: 43.75em)", "overflow-wrap: anywhere;"]], "up to 700px a table shows every column; in a wider window a name stays whole");
  });

  test(`${what}: a line of code goes on before a quote and after a tag too, and the line over a hunk like any other`, async () => {
    const p = await open(root);
    assert.equal(p.run("code('[\"가\",\"나\", \"다\"]')"), "[&quot;가&quot;,<wbr>&quot;나&quot;, &quot;다&quot;]");
    assert.equal(p.run("code('<b class=\"x\">words</b>')"), "&lt;b class=&quot;x&quot;&gt;<wbr>words&lt;/<wbr>b&gt;<wbr>");
    assert.match(p.run('rowHtml({ k: "hunk", t: "@@ -1 +1 @@ require(\\"node:assert/strict\\")" }, "a.js")'), /node:<wbr>assert\/<wbr>strict/);
  });

  test(`${what}: both forms of a diff have one column in a window up to 640px`, () => {
    const one = Object.fromEntries(walk.filter(r => r.at[0] === "@media (max-width: 40em)").map(r => [r.selector, r.body]));
    assert.match(one[".cd.two"] ?? "", /grid-template-columns: minmax\(0, 1fr\)/);
    assert.match(one[".cd.two :is(.void, .lt:not(.del))"] ?? "", /display: none/, "a line that did not change is there once, and nothing stands for a line that is missing");
    assert.match(one[".cd.two .lt"] ?? "", /border-right: 0/);
  });

  test(`${what}: the first line of a document's code starts under the name of its language`, () => {
    assert.deepEqual(says(doc, ".cb > i + pre", "padding-top"), ["calc(1.25rem + 2px)"], "the label is 1.5 lines of its 13px and 4px high, and a letter starts 3px into its line");
  });
}
