"use strict";
// fold-sections: a section of the dashboard folds from its stub to one line that sums it up, and the stub of the to-dos lists them. It builds on
// view-settings: the panel holds the row that folds and unfolds all of them. A stand-in window has no layout, so what stands here is what the page
// draws, what its sheet says of the columns, what a press does to it and what an answer sends; the heights, the scrolling, the edges the chips and the names on the stubs
// stand on, each frame of a fold and an unfold, and the four views were checked in a browser from 1440 down to 360px, and
// an unfolded page there against the page without the experiment, box by box: without the marks and the list on the stubs every box stood where it did.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { draw, cssRules, hidesAnswer, ASKS, controls, answers, DASHBOARD } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "fold-sections", EVERY = "vera-folds", KEY = "vera-folds-/dashboard.html", ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const FIRST = /<script id="vw-first">([\s\S]*?)<\/script>/, PANEL = /<div id="vw" role="dialog" tabindex="-1" hidden><\/div>\n<script>([\s\S]*?)<\/script>/, SHEET = /<style>\n\/\* Folding a section from its stub[\s\S]*?<\/style>/;
const VIEWS = ["s", "m", "r", "l"], ALL = ["ask", "status", "agents", "flow", "check", "decision", "log"], REST = ALL.slice(1);
const WORDS = {
  ko: { names: ["할 일", "작업 현황", "에이전트", "개발 흐름", "PR별 체크포인트", "지금까지 정한 것", "기록"], fold: "접기", unfold: "펼치기", none: "할 일 없음", list: "할 일 바로가기", to: id => `${id} 할 일로 이동`, kinds: ["결정", "병합 승인"], sent: "답 보냄", row: "구역", open: "모두 펼침", shut: "모두 접음",
    lines: ["내 차례 2 Q1 N3", "구현 단계 1 N1 병합 준비됨 1 N3 병합됨 1 N2", "작업 중 0 대기 1 HUB 작업 중", "내 차례 1 N3 First 1/2 Second 0/1", "N1 2/8 N2 8/8 N3 7/8", "결정 2 최근 · Mine", "전체 기록 2 10:25 Merged N2"] },
  en: { names: ["To do", "Work status", "Agents", "Work flow", "Steps per PR", "Decided so far", "Log"], fold: "Fold", unfold: "Unfold", none: "No to-do", list: "Jump to a to-do", to: id => `Go to to-do ${id}`, kinds: ["Decision", "Merge"], sent: "Answer sent", row: "Sections", open: "Unfold all", shut: "Fold all",
    lines: ["Your turn 2 Q1 N3", "Implementation 1 N1 Ready to merge 1 N3 Merged 1 N2", "Working 0 Waiting 1 HUB working", "Your turn 1 N3 First 1/2 Second 0/1", "N1 2/8 N2 8/8 N3 7/8", "Decided 2 Latest · Mine", "All entries 2 10:25 Merged N2"] } };
const item = (id, status, phases, more) => ({ id, title: `Title ${id}`, status, phases, base: "main", ...more });
const lanes = [{ name: "First", countsAsPr: true, items: [item("N1", "active", 2), item("N2", "merged", 8, { pr: 2 })] }, { name: "Second", countsAsPr: true, items: [item("N3", "ready", 7, { pr: 3, head: "abc1234" })] }];
const question = (id, text = "Which one?") => ({ id, status: "open", text, options: ["This", "That"], recommend: "This" });
const STATE = { lanes, workers: [{ item: "N1", tone: "active", state: "Writing" }], log: ["10:25 · Merged N2", "10:20 · Began"], decisions: [{ id: "D1", status: "answered", by: "hub", text: "Hub's", answer: "Yes" }, question("Q1"), { id: "D2", status: "answered", text: "Mine", answer: "No" }] };
const LIVE = { hubSession: { state: "working", since: new Date().toISOString() } };
const words = html => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

// The page as it stands with these sections folded, its head's script run before the drawing as in a browser. wait(ms): its clock moves on, by default past the moment in which a
// section that was just folded or unfolded takes no press. fire: an event for the listeners in their order, those of the capture phase first; whether one stopped it. It is made at the time of the clock, or at the given one.
async function open(file, { lang = "en", folds, state = {}, live = {}, view = "m", motion = "high", hash = "", at = "/dashboard.html", ...more } = {}) {
  const p = await draw(file, { state: { lang, ...STATE, ...state }, live: { ...LIVE, ...live }, stored: { "vera-view": JSON.stringify({ view, motion }), ...(folds && { [KEY]: JSON.stringify(folds) }) }, ...more });
  Object.assign(p.ctx.location, { hash, pathname: at });
  Object.assign(p.ctx.document.documentElement, { dataset: {}, clientWidth: 1280, scrollHeight: 5000 });
  let clock = 5000;
  Object.assign(p.ctx, { scrollX: 0, scrollY: 0, performance: { now: () => clock } });
  Object.assign(p.app, { children: [], style: { setProperty() {} } });
  p.run(read(file).match(FIRST)[1]);
  p.run("render()");
  const secs = () => p.html().split(/(?=<section class="sec)/).slice(1).map(html => ({ html, name: html.match(/data-fold="(\w+)"/)?.[1], folded: /^<section class="sec folded"/.test(html), line: (l => l && words(l[1]))(html.match(/<div class="fd-l">([\s\S]*?)<\/section>/)) }));
  const fire = (type, target, more) => {
    let stopped = false;
    for (const l of [true, false].flatMap(c => p.listeners.filter(l => l.type === type && l.capture === c))) if (!stopped) l.fn({ target, timeStamp: clock, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation: () => { stopped = true; }, ...more });
    return stopped;
  };
  const press = near => fire("click", typeof near.closest === "function" ? near : { closest: q => near[q] || null });
  return { ...p, press, wait: (ms = 1000) => { clock += ms; }, fire, root: p.ctx.document.documentElement.dataset, secs, sec: name => secs().find(s => s.name === name), kept: () => JSON.parse(p.stored[`vera-folds-${at}`] ?? null) };
}
// One section as an element: its stub with its button and mark, what it holds, and its line, 84px high beside the stub and 60px by itself, as it is on the way. `ran`: the movements it was told to make, those of the stub apart.
function element(p, name, folded, top = 300) {
  const ran = [], stubRan = [], cls = new Set(folded ? ["sec", "folded"] : ["sec"]), box = (height, ran) => { const own = []; return { offsetHeight: height, getAnimations: () => own, animate: (frames, { duration, fill }) => { const run = { frames, time: `${duration} ${fill}`, cancel: () => { run.stopped = true; } }; ran.push(run); own.push(run); return run; } }; };
  const body = Object.defineProperty(box(900, ran), "offsetHeight", { get: () => cls.has("folded") && !cls.has("folding") ? 0 : 900 }), rail = box(900, stubRan), attrs = { "aria-expanded": String(!folded) }, tip = { dataset: {} };
  const line = html => Object.assign(Object.defineProperty(box(60, ran), "offsetHeight", { get: () => cls.has("folding") ? 60 : 84 }), { html, remove: () => { sec.line = null; }, closest: q => q.split(", ").includes(".fd-l") ? sec.line : q === ".sec" ? sec : null });
  const sec = { ran, stubRan, body, tip, cls, line: null, scrolled: 0, getBoundingClientRect: () => ({ top }), scrollIntoView: () => { sec.scrolled++; }, insertAdjacentHTML: (where, html) => { assert.equal(where, "beforeend"); sec.line = line(html); }, get lastElementChild() { return sec.line; },
    classList: { contains: c => cls.has(c), toggle: (c, on) => { on ? cls.add(c) : cls.delete(c); }, remove: c => cls.delete(c) }, querySelector: q => ({ ".sec-b": body, ".rail-h": rail, ".fd-l": sec.line, ".fd-m": tip, "button[data-fold]": b })[q] };
  if (folded) sec.line = line("");
  const b = { dataset: { fold: name }, sec, focused: 0, closest: q => q.split(", ").includes("button[data-fold]") ? b : q === ".sec" ? sec : null, getAttribute: k => attrs[k], setAttribute: (k, v) => { attrs[k] = v; }, focus: () => { b.focused++; } };
  const others = p.app.querySelector;
  p.app.querySelector = q => q === `button[data-fold="${name}"]` ? b : others(q);
  return b;
}
// The list on the stub of the to-dos as elements: chips of 24px every 27px in a strip 100px high, and to-dos of 390px every 400px of the page. y: how far the page is scrolled.
function strip(p, n) {
  let y = 0, top = 0;
  const went = [], first = Array.from({ length: n }, (_, k) => ({ focus: o => { went.push(["focus", k, o.preventScroll]); } }));
  const rows = first.map((e, k) => ({ dataset: {}, getBoundingClientRect: () => ({ top: 300 + 400 * k - y, bottom: 690 + 400 * k - y, height: 390 }), querySelector: q => q === ".q" ? { textContent: `Question ${k + 1}` } : e, scrollIntoView: o => { went.push([k, o.block, o.behavior]); y = 300 + 400 * k - 72; } }));
  const nav = { over: false, clientHeight: 100, scrollHeight: 27 * n, dataset: {}, matches: q => q === ":hover" && nav.over, classList: { contains: c => c === "td-nav" }, get scrollTop() { return top; }, set scrollTop(v) { top = Math.min(Math.max(v, 0), Math.max(nav.scrollHeight - nav.clientHeight, 0)); } };
  const chips = rows.map((_, k) => { const on = new Set(), e = { dataset: { to: String(k) }, textContent: `Q${k + 1}`, parentElement: nav, offsetTop: 27 * k, offsetHeight: 24, keyed: false, matches: q => q === ":focus-visible" && e.keyed, hasAttribute: a => on.has(a), setAttribute: a => on.add(a), removeAttribute: a => on.delete(a), closest: q => q === "button[data-to]" ? e : null }; return e; });
  p.app.querySelectorAll = q => q === ".td-nav button" ? chips : q.startsWith("ol.todo > li") ? rows : [];
  const lit = () => chips.map(b => b.hasAttribute("aria-current")).indexOf(true);
  return { went, first, rows, nav, chips, lit, scroll: to => { y = to; p.run("litTodo()"); return lit(); }, anew: () => { top = 0; for (const b of chips) b.removeAttribute("aria-current"); } };
}
// The panel of the display settings, opened, as its buttons read from its own markup. choose(v): a press on the button of that value, or on the reset for "".
function panel(p, html) {
  const doc = p.ctx.document, on = {};
  let drawn = "", inside = [];
  const button = ([, attrs, text]) => { const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, k, v = ""]) => [k, v])), b = { text: words(text), a, hidden: false, disabled: false, dataset: { ...("data-k" in a ? { k: a["data-k"], v: a["data-v"] } : { first: "" }) }, setAttribute: (k, v) => { a[k] = v; }, focus: () => { doc.activeElement = b; }, closest: q => q === "button" || (q === "[data-k]" && "data-k" in a) ? b : null }; return b; };
  const line = { textContent: "" }, pop = { hidden: true, offsetWidth: 328, style: {}, setAttribute() {}, addEventListener: (type, fn) => { on[type] = fn; }, contains: e => inside.includes(e), get innerHTML() { return drawn; }, set innerHTML(v) { drawn = v; inside = [...v.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(button); },
    querySelectorAll: q => q === "button" ? inside : inside.filter(b => b.dataset.k), querySelector: q => q === "p" ? line : q === "[data-first]" ? inside[0] : inside.find(b => q === `[data-k="${b.dataset.k}"][aria-pressed="${b.a["aria-pressed"]}"]`) };
  doc.getElementById = k => k === "app" ? p.app : pop;
  p.app.querySelector = q => q === "#vw-b" ? { getBoundingClientRect: () => ({ bottom: 40, right: 1200 }), setAttribute() {}, focus() {} } : null;
  p.ctx.MutationObserver = class { observe() {} };
  p.ctx.matchMedia = () => ({ matches: false, addEventListener() {} });
  p.run("VIEW.less.addEventListener = () => {}");
  p.run(html.match(PANEL)[1]);
  const show = () => p.listener("click", "pop.hidden")({ target: { closest: () => ({}) } });
  show();
  return { on, line, inside, drawn, show, reset: () => !inside[0].hidden, choose: v => on.click({ target: inside.find(b => (b.dataset.v || "") === v) }) };
}
// The dashboard of a hub at this address, over a storage that others share, with its panel and with its sections as elements. shown(): the folded ones; writes: what it kept.
async function hub(file, stored, at, o) {
  const p = await open(file, { stored, at, ...o }), set = panel(p, read(file)), secs = Object.fromEntries(ALL.map(k => [k, element(p, k, p.root.folded.split(" ").includes(k))])), writes = [], keep = p.ctx.localStorage.setItem;
  p.ctx.localStorage.setItem = (...a) => { writes.push(a[0]); keep(...a); };
  p.ctx.history = { replaceState: () => { p.ctx.location.hash = ""; } };
  return { ...p, ...set, writes, secs, shown: () => ALL.filter(k => secs[k].sec.cls.has("folded")).join(" "), stub: name => { p.wait(); p.press({ closest: q => secs[name].closest(q) }); } };
}
// What a to-do holds that can be pressed or written in, read from its markup, and the first of them a selector of the page finds: `button.opt, textarea`, `button:not([data-hub], [data-worker])`.
const heldIn = li => [...li.matchAll(/<(button|textarea|input|a)\b([^>]*)>/g)].map(([tag, name, attrs]) => ({ tag, name, attrs }));
const firstOf = (held, sel) => held.find(e => sel.split(/, (?![^(]*\))/).some(one => {
  const [, name, cls, attr, not = ""] = one.match(/^(\w+)(?:\.(\w+))?(?:\[([\w-]+)\])?(?::not\((.*)\))?$/), has = a => new RegExp(` ${a}(?:="|(?=[ >])|$)`).test(e.attrs);
  return e.name === name && (!cls || new RegExp(`class="(?:[^"]* )?${cls}[ "]`).test(e.attrs)) && (!attr || has(attr)) && !(not && not.split(", ").some(a => has(a.slice(1, -1))));
})) || null;

test("Stable's page has none of it before a promotion", () => {
  const html = read(DASHBOARD);
  for (const mark of ["vera-folds", "data-fold=", "fd-b", "fd-l", "td-nav", "data-to="]) assert.equal(html.includes(mark), stableHas(NAME), mark);
});

whileExperiment(NAME, "the experiment changes the dashboard alone, in the preview alone, and stands on view-settings", () => {
  assert.deepEqual([...read("tools/canary", `${NAME}.patch`).matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map(m => m.slice(1)), [[DASHBOARD, DASHBOARD]]);
  assert.match(read("canary/README.md"), /^`fold-sections` /m, "the preview's guide says what it does");
  const { features } = require("../tools/canary/profile.json");
  if (features.includes("view-settings")) assert.ok(features.indexOf("view-settings") < features.indexOf(NAME), "its patch is made on the page of view-settings");
});

for (const { name, root } of copies(NAME)) {
  const file = root + DASHBOARD, html = read(file), sheet = html.match(SHEET)[0];

  test(`${name}: which sections are folded stands on <html> before anything is drawn, and a list that is missing or broken folds none`, () => {
    const of = (stored, { hash = "", throws = false, pathname = "/dashboard.html", every } = {}) => {
      const root = { dataset: {} }, ctx = { document: { documentElement: root }, location: { pathname, hash }, matchMedia: () => ({ matches: false }), localStorage: { getItem: k => { if (throws) throw Error("no storage here"); return { [KEY]: stored, [EVERY]: every }[k] ?? null; } } };
      vm.createContext(ctx); vm.runInContext(html.match(FIRST)[1], ctx);
      return root.dataset.folded || "";
    };
    assert.equal(of(), "", "nothing kept: all are unfolded");
    assert.equal(of('["log","status"]'), "status log");
    for (const broken of ["", "{", "null", "7", '"status"', "{}", '{"status":true}', '[["status"],7,null]']) assert.equal(of(broken), "", broken);
    assert.equal(of('["nope","log"]'), "log", "a name that is none is left out");
    assert.equal(of(undefined, { throws: true }), "", "a browser that keeps nothing");
    assert.equal(of('["flow","log"]', { hash: "#i-N1" }), "log", "a page opened by a link to a card shows the work flow");
    assert.equal(of('["log"]', { pathname: "/other/dashboard.html" }), "", "another hub's page, opened as a file from the same storage");
    // "Fold all" and "Unfold all" are kept once for all hubs. A hub's own list holds beside them while it names the last of the two; a bare list, as an older page kept it, is from before the first.
    const shut = '{"all":"shut","at":5}', open = '{"all":"open","at":5}', own = at => `{"at":${at},"folded":["ask","log"]}`;
    for (const pathname of ["/dashboard.html", "/new/dashboard.html"]) assert.deepEqual([of(undefined, { every: shut, pathname }), of(undefined, { every: open, pathname })], [REST.join(" "), ""], `${pathname}: all but the to-dos, in every hub`);
    assert.deepEqual([of(own(0)), of(own(5), { every: open }), of(own(5), { every: shut })], ["ask log", "ask log", "ask log"], "folded in this hub since");
    for (const before of [own(4), own(0), own(6), '["ask","log"]']) assert.deepEqual([of(before, { every: shut }), of(before, { every: open })], [REST.join(" "), ""], `${before}: ended by the last "all"`);
    for (const every of ["", "{", "null", "7", "[]", '{"all":"shut"}', '{"all":"shut","at":"5"}', '{"all":"shut","at":1e300}']) assert.deepEqual([of(undefined, { every }), of(own(0), { every })], ["", "ask log"], `${every}: as if none was ever chosen`);
    for (const broken of ["{", "7", '{"at":5}']) assert.equal(of(broken, { every: shut }), REST.join(" "), `${broken}: what holds for every hub`);
  });

  test(`${name}: "Fold all" and "Unfold all" hold for every hub, open or opened later, and end what a hub folded by itself, which else stays with it`, async () => {
    for (const how of ["focus", "pageshow", "visibilitychange"]) {
      const stored = {}, [a, b, away] = await Promise.all(["/a", "/b", "/c"].map(at => hub(file, stored, at))), tell = () => { a.tell("storage"); b.tell("storage"); away.tell(how); }, all = () => [a, b, away].map(p => p.shown()), later = async at => (await open(file, { stored, at })).root.folded;
      a.stub("log"); b.stub("status"); tell();
      assert.deepEqual([all(), await later("/b"), await later("/d")], [["log", "status", ""], "status", ""], "a section folded from its stub stays with its hub");
      b.stub("ask"); a.choose("shut"); tell();
      const folded = REST.join(" ");
      assert.deepEqual([all(), await later("/b"), await later("/d")], [[folded, folded, folded], folded, folded], `${how}: every section but the to-dos, which are open everywhere`);
      b.stub("flow"); tell();
      const but = REST.filter(k => k !== "flow").join(" ");
      assert.deepEqual([all(), await later("/b"), await later("/d")], [[folded, but, folded], but, folded], "nor does one unfolded from its stub reach another hub");
      a.choose("shut"); tell();
      assert.deepEqual([all(), await later("/b")], [[folded, folded, folded], folded], "the same choice once more is a new one");
      b.choose("open"); tell();
      assert.deepEqual([all(), await later("/a")], [["", "", ""], ""]);
      a.choose("shut"); b.stub("log"); b.choose(""); tell();
      assert.deepEqual([all(), await later("/d"), away.inside.at(-2).a["aria-pressed"], away.inside[0].hidden], [["", "", ""], "", "true", true], "and the reset unfolds them in every hub");
      assert.ok(away.secs.log.sec.ran.length === 0 && a.secs.ask.sec.ran.length === 0, "nothing moves for a press made in another tab");
    }
    const stored = {}, a = await hub(file, stored, "/a"), b = await hub(file, stored, "/b");
    a.choose("shut"); b.tell("storage"); for (const k of REST) b.stub(k);
    b.show(); assert.deepEqual([b.shown(), b.reset()], ["", true], "unfolded one by one in this hub, the others are still folded: there is something to put back");
    b.choose(""); a.tell("storage"); assert.deepEqual([a.shown(), b.reset()], ["", false]);
  });

  test(`${name}: what an older page kept for its hub holds until the next "all", and none of it makes a later one fail`, async () => {
    const list = JSON.stringify(REST), stored = { "vera-folds-/a": list, "vera-folds-/b": '["ask","log"]' }, a = await hub(file, stored, "/a"), b = await hub(file, stored, "/b"), c = await hub(file, stored, "/c");
    assert.deepEqual([a.shown(), b.shown(), c.shown(), stored["vera-folds-/a"]], [REST.join(" "), "ask log", "", list], "each hub as it was left, and nothing is written for it");
    b.stub("ask"); b.tell("focus");
    assert.deepEqual([b.shown(), b.kept(), (await hub(file, stored, "/b")).shown()], ["log", { at: 0, folded: ["log"] }, "log"]);
    c.choose("open"); for (const p of [a, b]) p.tell("storage");
    assert.deepEqual([a.shown(), b.shown(), (await hub(file, stored, "/a")).shown()], ["", "", ""], "the old list is still there and counts no more");
    c.choose("shut"); a.tell("storage"); assert.equal(a.shown(), REST.join(" "));
  });

  test(`${name}: a page that takes over what another tab chose writes nothing, and one whose browser keeps nothing goes on with what it shows`, async () => {
    const stored = {}, a = await hub(file, stored, "/a"), b = await hub(file, stored, "/b");
    a.choose("shut"); a.choose("s"); a.stub("log"); a.choose("off");
    for (const how of ["storage", "storage", "focus", "visibilitychange", "pageshow"]) b.tell(how);
    assert.deepEqual([b.writes, b.shown(), b.root.view, b.root.motion], [[], REST.join(" "), "s", "off"]);
    stored[EVERY] = "{"; b.tell("storage"); assert.equal(b.shown(), REST.join(" "), "broken by another page");
    for (const refuse of [{ getItem() { throw Error("no storage here"); }, setItem() { throw Error("no storage here"); } }, { getItem: () => null, setItem() { throw Error("full"); } }]) {
      const p = await open(file), { choose } = panel(p, html);
      p.ctx.localStorage = refuse;
      for (const [v, folded] of [["shut", REST.join(" ")], ["open", ""], ["shut", REST.join(" ")]]) { choose(v); p.tell("focus"); assert.equal(p.root.folded, folded, v); }
    }
  });

  test(`${name}: a page that a link to a card opened shows the work flow in full until the next "all", which leaves the link behind`, async () => {
    const stored = { "vera-folds-/a": '["flow","log"]' }, a = await hub(file, stored, "/a", { hash: "#i-N1" }), b = await hub(file, stored, "/b");
    a.tell("focus"); assert.equal(a.shown(), "log");
    b.stub("status"); a.tell("storage"); assert.deepEqual([a.shown(), a.ctx.location.hash], ["log", "#i-N1"], "another hub's fold is none of its own");
    b.choose("shut"); a.tell("storage");
    assert.deepEqual([a.shown(), a.ctx.location.hash], [REST.join(" "), ""], "a reload would follow it again");
  });

  test(`${name}: another tab's choice takes nothing from who writes an answer: the words, the focus with its caret, and the place on the screen`, async () => {
    const o = { state: ASKS.state, live: ASKS.live, now: ASKS.clock }, stored = {}, a = await hub(file, stored, "/a", o), b = await hub(file, stored, "/b", o), doc = b.ctx.document, went = [];
    const field = (top, more) => { const e = { dataset: {}, textContent: "", selectionStart: 3, selectionEnd: 4, closest: () => null, matches: q => q.includes("textarea"), focus: () => { doc.activeElement = e; }, setSelectionRange: (...at) => went.push(["caret", ...at]), getBoundingClientRect: () => ({ top, bottom: top + 60, height: 60 }), ...more }; return e; };
    const had = field(300), anew = field(520), rows = [[-900, 1000], [100, 400]];
    b.run('DRAFT[ACTS[0].key] = "Half written"; lastInput = Date.now()');
    b.app.contains = e => e === had || e === anew;
    b.app.querySelectorAll = q => q.includes("form.say textarea,") ? [anew] : q === ".sec, ol.todo > li" ? rows.map(([top, height]) => ({ getBoundingClientRect: () => ({ top, bottom: top + height, height }) })) : [];
    b.ctx.scrollBy = ({ top, behavior }) => went.push([top, behavior]);
    doc.activeElement = had;
    const drawn = b.html();
    a.choose("shut"); a.choose("mid"); b.tell("storage");
    assert.deepEqual([b.html() === drawn, doc.activeElement === had, b.shown(), went], [true, true, REST.join(" "), []], "a fold and how much moves redraw nothing, so the field is the same one");
    b.run("booted = true"); b.ctx.slid = 0; b.run("seen = () => { slid++; return null; }");
    a.choose("s"); b.tell("storage");
    assert.equal(b.ctx.slid, 0, "nothing slides to its new place, which would also be measured on its way");
    assert.ok(b.html() !== drawn && b.sec("ask").html.includes(">Half written</textarea>"));
    assert.deepEqual([doc.activeElement === anew, b.run("typing()"), went], [true, true, [["caret", 3, 4], [220, "instant"]]], "drawn in the new view, the field stands where it stood");
    // A button in a heading that sticks under the bar stands where the bar is: the lane it belongs to is what stays.
    const lane = top => ({ getBoundingClientRect: () => ({ top, bottom: top + 400, height: 400 }) }), sticky = (own, at) => field(at, { matches: () => false, closest: q => q.includes(".lane-t") ? { parentElement: own } : null }), was = sticky(lane(230), 240), then = sticky(lane(-66), 71), before = b.app.contains;
    b.app.contains = e => e === was || e === then; doc.activeElement = was; went.length = 0;
    b.run("render = (was => still => { was(still); if (swap) document.activeElement = swap; })(render)"); b.ctx.swap = then;
    a.choose("m"); b.tell("storage");
    assert.deepEqual(went, [[-296, "instant"]], "by what the lane moved, not by the 169px of its button");
    b.ctx.swap = null; b.app.contains = before; a.choose("s"); b.tell("storage");
    // Without a field in use it is what stands under the bar.
    doc.activeElement = null; went.length = 0;
    const see = b.app.querySelectorAll;
    for (const [view, to, by, what] of [["r", [-700, 1000], 200, "at the same height"], ["l", [-1100, 84], -1172, "one that is short by then comes under the bar"]]) {
      let looks = 0;
      rows[0] = [-900, 1000]; b.app.querySelectorAll = q => { if (q === ".sec, ol.todo > li" && looks++) rows[0] = to; return see(q); };
      a.choose(view); b.tell("storage");
      assert.deepEqual(went.splice(0), [[by, "instant"]], what);
    }
    // The bar is as high as the text size makes it: 122px at 200%, so a row comes to stand 8px under that, and the one that reaches just under it is the one in view.
    const plain = b.app.querySelector, tall = q => q === ".mini" ? { offsetHeight: 122 } : plain(q), list = q => q === ".mini" ? { offsetHeight: 150 } : q === ".mini > .unfold" ? { offsetHeight: 86 } : plain(q); // list: the documents stand open in the bar, which covers the page no deeper once it is hidden
    for (const [high, from, to, by] of [[tall, [-900, 1050], [-1100, 84], -1230], [plain, [-900, 1000], [-1100, 84], -1172], [tall, [-900, 1025], [-1100, 84], undefined], [list, [-900, 1000], [-1100, 84], -1172]]) {
      let looks = 0;
      rows[0] = from; rows[1] = [1200, 400]; b.app.querySelector = high; b.app.querySelectorAll = q => { if (q === ".sec, ol.todo > li" && looks++) rows[0] = to; return see(q); };
      a.choose(b.root.view === "l" ? "r" : "l"); b.tell("storage");
      assert.deepEqual(went.splice(0), by === undefined ? [] : [[by, "instant"]], String(by));
    }
    b.app.querySelector = plain;
    // So it is where the new view draws nothing for what had the focus, as a link in a card at a glance.
    const link = field(300, { matches: () => false });
    let looks = 0;
    b.app.contains = e => e === link; doc.activeElement = link; doc.body = {};
    rows[0] = [-900, 1000]; b.app.querySelectorAll = q => { if (q === ".sec, ol.todo > li" && looks++) rows[0] = [-1300, 1000]; return see(q); };
    b.run("render = (was => still => { was(still); document.activeElement = document.body; })(render)");
    a.choose("s"); b.tell("storage");
    assert.deepEqual(went, [[-400, "instant"]], "the section under the bar stands where it stood");
  });

  test(`${name}: what another tab's view or folds moved under the pointer takes no press for that moment`, async () => {
    const stored = {}, a = await hub(file, stored, "/a"), b = await hub(file, stored, "/b"), press = () => b.fire("click", { closest: q => q === ".sec" ? b.secs.ask.sec : null }, { detail: 1 });
    a.choose("mid"); b.tell("focus"); assert.equal(press(), false, "nothing moved");
    a.choose("l"); b.tell("focus"); assert.deepEqual([press(), (b.wait(799), press()), (b.wait(1), press())], [true, true, false], "the press that brought the window to the front would answer what had just come there");
    a.choose("shut"); b.tell("focus"); assert.deepEqual([press(), (b.wait(), press())], [true, false], "so it would where the page got short, and the to-dos came into the window");
  });

  test(`${name}: what is folded or unfolded is kept beside what another tab folded since, and a kept list that broke is written anew`, async () => {
    const p = await open(file, { folds: ["log"], calm: true }), b = element(p, "status", false), press = () => { p.wait(); p.press({ closest: q => b.closest(q) }); }, kept = () => p.kept().folded;
    p.stored[KEY] = '{"at":0,"folded":["check"]}'; // another tab unfolded the log, and folded the checkpoints
    press();
    assert.deepEqual([kept(), p.root.folded], [["status", "check"], "status check"], "the choices of both tabs are kept, and this page shows both, though no event told it");
    press();
    assert.deepEqual([kept(), p.root.folded], [["check"], "check"]);
    for (const broken of ["{", "null", "7", '{"status":true}']) { p.stored[KEY] = broken; press(); assert.deepEqual(kept(), p.root.folded.split(" "), `${broken}: what this page knows is kept`); press(); }
    p.stored[KEY] = '["nope","flow"]';
    press();
    assert.deepEqual(kept(), ["status", "flow"], "a name that is none goes");
    // A page that was opened by a link to a card shows the work flow, which stays folded for the next one.
    const linked = await open(file, { folds: ["flow", "log"], hash: "#i-N1", calm: true }), c = element(linked, "log", true);
    assert.equal(linked.root.folded, "log");
    linked.press({ closest: q => c.closest(q) });
    assert.deepEqual([linked.kept().folded, linked.root.folded], [["flow"], ""]);
  });

  for (const lang of ["ko", "en"]) test(`${name}: each stub is a button that says its section and whether it is open, and a folded section says the rest in the line beside it (${lang})`, async () => {
    const w = WORDS[lang], p = await open(file, { lang });
    assert.deepEqual(p.secs().map(s => [s.name, s.folded, s.line]), ALL.map(k => [k, false, null]), "all of them unfolded at first");
    for (const { html } of p.secs()) {
      const [, label] = html.match(/^<section class="sec"[^>]* aria-label="([^"]*)">/), stub = html.match(/<div class="rail-h">([\s\S]*?)<\/div><div class="sec-b">/)[1];
      assert.ok(stub.startsWith(`<i></i><i></i><button type="button" class="fd-b" data-fold="${html.match(/data-fold="(\w+)"/)[1]}" aria-expanded="true" aria-label="${label}"></button>`), label);
      assert.ok(stub.includes(`<i class="fd-m" data-tip="${w.fold}" aria-hidden="true"></i>`), "the mark says what the press does");
    }
    const q = await open(file, { lang, folds: ALL });
    assert.deepEqual(q.secs().map(s => s.line), w.lines, "the line does not say the name again");
    assert.deepEqual(q.secs().map(s => s.html.match(/<h2>[\s\S]*?<\/svg>([^<]+)/)[1]), w.names, "the stub does");
    for (const { html, folded } of q.secs()) {
      assert.ok(folded && html.includes('aria-expanded="false"') && html.includes(`data-tip="${w.unfold}"`));
      assert.ok(html.includes('<div class="sec-b">'), "what it holds stays in the page");
    }
    assert.match(q.sec("ask").html, /<\/svg>[^<]+<b>2<\/b><\/h2>/, "the stub of the to-dos keeps their number");
    const idle = await open(file, { lang, folds: ["ask"], state: { decisions: [], lanes: [lanes[0]] } });
    assert.equal(idle.sec("ask").line, w.none);
  });

  test(`${name}: what waits for the developer is red in the line of a folded section, an answer that is out is not, and what does not fit is counted`, async () => {
    const chips = (p, k) => [...p.sec(k).html.match(/<div class="fd-l">([\s\S]*)<\/section>/)[1].matchAll(/<span class="fd-c ?([\w]*)">([\s\S]*?)<\/span>(?=<span class="fd-|<\/div>)/g)].map(m => [m[1], words(m[2])]);
    const out = { answers: [{ kind: "decision", ref: "Q1", option: "This", at: new Date().toISOString() }] };
    const p = await open(file, { folds: ALL, live: out });
    assert.deepEqual(chips(p, "ask"), [["you", "Your turn 1 N3"], ["done", "Answer sent 1"]]);
    assert.deepEqual(chips(p, "status").map(c => c[0]), ["", "you", ""]);
    assert.deepEqual(chips(p, "flow")[0], ["you", "Your turn 1 N3"]);
    // A blocked item waits for the developer too: among the stages, and in the work flow in the order of its lanes.
    const stuck = await open(file, { folds: ALL, state: { lanes: [{ ...lanes[0], items: [item("N0", "blocked", 2, { ext: "No key" }), ...lanes[0].items] }, lanes[1]] } });
    assert.deepEqual([chips(stuck, "status").filter(c => c[0] === "you"), chips(stuck, "flow")[0]], [[["you", "Ready to merge 1 N3"], ["you", "Blocked 1 N0"]], ["you", "Your turn 2 N0 N3"]]);
    // An approval sent from the walkthrough page is out as well, and its item waits for the hub.
    const walked = await open(file, { folds: ALL, state: { decisions: [], lanes: [{ ...lanes[0], items: [item("N1", "walk", 4, { walkthrough: "N1-w1" }), item("N4", "walk", 4, { walkthrough: "N4-w1" })] }] }, live: { walkReady: ["N1", "N4"], walkAsked: { N1: { round: "N1-w1" } } } });
    assert.deepEqual([chips(walked, "ask"), chips(walked, "flow")[0]], [[["you", "Your turn 1 N4"], ["done", "Answer sent 1"]], ["you", "Your turn 1 N4"]]);
    assert.match(walked.sec("ask").html, /<button type="button" class="tn-go done" data-to="0" aria-label="Go to to-do N1, [^"]*, Answer sent">/);
    // What the hub asks in `ask` alone, with no to-do of its own beside it, and a worker the developer has to look at.
    const alone = await open(file, { folds: ALL, state: { ask: "Restart the sync", decisions: [], lanes: [lanes[0]] } });
    assert.deepEqual([chips(alone, "ask"), alone.sec("ask").line], [[["you", "Your turn 1"]], "Your turn 1 Restart the sync"]);
    const look = await open(file, { folds: ALL, live: { workers: { N1: { at: new Date().toISOString(), state: "done" } } } });
    assert.deepEqual(chips(look, "agents")[0], ["you", "To check 1"]);
    // Forty items: a dozen of them in the line, the unfinished ones first, and at a glance eight, whose line may stand in the narrower column.
    const many = { lanes: [{ name: "Long", countsAsPr: true, items: [item("M0", "merged", 8), ...Array.from({ length: 39 }, (_, k) => item(`T${k}`, "todo", 0))] }] };
    const large = await open(file, { folds: ALL, state: many }), small = await open(file, { folds: ALL, state: many, view: "s" });
    assert.deepEqual([chips(large, "check").length, chips(large, "check")[0][1], chips(large, "check").at(-1)[1]], [13, "T0 0/8", "+28"]);
    assert.deepEqual([chips(small, "check").length, chips(small, "check").at(-1)[1]], [9, "+32"]);
    assert.deepEqual([chips(large, "status")[0][1], chips(small, "status")[0][1]], ["Waiting 39 T0 T1 +37", "Waiting 39 T0 T1 +37"]);
    // Long ids take two columns, so half as many stand in the line, and in a chip that counts them those that fit, one at least where it is the developer's turn.
    const long = (n, status, letters, more) => ({ lanes: [{ name: "Long", countsAsPr: true, items: Array.from({ length: n }, (_, k) => item(`${"ABCDEFGHIJKLMNOPQRSTUVWXYZ".slice(0, letters - 2)}${10 + k}`, status, 2, more)) }], decisions: [] });
    for (const [letters, n] of [[4, 12], [10, 6], [24, 6]]) { const p = await open(file, { folds: ALL, state: long(14, "todo", letters) }); assert.deepEqual([chips(p, "check").length - 1, chips(p, "check").at(-1)[1]], [n, `+${14 - n}`], `${letters} letters`); }
    const broken = await open(file, { folds: ALL, state: { lanes: [{ ...lanes[0], name: "First\nand more" }] } });
    assert.equal(chips(broken, "flow").at(-1)[1], "First and more 1/2", "a name with a line break in it");
    const turn = await open(file, { folds: ALL, state: long(3, "blocked", 24, { ext: "No key" }) }), two = await open(file, { folds: ALL, state: long(3, "blocked", 10, { ext: "No key" }) });
    assert.equal(chips(turn, "status")[0][1], "Blocked 3", "a stage counts long ids and names none");
    assert.deepEqual([chips(turn, "ask")[0][1], chips(two, "ask")[0][1]], ["Your turn 3 ABCDEFGHIJKLMNOPQRSTUV10 +2", "Your turn 3 ABCDEFGH10 ABCDEFGH11 +1"]);
  });

  test(`${name}: a folded stub keeps its sign, its name and its number as they stand unfolded, and only its foot is shorter`, () => {
    const stub = cssRules(sheet.slice(7, -8)).filter(r => /\.folded/.test(r.selector) && /\.rail-[ht]|h2|\.fd-m|svg/.test(r.selector)), narrow = "@media (max-width: 28.75em) ";
    assert.deepEqual(stub.map(r => `${[...r.at, r.selector].join(" ")} { ${r.body} }`).sort(), [".folded .fd-m::before { top: 5.5px; left: 4px; transform: rotate(-45deg); }", ".sec.folded > .rail-h { padding-bottom: 0; }", ".folded > .rail-h .rail-t { padding-bottom: 0; }",
      ...["::before", "::after", " > i", " h2::after"].map(s => `.sec.folded > .rail-h${s} { display: none; }`), ".sec.folded > .rail-h h2 { padding-bottom: 5px; }", ".sec.folded > .rail-h .fd-m { margin-top: 2px; }", `${narrow}.sec.folded > .rail-h h2 { gap: 6px; font-size: .875rem; }`].sort(), "the narrow stub, where the name runs down it, has it smaller");
  });

  test(`${name}: what the folded lines say stands on one set of columns: a chip has no width of its own, and a sentence has a row of its own under the chips`, async () => {
    const rules = cssRules(sheet.slice(7, -8)), of = s => rules.filter(r => !r.at.length && r.selector === s).map(r => r.body).join(" ");
    assert.match(of(".fd-l > div"), /display: grid; grid-template-columns: repeat\(auto-fill, minmax\(var\(--fd\), 1fr\)\);/);
    assert.match(of(".fd-c"), /display: grid; grid-template-columns: minmax\(0, 1fr\) auto; grid-auto-flow: column;/);
    assert.deepEqual(rules.filter(r => /\.fd-c(?![\w-])[^ ]*$/.test(r.selector) && /(?:^|[; ])(?:(?:min-|max-)?width|flex|justify-self): (?!0)/.test(r.body)).map(r => r.selector), [".fit > .fd-c"], "only while it is measured");
    assert.deepEqual(rules.filter(r => /--fd: /.test(r.body)).map(r => `${r.selector} ${r.body.match(/--fd: ([\w.]+)/)[1]}`), [".fd-l > div 7.75rem", 'html[data-view="s"] .fd-l > div 6.25rem'], "one width in every window, and a narrower one at a glance");
    assert.match(of(".fd-c:has(> small:not([hidden]))"), /^grid-template-columns: minmax\(max-content, 1fr\) minmax\(0, max-content\) auto;$/, "what is short of room is that of the ids, never the name");
    assert.deepEqual([of(".fd-c > small"), of(".fd-c > .fd-p"), of(".fd-c > b")].map(s => s.match(/order: \d/)?.[0]), ["order: 1", "order: 1", "order: 2"], "the number stands last in every chip, and is read out right after the name");
    assert.match(of(".fd-s"), /^grid-column: 1 \/ -1;/);
    // The sentence is the last thing of each line, but for the one that asks something of the developer, which is red and leads it.
    const over = { lanes: [{ ...lanes[0], items: [item("N1", "merged", 8), item("N2", "merged", 8)] }], decisions: [], workers: [] };
    const parts = html => [...html.match(/<div class="fd-l"><div>([\s\S]*)<\/div><\/div><\/section>/)[1].matchAll(/<span class="fd-([cs])( you)?/g)].map(m => m[1] + (m[2] ? "!" : "")).join("");
    for (const lang of ["ko", "en"]) {
      const p = await open(file, { lang, folds: ALL });
      assert.deepEqual(p.secs().map(s => parts(s.html)), ["c!", "cc!c", "ccs", "c!cc", "ccc", "cs", "cs"]);
      assert.equal(parts((await open(file, { lang, folds: ALL, state: over })).sec("agents").html), "s!ccs");
    }
  });

  test(`${name}: a chip that needs more room than a column takes two of them for its own need alone, and one of the work status leaves out its ids first`, async () => {
    const p = await open(file, { folds: ALL });
    // Lines of so many columns of 150px, with chips as wide as their text: [its width, that of its ids, whether these may go].
    const line = (cols, chips) => { const on = new Set(), l = { on, classList: { add: c => on.add(c), remove: c => on.delete(c) }, columns: Array(cols).fill("150px").join(" ") };
      l.chips = chips.map(([wide, ids, spare]) => { const small = ids && { hidden: true, dataset: spare ? { spare: "" } : {}, getBoundingClientRect: () => ({ width: small.hidden ? 0 : on.has("fit") ? ids : 1 }) }, c = { small, style: { gridColumn: "span 2" }, getBoundingClientRect: () => ({ width: on.has("fit") && !c.style.gridColumn ? wide - (small && small.hidden ? ids + 6 : 0) : 150 }), querySelector: q => q === "small" ? small || null : null }; return c; });
      l.querySelectorAll = q => q === ".fd-c" ? l.chips : []; return l; };
    // What each chip got: its columns, and whether its ids show.
    const fit = (...lines) => { p.app.querySelectorAll = q => q === ".fd-l > div" ? lines : []; p.ctx.getComputedStyle = l => ({ gridTemplateColumns: l.columns, columnGap: "8px" }); p.run("fitFolds()"); return lines.map(l => { assert.ok(!l.on.has("fit"), "measured, and let go"); return l.chips.map(c => (c.style.gridColumn ? "2" : "1") + (c.small ? c.small.hidden ? "-" : "+" : "")).join(" "); }); };
    assert.deepEqual(fit(line(7, [[90], [150], [150.2], [151], [900]]), line(1, [[90], [900]])), ["1 1 2 2 2", "1 1"], "never more than two, nor more than there are");
    assert.deepEqual(fit(line(7, [[150.22, 15, true], [150.22, 15]])), ["1- 2+"], "short of a part of a pixel, the page would cut an id");
    assert.deepEqual(fit(line(7, [[308, 60, true], [309, 60, true], [309, 60]]), line(1, [[150, 60, true], [151, 60, true]])), ["2+ 2- 2+", "1+ 1-"], "ids of a stage that two columns do not hold go too, and so where there is one column");
    assert.deepEqual(fit(line(2, [[160, 60], [100, 40]]), line(2, [[160, 60, true], [100, 30, true], [149, 60, true], [300, 60, true]])), ["2+ 1+", "1- 1+ 1+ 2+"], "ids that name what waits stay; those of a stage go before it grows, but where its name alone takes two columns");
    assert.deepEqual(fit(line(2, Array.from({ length: 8 }, (_, k) => [k % 3 ? 120 : 190, k % 3 ? 30 : 90, true]))), ["1- 1+ 1+ 1- 1+ 1+ 1- 1+"], "eight stages stand in four rows of two, however long the ids of some are");
    // Ids that name what waits and that two columns do not hold: fewer of them, the count of the rest with them, and all again where there is room. Here a letter is 10px wide, and the chip 80px without them.
    const named = (cols, ids, of) => { const l = line(cols, [[0, 1]]), [c] = l.chips; Object.assign(c.small, { hidden: false, dataset: { ids: JSON.stringify(ids), of: String(of) }, textContent: "" }); c.getBoundingClientRect = () => ({ width: 80 + 10 * c.small.textContent.length }); return l; };
    const said = l => { fit(l); return l.chips[0].small.textContent; }, wide = named(2, ["AUTH-13", "AUTH-15", "AUTH-20"], 6);
    assert.equal(said(wide), "AUTH-13 AUTH-15 +4", "308px hold two of the three");
    wide.columns = "200px 200px";
    assert.equal(said(wide), "AUTH-13 AUTH-15 AUTH-20 +3", "and wider, all three again");
    assert.deepEqual([said(named(2, ["AUTH-13", "AUTH-15"], 2)), said(named(2, ["CODE-followups-speed-1", "V2"], 3)), said(named(1, ["AUTH-13", "AUTH-15"], 2)), said(named(2, ["CODE-followups-21", "V2"], 3))], ["AUTH-13 AUTH-15", "CODE-followups-speed-1", "AUTH-13", "CODE-followups-21 +2"], "the first one stays whatever its length, and the count beside it goes before it is cut: the number of the chip says it too");
    assert.doesNotMatch(sheet, /\.fd-c[^{}]*\{[^}]*ellipsis/, "an id that is wider still takes a second line");
    assert.match(sheet, /\.fd-c > :is\(span, small\) \{ min-width: 0; overflow-wrap: break-word; \}/);
    const marks = html => [...html.matchAll(/<small( data-spare)?( data-ids="[^"]*" data-of="\d+")?>/g)].map(m => { assert.ok(!m[1] !== !m[2], "ids go, or get fewer"); return !!m[1]; });
    assert.deepEqual(["ask", "status", "flow"].map(k => marks(p.sec(k).html.match(/<div class="fd-l">[\s\S]*/)[0])), [[false], [true, true, true], [false]]);
    // At a glance a wide page is two columns: a chip is measured once its section stands in one, and the heights are read once the chips stand.
    for (const [view, steps] of [["s", ["stack", "fitFolds", "columns"]], ["l", ["fitFolds", "columns"]]]) {
      const q = await open(file, { folds: ALL, view }), ran = [];
      for (const n of ["stack", "fitFolds", "columns"]) q.ctx[n] = () => { ran.push(n); return []; };
      q.run("render()");
      assert.deepEqual(ran, steps, view);
    }
    for (const at of ["resize", "render", "fold"]) {
      const ran = [];
      p.ctx.fitFolds = () => ran.push(at);
      if (at === "render") p.run("render()"); else if (at === "fold") { const b = element(p, "log", false); p.wait(); p.press({ closest: q => b.closest(q) }); } else assert.match(html, /addEventListener\("resize", \(\) => \{[^}]*fitFolds\(\);/);
      if (at !== "resize") assert.deepEqual(ran, [at]);
    }
  });

  test(`${name}: a record the developer has yet to say they saw is counted in the line of the decisions, and its button waits in the page`, async () => {
    const cut = { id: "CUT-1", status: "answered", by: "hub", items: [], text: "The numbers", answer: "Stay" }, state = { decisions: [cut] };
    const p = await open(file, { folds: ["decision"], state, fetch: () => ({ ok: true, status: 201, json: async () => ({}) }) });
    assert.equal(p.sec("decision").line, "Not confirmed 1 Decided 1 Latest · The numbers");
    assert.match(p.sec("decision").html, /<div class="fd-l"><div><span class="fd-c you"><span>Not confirmed<\/span> <b>1<\/b><\/span>/, "in red, and first");
    assert.ok(p.sec("decision").html.includes('data-seen="CUT-1"'));
    p.press({ "[data-seen]": { dataset: { seen: "CUT-1" } } });
    await p.settle();
    assert.equal(p.sec("decision").line, "Decided 1 Latest · The numbers", "told: nothing waits");
    assert.match(p.sec("decision").html, /<div class="ds" role="status">The hub has been told<\/div>/);
  });

  test(`${name}: a press on the stub folds that section and nothing else is drawn, a press on it or on the line unfolds it, and the choice is kept`, async () => {
    const p = await open(file), b = element(p, "status", false), before = p.html(), click = near => { p.wait(); p.press({ closest: q => near.closest(q) }); };
    p.run("matchMedia = () => ({ matches: false })");
    click(b);
    assert.deepEqual([[...b.sec.cls], b.getAttribute("aria-expanded"), b.sec.tip.dataset.tip, b.focused], [["sec", "folded", "folding"], "false", "Unfold", 1], "the focus stays on the stub");
    assert.equal(words(b.sec.line.html), "Implementation 1 N1 Ready to merge 1 N3 Merged 1 N2");
    assert.deepEqual([p.kept(), p.root.folded], [{ at: 0, folded: ["status"] }, "status"]);
    assert.equal(p.html(), before, "no redraw: an answer being written stays as it is");
    assert.deepEqual([...b.sec.ran[0].frames].map(f => [f.height, f.opacity]), [["900px", 1], ["84px", 0]], "it closes down to the line, as high as that is beside the stub");
    assert.deepEqual([...b.sec.ran[1].frames].map(f => f.height), ["84px", "84px", "84px"], "which has its height from the first frame on");
    assert.deepEqual([b.sec.ran.map(r => r.time), b.sec.stubRan], [["260 both", "260 both"], []], "both hold until the first of them lets go: a browser may start one a frame late, and the page would show its end for that frame");
    b.sec.ran[0].onfinish();
    assert.deepEqual([b.sec.cls.has("folding"), b.sec.ran.map(r => r.stopped)], [false, [true, true]]);
    p.run("render()");
    assert.deepEqual(p.secs().filter(s => s.folded).map(s => s.name), ["status"], "a redraw keeps it");
    click(b.sec.line);
    assert.deepEqual([[...b.sec.cls], b.getAttribute("aria-expanded"), b.sec.tip.dataset.tip, b.sec.line, p.kept().folded], [["sec"], "true", "Fold", null, []]);
    assert.deepEqual([...b.sec.ran.at(-1).frames].map(f => f.height), ["84px", "900px"]);
    assert.deepEqual([[...b.sec.stubRan[0].frames].map(f => [f.maxHeight, f.overflow]), b.sec.stubRan[0].time, b.sec.ran.at(-1).time], [[["84px", "clip"], ["900px", "clip"]], "260 both", "260 both"], "the stub, higher unfolded, grows along with it");
    const opens = [b.sec.ran.at(-1), b.sec.stubRan[0]];
    click(b);
    assert.deepEqual(opens.map(r => r.stopped), [true, true], "what still moved from the unfolding does not go on under the next fold");
    click(b);
    assert.equal(b.sec.scrolled, 0);
    const far = element(p, "flow", false, -800);
    click(far);
    assert.equal(far.sec.scrolled, 1, "folded from far down, a section comes under the bar");
    const others = p.app.querySelector, fold = (top, bar, list = 0) => { const s = element(p, "log", false, top), own = p.app.querySelector; p.app.querySelector = q => q === ".mini" ? { offsetHeight: bar } : q === ".mini > .unfold" ? { offsetHeight: list } : own(q); p.wait(); click(s); p.app.querySelector = others; return s.sec.scrolled; };
    assert.deepEqual([fold(118, 122), fold(131, 122), fold(118, 64), fold(100, 150, 86)], [1, 0, 0, 0], "under the bar as high as it is: 122px at twice the text size, and 64px under an open list of documents");
    // The stub is a button of its own, which a browser presses for Enter and for Space.
    assert.match(p.sec("log").html, /<button type="button" class="fd-b" data-fold="log"/);
  });

  test(`${name}: folding moves under "high" and under "mid", for it is the developer's own press, and nothing does under "off" or for who asked their system for less`, async () => {
    for (const [o, moves] of [[{}, true], [{ motion: "mid" }, true], [{ motion: "off" }, false], [{ calm: true }, false], [{ motion: "mid", calm: true }, false]]) {
      const p = await open(file, o), b = element(p, "log", false), press = () => { p.wait(); p.press({ closest: q => b.closest(q) }); }, what = JSON.stringify(o);
      if (!o.calm) p.run("matchMedia = () => ({ matches: false })");
      p.ctx.localStorage = { getItem() { throw Error("no storage here"); }, setItem() { throw Error("no storage here"); } };
      press();
      assert.deepEqual([[...b.sec.cls], b.sec.ran.length > 0, p.root.folded], [["sec", "folded", ...(moves ? ["folding"] : [])], moves, "log"], `${what}, and also where the browser keeps nothing`);
      const folded = b.sec.ran.length;
      press();
      assert.deepEqual([[...b.sec.cls], b.sec.ran.length > folded, p.root.folded], [["sec"], moves, ""], what);
    }
    assert.match(sheet, /transition: transform var\(--t2\)/); // what the sheet itself moves stops with the display settings, data-motion="off"
    assert.doesNotMatch(sheet, /animation|@keyframes/, "and nothing in it moves by itself");
  });

  test(`${name}: a link to what a folded section holds unfolds it before the page follows the link`, async () => {
    const p = await open(file, { folds: ALL, calm: true }), at = Object.fromEntries(["ask", "flow", "decision"].map(k => [k, element(p, k, true)]));
    const follow = href => p.press({ 'a[href^="#"]': { getAttribute: () => href } });
    for (const [href, k] of [["#i-N1", "flow"], ["#requests", "ask"], ["#decided", "decision"]]) { follow(href); assert.ok(!at[k].sec.cls.has("folded") && !p.root.folded.split(" ").includes(k), href); }
    assert.equal(p.root.folded, "status agents check log", "the others stay folded");
    assert.ok(p.listeners.some(l => l.type === "click" && l.capture && String(l.fn).includes("unfoldFor(")), "in the capture phase, before the page's own listeners");
  });

  test(`${name}: for 800 ms after a section was unfolded nothing in it takes a press, and after a fold or an unfold no other stub does: the second click of a double click answers nothing`, async () => {
    const o = { state: ASKS.state, live: ASKS.live, now: ASKS.clock, calm: true }, words = { dataset: { ans: "0" }, elements: { t: { value: "Not finished" } } };
    const sends = p => p.posts.filter(x => x.url.endsWith("/answer")).length;
    for (const type of ["mousedown", "click", "auxclick", "submit"]) { const l = (await open(file)).listeners.find(l => l.type === type); assert.ok(l.capture && String(l.fn).includes("foldJust("), `${type}: before every other listener of the page`); }
    // Each way a section is unfolded: its line, its stub, a link to what it holds.
    for (const [way, press] of Object.entries({ line: (p, { sec: { line } }) => p.press({ closest: q => line.closest(q) }), stub: (p, b) => p.press({ closest: q => b.closest(q) }), link: p => p.press({ 'a[href^="#"]': { getAttribute: () => "#requests" } }) })) {
      const p = await open(file, { ...o, folds: ["ask"] }), b = element(p, "ask", true), next = element(p, "status", false), inside = { closest: q => q === ".sec" ? b.sec : q === "form.say[data-ans]" ? words : null }, beside = { closest: q => q === ".sec" ? next.sec : null };
      press(p, b);
      assert.ok(!b.sec.cls.has("folded"), way);
      for (const [ms, taken] of [[0, false], [90, false], [310, false], [399, false], [1, true]]) {
        p.wait(ms);
        assert.deepEqual(["mousedown", "click", "auxclick", "submit"].map(type => p.fire(type, inside)), Array(4).fill(!taken), `${way}: ${ms} ms on`);
        assert.ok(!p.fire("click", beside), "what another section holds was there before");
        await p.settle();
        assert.equal(sends(p), taken ? 1 : 0, `${way}: words half written`);
      }
    }
    // Which press: one that begins in that moment gives no click however long it is held, and one that a busy page comes to late is judged by when it was made. The next one is theirs.
    const p = await open(file, { ...o, folds: ["ask"] }), b = element(p, "ask", true), inside = { closest: q => q === ".sec" ? b.sec : null }, mouse = (type, more) => p.fire(type, inside, { detail: 2, ...more });
    p.press({ closest: q => b.closest(q) });
    const down = more => p.fire("pointerdown", inside, { detail: 0, ...more });
    p.wait(700); assert.deepEqual([down(), mouse("mousedown")], [false, true], "where it began is noted, and what follows is taken");
    p.wait(720); assert.equal(p.fire("click", inside, { detail: 0 }), false, "a key's press is another one");
    assert.deepEqual([mouse("click"), down(), mouse("mousedown"), mouse("click"), mouse("auxclick")], [true, false, false, false, false], "held past the moment, and then pressed anew");
    // A finger: its mousedown and its click come together, once it is lifted.
    for (const k of [1, 2]) { p.wait(); p.press({ closest: q => b.closest(q) }); }
    p.wait(600); down(); p.wait(300); assert.deepEqual([mouse("mousedown"), mouse("click")], [true, true], "a finger held past the moment");
    p.wait(600); down(); assert.deepEqual([mouse("mousedown"), mouse("click")], [false, false]);
    for (const k of [1, 2]) { p.wait(); p.press({ closest: q => b.closest(q) }); }
    const made = p.ctx.performance.now() + 180;
    p.wait(2000); assert.deepEqual([mouse("mousedown", { timeStamp: made }), mouse("click", { timeStamp: made + 60 })], [true, true], "made early, handled late");
    // A redraw makes the section anew, and it is still the one that was just unfolded.
    for (const k of [1, 2]) { p.wait(); p.press({ closest: q => b.closest(q) }); }
    p.run("render()"); assert.equal(mouse("click"), true, "after a redraw");
    // The page moves when a long section is folded or a chip is pressed: the next stub is then under the pointer.
    for (const what of ["fold", "chip"]) {
      const p = await open(file, o), b = element(p, "flow", false, -800), next = element(p, "check", false), again = () => { p.press({ closest: q => next.closest(q) }); return next.sec.cls.has("folded"); };
      if (what === "fold") p.press({ closest: q => b.closest(q) }); else p.fire("click", strip(p, 3).chips[2], { detail: 1 });
      assert.deepEqual([again(), (p.wait(799), again()), (p.wait(1), again())], [false, false, true], what);
    }
  });

  test(`${name}: an Enter that is held down on a stub or a chip presses once`, async () => {
    const p = await open(file, { calm: true }), b = element(p, "log", false), { chips } = strip(p, 2);
    const held = (key, repeat) => { let taken = false; p.fire("keydown", {}, { key, repeat, preventDefault: () => { taken = true; } }); return taken; };
    for (const target of [{ closest: q => b.closest(q) }, chips[1]]) {
      p.wait(); assert.equal(held("Enter", false), false);
      p.fire("click", target, { detail: 0 });
      assert.deepEqual([held("Enter", true), held("ArrowDown", true), held("Enter", false), held("Enter", true)], [true, false, false, false], "until it is pressed anew");
      p.fire("click", target, { detail: 1 });
      assert.equal(held("Enter", true), false, "after the mouse there is none");
    }
  });

  test(`${name}: right after a chip was pressed with the keyboard, a second Enter or Space does nothing in the to-do the focus went on to`, async () => {
    const p = await open(file, { calm: true }), { chips } = strip(p, 2), row = { closest: q => q === "ol.todo" ? {} : null }, taken = (key, target = row) => p.fire("keydown", target, { key, repeat: false });
    p.fire("click", chips[1], { detail: 0 });
    assert.deepEqual([taken("Enter"), taken(" "), taken("Enter", chips[0]), taken("a")], [true, true, false, false], "it would choose an answer nobody has read, or break the line of a text");
    assert.deepEqual([taken(" "), taken("Enter")], [false, false], "words typed at once keep their spaces");
    p.fire("click", chips[1], { detail: 0 }); assert.deepEqual([taken("Shift"), taken(" ")], [false, true]);
    p.wait(799); assert.equal(taken("Enter"), true);
    p.wait(1); assert.equal(taken("Enter"), false);
    p.fire("click", chips[1], { detail: 1 }); assert.equal(taken("Enter"), false, "the mouse leaves the focus where it was");
  });

  test(`${name}: an answer half written stands in its field over a fold, a redraw and the unfolding`, async () => {
    const p = await open(file, { calm: true }), b = element(p, "ask", false), field = () => p.sec("ask").html.includes(">Half written</textarea>");
    p.run('DRAFT[ACTS[0].key] = "Half written"; render()');
    assert.ok(field());
    for (const folds of ["ask", ""]) { p.wait(); p.press({ closest: q => b.closest(q) }); p.run("render()"); assert.deepEqual([p.root.folded, field()], [folds, true]); }
  });

  test(`${name}: a click that ends the selection of a folded line's words leaves it folded`, async () => {
    const p = await open(file, { folds: ["log"], calm: true }), b = element(p, "log", true), { line } = b.sec, click = () => { p.wait(); p.press({ closest: q => line.closest(q) }); return p.root.folded; };
    const range = text => ({ startContainer: {}, endContainer: {}, collapsed: false, toString: () => text, intersectsNode: e => e === line, cloneRange() { return this; } });
    p.app.contains = () => true;
    p.ctx.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => range("Merged") });
    assert.equal(click(), "log");
    p.ctx.getSelection = () => ({ rangeCount: 1, isCollapsed: true });
    assert.equal(click(), "");
  });

  test(`${name}: folding the work flow leaves the link to a card behind, so that a reload does not unfold it`, async () => {
    const p = await open(file, { hash: "#i-N1", calm: true }), went = [], b = { log: element(p, "log", false), flow: element(p, "flow", false) };
    p.ctx.history = { replaceState: (...a) => went.push(a) };
    for (const k of ["log", "flow", "flow"]) { p.wait(); p.press({ closest: q => b[k].closest(q) }); }
    assert.deepEqual(went, [[null, "", "/dashboard.html"]], "with the fold alone, and with that section's");
  });

  test(`${name}: what a section measures while it is drawn is measured again once it is unfolded`, async () => {
    const p = await open(file, { folds: ["ask"], calm: true }), b = element(p, "ask", true), ran = [];
    for (const step of ["fitIds", "fitSay", "readFit"]) p.ctx[step] = () => ran.push([step, b.sec.cls.has("folded")]);
    p.press({ closest: q => b.closest(q) });
    assert.deepEqual(ran, [["fitIds", false], ["fitSay", false], ["readFit", false]], "a field that was folded has no height of its own");
  });

  test(`${name}: an answer that is refused while the to-dos are folded unfolds them, with the reason, and one that is in leaves them folded`, async () => {
    const form = { closest: q => q === "form.say[data-ans]" ? { dataset: { ans: "0" }, elements: { t: { value: "In my words" } } } : null };
    for (const [status, folds] of [[409, ""], [201, "ask"]]) {
      const p = await open(file, { folds: ["ask"], calm: true, fetch: () => ({ ok: status === 201, status, json: async () => ({}) }) }), b = element(p, "ask", true);
      p.listener("submit", "form.say[data-ans]")({ target: form, preventDefault() {} });
      await p.settle();
      assert.deepEqual([p.posts.length, p.root.folded, b.sec.cls.has("folded")], [1, folds, !!folds], String(status));
      assert.equal(/role="alert"/.test(p.sec("ask").html), !folds);
      assert.equal(p.fire("click", { closest: q => q === ".sec" ? b.sec : null }, { detail: 1 }), !folds, "what the refusal unfolds takes no press for that moment either");
    }
  });

  test(`${name}: the line of the agents says what the hub's card asks of the developer: to keep the session of a hub that is closing, in red, and that a usage limit stops it, also beside a worker`, async () => {
    const over = { lanes: [{ ...lanes[0], items: [item("N1", "merged", 8), item("N2", "merged", 8)] }], decisions: [], workers: [] }, since = new Date().toISOString();
    const closing = await open(file, { folds: ["agents"], state: over });
    assert.ok(closing.sec("agents").html.includes('<div class="fd-l"><div><span class="fd-s you">Every PR is merged, and the hub is closing. Keep its session open until its final report.</span><span class="fd-c'), closing.sec("agents").line);
    assert.match(sheet, /\.fd-s\.you \{[^}]* white-space: normal; color: var\(--bad\); \}/, "never cut");
    assert.doesNotMatch((await open(file, { folds: ["agents"], state: { ...over, closed: true } })).run("LINES.agents"), /session open/);
    const runs = { N1: { at: since, state: "working", say: "Writing the tests" } }, line = async hubSession => (await open(file, { folds: ["agents"], live: { hubSession, workers: runs } })).sec("agents").line;
    assert.equal(await line({ state: "waiting", since }), "Working 1 Waiting 0 N1 Writing the tests");
    assert.match(await line({ state: "waiting", cause: "limit", since }), /^Working 1 Waiting 0 HUB waiting for a limit/);
    assert.match(await line({ state: "late", since }), /^Working 1 Waiting 0 HUB late$/);
    // A permission prompt of the hub's own session waits for the developer: in the words of its card, in red, first, and once.
    for (const lang of ["en", "ko"]) for (const workers of [runs, {}]) {
      const p = await open(file, { lang, live: { hubSession: { state: "waiting", cause: "prompt", since }, workers } }), said = p.html().match(/<div class="hb-say">(.*?)<\/div>/)[1], html = (await open(file, { lang, folds: ["agents"], live: { hubSession: { state: "waiting", cause: "prompt", since }, workers } })).sec("agents").html;
      const lasts = p.html().match(/<div class="q">[^<]*( · [^<]*)<\/div>/)[1]; // for how long, in the words of the to-do
      assert.ok(html.includes(`<div class="fd-l"><div><span class="fd-s you">${said}${lasts}</span><span class="fd-c`), html);
      assert.equal(html.match(/class="fd-s/g).length, workers === runs ? 2 : 1);
    }
  });

  for (const lang of ["ko", "en"]) test(`${name}: with two to-dos or more their stub lists them, in the colours of their own stubs (${lang})`, async () => {
    const w = WORDS[lang], list = p => p.sec("ask").html.match(/<div class="rail-t"><h2>[\s\S]*?<\/h2><nav class="td-nav" aria-label="([^"]*)">([\s\S]*?)<\/nav><\/div><\/div><div class="sec-b">/);
    const live = { answers: [{ kind: "decision", ref: "Q1", option: "This", at: new Date().toISOString() }] }, p = await open(file, { lang, live, state: { decisions: [question("Q1"), question("Q2")] } });
    const [, label, chips] = list(p);
    assert.equal(label, w.list);
    assert.deepEqual([...chips.matchAll(/<button type="button" class="([^"]*)" data-to="(\d)" aria-label="([^"]*)"><b>([^<]*)<\/b><\/button>/g)].map(m => m.slice(1)),
      [["tn-ask done", "0", `${w.to("Q1")}, ${w.kinds[0]}, ${w.sent}`, "Q1"], ["tn-ask", "1", `${w.to("Q2")}, ${w.kinds[0]}`, "Q2"], ["tn-go", "2", `${w.to("N3")}, ${w.kinds[1]}`, "N3"]]);
    // One id on several to-dos: the kind tells them apart, and a number where that is the same as well.
    const same = await open(file, { lang, state: { decisions: [question("N3"), question("N3", "And which one here?")] } });
    assert.deepEqual([...list(same)[2].matchAll(/aria-label="([^"]*)"/g)].map(m => m[1]), [`${w.to("N3")}, ${w.kinds[0]}`, `${w.to("N3")}, ${w.kinds[0]} (2)`, `${w.to("N3")}, ${w.kinds[1]}`]);
    for (const decisions of [[question("Q1")], []]) assert.equal(list(await open(file, { lang, state: { decisions, lanes: [lanes[0]] } })), null, `${decisions.length} to-dos: no list`);
    assert.match(sheet, /\.td-nav button \{[^}]*min-height: 1\.5rem;/);
    assert.match(sheet, /\.rail-t \{ position: sticky; z-index: 1; top: calc\(3\.625rem \+ 2px\);/);
    assert.match(sheet, /\.folded \.td-nav \{ display: none; \}/);
    assert.match(sheet, /\.rail-h h2 \{ pointer-events: none; \}/);
    assert.match(sheet, /\.td-nav \{[^}]* pointer-events: auto; \}/, "beside the name, which leaves the press to the stub under it, a chip takes its own");
  });

  test(`${name}: the chip of the to-do in view is lit, and a press on one brings its to-do under the bar and from the keyboard the focus into it`, async () => {
    const p = await open(file, { state: { decisions: [question("Q1"), question("Q2"), question("Q3")], lanes: [lanes[0]] } });
    const { went, rows, chips, lit, scroll } = strip(p, 3), press = (k, detail) => p.listener("click", 'closest("button[data-to]")')({ target: chips[k], detail });
    assert.equal(scroll(0), 0);
    assert.equal(scroll(600), 1, "the first with a good part of it under the bar");
    const others = p.app.querySelector; assert.equal(scroll(550), 0);
    p.app.querySelector = q => q === ".mini" ? { offsetHeight: 122 } : others(q); assert.equal(scroll(550), 1, "a higher bar leaves too little of it");
    p.app.querySelector = q => q === ".mini" ? { offsetHeight: 150 } : q === ".mini > .unfold" ? { offsetHeight: 86 } : others(q); assert.equal(scroll(550), 0, "the list of documents, open in the bar, is no part of its height"); p.app.querySelector = others;
    assert.equal(scroll(5000), 2, "past all of them, the last");
    scroll(0); press(1, 1);
    assert.deepEqual(went, [[1, "start", "smooth"]]);
    assert.equal(lit(), 1);
    went.length = 0; press(2, 2); assert.deepEqual([went, lit()], [[], 1], "the second click of a double click: the list moved up under it, to another chip");
    // At the end of the page a later to-do cannot come under the bar: the one that was asked for is lit, as long as the page stays there.
    press(2, 1); p.ctx.scrollY = 4200; assert.equal(scroll(700), 2);
    p.ctx.scrollY = 0; assert.equal(scroll(700), 1);
    for (const motion of ["mid", "off"]) {
      went.length = 0; p.root.motion = motion; press(2, 0);
      assert.deepEqual(went, [[2, "start", "instant"], ["focus", 2, true]], `${motion}: at once, for the page itself scrolls smoothly under "mid"`);
    }
    // A redraw gives the focus back to the same chip by its to-do, and never by its place in the list, and to the same stub.
    p.ctx.chips = chips;
    const spot = k => p.run(`spotOf(chips[${k}])`);
    assert.notEqual(spot(0), spot(1));
    chips[1].textContent = "Q1"; assert.notEqual(spot(0), spot(1), "two to-dos under one id"); chips[1].textContent = "Q2";
    const was = spot(1); chips[1].dataset.to = "0"; chips[1].textContent = "Q2"; rows[0].querySelector = q => q === ".q" ? { textContent: "Question 2" } : null;
    assert.equal(spot(1), was, "the one before it is gone");
    assert.equal(p.run('spotOf({ dataset: { fold: "log" } })'), '["fold","log"]');
  });

  test(`${name}: a list longer than the window stays where it is over a redraw and under the pointer, follows the to-do that is lit and the keyboard, and shows where it goes on`, async () => {
    const p = await open(file, { state: { decisions: Array.from({ length: 10 }, (_, k) => question(`Q${k + 1}`)), lanes: [lanes[0]] }, calm: true }), { nav, chips, scroll, lit, anew } = strip(p, 10), at = () => [nav.scrollTop, nav.dataset.cut];
    scroll(0); assert.deepEqual(at(), [0, "down"]);
    assert.equal(scroll(1500), 3); assert.deepEqual(at(), [35, "up down"], "the lit chip, with the next one below it");
    nav.scrollTop = 150; p.fire("scroll", nav); scroll(1510);
    assert.deepEqual(at(), [150, "up down"], "scrolled by hand");
    anew(); p.run("render()");
    assert.deepEqual([lit(), ...at()], [3, 150, "up down"], "drawn anew");
    nav.over = true; assert.equal(scroll(700), 1); assert.equal(nav.scrollTop, 150, "the chip under the pointer stays the one that is pressed");
    nav.over = false; scroll(300); assert.equal(nav.scrollTop, 0);
    chips[7].keyed = true; scroll(0); anew(); p.run("render()"); assert.equal(nav.scrollTop, 143, "the chip the keyboard is on"); chips[7].keyed = false;
    scroll(5000); assert.deepEqual(at(), [170, "up"], "its end");
    // Folded, nothing of it has a place: it is found again as it was.
    p.root.folded = "ask"; nav.clientHeight = nav.scrollHeight = 0; nav.scrollTop = 0; p.fire("scroll", nav); scroll(0);
    Object.assign(nav, { clientHeight: 100, scrollHeight: 270 }); p.root.folded = ""; anew(); scroll(5000);
    assert.equal(nav.scrollTop, 170);
    const css = sheet.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(css, /\.td-nav\[data-cut~="up"\] \{ --up: 30px; \} \.td-nav\[data-cut~="down"\] \{ --down: 30px; \}/, "a cut end fades");
    assert.match(css, /\.td-nav:is\(\[data-cut~="up"\], \[data-cut~="down"\]\) \{[^}]* mask-image: linear-gradient\(transparent, #000 var\(--up\), #000 calc\(100% - var\(--down\)\), transparent\); \}/);
  });

  test(`${name}: a field the page itself gives the focus holds no redraw before a letter is typed, and has it again after each redraw, with its caret`, async () => {
    const p = await open(file, { state: ASKS.state, live: ASKS.live, now: ASKS.clock, calm: true }), doc = p.ctx.document, { chips, rows } = strip(p, 2), others = p.app.querySelectorAll, went = [];
    const field = { dataset: { reason: "5".repeat(32) }, value: "", selectionStart: 0, selectionEnd: 0, matches: q => q.split(", ").some(one => ["input", "input[data-reason]"].includes(one)), focus: () => { doc.activeElement = field; p.fire("focusin", field); }, setSelectionRange: (...a) => went.push(a) };
    rows[1].querySelector = q => q === ".q" ? { textContent: "Question 2" } : field;
    p.app.contains = e => e === field; p.app.querySelectorAll = q => q.includes("data-reason") ? [field] : others(q);
    const typing = () => p.run("typing()"), redraw = () => { doc.activeElement = field; went.length = 0; p.run("render()"); return doc.activeElement === field; };
    p.fire("click", chips[1], { detail: 0 });
    assert.deepEqual([doc.activeElement === field, typing()], [true, false], "nothing is typed yet: a to-do that comes meanwhile is drawn");
    assert.deepEqual([redraw(), went, typing()], [true, [[0, 0]], false]);
    Object.assign(field, { value: "Go", selectionStart: 1, selectionEnd: 2 }); p.fire("input", field);
    assert.equal(typing(), true);
    assert.deepEqual([redraw(), went, typing()], [true, [[1, 2]], true], "words of theirs hold it as before");
    p.run("lastInput = 0"); field.focus();
    assert.equal(typing(), true, "a press of their own on the field too");
    // The field for an answer in words is known by its to-do, and never by the words in it.
    p.ctx.field = text => ({ dataset: {}, textContent: text, matches: q => q === "textarea", closest: () => null });
    assert.equal(p.run('spotOf(field("a"))'), p.run('spotOf(field("b"))'));
  });

  test(`${name}: an answer that is in takes the focus from a field, and leaves it on a stub and on a chip`, async () => {
    const p = await open(file, { state: ASKS.state, live: ASKS.live, now: ASKS.clock });
    for (const [sel, kept] of [["button[data-fold]", true], ["button[data-to]", true], ["form.say textarea", false]]) {
      const e = { matches: q => q.split(", ").includes(sel), blur: () => { p.ctx.document.activeElement = null; } };
      p.ctx.document.activeElement = e;
      p.listener("submit", "form.say[data-ans]")({ target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans: "0" }, elements: { t: { value: "In my words" } } } : null }, preventDefault() {} });
      await p.settle();
      assert.equal(p.ctx.document.activeElement === e, kept, sel);
    }
  });

  for (const lang of ["ko", "en"]) test(`${name}: the display settings fold every section but the to-dos, unfold all of them, and their reset unfolds too (${lang})`, async () => {
    const w = WORDS[lang], p = await open(file, { lang, calm: true }), doc = p.ctx.document, { on, line, inside, drawn } = panel(p, html), every = () => JSON.parse(p.stored[EVERY] ?? null)?.all;
    const key = (key, shiftKey = false) => { let taken = false; p.listener("keydown", "pop.hidden")({ key, shiftKey, preventDefault: () => { taken = true; } }); return taken ? doc.activeElement : null; };
    const row = () => inside.filter(b => b.dataset.k === "fold"), pressed = () => row().map(b => b.a["aria-pressed"]), choose = b => { b.focus(); on.click({ target: b }); p.run("render()"); return p.secs().filter(s => s.folded).map(s => s.name); };
    assert.match(drawn, new RegExp(`<div class="vw-r"><span>${w.row}</span><div role="group" aria-label="${w.row}">`));
    assert.deepEqual([row().map(b => b.text), pressed(), inside[0].hidden], [[w.open, w.shut], ["true", "false"], true]);
    // Its two are the last of the controls Tab goes round, and a row of their own for the arrows.
    const [unfold, fold] = row(), first = inside.find(b => b.dataset.k && !b.disabled);
    assert.equal(inside.at(-1), fold);
    for (const [from, k, shift, to] of [[fold, "Tab", false, first], [first, "Tab", true, fold], [unfold, "Tab", false, null], [fold, "Tab", true, null], [unfold, "ArrowRight", false, fold], [fold, "ArrowRight", false, unfold], [unfold, "ArrowUp", false, fold], [fold, "ArrowLeft", false, unfold]]) {
      from.focus();
      assert.equal(key(k, shift), to, `${k}${shift ? " with Shift" : ""} from ${from.text}`);
    }
    assert.deepEqual(choose(row()[1]), REST, "the to-dos stay as they are");
    assert.deepEqual([pressed(), every(), p.kept(), doc.activeElement, inside[0].hidden], [["false", "true"], "shut", null, row()[1], false], "kept once for every hub, and nothing for this one");
    assert.ok(line.textContent.length > 10, "with what it does");
    assert.deepEqual(choose(row()[0]), []);
    assert.deepEqual([pressed(), every()], [["true", "false"], "open"]);
    // The to-dos that were folded by themselves are open after "Fold all" too.
    p.stored[KEY] = JSON.stringify({ at: JSON.parse(p.stored[EVERY]).at, folded: ["ask", "log"] });
    assert.deepEqual(choose(row()[1]), REST, "the to-dos are open after it, also where they were folded");
    p.run('FOLDS.keep(["ask", "log"], true); render()');
    assert.deepEqual(choose(inside[0]), [], "the reset unfolds the to-dos too");
    assert.deepEqual([every(), pressed(), inside[0].hidden], ["open", ["true", "false"], true]);
    const b = element(p, "ask", true), press = () => p.fire("click", { closest: q => q === ".sec" ? b.sec : null }, { detail: 1 });
    p.run('FOLDS.keep(["ask"], true)'); p.wait(); on.click({ target: row()[0] });
    assert.deepEqual([b.sec.cls.has("folded"), press(), (p.wait(), press())], [false, true, false], "what the row unfolds takes no press for that moment either");
  });

  for (const lang of ["ko", "en"]) test(`${name}: with every other section folded, and with the to-dos folded too, each to-do has all its controls and each answer sends what it sends on the page without the experiment, in every view (${lang})`, async () => {
    const state = { ...STATE, ...ASKS.state, lang }, o = { state, live: ASKS.live, now: ASKS.clock }, page = await draw(DASHBOARD, o), all = controls(page.html()), usual = await answers(page);
    assert.equal(usual.length, 39);
    for (const view of VIEWS) for (const folds of [[], REST, ALL]) {
      const p = await open(file, { ...o, lang, view, folds }), what = `${view}, folded: ${folds.join(" ")}`;
      assert.deepEqual([p.root.view, p.sec("ask").folded, p.secs().filter(s => s.folded).map(s => s.name)], [view, folds.includes("ask"), folds], what);
      assert.deepEqual(controls(p.html()), all, what);
      assert.deepEqual(await answers(p), usual, what);
    }
  });

  for (const view of VIEWS) test(`${name}: each chip leads to the to-do of its name, and from the keyboard on to the first thing that answers it (${view})`, async () => {
    const p = await open(file, { state: ASKS.state, live: ASKS.live, now: ASKS.clock, view }), html = p.sec("ask").html, went = [];
    // The to-dos and what can be pressed in them, read from the page's own markup.
    const rows = html.match(/<ol class="todo">([\s\S]*?)<\/ol>/)[1].split(/(?=<li class="tn-)/).map(li => {
      const id = words(li.match(/<b>([\s\S]*?)<\/b>/)[1]), held = heldIn(li).map(e => ({ ...e, focus: o => went.push([id, e.tag, o.preventScroll]) }));
      return { id, first: li.match(/<button type="button" class="opt [^>]*>|<textarea[^>]*>|<input[^>]*>/)[0], scrollIntoView: () => went.push([id, "in view"]), getBoundingClientRect: () => ({ top: 0, bottom: 0, height: 0 }), querySelector: q => q === ".q" ? { textContent: words(li) } : firstOf(held, q) };
    });
    const chips = [...html.matchAll(/<button type="button" class="tn-[^"]*" data-to="(\d+)"[^>]*><b>([^<]*)<\/b><\/button>/g)].map(([, to, textContent]) => { const e = { dataset: { to }, textContent, parentElement: { matches: () => false, dataset: {} }, matches: () => false, hasAttribute: () => true, setAttribute() {}, removeAttribute() {}, closest: q => q === "button[data-to]" ? e : null }; return e; });
    assert.deepEqual(chips.map(b => b.textContent), ["N5", "01", "PLAN", "K1", "CODE-N5", "N1", "N2", "N3"]);
    assert.match(rows[0].first, /^<input [^>]*data-reason=/, "a permission prompt asks for its reason: its two buttons act at once, and a held Enter would press the one with the focus");
    p.app.querySelectorAll = q => q === ".td-nav button" ? chips : q.startsWith("ol.todo > li") ? rows : [];
    for (const [k, chip] of chips.entries()) {
      went.length = 0; p.listener("click", 'closest("button[data-to]")')({ target: chip, detail: 0 });
      assert.deepEqual(went, [[chip.textContent, "in view"], [chip.textContent, rows[k].first, true]]);
      went.length = 0; p.listener("click", 'closest("button[data-to]")')({ target: chip, detail: 1 });
      assert.deepEqual(went, [[chip.textContent, "in view"]], "the mouse leaves the focus");
    }
  });

  test(`${name}: from the keyboard a chip never leads on to what opens a session, which a held Enter would press again and again`, async () => {
    const at = new Date().toISOString(), waits = { N1: { at, state: "waiting", waits: [{ wait: { since: 1 }, terminal: "term_1", prompts: [{ terminal: "term_1", key: "5".repeat(32), permission: false, actions: [] }] }] } };
    const p = await open(file, { live: { hubSession: { state: "stalled", since: at }, workers: waits } }), rows = p.sec("ask").html.match(/<ol class="todo">([\s\S]*?)<\/ol>/)[1].split(/(?=<li class="tn-)/).map(heldIn);
    const asked = [], { chips, rows: made } = strip(p, rows.length);
    made.forEach((r, k) => { r.querySelector = q => { if (q === ".q") return null; asked.push(q); return firstOf(rows[k], q) && { focus: () => asked.push(firstOf(rows[k], q).attrs) }; }; });
    const opens = rows.filter(r => r.some(e => / data-(?:hub|worker="focus")/.test(e.attrs)));
    assert.equal(opens.length, 2, "the hub that must be looked at, and a worker that waits for input");
    for (const chip of chips) p.fire("click", chip, { detail: 0 });
    assert.ok(asked.length > rows.length);
    assert.deepEqual(asked.filter(a => /^ .*data-(?:hub|worker|focus)/.test(a)), []);
  });

  test(`${name}: no rule hides a choice, a field or Send but in the section that is folded, and an unfolded page takes from the sheet its stubs alone`, () => {
    const rules = cssRules(sheet.slice(7, -8));
    assert.ok(rules.length > 60, "the sheet was read");
    assert.deepEqual(rules.filter(hidesAnswer).map(r => r.selector), [".sec.folded:not(.folding) > .sec-b"]);
    // Without the rules of its own parts, of a section that is folded or on its way, and of the panel: what is left stands the same as without it, which was measured.
    const own = /\.(?:fd-\w|td-nav|rail-t|folded|folding)(?![\w-])|^#vw(?![\w-])/, bare = s => s.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, "");
    assert.deepEqual(rules.filter(r => !own.test(bare(r.selector))).map(r => `${[...r.at, r.selector].join(" ")} { ${r.body} }`), [
      ".rail-h h2 { pointer-events: none; }", "@media (width > 28.75em) .rail-h h2 { display: flex; flex-direction: column; }", ".sec > .sec-b { grid-area: 1 / 2; }"]);
  });

  test(`${name}: the sheet sets no word of a line or of the list under 13px at the usual text size, and what is hidden is out of reach`, () => {
    const css = sheet.replace(/\/\*[\s\S]*?\*\//g, ""), sizes = [...css.matchAll(/font(?:-size)?: [^;}]*?([\d.]+)rem/g)].map(m => 16 * m[1]).filter(n => n);
    assert.ok(sizes.length > 5 && Math.min(...sizes) >= 13, String(sizes));
    assert.match(css, /\.sec\.folded:not\(\.folding\) > \.sec-b \{ display: none; \}/, "not in the way of Tab, nor read out");
  });
}
