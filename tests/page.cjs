"use strict";
// Not a test: a template page drawn from data, without a browser. `draw(file, o)` runs the page's own script, the one
// <script> of `dashboard.html` in either copy, in a stand-in window (node:vm) over the `state.js` and the `live.js` a test
// gives, and returns what the page drew, what it asked its sync for, and the listeners it set, to press and to poll.
// So a change that the page's script decides alone is shown by a test on each side of it, in both copies and both
// locales, also where no real hub reaches the state: a hub that waits for a usage limit, a sync that stopped.
//
//   const p = await draw(DASHBOARD, { state: { lang: "ko" }, live: { hubSession: { state: "waiting", cause: "limit" } } });
//   p.html()                      what the page drew into #app
//   p.posts                       each request it sent: { url, method, body }
//   p.press({ "button[data-read]": { dataset: { read: "top" } } })   a click whose target answers `closest` for these selectors
//   p.listener("click", 'on("summary.qa-q")')                        the one listener whose source holds the text
//   p.set({ state, live }); await p.tick()                           other files, and the page's next reading
//   p.tell("storage")             an event of the window or the document that carries nothing: another tab kept something, the page is shown
//   p.intervals                   the timers that repeat and still run: { fn, ms }
//   p.run("QA_OPEN")              a name of the page's script, which `const` keeps off the window
//
// What its sheets say is read apart: `cssRules(css)` gives a sheet's rules, `everyView(css)` leaves out those of a view, and `hidesAnswer(rule)` says
// whether one hides what an answer is given with. `ASKS` is a hub with a to-do of every kind, and `answers(p)` gives every answer its page can send.
// `settings(...)` is the button and the panel of the display settings with the update's notice in them; `draw(file, { panel: true })` gives it as `p.settings`.
// `draw` runs the walkthrough's and a document's page too, with `search`, `parts` and `more`; `noViews(html)` is such a page without the display settings.
//
// The stand-in has no layout and no elements: what a step measures or looks up in the document it does not show. A
// change that needs those is looked at in a browser, as before.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
// The dashboard of each copy, by its path from the repo's root: Stable's first.
const DASHBOARD = "skills/hub/templates/dashboard.html", DASHBOARDS = [DASHBOARD, `canary/${DASHBOARD}`];
const TOKEN = "ab".repeat(16);
// A hub with one item and nothing to ask, which a test changes key by key.
const STATE = { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", hubWorktree: "/w/hub", log: [], needs: [], workers: [], decisions: [],
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Title N1", status: "active", phases: 2, base: "main" }] }] };

// state, live: keys over the defaults, or null for a file that is not there; `more`: other files the page loads, by name
// and global, such as { "reading.js": ["HUB_READING", value] }, or a function that gives the value anew at each reading. now: the page's clock, which then stands still until
// tick(); random: its Math.random; calm: whether the reader asked for less motion; stored: what localStorage holds;
// fetch(url, options): the reply to a request, in place of an empty 202; protocol: how the page was opened, "file:" or "http:". For the other two pages, which run the same way: search: the address
// after the page's name; parts: the elements that stand beside #app, by id; early(html): a script of the head, run before the page's own.
async function draw(file, { state = {}, live = {}, more = {}, now, random = () => 0, visible = "visible", calm = false, stored = {}, fetch, height = 800, protocol, search = "", parts = {}, early, panel } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", scrollTop: 0, querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {}, remove() {}, classList: { add() {}, remove() {}, toggle() {} } }), app = el(), ask = { matches: calm, addEventListener: (type, fn) => { ask[type] = fn; } };
  const at = { now: now === undefined ? null : +new Date(now) }, time = () => at.now === null ? Date.now() : at.now, iso = () => new Date(time()).toISOString();
  const Clock = class extends Date { constructor(...a) { if (a.length) super(...a); else super(time()); } static now() { return time(); } };
  const given = { state, live }, posts = [], loads = [], listeners = [], heard = [], timers = [], intervals = []; let ids = 0;
  const files = { ...Object.fromEntries(Object.entries(more).map(([name, [global, value]]) => [name, [global, typeof value === "function" ? value : () => value]])),
    "state.js": ["HUB_STATE", () => given.state && { ...STATE, ...given.state }],
    "live.js": ["HUB_LIVE", () => given.live && { at: iso(), stateAt: iso(), prs: {}, workers: {}, discovered: {}, answers: [], focus: { port: 4321, token: TOKEN }, walk: { port: 4321, token: TOKEN }, ...given.live }] };
  const body = text => { try { return JSON.parse(text); } catch { return text; } };
  const ctx = { console, performance, AbortSignal, URL, URLSearchParams, queueMicrotask, Date: Clock, navigator: { platform: "" }, location: { protocol, pathname: "/" + path.basename(file), search, hash: "" }, innerHeight: height,
    setTimeout: (fn, ms = 0) => timers.push({ fn, ms }), clearTimeout() {}, setInterval: (fn, ms) => intervals.push({ fn, ms, id: ++ids }) && ids, clearInterval: id => { const k = intervals.findIndex(i => i.id === id); if (k >= 0) intervals.splice(k, 1); }, addEventListener: (type, fn) => heard.push({ type, fn }),
    matchMedia: () => ask, localStorage: { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; }, removeItem: k => { delete stored[k]; } },
    fetch: (url, o = {}) => { posts.push({ url, method: o.method, body: body(o.body) }); return Promise.resolve(fetch ? fetch(url, o) : { ok: true, status: 202, json: async () => ({}) }); } };
  ctx.document = { title: "", activeElement: null, visibilityState: visible, documentElement: { style: {}, dataset: {}, lang: "en" }, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ remove() {} }),
    getElementById: k => k === "app" ? app : parts[k] ?? null, addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture: capture === true }),
    head: { appendChild: e => queueMicrotask(() => { const name = e.src.split("?")[0], [global, get] = files[name] || [], value = get && get(); loads.push(name); if (!value) return e.onerror(); ctx[global] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext("Math", ctx).random = random;
  const html = fs.readFileSync(path.join(ROOT, file), "utf8"), script = html.match(/<script>([\s\S]*?)<\/script>/);
  if (early) vm.runInContext(early(html), ctx);
  const set = panel && settings(html, app, ctx);
  if (set) { Object.assign(parts = { ...parts }, set.parts); ctx.document.currentScript = { textContent: script[1] }; }
  if (!script) throw Error(`tests/page.cjs: ${file} holds no script`);
  vm.runInContext(script[1].split("\n// The page's own scrollbars")[0], ctx, { filename: file }); // those need a real window
  const settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  if (set) set.start();
  // A click as the browser hands it on: the listeners of the capture phase first, and none after one that stops it.
  const press = near => {
    const seen = [], target = typeof near.closest === "function" ? near : { closest: sel => near[sel] || null };
    let stopped = false;
    for (const { fn } of [...listeners.filter(l => l.type === "click" && l.capture), ...listeners.filter(l => l.type === "click" && !l.capture)]) {
      if (stopped) break;
      fn({ target, preventDefault: () => seen.push("prevented"), stopPropagation() {}, stopImmediatePropagation: () => { stopped = true; seen.push("stopped"); } });
    }
    return seen;
  };
  const listener = (type, has) => {
    const found = listeners.filter(l => l.type === type && String(l.fn).includes(has));
    if (found.length !== 1) throw Error(`tests/page.cjs: ${found.length} ${type} listeners of ${file} hold ${has}`);
    return found[0].fn;
  };
  return { html: () => app.innerHTML, app, settings: set, ask, ctx, posts, loads, stored, listeners, intervals, press, listener, settle,
    tell: type => { for (const l of [...heard, ...listeners]) if (l.type === type) l.fn({ type }); },
    run: code => vm.runInContext(code, ctx),
    set: o => { Object.assign(given, o); },
    // What the page put off by no time at all, such as a step after its draw.
    later: () => { const due = timers.filter(t => !t.ms); timers.splice(0, timers.length, ...timers.filter(t => t.ms)); for (const t of due) t.fn(); },
    // The page's next reading: its clock moves on by `ms`, and every interval of that length runs once.
    tick: async (ms = 5000) => { if (at.now !== null) at.now += ms; for (const i of intervals.filter(i => i.ms === ms)) await i.fn(); await settle(); } };
}

// The button and the panel of the display settings, with the notice of an update in them (settings-update), for `draw` and for a test with a window of its own (ctx).
// The button is a new one with each drawing, as in a browser, so a mark has to be put on it again. The panel's own script runs at start(), and the notice counts as
// shown only while the panel holds its place and is open. `notice()` is the mark and the note as the strip over the header has them, for the tests of both copies.
function settings(html, app, ctx, { focus = () => {}, rise = () => {} } = {}) {
  const NAMES = /^(?:Display settings|화면 설정)(?:, (.+) (\S+))?$/, seen = [];
  let drawn = app.innerHTML, button = null, held = null, text = "", was = 0;
  const made = () => {
    const tag = drawn.match(/<button type="button" class="vw-b"[^>]*>/), attrs = tag && Object.fromEntries([...tag[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(m => m.slice(1)));
    return tag && { attrs, marks: [], setAttribute: (k, v) => { attrs[k] = v; }, getBoundingClientRect: () => ({ bottom: 40, right: 1200 }), focus: how => focus("button", how), querySelector(q) { return q === ".up-b" && this.marks[0] || null; },
      insertAdjacentHTML(at, h) { const mark = { className: h.match(/class="([^"]*)"/)[1], remove: () => this.marks.splice(this.marks.indexOf(mark), 1) }; this.marks.push(mark); } };
  };
  const b = () => button ||= made();
  Object.defineProperty(app, "innerHTML", { get: () => drawn, set: v => { drawn = v; button = null; for (const fn of seen) queueMicrotask(fn); } });
  app.querySelector = q => q === "#vw-b" ? b() : null;
  app.contains ||= () => false;
  const has = up => text.includes(`data-up="${up}"`);
  const at = up => { const from = was; return { get inside() { return was === from; }, dataset: { up } }; }; // gone from the panel once the notice is written anew
  const up = { get innerHTML() { return text; }, set innerHTML(v) { text = v; was++; }, contains: e => !!(e && e.inside), after() {}, toggleAttribute: (k, on) => rise(on), querySelector: q => {
    const m = q.match(/^\[data-up="?(\w+)"?\]$/), code = q === ".up-line code" && text.match(/<code>([^<]*)<\/code>/);
    return code ? { textContent: code[1] } : (m ? has(m[1]) : q === ".up-note" && text.includes('class="up-note"')) ? { focus: how => { ctx.document.activeElement = at(m && m[1]); focus(m ? m[1] : "note", how); } } : null; } };
  const row = sel => ({ hidden: false, textContent: "", focus: () => { ctx.document.activeElement = { row: sel, dataset: {} }; } });
  const pop = { hidden: true, style: {}, offsetWidth: 328, rows: "", on: {}, setAttribute() {}, querySelector: row, querySelectorAll: () => [], contains: e => !!e && (e === pop || !!e.inside || !!e.row), prepend: e => { held = e; },
    addEventListener: (type, fn) => { pop.on[type] = fn; }, get innerHTML() { return pop.rows; }, set innerHTML(v) { pop.rows = v; held = null; } };
  return { pop, up, button: b, parts: { vw: pop, "vera-update": up }, top: () => held === up && !pop.hidden ? text : "",
    start() {
      Object.assign(ctx, { scrollX: 0, scrollY: 0, innerHeight: 800, MutationObserver: class { constructor(fn) { seen.push(fn); } observe() {} } });
      ctx.document.documentElement.dataset ||= {};
      for (const part of [/<script id="vw-first">([\s\S]*?)<\/script>/, /<div id="vw"[^>]*><\/div>\n<script>([\s\S]*?)<\/script>/]) vm.runInContext(html.match(part)[1], ctx);
    },
    notice() {
      const mark = b() && b().marks[0], [, word, v] = b() && b().attrs["aria-label"].match(NAMES) || [], note = this.top().replace(/^<div class="up-v">.*?<\/div>/, "");
      return (mark ? `<button type="button" class="${mark.className}" data-up="open" aria-expanded="${!pop.hidden}" aria-controls="up-note"><i aria-hidden="true"></i><span class="w">${word}</span><span>${v}</span></button>` : "") + note;
    },
    // A press as the browser hands it on: to the panel first where it is in there, then to the document. What a press draws anew is no longer in the panel when the next listener looks.
    press(what, listeners) {
      const e = what === "open" ? {} : at(what);
      e.closest = q => what === "open" ? q === "#vw-b" ? b() : null : q === "[data-up]" || q === "button" ? e : null;
      if (what !== "open") ctx.document.activeElement = e;
      for (const fn of [...(what === "open" ? [] : [pop.on.click]), ...listeners]) fn({ type: "click", target: e, preventDefault() {} });
    } };
}

// The rules of a page's sheet, read as text: [{ at, selector, first, body }], one for each branch of a selector list, with the nesting written out.
// `at` holds the @-rules around it, `first` the outermost selector it is nested in, and `body` its own declarations. For the sheets as the templates
// write them: no brace, comma or semicolon inside a string.
function cssRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ""), rules = [];
  const branches = list => { let deep = 0, from = 0; const out = []; for (let k = 0; k <= list.length; k++) { const c = list[k]; if (c === "(") deep++; else if (c === ")") deep--; else if (k === list.length || c === "," && !deep) { out.push(list.slice(from, k).trim()); from = k + 1; } } return out; };
  const join = (outer, s) => !outer ? { selector: s, first: s } : { selector: s.includes("&") ? s.replaceAll("&", outer.selector) : `${outer.selector} ${s}`, first: outer.first };
  const block = (k, at, outer) => {
    let from = k, body = "";
    for (; k < text.length && text[k] !== "}"; k++) {
      if (text[k] === ";") { body += text.slice(from, k + 1); from = k + 1; }
      else if (text[k] === "{") {
        const head = text.slice(from, k).trim();
        k = head.startsWith("@") ? block(k + 1, [...at, head], outer) : block(k + 1, at, (outer.length ? outer : [null]).flatMap(o => branches(head).map(s => join(o, s))));
        from = k + 1;
      }
    }
    body = (body + text.slice(from, k)).trim();
    if (body) for (const o of outer) rules.push({ at, ...o, body });
    return k;
  };
  block(0, [], []);
  return rules;
}
// The views of the display settings (view-settings) that a rule is for, by the outermost selector it is nested in: null for a rule of every view.
function viewsOf({ first }) {
  first = first.replace(/^:where\((.*)\)$/, "$1"); // written so on the walkthrough's and the document's page
  const named = first.match(/^html(?::is\()?((?:\[data-view="\w"\](?:, )?)+)/);
  return first.startsWith('html:not([data-view="m"])') ? ["s", "r", "l"] : named ? [...named[1].matchAll(/"(\w)"/g)].map(m => m[1]) : null;
}
// A sheet without the rules of a view: as it is written when it has none, else the rules that are left, written out.
const everyView = css => !css.includes("[data-view=") ? css : cssRules(css).filter(r => !viewsOf(r)).map(r => `${r.selector} { ${r.body} }`).join("\n");
// Whether a rule hides something, and that is, by the last part of its selector, a thing an answer is given with or something around it.
const HIDES = /(?:^|[;\s])(?:display: none|content-visibility: hidden|visibility: (?:hidden|collapse)|opacity: 0(?![.\d])|pointer-events: none|(?:max-)?(?:width|height|inline-size|block-size): 0(?![.\d])|font-size: 0|clip-path:|transform: scale[XY]?\(0|scale: 0)/;
const lastPart = s => { const bare = s.replace(/:(?:not|has)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, ""); let deep = 0, k = bare.length; while (k-- > 0) { if (bare[k] === ")") deep++; else if (bare[k] === "(") deep--; else if (!deep && /[\s>~+]/.test(bare[k])) break; } return bare.slice(k + 1); };
const ANSWER = /^(?:\*|main|ol|li|form|button|textarea)(?![\w-])|\.(?:sec|sec-b|todo|request-body|opts|opt|say|send)(?![\w-])|#(?:app|requests)(?![\w-])/;
const hidesAnswer = r => HIDES.test(r.body) && ANSWER.test(lastPart(r.selector));

// The page without what the preview's fold-sections adds to one with no section folded: the button and the mark on each section's stub, and the list of the to-dos there.
// And without the diagram that flow-map puts at the top of the work flow: the hub's sentence of steps stands where it stood before.
const noMap = html => html.replace(/<div class="fm"><div class="fm-h">[\s\S]*?<\/div>(<div class="lane-h">[\s\S]*?<\/div>)?<div class="fm-b [\s\S]*?<\/div>(?=\n  <div class="lane)/, "$1");
const noFolds = html => noMap(html).replace(/<button type="button" class="fd-b"[^>]*><\/button>|<i class="fd-m"[^>]*><\/i>/g, "")
  .replace(/<div class="rail-t">(<h2>.*?<\/h2>)<nav class="td-nav"[^>]*>(?:<button [^>]*><b>[^<]*<\/b><\/button>)+<\/nav><\/div>/, "$1");

// The walkthrough's or a document's page without what the preview's view-settings adds: a script in the head, a sheet, a script at the end, and the two places of the walkthrough's own script that ask how much may move.
const noViews = html => html.replace(/\n<(script|style) id="vw-(?:first|views|follow)">[\s\S]*?<\/\1>/g, "").replace(' || document.documentElement.dataset?.motion === "off"', "").replace(' && document.documentElement.dataset?.motion !== "mid"', "");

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

// A page's text without the marks of where it may wrap, for a test about the text; the marks are held in whole-words.test.cjs.
const unwrapped = html => html.replace(/<wbr>|<span class="hy">([^<]*)<\/span>/g, "$1");
module.exports = { unwrapped, draw, settings, cssRules, viewsOf, everyView, HIDES, hidesAnswer, noFolds, noViews, item, ASKS, controls, answers, DASHBOARD, DASHBOARDS, STATE, TOKEN };
