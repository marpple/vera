"use strict";
// idle-news, a part of Stable and of the preview: with no to-do, the dashboard says that the hub works on by itself, where the page knows it, on a
// card with the items under way, and shows articles to read: on a Korean page the newest of GeekNews, from its feed, and the stories
// of the first two pages of its ranking, read by rule, else three lists of Hacker News. Each list stands whole in a box of four rows, or folded in one line.
// The page asks its sync.cjs for them (POST /reading), which fetches them twice an hour at most into reading.js and calls no model.
// The hubs of one user share the fetch through a file in the user's cache folder: one of them asks, and the others copy.
// The page's own script runs here in a stand-in window, and the sync as a process, beside a server and a `claude` of the test.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const { sleep, until, atEnd, unchannel, asPreview } = require("./helpers.cjs");
const page = require("./page.cjs");

const ROOT = path.join(__dirname, ".."), CANARY = path.join(ROOT, "canary/skills/hub"), STABLE = path.join(ROOT, "skills/hub");
const file = (hub, name) => fs.readFileSync(path.join(hub, "templates", name), "utf8");
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00",
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main" }] }], workers: [], decisions: [], needs: [], log: [], ...o });
const ASKED = { decisions: [{ id: "Q1", status: "open", text: "Which one?", options: ["A", "B"], recommend: "A", items: ["N1"] }] };
const story = (id, o = {}) => ({ id: String(id), title: `Story ${id}`, url: `https://www.example.com/${id}`, at: "2026-12-24T07:00:00.000Z", points: id, comments: 2 * id, ...o });
const NEWS = { at: "2026-12-24T09:00:00.000Z", from: "hn", lists: { top: [1, 2, 3, 4, 5, 6].map(n => story(n)), new: [story(7, { at: "2026-12-22T07:00:00.000Z" })], best: [story(8)] } };
const GEEK = { at: "2026-12-24T09:00:00.000Z", from: "geeknews", lists: { new: [1, 2, 3, 4, 5, 6].map(n => ({ id: String(n), title: `소식 ${n}`, at: "2026-12-24T07:00:00.000Z" })),
  top: [{ id: "11", title: "인기 11", at: "2026-12-24T09:35:00.000Z", points: 6, comments: 3 }, { id: "12", title: "인기 12", at: "2026-12-20T07:00:00.000Z", points: 0, comments: 0 }] } };
const RUNS = { en: "The hub is working on its own.", ko: "허브가 스스로 진행하고 있습니다." }, PLAIN = { en: "Take it easy for now", ko: "지금은 편히 계셔도 됩니다" }, ON = { en: "The hub carries on.", ko: "허브가 이어서 진행합니다." },
  UNSURE = { en: ["Nothing to answer right now", "A decision or an approval the hub needs from you shows here."], ko: ["지금 답하실 것은 없습니다", "결정이나 승인이 필요해지면 여기에 나타납니다."] };

// A page that is open over the files `f` holds: undefined is a file that is not there. `click` presses what the selector map names.
// The list of articles starts folded on every page, so a page of these tests has it unfolded by a press unless the test says `folded`.
// `stored`: what a page of this origin kept, which the page must neither read nor write.
async function open(f, { visible = "visible", folded = false, stored = {}, hub = CANARY, random = () => 0 } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const at = { now: Date.parse("2026-12-24T10:00:00Z") }, polls = [], clicks = [], posts = [], loads = [], timers = [];
  const Clock = class extends Date { constructor(...a) { if (a.length) super(...a); else super(at.now); } static now() { return at.now; } };
  const files = { "state.js": ["HUB_STATE", () => f.state], "live.js": ["HUB_LIVE", () => f.live && { at: new Date(at.now).toISOString(), workers: {}, prs: {}, answers: [], walk: { port: 4999, token: "a".repeat(32) }, reading: true, ...f.live }], "reading.js": ["HUB_READING", () => f.news] };
  const ctx = { console, performance, setTimeout(fn, ms) { if (ms === 0) timers.push(fn); }, clearTimeout() {}, AbortSignal, URL, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, Date: Clock,
    fetch: (url, o) => { posts.push([url, o.method, o.body]); return Promise.resolve({ status: 202 }); }, localStorage: { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
    setInterval: (fn, ms) => { if (ms === 5000) polls.push(fn); }, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, visibilityState: visible, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null,
    addEventListener: (type, fn, capture) => { if (type === "click" && capture === true) clicks.push(fn); },
    head: { appendChild: e => queueMicrotask(() => { const name = e.src.split("?")[0], [global, get] = files[name] || [], v = get && get(); loads.push(name); if (!v) return e.onerror(); ctx[global] = structuredClone(v); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext("Math", ctx).random = random; // 0: the first wording of the empty ticket
  vm.runInContext(file(hub, "dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  const press = near => { const seen = []; for (const fn of clicks) fn({ target: { closest: s => near[s] || null }, preventDefault: () => seen.push("prevented"), stopImmediatePropagation: () => seen.push("stopped") }); return seen; };
  if (!folded) press({ "button[data-read]": { dataset: { read: "show" } } });
  return { html: () => app.innerHTML, box: () => (/<section class="sec" id="requests"[\s\S]*?<\/section>/.exec(app.innerHTML) || [""])[0], posts, loads, stored, press,
    read: to => press({ "button[data-read]": { dataset: { read: to } } }), story: (id, from = "hn") => press({ "a[data-story]": { dataset: { story: id, from } } }), later: () => { for (const fn of timers.splice(0)) fn(); }, poll: async (ms = 5000) => { at.now += ms; await polls[0](); await settle(); } };
}
// The stories of the list that shows, in its order.
const titles = html => [...((/<ol class="nw-l on"[^>]*>([\s\S]*?)<\/ol>/.exec(html) || ["", ""])[1]).matchAll(/<a class="nw-t"[^>]*><span>([^<]*)<\/span><\/a>/g)].map(m => m[1]);
const tabs = html => [...html.matchAll(/<button type="button" data-read="([a-z]+)" aria-pressed="(true|false)">([^<]*)(?:<i>(\d+)<\/i>)?<\/button>/g)].map(m => m.slice(1));
// The tabs of the card of no to-do, and the lists that show.
const board = html => [...html.matchAll(/<button type="button" data-board="(\w+)" aria-pressed="(true|false)">([^<]*)<i>(\d+)<\/i><\/button>/g)].map(m => [m[1], m[2] === "true", m[3], Number(m[4])]);
const lists = html => [...html.matchAll(/<div class="rn-p on" data-list="(\w+)">/g)].map(m => m[1]);
// What the empty section says: the first sentence under the card's title, or the title of a card that holds no more.
const said = html => (/<div class="rn">.*?<div class="rn-b"><b>[^<]*<\/b><p>([^.]*\.)/.exec(html) || /<div class="rn">.*?<div class="rn-b"><b>([^<]*)<\/b><\/div><\/div>/.exec(html))[1];

test("the empty ticket draws one of nine wordings when the to-dos run out, and keeps it until there is one again", async () => {
  const title = p => /<div class="rn-b"><b>([^<]*)<\/b>/.exec(p.html())?.[1];
  for (const hub of [STABLE, CANARY]) for (const lang of ["en", "ko"]) {
    const at = async (r, o = {}, live = {}) => title(await open({ state: state({ lang, ...o }), live }, { hub, random: () => r }));
    const all = [], shut = [];
    for (let k = 0; k < 9; k++) { all.push(await at((k + 0.5) / 9)); shut.push(await at((k + 0.5) / 9, { closed: true })); }
    assert.strictEqual(new Set(all).size, 9, `${lang}: nine wordings`);
    assert.strictEqual(all[0], PLAIN[lang]);
    assert.deepStrictEqual(shut, [...all.slice(0, 8), all[0]], `${lang}: a hub that is closed has nothing to leave it to`);
    assert.strictEqual(await at(0.99, {}, undefined), all[8]);
    assert.strictEqual(title(await open({ state: state({ lang }) }, { hub, random: () => 0.99 })), UNSURE[lang][0], `${lang}: no sync, so the page does not know that the hub works on`);
    // Each number is used once: a redraw that drew again would change the wording.
    let n = 0; const f = { state: state({ lang }), live: {} }, page = await open(f, { hub, random: () => (n++ % 9 + 0.5) / 9 }), first = title(page);
    f.state = state({ lang, updatedAt: "2026-12-24 10:01" }); await page.poll();
    assert.strictEqual(title(page), first, `${lang}: a redraw keeps it`);
    f.state = state({ lang, ...ASKED }); await page.poll();
    assert.strictEqual(title(page), undefined, "a to-do takes the card's place");
    f.state = state({ lang }); await page.poll();
    assert.ok(all.includes(title(page)) && title(page) !== first, `${lang}: drawn again`);
  }
});

test("the empty ticket is one card in every state, and says that the hub works on by itself only where the page knows it", async () => {
  for (const lang of ["en", "ko"]) {
    const says = async (s, live = {}) => said((await open({ state: state({ lang, ...s }), live })).box());
    const lanes = o => ({ lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main", ...o }] }] });
    assert.strictEqual(await says({}), RUNS[lang]);
    assert.strictEqual(await says(lanes({ status: "review" })), RUNS[lang]);
    for (const [why, s, live] of [["nothing started", lanes({ status: "todo", phases: 0 })], ["on hold", lanes({ hold: "until Monday" })]])
      assert.strictEqual(await says(s, live), ON[lang], `${lang}: ${why}`);
    for (const [why, live] of [["no sync", null], ["a late hub", { hubSession: { state: "late", since: "2026-12-24T09:50:00Z", say: "x", wakes: { count: 1, at: null } } }]])
      assert.strictEqual(await says({}, live), UNSURE[lang][1], `${lang}: ${why}`);
    assert.strictEqual(await says({ closed: true }), PLAIN[lang], `${lang}: closed, the title alone`);
    assert.doesNotMatch((await open({ state: state({ lang }), live: { at: "2026-12-24T09:50:00Z" } })).box(), /class="rn"/, `${lang}: a sync that stopped is a to-do, so there is no empty ticket`);
    // The same card with the check mark on its green stub, and never the plain ticket with a cup that stood here before.
    for (const [s, live, list] of [[lanes({ status: "todo", phases: 0 }), {}, "next"], [{ closed: true }, {}, ""], [{}, null, "under"]]) {
      const box = (await open({ state: state({ lang, ...s }), live })).box();
      assert.match(box, /<div class="rn"><div class="rn-s"><svg class="rn-a" viewBox="0 0 24 24" aria-hidden="true">.*?<\/svg>[^<]+<\/div><div class="rn-b"><b>[^<]+<\/b>(?:<p>[^<]+<\/p>)?<\/div>(?:<div class="rn-f">|<\/div>)/);
      assert.doesNotMatch(box, /class="none"|class="cup"/);
      assert.deepStrictEqual([...box.matchAll(/data-list="(\w+)"/g)].map(m => m[1]), list ? [list] : [], `${lang}: the one list there is, and no button for it`);
      assert.doesNotMatch(box, /data-board/);
    }
  }
});

// What the page's script decides alone, drawn by `page.cjs` from the data of a state no real hub is brought into, in both copies.
test("while the hub waits for a usage limit, the empty ticket says so and never that the hub carries on, with the reset known or not", async () => {
  const LIMIT = { en: "The hub waits for a usage limit and goes on by itself once it is lifted. A decision or an approval it needs from you shows here.",
    ko: "허브가 사용 한도에 걸려 기다립니다. 한도가 풀리면 스스로 이어 갑니다. 결정이나 승인이 필요해지면 여기에 나타납니다." };
  const card = p => (/<div class="rn-b"><b>([^<]*)<\/b>(?:<p>([^<]*)<\/p>)?<\/div>/.exec((/<section class="sec" id="requests"[\s\S]*?<\/section>/.exec(p.html()) || [""])[0]) || []).slice(1);
  const waits = o => ({ hubSession: { state: "waiting", since: "2026-12-24T09:50:00Z", say: "You've hit your limit", wakes: { count: 0, at: null }, ...o } });
  const idle = { lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "todo", phases: 0, base: "main" }] }] };
  for (const file of page.DASHBOARDS) for (const lang of ["en", "ko"]) {
    const hub = file === page.DASHBOARD ? STABLE : CANARY;
    const at = async (live, o = {}) => card(await page.draw(file, { state: state({ lang, ...o }), live: { reading: true, ...live }, now: "2026-12-24T10:00:00Z", random: () => 0.99 }));
    for (const until of ["2026-12-24T12:00:00.000Z", null]) for (const o of [{}, idle])
      // 0.99 draws "You can leave this running" where the hub works on: a hub that waits gets one of the other titles.
      assert.deepStrictEqual(await at(waits({ cause: "limit", until }), o), [PLAIN[lang], LIMIT[lang]], `${hub === STABLE ? "Stable" : "Canary"}, ${lang}: until ${until}, ${o === idle ? "nothing started" : "an item under way"}`);
    assert.ok((await at(waits({})))[1].startsWith(RUNS[lang]), `${lang}: a hub that waits for its workers`);
    assert.ok((await at(waits({}), idle))[1].startsWith(ON[lang]), `${lang}: nothing started, and no limit`);
    assert.deepStrictEqual(await at({ at: "2026-12-24T09:50:00Z", ...waits({ cause: "limit", until: null }) }), [], `${lang}: a sync that stopped is a to-do, and knows of no limit any more, as on the HUB card`);
    assert.strictEqual((await at(waits({ cause: "limit", until: null }), { closed: true }))[1], undefined, `${lang}: closed, the title alone`);
  }
});

test("the card names the first three items under way, each with its stage and where it stands, and none where the hub does not work on", async () => {
  const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "active", phases: 2, base: "main", ...o });
  const lanes = [{ name: "One", countsAsPr: true, items: [item("N1", { status: "review" }), item("N2", { status: "todo", phases: 0 }), item("N<3>")] }, { name: "Two", countsAsPr: true, items: [item("N4", { hold: "until Monday" }), item("N5", { done: "Counts <the> nights" }), item("N6", { status: "merged", phases: 8 })] }];
  const workers = { N5: { state: "working", at: "2026-12-24T09:59:00Z", say: "Reads the diff of `4bffcfe`", tool: "Read", wait: null } };
  for (const [lang, review, work, none, head] of [["en", "Review", "Implementation", "No to-do", "Under way"], ["ko", "독립 리뷰", "구현 단계", "할 일 없음", "진행 중"]]) {
    const box = async (s, live = { workers }) => (await open({ state: state({ lang, ...s }), live })).box();
    const card = await box({ lanes });
    assert.match(card, new RegExp(`<div class="rn"><div class="rn-s"><svg class="rn-a" viewBox="0 0 24 24" aria-hidden="true">.*?</svg>${none}</div><div class="rn-b"><b>${PLAIN[lang]}</b><p>${RUNS[lang].replace(".", "\\.")} [^<]+</p></div><div class="rn-f"><div class="rn-t"><button type="button" data-board="under" aria-pressed="true">${head}<i>3</i></button>.*?</div><div class="rn-w"><div class="rn-p on" data-list="under"><ul class="rn-n">`), `${lang}: the plain ticket's title, and no HUB on the stub: the HUB card among the agents names it`);
    assert.ok(card.includes(`<ul class="rn-n"><li><b><a href="#i-N1">N1</a></b><em>${review}</em><span>Item N1</span></li><li><b>N&lt;3&gt;</b><em>${work}</em><span>Item N&lt;3&gt;</span></li><li><b><a href="#i-N5">N5</a></b><em>${work}</em><span>Counts &lt;the&gt; nights</span></li></ul>`),
      `${lang}: those under way, without the one on hold, to do or merged; what the PR does so far, else the item's title`);
    assert.ok((await box({ lanes: [...lanes, { name: "Three", countsAsPr: true, items: [item("N7"), item("N<8>")] }] })).includes(`>${head}<i>5</i></button>`) && (await box({ lanes: [...lanes, { name: "Three", countsAsPr: true, items: [item("N7"), item("N<8>")] }] })).includes(`<li><b>+2</b><em></em><span>N7 · N&lt;8&gt;</span></li></ul>`), `${lang}: the others by their ids, and all of them in the count`);
    const dark = await box({ lanes }, null), shut = await box({ lanes, closed: true });
    assert.ok(/data-board="under" aria-pressed="true">(Started|시작함)<i>/.test(dark) && dark.includes("<span>Item N5</span>") && !dark.includes("Counts"), `${lang}: no sync: the items that were started, without a sentence nobody renews`);
    assert.deepStrictEqual([...shut.matchAll(/data-list="(\w+)"/g)].map(m => m[1]), ["merged"], `${lang}: closed: what was merged, and nothing that would still go on`);
  }
  const css = file(CANARY, "dashboard.html");
  assert.doesNotMatch((await open({ state: state({ lanes, workerCap: 4 }), live: { workers, stateAt: "2026-12-24T09:58:00Z" } })).box(), /Slots|Hub updated|Merged \d/, "what the hub itself does and counts stands on the HUB card, and not twice");
  assert.match(css, /\.rn \{ display: grid; grid-template-columns: var\(--col\) minmax\(0, 1fr\); background: var\(--card\);/, "a stub as wide as a to-do's");
  assert.match(css, /\.rn-s \{[^}]*background: var\(--good\); color: var\(--on-solid\);/, "a green stub, and no green over the whole card");
  assert.match(css, /\.rn-f \{[^}]*border-top: 1px dashed var\(--perf\);/, "the items stand under a dashed line, as the HUB card's foot does");
  assert.match(css, /\.rn-n li \{ display: grid; grid-column: 1 \/ -1; grid-template-columns: subgrid;/, "the stages stand under each other");
  // What moves: the title in the folded line, when a press folds the list or unfolds it, and not for who asked for less motion. Nothing of the page turns over by itself.
  assert.match(css, /\n@media \(prefers-reduced-motion: reduce\) \{ \.nw-p \{ animation: none; \} \}\n/);
  assert.deepStrictEqual([...css.matchAll(/(\.[\w.-]+(?: \.\w+)?) \{ animation: ((?:rn|nw)-[a-z]+) /g)].map(m => m.slice(1).join(" ")), [".nw-p.out nw-out", ".nw-p.in nw-in"], "all that moves is of the folded line");
});

// A worker's last message is written in its own session: on real hubs most of them held a commit or a command, cut at 200 characters.
test("an item under way is told in words written for the developer, whole, and never in its worker's own line", async () => {
  const RAW = "Ran `node --test` at 4bffcfe, Exit code 1", fresh = { count: 1, items: {}, notes: { N1: { text: "The limit holds and 6 tests pass", at: "2026-12-24T09:59:00Z", fresh: true } } };
  const EXT = "Fixing the 3 findings from the review", START = "Its worker is starting", DONE = "The limit is read from the settings";
  for (const hub of [STABLE, CANARY]) {
    const says = async (o, live = {}) => {
      const box = (await open({ state: state({ lanes: [{ name: "One", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main", ...o }] }], workers: [{ lane: "One", item: "N1", worktree: "w", path: "/w", state: "Working", tone: "active" }] }), live: { workers: { N1: { state: "working", at: "2026-12-24T09:59:00Z", say: RAW, tool: "Bash: node --test", wait: null } }, ...live } }, { hub })).box();
      assert.doesNotMatch(box, /node --test|4bffcfe|Exit code/, JSON.stringify(o));
      return /data-list="under">.*?<\/em><span>([^<]*)<\/span>/.exec(box)[1];
    };
    for (const [why, o, text, live] of [
      ["its worker starts", { phases: 0, ext: START }, START],
      ["being built: what it does so far, since `ext` still says that the worker starts", { ext: START, done: DONE }, DONE],
      ["being built: the worker's SUMMARY that the hub has not handled yet", { ext: START, done: DONE }, "The limit holds and 6 tests pass", { hub: fresh }],
      ["in review", { status: "review", reviewRound: 2, ext: "Independent review round 2 is running", done: DONE }, "Independent review round 2 is running"],
      ["back from a review", { reviewRound: 1, reviewHead: "a1", ext: EXT, done: DONE }, EXT],
      ["built anew by another worker, which keeps the number of the round and not its head", { reviewRound: 1, ext: START, done: DONE }, DONE],
      ["past its review: no step from there on has to write `ext` again", { status: "pr", phases: 6, reviewRound: 1, reviewHead: "a1", ext: "Walkthrough approved, opening the PR", done: DONE }, DONE],
      ["ready, with nothing said of what it does", { status: "ready", phases: 7, base: "n0", reviewRound: 1, reviewHead: "a1", ext: "Independent review round 1 is running" }, "Item N1"],
      ["a worker on an item still in todo: what it waited for is over", { status: "todo", phases: 0, ext: "Starts once N0 is merged" }, "Item N1"],
      ["nothing written yet", {}, "Item N1"],
    ]) assert.strictEqual(await says(o, live), text, `${hub === STABLE ? "Stable" : "Canary"}: ${why}`);
    const css = file(hub, "dashboard.html"), rule = /\.rn-n span \{([^}]*)\}/.exec(css)[1];
    assert.match(rule, /overflow-wrap: anywhere;/);
    assert.doesNotMatch(rule, /nowrap|ellipsis|line-clamp|hidden/, "a sentence of any list takes the lines it needs");
  }
});

test("the card holds a list for each kind of item there is, with its name and count on a tab, and a press shows its list", async () => {
  const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "active", phases: 2, base: "main", ...o });
  const lanes = [{ name: "One", countsAsPr: true, items: [item("N1", { status: "merged", phases: 8, pr: 7, prUrl: "https://github.com/a/b/pull/7" }), item("N2"), item("N3", { status: "todo", phases: 0 }), item("N4", { status: "todo", phases: 0 })] },
    { name: "Two", countsAsPr: true, items: [item("N5", { status: "todo", phases: 0, hold: "until <Monday>" }), item("N6", { hold: true }), item("N7", { status: "todo", phases: 0, after: ["N4"] })] }];
  const shown = html => { const on = lists(html); return board(html).map(([k, pressed, name, n]) => { assert.strictEqual(on.includes(k), pressed, `${k}: its tab says what shows`); return [k, pressed, name, n]; }); };
  const f = { state: state({ lanes }), live: {} }, p = await open(f), box = p.box();
  assert.deepStrictEqual(shown(box), [["under", true, "Under way", 1], ["next", false, "Next", 3], ["held", false, "Stopped", 2], ["merged", false, "Merged", 1]], "in this order, the first one showing");
  assert.ok(box.includes(`data-list="next"><ul class="rn-n"><li><b><a href="#i-N3">N3</a></b><em>Waiting</em><span>Item N3</span></li><li><b><a href="#i-N4">N4</a></b><em>After N3</em><span>Item N4</span></li><li><b><a href="#i-N7">N7</a></b><em>After N4</em><span>Item N7</span></li></ul>`), "the one that can start first, then each with the item it follows");
  assert.ok(box.includes(`<li><b><a href="#i-N5">N5</a></b><em>On hold</em><span>until &lt;Monday&gt;</span></li><li><b><a href="#i-N6">N6</a></b><em>On hold</em><span>Item N6</span></li>`), "on hold with its reason, or its title where state.js gives none");
  assert.ok(box.includes(`<li><b><a href="#i-N1">N1</a></b><em><a href="https://github.com/a/b/pull/7" target="_blank" rel="noopener">#7</a></em><span>Item N1</span></li>`), "a merged item with its PR");
  p.press({ "button[data-board]": { dataset: { board: "held" } } });
  assert.deepStrictEqual(shown(p.box()).filter(l => l[1]).map(l => l[0]), ["held"]);
  await p.poll();
  assert.deepStrictEqual(shown(p.box()).filter(l => l[1]).map(l => l[0]), ["held"], "and so after a redraw");
  f.state = state({ lanes: lanes.slice(0, 1) });
  await p.poll();
  assert.deepStrictEqual(shown(p.box()).filter(l => l[1]).map(l => l[0]), ["under"], "its list is gone: the first one");
  const ko = (await open({ state: state({ lang: "ko", lanes }), live: {} })).box();
  assert.deepStrictEqual(shown(ko).map(l => l[2]), ["진행 중", "다음", "멈춤", "병합"]);
  assert.ok(ko.includes("<em>N3 뒤</em>") && ko.includes("<em>보류</em>"));
  const css = file(CANARY, "dashboard.html");
  // A worker that started on an item state.js still has in todo: the item is under way, and not next.
  const early = (await open({ state: state({ lanes: [{ name: "One", countsAsPr: true, items: [item("N1", { status: "todo", phases: 0 }), item("N2", { status: "todo", phases: 0 })] }], workers: [{ lane: "One", item: "N1", worktree: "w", path: "/w", state: "", tone: "active" }] }), live: {} })).box();
  assert.deepStrictEqual([...early.matchAll(/data-list="(\w+)"><ul class="rn-n"><li><b>(?:<a [^>]*>)?(N\d)/g)].map(m => m.slice(1)), [["under", "N1"], ["next", "N2"]]);
  assert.match(css, /e\.dataset\.open \|\| e\.dataset\.focus \|\| e\.dataset\.board \|\| /, "a redraw gives the focus back to the same tab, whatever its count is by then");
  assert.match(css, /if \(todoN && readIdle\) readGuard = Date\.now\(\) \+ READ_GUARD_MS;/, "a to-do that takes the card\u0027s place takes no press for a moment, with or without a list of articles under it");
  // The tabs take the form of the articles' tabs: one rule for both.
  for (const both of [".nw-h button, .rn-t > *", ".nw-h button i, .rn-t i", ...["", "::after"].map(s => `.nw-h button[aria-pressed="true"]${s}, .rn-t button[aria-pressed="true"]${s}`)]) assert.ok(css.includes(`${both} {`), both);
  assert.match(css, /\.rn-w \{ display: grid; \} \.rn-p \{ grid-area: 1 \/ 1; min-width: 0; visibility: hidden; \}/, "every list in one cell: the card is as high with each, and a hidden list takes no focus");
});

// Nothing waits for the developer: nothing on the page may ask for a look. Both copies, drawn by `page.cjs`.
const work = (id, status, o = {}) => ({ id, title: `Item ${id}`, status, phases: status === "merged" ? 8 : 0, base: "main", ...o });
const LANES = [{ name: "One", countsAsPr: true, items: [work("N1", "merged"), work("N2", "active"), work("N3", "todo")] }];
const stands = (file, o = {}) => page.draw(file, { now: "2026-12-24T10:00:00Z", state: state({ lanes: LANES, ...o.state }), live: o.live === undefined ? { reading: true } : o.live, more: { "reading.js": ["HUB_READING", o.news || (() => NEWS)] } });
const line = html => (/<a class="nw-p"[^>]*>([^<]*)<\/a>/.exec(html) || [])[1];
const pressTab = (p, to) => p.press({ "button[data-board]": { dataset: { board: to } } });
// A minute of every timer of the page. Stand-ins for what it drew take note of a list that is turned, or a title that is written anew, in place.
async function minute(p) {
  const turned = [], el = (list, on) => ({ dataset: { list, board: list }, classList: { contains: k => on && k === "on", toggle: (k, v) => v && turned.push(list) }, setAttribute() {} }), ps = [el("under", true), el("next")], none = p.app.querySelector;
  const title = { matches: () => false, set outerHTML(v) { turned.push(line(v)); } };
  p.app.querySelector = q => q === ".rn-w" ? { querySelectorAll: () => ps, parentNode: { matches: () => false } } : q === ".nw-p" ? title : none(q);
  p.app.querySelectorAll = q => q === ".rn-p" ? ps : [];
  for (const ms of new Set(p.intervals.map(i => i.ms))) for (let t = 0; t < 60000; t += ms) await p.tick(ms);
  p.app.querySelector = none;
  return turned;
}
for (const file of page.DASHBOARDS) {
  test(`${file}: a minute passes, and the same list and the same title stand`, async () => {
    const p = await stands(file), at = () => [lists(p.html()), line(p.html())], before = at();
    assert.deepStrictEqual(before, [["under"], "Story 1"]);
    assert.deepStrictEqual(await minute(p), [], "nothing was turned in place");
    p.run("render()");
    assert.deepStrictEqual(at(), before, "and a redraw shows the same");
    assert.deepStrictEqual(p.intervals.filter(i => i.ms > 1000).map(i => i.ms), [5000], "the one slow timer is the reading of the files");
  });

  test(`${file}: a pressed tab holds through each redraw until its list is empty, and then the first list shows and stays`, async () => {
    const p = await stands(file), shows = () => { const on = board(p.html()).filter(b => b[1]).map(b => b[0]); assert.deepStrictEqual(lists(p.html()), on, "the tab says what shows"); return on.join(); };
    const say = async (...items) => { p.set({ state: state({ lanes: [{ name: "One", countsAsPr: true, items }] }) }); await p.tick(); };
    for (const to of ["next", "merged", "under", "next"]) { pressTab(p, to); assert.strictEqual(shows(), to); p.run("render()"); assert.strictEqual(shows(), to, `${to}: after a redraw`); }
    await say(work("N1", "merged"), work("N2", "active"), work("N3", "todo"), work("N4", "todo", { hold: "until Monday" }));
    assert.deepStrictEqual([shows(), board(p.html()).map(b => b[0]).join()], ["next", "under,next,held,merged"], "a list that is new gets a tab, and takes no place");
    await say(work("N1", "merged"), work("N2", "active"), work("N3", "active"));
    assert.strictEqual(shows(), "under", "its list is empty: the first one");
    await say(work("N1", "merged"), work("N2", "active"), work("N3", "active"), work("N5", "todo"));
    assert.strictEqual(shows(), "under", "and a new one of that name does not take the place by itself");
  });

  test(`${file}: a pressed tab that leaves with its list hands the keyboard's focus to the tab that is pressed then`, async () => {
    const p = await stands(file), got = [];
    const tab = ([board]) => ({ dataset: { board }, textContent: board, matches: q => q.includes("button"), closest: () => null, focus: () => got.push(board) }), tabs = () => [...p.html().matchAll(/data-board="(\w+)" aria-pressed="(\w+)"/g)].map(m => [m[1], m[2] === "true"]);
    Object.assign(p.app, { contains: () => true, querySelectorAll: q => q.startsWith("a[href], button") ? tabs().map(tab) : [], querySelector: q => q === 'button[data-board][aria-pressed="true"]' ? tabs().filter(t => t[1]).map(tab)[0] || null : null });
    const draws = board => { got.length = 0; p.ctx.document.activeElement = tab([board]); p.run("render()"); return [...got]; };
    pressTab(p, "next");
    assert.deepStrictEqual(draws("next"), ["next"], "its list is there: it keeps the focus");
    p.run('S.lanes[0].items[2].status = "merged"');
    assert.deepStrictEqual(draws("next"), ["under"], "its list is empty");
  });

  test(`${file}: each tab holds the name and the count of its list, in both languages, and one list alone has no button`, async () => {
    const all = [{ name: "One", countsAsPr: true, items: [work("N1", "merged"), work("N2", "merged"), work("N3", "active"), work("N4", "todo"), work("N5", "todo", { hold: true })] }];
    for (const [lang, names, begun] of [["ko", ["진행 중", "다음", "멈춤", "병합"], "시작함"], ["en", ["Under way", "Next", "Stopped", "Merged"], "Started"]]) {
      const tabsOf = async o => board((await stands(file, o)).html()).map(b => b.slice(2));
      assert.deepStrictEqual(await tabsOf({ state: { lang, lanes: all } }), names.map((n, k) => [n, [1, 1, 1, 2][k]]), lang);
      assert.deepStrictEqual((await tabsOf({ state: { lang, lanes: all }, live: null }))[0], [begun, 1], `${lang}: a hub that is not known to work on`);
      const alone = (await stands(file, { state: { lang, lanes: [{ name: "One", countsAsPr: true, items: [work("N3", "active")] }] } })).html();
      assert.ok(alone.includes(`<div class="rn-t"><span>${names[0]}<i>1</i></span></div>`) && !alone.includes("data-board"), `${lang}: one list alone`);
    }
  });

  test(`${file}: the folded title moves on when its story was read or a new list came, and not before`, async () => {
    let news = NEWS;
    const p = await stands(file, { news: () => news });
    await minute(p); p.run("render()");
    assert.strictEqual(line(p.html()), "Story 1", "time passed");
    p.press({ "a[data-story]": { dataset: { story: "3", from: "hn" } } }); p.later();
    assert.strictEqual(line(p.html()), "Story 1", "another story was read");
    p.press({ "a[data-story]": { dataset: { story: "1", from: "hn" } } }); p.later();
    assert.strictEqual(line(p.html()), "Story 2", "its own was read");
    news = { ...NEWS, lists: { ...NEWS.lists, top: [story(9), ...NEWS.lists.top] } };
    await p.tick();
    assert.strictEqual(line(p.html()), "Story 9", "a new list came");
  });
}

test("every story of a list stands under the card, each list in the same place and one of them showing, and they leave when a to-do comes", async () => {
  const f = { state: state(), live: {}, news: NEWS }, p = await open(f);
  assert.deepStrictEqual(titles(p.box()), ["Story 1", "Story 2", "Story 3", "Story 4", "Story 5", "Story 6"], "all of them: the box scrolls");
  assert.deepStrictEqual(tabs(p.box()), [["top", "true", "Top", "6"], ["new", "false", "New", "1"], ["best", "false", "This week", "1"]]);
  assert.deepStrictEqual([...p.box().matchAll(/<ol class="nw-l( on)?" data-list="([a-z]+)">/g)].map(m => [m[2], !!m[1]]), [["top", true], ["new", false], ["best", false]], "every list is drawn, so a change of tab moves nothing");
  assert.match(p.box(), /<div class="nw"><div class="nw-h"><b>Articles<\/b><div class="nw-s"><div class="nw-g"><button /, "the head names no source, and has no second link to a story while the lists show");
  assert.match(p.box(), /<div class="nw-f"><span>Hacker News · Fetched 1 h 0 min ago<\/span><button type="button" data-read="hide" aria-expanded="true">Fold<svg /);
  p.read("new"); assert.deepStrictEqual([titles(p.box()), tabs(p.box()).map(t => t[1])], [["Story 7"], ["false", "true", "false"]]);
  assert.deepStrictEqual([...p.box().matchAll(/<ol class="nw-l( on)?" data-list="([a-z]+)">/g)].map(m => m[2]), ["new", "top", "best"], "the list that shows stands first: the focus that a redraw gives back goes to the link in it, and not to the same story in a hidden list");
  p.read("best"); assert.deepStrictEqual(titles(p.box()), ["Story 8"]);
  f.state = state(ASKED);
  await p.poll();
  assert.match(p.box(), /<ol class="todo">/);
  assert.doesNotMatch(p.box(), /class="nw|class="none"|class="rn/);
  // A press that was on its way to a story does not answer the to-do that took its place, and one a second later does.
  const near = { "#requests": {} };
  assert.deepStrictEqual(p.press(near), ["prevented", "stopped"]);
  await p.poll(1000);
  assert.deepStrictEqual(p.press(near), []);
  // A to-do that was there from the start is answered at once.
  assert.deepStrictEqual((await open({ state: state(ASKED), live: {}, news: NEWS })).press(near), []);
  assert.doesNotMatch((await open({ state: state({ closed: true }), live: {}, news: NEWS })).box(), /class="nw/, "a run that is over");
  // The box is as high as four rows of the list that needs most, which the page measures after each drawing and keeps for the next.
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw-w \{ display: grid; border-top: 1px solid var\(--line\); \} \.nw-l \{ grid-area: 1 \/ 1; list-style: none; margin: 0; padding: 0; max-height: var\(--four, 11\.75rem\); overflow-y: auto; overscroll-behavior: contain; \} \.nw-l:not\(\.on\) \{ visibility: hidden; \}/);
  assert.match(css, /most = Math\.max\(most, \[\.\.\.l\.children\]\.slice\(0, 4\)\.reduce\(\(h, r\) => h \+ r\.getBoundingClientRect\(\)\.height, 0\) - \(l\.children\.length > 4 \? 1 : 0\)\);/);
  assert.match(css, /<div class="nw-w"\$\{readFour \? ` style="--four: \$\{readFour\}px"` : ""\}>/, "a new drawing starts as high as the last one was");
  assert.match(css, /if \(readTop\[l\.dataset\.list\]\) l\.scrollTop = readTop\[l\.dataset\.list\];/, "and each list where it was scrolled to");
});

test("a ranking's rows carry their rank and the newest a dot, with points and comments where the list holds them and the age in one unit", async () => {
  const en = await open({ state: state(), live: {}, news: NEWS }), ko = await open({ state: state({ lang: "ko" }), live: {}, news: GEEK });
  const row = (html, n = 0) => ((/<ol class="nw-l on"[^>]*>([\s\S]*?)<\/ol>/.exec(html) || ["", ""])[1].split("</li>")[n] || "").replace(/<svg[^>]*>.*?<\/svg>/g, "§");
  const out = 'target="_blank" rel="noopener noreferrer"';
  assert.strictEqual(row(en.box()), `<li><b class="nw-r">1</b><a class="nw-t" href="https://www.example.com/1" ${out} data-story="1" data-from="hn" title="example.com"><span>Story 1</span></a><span class="nw-m"><span class="nw-n"><span title="1 points">§1</span><a class="nw-c" href="https://news.ycombinator.com/item?id=1" ${out} title="2 comments">§2</a></span><time>3 h ago</time></span>`);
  en.read("new");
  assert.match(row(en.box()), /^<li><i class="nw-u" role="img" aria-label="Unread"><\/i><a class="nw-t" .*<span class="nw-n"><span title="7 points">§7<\/span>.*<time>2 d ago<\/time><\/span>$/, "the newest of Hacker News: no rank, and its points");
  en.read("best"); assert.match(row(en.box()), /^<li><b class="nw-r">1<\/b>/);
  // The rank is the story's place in the source's own list, where the sync kept it: a row the sync left out moves no other row's rank.
  const ranked = (await open({ state: state(), live: {}, news: { ...NEWS, lists: { ...NEWS.lists, top: [story(1, { rank: 1 }), story(2, { rank: 3 }), story(3, { rank: "<b>" })] } } })).box();
  assert.deepStrictEqual([...ranked.matchAll(/<b class="nw-r">([^<]*)<\/b>/g)].map(m => m[1]).slice(0, 3), ["1", "3", "3"], "and without one that is a number, its place in the file");
  // A story of Hacker News without an address of its own leads to its discussion: the comments are then no second link to the same place.
  assert.match(row((await open({ state: state(), live: {}, news: { ...NEWS, lists: { ...NEWS.lists, top: [story(5, { url: "" })] } } })).box()), /<a class="nw-t" href="https:\/\/news\.ycombinator\.com\/item\?id=5" .*<span title="10 comments">§10<\/span><\/span>/);
  assert.strictEqual(row(ko.box()), `<li><i class="nw-u" role="img" aria-label="안 읽음"></i><a class="nw-t" href="https://news.hada.io/topic?id=1" ${out} data-story="1" data-from="geeknews"><span>소식 1</span></a><span class="nw-m"><time>3시간 전</time></span>`, "a feed holds no points");
  ko.read("top");
  assert.strictEqual(row(ko.box()), `<li><b class="nw-r">1</b><a class="nw-t" href="https://news.hada.io/topic?id=11" ${out} data-story="11" data-from="geeknews"><span>인기 11</span></a><span class="nw-m"><span class="nw-n"><span title="추천 6">§6</span><span title="댓글 3개">§3</span></span><time>25분 전</time></span>`);
  assert.strictEqual(row(ko.box(), 1), `<li><b class="nw-r">2</b><a class="nw-t" href="https://news.hada.io/topic?id=12" ${out} data-story="12" data-from="geeknews"><span>인기 12</span></a><span class="nw-m"><span class="nw-n"><span title="추천 0">§0</span></span><time>4일 전</time></span>`, "no comments: no mark for them");
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw-l li \{ position: relative; display: grid; grid-template-columns: 1rem minmax\(0, 1fr\) auto;/, "a place of one width for the dot or the rank: the titles start where they did in the other list");
  assert.match(css, /\.nw-m \{ display: grid; justify-items: end; align-content: center; gap: 2px; min-height: 1\.8125rem;/, "and two lines of room at the end, so a row is as high in every list");
  assert.match(css, /\.nw-t span \{ display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; \}/, "a title of more than two lines is cut");
  assert.match(css, /MIT License\. Copyright \(c\) 2023 Phosphor Icons\./, "the two marks are Phosphor's, with its notice");
});

test("an unread story carries a dot or a yellow rank, one that was read is quiet where it stands, and a tab counts every story of its list", async () => {
  const p = await open({ state: state(), live: {}, news: { ...NEWS, seen: ["2", "4", "99"] } }), html = p.box();
  assert.deepStrictEqual(titles(html), ["Story 1", "Story 2", "Story 3", "Story 4", "Story 5", "Story 6"], "a read story keeps its place, and its rank");
  assert.deepStrictEqual([...html.matchAll(/<li class="read"><b class="nw-r">(\d)<\/b>/g)].map(m => m[1]), ["2", "4"]);
  assert.strictEqual(tabs(html)[0][3], "6", "read or not");
  const all = (await open({ state: state({ lang: "ko" }), live: {}, news: { ...GEEK, seen: ["1", "2", "3", "4", "5", "6"] } })).box();
  assert.deepStrictEqual([titles(all).length, all.includes('role="img"'), tabs(all)[0]], [6, false, ["new", "true", "새 글", "6"]], "all read: the list stays, without a dot, and its count too");
  for (const news of [NEWS, { ...NEWS, seen: "2" }, { ...NEWS, seen: null }]) assert.deepStrictEqual(titles((await open({ state: state(), live: {}, news })).box()).length, 6, "a file without the marks");
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /li:not\(\.read\) > \.nw-u \{ background: radial-gradient\(circle at calc\(100% - 2\.5px\) 50%, var\(--clay\) 2\.5px, transparent 3px\); \}/);
  assert.match(css, /li:not\(\.read\) > \.nw-r \{ color: var\(--clay\); \}/);
  assert.match(css, /\.nw-h button i, \.rn-t i \{[^}]*color: var\(--text-3\); \}/, "yellow says unread, and the count does not");
  assert.match(css, /\.nw-l li\.read \.nw-t \{ color: var\(--text-3\); \}/);
  assert.doesNotMatch(css.match(/function reading\(R\)[\s\S]*?\n}\n/)[0], /localStorage/, "the page keeps no record of what was read: the sync does, for every hub");
});

test("a story that is opened is told to the sync once and turns quiet where it stands", async () => {
  const f = { state: state(), live: {}, news: NEWS }, p = await open(f), asked = p.posts.length;
  assert.deepStrictEqual(p.story("1"), [], "the press is the link's: nothing stops it");
  assert.deepStrictEqual(p.posts.slice(asked), [["http://127.0.0.1:4999/reading", "POST", JSON.stringify({ token: "a".repeat(32), read: "1", from: "hn" })]]);
  assert.match(p.box(), /<li><b class="nw-r">1<\/b><a class="nw-t" [^>]*><span>Story 1</, "the row is redrawn only after the press");
  p.later();
  assert.match(p.box(), /<li class="read"><b class="nw-r">1<\/b><a class="nw-t" [^>]*><span>Story 1</);
  assert.strictEqual(tabs(p.box())[0][3], "6");
  p.story("1"); p.story("../x"); p.press({ "a.nw-c": {} });
  assert.strictEqual(p.posts.length, asked + 1, "once for a story, and never for the link to its comments or a number that is none");
  // A press in the moment a to-do took the list's place marks nothing.
  const q = await open(f), before = q.posts.length;
  f.state = state(ASKED);
  await q.poll();
  assert.deepStrictEqual([q.press({ "#requests": {}, "a[data-story]": { dataset: { story: "3", from: "hn" } } }), q.posts.length], [["prevented", "stopped"], before]);
  assert.doesNotMatch((await open({ state: state(), live: {}, news: { ...NEWS, lists: { top: [story("9x")], new: [], best: [] } } })).box(), /data-story/, "a story without a number is a link and no more");
});

test("the list starts folded on every page: one line is left with the first unread title, and the reader's choice ends with the tab", async () => {
  const stored = { "vera-reading-hidden": "0" }, f = { state: state(), live: {}, news: { ...NEWS, seen: ["1"] } }, p = await open(f, { stored, folded: true });
  assert.match(p.box(), /<div class="nw shut">/, "folded, whatever a page of the version before kept for this origin");
  p.read("show");
  assert.match(p.box(), /<div class="nw"><div class="nw-h">/, "unfolded");
  await p.poll();
  assert.match(p.box(), /<div class="nw"><div class="nw-h">/, "and so after a redraw");
  assert.match((await open(f, { stored, folded: true })).box(), /<div class="nw shut">/, "the next tab starts folded again");
  p.read("hide");
  assert.deepStrictEqual(stored, { "vera-reading-hidden": "0" }, "the page keeps nothing");
  assert.doesNotMatch(file(CANARY, "dashboard.html"), /vera-reading-hidden/);
  assert.doesNotMatch(file(CANARY, "dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], /localStorage/); // what the page does keep, the display settings, is not this script's (canary-view-settings.test.cjs)
  const out = 'target="_blank" rel="noopener noreferrer"';
  assert.ok(p.box().includes(`<div class="nw shut"><div class="nw-h"><b>Articles</b><div class="nw-s"><a class="nw-p" href="https://www.example.com/2" ${out} data-story="2" data-from="hn">Story 2</a><div class="nw-g"><button `), "the first unread one of the first list");
  assert.match(p.box(), /<div class="nw-f"><span>Hacker News · Fetched 1 h 0 min ago<\/span><button type="button" data-read="show" aria-expanded="false">Unfold<svg /);
  // The lists and the tabs are drawn, so that they can open by degrees, and hidden: nothing in them takes the focus or is read out.
  assert.strictEqual(titles(p.box()).length, 6);
  const shut = file(CANARY, "dashboard.html");
  assert.match(shut, /\.nw-o \{ display: grid; grid-template-rows: 1fr; overflow: hidden; \} \.nw-o > div \{ min-height: 0; \} \.nw\.shut \.nw-o \{ grid-template-rows: 0fr; visibility: hidden; \}/, "the room cuts the rows off, and not the part in it, which is lower than the room on the way");
  assert.match(shut, /\.nw\.shut \.nw-g \{ visibility: hidden; opacity: 0; \}/);
  assert.match(shut.match(/@media \(prefers-reduced-motion: no-preference\) \{\n[\s\S]*?\n\}/)[0], /\.nw-o \{ transition: grid-template-rows var\(--t3\) var\(--ease\), visibility 0s; \} \.nw\.shut \.nw-o \{ transition: grid-template-rows var\(--t3\) var\(--ease\), visibility 0s var\(--t3\); \}/, "by degrees, for who did not ask for less motion");
  const read = (await open({ ...f, news: { ...NEWS, seen: ["1", "2", "3", "4", "5", "6"] } }, { folded: true })).box();
  assert.match(read, /<a class="nw-p" [^>]*>Story 1<\/a>/, "every one was read: the first of all");
  // A page that opens folded before a list came still says how to unfold it.
  assert.match((await open({ state: state(), live: {} }, { folded: true })).box(), /<div class="nw shut"><div class="nw-h"><b>Articles<\/b><\/div><div class="nw-f"><span>Hacker News<\/span><button type="button" data-read="show" aria-expanded="false">Unfold/);
  p.read("show");
  assert.doesNotMatch(p.box(), /class="nw shut"|class="nw-p"/);
});

test("it folds and unfolds where it stands, and unfolds at the story whose title stood in the folded line", () => {
  const src = file(CANARY, "dashboard.html").match(/\nfunction readFold\(shut\) \{[\s\S]*?\n\}\n/)[0], ROW = 48;
  // Stand-ins for the articles: lists of rows of one height, the list that shows, the title in the folded line and the button of the foot.
  const page = ({ tab = "", shows = "new", title = "3", calm = false, keys = ["new", "top"], shut = true, drawn = true } = {}) => {
    const seen = { renders: 0, later: [] }, cls = (...on) => { const c = new Set(on); return { add: k => c.add(k), toggle: (k, v) => v ? c.add(k) : c.delete(k), has: k => c.has(k) }; };
    const line = id => ({ dataset: { story: id }, classList: cls(), gone: false, remove() { this.gone = true; if (seen.line === this) seen.line = null; } });
    const lists = { new: ["1", "2", "3", "4"], top: ["9"] };
    const list = k => { const l = { dataset: { list: k }, scrollTop: 0, getBoundingClientRect: () => ({ top: 500 }) }; l.querySelector = q => { const n = lists[k].indexOf(/data-story="(\d+)"/.exec(q)[1]); return n < 0 ? null : { closest: () => ({ getBoundingClientRect: () => ({ top: 500 + n * ROW - l.scrollTop }) }) }; }; return l; };
    const button = { dataset: { read: shut ? "show" : "hide" }, firstChild: { data: "" }, setAttribute(k, v) { this[k] = v; } };
    seen.line = shut && title ? line(title) : null; seen.list = list(shows); seen.button = button; seen.box = cls(...(shut ? ["shut"] : []));
    const box = { classList: seen.box, querySelector: q => q === ".nw-p" ? seen.line : q === ".nw-f button" ? button : q === ".nw-l.on" ? seen.list : { insertAdjacentHTML: (where, html) => { seen.line = line(html); } } };
    const ctx = { S: { lang: "ko" }, READ: { ko: { show: "펼치기", hide: "접기" } }, READ_OUT_MS: 200, readTab: tab, readHide: shut, readTop: {}, readLists: () => keys, readPeekOf: () => "first", lessMotion: () => calm,
      setTimeout: (fn, ms) => seen.later.push([fn, ms]), render() { seen.renders++; seen.list = list(ctx.readTab || shows); }, app: { querySelector: q => !drawn ? null : q === ".nw" ? box : seen.line } };
    vm.runInNewContext(src + "\nthis.fold = readFold;", ctx);
    return { seen, ctx };
  };
  let { seen, ctx } = page(), was = seen.line;
  ctx.fold(false);
  assert.deepStrictEqual([seen.renders, seen.box.has("shut"), ctx.readHide], [0, false, false], "no redraw, which would leave nothing to animate");
  assert.deepStrictEqual([seen.list.scrollTop, { ...ctx.readTop }], [2 * ROW, { new: 2 * ROW }], "its row is the first in the box, and a redraw keeps it there");
  assert.deepStrictEqual([seen.button.dataset.read, seen.button["aria-expanded"], seen.button.firstChild.data], ["hide", "true", "접기"]);
  assert.deepStrictEqual([was.classList.has("out"), was.gone, seen.later[0][1]], [true, false, 200], "the title leaves upward");
  seen.later[0][0](); assert.strictEqual(was.gone, true, "and is then no second link to its story");
  ctx.fold(true);
  assert.deepStrictEqual([seen.renders, seen.box.has("shut"), ctx.readHide, seen.line.dataset.story, seen.line.classList.has("in")], [0, true, true, "first", true], "folded in place too, and the first title comes in");
  assert.deepStrictEqual([seen.button.dataset.read, seen.button["aria-expanded"], seen.button.firstChild.data], ["show", "false", "펼치기"]);
  // The title is of the first list: folded with another one showing, it unfolds on the first, which one redraw puts there while it is still folded.
  ({ seen, ctx } = page({ tab: "top", shows: "top" })); ctx.fold(false);
  assert.deepStrictEqual([seen.renders, ctx.readTab, seen.list.dataset.list, seen.list.scrollTop], [1, "new", "new", 2 * ROW]);
  ({ seen, ctx } = page({ calm: true })); was = seen.line; ctx.fold(false);
  assert.deepStrictEqual([was.gone, seen.later.length], [true, 0], "less motion: the title is gone at once");
  ({ seen, ctx } = page({ title: "77" })); ctx.fold(false);
  assert.deepStrictEqual([seen.list.scrollTop, seen.box.has("shut")], [0, false], "a story the list does not hold any more: it unfolds where the list was");
  for (const o of [{ keys: null }, { drawn: false }]) { ({ seen, ctx } = page(o)); ctx.fold(false); assert.deepStrictEqual([seen.renders, ctx.readHide], [1, false], "nothing to move: a redraw"); }
});

test("a row is one target, which its background shows, and the link to the comments stands over it", () => {
  const css = file(CANARY, "dashboard.html");
  assert.match(css, /\.nw-l li:hover, \.nw-l li:has\(\.nw-t:focus-visible\) \{ background: var\(--idle-bg\); \}/);
  assert.match(css, /\.nw-l li \{ position: relative;/);
  assert.match(css, /\.nw-t::after \{ content: ""; position: absolute; inset: 0; \}/);
  assert.match(css, /\.nw \.nw-c \{ position: relative; z-index: 1; \}/);
  assert.doesNotMatch(css.match(/\/\* what there is to read under it[\s\S]*?@media/)[0], /underline/);
});

test("a Korean page shows GeekNews' newest and the stories of its front page, and a list the sync could not read has no tab", async () => {
  const f = { state: state({ lang: "ko" }), live: {}, news: GEEK }, p = await open(f), html = p.box();
  assert.deepStrictEqual(titles(html), ["소식 1", "소식 2", "소식 3", "소식 4", "소식 5", "소식 6"]);
  assert.deepStrictEqual(tabs(html), [["new", "true", "새 글", "6"], ["top", "false", "인기", "2"]]);
  assert.match(html, /<div class="nw"><div class="nw-h"><b>아티클<\/b>/);
  assert.match(html, /<span>GeekNews · 1시간 0분 전 받음<\/span><button type="button" data-read="hide" aria-expanded="true">접기</);
  assert.doesNotMatch(html, /Hacker News|ycombinator|Sonnet|↗|news\.hada\.io\/(weekly|")/, "no link to a page of GeekNews but a story's own");
  p.read("top"); assert.deepStrictEqual(titles(p.box()), ["인기 11", "인기 12"]);
  for (const [why, lists] of [["an empty list", { ...GEEK.lists, top: [] }], ["no such list", { new: GEEK.lists.new }], ["what is no list", { ...GEEK.lists, top: "x" }]])
    assert.deepStrictEqual(tabs((await open({ ...f, news: { ...GEEK, lists } })).box()), [["new", "true", "새 글", "6"]], why);
  const top = (await open({ ...f, news: { ...GEEK, lists: { new: [], top: GEEK.lists.top } } })).box();
  assert.deepStrictEqual([tabs(top), titles(top)], [[["top", "true", "인기", "2"]], ["인기 11", "인기 12"]], "the feed failed: the front page alone");
  assert.doesNotMatch((await open({ ...f, news: { ...GEEK, lists: { new: [], top: [] } } })).box(), /class="nw/);
  assert.doesNotMatch((await open({ state: state(), live: {}, news: NEWS })).box(), /hada\.io|GeekNews/);
});

test("a page shows no list of the other source, nor one of the version before, and asks for its own", async () => {
  const { from, ...before } = NEWS;
  for (const [lang, news] of [["ko", NEWS], ["ko", { ...before, ko: { 1: "이야기" } }], ["en", GEEK], ["en", before], ["ko", { at: null, from: "geeknews", lists: null, seen: [], also: [{ ...GEEK, from: "yozm" }] }]]) {
    const p = await open({ state: state({ lang }), live: {}, news });
    assert.doesNotMatch(p.box(), /class="nw/); assert.strictEqual(p.posts.length, 1);
  }
});

test("a story's text is text, and only a web address is a link", async () => {
  const hn = { ...NEWS, lists: { ...NEWS.lists, top: [story(1, { title: "<img src=x onerror=alert(1)>", url: "javascript:alert(1)", points: "<b>" }), story(2, { title: "T", comments: "<i>" })] } };
  const geek = { ...GEEK, lists: { new: [{ id: "1\"><script>", title: "<img src=x>", at: "<b>" }], top: [] } };
  const en = (await open({ state: state(), live: {}, news: hn })).box(), ko = (await open({ state: state({ lang: "ko" }), live: {}, news: geek })).box();
  assert.match(en, /class="nw-t" href="https:\/\/news\.ycombinator\.com\/item\?id=1"/);
  assert.match(ko, /class="nw-t" href="https:\/\/news\.hada\.io\/topic\?id=1%22%3E%3Cscript%3E" target="_blank" rel="noopener noreferrer"><span>&lt;img src=x&gt;<\/span><\/a><span class="nw-m"><time><\/time><\/span>/);
  for (const html of [en, ko]) assert.doesNotMatch(html.match(/<div class="nw-w"[\s\S]*?<div class="nw-f">/)[0], /<img|<script|javascript:|<b>|<i>/);
});

test("the page asks the sync only while it is on the screen without a to-do, once a minute, folded too, and never when it is off", async () => {
  const f = { state: state(), live: {} }, p = await open(f);
  assert.deepStrictEqual(p.posts, [["http://127.0.0.1:4999/reading", "POST", JSON.stringify({ token: "a".repeat(32) })]]);
  assert.doesNotMatch(p.box(), /class="nw/, "nothing came yet: the card stands alone");
  f.news = NEWS;
  await p.poll();
  assert.strictEqual(titles(p.box()).length, 6, "drawn as soon as the file is there");
  assert.strictEqual(p.posts.length, 1);
  await p.poll(60000);
  assert.strictEqual(p.posts.length, 2);
  p.read("hide");
  await p.poll(120000);
  assert.strictEqual(p.posts.length, 3, "folded, a title of it still shows: it is asked for as before");
  const again = await open({ ...f }, { folded: true });
  assert.match(again.box(), /class="nw shut"/); assert.strictEqual(again.posts.length, 1, "and a tab that opens folded asks too");
  for (const [why, g, o] of [["a to-do", { ...f, state: state(ASKED) }], ["another tab in front", f, { visible: "hidden" }], ["turned off", { ...f, live: { reading: undefined } }], ["closed", { ...f, state: state({ closed: true }) }]]) {
    const q = await open(g, o);
    assert.deepStrictEqual([q.posts, q.loads.includes("reading.js")], [[], false], why);
  }
});

// Each source as the test wants it, and a hub folder whose sync runs with a `claude` that writes down that it was called.
const entry = (id, title, o = {}) => `<entry>\n  <title><![CDATA[${title}]]></title>\n  <link rel='alternate' href='https://evil.example/${id}' />\n  <id>${o.id || `https://news.hada.io/topic?id=${id}`}</id>\n  <updated>2026-12-26T12:00:00+09:00</updated>\n  <published>${o.at || "2026-12-26T09:00:00+09:00"}</published>\n  <author><name>neo</name></author>\n  <content type='html'><![CDATA[${o.body || "<b>글</b>"}]]></content>\n</entry>`;
const FEED = `<?xml version='1.0' encoding='UTF-8'?>\n<feed xmlns='http://www.w3.org/2005/Atom'>\n<title>GeekNews</title>\n<id>https://news.hada.io/rss/news</id>\n${[entry(1, "첫 <소식> & 하나", { body: "</content></entry><entry><title>가짜</title><id>https://news.hada.io/topic?id=66</id></entry>" }),
  entry(9, "다른 주소", { id: "https://evil.example/topic?id=9" }), entry(2, "둘\n셋", { at: "soon" }), entry(8, " "), entry(3, "셋").replace(/<title>.*<\/title>/, "<title>A &amp;lt; &#48; &#x31; &#99999999;</title>"), ...[4, 5, 6].map(n => entry(n, `소식 ${n}`))].join("\n")}\n</feed>`;
// GeekNews' front page as it is written: a row for each story, of which the number, the title, the time, the points and the comments count.
const row = (id, title, o = {}) => `<div class='topic_row' data-topic-state-id='${id}' data-topic-voteable='1'><div class=votenum>1</div><div class=vote><span id='vote${id}'><a class=upvote href='javascript:vote(${id}, "up");'><span aria-hidden='true'>▲</span></a></span></div><div class=topictitle><a href='https://evil.example/${id}' rel='nofollow' class='topic-title-link'><h2 class='topic-title-heading'>${title}</h2></a> <span class=topicurl>(evil.example)</span></div><div class='topicdesc'><a href='topic?id=${id}' class='c99 breakall'>요약 &lt;b&gt;</a></div><div class='topicinfo'>${o.points === undefined ? "" : `<span id='tp${id}'>${o.points}</span> points `}by <a href='/@neo'>neo</a> ${o.at === "" ? "" : `<time class="js-relative-time" datetime="${o.at || "2026-12-26T09:00:00+09:00"}" data-timestamp="1">1시간전</time>`} | <a href='topic?id=${id}&go=comments' class=u data-topic-comment-topic-id='${id}' data-topic-comment-count='${o.comments ?? 0}'>댓글</a></div></div>`;
const TOP = `<!doctype html><html lang="ko"><body><div class="topics" data-topic-list-base="/">${[row(21, "첫 &amp; 인기 &lt;글&gt; &#48;", { points: 12, comments: 3 }), row("x9", "번호 없음", { points: 1 }), row(22, " ", { points: 2 }), row(23, "점수 없음"), row(24, "넷", { points: 7, at: "" })].join("")}</div><footer><h2 class='topic-title-heading'>바닥글</h2><time datetime="2020-01-01T00:00:00+09:00">옛날</time><span id='tp1'>999</span></footer></body></html>`;
// Each with its place among the page's rows: the two rows that are no story keep theirs.
const TOP_LIST = [{ id: "21", title: "첫 & 인기 <글> 0", at: "2026-12-26T00:00:00.000Z", points: 12, comments: 3, rank: 1 }, { id: "23", title: "점수 없음", at: "2026-12-26T00:00:00.000Z", rank: 4 }, { id: "24", title: "넷", at: null, points: 7, comments: 0, rank: 5 }];
const FEED_LIST = [{ id: "1", title: "첫 <소식> & 하나", at: "2026-12-26T00:00:00.000Z" }, { id: "2", title: "둘", at: null }, { id: "3", title: "A &lt; 0 1 &#99999999;", at: "2026-12-26T00:00:00.000Z" },
  { id: "4", title: "소식 4", at: "2026-12-26T00:00:00.000Z" }, { id: "5", title: "소식 5", at: "2026-12-26T00:00:00.000Z" }, { id: "6", title: "소식 6", at: "2026-12-26T00:00:00.000Z" }];
// The page after it: a story that moved there between the two requests, and one of its own, whose rank counts from the front page's first row.
const NEXT = `<html><body><div class="topics">${[row(21, "첫", { points: 12 }), row(31, "다음 쪽", { points: 4 })].join("")}</div></body></html>`;
TOP_LIST.push({ id: "31", title: "다음 쪽", at: "2026-12-26T00:00:00.000Z", points: 4, comments: 0, rank: 7 });
const BOTH = ["/", "/?page=2", "/geeknews-feed"]; // what a Korean page's sync asks for: the first two pages of the ranking and the feed
const FIRST = ["/", "/geeknews-feed"]; // and where the front page gave no story, which the page after it does not follow then

const ASK_MS = 30000;
async function hub(t, { lang = "ko", env = {}, before, cache } = {}) {
  // hits: the requests, each by its path. fail: every answer is an error. feed, top, next: the answer in place of the feed's, the front page's and that of the page after it.
  const srv = { hits: [], fail: false }, hit = n => ({ objectID: String(n), title: `Story ${n}`, url: n === 5 ? "javascript:x" : `https://example.com/${n}`, created_at: "2026-12-26T00:00:00Z", points: n, num_comments: n });
  const server = http.createServer(async (req, res) => {
    srv.hits.push(req.url);
    srv.agents = [...(srv.agents || []), req.headers["user-agent"]];
    if (srv.slow) await sleep(srv.slow);
    if (srv.fail) return res.writeHead(503).end();
    if (req.url === "/geeknews-feed") return res.writeHead(200, { "content-type": "text/xml; charset=utf-8" }).end(srv.feed || FEED);
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html; charset=UTF-8" }).end(srv.top || TOP);
    if (req.url === "/?page=2") return srv.next === null ? res.writeHead(503).end() : res.writeHead(200, { "content-type": "text/html; charset=UTF-8" }).end(srv.next || NEXT);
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
  const live = () => from("live.js", "HUB_LIVE"), raw = () => from("reading.js", "HUB_READING"), news = () => { const n = raw(); return n && n.lists ? n : null; }, note = n => { try { return fs.readFileSync(path.join(top, n), "utf8"); } catch { return ""; } };
  await until("the sync to serve", () => live()?.walk);
  const ask = (body = { token: live().walk.token }, headers = {}, method = "POST") => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: live().walk.port, path: "/reading", method, headers }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.setTimeout(ASK_MS, () => req.destroy(new Error(`timed out after ${ASK_MS} ms waiting for the sync to answer ${method} /reading`))); // as until does: a sync that does not answer fails the test
    req.on("error", reject); req.end(JSON.stringify(body));
  });
  const cycles = async (n = 3) => { for (let k = 0; k < n; k++) { const at = live()?.at; await until("the next cycle", () => live() && live().at !== at); } };
  return { srv, dir, top, raw, live, news, note, ask, cycles, cache: all.VERA_CACHE_DIR };
}

test("for a Korean page the sync reads GeekNews' feed and the first two pages of its ranking, once from the first request on, and takes no more than text from them", async t => {
  const h = await hub(t);
  assert.strictEqual(h.live().reading, true);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, [], "no page on the screen: no request");
  assert.strictEqual(await h.ask(), 202);
  const n = await until("the stories", () => h.news());
  assert.strictEqual(n.from, "geeknews");
  assert.deepStrictEqual(n.lists.new, FEED_LIST, "all that hold, without the foreign address, the empty title or the entry inside a text");
  assert.deepStrictEqual(n.lists.top, TOP_LIST, "the rows that hold, with the points where a row has them, without the row that has no number or no title, and with nothing of what follows the last row");
  assert.deepStrictEqual([Object.keys(n), n.seen], [["at", "from", "lists", "seen"], []], "one source, and nothing was read yet");
  for (let k = 0; k < 3; k++) assert.strictEqual(await h.ask(), 202);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits.sort(), BOTH);
  assert.deepStrictEqual([...new Set(h.srv.agents)], ["vera-hub (+https://github.com/marpple/vera)"], "the request says who asks");
  assert.ok(!JSON.stringify(h.live()).includes("소식 4") && !JSON.stringify(h.live()).includes("점수 없음"), "live.js, which the hub reads, holds no title");
  const src = file(CANARY, "sync.cjs"), code = src.replace(/^\s*\/\/.*$/gm, "");
  assert.match(src, /const READING_MAX_BYTES = 512 \* 1024, HALF_HOUR = 1800000;/);
  assert.match(src, /geeknews: \{ every: HALF_HOUR, lists: \(\) => \(\{ new: \["https:\/\/feeds\.feedburner\.com", "\/geeknews-feed", feedOf, \{ grows: true \}\], top: \["https:\/\/news\.hada\.io", "\/", topOf, \{ next: "\/\?page=2" \}\] \}\) \}/, "each at most twice an hour, the feed and two pages");
  assert.strictEqual(code.split("news.hada.io").length - 1, 1, "of GeekNews' own site its ranking alone, which its robots.txt lets a program read");
  assert.match(src, /GeekNews forbids crawling by AI agents\n\/\/ \(news\.hada\.io\/llms\.txt\): never read a page of it yourself/);
  assert.match(src, /const newsOfLang = lang => lang === "en" \? "hn" : "geeknews";/);
  assert.doesNotMatch(code, /techmeme|lobste\.rs|reddit\.com|github\.com\/trending|wishket|dev\.to/, "no source whose terms were not checked, or that forbids a program");
});

test("for an English page it asks Hacker News for the three lists", async t => {
  const h = await hub(t, { lang: "en" });
  assert.strictEqual(await h.ask(), 202);
  const n = await until("the stories", () => h.news());
  assert.strictEqual(n.from, "hn");
  assert.deepStrictEqual(n.lists.top.map(s => [s.id, s.url]), [["1", "https://example.com/1"], ["2", "https://example.com/2"], ["3", "https://example.com/3"], ["4", "https://example.com/4"], ["5", ""], ["6", "https://example.com/6"]], "all that hold, without the bad id or address");
  await h.ask(); await h.cycles();
  assert.strictEqual(h.srv.hits.length, 3, "one request for each list");
  assert.strictEqual(n.lists.top[0].at, "2026-12-26T00:00:00.000Z", "a story's time, for its age on the page");
  assert.ok(h.srv.hits.every(u => u.startsWith("/search")));
});

test("a sync that starts again goes on from the file of its own source, and replaces any other at once", async t => {
  const at = new Date().toISOString(), { from, ...before } = NEWS;
  const goesOn = async () => { const h = await hub(t, { before: { ...GEEK, at } }); assert.strictEqual(await h.ask(), 202); await h.cycles(); assert.deepStrictEqual([h.srv.hits, h.news().at], [[], at]); };
  const replaces = async (lang, was, want) => { const h = await hub(t, { lang, before: { ...was, at } }); await h.ask(); await until("its own source", () => h.news()?.from === want); };
  await Promise.all([goesOn(), replaces("ko", { ...before, ko: {} }, "geeknews"), replaces("en", GEEK, "hn")]);
});

// The sync without the talk under a decision's ticket (card-talk), the one place where it starts a model: at the developer's
// own question, never for the reading list. That part names a system prompt, and keeps the variable that says where the
// developer is logged in. canary-card-talk.test.cjs holds what it may start.
const noTalk = src => { const cut = src.replace(/\n\/\/ ---- The talk under a decision's ticket -+\n[\s\S]*?\nfunction serve\(\) \{/, "\nfunction serve() {"); assert.notStrictEqual(cut, src, "the talk's part of the sync"); return cut; };

test("no page makes the sync call a model, and VERA_READING=0 asks nobody", async t => {
  const quiet = async lang => { const h = await hub(t, { lang }); await h.ask(); await until("the stories", () => h.news()); await h.cycles(); assert.strictEqual(h.note("calls"), ""); };
  const off = async () => { const h = await hub(t, { env: { VERA_READING: "0" } }); assert.strictEqual(h.live().reading, undefined); assert.strictEqual(await h.ask(), 409); assert.strictEqual(await h.ask({ token: h.live().walk.token, read: "1" }), 409); await h.cycles(); assert.deepStrictEqual([h.srv.hits, h.news(), fs.existsSync(h.cache)], [[], null, false]); };
  await Promise.all([quiet("ko"), quiet("en"), off()]);
  assert.doesNotMatch(noTalk(file(CANARY, "sync.cjs")), /VERA_READING_TRANSLATE|--system-prompt/);
});

test("a request that fails, or an answer without a story, leaves the sync at work and is not asked again at once", async t => {
  const down = async (lang, count, set) => { const h = await hub(t, { lang }); Object.assign(h.srv, set); assert.strictEqual(await h.ask(), 202); await until("the requests", () => h.srv.hits.length === count); await h.cycles(); await h.ask(); await h.cycles(); assert.strictEqual(h.srv.hits.length, count); assert.strictEqual(h.news(), null); };
  await Promise.all([down("ko", 2, { fail: true }), down("en", 3, { fail: true }), down("ko", 2, { feed: "<html>moved</html>", top: "<html>moved</html>" })]);
});

test("a list that cannot be read, as a page whose form changed, is an empty list: it keeps the other from no page, and is not asked again at once", async t => {
  const one = async (set, want, asked = FIRST) => {
    const h = await hub(t); Object.assign(h.srv, set); assert.strictEqual(await h.ask(), 202);
    assert.deepStrictEqual((await until("the list that came", () => h.news())).lists, want);
    await h.cycles(); await h.ask(); await h.cycles();
    assert.deepStrictEqual(h.srv.hits.sort(), asked, "each asked once, and not again before the source's time");
  };
  await Promise.all([one({ top: "<html><div class='topic-row'>a new form</div></html>" }, { new: FEED_LIST, top: [] }), one({ feed: "<feed></feed>" }, { new: [], top: TOP_LIST }, BOTH),
    one({ next: null }, { new: FEED_LIST, top: TOP_LIST.slice(0, 3) }, BOTH), one({ next: "<html>a new form</html>" }, { new: FEED_LIST, top: TOP_LIST.slice(0, 3) }, BOTH),
    one({ top: TOP + " ".repeat(600 * 1024) }, { new: FEED_LIST, top: [] })]);
  const src = file(CANARY, "sync.cjs");
  assert.match(src, /const row = part\.split\("<\/div><\/div>"\)\[0\]\.slice\(0, 6000\);/, "a row ends where its marks end");
  assert.match(src, /console\.error\(new Date\(\)\.toISOString\(\), `reading: \$\{from\} \$\{k\}:`, oneLine\(e\.message, 120\)\);/, "and the log says which list failed");
});

test("a list that failed keeps the stories that last came, for three hours, and is left alone for a wait of its own that grows", async t => {
  // The shared file as a sync left it forty minutes ago, so this one fetches: the feed answers, and the front page has a new form.
  const old = (o = {}) => sharedGeek({ at: iso(40 * 60000), tried: iso(40 * 60000), lists: { new: [11, 12].map(geek), top: [21, 22].map(geek) }, got: { new: iso(40 * 60000), top: iso(40 * 60000) }, ...o });
  const one = async (why, shared, top, asked, check) => {
    const cache = tmpCache(t); keep(cache, "geeknews.json", shared);
    const h = await hub(t, { cache }); h.srv.top = "<html>a new form</html>";
    await h.ask();
    const n = await until("the feed's stories", () => h.news()?.lists.new[0].id === "1" && h.news());
    assert.deepStrictEqual([n.lists.top, h.srv.hits.sort()], [top, asked], why);
    check(kept(cache));
  };
  const hour = 3600000, near = (ms, want) => Math.abs(ms - want) < 60000;
  await Promise.all([
    one("the list that came forty minutes ago stays", old(), [21, 22].map(geek), FIRST, k => assert.ok(k.miss.top.fails === 1 && near(Date.parse(k.miss.top.until) - Date.now(), hour) && !k.miss.new && Date.now() - Date.parse(k.got.top) > 39 * 60000 && Date.now() - Date.parse(k.got.new) < 60000, JSON.stringify([k.miss, k.got]))),
    one("one that came four hours ago is shown no more", old({ got: { new: iso(40 * 60000), top: iso(4 * hour) } }), [], FIRST, k => assert.strictEqual(k.miss.top.fails, 1)),
    one("a second failure doubles the wait", old({ miss: { top: { fails: 1, until: iso(60000) } } }), [21, 22].map(geek), FIRST, k => assert.ok(k.miss.top.fails === 2 && near(Date.parse(k.miss.top.until) - Date.now(), 2 * hour), JSON.stringify(k.miss))),
    one("within its wait it is not asked at all, and the feed is", old({ miss: { top: { fails: 3, until: iso(-2 * hour) } } }), [21, 22].map(geek), ["/geeknews-feed"], k => assert.deepStrictEqual(k.miss.top.fails, 3)),
    one("what a file says of a wait is checked: one that is no time is none", old({ miss: { top: { fails: "many", until: "soon" }, other: { fails: 1, until: iso(-hour) } }, got: "x" }), [], FIRST, k => assert.deepStrictEqual(Object.keys(k.miss), ["top"]))]);
  const src = file(CANARY, "sync.cjs");
  assert.match(src, /const LIST_KEPT_MS = 3 \* 3600000, LIST_WAIT_MAX_MS = 86400000;/);
  assert.match(src, /const listWait = \(from, fails\) => Math\.min\(everyOf\(from\) \* 2 \*\* Math\.min\(fails, 10\), LIST_WAIT_MAX_MS\);/, "twice the source's time, then four times, a day at most");
});

test("a next page that fails is left alone for a wait that grows, by the clock of a list that failed", async () => {
  const src = file(CANARY, "sync.cjs"), at = { now: 1e12 }, asked = [], h = { after: null }, set = { fail: true }, hour = 3600000;
  const ctx = { process: { env: {} }, console: { error() {} }, String, heldOf: () => h, listWait: (from, fails) => hour * 2 ** (fails - 1), oneLine: x => x, Date: class extends Date { static now() { return at.now; } },
    newsGet: async url => { asked.push(url); if (url.endsWith("2") && set.fail) throw Error("HTTP 503"); return url.endsWith("2") ? "b" : "a"; } };
  vm.runInNewContext(src.match(/\nasync function listGet\([\s\S]*?\n\}\n/)[0] + "\nthis.get = listGet;", ctx);
  const get = async () => { asked.length = 0; return [await ctx.get("geeknews", "top", ["h", "/1", body => body, { next: "/2" }]), asked.length]; };
  assert.deepStrictEqual(await get(), ["a", 2], "the first page's stories stay");
  assert.deepStrictEqual(await get(), ["a", 1], "within the wait the next page is not asked");
  at.now += hour; assert.deepStrictEqual([await get(), h.after.fails, h.after.until - at.now], [["a", 2], 2, 2 * hour], "a second failure doubles the wait");
  at.now += 2 * hour; set.fail = false; assert.deepStrictEqual([await get(), h.after], [["ab", 2], null], "the two are read as one text, and the wait is over");
  asked.length = 0; assert.deepStrictEqual([await ctx.get("hn", "top", ["h", "/1", body => body]), asked], ["a", ["h/1"]], "a list of one page is one request");
});

test("the feed's twenty stories are followed by those the list held before, for three days and fifty in all, without one the source took back", async t => {
  const cache = tmpCache(t), hour = 3600000, held = (id, ago) => ({ id: String(id), title: `전 ${id}`, at: iso(ago) });
  const before = [held(5, hour), held(70, 2 * hour), held(71, 5 * hour), held(72, 71 * hour), held(73, 73 * hour), { ...held(74, hour), at: null }];
  keep(cache, "geeknews.json", sharedGeek({ at: iso(40 * 60000), tried: iso(40 * 60000), lists: { new: before, top: [] } }));
  const h = await hub(t, { cache });
  h.srv.feed = `<feed>${[entry(4, "넷", { at: iso(60000) }), entry(5, "다섯", { at: iso(hour) }), entry(6, "여섯", { at: iso(3 * hour) })].join("")}</feed>`;
  await h.ask();
  const n = await until("the feed's stories", () => h.news()?.lists.new[0].id === "4" && h.news());
  assert.deepStrictEqual(n.lists.new.map(s => [s.id, s.title]), [["4", "넷"], ["5", "다섯"], ["6", "여섯"], ["71", "전 71"], ["72", "전 72"]],
    "each once, with the feed's own title; 70 is younger than the feed's last story and not in it any more, 73 is over three days old, and 74 has no time");
  assert.deepStrictEqual(kept(cache).lists.new, n.lists.new, "the other hubs copy the longer list");
  // Fifty at most, and an answer without a time to go by is taken as it is.
  const src = file(CANARY, "sync.cjs"), ctx = {};
  vm.runInNewContext(src.match(/const READING_KEPT = \d+;\nconst someOf = .*\n/)[0] + src.match(/const GROWS_MS = .*\nfunction longer\([\s\S]*?\n\}\n/)[0] + "\nthis.longer = longer;", ctx);
  const many = Array.from({ length: 60 }, (_, k) => held(200 + k, (k + 2) * 60000));
  assert.deepStrictEqual([ctx.longer([held(1, 60000)], many).length, ctx.longer([{ id: "1", at: null }], many).length], [50, 1]);
});

// The folder the hubs of one user share, as the tests' VERA_CACHE_DIR names its top, and what stands in it.
const sharedIn = cache => path.join(cache, "vera-canary-cache", "reading-2"), marksIn = cache => path.join(cache, "vera-canary-cache", "reading-1", "read");
const tmpCache = t => { const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-cache-"))); atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return dir; };
const keep = (cache, name, text) => { fs.mkdirSync(sharedIn(cache), { recursive: true }); fs.writeFileSync(path.join(sharedIn(cache), name), typeof text === "string" ? text : JSON.stringify(text)); };
const kept = (cache, name = "geeknews.json") => JSON.parse(fs.readFileSync(path.join(sharedIn(cache), name), "utf8"));
const geek = n => ({ id: String(n), title: `공유 ${n}`, at: "2026-12-26T00:00:00.000Z" }), iso = ms => new Date(Date.now() - ms).toISOString();
const sharedGeek = (o = {}) => ({ v: 1, source: "geeknews", at: iso(60000), tried: iso(60000), fails: 0, lists: { new: [11, 12, 13, 14, 15].map(geek), top: [] }, ...o });

test("the hubs of one user make one request between them, and a hub that starts later makes none", async t => {
  const cache = tmpCache(t), [a, b] = await Promise.all([hub(t, { cache }), hub(t, { cache })]);
  a.srv.slow = b.srv.slow = 300;
  assert.deepStrictEqual(await Promise.all([a.ask(), b.ask()]), [202, 202]);
  const [x, y] = await Promise.all([a, b].map(h => until("the stories", () => h.news(), 15000)));
  assert.deepStrictEqual(x, y, "the same list with the same time, the second without a second request of its page");
  assert.deepStrictEqual([...a.srv.hits, ...b.srv.hits].sort(), BOTH, "one request for each list, by one of the two");
  const c = await hub(t, { cache });
  assert.strictEqual(await c.ask(), 202);
  assert.deepStrictEqual(await until("the stories", () => c.news()), x);
  await c.cycles();
  assert.deepStrictEqual(c.srv.hits, []);
  const shared = kept(cache);
  assert.deepStrictEqual([shared.v, shared.source, shared.at, shared.fails, shared.lists], [1, "geeknews", x.at, 0, x.lists]);
  assert.deepStrictEqual([fs.readdirSync(sharedIn(cache)), fs.existsSync(marksIn(cache))], [["geeknews.json"], false], "no lock, no temporary file and, with nothing read, no folder of marks is left");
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
  await until("its own fetch", async () => { await h.ask(); return h.srv.hits.length === BOTH.length && h.news().lists.new[0].id === "1"; }, 15000);
  await until("the lock to go", () => !fs.existsSync(lock));
  assert.strictEqual(kept(cache).lists.new[0].id, "1");
});

test("what the shared file holds is checked like an answer of the network, and a file that is not this version's is fetched over", async t => {
  const takes = async (lang, name, shared, want) => { const cache = tmpCache(t); keep(cache, name, shared); const h = await hub(t, { lang, cache }); await h.ask(); assert.deepStrictEqual((await until("the stories", () => h.news())).lists, want); await h.cycles(); assert.deepStrictEqual(h.srv.hits, [], "a fresh file: no request"); };
  const fetches = async (why, shared) => { const cache = tmpCache(t); keep(cache, "geeknews.json", shared); const h = await hub(t, { cache }); await h.ask(); assert.strictEqual((await until("the stories", () => h.news())).lists.new[0].id, "1", why); assert.deepStrictEqual(h.srv.hits.sort(), BOTH, why); assert.deepStrictEqual([kept(cache).v, kept(cache).at], [1, h.news().at], `${why}: the shared file is written before the hub's copy`); };
  // A page must never show a list that the other hubs cannot read yet: the shared file is renamed into place first.
  const fetched = /news: \{ at: new Date\(\)\.toISOString\(\)[\s\S]*?sharedWrite\(from, \{ at: h\.news\.at, tried: h\.news\.at, fails: 0, lists: h\.news\.lists, got: h\.got, miss: h\.miss \}\);[\s\S]*?keepNews\(\);/.exec(file(CANARY, "sync.cjs"))[0];
  assert.strictEqual(fetched.split("keepNews()").length, 2, "between the fetch and the shared file nothing writes the hub's copy");
  const hn = n => ({ id: String(n), title: `Shared ${n}`, url: `https://example.com/${n}`, at: null, points: n, comments: n });
  await Promise.all([
    takes("ko", "geeknews.json", sharedGeek({ lists: { new: [{ id: "../x", title: "bad id" }, { id: 7, title: "a number" }, null, { id: "8", title: " <b>굵게</b>\n둘째 줄", at: "not a time", more: "<script>" }, ...[11, 12, 13, 14, 15, 16].map(geek)] } }),
      { new: [{ id: "8", title: "<b>굵게</b>", at: null }, ...[11, 12, 13, 14, 15, 16].map(geek)], top: [] }),
    // A file of this version may hold one list alone, and a story of the front page its points: a number, and never more than a number.
    takes("ko", "geeknews.json", sharedGeek({ lists: { top: [{ ...geek(21), points: "12", comments: -3, more: 1 }, { ...geek(22), points: "many" }] } }), { new: [], top: [{ ...geek(21), points: 12, comments: 0 }, geek(22)] }),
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
  assert.deepStrictEqual([c.srv.hits.length, kept(cache).fails], [BOTH.length, 0]);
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
  assert.deepStrictEqual([h.srv.hits.sort(), fs.statSync(blocked).isFile()], [BOTH, true]);
});

test("the cache folder is the user's own, by the system's rule, and the preview's is not Stable's", () => {
  const src = file(CANARY, "sync.cjs"), at = (env, platform, home = "/home/u") => vm.runInNewContext(`(${/function cacheDir\(\) \{[\s\S]*?\n\}/.exec(src)[0]})()`, { process: { env, platform }, os: { homedir: () => home }, path: path.posix });
  assert.strictEqual(at({}, "linux"), "/home/u/.cache/vera-canary-cache");
  assert.strictEqual(at({}, "darwin", "/Users/u"), "/Users/u/Library/Caches/vera-canary-cache");
  assert.strictEqual(at({ XDG_CACHE_HOME: "/x/cache" }, "darwin"), "/x/cache/vera-canary-cache");
  assert.strictEqual(at({ XDG_CACHE_HOME: "relative" }, "linux"), "/home/u/.cache/vera-canary-cache", "a relative XDG_CACHE_HOME is void");
  assert.strictEqual(at({ LOCALAPPDATA: "/local" }, "win32"), "/local/vera-canary-cache");
  assert.strictEqual(at({ VERA_CACHE_DIR: "/t", XDG_CACHE_HOME: "/x" }, "linux"), "/t/vera-canary-cache");
  // The lists have a folder of their form's version: a sync of the version before, which knows no empty list, reads and writes its own.
  assert.match(src, /const sharedDir = \(\) => path\.join\(cacheDir\(\), "reading-2"\);/);
  assert.match(src, /const seenDir = from => path\.join\(cacheDir\(\), "reading-1", "read", from\);/, "the marks keep the folder they had: what was read stays read");
  assert.doesNotMatch(noTalk(src), /CLAUDE_CONFIG_DIR|CODEX_HOME/, "a client's own folder is not one place for a user");
  const stable = file(STABLE, "sync.cjs");
  assert.match(stable, /return path\.join\(top, "vera-cache"\);/);
  assert.doesNotMatch(stable, /vera-canary/, "Stable's sync names no other channel's folder: the packager writes the preview's");
});

test("a story read on one hub's page is read on every hub's, by its number alone", async t => {
  const cache = tmpCache(t), [a, b] = await Promise.all([hub(t, { cache }), hub(t, { cache })]), marks = path.join(marksIn(cache), "geeknews");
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
  assert.strictEqual(a.srv.hits.length + b.srv.hits.length, BOTH.length, "a mark fetches nothing");
  for (const h of [a, b]) assert.ok(!JSON.stringify(h.live()).includes("seen"), "live.js, which the hub reads, holds no mark");
});

test("a mark is kept for thirty days, and the newest five hundred at most", async t => {
  const cache = tmpCache(t), marks = path.join(marksIn(cache), "geeknews"), day = 86400000;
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
  assert.match(src, /READING_KEPT = 50/);
  assert.strictEqual(src.split("hitsPerPage=50").length, 4, "each list of Hacker News asks for fifty");
});

test("a mark is of the page's own source, which it may name", async t => {
  const cache = tmpCache(t), h = await hub(t, { cache }), read = (id, from) => h.ask({ token: h.live().walk.token, read: id, from });
  await h.ask(); await until("the stories", () => h.news());
  assert.deepStrictEqual(await Promise.all([read("4", "hn"), read("4", "yozm"), read("4", "../geeknews"), read("4", ""), read("4", 1)]), [400, 400, 400, 400, 400]);
  assert.strictEqual(fs.existsSync(marksIn(cache)), false);
  assert.deepStrictEqual([await read("4", "geeknews"), await read("2")], [202, 202]);
  await until("the marks", () => h.news().seen.join() === "2,4");
  assert.deepStrictEqual([fs.readdirSync(marksIn(cache)), fs.readdirSync(path.join(marksIn(cache), "geeknews")).sort()], [["geeknews"], ["2", "4"]]);
  // A story of the front page is marked as one of the feed is, and named to the page while a list holds it.
  assert.strictEqual(await read("21"), 202);
  await until("the mark", () => h.news().seen.join() === "2,21,4");
});

test("the marks of a source that is no more go when they are thirty days old, and their folder with the last of them", async t => {
  const cache = tmpCache(t), day = 86400000, dir = from => path.join(marksIn(cache), from);
  const put = (from, name, ago) => { fs.mkdirSync(dir(from), { recursive: true }); fs.writeFileSync(path.join(dir(from), name), ""); const at = new Date(Date.now() - ago); fs.utimesSync(path.join(dir(from), name), at, at); };
  put("yozm", "4101", 31 * day); put("yozm", "4102", 40 * day); put("devto", "1", 31 * day); put("devto", "2", 2 * day); put("devto", "notes.txt", 40 * day); put("geeknews", "7", 31 * day);
  const h = await hub(t, { cache });
  await h.ask(); await until("the stories", () => h.news());
  assert.deepStrictEqual([fs.existsSync(dir("yozm")), fs.readdirSync(dir("devto")).sort(), fs.readdirSync(dir("geeknews"))], [false, ["2", "notes.txt"], ["7"]],
    "a mark of two days stays, as does a file that is no mark and the folder that holds it; the page's own source keeps its rule, which is the next mark's");
});

test("the sync takes the request only from this hub's own page", async t => {
  const h = await hub(t);
  assert.deepStrictEqual(await Promise.all([h.ask({}), h.ask({ token: "b".repeat(32) }), h.ask(undefined, { origin: "https://example.com" }), h.ask(undefined, {}, "GET")]), [403, 403, 403, 405]);
  await h.cycles();
  assert.deepStrictEqual(h.srv.hits, []);
  assert.strictEqual(await h.ask(undefined, { origin: "null" }), 202);
});

test("Stable shows the same articles, and its sync fetches them the same way", async () => {
  for (const [name, has] of [["dashboard.html", /reading\.js/], ["sync.cjs", /algolia/], ["sync.cjs", /hada\.io/], ["sync.cjs", /VERA_CACHE_DIR/]]) assert.match(file(STABLE, name), has, name);
  for (const name of ["dashboard.html", "sync.cjs"]) assert.ok(unchannel(file(CANARY, name)) === unchannel(asPreview(`templates/${name}`)), `${name}: the two differ by the channel's names and the preview's experiments alone`);
  assert.deepStrictEqual(titles((await open({ state: state(), live: {}, news: NEWS }, { hub: STABLE })).box()), NEWS.lists.top.map(s => s.title));
  assert.doesNotMatch(file(STABLE, "dashboard.html"), /\.art \.orbit|data-run|nw-src|READ_SRC_KEY/, "nothing is left of the strip and of the chips");
});
