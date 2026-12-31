"use strict";
// view-settings on the walkthrough's page and on a document's (walkthrough.html, doc.html): both follow what was chosen on a dashboard of the same
// browser, how much moves and the view, before they are drawn and while they are open. They have no panel of their own. A stand-in window has no
// layout, so what stands here is what the pages take over, draw and send, and which rules their sheets hold; how the four views look was checked in
// a browser from 1920 down to 360px, and Regular there against the page without the experiment, box by box. The dashboard: canary-view-settings.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, viewsOf, HIDES, noViews, item, DASHBOARD } = require("./page.cjs");
const { copies, stableHas } = require("./channel.cjs");

const NAME = "view-settings", KEY = "vera-view", read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const WALK = "skills/hub/templates/walkthrough.html", DOC = "skills/hub/templates/doc.html", VIEWS = ["s", "m", "r", "l"], MOTIONS = ["high", "mid", "off"], EVENTS = ["storage", "focus", "pageshow", "visibilitychange"];
const part = (html, tag, id) => html.match(new RegExp(`<${tag} id="${id}">([\\s\\S]*?)</${tag}>`))?.[1] ?? "", code = js => js.replace(/^\/\*[\s\S]*?\*\/\n|^\/\/.*\n/gm, "").trim();

// A round with a chapter, a flow, a test and a note, over an item that is ready to merge, so that each of the four answers can be given.
const ROUND = { item: "N1", round: 1, head: "abc1234", title: "Adds one", owner: "Dev", worker: "W", date: "2026-12-31", base: "main", branch: "b", kind: "behaviour", purpose: { why: "One short.", after: "Right.", spec: [{ id: "C1", title: "One more", text: "One is added" }] },
  map: { layers: ["code"], nodes: [{ id: "a", label: "sum", layer: "code", file: "a.js", state: "changed" }], links: [] }, flow: [{ title: "adds", file: "a.js", line: 1, code: "const a = 2;", node: "a" }], guide: [{ title: "How", text: "Here.", parts: [{ file: "a.js", from: 1, to: 1 }] }],
  tests: [{ spec: "C1", test: "adds", file: "a.js", line: 1, asserts: "two" }], files: [{ path: "a.js", added: 1, removed: 0, role: "sum" }], review: [{ round: 1, verdict: "PASS", head: "abc1234", findings: [] }], qa: [{ q: "Why?", a: "So.", refs: [] }] };
const TEXT = "# A spec\n\nWhat stands first.\n\n## One\n\n- a point\n\n```js\nlet a = 1;\n```\n\n## Two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
// The sheet of an answer: what the page writes into it, and one stand-in for each part the page asks it for, which knows the focus.
function sheet() {
  const c = { html: "", parts: {}, writes: 0, open: false, className: "", offsetHeight: 200, classList: { add() {}, remove() {} }, setAttribute() {}, contains: () => true, querySelectorAll: () => [], show() { c.open = true; }, close() { c.open = false; },
    querySelector: q => { const on = { "[data-x]": / data-x/, textarea: /<textarea/, form: /<form/, "[role=alert]": /role="alert"/, ".count": /class="count"/ }[q]; return on?.test(c.html) ? c.parts[q] ||= { value: "", textContent: "", dataset: {}, setAttribute() {}, reportValidity() {}, focus() { c.doc.activeElement = this; } } : null; } };
  return Object.defineProperty(c, "innerHTML", { get: () => c.html, set: v => { c.html = v; c.parts = {}; c.writes++; } });
}
async function open(file, { lang = "en", kept, calm = false, broken = false } = {}) {
  const composer = sheet(), dock = { hidden: false, innerHTML: "", offsetHeight: 60, querySelector: () => null }, stored = kept === undefined ? {} : { [KEY]: kept }, walk = file.endsWith(WALK);
  const p = await draw(file, { stored, calm, early: html => part(html, "script", "vw-first"), search: walk ? "?w=N1-w1" : "?f=notes/a.md", parts: { reviewDock: dock, composer },
    state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "ready", 7, { pr: 7, head: "abc1234", walkthrough: "N1-w1", reviewedDiff: "aa" })] }] }, more: { "walkthroughs/N1-w1.js": ["HUB_WALK", ROUND], "md/notes/a.md.js": ["HUB_DOC", { path: "notes/a.md", at: "", text: TEXT }] },
    fetch: (url, o) => ({ ok: true, status: url.endsWith("/answer") ? 201 : 200, json: async () => JSON.parse(o.body).action === "read" ? { mail: [], ready: true, canOpen: true, level: "low" } : {} }) });
  composer.doc = p.ctx.document;
  if (broken) p.ctx.localStorage = { getItem() { throw Error("no storage here"); } };
  const scrolls = [];
  Object.assign(p.ctx, { scrollY: 0, innerWidth: 1200, scrollBy: o => scrolls.push(o) });
  p.ctx.document.elementsFromPoint = () => [];
  p.run(part(read(file), "script", "vw-follow"));
  const { dataset = {} } = p.ctx.document.documentElement;
  return { ...p, composer, scrolls, on: () => [dataset.motion, dataset.view], choose: (kept, how = "storage") => { if (kept === null) delete stored[KEY]; else stored[KEY] = kept; p.tell(how); },
    form: action => p.press({ button: { dataset: { review: action }, closest: () => null } }), sent: () => p.posts.map(x => ({ url: x.url, ...x.body })).filter(b => b.action !== "read") };
}

test("Stable's two pages have none of it before a promotion, and the preview's are Stable's but for it and the channel's strip", () => {
  for (const file of [WALK, DOC]) {
    for (const mark of ["vw-first", "vw-views", "vw-follow", "data-view", "data-motion"]) assert.equal(read(file).includes(mark), stableHas(NAME), `${file}: ${mark}`);
    assert.equal(noViews(read("canary/" + file)).replace(/\n<style>#vc\{.*\n<div id="vc">.*/, ""), noViews(read(file)), file);
  }
});

for (const { name, root } of copies(NAME)) for (const file of [root + WALK, root + DOC]) {
  const html = read(file), what = `${name}, ${path.basename(file)}`, css = part(html, "style", "vw-views"), rules = cssRules(css), views = rules.filter(viewsOf), other = html.includes("vw-views") && read(root + DASHBOARD);

  test(`${what}: the choice stands on <html> before anything is drawn, read as the dashboard reads it`, async () => {
    assert.ok(html.indexOf('<script id="vw-first">') > 0 && html.indexOf('<script id="vw-first">') < html.indexOf("<style>"), "before the first sheet");
    assert.ok(code(part(other, "script", "vw-first")).startsWith(code(part(html, "script", "vw-first"))), "one text on the three pages; the dashboard's goes on with what is folded there");
    assert.deepEqual((await open(file)).on(), ["high", "m"], "nothing kept");
    for (const view of VIEWS) for (const motion of MOTIONS) {
      assert.deepEqual((await open(file, { kept: JSON.stringify({ motion, view }) })).on(), [motion, view]);
      assert.deepEqual((await open(file, { kept: JSON.stringify({ motion, view }), calm: true })).on(), ["off", view], "a system that asks for less motion gets none");
    }
    for (const kept of ["", "{", "null", "[]", '{"motion":"most","view":"xl"}']) assert.deepEqual((await open(file, { kept })).on(), ["high", "m"], kept);
    const none = await open(file, { kept: '{"view":"s"}', broken: true });
    none.tell("focus");
    assert.deepEqual(none.on(), ["high", "s"], "a browser that refuses from now on: the page goes on with what it shows");
  });

  test(`${what}: in every view it draws what it draws without one, in both languages`, async () => {
    for (const lang of ["en", "ko"]) for (const view of VIEWS) assert.equal((await open(file, { lang, kept: JSON.stringify({ view, motion: "off" }) })).html(), (await open(file.replace(/^canary\//, ""), { lang })).html(), `${lang}, ${view}`);
  });

  test(`${what}: an open page follows another tab at its event, or once it is shown or has the focus, and draws nothing again`, async () => {
    for (const how of EVENTS) {
      const p = await open(file, { kept: '{"view":"r"}' });
      p.app.innerHTML = "as it was";
      p.choose('{"view":"s","motion":"mid"}', how);
      assert.deepEqual(p.on(), ["mid", "s"], how);
      p.choose(null, how);
      assert.deepEqual([p.on(), p.html()], [["high", "m"], "as it was"], `${how}: nothing is kept any more`);
    }
    const p = await open(file, { calm: true, kept: '{"motion":"mid"}' });
    p.ask.matches = false; p.ask.change();
    assert.deepEqual(p.on(), ["mid", "m"], "the system asks no more: their choice is back");
  });

  test(`${what}: a change of view leaves what the reader looks at where it stands in the window`, async () => {
    // An element that stood from 40 to 140 and stands from 80 to 280 in the new view: the point at 90px was in the middle of it, and is now at 180px.
    const thing = (p, was, now) => ({ closest: () => null, getBoundingClientRect: () => { const [top, height] = p.on()[1] === "m" ? was : now; return { top, height, bottom: top + height }; } });
    const run = async (y, focus) => { const p = await open(file), e = thing(p, [40, 100], [80, 200]), f = thing(p, [500, 40], [560, 60]); p.ctx.scrollY = y; p.app.contains = x => x === e || x === f; p.ctx.document.elementsFromPoint = () => [p.app, e]; if (focus) p.ctx.document.activeElement = f; p.choose('{"view":"l"}'); p.choose('{"view":"l","motion":"off"}'); return p.scrolls.map(s => [s.top, s.behavior]); };
    assert.deepEqual(await run(300), [[90, "instant"]], "what stands under the bar");
    assert.deepEqual(await run(300, true), [[70, "instant"]], "what has the focus, while it is in the window");
    assert.deepEqual(await run(0), [], "a page at its top stays there");
  });

  test(`${what}: "None" leaves nothing that moves, and "Some" neither the page nor a smooth scroll`, () => {
    const of = m => rules.filter(r => r.first.startsWith(`html[data-motion="${m}"]`)).map(r => [r.selector.slice(24), r.body]);
    assert.deepEqual(of("off"), [...["*", "*::before", "*::after"].map(s => [s, "animation: none !important; transition: none !important;"]), ["", "scroll-behavior: auto;"]]);
    const but = file.endsWith(WALK) ? "*:not(#composer, #composer *)" : "*"; // the sheet of an answer, and the count after it, are the developer's turn
    assert.deepEqual(of("mid"), [["", "scroll-behavior: auto;"], ...["", "::before", "::after"].map(s => [`${but}${s}`, "animation: none !important;"])]);
    assert.match(html, /@media \(prefers-reduced-motion: no-preference\) \{\s*html \{ scroll-behavior: smooth; \}/, "the rule they outweigh");
    assert.doesNotMatch(html, /behavior: "smooth"/, "and no step of the script asks for a smooth scroll by itself");
  });

  test(`${what}: no rule of a view reaches Regular, hides a part or moves one to another place, and the sizes are the dashboard's`, () => {
    assert.deepEqual(rules.filter(r => !viewsOf(r) && !/^html\[data-motion="(mid|off)"\]/.test(r.selector)).map(r => r.selector), [], "the levels of motion are all that Regular shares");
    assert.deepEqual(VIEWS.map(v => { const n = views.filter(r => viewsOf(r).includes(v)).length; return n > 20 || n; }), [true, 0, true, true], "not one rule for Regular");
    assert.deepEqual(views.filter(r => HIDES.test(r.body) || /(?:^|[\s;])(?:order|position|float|display|visibility|inset|grid-area|grid-row|grid-column|transform|margin-top: -)/.test(r.body)).map(r => `${r.selector} { ${r.body} }`), []);
    const steps = css => Object.fromEntries(cssRules(css).filter(r => /--f13:/.test(r.body)).map(r => [viewsOf(r)[0], r.body.match(/--f1[3-7]: \d+px/g).join()]));
    assert.deepEqual([Object.keys(steps(css)), steps(css)], [["s", "r", "l"], steps(other.match(/<style>\n\/\* The display settings, in a sheet of its own[\s\S]*?<\/style>/)[0].slice(7, -8))]);
    for (const r of views) for (const [, px] of r.body.matchAll(/font(?:-size)?: [^;}]*?([\d.]+)px/g)) assert.ok(+px >= 13, `${r.selector}: ${px}px is smaller than any word of its view`);
  });
}

for (const { name, root } of copies(NAME)) {
  const file = root + WALK;

  test(`${name}: in a narrow window the approval's button and the keys of an answer's form stay whole in every view but Regular, which is as before`, () => {
    const rules = cssRules(part(read(file), "style", "vw-views")), of = (last, body) => rules.filter(r => r.selector.endsWith(last) && body.test(r.body)).map(r => [viewsOf(r).join(""), r.at.join()]);
    assert.deepEqual(of("#reviewDock .commands :is([data-review=proceed], [data-review=merge])", /white-space: normal/), [["srl", "@media (max-width: 460px)"]], "the English bar, all three buttons in it, is wider than 360px on one line");
    assert.deepEqual(of("#composer .commands :is(button, kbd)", /white-space: nowrap/), [["srl", ""]], "no word of a form's buttons and keys is broken");
    assert.deepEqual([of("#composer .commands", /flex-wrap: wrap/), of("#composer .commands svg", /flex: none/)], [[["srl", ""]], [["srl", ""]]], "a button that has no room takes a second line, and its icon keeps its size");
  });

  test(`${name}: another tab's choice takes nothing from a question that is being typed`, async () => {
    const p = await open(file);
    p.form("ask");
    const field = p.composer.querySelector("textarea"), writes = p.composer.writes;
    field.value = "Why is it"; field.oninput();
    assert.equal(p.ctx.document.activeElement, field);
    for (const how of EVENTS) for (const view of ["s", "l"]) {
      p.choose(JSON.stringify({ view, motion: "off" }), how);
      assert.equal(p.on()[1], view);
      assert.deepEqual([p.composer.open, p.composer.writes, p.composer.querySelector("textarea") === field, field.value, p.ctx.document.activeElement === field], [true, writes, true, "Why is it", true], how);
    }
  });

  for (const lang of ["en", "ko"]) test(`${name}: what an answer sends is the same in every view (${lang})`, async () => {
    const all = async (file, kept) => {
      const p = await open(file, { lang, kept });
      for (const action of ["ask", "change", "proceed", "merge"]) {
        p.form(action);
        const field = p.composer.querySelector("textarea");
        if (field) field.value = "In my words";
        await p.composer.querySelector("form").onsubmit({ preventDefault() {} });
        await p.settle();
      }
      return p.sent();
    };
    const usual = await all(WALK);
    assert.deepEqual(usual.map(b => b.action || b.kind), ["ask", "change", "proceed", "merge"]);
    for (const view of VIEWS) assert.deepEqual(await all(file, JSON.stringify({ view, motion: "mid" })), usual, view);
  });

  test(`${name}: what the walkthrough's own script moves: all of it under "Full", the developer's own press under "Some", and nothing under "None" or for who asked for less`, async () => {
    const moved = async o => {
      const p = await open(file, o), seen = [], thing = name => ({ style: {}, offsetHeight: 9, querySelector: q => thing(q), animate: () => { seen.push(name); return { finished: { then() {} } }; } });
      p.app.querySelector = q => q.includes(".r.pick") ? null : q.includes(".chb") ? thing("fold") : { scrollIntoView() {} };
      p.app.querySelectorAll = q => q === "#b4 .r.lit" ? [thing("lines")] : [];
      p.composer.querySelector = () => thing("shake");
      p.ctx.chapter = thing("chapter");
      p.run('foldCh(() => {}); growCh(chapter); stampCh(chapter); shake(); toCode("a.js")');
      return seen;
    };
    const press = ["fold", ".chb", ".stub", "shake"];
    assert.deepEqual(await moved(), [...press, "lines"]);
    assert.deepEqual(await moved({ kept: '{"motion":"mid"}' }), press);
    assert.deepEqual(await moved({ kept: '{"motion":"off"}' }), []);
    assert.deepEqual(await moved({ calm: true }), []);
  });
}
