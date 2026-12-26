"use strict";
// The Canary experiment idle-news: with no to-do, the dashboard says that the hub works on by itself, where the page knows it,
// and shows something to read: five stories in each of three lists of Hacker News, or on a Korean page the five newest of GeekNews,
// from its feed. The page asks its sync.cjs for them (POST /reading), which fetches them once an hour into reading.js and calls no model.
// The hubs of one user share the fetch through a file in the user's cache folder: one of them asks, and the others copy.
// The page's own script runs here in a stand-in window, and the sync as a process, beside a server and a `claude` of the test.
// Stable has none of it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), CANARY = path.join(ROOT, "canary/skills/hub"), STABLE = path.join(ROOT, "skills/hub");
const file = (hub, name) => fs.readFileSync(path.join(hub, "templates", name), "utf8");
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00",
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main" }] }], workers: [], decisions: [], needs: [], log: [], ...o });
const ASKED = { decisions: [{ id: "Q1", status: "open", text: "Which one?", options: ["A", "B"], recommend: "A", items: ["N1"] }] };
const story = (id, o = {}) => ({ id: String(id), title: `Story ${id}`, url: `https://www.example.com/${id}`, points: id, comments: 2 * id, ...o });
const NEWS = { at: "2026-12-24T09:00:00.000Z", from: "hn", lists: { top: [1, 2, 3, 4, 5, 6].map(n => story(n)), new: [story(7)], best: [story(8)] } };
const GEEK = { at: "2026-12-24T09:00:00.000Z", from: "geeknews", lists: { new: [1, 2, 3, 4, 5, 6].map(n => ({ id: String(n), title: `소식 ${n}`, at: "2026-12-24T07:00:00.000Z" })) } };
const RUNS = { en: "The hub is working on its own", ko: "허브가 스스로 진행하고 있습니다" }, PLAIN = { en: "Nothing for you to do now", ko: "지금 할 일이 없습니다" };

// A page that is open over the files `f` holds: undefined is a file that is not there. `click` presses what the selector map names.
async function open(f, { visible = "visible", stored = {}, hub = CANARY } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const at = { now: Date.parse("2026-12-24T10:00:00Z") }, polls = [], clicks = [], posts = [], loads = [], timers = [], leaves = [];
  const Clock = class extends Date { constructor(...a) { if (a.length) super(...a); else super(at.now); } static now() { return at.now; } };
  const files = { "state.js": ["HUB_STATE", () => f.state], "live.js": ["HUB_LIVE", () => f.live && { at: new Date(at.now).toISOString(), workers: {}, prs: {}, answers: [], walk: { port: 4999, token: "a".repeat(32) }, reading: true, ...f.live }], "reading.js": ["HUB_READING", () => f.news] };
  const ctx = { console, performance, setTimeout(fn, ms) { if (ms === 0) timers.push(fn); }, clearTimeout() {}, AbortSignal, URL, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, Date: Clock,
    fetch: (url, o) => { posts.push([url, o.method, o.body]); return Promise.resolve({ status: 202 }); }, localStorage: { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
    setInterval: (fn, ms) => { if (ms === 5000) polls.push(fn); }, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, visibilityState: visible, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null,
    addEventListener: (type, fn, capture) => { if (type === "click" && capture === true) clicks.push(fn); if (type === "visibilitychange") leaves.push(fn); },
    head: { appendChild: e => queueMicrotask(() => { const name = e.src.split("?")[0], [global, get] = files[name] || [], v = get && get(); loads.push(name); if (!v) return e.onerror(); ctx[global] = structuredClone(v); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(file(hub, "dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  const press = near => { const seen = []; for (const fn of clicks) fn({ target: { closest: s => near[s] || null }, preventDefault: () => seen.push("prevented"), stopImmediatePropagation: () => seen.push("stopped") }); return seen; };
  return { html: () => app.innerHTML, box: () => (/<section class="sec" id="requests"[\s\S]*?<\/section>/.exec(app.innerHTML) || [""])[0], posts, loads, stored, press,
    read: to => press({ "button[data-read]": { dataset: { read: to } } }), story: (id, from = "hn") => press({ "a[data-story]": { dataset: { story: id, from } } }), later: () => { for (const fn of timers.splice(0)) fn(); },
    leave: () => { ctx.document.visibilityState = "hidden"; for (const fn of leaves) fn(); ctx.document.visibilityState = "visible"; }, poll: async (ms = 5000) => { at.now += ms; await polls[0](); await settle(); } };
}
const titles = html => [...html.matchAll(/<a class="nw-t"[^>]*>([^<]*)<\/a>/g)].map(m => m[1]);

test("the empty ticket says that the hub works on by itself only where the page knows it", async () => {
  for (const lang of ["en", "ko"]) {
    const says = async (s, live = {}) => (await open({ state: state({ lang, ...s }), live })).box().match(/<div class="none">.*?<div><b>([^<]*)<\/b>/)[1];
    const lanes = o => ({ lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main", ...o }] }] });
    assert.strictEqual(await says({}), RUNS[lang]);
    assert.strictEqual(await says(lanes({ status: "review" })), RUNS[lang]);
    for (const [why, s, live] of [["nothing started", lanes({ status: "todo", phases: 0 })], ["on hold", lanes({ hold: "until Monday" })], ["closed", { closed: true }], ["no sync", {}, null],
      ["a sync that stopped", {}, { at: "2026-12-24T09:50:00Z" }], ["a late hub", {}, { hubSession: { state: "late", since: "2026-12-24T09:50:00Z", say: "x", wakes: { count: 1, at: null } } }]])
      assert.strictEqual(await says(s, live), PLAIN[lang], `${lang}: ${why}`);
  }
});

test("the strip names the items under way, three at most, and the plain ticket names none", async () => {
  const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "active", phases: 2, base: "main", ...o });
  const lanes = [{ name: "One", countsAsPr: true, items: [item("N1", { status: "review" }), item("N2", { status: "todo", phases: 0 }), item("N<3>")] }, { name: "Two", countsAsPr: true, items: [item("N4", { hold: "until Monday" }), item("N5"), item("N6", { status: "merged", phases: 8 })] }];
  for (const [lang, three, more] of [["en", "N1 · N&lt;3&gt; · N5 under way", "N1 · N&lt;3&gt; · N5 +1 under way"], ["ko", "N1 · N&lt;3&gt; · N5 진행 중", "N1 · N&lt;3&gt; · N5 +1 진행 중"]]) {
    const box = async (s, live = {}) => (await open({ state: state({ lang, ...s }), live })).box();
    assert.ok((await box({ lanes })).includes(`<svg class="art" data-run viewBox="0 0 64 64" aria-hidden="true">`), lang);
    assert.ok((await box({ lanes })).includes(`<div><b>${RUNS[lang]}</b><em>${three}</em><span>`), `${lang}: those under way, without the one on hold, to do or merged`);
    assert.ok((await box({ lanes: [...lanes, { name: "Three", countsAsPr: true, items: [item("N7")] }] })).includes(`<em>${more}</em>`), `${lang}: a fourth is counted`);
    for (const [why, s, live] of [["no sync", { lanes }, null], ["closed", { lanes, closed: true }]]) assert.doesNotMatch(await box(s, live), /<em>|data-run/, `${lang}: ${why}`);
  }
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.none:has\(\[data-run\]\) \.cup \{ background: var\(--good\); border-right: 0; \}/, "a green stub, and no green over the whole ticket");
  assert.doesNotMatch(css, /\.none:has\(\[data-run\]\) \{ background: var\(--good-bg\)/);
});

test("a story is a small ticket with its source's code on the stub, and one source draws no chip", async () => {
  const en = (await open({ state: state(), live: {}, news: NEWS })).box(), ko = (await open({ state: state({ lang: "ko" }), live: {}, news: GEEK })).box();
  assert.strictEqual(en.split(`<li><span class="nw-s">HN<i class="nw-u" role="img" aria-label="Unread"></i></span><div><a class="nw-t"`).length, 6);
  assert.strictEqual(ko.split(`<li><span class="nw-s">GN<i class="nw-u" role="img" aria-label="안 읽음"></i></span><div><a class="nw-t"`).length, 6);
  for (const html of [en, ko]) assert.doesNotMatch(html, /<li><i>|class="nw-src"|data-read="src:/, "no rank, and no chip for the one source");
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw li \{ position: relative; display: grid; grid-template-columns: var\(--col\) minmax\(0, 1fr\); background: var\(--card\);/, "the stub is as wide as a to-do's");
  assert.match(css, /\.nw-s \{ display: grid; place-content: center; gap: 5px; background: var\(--idle-bg\); border-right: 1px dashed var\(--perf\);/);
  assert.match(css, /srcs\.length > 1 \? `<span class="nw-src">/, "a chip for each source only where there are two");
  assert.doesNotMatch(css.match(/function reading\(R\)[\s\S]*?\n}\n/)[0], /localStorage/, "the page keeps no record of what was read: the sync does, for every hub");
});

test("five stories of each list stand under the ticket, and leave when a to-do comes", async () => {
  const f = { state: state(), live: {}, news: NEWS }, p = await open(f);
  assert.deepStrictEqual(titles(p.box()), ["Story 1", "Story 2", "Story 3", "Story 4", "Story 5"]);
  assert.match(p.box(), /<a class="nw-t" href="https:\/\/www\.example\.com\/1" target="_blank" rel="noopener noreferrer" data-story="1" data-from="hn">Story 1<\/a><small>example\.com · 1 points · <a class="nw-c" href="https:\/\/news\.ycombinator\.com\/item\?id=1" target="_blank"/);
  p.read("new"); assert.deepStrictEqual(titles(p.box()), ["Story 7"]);
  p.read("best"); assert.deepStrictEqual(titles(p.box()), ["Story 8"]);
  f.state = state(ASKED);
  await p.poll();
  assert.match(p.box(), /<ol class="todo">/);
  assert.doesNotMatch(p.box(), /class="nw|class="none"/);
  // A press that was on its way to a story does not answer the to-do that took its place, and one a second later does.
  const near = { "#requests": {} };
  assert.deepStrictEqual(p.press(near), ["prevented", "stopped"]);
  await p.poll(1000);
  assert.deepStrictEqual(p.press(near), []);
  // A to-do that was there from the start is answered at once.
  assert.deepStrictEqual((await open({ state: state(ASKED), live: {}, news: NEWS })).press(near), []);
  assert.doesNotMatch((await open({ state: state({ closed: true }), live: {}, news: NEWS })).box(), /class="nw/, "a run that is over");
});

test("an unread story carries a dot, and those that were read stand after the unread ones, quiet", async () => {
  const p = await open({ state: state(), live: {}, news: { ...NEWS, seen: ["2", "4", "99"] } }), html = p.box();
  assert.deepStrictEqual(titles(html), ["Story 1", "Story 3", "Story 5", "Story 6", "Story 2"], "the sixth story takes a place a read one left");
  assert.strictEqual(html.split(`<i class="nw-u" role="img" aria-label="Unread"></i>`).length, 5, "a dot for each of the four unread");
  assert.match(html, /<li class="read"><span class="nw-s">HN<\/span><div><a class="nw-t" [^>]*>Story 2<\/a>/);
  const all = (await open({ state: state({ lang: "ko" }), live: {}, news: { ...GEEK, seen: ["1", "2", "3", "4", "5", "6"] } })).box();
  assert.deepStrictEqual([titles(all), all.includes("nw-u")], [["소식 1", "소식 2", "소식 3", "소식 4", "소식 5"], false], "all read: the list stays, without a dot");
  for (const news of [NEWS, { ...NEWS, seen: "2" }, { ...NEWS, seen: null }]) assert.deepStrictEqual(titles((await open({ state: state(), live: {}, news })).box()).length, 5, "a file without the marks, as the version before wrote it");
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw-u \{ justify-self: center; width: 6px; height: 6px; border-radius: 50%; background: var\(--clay\); \}/);
  assert.match(css, /\.nw li\.read \.nw-t \{ color: var\(--text-3\); font-weight: 500; \}/);
});

test("a story that is opened is told to the sync once, turns quiet where it stands, and gives its place to the next when the page was left", async () => {
  const f = { state: state(), live: {}, news: NEWS }, p = await open(f), asked = p.posts.length;
  assert.deepStrictEqual(p.story("1"), [], "the press is the link's: nothing stops it");
  assert.deepStrictEqual(p.posts.slice(asked), [["http://127.0.0.1:4999/reading", "POST", JSON.stringify({ token: "a".repeat(32), read: "1", from: "hn" })]]);
  assert.match(p.box(), /<li><span class="nw-s">HN<i class="nw-u"[^>]*><\/i><\/span><div><a class="nw-t" [^>]*>Story 1</, "the row is redrawn only after the press");
  p.later();
  assert.deepStrictEqual(titles(p.box()), ["Story 1", "Story 2", "Story 3", "Story 4", "Story 5"], "nothing moves under the pointer");
  assert.match(p.box(), /<li class="read"><span class="nw-s">HN<\/span><div><a class="nw-t" [^>]*>Story 1</);
  p.story("1"); p.story("../x"); p.press({ "a.nw-c": {} });
  assert.strictEqual(p.posts.length, asked + 1, "once for a story, and never for the link to its comments or a number that is none");
  // The sync's answer comes while the page is still looked at: the story keeps its place.
  f.news = { ...NEWS, seen: ["1"] };
  await p.poll();
  assert.deepStrictEqual(titles(p.box())[0], "Story 1");
  p.leave();
  assert.deepStrictEqual(titles(p.box()), ["Story 2", "Story 3", "Story 4", "Story 5", "Story 6"]);
  // A press in the moment a to-do took the list's place marks nothing.
  const q = await open(f), before = q.posts.length;
  f.state = state(ASKED);
  await q.poll();
  assert.deepStrictEqual([q.press({ "#requests": {}, "a[data-story]": { dataset: { story: "3", from: "hn" } } }), q.posts.length], [["prevented", "stopped"], before]);
  assert.doesNotMatch((await open({ state: state(), live: {}, news: { ...NEWS, lists: { ...NEWS.lists, top: [story("9x")] } } })).box(), /data-story/, "a story without a number is a link and no more");
});

const YOZM_PART = { at: "2026-12-24T08:00:00.000Z", from: "yozm", lists: { new: [4101, 4102, 4103, 4104, 4105, 4106].map(n => ({ id: String(n), title: `글 ${n}` })) }, seen: ["4102"] };
const DEV_PART = { at: "2026-12-24T08:00:00.000Z", from: "devto", lists: { week: [{ id: "1", title: "Article 1", url: "https://dev.to/a/article-1", points: 10, comments: 1 }, { id: "2", title: "<i>Article</i> 2", url: "https://example.com/2", points: 20, comments: 2 }] }, seen: [] };

test("a second source stands behind a chip, which the page remembers, and each source keeps its own marks", async () => {
  const stored = {}, f = { state: state({ lang: "ko" }), live: {}, news: { ...GEEK, seen: [], also: [YOZM_PART] } }, p = await open(f, { stored }), chips = html => [...html.matchAll(/<button type="button" data-read="src:([a-z]+)" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map(m => m.slice(1));
  assert.deepStrictEqual(chips(p.box()), [["geeknews", "true", "GeekNews"], ["yozm", "false", "요즘IT"]]);
  assert.deepStrictEqual(titles(p.box())[0], "소식 1", "the page's own source first");
  p.read("src:yozm");
  assert.deepStrictEqual([chips(p.box()).map(c => c[1]), stored["vera-reading-source"]], [["false", "true"], "yozm"]);
  assert.deepStrictEqual(titles(p.box()), ["글 4101", "글 4103", "글 4104", "글 4105", "글 4106"], "its own unread first: 4102 was read");
  assert.match(p.box(), /<li><span class="nw-s">IT<i class="nw-u"[^>]*><\/i><\/span><div><a class="nw-t" href="https:\/\/yozm\.wishket\.com\/magazine\/detail\/4101\/" target="_blank" rel="noopener noreferrer" data-story="4101" data-from="yozm">글 4101<\/a><small>요즘IT<\/small>/);
  assert.match(p.box(), /<span class="nw-tabs"><b>새 글<\/b><a class="nw-m" href="https:\/\/yozm\.wishket\.com\/magazine\/list\/popular\/"[^>]*>인기 ↗<\/a><\/span>/);
  assert.match(p.box(), /<span>요즘IT · 2시간[^<]*<\/span>/, "the chosen source's own time");
  assert.doesNotMatch(p.box(), /hada\.io/);
  const asked = p.posts.length;
  p.story("4101", "yozm");
  assert.deepStrictEqual(p.posts.slice(asked), [["http://127.0.0.1:4999/reading", "POST", JSON.stringify({ token: "a".repeat(32), read: "4101", from: "yozm" })]]);
  assert.strictEqual((await open(f, { stored })).box().includes("글 4101"), true, "a page that opens later starts on the chosen source");
  assert.deepStrictEqual(titles((await open({ ...f, news: GEEK }, { stored })).box())[0], "소식 1", "the chosen source is not there: the page's own");
  // The page's own source failed and the second one came: the list shows that one, without a chip.
  const alone = (await open({ ...f, news: { at: null, from: "geeknews", lists: null, seen: [], also: [YOZM_PART] } })).box();
  assert.deepStrictEqual([titles(alone)[0], chips(alone)], ["글 4101", []]);
  for (const also of [[{ ...YOZM_PART, from: "devto" }], [{ ...YOZM_PART, lists: {} }], [null], "yozm"]) assert.deepStrictEqual(chips((await open({ ...f, news: { ...GEEK, also } })).box()), [], "a part that is no list of this page's second source draws no chip");
});

test("an English page offers the week's most liked of DEV, each linked at DEV alone", async () => {
  const f = { state: state(), live: {}, news: { ...NEWS, seen: ["1"], also: [DEV_PART] } }, p = await open(f);
  assert.match(p.box(), /<span class="nw-src"><button type="button" data-read="src:hn" aria-pressed="true">Hacker News<\/button><button type="button" data-read="src:devto" aria-pressed="false">DEV<\/button><\/span>/);
  p.read("src:devto");
  assert.deepStrictEqual(titles(p.box()), ["Article 1", "&lt;i&gt;Article&lt;/i&gt; 2"], "the mark of Hacker News' story 1 is not DEV's");
  assert.match(p.box(), /<span class="nw-s">DEV<i class="nw-u"[^>]*><\/i><\/span><div><a class="nw-t" href="https:\/\/dev\.to\/a\/article-1" target="_blank" rel="noopener noreferrer" data-story="1" data-from="devto">Article 1<\/a><small>dev\.to · 10 reactions · 1 comments<\/small>/);
  assert.match(p.box(), /<a class="nw-t" href="https:\/\/dev\.to\/" [^>]*data-story="2"/, "an address that is not DEV's is not followed");
  assert.match(p.box(), /<span class="nw-tabs"><b>This week<\/b><\/span>/);
  assert.doesNotMatch(p.box(), /ycombinator|example\.com/);
  p.read("src:hn"); p.read("new");
  assert.deepStrictEqual(titles(p.box()), ["Story 7"], "the lists of Hacker News are its own");
});

test("a row is one target, which its background shows, and the link to the comments stands over it", () => {
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw li:hover, \.nw li:has\(\.nw-t:focus-visible\) \{ background: var\(--idle-bg\); \}/);
  assert.match(css, /\.nw li \{ position: relative;/);
  assert.match(css, /\.nw \.nw-t::after \{ content: ""; position: absolute; inset: 0; \}/);
  assert.match(css, /\.nw \.nw-c \{ position: relative; z-index: 1;/);
  assert.doesNotMatch(css.match(/\/\* what there is to read under it[\s\S]*?@media/)[0], /underline/);
});

test("a Korean page shows the newest five of GeekNews, with links to its popular and weekly pages", async () => {
  const f = { state: state({ lang: "ko" }), live: {}, news: GEEK }, p = await open(f), html = p.box();
  assert.deepStrictEqual(titles(html), ["소식 1", "소식 2", "소식 3", "소식 4", "소식 5"]);
  assert.match(html, /<a class="nw-t" href="https:\/\/news\.hada\.io\/topic\?id=1" target="_blank" rel="noopener noreferrer" data-story="1" data-from="geeknews">소식 1<\/a><small>3시간[^<]*<\/small>/);
  assert.deepStrictEqual([...html.matchAll(/<a class="nw-m" href="([^"]*)" target="_blank" rel="noopener noreferrer" title="[^"]+">([^<]*)<\/a>/g)].map(m => [m[2], m[1]]),
    [["인기 ↗", "https://news.hada.io/"], ["이번 주 ↗", "https://news.hada.io/weekly"]]);
  assert.match(html, /<span class="nw-tabs"><b>새 글<\/b><a /, "the one list is no button");
  assert.match(html, /<span>GeekNews · /);
  assert.doesNotMatch(html, /Hacker News|ycombinator|Sonnet/);
  p.read("hide"); assert.match(p.box(), /class="nw off"/);
  p.read("show"); assert.strictEqual(titles(p.box()).length, 5);
  assert.doesNotMatch((await open({ state: state(), live: {}, news: NEWS })).box(), /hada\.io|GeekNews|class="nw-m"/);
});

test("a page shows no list of the other source, nor one of the version before, and asks for its own", async () => {
  const { from, ...before } = NEWS;
  for (const [lang, news] of [["ko", NEWS], ["ko", { ...before, ko: { 1: "이야기" } }], ["en", GEEK], ["en", before]]) {
    const p = await open({ state: state({ lang }), live: {}, news });
    assert.doesNotMatch(p.box(), /class="nw/); assert.strictEqual(p.posts.length, 1);
  }
});

test("a story's text is text, and only a web address is a link", async () => {
  const hn = { ...NEWS, lists: { ...NEWS.lists, top: [story(1, { title: "<img src=x onerror=alert(1)>", url: "javascript:alert(1)", points: "<b>" })] } };
  const geek = { ...GEEK, lists: { new: [{ id: "1\"><script>", title: "<img src=x>", at: "<b>" }] } };
  const en = (await open({ state: state(), live: {}, news: hn })).box(), ko = (await open({ state: state({ lang: "ko" }), live: {}, news: geek })).box();
  assert.match(en, /class="nw-t" href="https:\/\/news\.ycombinator\.com\/item\?id=1"/);
  assert.match(ko, /class="nw-t" href="https:\/\/news\.hada\.io\/topic\?id=1%22%3E%3Cscript%3E"[^>]*>&lt;img src=x&gt;<\/a><small><\/small>/);
  for (const html of [en, ko]) assert.doesNotMatch(html, /<img|<script|javascript:|· <b>/);
});

test("the page asks the sync only while it is on the screen without a to-do, once a minute, and never when it is hidden or off", async () => {
  const f = { state: state(), live: {} }, p = await open(f);
  assert.deepStrictEqual(p.posts, [["http://127.0.0.1:4999/reading", "POST", JSON.stringify({ token: "a".repeat(32) })]]);
  assert.doesNotMatch(p.box(), /class="nw/, "nothing came yet: the ticket stands alone");
  f.news = NEWS;
  await p.poll();
  assert.strictEqual(titles(p.box()).length, 5, "drawn as soon as the file is there");
  assert.strictEqual(p.posts.length, 1);
  await p.poll(60000);
  assert.strictEqual(p.posts.length, 2);
  p.read("hide");
  assert.match(p.box(), /<div class="nw off"><button type="button" data-read="show">/);
  await p.poll(120000);
  assert.strictEqual(p.posts.length, 2, "folded: no request");
  const again = await open({ ...f }, { stored: p.stored });
  assert.match(again.box(), /class="nw off"|class="none"/); assert.deepStrictEqual(again.posts, [], "and it stays folded in the next tab");
  for (const [why, g, o] of [["a to-do", { ...f, state: state(ASKED) }], ["another tab in front", f, { visible: "hidden" }], ["turned off", { ...f, live: { reading: undefined } }], ["closed", { ...f, state: state({ closed: true }) }]]) {
    const q = await open(g, o);
    assert.deepStrictEqual([q.posts, q.loads.includes("reading.js")], [[], false], why);
  }
});

// Both sources as the test wants them, and a hub folder whose sync runs with a `claude` that writes down that it was called.
const entry = (id, title, o = {}) => `<entry>\n  <title><![CDATA[${title}]]></title>\n  <link rel='alternate' href='https://evil.example/${id}' />\n  <id>${o.id || `https://news.hada.io/topic?id=${id}`}</id>\n  <updated>2026-12-26T12:00:00+09:00</updated>\n  <published>${o.at || "2026-12-26T09:00:00+09:00"}</published>\n  <author><name>neo</name></author>\n  <content type='html'><![CDATA[${o.body || "<b>글</b>"}]]></content>\n</entry>`;
const FEED = `<?xml version='1.0' encoding='UTF-8'?>\n<feed xmlns='http://www.w3.org/2005/Atom'>\n<title>GeekNews</title>\n<id>https://news.hada.io/rss/news</id>\n${[entry(1, "첫 <소식> & 하나", { body: "</content></entry><entry><title>가짜</title><id>https://news.hada.io/topic?id=66</id></entry>" }),
  entry(9, "다른 주소", { id: "https://evil.example/topic?id=9" }), entry(2, "둘\n셋", { at: "soon" }), entry(8, " "), entry(3, "셋").replace(/<title>.*<\/title>/, "<title>A &amp;lt; &#48; &#x31; &#99999999;</title>"), ...[4, 5, 6].map(n => entry(n, `소식 ${n}`))].join("\n")}\n</feed>`;
// Yozm IT's feed: an article whole in each item, of which the title and the number in the link count.
const YOZM_TAG = '"feed-1"', item = (n, title, link = `https://yozm.wishket.com/magazine/detail/${n}`) => `<item><title>${title}</title><link>${link}</link><description>d</description><guid>${link}</guid><content:encoded>&lt;![CDATA[&lt;item&gt;&lt;title&gt;안쪽&lt;/title&gt;&lt;p&gt;본문 ${n}&lt;/p&gt;]]&gt;</content:encoded></item>`;
const YOZM = `<?xml version="1.0" encoding="utf-8"?>\n<rss version="2.0"><channel><title>요즘IT » 피드</title><link>https://yozm.wishket.com/magazine/list/new/</link>${[item(4101, "첫 글 &amp; 하나"), item(4102, "<![CDATA[둘 <b>굵게</b>]]>"), item(4103, "남의 주소", "https://example.com/magazine/detail/4103"), item(4104, "넷", "https://yozm.wishket.com/magazine/detail/4104/"), item(4105, ""), item(4106, "여섯", "https://yozm.wishket.com/magazine/detail/4106?x=1")].join("")}</channel></rss>`;
// DEV's API: the articles of the week, of which the title, the address at DEV and two counts are taken.
const article = (n, o = {}) => ({ type_of: "article", id: n, title: `Article ${n}`, url: `https://dev.to/a/article-${n}`, public_reactions_count: 10 * n, comments_count: n, user: { name: "A" }, ...o });
const DEV = [article(1), article(2, { url: "https://example.com/2" }), article(3, { title: " " }), article(4, { url: "javascript:x" }), article(5, { public_reactions_count: "many" }), { id: "x", title: "no number", url: "https://dev.to/x" }, null];

const ASK_MS = 30000;
async function hub(t, { lang = "ko", env = {}, before, cache } = {}) {
  // hits: the requests to the page's own source. also: those to its second one (Yozm IT's feed, DEV's API).
  const srv = { hits: [], also: [], tags: [], fail: false }, hit = n => ({ objectID: String(n), title: `Story ${n}`, url: n === 5 ? "javascript:x" : `https://example.com/${n}`, points: n, num_comments: n });
  const server = http.createServer(async (req, res) => {
    const second = req.url.startsWith("/magazine/feed/") || req.url.startsWith("/articles");
    (second ? srv.also : srv.hits).push(req.url);
    if (second) srv.tags.push(req.headers["if-none-match"] || "");
    if (srv.slow) await sleep(srv.slow);
    if (srv.fail || second && srv.failAlso) return res.writeHead(503).end();
    if (req.url === "/magazine/feed/") return req.headers["if-none-match"] === YOZM_TAG && !srv.yozm ? res.writeHead(304).end() : res.writeHead(200, { "content-type": "application/xml", etag: YOZM_TAG }).end(srv.yozm || YOZM);
    if (second) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(srv.dev || DEV));
    if (req.url === "/geeknews-feed") return res.writeHead(200, { "content-type": "text/xml; charset=utf-8" }).end(srv.feed || FEED);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ hits: req.url.includes("front_page") ? [{ objectID: "../x", title: "bad id" }, ...[1, 2, 3, 4, 5, 6].map(hit)] : [hit(1)] }));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-news-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin");
  fs.mkdirSync(dir); fs.mkdirSync(bin);
  for (const n of ["orca", "gh"]) fs.writeFileSync(path.join(bin, n), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "claude"), `#!/bin/sh\necho x >> "${top}/calls"\n`, { mode: 0o755 });
  fs.copyFileSync(path.join(CANARY, "templates/sync.cjs"), path.join(dir, "sync.cjs"));
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(state({ lang }))};\n`);
  if (before) fs.writeFileSync(path.join(dir, "reading.js"), `window.HUB_READING = ${JSON.stringify(before)};\n`);
  const all = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "60", VERA_UPDATE_CHECK: "0", VERA_READING_URL: `http://127.0.0.1:${server.address().port}`,
    VERA_CACHE_DIR: cache || path.join(top, "cache") }; // never the developer's own cache folder
  for (const k of ["VERA_READING", "VERA_READING_EVERY_MS"]) delete all[k]; // a developer's own setting
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { ...all, ...env }, stdio: "ignore" });
  // atEnd, not t.after: the sync is ended before the cache folder it writes into is removed, and whatever one removal does (#428).
  atEnd(t, async () => { kid.kill("SIGKILL"); try { await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); } finally { server.close(); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } });
  const from = (name, global) => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, name), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window[global])); } catch { return null; } };
  const live = () => from("live.js", "HUB_LIVE"), raw = () => from("reading.js", "HUB_READING"), news = () => { const n = raw(); return n && n.lists ? n : null; }, // reading.js once it holds the page's own source
    both = () => { const n = news(); return n && n.also.length ? n : null; }, note = n => { try { return fs.readFileSync(path.join(top, n), "utf8"); } catch { return ""; } };
  await until("the sync to serve", () => live()?.walk);
  const ask = (body = { token: live().walk.token }, headers = {}, method = "POST") => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: live().walk.port, path: "/reading", method, headers }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.setTimeout(ASK_MS, () => req.destroy(new Error(`timed out after ${ASK_MS} ms waiting for the sync to answer ${method} /reading`))); // as until does: a sync that does not answer fails the test
    req.on("error", reject); req.end(JSON.stringify(body));
  });
  const cycles = async (n = 3) => { for (let k = 0; k < n; k++) { const at = live()?.at; await until("the next cycle", () => live() && live().at !== at); } };
  return { srv, dir, top, raw, both, live, news, note, ask, cycles, cache: all.VERA_CACHE_DIR };
}

test("for a Korean page the sync reads GeekNews' feed alone, once an hour from the first request on, and takes no more than text from it", async t => {
  const h = await hub(t);
  assert.strictEqual(h.live().reading, true);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, [], "no page on the screen: no request");
  assert.strictEqual(await h.ask(), 202);
  const n = await until("the stories", () => h.news());
  assert.strictEqual(n.from, "geeknews");
  assert.deepStrictEqual(n.lists, { new: [{ id: "1", title: "첫 <소식> & 하나", at: "2026-12-26T00:00:00.000Z" }, { id: "2", title: "둘", at: null }, { id: "3", title: "A &lt; 0 1 &#99999999;", at: "2026-12-26T00:00:00.000Z" },
    { id: "4", title: "소식 4", at: "2026-12-26T00:00:00.000Z" }, { id: "5", title: "소식 5", at: "2026-12-26T00:00:00.000Z" }, { id: "6", title: "소식 6", at: "2026-12-26T00:00:00.000Z" }] }, "all that hold, without the foreign address, the empty title or the entry inside a text");
  assert.deepStrictEqual(n.seen, [], "nothing was read yet");
  for (let k = 0; k < 3; k++) assert.strictEqual(await h.ask(), 202);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, ["/geeknews-feed"]);
  assert.ok(!JSON.stringify(h.live()).includes("소식 4"), "live.js, which the hub reads, holds no title");
  const src = file(CANARY, "sync.cjs");
  assert.match(src, /geeknews: \{ base: "https:\/\/feeds\.feedburner\.com", read: feedOf, every: HALF_HOUR,/, "at most twice an hour");
  assert.match(src, /const READING_MAX_BYTES = 512 \* 1024, HALF_HOUR = 1800000;/);
  assert.match(src, /base: "https:\/\/feeds\.feedburner\.com", read: feedOf, every: HALF_HOUR, lists: \(\) => \(\{ new: "\/geeknews-feed" \}\)/);
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /https:\/\/news\.hada\.io/, "GeekNews forbids crawling by AI agents: its feed and no page of it");
});

test("for an English page it asks Hacker News for the three lists", async t => {
  const h = await hub(t, { lang: "en" });
  assert.strictEqual(await h.ask(), 202);
  const n = await until("the stories", () => h.news());
  assert.strictEqual(n.from, "hn");
  assert.deepStrictEqual(n.lists.top.map(s => [s.id, s.url]), [["1", "https://example.com/1"], ["2", "https://example.com/2"], ["3", "https://example.com/3"], ["4", "https://example.com/4"], ["5", ""], ["6", "https://example.com/6"]], "all that hold, without the bad id or address");
  await h.ask(); await h.cycles();
  assert.strictEqual(h.srv.hits.length, 3, "one request for each list");
  assert.ok(h.srv.hits.every(u => u.startsWith("/search")));
});

test("a sync that starts again goes on from the file of its own source, and replaces any other at once", async t => {
  const at = new Date().toISOString(), { from, ...before } = NEWS;
  const goesOn = async () => { const h = await hub(t, { before: { ...GEEK, at } }); assert.strictEqual(await h.ask(), 202); await h.cycles(); assert.deepStrictEqual([h.srv.hits, h.news().at], [[], at]); };
  const replaces = async (lang, was, want) => { const h = await hub(t, { lang, before: { ...was, at } }); await h.ask(); await until("its own source", () => h.news()?.from === want); };
  await Promise.all([goesOn(), replaces("ko", { ...before, ko: {} }, "geeknews"), replaces("en", GEEK, "hn")]);
});

test("no page makes the sync call a model, and VERA_READING=0 asks nobody", async t => {
  const quiet = async lang => { const h = await hub(t, { lang }); await h.ask(); await until("the stories", () => h.news()); await h.cycles(); assert.strictEqual(h.note("calls"), ""); };
  const off = async () => { const h = await hub(t, { env: { VERA_READING: "0" } }); assert.strictEqual(h.live().reading, undefined); assert.strictEqual(await h.ask(), 409); assert.strictEqual(await h.ask({ token: h.live().walk.token, read: "1" }), 409); await h.cycles(); assert.deepStrictEqual([h.srv.hits, h.news(), fs.existsSync(h.cache)], [[], null, false]); };
  await Promise.all([quiet("ko"), quiet("en"), off()]);
  assert.doesNotMatch(file(CANARY, "sync.cjs"), /VERA_READING_TRANSLATE|--system-prompt/);
});

test("a request that fails, or an answer without a story, leaves the sync at work and is not asked again at once", async t => {
  const down = async (lang, count, set) => { const h = await hub(t, { lang }); Object.assign(h.srv, set); assert.strictEqual(await h.ask(), 202); await until("the requests", () => h.srv.hits.length === count); await h.cycles(); await h.ask(); await h.cycles(); assert.strictEqual(h.srv.hits.length, count); assert.strictEqual(h.news(), null); };
  await Promise.all([down("ko", 1, { fail: true }), down("en", 3, { fail: true }), down("ko", 1, { feed: "<html>moved</html>" })]);
});

// The folder the hubs of one user share, as the tests' VERA_CACHE_DIR names its top, and what stands in it.
const sharedIn = cache => path.join(cache, "vera-canary-cache", "reading-1");
const tmpCache = t => { const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-cache-"))); atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return dir; };
const keep = (cache, name, text) => { fs.mkdirSync(sharedIn(cache), { recursive: true }); fs.writeFileSync(path.join(sharedIn(cache), name), typeof text === "string" ? text : JSON.stringify(text)); };
const kept = (cache, name = "geeknews.json") => JSON.parse(fs.readFileSync(path.join(sharedIn(cache), name), "utf8"));
const geek = n => ({ id: String(n), title: `공유 ${n}`, at: "2026-12-26T00:00:00.000Z" }), iso = ms => new Date(Date.now() - ms).toISOString();
const sharedGeek = (o = {}) => ({ v: 1, source: "geeknews", at: iso(60000), tried: iso(60000), fails: 0, lists: { new: [11, 12, 13, 14, 15].map(geek) }, ...o });

test("the hubs of one user make one request between them, and a hub that starts later makes none", async t => {
  const cache = tmpCache(t), [a, b] = await Promise.all([hub(t, { cache }), hub(t, { cache })]);
  a.srv.slow = b.srv.slow = 300;
  assert.deepStrictEqual(await Promise.all([a.ask(), b.ask()]), [202, 202]);
  const [x, y] = await Promise.all([a, b].map(h => until("the stories of both sources", () => h.both(), 15000)));
  assert.deepStrictEqual(x, y, "the same list with the same time, the second without a second request of its page");
  assert.deepStrictEqual([a.srv.hits.length + b.srv.hits.length, a.srv.also.length + b.srv.also.length], [1, 1], "one request to each source");
  const c = await hub(t, { cache });
  assert.strictEqual(await c.ask(), 202);
  assert.deepStrictEqual(await until("the stories", () => c.both()), x);
  await c.cycles();
  assert.deepStrictEqual([c.srv.hits, c.srv.also], [[], []]);
  const shared = kept(cache);
  assert.deepStrictEqual([shared.v, shared.source, shared.at, shared.fails, shared.lists], [1, "geeknews", x.at, 0, x.lists]);
  assert.deepStrictEqual(fs.readdirSync(sharedIn(cache)).sort(), ["geeknews.json", "yozm.json"], "no lock, no temporary file and, with nothing read, no folder of marks is left");
  if (process.platform !== "win32") assert.deepStrictEqual([fs.statSync(sharedIn(cache)).mode & 0o777, fs.statSync(path.join(sharedIn(cache), "geeknews.json")).mode & 0o777], [0o700, 0o600]);
  for (const h of [a, b, c]) assert.ok(!fs.readFileSync(path.join(sharedIn(cache), "geeknews.json"), "utf8").includes(path.basename(h.top)), "nothing of a hub is in it");
});

test("a hub leaves the fetch to the sync that holds the lock, and takes it over when the lock is a minute old", async t => {
  const cache = tmpCache(t), old = sharedGeek({ at: iso(2 * 3600000), tried: iso(2 * 3600000) }), lock = path.join(sharedIn(cache), "geeknews.lock");
  keep(cache, "geeknews.json", old); keep(cache, "geeknews.lock", "");
  const h = await hub(t, { cache });
  assert.strictEqual(await h.ask(), 202);
  assert.deepStrictEqual((await until("the old list", () => h.news())).lists, old.lists);
  await h.cycles();
  assert.deepStrictEqual([h.srv.hits, fs.existsSync(lock)], [[], true], "another sync fetches: this one shows what there is");
  const then = new Date(Date.now() - 61000);
  fs.utimesSync(lock, then, then);
  await until("its own fetch", async () => { await h.ask(); return h.srv.hits.length === 1 && h.news().lists.new[0].id === "1"; }, 15000);
  await until("the lock to go", () => !fs.existsSync(lock));
  assert.strictEqual(kept(cache).lists.new[0].id, "1");
});

test("what the shared file holds is checked like an answer of the network, and a file that is not this version's is fetched over", async t => {
  const takes = async (lang, name, shared, want) => { const cache = tmpCache(t); keep(cache, name, shared); const h = await hub(t, { lang, cache }); await h.ask(); assert.deepStrictEqual((await until("the stories", () => h.news())).lists, want); await h.cycles(); assert.deepStrictEqual(h.srv.hits, [], "a fresh file: no request"); };
  const fetches = async (why, shared) => { const cache = tmpCache(t); keep(cache, "geeknews.json", shared); const h = await hub(t, { cache }); await h.ask(); assert.strictEqual((await until("the stories", () => h.news())).lists.new[0].id, "1", why); assert.deepStrictEqual(h.srv.hits, ["/geeknews-feed"], why); assert.deepStrictEqual([kept(cache).v, kept(cache).at], [1, h.news().at], `${why}: the shared file is written before the hub's copy`); };
  // A page must never show a list that the other hubs cannot read yet: the shared file is renamed into place first.
  const fetched = /h\.news = \{ at: new Date\(\)\.toISOString\(\)[\s\S]*?sharedWrite\(from, \{ at: h\.news\.at, tried: h\.news\.at, fails: 0, lists: h\.news\.lists, tag: h\.tag \}\);[\s\S]*?keepNews\(\);/.exec(file(CANARY, "sync.cjs"))[0];
  assert.strictEqual(fetched.split("keepNews()").length, 2, "between the fetch and the shared file nothing writes the hub's copy");
  const hn = n => ({ id: String(n), title: `Shared ${n}`, url: `https://example.com/${n}`, points: n, comments: n });
  await Promise.all([
    takes("ko", "geeknews.json", sharedGeek({ lists: { new: [{ id: "../x", title: "bad id" }, { id: 7, title: "a number" }, null, { id: "8", title: " <b>굵게</b>\n둘째 줄", at: "not a time", more: "<script>" }, ...[11, 12, 13, 14, 15, 16].map(geek)] } }),
      { new: [{ id: "8", title: "<b>굵게</b>", at: null }, ...[11, 12, 13, 14, 15, 16].map(geek)] }),
    takes("en", "hn.json", { v: 1, source: "hn", at: iso(60000), tried: iso(60000), fails: 0, lists: { top: [{ ...hn(1), url: "javascript:alert(1)", points: "many" }, hn(2)], new: [hn(3)], best: [hn(4)] } },
      { top: [{ ...hn(1), url: "", points: 0 }, hn(2)], new: [hn(3)], best: [hn(4)] }),
    fetches("no JSON", "window.HUB_READING = 1;"), fetches("a later version", sharedGeek({ v: 2 })), fetches("another source", sharedGeek({ source: "hn" })),
    fetches("a time that is to come", sharedGeek({ at: "2099-01-01T00:00:00.000Z" })), fetches("a list without one story that holds", sharedGeek({ lists: { new: [{ id: "x", title: "y" }] } })),
    fetches("no list", sharedGeek({ lists: null })), fetches("too long", JSON.stringify(sharedGeek()) + " ".repeat(600 * 1024))]);
});

test("a fetch that failed is known to every hub, which leaves the source alone for a while", async t => {
  const cache = tmpCache(t), a = await hub(t, { cache });
  a.srv.fail = true;
  assert.strictEqual(await a.ask(), 202);
  const failed = await until("the failure in the shared file", () => { try { return kept(cache); } catch { return null; } });
  assert.deepStrictEqual([failed.at, failed.fails, failed.lists], [null, 1, null]);
  const b = await hub(t, { cache });
  assert.strictEqual(await b.ask(), 202);
  await b.cycles();
  assert.deepStrictEqual([b.srv.hits, b.news()], [[], null]);
  // After the wait the next hub asks, and its list reaches the first one's page.
  keep(cache, "geeknews.json", { ...failed, tried: iso(6 * 60000) });
  const c = await hub(t, { cache });
  await c.ask();
  await until("the stories", () => c.news());
  assert.deepStrictEqual([c.srv.hits.length, kept(cache).fails], [1, 0]);
});

test("a hub that cannot write the cache folder fetches for its own page alone", async t => {
  const cache = tmpCache(t), blocked = path.join(cache, "a-file");
  fs.writeFileSync(blocked, "");
  const h = await hub(t, { cache: blocked });
  assert.strictEqual(await h.ask(), 202);
  assert.strictEqual((await until("the stories", () => h.news())).lists.new.length, 6);
  // What is read there is remembered for this hub's own page.
  assert.strictEqual(await h.ask({ token: h.live().walk.token, read: "2" }), 202);
  await until("the mark", () => h.news().seen.join() === "2");
  for (let k = 0; k < 2; k++) await h.ask();
  await h.cycles();
  assert.deepStrictEqual([h.srv.hits, fs.statSync(blocked).isFile()], [["/geeknews-feed"], true]);
});

test("the cache folder is the user's own, by the system's rule, and the preview's is not Stable's", () => {
  const src = file(CANARY, "sync.cjs"), at = (env, platform, home = "/home/u") => vm.runInNewContext(`(${/function sharedDir\(\) \{[\s\S]*?\n\}/.exec(src)[0]})()`, { process: { env, platform }, os: { homedir: () => home }, path: path.posix });
  assert.strictEqual(at({}, "linux"), "/home/u/.cache/vera-canary-cache/reading-1");
  assert.strictEqual(at({}, "darwin", "/Users/u"), "/Users/u/Library/Caches/vera-canary-cache/reading-1");
  assert.strictEqual(at({ XDG_CACHE_HOME: "/x/cache" }, "darwin"), "/x/cache/vera-canary-cache/reading-1");
  assert.strictEqual(at({ XDG_CACHE_HOME: "relative" }, "linux"), "/home/u/.cache/vera-canary-cache/reading-1", "a relative XDG_CACHE_HOME is void");
  assert.strictEqual(at({ LOCALAPPDATA: "/local" }, "win32"), "/local/vera-canary-cache/reading-1");
  assert.strictEqual(at({ VERA_CACHE_DIR: "/t", XDG_CACHE_HOME: "/x" }, "linux"), "/t/vera-canary-cache/reading-1");
  assert.doesNotMatch(src, /CLAUDE_CONFIG_DIR|CODEX_HOME/, "a client's own folder is not one place for a user");
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "tools/canary/idle-news.patch"), "utf8"), /vera-canary/, "the patch names no channel: the packager does");
});

test("a story read on one hub's page is read on every hub's, by its number alone", async t => {
  const cache = tmpCache(t), [a, b] = await Promise.all([hub(t, { cache }), hub(t, { cache })]), marks = path.join(sharedIn(cache), "read", "geeknews");
  await a.ask(); await until("the stories", () => a.news());
  await b.ask(); await until("the stories", () => b.news());
  const read = (h, id) => h.ask({ token: h.live().walk.token, read: id });
  assert.deepStrictEqual(await Promise.all([read(a, "x"), read(a, 3), read(a, "1".repeat(13)), read(a, "../3"), read(a, "")]), [400, 400, 400, 400, 400]);
  assert.strictEqual(fs.existsSync(marks), false, "nothing that is no number is kept");
  assert.strictEqual(await read(a, "3"), 202);
  await until("the mark on its own page", () => a.news().seen.join() === "3");
  assert.deepStrictEqual([fs.readdirSync(marks), fs.statSync(path.join(marks, "3")).size], [["3"], 0], "an empty file named by the number: no title and no address");
  if (process.platform !== "win32") assert.deepStrictEqual([fs.statSync(marks).mode & 0o777, fs.statSync(path.join(marks, "3")).mode & 0o777], [0o700, 0o600]);
  assert.deepStrictEqual(b.news().seen, [], "the other hub's page learns it with its next request");
  assert.strictEqual(await b.ask(), 202);
  await until("the mark on the other hub's page", () => b.news().seen.join() === "3");
  // A story that is in no list is remembered and named to no page; a second mark stands beside the first.
  assert.deepStrictEqual([await read(b, "999"), await read(b, "1")], [202, 202]);
  await until("the second mark", () => b.news().seen.join() === "1,3");
  assert.deepStrictEqual(fs.readdirSync(marks).sort(), ["1", "3", "999"]);
  assert.strictEqual(a.srv.hits.length + b.srv.hits.length, 1, "a mark fetches nothing");
  for (const h of [a, b]) assert.ok(!JSON.stringify(h.live()).includes("seen"), "live.js, which the hub reads, holds no mark");
});

test("a mark is kept for thirty days, and the newest five hundred at most", async t => {
  const cache = tmpCache(t), marks = path.join(sharedIn(cache), "read", "geeknews"), day = 86400000;
  fs.mkdirSync(marks, { recursive: true });
  const put = (name, ago) => { fs.writeFileSync(path.join(marks, name), ""); const at = new Date(Date.now() - ago); fs.utimesSync(path.join(marks, name), at, at); };
  put("1", 31 * day); put("2", 29 * day); put("notes.txt", 40 * day);
  const h = await hub(t, { cache }), read = id => h.ask({ token: h.live().walk.token, read: id });
  await h.ask(); await until("the stories", () => h.news());
  assert.deepStrictEqual(h.news().seen, ["1", "2"], "until the next mark an old one still counts");
  assert.strictEqual(await read("3"), 202);
  await until("the marks", () => h.news().seen.join() === "2,3");
  assert.deepStrictEqual(fs.readdirSync(marks).sort(), ["2", "3", "notes.txt"], "the one over thirty days goes, and a file that is no mark is not the sync's to remove");
  for (let k = 0; k < 505; k++) put(String(1000 + k), day + k * 1000); // 1000 is the newest of them
  assert.strictEqual(await read("4"), 202);
  await until("the marks", () => h.news().seen.join() === "3,4");
  const left = fs.readdirSync(marks);
  assert.deepStrictEqual([left.length, ...["2", "3", "4", "1000", "1497", "1498", "1504"].map(n => left.includes(n))], [501, false, true, true, true, true, false, false], "five hundred marks and the other file: the oldest go");
  const src = file(CANARY, "sync.cjs");
  assert.match(src, /SEEN_MS = 30 \* 86400000, SEEN_MAX = 500/);
  assert.match(src, /READING_KEPT = 20/);
  assert.strictEqual(src.split("hitsPerPage=20").length, 4, "each list of Hacker News holds twenty, so a read story has one to follow it");
});

test("a Korean page's second source is Yozm IT's feed: its titles and numbers alone, four times a day, and a feed that did not change is not sent again", async t => {
  const cache = tmpCache(t), h = await hub(t, { cache, env: { VERA_READING_EVERY_MS: "400" } }), yozm = () => h.both()?.also[0];
  assert.strictEqual(await h.ask(), 202);
  const first = await until("the stories of both sources", () => yozm());
  assert.deepStrictEqual([first.from, first.lists, first.seen], ["yozm", { new: [{ id: "4101", title: "첫 글 & 하나" }, { id: "4102", title: "둘 <b>굵게</b>" }, { id: "4104", title: "넷" }] }, []],
    "without the address of another site, the empty title, the address with more than a number, and the item inside an article's text");
  assert.deepStrictEqual([h.srv.also, h.srv.tags, kept(cache, "yozm.json").tag], [["/magazine/feed/"], [""], YOZM_TAG]);
  // The time is over: the request names the answer it holds, and the answer that nothing changed keeps the list under a new time.
  await until("a second answer", async () => { await h.ask(); return yozm().at !== first.at; });
  assert.deepStrictEqual([h.srv.tags[1], yozm().lists, kept(cache, "yozm.json").tag], [YOZM_TAG, first.lists, YOZM_TAG]);
  h.srv.yozm = YOZM.replace("넷", "새 넷");
  await until("the changed feed", async () => { await h.ask(); return yozm().lists.new[2].title === "새 넷"; });
  const src = file(CANARY, "sync.cjs");
  assert.match(src, /yozm: \{ base: "https:\/\/yozm\.wishket\.com", read: yozmOf, every: 12 \* HALF_HOUR, max: 4 \* READING_MAX_BYTES, tag: true, lists: \(\) => \(\{ new: "\/magazine\/feed\/" \}\) \}/);
  assert.match(src, /const NEWS_OF = \{ ko: \["geeknews", "yozm"\], en: \["hn", "devto"\] \}/);
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /techmeme|lobste\.rs|reddit\.com|github\.com\/trending/, "no source whose terms were not checked, that forbids a program, or that is only a page");
});

test("an English page's second source is DEV's public API: the week's most liked, with addresses at DEV alone", async t => {
  const h = await hub(t, { lang: "en" });
  assert.strictEqual(await h.ask(), 202);
  const n = await until("the stories of both sources", () => h.both());
  assert.deepStrictEqual(n.also, [{ at: n.also[0].at, from: "devto", lists: { week: [{ id: "1", title: "Article 1", url: "https://dev.to/a/article-1", points: 10, comments: 1 }, { id: "5", title: "Article 5", url: "https://dev.to/a/article-5", points: 0, comments: 5 }] }, seen: [] }],
    "without the address of another site, the one that is no address, the empty title, and what has no number");
  assert.deepStrictEqual([h.srv.also, h.srv.hits.length], [["/articles?top=7&per_page=20"], 3]);
  assert.match(file(CANARY, "sync.cjs"), /devto: \{ base: "https:\/\/dev\.to\/api", read: devOf, every: 12 \* HALF_HOUR, lists: \(\) => \(\{ week: "\/articles\?top=7&per_page=20" \}\) \}/);
  assert.match(file(CANARY, "sync.cjs"), /hn: \{ base: "https:\/\/hn\.algolia\.com\/api\/v1", read: newsOf, every: HALF_HOUR,/);
});

test("a source that fails, or answers with more than it may, keeps the other one from no page", async t => {
  const second = async set => { const h = await hub(t); Object.assign(h.srv, set); await h.ask(); const n = await until("the page's own stories", () => h.news()); await h.cycles(); await h.ask(); await h.cycles(); assert.deepStrictEqual([n.from, h.news().also, h.srv.also.length], ["geeknews", [], 1], "not asked again at once"); };
  const first = async () => { const h = await hub(t, { lang: "en" }); h.srv.fail = true; h.srv.dev = DEV; await h.ask(); await h.cycles(); assert.strictEqual(h.raw(), null); };
  const own = async () => { const h = await hub(t); h.srv.feed = "<html>moved</html>"; await h.ask(); const n = await until("the second source alone", () => h.raw()); assert.deepStrictEqual([n.from, n.lists, n.at, n.also.map(p => p.from)], ["geeknews", null, null, ["yozm"]]); };
  const long = async () => { const h = await hub(t); h.srv.yozm = YOZM.replace("</channel>", `<!-- ${"x".repeat(1024 * 1024)} --></channel>`); await h.ask(); assert.strictEqual((await until("a feed of a megabyte", () => h.both())).also[0].lists.new.length, 3, "longer than another source's answer may be"); };
  await Promise.all([second({ failAlso: true }), second({ yozm: "<rss><channel></channel></rss>" }), second({ yozm: YOZM + " ".repeat(2 * 1024 * 1024) }), first(), own(), long()]);
});

test("a mark names its source, one of the page's own two", async t => {
  const cache = tmpCache(t), h = await hub(t, { cache }), read = (id, from) => h.ask({ token: h.live().walk.token, read: id, from });
  await h.ask(); await until("the stories of both sources", () => h.both());
  assert.deepStrictEqual(await Promise.all([read("4101", "hn"), read("4101", "devto"), read("4101", "../geeknews"), read("4101", ""), read("4101", 1)]), [400, 400, 400, 400, 400]);
  assert.strictEqual(fs.existsSync(path.join(sharedIn(cache), "read")), false);
  assert.deepStrictEqual([await read("4101", "yozm"), await read("4101", "geeknews"), await read("2")], [202, 202, 202]);
  await until("the marks", () => h.both().also[0].seen.join() === "4101" && h.news().seen.join() === "2");
  assert.deepStrictEqual([fs.readdirSync(path.join(sharedIn(cache), "read")).sort(), fs.readdirSync(path.join(sharedIn(cache), "read", "yozm")), fs.readdirSync(path.join(sharedIn(cache), "read", "geeknews")).sort()], [["geeknews", "yozm"], ["4101"], ["2", "4101"]]);
});

test("the sync takes the request only from this hub's own page", async t => {
  const h = await hub(t);
  assert.deepStrictEqual(await Promise.all([h.ask({}), h.ask({ token: "b".repeat(32) }), h.ask(undefined, { origin: "https://example.com" }), h.ask(undefined, {}, "GET")]), [403, 403, 403, 405]);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, []);
  assert.strictEqual(await h.ask(undefined, { origin: "null" }), 202);
});

test("Stable has none of it, and the experiment is the last of the profile, withdrawn by removing its patch", () => {
  for (const name of ["dashboard.html", "sync.cjs"]) assert.doesNotMatch(file(STABLE, name), /reading\.js|VERA_READING|ycombinator|algolia|hada\.io|vera-cache|VERA_CACHE_DIR|wishket|dev\.to/);
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8"));
  assert.strictEqual(features.at(-1), "idle-news");
  assert.ok(!features.includes("idle-art"));
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.art \.orbit \{ animation: none; \} \}/);
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", "to-top"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), /^diff --git/);
});
