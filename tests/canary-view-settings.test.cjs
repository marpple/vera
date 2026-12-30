"use strict";
// view-settings: the button in the dashboard's header that opens the display settings, how much of the page moves and how the page is laid out.
// The choice is the reader's own, kept in their browser, and stands on <html> before the page is drawn. A stand-in window has no layout, so what
// stands here is what the page draws and which rules it holds; how the four views look was checked in a browser from 1920 down to 320px.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { draw, DASHBOARD } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "view-settings", KEY = "vera-view", ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const FIRST = /<script id="vw-first">([\s\S]*?)<\/script>/, PANEL = /<div id="vw" role="dialog" hidden><\/div>\n<script>([\s\S]*?)<\/script>/, SHEET = /<style>\n\/\* The display settings, in a sheet of its own[\s\S]*?<\/style>/;
const VIEWS = ["s", "m", "r", "l"], MOTIONS = ["high", "mid", "off"];
const WORDS = {
  ko: { name: "화면 설정", first: "기본값으로", motion: ["움직임", "많이", "조금", "없음"], view: ["보기", "한눈에", "보통", "넉넉하게", "큼직하게"], unsure: "잘 모르겠음", explain: "잘 모르겠음. 더 자세히 쉽게 설명해줘", next: "다음: 전체 검증", all: "모두 끝났습니다" },
  en: { name: "Display settings", first: "Reset", motion: ["Motion", "Full", "Some", "None"], view: ["View", "At a glance", "Regular", "Roomy", "Large"], unsure: "Not sure", explain: "Not sure. Explain it more simply", next: "Next: Full check", all: "All done" } };

// The script in the head of the page, in a window that keeps `stored` under the page's key and may ask for less motion.
function first(html, { stored, calm = false, throws = false } = {}) {
  const root = { dataset: {} }, ask = { matches: calm, addEventListener() {} };
  const ctx = { document: { documentElement: root }, matchMedia: q => { assert.equal(q, "(prefers-reduced-motion: reduce)"); return ask; },
    localStorage: { getItem: k => { if (throws) throw Error("no storage here"); return k === KEY ? stored ?? null : null; } } };
  vm.createContext(ctx);
  vm.runInContext(html.match(FIRST)[1], ctx);
  return { ...root.dataset, again: calm => { ask.matches = calm; vm.runInContext("VIEW.put()", ctx); return { ...root.dataset }; } };
}
const chosen = ({ motion, view }) => ({ motion, view });

// The page with both of its scripts and the panel. Of the document the panel uses, the buttons it drew are here, read from its own markup.
async function open(file, { lang = "en", stored = {}, calm = false, live = {}, state = {}, kept = true } = {}) {
  const html = read(file), p = await draw(file, { state: { lang, ...state }, live, stored, calm }), doc = p.ctx.document;
  const element = (tag, attrs, text) => { const e = { tag, text, attrs, hidden: "hidden" in attrs, disabled: false, dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5), v])),
    setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: k => attrs[k] ?? null, focus: () => { doc.activeElement = e; }, contains: x => x === e, closest: sel => sel === "button" || (sel === "[data-k]" && attrs["data-k"]) || sel === `#${attrs.id}` ? e : null }; return e; };
  const read1 = (html, tag) => [...html.matchAll(new RegExp(`<${tag}([^>]*)>([\\s\\S]*?)</${tag}>`, "g"))].map(([, a, inner]) => element(tag, Object.fromEntries([...a.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, k, v = ""]) => [k, v])), inner.replace(/<[^>]*>/g, "").trim()));
  const pop = element("div", { id: "vw", hidden: "" }, ""), on = {}, observers = [];
  let drawn = "", inside = [], line = { textContent: "" };
  Object.defineProperty(pop, "innerHTML", { get: () => drawn, set: v => { drawn = v; inside = read1(v, "button"); line = { textContent: "" }; } });
  const fits = (e, sel) => sel === "[data-k]" ? "data-k" in e.attrs : sel === "[data-first]" ? "data-first" in e.attrs : [...sel.matchAll(/\[([\w-]+)="([^"]*)"\]/g)].every(([, k, v]) => e.attrs[k] === v);
  Object.assign(pop, { offsetWidth: 328, style: {}, addEventListener: (type, fn) => { (on[type] ||= []).push(fn); }, contains: e => e === pop || inside.includes(e), querySelectorAll: sel => inside.filter(e => sel === "button" || fits(e, sel)), querySelector: sel => sel === "p" ? line : inside.find(e => fits(e, sel)) || null });
  let button = null;
  const now = () => { const b = read1(p.html(), "button").find(e => e.attrs.id === "vw-b"); if (!button || b.attrs["aria-label"] !== button.attrs["aria-label"]) button = b && Object.assign(b, { getBoundingClientRect: () => ({ bottom: 40, right: 1200 }) }); return button; };
  Object.assign(doc.documentElement, { dataset: {}, clientWidth: 1280 });
  Object.assign(p.app, { children: [], style: { setProperty() {} } });
  doc.getElementById = k => k === "app" ? p.app : k === "vw" ? pop : null;
  p.app.querySelector = sel => sel === "#vw-b" ? now() : null;
  Object.assign(p.ctx, { scrollX: 0, scrollY: 0, MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} } });
  const ask = { matches: calm, addEventListener: (type, fn) => { ask.change = fn; } };
  p.ctx.matchMedia = () => ask;
  if (!kept) p.ctx.localStorage = { getItem() { throw Error("no storage here"); }, setItem() { throw Error("no storage here"); } };
  p.run(html.match(FIRST)[1]);
  p.run("render()");
  p.run(html.match(PANEL)[1]);
  const fire = (type, e) => { for (const l of p.listeners.filter(l => l.type === type)) if (/#vw-b|pop\.hidden/.test(String(l.fn))) l.fn(e); };
  return { ...p, pop, ask, stored, root: doc.documentElement.dataset, line: () => line.textContent, focus: () => doc.activeElement, buttons: () => inside, button: now,
    press: () => fire("click", { target: now() }), away: () => fire("click", { target: { closest: () => null } }), key: key => fire("keydown", { key }),
    choose: v => { const b = inside.find(e => e.dataset.v === v || (v === "first" && "first" in e.dataset)); b.focus(); for (const fn of on.click) fn({ target: b }); }, redraw: () => { p.run("render()"); for (const fn of observers) fn(); } };
}

test("Stable's page has none of it before a promotion", () => {
  const html = read(DASHBOARD);
  for (const mark of ["vw-first", 'id="vw"', "vw-b", KEY, "data-view", "data-motion", "min-width: 360px"]) assert.equal(html.includes(mark), stableHas(NAME), mark);
});

whileExperiment(NAME, "the experiment changes the dashboard alone, in the preview alone", () => {
  assert.deepEqual([...read("tools/canary", `${NAME}.patch`).matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map(m => m.slice(1)), [[DASHBOARD, DASHBOARD]]);
  assert.match(read("canary/README.md"), /^`view-settings` /m, "the preview's guide says what it does");
});

for (const { name, root } of copies(NAME)) {
  const file = root + DASHBOARD, html = read(file), sheet = html.match(SHEET)[0];

  test(`${name}: a choice stands on <html> before anything is drawn, and what is missing or broken is the default`, () => {
    assert.ok(html.indexOf('<script id="vw-first">') < html.indexOf("<style>"), "before the first sheet");
    assert.ok(html.indexOf("<style>") < html.indexOf('<main id="app">'));
    const of = (stored, more) => chosen(first(html, { stored, ...more }));
    const usual = { motion: "high", view: "l" };
    assert.deepEqual(of(), usual, "nothing kept");
    for (const view of VIEWS) for (const motion of MOTIONS) assert.deepEqual(of(JSON.stringify({ motion, view })), { motion, view });
    assert.deepEqual(of('{"view":"s"}'), { motion: "high", view: "s" }, "one choice alone");
    for (const broken of ["", "{", "null", "7", '"s"', "[]", '["s"]', '{"motion":true,"view":["s"]}', '{"motion":"most","view":"xl"}', '{"view":"toString"}']) assert.deepEqual(of(broken), usual, broken);
    assert.deepEqual(of('{"motion":"loud","view":"r"}'), { motion: "high", view: "r" }, "the other choice holds");
    assert.deepEqual(of(undefined, { throws: true }), usual, "a browser that keeps nothing");
  });

  test(`${name}: who asked their system for less motion gets none, and their choice again when they stop asking`, () => {
    const p = first(html, { stored: '{"motion":"high","view":"m"}', calm: true });
    assert.deepEqual(chosen(p), { motion: "off", view: "m" });
    assert.deepEqual(p.again(false), { motion: "high", view: "m" });
  });

  for (const lang of ["ko", "en"]) test(`${name}: the button in the header opens the panel with its three levels of motion and four views (${lang})`, async () => {
    const w = WORDS[lang], p = await open(file, { lang });
    const button = p.html().match(/<header class="top">[\s\S]*?<\/header>/)[0].match(/<div class="pulse">[\s\S]*?(<button type="button" class="vw-b"[^>]*>)<svg aria-hidden="true"/)[1];
    for (const has of ['id="vw-b"', 'aria-haspopup="dialog"', 'aria-expanded="false"', 'aria-controls="vw"', `aria-label="${w.name}"`]) assert.ok(button.includes(has), has);
    assert.equal(p.pop.hidden, true, "shut at first, and no hint at a first visit");
    p.press();
    assert.equal(p.pop.hidden, false);
    assert.equal(p.button().getAttribute("aria-expanded"), "true");
    assert.equal(p.pop.getAttribute("aria-label"), w.name);
    assert.deepEqual([...p.pop.innerHTML.matchAll(/role="group" aria-label="([^"]*)"/g)].map(m => m[1]), [w.motion[0], w.view[0]]);
    assert.deepEqual(p.buttons().map(b => [b.dataset.k, b.dataset.v, b.text]), [[undefined, undefined, w.first], ...MOTIONS.map((v, k) => ["motion", v, w.motion[k + 1]]), ...VIEWS.map((v, k) => ["view", v, w.view[k + 1]])]);
    assert.deepEqual(p.buttons().filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.v), ["high", "l"], "the defaults");
    assert.equal(p.buttons()[0].hidden, true, "nothing to put back");
    assert.equal(p.focus().dataset.v, "l", "the focus goes to the chosen view");
    assert.ok(p.line().length > 10, "with what it does");
    p.key("Escape");
    assert.equal(p.pop.hidden, true);
    assert.equal(p.focus(), p.button(), "Escape gives the focus back");
    p.press(); p.away();
    assert.equal(p.pop.hidden, true, "a press beside it shuts it");
    p.press(); p.press();
    assert.equal(p.pop.hidden, true, "and so does the button");
  });

  test(`${name}: a choice holds at once, is kept, and is put back by the reset`, async () => {
    const p = await open(file);
    p.press(); p.choose("s");
    assert.deepEqual([p.root.view, p.root.motion, p.stored[KEY]], ["s", "high", '{"view":"s"}']);
    assert.equal(p.focus().dataset.v, "s", "the focus stays on it");
    p.choose("mid");
    assert.deepEqual([p.root.view, p.root.motion, JSON.parse(p.stored[KEY])], ["s", "mid", { view: "s", motion: "mid" }]);
    const drawn = p.focus();
    p.redraw();
    assert.equal(p.pop.hidden, false, "a redraw of the page leaves it open");
    assert.equal(p.focus(), drawn, "and its focus where it was");
    assert.equal(p.button().getAttribute("aria-expanded"), "true");
    assert.deepEqual(p.buttons().filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.v), ["mid", "s"]);
    assert.equal(p.buttons()[0].hidden, false);
    p.choose("first");
    assert.deepEqual([p.root.view, p.root.motion, p.stored[KEY]], ["l", "high", "{}"]);
    assert.equal(p.focus().dataset.v, "l");
    const none = await open(file, { kept: false });
    none.press(); none.choose("r");
    assert.equal(none.root.view, "r", "also where the browser keeps nothing");
  });

  test(`${name}: under the system's own setting the levels of motion cannot be pressed, and the panel says why`, async () => {
    const p = await open(file, { calm: true, stored: { [KEY]: '{"motion":"mid"}' } });
    p.press();
    assert.equal(p.root.motion, "off");
    assert.deepEqual(p.buttons().filter(b => b.disabled).map(b => b.dataset.v), MOTIONS);
    assert.match(p.line(), /Your system asks for less motion/);
    p.ask.matches = false; p.ask.change();
    assert.equal(p.root.motion, "mid", "their choice is back");
    assert.deepEqual(p.buttons().filter(b => b.disabled), []);
  });

  test(`${name}: "off" leaves nothing that moves, and "mid" the developer's own turn and the mascot`, () => {
    assert.match(sheet, /html\[data-motion="off"\] \{ scroll-behavior: auto; \*, \*::before, \*::after \{ animation: none !important; transition: none !important; \} \}/);
    assert.match(sheet, /html\[data-motion="mid"\] \*:not\(ol\.todo \*, \.you \.si \*, \.k-you \.si \*, \.bot, \.bot \*\) \{ &, &::before, &::after \{ animation: none !important; \} \}/);
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.match(script, /const botCalm = \(\) => chosen\("motion"\) === "off" \|\|/, "the mascot's own steps");
    assert.match(script, /const lessMotion = \(\) => typeof matchMedia !== "function" \|\| chosen\("motion"\) === "off" \|\|/, "what slides when the page is drawn again");
    assert.match(script, /setInterval\(\(\) => \{\n  if \(\["mid", "off"\]\.includes\(chosen\("motion"\)\)\) return;[^\n]*\n  boardTurn\(\);/, "the lists of articles and their line turn by themselves in neither");
    assert.ok(!/scrollIntoView\([^)]*behavior: matchMedia/.test(script), "a scroll the script does asks lessMotion()");
  });

  test(`${name}: each view stands under its own name, "m" is the page as it is, and no word is smaller than 12px in "s" and 13px elsewhere`, () => {
    assert.match(sheet, /\nhtml \{ min-width: 360px; \}\n/);
    const css = sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\.vw-[\s\S]*?(?=\n\nhtml\[data-motion)/, ""), views = new Set([...css.matchAll(/data-view="(\w)"/g)].map(m => m[1]));
    assert.deepEqual([...views].sort(), ["l", "m", "r", "s"]);
    assert.deepEqual([...css.matchAll(/(.{5})\[data-view="m"\]/g)].map(m => m[1]).filter(s => s !== ":not("), [], '"m" is only named to be left out');
    // Every rule of a view is nested in the block that names it: from there to the end of its line, or of its block.
    const sizes = { s: [], rest: [] };
    let at = "rest";
    for (const line of css.split("\n")) {
      const named = [...line.matchAll(/data-view="(\w)"/g)].map(m => m[1]);
      if (/^\S/.test(line) || named.length) at = named.length && named.every(v => v === "s") ? "s" : "rest";
      if (/--f13:/.test(line)) { for (const [, v, vars] of line.matchAll(/html\[data-view="(\w)"\] \{ ([^}]*)\}/g)) sizes[v === "s" ? "s" : "rest"].push(...[...vars.matchAll(/--f\d+: ([\d.]+)px/g)].map(m => +m[1])); continue; }
      sizes[at].push(...[...line.matchAll(/font-size: ([\d.]+)px/g)].map(m => +m[1]), ...[...line.matchAll(/font: [^;}]*?([\d.]+)px/g)].map(m => +m[1]));
    }
    assert.ok(sizes.s.length > 10 && sizes.rest.length > 10, "both were read");
    assert.equal(Math.min(...sizes.s), 12);
    assert.ok(Math.min(...sizes.rest) >= 13);
  });

  for (const lang of ["ko", "en"]) test(`${name}: at a glance the lanes start as lines, a way out of a question is short, and what it sends stays whole (${lang})`, async () => {
    const w = WORDS[lang], items = [{ id: "N1", title: "One", status: "active", phases: 2, base: "main" }, { id: "N2", title: "Two", status: "merged", phases: 8, base: "main" }];
    const state = { lanes: [{ name: "First", countsAsPr: true, items: [items[0]] }, { name: "Second", countsAsPr: true, items: [items[1]] }], decisions: [{ id: "D1", status: "open", text: "Which one?", options: ["This", "That"], recommend: "This" }] };
    const p = await open(file, { lang, state, stored: { [KEY]: '{"view":"s"}' } }), lanes = () => [...p.html().matchAll(/<div class="lane( sm)?">/g)].map(m => !!m[1]);
    const unsure = () => p.html().match(/class="opt unsure"[^>]*><span>([^<]*)<\/span>/)[1], sent = () => p.run("ACTS[0].buttons.find(b => b.unsure).label"), steps = () => [...p.html().matchAll(/<div class="vw-step"><b>(\d)<i>\/8<\/i><\/b> ([^<]*)<\/div>/g)].map(m => [m[1], m[2]]);
    assert.deepEqual(lanes(), [true, true]);
    assert.deepEqual([unsure(), sent()], [w.unsure, w.explain]);
    assert.ok(!p.html().includes('<div class="bot '), "the mascot has no room there");
    assert.deepEqual(steps(), []);
    p.run('SUM["First"] = false; render()');
    assert.deepEqual(lanes(), [false, true], "a lane the reader opened stays open");
    p.press(); p.choose("l");
    assert.deepEqual(lanes(), [false, false], "in full in the other views");
    assert.deepEqual([unsure(), sent()], [w.explain, w.explain]);
    assert.ok(p.html().includes('<div class="bot '));
    assert.deepEqual(steps(), [["2", w.next], ["8", w.all]]);
    p.choose("r");
    assert.equal(steps().length, 2);
    p.choose("m");
    assert.equal(steps().length, 0, '"m" is the page as it is');
    p.choose("s");
    assert.deepEqual(lanes(), [true, true], "and as lines again on the way back");
  });

  test(`${name}: a wide window at a glance is two columns, whose rows the script counts from the height of each section`, async () => {
    const p = await open(file), wide = sheet.match(/@media \(min-width: 1320px\) \{([\s\S]*?)\n\}/)[1];
    assert.match(wide, /grid-template-columns: minmax\(0, 1\.3fr\) minmax\(0, 1fr\); grid-template-rows: repeat\(var\(--over, 1\), auto\); grid-auto-rows: 1px;/);
    assert.match(wide, /#app > \.sec \{ grid-column: 2; grid-row: var\(--from, auto\) \/ span var\(--high, 1\);/);
    assert.match(wide, /#app > \.sec\[data-col="0"\] \{ grid-column: 1; \}/);
    // The to-dos and the work flow at the left, under a header and a bar that take a row each, and each column goes on where its last section ended.
    const box = (kind, height, o = {}) => ({ dataset: {}, set: {}, style: { setProperty(k, v) { all.find(e => e.style === this).set[k] = v; } }, matches: q => q.split(", ").includes(kind), querySelector: q => q === ".lane" && o.lanes ? {} : null, getBoundingClientRect: () => ({ height }), ...o });
    const all = [box("header"), box(".bar"), box(".sec", 100.2, { id: "requests" }), box(".sec", 40), box(".sec", 300, { lanes: true }), box(".sec", 60), box(".mini")];
    let over = 0;
    Object.assign(p.app, { children: all, style: { setProperty: (k, v) => { if (k === "--over") over = v; } } });
    p.run("columns()");
    assert.equal(over, 0, "in the other views nothing is counted");
    p.root.view = "s"; p.run("columns()");
    assert.equal(over, 2);
    assert.deepEqual(all.slice(2, 6).map(e => [e.dataset.col, e.set["--from"], e.set["--high"]]), [[0, 3, 101], [1, 3, 40], [0, 104, 300], [1, 43, 60]]);
  });
}
