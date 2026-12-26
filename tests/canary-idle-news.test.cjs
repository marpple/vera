"use strict";
// The Canary experiment idle-news: with no to-do, the dashboard says that the hub works on by itself, where the page knows it,
// and shows something to read: five stories in each of three lists of Hacker News, or on a Korean page the five newest of GeekNews,
// from its feed. The page asks its sync.cjs for them (POST /reading), which fetches them once an hour into reading.js and calls no model.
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
const { sleep, until } = require("./helpers.cjs");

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
  const at = { now: Date.parse("2026-12-24T10:00:00Z") }, polls = [], clicks = [], posts = [], loads = [];
  const Clock = class extends Date { constructor(...a) { if (a.length) super(...a); else super(at.now); } static now() { return at.now; } };
  const files = { "state.js": ["HUB_STATE", () => f.state], "live.js": ["HUB_LIVE", () => f.live && { at: new Date(at.now).toISOString(), workers: {}, prs: {}, answers: [], walk: { port: 4999, token: "a".repeat(32) }, reading: true, ...f.live }], "reading.js": ["HUB_READING", () => f.news] };
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URL, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, Date: Clock,
    fetch: async (url, o) => { posts.push([url, o.method, o.body]); return { status: 202 }; }, localStorage: { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
    setInterval: (fn, ms) => { if (ms === 5000) polls.push(fn); }, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, visibilityState: visible, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null,
    addEventListener: (type, fn, capture) => { if (type === "click" && capture === true) clicks.push(fn); },
    head: { appendChild: e => queueMicrotask(() => { const name = e.src.split("?")[0], [global, get] = files[name] || [], v = get && get(); loads.push(name); if (!v) return e.onerror(); ctx[global] = structuredClone(v); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(file(hub, "dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  const press = near => { const seen = []; for (const fn of clicks) fn({ target: { closest: s => near[s] || null }, preventDefault: () => seen.push("prevented"), stopImmediatePropagation: () => seen.push("stopped") }); return seen; };
  return { html: () => app.innerHTML, box: () => (/<section class="sec" id="requests"[\s\S]*?<\/section>/.exec(app.innerHTML) || [""])[0], posts, loads, stored, press,
    read: to => press({ "button[data-read]": { dataset: { read: to } } }), poll: async (ms = 5000) => { at.now += ms; await polls[0](); await settle(); } };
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
  assert.strictEqual(en.split(`<li><span class="nw-s">HN</span><div><a class="nw-t"`).length, 6);
  assert.strictEqual(ko.split(`<li><span class="nw-s">GN</span><div><a class="nw-t"`).length, 6);
  for (const html of [en, ko]) assert.doesNotMatch(html, /<li><i>|class="nw-src"|data-read="src:/, "no rank, and no chip for the one source");
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw li \{ position: relative; display: grid; grid-template-columns: var\(--col\) minmax\(0, 1fr\); background: var\(--card\);/, "the stub is as wide as a to-do's");
  assert.match(css, /\.nw-s \{ display: grid; place-content: center; gap: 5px; background: var\(--idle-bg\); border-right: 1px dashed var\(--perf\);/);
  assert.match(css, /srcs\.length > 1 \? `<span class="nw-src">/, "a chip for each source only where there are two");
  assert.doesNotMatch(css.match(/function reading\(R\)[\s\S]*?\n}\n/)[0], /localStorage/, "it keeps no record of what was read");
});

test("five stories of each list stand under the ticket, and leave when a to-do comes", async () => {
  const f = { state: state(), live: {}, news: NEWS }, p = await open(f);
  assert.deepStrictEqual(titles(p.box()), ["Story 1", "Story 2", "Story 3", "Story 4", "Story 5"]);
  assert.match(p.box(), /<a class="nw-t" href="https:\/\/www\.example\.com\/1" target="_blank" rel="noopener noreferrer">Story 1<\/a><small>example\.com · 1 points · <a class="nw-c" href="https:\/\/news\.ycombinator\.com\/item\?id=1" target="_blank"/);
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
  assert.match(html, /<a class="nw-t" href="https:\/\/news\.hada\.io\/topic\?id=1" target="_blank" rel="noopener noreferrer">소식 1<\/a><small>3시간[^<]*<\/small>/);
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
async function hub(t, { lang = "ko", env = {}, before } = {}) {
  const srv = { hits: [], fail: false }, hit = n => ({ objectID: String(n), title: `Story ${n}`, url: n === 5 ? "javascript:x" : `https://example.com/${n}`, points: n, num_comments: n });
  const server = http.createServer((req, res) => {
    srv.hits.push(req.url);
    if (srv.fail) return res.writeHead(503).end();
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
  const all = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "60", VERA_UPDATE_CHECK: "0", VERA_READING_URL: `http://127.0.0.1:${server.address().port}` };
  for (const k of ["VERA_READING", "VERA_READING_EVERY_MS"]) delete all[k]; // a developer's own setting
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { ...all, ...env }, stdio: "ignore" });
  t.after(async () => { kid.kill("SIGKILL"); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); server.close(); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const from = (name, global) => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, name), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window[global])); } catch { return null; } };
  const live = () => from("live.js", "HUB_LIVE"), news = () => from("reading.js", "HUB_READING"), note = n => { try { return fs.readFileSync(path.join(top, n), "utf8"); } catch { return ""; } };
  await until("the sync to serve", () => live()?.walk);
  const ask = (body = { token: live().walk.token }, headers = {}, method = "POST") => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: live().walk.port, path: "/reading", method, headers }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.on("error", reject); req.end(JSON.stringify(body));
  });
  const cycles = async (n = 3) => { for (let k = 0; k < n; k++) { const at = live()?.at; await until("the next cycle", () => live() && live().at !== at); } };
  return { srv, dir, live, news, note, ask, cycles };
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
    { id: "4", title: "소식 4", at: "2026-12-26T00:00:00.000Z" }, { id: "5", title: "소식 5", at: "2026-12-26T00:00:00.000Z" }] }, "five, without the foreign address, the empty title or the entry inside a text");
  for (let k = 0; k < 3; k++) assert.strictEqual(await h.ask(), 202);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, ["/geeknews-feed"]);
  assert.ok(!JSON.stringify(h.live()).includes("소식 4"), "live.js, which the hub reads, holds no title");
  const src = file(CANARY, "sync.cjs");
  assert.match(src, /READING_EVERY_MS = Number\(process\.env\.VERA_READING_EVERY_MS\) \|\| 3600000/);
  assert.match(src, /base: "https:\/\/feeds\.feedburner\.com", read: feedOf, lists: \(\) => \(\{ new: "\/geeknews-feed" \}\)/);
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /https:\/\/news\.hada\.io/, "GeekNews forbids crawling by AI agents: its feed and no page of it");
});

test("for an English page it asks Hacker News for the three lists", async t => {
  const h = await hub(t, { lang: "en" });
  assert.strictEqual(await h.ask(), 202);
  const n = await until("the stories", () => h.news());
  assert.strictEqual(n.from, "hn");
  assert.deepStrictEqual(n.lists.top.map(s => [s.id, s.url]), [["1", "https://example.com/1"], ["2", "https://example.com/2"], ["3", "https://example.com/3"], ["4", "https://example.com/4"], ["5", ""]], "five, without the bad id or address");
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
  const off = async () => { const h = await hub(t, { env: { VERA_READING: "0" } }); assert.strictEqual(h.live().reading, undefined); assert.strictEqual(await h.ask(), 409); await h.cycles(); assert.deepStrictEqual([h.srv.hits, h.news()], [[], null]); };
  await Promise.all([quiet("ko"), quiet("en"), off()]);
  assert.doesNotMatch(file(CANARY, "sync.cjs"), /VERA_READING_TRANSLATE|--system-prompt/);
});

test("a request that fails, or an answer without a story, leaves the sync at work and is not asked again at once", async t => {
  const down = async (lang, count, set) => { const h = await hub(t, { lang }); Object.assign(h.srv, set); assert.strictEqual(await h.ask(), 202); await until("the requests", () => h.srv.hits.length === count); await h.cycles(); await h.ask(); await h.cycles(); assert.strictEqual(h.srv.hits.length, count); assert.strictEqual(h.news(), null); };
  await Promise.all([down("ko", 1, { fail: true }), down("en", 3, { fail: true }), down("ko", 1, { feed: "<html>moved</html>" })]);
});

test("the sync takes the request only from this hub's own page", async t => {
  const h = await hub(t);
  assert.deepStrictEqual(await Promise.all([h.ask({}), h.ask({ token: "b".repeat(32) }), h.ask(undefined, { origin: "https://example.com" }), h.ask(undefined, {}, "GET")]), [403, 403, 403, 405]);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, []);
  assert.strictEqual(await h.ask(undefined, { origin: "null" }), 202);
});

test("Stable has none of it, and the experiment is the last of the profile, withdrawn by removing its patch", () => {
  for (const name of ["dashboard.html", "sync.cjs"]) assert.doesNotMatch(file(STABLE, name), /reading\.js|VERA_READING|ycombinator|algolia|hada\.io/);
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8"));
  assert.strictEqual(features.at(-1), "idle-news");
  assert.ok(!features.includes("idle-art"));
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.art \.orbit \{ animation: none; \} \}/);
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", "to-top"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), /^diff --git/);
});
