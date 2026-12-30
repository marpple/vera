"use strict";
// view-settings: the button in the dashboard's header that opens the display settings, how much of the page moves and how the page is laid out.
// The choice is the reader's own, kept in their browser, and stands on <html> before the page is drawn. A stand-in window has no layout, so what
// stands here is what the page draws and sends and which rules it holds; how the four views look was checked in a browser from 1920 down to 320px,
// and Regular there against the page without the experiment, box by box.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { draw, cssRules, viewsOf, DASHBOARD } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "view-settings", KEY = "vera-view", ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const FIRST = /<script id="vw-first">([\s\S]*?)<\/script>/, PANEL = /<div id="vw" role="dialog" tabindex="-1" hidden><\/div>\n<script>([\s\S]*?)<\/script>/, SHEET = /<style>\n\/\* The display settings, in a sheet of its own[\s\S]*?<\/style>/;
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
async function open(file, { lang = "en", stored = {}, calm = false, live = {}, state = {}, kept = true, clock } = {}) {
  const html = read(file), p = await draw(file, { state: { lang, ...state }, live, stored, calm, now: clock }), doc = p.ctx.document;
  const element = (tag, attrs, text) => { const e = { tag, text, attrs, hidden: "hidden" in attrs, disabled: false, dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5), v])),
    setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: k => attrs[k] ?? null, focus: () => { doc.activeElement = e; }, blur: () => { doc.activeElement = null; }, contains: x => x === e, closest: sel => sel === "button" || (sel === "[data-k]" && attrs["data-k"]) || sel === `#${attrs.id}` ? e : null }; return e; };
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
  // An event as the browser hands it on, to the panel first and then to the document's listeners that are the panel's; the reply says whether it was prevented.
  const fire = (type, e) => { let prevented = false; e.preventDefault = () => { prevented = true; }; for (const fn of [...(pop.contains(doc.activeElement) && on[type] || []), ...p.listeners.filter(l => l.type === type && /#vw-b|pop\.hidden/.test(String(l.fn))).map(l => l.fn)]) fn(e); return prevented; };
  return { ...p, pop, ask, stored, root: doc.documentElement.dataset, line: () => line.textContent, focus: () => doc.activeElement, buttons: () => inside, button: now,
    press: () => fire("click", { target: now() }), away: () => fire("click", { target: { closest: () => null } }), key: (key, shiftKey = false) => fire("keydown", { key, shiftKey }),
    choose: v => { const b = inside.find(e => e.dataset.v === v || (v === "first" && "first" in e.dataset)); b.focus(); for (const fn of on.click) fn({ target: b }); }, redraw: () => { p.run("render()"); for (const fn of observers) fn(); } };
}

// A hub with a to-do of every kind that is answered with buttons or words, and a permission prompt.
const item = (id, status, phases, o = {}) => ({ id, title: `Item ${id}`, status, phases, base: "main", ...o }), KEY32 = "5".repeat(32), CLOCK = "2026-12-30T10:01:00.000Z";
const ASKS = { clock: CLOCK, state: { needs: [{ text: "Add the secret" }], decisions: [{ id: "PLAN", status: "open", text: "Approve the plan?", options: ["Approve"] }, { id: "K1", status: "open", text: "Which one?", options: ["This", "That"], recommend: "That" }, { id: "CODE-N5", status: "open", unit: 2, text: "Commit it?", options: ["Approve", "Ask for changes"], items: ["N5"] }],
  lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "walk", 4, { walkthrough: "N1-w1", reviewedDiff: "d1" }), item("N2", "ready", 7, { pr: 7, prUrl: "https://github.com/a/b/pull/7", head: "abc1234", walkthrough: "N2-w1", walkApproved: "N2-w1" }), item("N3", "blocked", 2, { ext: "No key" }), item("N5", "active", 2)] }],
  workers: [{ item: "N5", worktree: "w5", path: "/w/5", state: "", tone: "active" }] },
  live: { walkReady: ["N1"], prs: { N2: { pr: 7, ci: "pass", pass: 3, head: "abc1234" } }, workers: { N5: { at: "2026-12-30T10:00:00.000Z", state: "waiting", waits: [{ wait: { since: 1 }, terminal: "term_5", prompts: [{ terminal: "term_5", key: KEY32, permission: true, actions: ["allow", "deny"], command: "rm -rf build", effects: [{ op: "rm", paths: ["build"], recursive: true }] }] }] } } } };
// Every control of the to-do list as it is drawn: its tag with all that it carries.
const controls = html => [...html.match(/<ol class="todo">([\s\S]*?)<\/ol>/)[1].matchAll(/<(?:button|form|textarea|input|summary)\b[^>]*>/g)].map(m => m[0]);
// What is posted for each answer the drawn list can give: each row alone and with words, then the words alone. The sync of the stand-in takes none of
// them, so the same to-do is answered again.
async function answers(p) {
  const near = (sel, e) => ({ target: { closest: q => q === sel ? e : null }, preventDefault() {} }), sent = [];
  const pick = (ans, opt) => p.listener("click", "button[data-ans][data-opt]")(near("button[data-ans][data-opt]", { dataset: { ans, opt } }));
  const send = async (ans, value, row) => {
    const from = p.posts.length;
    p.listener("submit", "form.say[data-ans]")(near("form.say[data-ans]", { dataset: { ans }, elements: { t: { value } } }));
    await p.settle();
    const out = p.posts.slice(from);
    assert.deepEqual(out.map(x => [x.method, x.url]), [["POST", "http://127.0.0.1:4321/answer"]], `one answer for to-do ${ans}`);
    sent.push({ ...row, words: !!value, body: out[0].body });
  };
  for (const [, unsure, ans, opt] of [...p.html().matchAll(/<button type="button" class="opt ?(unsure)?[^"]*" data-ans="(\d+)" data-opt="(\d+)"/g)]) {
    pick(ans, opt); await send(ans, "", { unsure: !!unsure }); await send(ans, "In my words", { unsure: !!unsure }); pick(ans, opt);
  }
  for (const [, ans] of [...p.html().matchAll(/<form class="say" data-ans="(\d+)"/g)]) await send(ans, "In my words", { unsure: false });
  return sent;
}

test("Stable's page has none of it before a promotion", () => {
  const html = read(DASHBOARD);
  for (const mark of ["vw-first", 'id="vw"', "vw-b", KEY, "data-view", "data-motion", "min-width: 360px"]) assert.equal(html.includes(mark), stableHas(NAME), mark);
});

whileExperiment(NAME, "the experiment changes the dashboard alone, in the preview alone", () => {
  assert.deepEqual([...read("tools/canary", `${NAME}.patch`).matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map(m => m.slice(1)), [[DASHBOARD, DASHBOARD]]);
  assert.match(read("canary/README.md"), /^`view-settings` /m, "the preview's guide says what it does");
});

// The rules of the sheet are the other half, below: none of a view's reaches Regular, at any width.
whileExperiment(NAME, "Regular draws what the page without the experiment draws, but for the button in the header", async () => {
  const idle = { state: { lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active", 2), item("N2", "todo", 0, { ext: "After N1." })] }] } }, over = { state: { lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "merged", 8)] }] } };
  for (const [what, o] of Object.entries({ asks: ASKS, idle, over })) for (const lang of ["en", "ko"]) {
    const p = await open("canary/" + DASHBOARD, { clock: CLOCK, ...o, lang, stored: { [KEY]: '{"view":"m"}' } }), without = await draw(DASHBOARD, { ...o, state: { ...o.state, lang }, now: CLOCK });
    without.run("render()"); // drawn twice, as the other: the sign of a new reading shows once
    assert.equal(p.root.view, "m");
    assert.equal(p.html().replace(/<span class="vw-g">(.*?)<button type="button" class="vw-b"[^>]*>.*?<\/button><\/span>/, "$1"), without.html(), `${what}, ${lang}`);
  }
});

for (const { name, root } of copies(NAME)) {
  const file = root + DASHBOARD, html = read(file), sheet = html.match(SHEET)[0], css = sheet.slice(7, -8);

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
    none.press(); none.choose("r"); none.choose("mid");
    assert.deepEqual([none.root.view, none.root.motion], ["r", "mid"], "also where the browser keeps nothing");
  });

  test(`${name}: a choice is kept beside what another tab chose since this page was opened`, async () => {
    const p = await open(file, { stored: { [KEY]: '{"view":"r"}' } });
    p.stored[KEY] = '{"view":"s"}'; // another tab
    p.press(); p.choose("mid");
    assert.deepEqual(JSON.parse(p.stored[KEY]), { view: "s", motion: "mid" }, "one tab's view and the other's motion both stay");
    assert.deepEqual([p.root.view, p.root.motion], ["r", "mid"], "and this page keeps the view it shows");
    p.stored[KEY] = "{}"; // the other tab's reset
    p.choose("off");
    assert.deepEqual(JSON.parse(p.stored[KEY]), { motion: "off" });
    p.stored[KEY] = "{"; // broken since: what this page knows is kept
    p.choose("l");
    assert.deepEqual(JSON.parse(p.stored[KEY]), { view: "l", motion: "off" });
    p.stored[KEY] = '{"view":"s"}';
    p.choose("first");
    assert.equal(p.stored[KEY], "{}", "the reset is of both");
  });

  test(`${name}: open, the panel keeps the keyboard: Tab goes round in it, the arrows along a row, from wherever the focus is`, async () => {
    const p = await open(file), at = () => p.focus() === p.pop ? "panel" : p.focus()?.dataset.v ?? (p.focus() && "first" in p.focus().dataset ? "first" : null), on = v => p.buttons().find(b => b.dataset.v === v || v === "first" && "first" in b.dataset).focus();
    assert.deepEqual([p.key("Tab"), p.key("ArrowRight"), at()], [false, false, null], "shut, it takes no key");
    p.press();
    // From where, the key, and where the focus then is. Between the two ends Tab is the browser's own: not prevented, and nothing is moved by the page.
    for (const [from, key, shift, to, taken = true] of [["l", "Tab", false, "high"], ["high", "Tab", true, "l"], ["mid", "Tab", false, "mid", false], ["mid", "Tab", true, "mid", false], ["l", "Tab", true, "l", false],
      ["high", "ArrowRight", false, "mid"], ["off", "ArrowRight", false, "high"], ["high", "ArrowLeft", false, "off"], ["s", "ArrowDown", false, "m"], ["l", "ArrowRight", false, "s"], ["s", "ArrowUp", false, "l"], ["r", "ArrowLeft", false, "m"]]) {
      on(from);
      assert.deepEqual([p.key(key, shift), at()], [taken, to], `${key}${shift ? " with Shift" : ""} from ${from}`);
    }
    // A press on the panel's own words gives the focus to the panel, which has a tabindex for it; a control that was disabled under the focus leaves it on the body.
    for (const lose of [() => p.pop.focus(), () => { p.ctx.document.activeElement = null; }]) for (const [shift, to] of [[false, "high"], [true, "l"]]) {
      lose();
      assert.deepEqual([p.key("Tab", shift), at()], [true, to], "Tab leads back in");
      lose();
      assert.equal(p.key("ArrowRight"), false, "an arrow scrolls the page, as ever");
    }
    p.choose("s"); on("l");
    p.key("Tab");
    assert.equal(at(), "first", "the reset is the first control while there is something to put back");
    const calm = await open(file, { calm: true });
    calm.press();
    assert.deepEqual([calm.key("Tab"), calm.focus().dataset.v], [true, "s"], "a level that cannot be pressed is passed over");
  });

  for (const lang of ["en", "ko"]) test(`${name}: in every view each answer sends what it sends on the page without one, and no control of it is missing (${lang})`, async () => {
    const state = { ...ASKS.state, lang }, page = await draw(DASHBOARD, { ...ASKS, state, now: CLOCK }), all = controls(page.html()), usual = await answers(page);
    assert.deepEqual([usual.length, usual.filter(a => a.unsure).length, all.filter(c => /class="send"/.test(c)).length], [39, 12, 7], "seven to-dos, six of them with buttons, each with the way out of its question");
    assert.ok(all.some(c => c.includes(KEY32)), "and the buttons of the prompt");
    for (const view of VIEWS) {
      const p = await open(file, { ...ASKS, lang, stored: { [KEY]: JSON.stringify({ view }) } });
      assert.equal(p.root.view, view);
      assert.deepEqual(controls(p.html()), all, view);
      const sent = await answers(p);
      assert.deepEqual(sent, usual, view);
      for (const a of sent.filter(a => a.unsure)) assert.deepEqual([a.body.explain, "option" in a.body, "head" in a.body], [true, false, false], `${view}: "not sure" of ${a.body.ref} asks, and answers nothing`);
    }
  });

  test(`${name}: an answer that is in leaves the focus of the open panel alone, and takes that of the page's own content`, async () => {
    const p = await open(file, ASKS), send = async () => { p.listener("submit", "form.say[data-ans]")({ target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans: "0" }, elements: { t: { value: "In my words" } } } : null }, preventDefault() {} }); await p.settle(); };
    p.press(); p.choose("r");
    await send();
    assert.equal(p.posts.length, 1);
    assert.equal(p.focus().dataset.v, "r");
    const field = { matches: () => false, blur: () => { p.ctx.document.activeElement = null; } };
    p.ctx.document.activeElement = field;
    await send();
    assert.equal(p.focus(), null, "a field of the page, which would hold the redraw");
  });

  test(`${name}: under the system's own setting the levels of motion cannot be pressed, and the panel says why`, async () => {
    const p = await open(file, { calm: true, stored: { [KEY]: '{"motion":"mid"}' } });
    p.press();
    assert.equal(p.root.motion, "off");
    assert.deepEqual(p.buttons().filter(b => b.disabled).map(b => b.dataset.v), MOTIONS);
    assert.match(p.line(), /Your system asks for less motion/);
    p.app.innerHTML = "as it was";
    p.ask.matches = false; p.ask.change();
    assert.equal(p.root.motion, "mid", "their choice is back");
    assert.deepEqual(p.buttons().filter(b => b.disabled), []);
    assert.equal(p.html(), "as it was", "with no redraw, which would take the focus of a field they write in: the page's next reading brings it");
  });

  test(`${name}: "off" leaves nothing that moves, and "mid" the developer's own turn and the mascot`, () => {
    assert.match(sheet, /html\[data-motion="off"\] \{ scroll-behavior: auto; \*, \*::before, \*::after \{ animation: none !important; transition: none !important; \} \}/);
    assert.match(sheet, /html\[data-motion="mid"\] \*:not\(ol\.todo \*, \.you \.si \*, \.k-you \.si \*, \.bot, \.bot \*\) \{ &, &::before, &::after \{ animation: none !important; \} \}/);
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.match(script, /const botCalm = \(\) => chosen\("motion"\) === "off" \|\|/, "the mascot's own steps");
    assert.match(script, /const lessMotion = \(\) => typeof matchMedia !== "function" \|\| chosen\("motion"\) === "off" \|\|/, "what slides when the page is drawn again");
    assert.match(script, /setInterval\(\(\) => \{\n  if \(\["mid", "off"\]\.includes\(chosen\("motion"\)\)\) return;[^\n]*\n  boardTurn\(\);/, "the lists of articles and their line turn by themselves in neither");
    assert.match(script, /const e = !pageStill\(\) && \/\^#i-\//, "the outline of the card a link leads to");
  });

  test(`${name}: the page is scrolled smoothly under "high" alone: "mid" moves the to-dos and the mascot, not the way through the page`, async () => {
    // A link within the page, "Back to top" and a scroll with behavior "auto" ask the sheet, whose rule for a choice outweighs the page's own.
    assert.match(html, /@media \(prefers-reduced-motion: no-preference\) \{\s*html \{ scroll-behavior: smooth; \}/);
    const says = cssRules(css).filter(r => /scroll-behavior/.test(r.body)).map(r => [r.at, r.selector, r.body.match(/scroll-behavior: (\w+)/)[1]]);
    assert.deepEqual(says, [[[], 'html[data-motion="mid"]', "auto"], [[], 'html[data-motion="off"]', "auto"]]);
    // A scroll the script starts asks pageStill().
    const smooth = [...html.matchAll(/behavior: ([^{}]*"smooth")/g)].map(m => m[1]);
    assert.ok(smooth.length >= 2 && smooth.every(x => /^pageStill\(\) \? "(?:auto|instant)" : "smooth"$/.test(x)), smooth.join(" | "));
    const p = await open(file), went = {}, list = { classList: { toggle() {} } };
    const more = { dataset: { open: "log", more: "3 more" }, setAttribute() {}, closest: sel => sel === "button[data-open]" ? more : { scrollIntoView: o => { went[p.root.motion] = o.behavior; } } };
    p.ctx.document.getElementById = () => list;
    for (const motion of MOTIONS) { p.root.motion = motion; for (let k = 0; k < 2; k++) p.listener("click", 'closest("button[data-open]")')({ target: more }); }
    assert.deepEqual(went, { high: "smooth", mid: "auto", off: "auto" }, "a long list folded back");
    p.root.motion = "high"; p.ask.matches = true;
    assert.equal(p.run("pageStill()"), true, "who asked their system for less motion");
  });

  test(`${name}: what changed between two drawings moves all over the page under "high", in the to-dos alone under "mid", and nowhere under "off"`, async () => {
    const p = await open(file), LISTS = [".stage .chip", "li.logrow", "ol.todo > li", ".wn-row", "ul.decs > li"], NUMS = p.run("NUMS"), BARS = p.run("BARS"), moves = {};
    p.run("booted = true");
    p.ctx.getComputedStyle = () => ({ getPropertyValue: () => "" });
    for (const motion of MOTIONS) {
      const seen = new Set(), of = {};
      // One thing under each selector the page looks for: it knows where it stands and says so when it is made to move.
      const thing = (sel, text) => ({ id: "i-N1", className: "node k-work", textContent: text, top: 0, firstChild: { nodeType: 3, data: text, isConnected: true }, style: { width: text, setProperty() {}, set transition(v) { seen.add(sel); } }, classList: { add: () => seen.add(sel), contains: () => false }, animate: () => seen.add(sel),
        querySelector: q => q === ".sent" ? null : { textContent: text }, querySelectorAll: () => [], closest: () => null, getBoundingClientRect() { return { left: 0, top: this.top }; } });
      for (const sel of [...LISTS, NUMS, BARS, ".node[id]"]) of[sel] = [thing(sel, "1")];
      p.app.querySelectorAll = sel => of[sel] || [];
      p.ctx.requestAnimationFrame = () => seen.add(NUMS);
      p.root.motion = motion;
      p.ctx.was = p.run("seen()");
      for (const sel of LISTS) { of[sel][0].top = 40; of[sel].push(thing(sel, "2")); }
      of[NUMS][0].firstChild.data = "2"; of[BARS][0].style.width = "2"; of[".node[id]"][0].className = "node k-ready";
      p.run("moved(was)");
      moves[motion] = [...seen].sort();
    }
    assert.deepEqual(moves, { high: [...LISTS, NUMS, BARS, ".node[id]"].sort(), mid: ["ol.todo > li"], off: [] });
  });

  test(`${name}: no rule of a view reaches Regular, and none hides a choice, a field or Send`, () => {
    const rules = cssRules(css), shared = rules.filter(r => !viewsOf(r)), of = v => rules.filter(r => viewsOf(r)?.includes(v));
    assert.deepEqual(VIEWS.map(v => of(v).length > 50), [true, false, true, true], "the sheet was read");
    assert.equal(of("m").length, 0, "no rule is Regular's own");
    // At any width: the button and its panel, the words beside the checkpoints that Regular does not draw, how much moves, and the narrowest page.
    assert.deepEqual(shared.filter(r => !/^(\.vw-|\.k-wait \.vw-step|#vw(?![\w-])|html\[data-motion="(mid|off)"\])/.test(r.selector)).map(r => `${r.at.join(" ")}${r.selector} { ${r.body} }`), ["html { min-width: 360px; }"]);
    assert.match(shared.find(r => r.selector === ".vw-b").body, /height: 32px; margin-block: -6px;/, "and the button adds no height to its line");
    // What is hidden, by the last part of its selector: nothing an answer is given with, nor anything around it.
    const hides = /(?:^|[;\s])(?:display: none|content-visibility: hidden|visibility: (?:hidden|collapse)|opacity: 0(?![.\d])|pointer-events: none|(?:max-)?(?:width|height|inline-size|block-size): 0(?![.\d])|font-size: 0|clip-path:|transform: scale[XY]?\(0|scale: 0)/;
    const last = s => { const bare = s.replace(/:(?:not|has)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, ""); let deep = 0, k = bare.length; while (k-- > 0) { if (bare[k] === ")") deep++; else if (bare[k] === "(") deep--; else if (!deep && /[\s>~+]/.test(bare[k])) break; } return bare.slice(k + 1); };
    const answer = /^(?:\*|main|ol|li|form|button|textarea)(?![\w-])|\.(?:sec|sec-b|todo|request-body|opts|opt|say|send)(?![\w-])|#(?:app|requests)(?![\w-])/;
    for (const s of ["ol.todo.todo > li .opts > button.opt", 'html[data-view="l"] button.send', "ol.todo .opts:has(button)", "#app > .sec:not(.a > .b)"]) assert.match(last(s), answer, s);
    const hidden = rules.filter(r => viewsOf(r) && hides.test(r.body));
    assert.ok(hidden.length > 5, "some things are hidden");
    assert.deepEqual(hidden.filter(r => answer.test(last(r.selector))).map(r => r.selector), []);
  });

  test(`${name}: on a narrow page the hub's mark goes under the words of its choice in each view that gives a choice a box, and the words of a station keep to its column`, () => {
    const rules = cssRules(css);
    for (const view of ["s", "r", "l"]) {
      const wraps = rules.filter(r => viewsOf(r)?.includes(view) && r.selector.endsWith("button.opt:has(.tag)") && /flex-wrap: wrap;/.test(r.body));
      assert.deepEqual(wraps.map(r => r.at), [[view === "s" ? "@media (max-width: 600px)" : "@media (max-width: 460px)"]], view);
      assert.ok(rules.some(r => viewsOf(r)?.includes(view) && r.selector.endsWith(".stage .what") && !r.at.length && /justify-self: stretch;.*grid-template-columns: minmax\(0, 1fr\);/.test(r.body)), "a width of its own would outlast a change of the window's");
    }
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

  for (const lang of ["ko", "en"]) test(`${name}: at a glance the lanes start as lines, and a way out of a question is short, with its whole name once it is sent (${lang})`, async () => {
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
