"use strict";
// walk-pages: a walkthrough read one page at a time, with a button to the one long page and back. Drawn with page.cjs in both languages: which pages a
// round has, that nothing of the long page is on none of them, where each address leads, the arrows and where they turn nothing, the kept choice, a
// redraw in the middle, what stands on every page, and that the bar of answers and what it sends are those of the long page. The stand-in has no layout:
// what is cut, covered or jumps at a turn was looked at in a browser, from 360 to 1440px, with the text at 100 and 200%, and frame by frame.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, viewsOf, item } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "walk-pages", WALK = "skills/hub/templates/walkthrough.html", KEY = "vera-walk-form", READ = "vera-read-/walkthrough.html#N1-w2", read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const lines = (from, n) => Array.from({ length: n }, (_, k) => `let v${from + k} = ${from + k};`);
// A round with something in every part: two chapters, a decision, what it stores, a file no chapter explains, a finding, a risk and a question.
const FULL = { item: "N1", round: 2, head: "abc1234", title: "Adds one", owner: "Dev", worker: "W", date: "2027-01-01", base: "main", branch: "b", kind: "behaviour", purpose: { why: "One short.", after: "Right.", spec: [{ id: "C1", title: "One more", text: "One is added" }], notHere: [{ item: "N2", what: "Adds two" }] },
  changes: [{ what: "A later line", why: "It was asked", file: "a.js", line: 2 }], map: { layers: ["code"], nodes: [{ id: "a", label: "sum", layer: "code", file: "a.js", state: "changed" }, { id: "b", label: "rest", layer: "code", file: "b.js", state: "existing" }], links: [{ from: "a", to: "b", label: "calls" }] },
  flow: [{ title: "It adds", file: "a.js", line: 2, code: lines(2, 1)[0], node: "a" }, { title: "It keeps", file: "b.js", line: 5, code: lines(5, 1)[0], node: "b" }], edges: [{ name: "None given", steps: [{ title: "It stops", file: "a.js", line: 1 }], step: 1 }],
  guide: [{ title: "How it adds", text: "Here it adds.", parts: [{ file: "a.js", from: 1, to: 3, notes: [{ line: 2, text: "The sum." }] }] }, { title: "How it keeps", text: "Here it keeps.", parts: [{ file: "b.js", from: 4, to: 6 }] }],
  design: [{ decision: "A plain sum", why: "It is short" }], data: [{ table: "sums", stores: "Each sum", safe: "It is new" }], tests: [{ spec: "C1", test: "adds", file: "a.js", line: 1, asserts: "two", red: "1 is not 2" }], injections: [{ broke: "the sum", red: ["adds"] }], verify: { command: "node --test", summary: "3 pass." },
  risks: [{ area: "money", guard: "A limit" }], unverified: [{ what: "A large sum", risk: "It is slow", check: "By hand" }], followups: ["Subtract"], files: [{ path: "a.js", added: 3, removed: 0, role: "the sum" }, { path: "b.js", added: 3, removed: 0, role: "the rest" }, { path: "c.js", added: 9, removed: 1, role: "apart" }],
  review: [{ round: 1, verdict: "PASS", head: "abc1234", findings: [{ level: "non-blocking", file: "a.js", line: 2, what: "A short name — it is v2" }] }], qa: [{ q: "Why one?", a: "So.", refs: ["a.js:2"] }] };
const DIFF = { head: "abc1234", files: [["a.js", 1, 3], ["b.js", 4, 3], ["c.js", 1, 9]].map(([file, from, n]) => ({ path: file, lines: [`@@ -0,0 +${from},${n} @@`, ...lines(from, n).map(l => "+" + l)] })) };
const KEYS = ["1", "s1", "s2", "s3", "c1", "c2", "files", "s5", "s6"];

// What a browser has and the stand-in lacks, run in the page's own window before its script: elements found in what was drawn, the history and the scrolling.
function setup() {
  const app = document.getElementById("app"), own = document.getElementById, log = globalThis.log = { shown: [], urls: [], focus: [], top: 0 };
  const thing = (name, o) => ({ dataset: {}, children: [], scrollIntoView: () => log.shown.push(name), focus: () => log.focus.push(name), querySelector: () => null, getBoundingClientRect: () => ({ top: 0, bottom: 0 }), ...o });
  const nth = (n, off) => { let k = 0; app.innerHTML = app.innerHTML.replace(/( data-p="[^"]*")( data-off)?/g, (all, p) => k++ === n ? p + (off ? " data-off" : "") : all); };
  app.getBoundingClientRect = () => ({ top: 60 });
  app.querySelectorAll = q => q === "[data-p]" ? [...app.innerHTML.matchAll(/ data-p="([^"]*)"/g)].map((m, n) => ({ dataset: { p: m[1] }, toggleAttribute: (k, on) => nth(n, on) })) : q === ".fi" ? [...app.innerHTML.matchAll(/ data-file="([^"]*)"/g)].map(m => thing("file " + m[1], { dataset: { file: m[1] } })) : [];
  app.querySelector = q => q.includes(".r.pick") && / (?:pick|lit)[" ]/.test(app.innerHTML) ? thing("the line") : q.includes(".ch.open") && /<li class="ch open/.test(app.innerHTML) ? thing("the first open chapter") : null;
  const body = k => ({ querySelectorAll: () => [], set innerHTML(v) { const html = app.innerHTML, from = html.indexOf(` id="${k}">`) + k.length + 6; app.innerHTML = html.slice(0, from) + v + html.slice(html.indexOf("</div></section>", from)); } }); // a section drawn again
  document.getElementById = k => own(k) || (/^b\d$/.test(k) && app.innerHTML.includes(` id="${k}"`) ? body(k) : null) || (app.innerHTML.includes(` id="${k}"`) || k === "pgName" ? thing("#" + k, { classList: { toggle() {}, contains: () => false }, querySelectorAll: () => [] }) : null);
  const say = how => (state, title, url) => { log.urls.push(how + " " + url); location.hash = url; };
  Object.assign(globalThis, { scrollY: 0, innerWidth: 1000, scrollBy() {}, scrollTo: () => { log.top++; }, history: { state: null, replaceState: say("replace"), pushState: say("push") }, CSS: { escape: s => s }, getComputedStyle: e => ({ overflowX: e.over || "visible", position: "sticky" }) });
}
function sheet() { // the form of an answer
  const c = { html: "", parts: {}, open: false, offsetHeight: 200, classList: { add() {}, remove() {} }, setAttribute() {}, contains: () => false, querySelectorAll: () => [], show() { c.open = true; }, close() { c.open = false; },
    querySelector: q => { const on = { "[data-x]": / data-x/, textarea: /<textarea/, form: /<form/, "[role=alert]": /role="alert"/ }[q]; return on?.test(c.html) ? c.parts[q] ||= { value: "", textContent: "", dataset: {}, setAttribute() {}, reportValidity() {}, focus() {} } : null; } };
  return Object.defineProperty(c, "innerHTML", { get: () => c.html, set: v => { c.html = v; c.parts = {}; } });
}
async function open(root, { lang = "en", hash = "", form, chapters = [], round = FULL, it = {}, state = {}, live } = {}) {
  const go = {}, box = () => ({ innerHTML: "", hidden: false, offsetHeight: 60, dataset: {}, style: {}, contains: () => false, getBoundingClientRect: () => ({ bottom: 60 }), querySelector: q => q.startsWith("[data-go") ? go[q] ||= { disabled: false } : null, querySelectorAll: () => [] });
  const parts = { reviewDock: box(), composer: sheet(), pages: box(), pgw: box() }, stored = { [READ]: JSON.stringify(chapters), ...(form ? { [KEY]: form } : {}) };
  const p = await draw(root + WALK, { stored, parts, search: "?w=N1-w2", live, early: () => `(${setup})(); location.hash = ${JSON.stringify(hash)};`,
    state: { lang, ...state, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "ready", 7, { pr: 7, head: "abc1234", walkthrough: "N1-w2", walkApproved: "N1-w1", reviewedDiff: "aa", ...it }), item("N2", "todo", 1)] }] },
    more: { "walkthroughs/N1-w2.js": ["HUB_WALK", round], "walkthroughs/N1-w2.diff.js": ["HUB_DIFF", DIFF] }, fetch: (url, o) => ({ ok: true, status: url.endsWith("/answer") ? 201 : 200, json: async () => JSON.parse(o.body).action === "read" ? { mail: [], ready: true, canOpen: true, level: "low" } : {} }) });
  const press = dataset => p.press({ button: { dataset, closest: () => null } }), target = (o = {}) => ({ closest: () => null, parentElement: null, ...o });
  return { ...p, parts, go, press, log: p.ctx.log, head: () => parts.pgw.innerHTML, marks: () => [...parts.pgw.innerHTML.matchAll(/data-to="([^"]+)"/g)].map(m => m[1]), now: () => parts.pgw.innerHTML.match(/<button(?=[^>]*aria-current)[^>]*data-to="([^"]+)"/)?.[1], end: () => p.html().match(/<div class="pgend" data-p="[^"]*">([\s\S]*?)<\/div>/)?.[1] ?? "",
    form: () => p.ctx.document.documentElement.dataset.form, key: (key, o = {}) => { let stopped = false; for (const l of p.listeners.filter(l => l.type === "keydown")) l.fn({ key, target: target(o.on), preventDefault: () => { stopped = true; }, ...o }); return stopped; } };
}
// Every piece of text that was drawn, with the pages it is on: null for all. The names of the sections down their side and the bar that the long page alone has are no content.
function texts(html) {
  const out = [], stack = [{ on: null, skip: false, off: false }];
  for (const [, close, tag, attrs, text] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:[^>"]|"[^"]*")*)>|([^<]+)/g)) {
    const top = stack.at(-1);
    if (text !== undefined) { if (text.trim() && !top.skip) out.push({ text: text.trim(), on: top.on, off: top.off }); continue; }
    if (close) { stack.pop(); continue; }
    if (attrs.endsWith("/") || ["wbr", "br"].includes(tag)) continue;
    const own = attrs.match(/ data-p="([^"]*)"/)?.[1].split(" ");
    stack.push({ on: own ? top.on ? own.filter(k => top.on.includes(k)) : own : top.on, skip: top.skip || tag === "style" || / data-(?:read|go|form)=/.test(attrs) || /class="(?:mini|rail-h|pgend|pgn)[" ]/.test(attrs), off: top.off || / data-off/.test(attrs) });
  }
  assert.equal(stack.length, 1, "what was drawn is whole");
  return out;
}
// An element with what stands in it, for what the page looks up in the document: by a tag, a name, a file of the list or a page.
function node(tagName, textContent, kids = [], o = {}) {
  const is = { "[id]": e => e.id, "[data-p]": e => e.dataset.p, ".fi": e => e.dataset.file, ".fi[data-file]": e => e.dataset.file }, e = { tagName, textContent, dataset: {}, focused: 0, focus() { e.focused++; }, ...o };
  e.matches = q => q === "div[data-p]:not([class])" && tagName === "DIV" && !!e.dataset.p;
  e.closest = q => is[q]?.(e) ? e : e.parentElement?.closest(q) ?? null;
  e.querySelectorAll = q => kids.flatMap(k => [...(k.tagName === q || is[q]?.(k) ? [k] : []), ...k.querySelectorAll(q)]);
  for (const k of kids) k.parentElement = e;
  return e;
}
const seen = p => texts(p.html()).filter(t => !t.off).map(t => t.text);

test("Stable's page has none of it before a promotion", () => {
  for (const mark of ["data-p=", 'id="pages"', KEY]) assert.equal(read(WALK).includes(mark), stableHas(NAME), mark);
});
whileExperiment(NAME, "the patch changes the walkthrough's page and the sentence about it, and needs no other experiment", () => {
  const patch = read(`tools/canary/${NAME}.patch`);
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map(m => m[1]), ["skills/hub/references/walkthrough.md", WALK]);
  assert.match(read("canary/README.md"), /^`walk-pages` /m);
});

for (const { name, root } of copies(NAME)) for (const lang of ["en", "ko"]) {
  const t = (what, fn) => test(`${name}, ${lang}: ${what}`, fn), at = o => open(root, { lang, ...o });

  t("a page for each part a round has, each named with its number, and none that is empty", async () => {
    const pages = async round => { const p = await at({ round }); return [p.marks(), p]; }, [all, p] = await pages(FULL);
    assert.deepEqual(all, KEYS);
    assert.match(p.head(), lang === "ko" ? /전체 9쪽 중 1쪽/ : /Page 1 of 9/);
    p.press({ to: "c2" });
    assert.match(p.head(), lang === "ko" ? /<h2[^>]*>코드 해설 2\/2 ?<small>전체 9쪽 중 6쪽<\/small><\/h2>/ : /<h2[^>]*>Guide 2\/2 ?<small>Page 6 of 9<\/small><\/h2>/);
    assert.deepEqual((await pages({ ...FULL, guide: [] }))[0], KEYS, "without a guide each step of the flow is a chapter, as on the long page");
    assert.deepEqual((await pages({ ...FULL, guide: FULL.guide.slice(0, 1) }))[0], KEYS.filter(k => k !== "c2"));
    const [docs, d] = await pages({ ...FULL, kind: "docs", guide: [], flow: [], edges: [], map: {}, tests: [], injections: [], qa: [] });
    assert.deepEqual(docs, ["1", "s1", "s2", "files", "s5"], "a section with nothing of the round stands at the foot of the page before it");
    d.press({ to: "s2" });
    assert.ok(seen(d).includes(lang === "ko" ? "동작 변화 없음" : "No change in behaviour"));
  });

  t("everything the long page shows is on exactly one page, or on every one", async () => {
    for (const round of [FULL, { ...FULL, guide: [] }, { ...FULL, guide: FULL.guide.slice(0, 1), review: [], risks: [], followups: [], qa: [] }]) for (const chapters of [[], [0], [0, 1]]) {
      const p = await at({ round, chapters }), all = texts(p.html()), left = new Map();
      assert.ok(p.marks().length > 5, "the page is read in pages");
      assert.deepEqual(all.filter(x => x.on && x.on.length !== 1), []);
      assert.deepEqual([...new Set(all.flatMap(x => x.on || []))].filter(k => !p.marks().includes(k)), [], "no part is on a page that is not there");
      for (const x of all) left.set(x.text, (left.get(x.text) || 0) + 1);
      for (const { text } of texts((await at({ round, chapters, form: "long" })).html())) { assert.ok(left.get(text) > 0, `on no page: ${text}`); left.set(text, left.get(text) - 1); }
    }
    assert.ok(cssRules(read(root + WALK).match(/<style>([\s\S]*?)<\/style>/)[1]).some(r => r.selector === "[data-off]" && r.at.join() === "@media screen" && /display: none/.test(r.body)), "put off on the screen alone: paper shows every page");
  });

  t("each address of today opens the page that holds its target and brings the target into view", async () => {
    for (const [hash, page, target] of [["", "1"], ["#1", "1"], ["#2", "s3"], ["#3", "s3"], ["#4", "c1"], ["#5", "s2"], ["#6", "s5"], ["#7", "s6"], ["#s1", "s1"], ["#s2", "s2"], ["#s3", "s3"], ["#s4", "c1"], ["#s5", "s5"], ["#s6", "s6"],
      ["#risks", "s5", "#risks"], ["#3:0:2", "c1", "the line"], ["#3:1:5", "c2", "the line"], ["#4:1:4", "c2", "the line"], ["#4:2:3", "files", "the line"], ["#4:1:0", "files", "file b.js"], ["#4:2:99", "files", "file c.js"], ["#c2", "c2"], ["#files", "files"]]) {
      const p = await at({ hash });
      assert.deepEqual([p.now(), [...p.log.shown].slice(0, 1)], [page, target ? [target] : []], hash);
      const q = await at({ hash: "#s5" });
      q.ctx.location.hash = hash; q.tell("hashchange");
      assert.deepEqual([q.now(), [...q.log.shown].slice(0, 1)], [page, target ? [target] : []], `${hash} in an open page`);
    }
    const bare = { ...FULL, flow: [], edges: [], map: {}, review: [], risks: [], followups: [], qa: [] };
    for (const [hash, page, target] of [["#s2", "s2"], ["#s3", "s2", "#s3"], ["#3", "s2", "#s3"], ["#s4", "c1"], ["#s5", "files", "#s5"], ["#6", "files", "#s5"], ["#s6", "files", "#s6"], ["#7", "files", "#s6"]]) {
      const p = await at({ hash, round: bare }), q = await at({ round: bare });
      q.ctx.location.hash = hash; q.tell("hashchange");
      for (const x of [p, q]) assert.deepEqual([x.now(), [...x.log.shown]], [page, target ? [target] : []], `${hash}, a section at the foot of another page`);
    }
    assert.equal((await at({ hash: "#s4", chapters: [0] })).now(), "c2", "the guide opens at the first chapter that is not read");
    for (const hash of ["#s4", "#4"]) assert.equal((await at({ hash, chapters: [0, 1] })).now(), "c1", "and at its first one once all are read");
    const p = await at({ hash: "#s3" });
    p.press({ k: "1" });
    assert.deepEqual([p.now(), [...p.log.shown]], ["c2", ["the line"]], "a step of the flow");
    assert.deepEqual((await at({ hash: "#c2", form: "long" })).log.shown.join(), "#ch1", "an address of a page works on the long one");
  });

  t("the buttons and the arrows turn one page, and the address follows without an entry in the history", async () => {
    const p = await at();
    assert.deepEqual([p.go['[data-go="-1"]']?.disabled, p.go['[data-go="1"]']?.disabled], [true, false]);
    for (const key of KEYS.slice(1)) { assert.ok(p.end().includes('data-go="1"'), `a way on at the foot before ${key}`); if (key === "s2") p.press({ go: "1" }); else assert.ok(p.key("ArrowRight")); assert.equal(p.now(), key); }
    assert.deepEqual([...p.log.urls], KEYS.slice(1).map(k => "replace #" + k));
    assert.deepEqual([p.log.top, new Set(p.log.focus)], [8, new Set(["#pgName"])], "at its top, with the focus on its name");
    assert.equal(p.go['[data-go="1"]'].disabled, true);
    assert.doesNotMatch(p.end(), /<button/);
    assert.match(p.end(), lang === "ko" ? /마지막 쪽입니다\. 승인은 아래 막대에서 합니다\./ : /This is the last page\. You approve in the bar below\./);
    p.key("ArrowRight"); assert.equal(p.now(), "s6");
    p.key("ArrowLeft"); assert.equal(p.now(), "s5");
    assert.doesNotMatch((await at({ hash: "#s6", it: { hold: "Wait" }, state: { autonomy: "high" }, live: { walk: null } })).end(), /막대|bar/, "no word of an approval where none is offered");
  });

  t("an arrow turns no page with another key, in a text, a dialog or a menu, in a box that scrolls sideways, held down, or on the long page", async () => {
    const p = await at({ hash: "#c1" }), inside = what => ({ on: { closest: q => q.split(", ").includes(what) ? {} : null } }), wide = { scrollWidth: 900, clientWidth: 300, over: "auto", parentElement: null };
    for (const o of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { isComposing: true }, { repeat: true }, { defaultPrevented: true }, ...["input", "textarea", "select", "[contenteditable]", "dialog", "[role=menu]", ".mail"].map(inside), { on: wide }, { on: { parentElement: wide } }]) for (const key of ["ArrowRight", "ArrowLeft"])
      assert.deepEqual([p.key(key, o), p.now()], [false, "c1"], JSON.stringify(o));
    for (const key of ["ArrowUp", "ArrowDown", "Enter"]) assert.deepEqual([p.key(key), p.now()], [false, "c1"]);
    assert.ok(p.key("ArrowRight", { on: { parentElement: { ...wide, clientWidth: 900 } } }));
    assert.equal(p.now(), "c2", "a box that has room for its text");
    const long = await at({ form: "long" });
    assert.equal(long.key("ArrowRight"), false);
  });

  t("one button changes to the long page and back, the browser keeps the choice, and another tab follows", async () => {
    const p = await at({ hash: "#c2" });
    assert.deepEqual([p.form(), p.stored[KEY]], ["pages", undefined]);
    assert.match(p.parts.pages.innerHTML, lang === "ko" ? /data-form="long"[^>]*>.*한 화면에 모두 보기/ : /data-form="long"[^>]*>.*Show everything on one page/);
    p.press({ form: "long" });
    assert.deepEqual([p.form(), p.stored[KEY], / data-off/.test(p.html())], ["long", "long", false]);
    assert.match(p.html(), /<li class="ch open" id="ch1"/, "the chapter that was read stays open");
    assert.match(p.parts.pages.innerHTML, /data-form="pages"/);
    assert.match(p.html(), /<div class="mini"[\s\S]*?data-form="pages"/, "within reach further down too");
    const q = await at({ form: "long" });
    assert.equal(q.form(), "long");
    q.press({ form: "pages" });
    assert.deepEqual([q.form(), q.stored[KEY], q.now()], ["pages", "pages", "1"]);
    q.stored[KEY] = "long"; q.tell("storage");
    assert.equal(q.form(), "long");
    assert.equal((await at({ form: "?" })).form(), "pages");
  });

  t("the other form keeps what was under the bar as far under it, also where the bar comes on with that very scroll", async () => {
    // A window with a strip of 36px, the bar of each form under it, and a line at its own place in the page of each form. On the long page the bar is on once the ticket is gone.
    for (const [what, from, bars, places, y, under] of [
      ["from the top of the first page after the ticket", "pages", { pages: 89, long: 57 }, { pages: 139, long: 420 }, 0, 14], ["from the top of a chapter, narrow", "pages", { pages: 94, long: 57 }, { pages: 144, long: 2400 }, 0, 14],
      ["from the middle of the last chapter", "pages", { pages: 89, long: 57 }, { pages: 900, long: 5000 }, 800, 11], ["from the long page", "long", { pages: 89, long: 57 }, { pages: 700, long: 3000 }, 2938, 5],
      ["from the long page, narrow", "long", { pages: 94, long: 57 }, { pages: 700, long: 3000 }, 2924, 19], ["from the ticket", "pages", { pages: 89, long: 57 }, { pages: 139, long: 99 }, 0, 14], ["from the top of the long page", "long", { pages: 89, long: 57 }, { pages: 139, long: 99 }, 0, 14],
      ["from the long page scrolled a little, its bar not on yet", "long", { pages: 89, long: 57 }, { pages: 139, long: 99 }, 65, 14]]) {
      const p = await at({ hash: "#c2", form: from }), find = p.ctx.document.getElementById, now = () => p.form(), other = from === "long" ? "pages" : "long", starts = () => 36 + (now() === "pages" ? bars.pages : 49);
      p.ctx.scrollY = y;
      const end = () => Math.max(now() === "pages" ? bars.pages : p.ctx.scrollY > 300 ? bars.long : 0, starts() - p.ctx.scrollY), top = () => places[now()] - p.ctx.scrollY;
      const line = { id: "ch1", tagName: "LI", textContent: "a line", closest: q => q === "[id]" ? line : q === "[data-p]" && now() === "pages" ? { dataset: { p: "c2" } } : null, querySelectorAll: () => [], getBoundingClientRect: () => ({ top: top() }) };
      p.app.contains = () => true; p.app.getBoundingClientRect = () => ({ top: starts() - p.ctx.scrollY });
      Object.defineProperty(p.parts.pages, "offsetHeight", { get: () => now() === "pages" ? bars.pages : 49 }); p.parts.pages.getBoundingClientRect = () => ({ bottom: now() === "pages" ? end() : starts() - p.ctx.scrollY });
      p.ctx.scrollBy = o => { p.ctx.scrollY = Math.max(0, p.ctx.scrollY + o.top); };
      Object.assign(p.ctx.document, { activeElement: null, elementsFromPoint: () => [line], querySelector: q => q === ".mini.on" && now() === "long" && p.ctx.scrollY > 300 ? { offsetHeight: bars.long } : null,
        getElementById: k => k === "ch1" ? line : k === "mini" ? Object.assign(find(k), { offsetHeight: now() === "long" ? bars.long : 0 }) : find(k) });
      assert.equal(top() - end(), under, `${what}: before`);
      p.press({ form: other });
      assert.equal(top() - end(), under, `${what}: after`);
      p.ctx.document.elementsFromPoint = () => []; // the line is known from before: nothing was scrolled since
      p.press({ form: from });
      assert.deepEqual([top() - end(), p.now()], [under, "c2"], `${what}: and back`);
    }
  });

  t("what all pages of the guide share under the bar is no place: the other form opens at the chapter of the page", async () => {
    const p = await at({ hash: "#c2" }), find = p.ctx.document.getElementById, part = (id, p, holds) => { const e = { id, tagName: "LI", textContent: id, closest: q => q === "[id]" ? e : q === "[data-p]" ? { dataset: { p } } : null, querySelector: () => holds ? {} : null, querySelectorAll: () => [], getBoundingClientRect: () => ({ top: 200 }) }; return e; };
    const head = part("s4", "c1 c2 files"), chapter = part("ch1", "c2"), list = part("b4", "c2", true);
    p.app.contains = () => true; Object.assign(p.ctx.document, { activeElement: null, querySelector: () => null, elementsFromPoint: (x, y) => y < 120 ? [head] : y < 140 ? [list] : [chapter], getElementById: k => k === "s4" ? head : k === "b4" ? list : k === "ch1" ? chapter : find(k) });
    p.press({ form: "long" });
    assert.equal(p.run('typeof stood === "undefined" ? "no place" : stood.id'), "ch1");
  });

  t("with files open a line is found again in its own file, there and back, and not at one with the same words in a chapter or another file", async () => {
    // The pages hold the code of both chapters, the long page that of the open one: the lines of the files are other ones among their equals.
    // The gap over a line shows the box around what is on one page, which the long page does not have.
    const group = (form, kids) => form === "pages" ? [node("DIV", "", kids, { y: 100, dataset: { p: "files" } })] : kids;
    const tree = form => node("DIV", "", [...group(form, [node("P", "A plain sum", [], { y: 300 })]), ...[0, 1].map(k => node("LI", "", form === "pages" || !k ? [node("CODE", "}", [], { y: 900 + k * 700 })] : [], { id: "ch" + k, y: 800, dataset: { p: "c" + (k + 1) } })),
      ...group(form, ["a.js", "b.js"].map((file, k) => node("LI", file, [0, 400].map(y => node("CODE", "}", [], { y: (form === "pages" ? 2000 : 5000) + k * 3000 + y })), { dataset: { file } })))], { id: "b4", y: 200 });
    for (const from of ["pages", "long"]) for (const [what, pick] of [["a decision", b => b.querySelectorAll("P")[0]], ...[0, 1, 2, 3].map(n => ["line " + n, b => b.querySelectorAll(".fi").flatMap(f => f.querySelectorAll("CODE"))[n]])]) {
      const p = await at({ hash: "#files", form: from }), find = p.ctx.document.getElementById, trees = { pages: tree("pages"), long: tree("long") }, line = () => pick(trees[p.form()]), top = () => line().y - p.ctx.scrollY;
      for (const b of Object.values(trees)) for (const e of [b, ...["P", "LI", "CODE", "DIV"].flatMap(q => b.querySelectorAll(q))]) e.getBoundingClientRect = () => ({ top: e.y - p.ctx.scrollY });
      p.app.contains = () => true; p.app.getBoundingClientRect = () => ({ top: 60 - p.ctx.scrollY }); p.ctx.scrollBy = o => { p.ctx.scrollY += o.top; }; p.ctx.scrollY = line().y - 90;
      Object.assign(p.ctx.document, { activeElement: null, elementsFromPoint: (x, y) => [y < 90 && line().closest("[data-p]") || line()], querySelector: q => q === ".mini.on" && p.form() === "long" ? {} : null,
        getElementById: k => k === "b4" ? trees[p.form()] : /^ch\d$/.test(k) ? trees[p.form()].querySelectorAll("[id]").find(e => e.id === k) : k === "mini" ? Object.assign(find(k), { offsetHeight: 60 }) : find(k) });
      for (const to of [from === "long" ? "pages" : "long", from]) {
        p.ctx.scrollY += 2; // a little further, so that the line is looked for on the way back too
        const was = top();
        p.press({ form: to });
        assert.deepEqual([p.form(), top(), to === "pages" ? p.now() : "files"], [to, was, "files"], `${what}, from ${from} to ${to}`);
      }
    }
  });

  t("a code word can be read on a yellow button, in each view, at rest, in focus and under the pointer", async () => {
    const p = await at({ hash: "#s3", round: { ...FULL, flow: FULL.flow.map(f => ({ ...f, title: "It calls `add` of C7" })), guide: [{ ...FULL.guide[0], title: "How `add` keeps C7" }], terms: { C7: { name: "the sum" } } } });
    for (const word of ['<code class="q">add</code>', "<small>C7</small>"]) assert.ok(p.end().includes(word), word);
    p.run("at = { k: 0 }; render()"); assert.match(p.html(), /<button class="fcs on"[^>]*>(?:(?!<\/button>).)*<code class="q">add/);
    const rules = cssRules([...read(root + WALK).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n")), weight = s => (s.match(/#/g) || []).length * 100 + (s.match(/[.:[]/g) || []).length * 10 + (s.match(/(?:^| )[a-z]/g) || []).length;
    const each = s => { const m = s.match(/^(.*?):(?:is|where)\(([^()]*)\)(.*)$/); return m ? m[2].split(", ").flatMap(x => each(m[1] + x + m[3])) : [s]; }; // a selector for each of its choices
    const light = c => c.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, k) => n + v * [.2126, .7152, .0722][k], 0), over = (c, b) => c.slice(0, 3).map((v, k) => v * c[3] + b[k] * (1 - c[3]));
    for (const view of ["s", "m", "r", "l"]) for (const state of ["", ":hover", ":focus", ":focus-visible"]) for (const [button, word] of [["button", "button.main", ".pgend button"], ["button", ".fcs", ".fcs.on", ".on"]].flatMap(b => ["code.q", ".tm small"].map(w => [b, w]))) {
      const list = rules.filter(r => !viewsOf(r) || viewsOf(r).includes(view)).flatMap(r => each(r.selector.replace(/^(?::where\()?html(?:[^ ]|, )* /, "")).map(s => [s.replace(state, ""), r.body, weight(s)])), vars = Object.fromEntries(rules.filter(r => r.selector === ":root" || r.selector === `html[data-view="${view}"]`).flatMap(r => [...r.body.matchAll(/(--[\w-]+): ([^;]+)/g)].map(m => [m[1], m[2]])));
      const value = (names, key) => list.filter(([s, body]) => names.includes(s) && new RegExp(`(?:^|[; ])${key}: `).test(body)).sort((a, b) => a[2] - b[2]).at(-1)?.[1].match(new RegExp(`(?:^|[; ])${key}: ([^;]+)`))[1].replace(/var\((--[\w-]+)\)/, (m, k) => vars[k]);
      const rgb = v => v.match(/^#(..)(..)(..)(..)?$/).slice(1).map((x, k) => parseInt(x ?? "ff", 16) / (k === 3 ? 255 : 1)), names = [word, ...button.map(b => `${b} ${word}`)], own = value(names, "background"), ink = value(names, "color");
      const yellow = rgb(value(button, "background")), ground = !own || own === "none" ? yellow : over(rgb(own), yellow), [a, b] = [light(ground), light(rgb(!ink || ink === "inherit" ? value(button, "color") : ink))].sort((x, y) => y - x);
      assert.ok((a + .05) / (b + .05) >= 4.5, `${word} on ${button.at(-1)}${state}, view ${view}: ${((a + .05) / (b + .05)).toFixed(2)} to 1`);
    }
  });

  t("a redraw in the middle stays on its page, and a page that came or went moves no reader", async () => {
    const p = await at({ hash: "#c2" }), was = [p.now(), seen(p).filter(x => /keeps/.test(x))];
    assert.deepEqual(was, ["c2", ["How it keeps", "Here it keeps."]]);
    const calls = [p.log.top, p.log.shown.length, p.log.focus.length];
    p.set({ state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "pr", 6, { pr: 7, walkthrough: "N1-w2", reviewedDiff: "bb" })] }] }, live: { prs: { N1: { pr: 7, state: "MERGED" } } } });
    await p.tick();
    assert.deepEqual([p.now(), seen(p).filter(x => /keeps/.test(x))], was);
    assert.deepEqual([p.log.top, p.log.shown.length, p.log.focus.length, p.ctx.location.hash], [...calls, "#c2"], "it scrolls nowhere and takes no focus");
    const q = await at({ hash: "#s5", round: { ...FULL, qa: [] } });
    assert.ok(!q.marks().includes("s6"));
    q.run('D.qa = [{ q: "Now?", a: "Yes.", refs: [] }]; render()');
    assert.deepEqual([q.now(), q.marks()], ["s5", KEYS]);
  });

  t("a redraw gives the focus back to what had it, and to nothing else", async () => {
    const p = await at({ hash: "#s5" }), file = (name, n) => node("LI", name, Array.from({ length: n }, () => node("BUTTON", "12")), { dataset: { file: name } });
    for (const [after, says] of [["Why one?", 1], ["Another", 0]]) {
      const had = node("SUMMARY", "Why one?"), next = node("SUMMARY", after);
      p.ctx.box = node("DIV", "", [node("UL", "", [had])], { id: "s5" }); p.ctx.next = node("DIV", "", [node("UL", "", [next])], { id: "s5" });
      p.ctx.document.activeElement = had; p.ctx.box.contains = e => e === had;
      p.run('document.getElementById = () => next; typeof keepFocus === "function" && keepFocus(box, () => { document.activeElement = null; })');
      assert.deepEqual([had.focused, next.focused], [0, says], after);
    }
    const list = n => node("DIV", "", [file("a.js", n), file("b.js", 2)], { id: "b4" }), [box, next] = [list(0), list(3)], had = box.querySelectorAll("BUTTON")[1]; // a file over it opened with the redraw
    Object.assign(p.ctx, { box, next }); p.ctx.document.activeElement = had; box.contains = e => e === had;
    p.run("keepFocus(box, () => { document.activeElement = null; })");
    assert.deepEqual(next.querySelectorAll("BUTTON").map(e => e.focused), [0, 0, 0, 0, 1], "a line of a file, by its place in that file");
  });

  t("a first answer that adds a page leaves the focus on the page's name, or on the mark that had it", async () => {
    for (const [dataset, back] of [[{}, "#pgName"], [{ to: "s5" }, '[data-to="s5"]'], [null, undefined]]) {
      const p = await at({ hash: "#files", round: { ...FULL, qa: [] } }), had = dataset && { dataset }, asked = [];
      p.key("ArrowRight"); assert.equal(p.now(), "s5");
      const was = p.head(); // an element is in the bar until it is written anew
      Object.assign(p.parts.pgw, { contains: e => !!e && e === had && p.head() === was, querySelector: q => ({ focus: () => asked.push(q) }) });
      p.ctx.document.activeElement = had;
      p.run('D.qa = [{ q: "Now?", a: "Yes.", refs: [] }]; render()');
      assert.match(p.head(), lang === "ko" ? /전체 9쪽 중 8쪽/ : /Page 8 of 9/);
      assert.equal(asked.at(-1), back);
    }
  });

  t("a chapter counts as read once the reader goes on from it, and not for being opened, passed by or left backwards", async () => {
    const p = await at({ hash: "#s3" }), meter = () => p.parts.reviewDock.innerHTML.match(lang === "ko" ? /해설 (\d\/\d)장/ : /Guide (\d\/\d) read/)?.[1], done = () => [...p.head().matchAll(/data-to="(\w+)" class="rd"/g)].map(m => m[1]);
    for (const step of [() => p.key("ArrowRight"), () => p.press({ to: "c2" }), () => p.key("ArrowLeft"), () => p.press({ to: "files" }), () => p.key("ArrowLeft")]) { step(); assert.equal(meter(), "0/2", p.now()); }
    assert.deepEqual([p.now(), done()], ["c2", ["s3"]]);
    assert.doesNotMatch(p.html(), /data-read=/, "the button at the foot stands in for the one of the long page");
    p.press({ go: "1" });
    assert.deepEqual([meter(), p.now(), JSON.parse(p.stored[READ]).includes(1)], ["1/2", "files", true]);
    p.key("ArrowLeft");
    p.press({ read: "1" });
    assert.deepEqual([meter(), p.now()], ["0/2", "c2"], "and can be taken back");
  });

  t("what is said above all else stands on every page", async () => {
    const MARK = { en: [/This is an earlier round/, /The code changed after the walkthrough was approved/, /A new worker started the item again/, /PR #7 .*Closed/], ko: [/이전 회차입니다/, /워크스루가 승인된 뒤 코드가 바뀌었습니다/, /교체된 작업자의 회차입니다/, /PR #7.*닫/] }[lang];
    const cases = [{ it: { walkthrough: "N1-w3" } }, { round: { ...FULL, afterApproval: true } }, { it: { walkthrough: "N1-w9", branch: "other" } }, { it: { walkApproved: "N1-w2" }, live: { prs: { N1: { pr: 7, state: "CLOSED" } } } }];
    cases[2].it.walkthrough = undefined;
    for (const [k, o] of cases.entries()) {
      const p = await at(o);
      for (const key of KEYS) { p.press({ to: key }); assert.equal(p.now(), key); assert.match(texts(p.html().replaceAll('"pgn"', '"note"')).filter(x => !x.off).map(x => x.text).join(" "), MARK[k], `${key}, case ${k}`); }
    }
    const held = await at({ it: { hold: "Wait for the vendor" } });
    for (const key of KEYS) { held.press({ to: key }); assert.match(held.parts.reviewDock.innerHTML, /Wait for the vendor/, key); }
  });

  t("the bar of answers is the same on each page as on the long one, and so is what each answer sends", async () => {
    const all = async (p, key) => {
      if (key) { p.press({ to: key }); assert.equal(p.now(), key); }
      const stood = p.parts.reviewDock.innerHTML; p.run("updateDock()"); // as it stands after the turn, and as the next reading draws it there
      assert.equal(p.parts.reviewDock.innerHTML, stood, key);
      const bar = p.parts.reviewDock.innerHTML, from = p.posts.length;
      for (const a of ["ask", "change", "proceed", "merge"]) assert.ok(bar.includes(`<button data-review="${a}">`), `${a} on ${key}`);
      for (const review of ["ask", "change", "proceed", "merge"]) { p.press({ review }); const field = p.parts.composer.querySelector("textarea"); if (field) field.value = "In my words"; await p.parts.composer.querySelector("form").onsubmit({ preventDefault() {} }); await p.settle(); p.run("sentFor = undefined; updateDock()"); }
      return [bar, p.posts.slice(from).map(x => x.body).filter(b => b.action !== "read")];
    };
    const long = await all(await at({ form: "long" })), p = await at();
    assert.deepEqual(long[1].map(b => b.action || b.kind), ["ask", "change", "proceed", "merge"]);
    assert.deepEqual(p.marks(), KEYS);
    for (const key of KEYS) assert.deepEqual(await all(p, key), long, key);
  });
}
