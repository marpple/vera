"use strict";
// flow-summary, a part of Stable and of the preview: the work flow section of the dashboard has a button in each lane's band that
// summarizes the lane, and one beside its head line for all lanes. A summarized lane draws a row for each card in place of the
// cards: the state, the id and the title that lead to the card, the checkpoints as dots and the pull request, and under them
// one sentence of where the item stands with the card's pills. A merged item has the first line alone. Which lanes are
// summarized is the page's own: every lane starts in full, and the choice holds through a redraw.
// The dashboard's own script runs here in a stand-in window, over a state.js of the test and no sync. How it looks is for a browser to show.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { stableHas } = require("./channel.cjs");
const { everyView, noFolds } = require("./page.cjs");

const ROOT = path.join(__dirname, "..");
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const PREVIEW = "canary/skills/hub", STABLE = "skills/hub";
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, status = "todo", o = {}) => ({ id, title: `Item ${id}`, status, phases: 0, base: "main", ...o });
const state = (lanes, top = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-27 10:00",
  flowSummary: "One → Two", lanes: lanes.map(([name, ...items]) => ({ name, countsAsPr: true, items })), workers: [], decisions: [], needs: [], log: [], ...top });
const TWO = [["One", item("N1", "merged", { phases: 8, pr: 7, prUrl: "https://github.com/a/b/pull/7", done: "Stores it." }), item("N2", "active", { phases: 2, done: "Four tests pass.", risk: ["migration"] })],
  ["Two & <more>", item("N3", "todo", { after: ["N2"] }), item("N4", "todo", { ext: "Needs <the key>" })]];

// The page over that state. `flow` is the work flow section as drawn, `lanes` each lane's name, whether it is summarized, what its button says and its rows,
// `press` a click on a summary button (a lane's place, or none for the one of all lanes), `follow` a click on a link, and `redraw` the page's own render().
async function draw(s, { hub = PREVIEW, live = null } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), on = [], scrolled = [], went = [];
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }),
    history: { replaceState: (a, b, to) => went.push(to) } };
  const flow = () => (app.innerHTML.match(/<section class="sec" aria-label="(?:Work flow|개발 흐름)">.*?<\/section>/s) || [""])[0];
  const lanes = () => flow().split(/<div class="lane(?= sm"|")/).slice(1).map(l => ({ sum: l.startsWith(' sm"'), name: l.match(/<div class="lane-t"><b>(.*?)<\/b>/)[1], cards: l.split('<div class="node ').length - 1,
    button: (l.match(/<button type="button" class="sm-b" data-sum="\d+" aria-pressed="(true|false)">/) || [])[1], rows: (l.split('<div class="rows">')[1] || "").replace(/<\/div><\/div>(<\/div><\/section>)?$/, "").split('<div class="sr ').slice(1).map(r => `<div class="sr ${r}`) }));
  const all = () => (flow().match(/data-sum-all aria-pressed="(true|false)"/) || [])[1];
  // A button as the press handler reads it, and the one the page looks for after its redraw, which stands in the lane or the section the window is to stay at.
  const button = at => ({ dataset: at === undefined ? {} : { sum: String(at) }, getAttribute: () => at === undefined ? all() : lanes()[at].button,
    closest: q => q === ".lane" ? (at === undefined ? null : { scrollIntoView: o => scrolled.push([at, { ...o }]) }) : q === ".sec" ? { scrollIntoView: o => scrolled.push(["section", { ...o }]) } : null });
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, createElement: () => ({ remove() {} }), addEventListener: (type, fn) => { if (type === "click") on.push(fn); },
    getElementById: k => k === "app" ? app : app.innerHTML.includes(` id="${k}"`) ? { scrollIntoView: o => scrolled.push([k, { ...o }]) } : null,
    querySelector: q => q === "button[data-sum-all]" ? button(undefined) : /^button\[data-sum="\d+"\]$/.test(q) ? button(Number(q.match(/\d+/)[0])) : null, querySelectorAll: () => [],
    head: { appendChild: e => queueMicrotask(() => { const f = e.src.split("?")[0]; if (f === "state.js") ctx.HUB_STATE = structuredClone(s); else if (f === "live.js" && live) ctx.HUB_LIVE = structuredClone(live); else return e.onerror(); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  assert.match(app.innerHTML, /<header class="top">/, "the page drew");
  const click = (hit, kind) => { const e = { stopped: false, preventDefault() { this.stopped = true; }, target: { closest: q => (kind === "button" && q.startsWith("button[data-sum]")) || (kind === "link" && q.startsWith("a[href")) ? hit : null } }; for (const fn of on) fn(e); return e.stopped; };
  return { app, flow, lanes, all, scrolled, went, press: at => click(button(at), "button"), follow: href => click({ getAttribute: () => href }, "link"), redraw: () => vm.runInContext("render()", ctx) };
}
const ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
const dots = n => `<span class="sr-r" aria-hidden="true">${Array.from({ length: 8 }, (_, k) => `<i${k < n ? ' class="on"' : ""}></i>`).join("")}</span>`;
const strip = row => row.replace(/<span class="sr-i" title="([^"]*)">.*?<\/span>(?=<a class="sr-t"|<span class="sr-t")/s, '<span class="sr-i" title="$1"></span>');

test("each lane's band and the work flow's head have a summary button, and every lane starts in full, in both locales", async () => {
  const en = await draw(state(TWO));
  assert.ok(noFolds(en.flow()).includes(`<div class="sec-b"><button type="button" class="sm-b sm-all" data-sum-all aria-pressed="false">${ICON}Summarize all</button><div class="lane-h"><span>One</span> <span><i>→</i>Two</span></div>`), "before the order of the work, beside which it stands");
  assert.deepEqual(en.lanes().map(l => [l.name, l.sum, l.button, l.cards, l.rows.length]), [["One", false, "false", 2, 0], ["Two &amp; &lt;more&gt;", false, "false", 2, 0]]);
  assert.ok(en.flow().includes(`<button type="button" class="sm-b" data-sum="1" aria-pressed="false">${ICON}Summary</button></div><div class="flow">`), "the button ends the band");
  const ko = await draw(state(TWO, { lang: "ko" }));
  assert.ok(ko.flow().includes(`data-sum-all aria-pressed="false">${ICON}전체 요약</button>`) && ko.flow().includes(`data-sum="0" aria-pressed="false">${ICON}요약</button>`));
  // Without the order of the work the button stands alone, and without a lane there is none.
  assert.ok(noFolds((await draw(state(TWO, { flowSummary: "" }))).flow()).includes(`Summarize all</button>\n  <div class="lane">`));
  assert.doesNotMatch((await draw(state([]))).flow(), /sm-b/);
});

test("a row says the state, the id and the title, the checkpoints and the pull request, and one sentence with the card's pills", async () => {
  const d = await draw(state(TWO), { live: { at: new Date().toISOString(), stateAt: new Date().toISOString(), workers: { N2: { at: new Date().toISOString(), state: "working", say: "Runs <all> tests" } }, prs: {}, hub: { count: 0, items: {} }, answers: [] } });
  d.press(undefined);
  const [one, two] = d.lanes().map(l => l.rows.map(strip));
  assert.deepEqual(d.lanes().map(l => [l.sum, l.cards]), [[true, 0], [true, 0]], "the rows stand in place of the cards");
  assert.equal(one[0], `<div class="sr k-done"><span class="sr-i" title="Merged"></span><a class="sr-t" href="#i-N1"><b>N1</b><span>Item N1</span></a>${dots(8)}<span class="sr-p"><a href="https://github.com/a/b/pull/7" target="_blank" rel="noopener">#7</a></span></div>`,
    "a merged item: one line, all eight checkpoints, no sentence");
  assert.match(one[1], /^<div class="sr k-\w+"><span class="sr-i" title="[^"]+"><\/span><a class="sr-t" href="#i-N2"><b>N2<\/b><span>Item N2<\/span><\/a>/);
  assert.ok(one[1].endsWith(`${dots(2)}<div class="sr-l"><span><b>▸</b> Runs &lt;all&gt; tests</span><span class="pills"><span class="pill watch">migration</span></span></div></div>`), "what the worker says now, before what was done");
  assert.ok(two[0].endsWith(`${dots(0)}<div class="sr-l"><span>Must finish first: <a href="#i-N2">N2</a></span></div></div>`), "with nothing else to say, what must finish first");
  assert.ok(two[1].endsWith(`${dots(0)}<div class="sr-l"><span>Needs &lt;the key&gt;</span></div></div>`), "the hub's own words about the item");
  // The worker's line leads only while the item is built: later it is the worker's last report, and the hub's words say where the item stands.
  const at = new Date().toISOString(), said = { at, stateAt: at, workers: { N5: { at, state: "working", say: "All done, the pull request is open" } }, prs: {}, hub: { count: 0, items: {} }, answers: [] };
  const later = await draw(state([["One", item("N5", "pr", { phases: 6, pr: 9, ext: "Waits for its checks", done: "Counts them." })]]), { live: said });
  later.press(0);
  assert.match(later.lanes()[0].rows[0], /<div class="sr-l"><span>Waits for its checks<\/span>/);
  // Without a worker's line: what was done so far. An id that cannot be a link is no link.
  const still = await draw(state([["One", item("N2", "active", { phases: 2, done: "Four tests pass." }), item("N 9", "todo", { hold: "the key is missing." })]]));
  still.press(0);
  const rows = still.lanes()[0].rows.map(strip);
  assert.ok(rows[0].endsWith(`${dots(2)}<div class="sr-l"><span>Four tests pass.</span></div></div>`));
  assert.match(rows[1], /<span class="sr-t"><b>N 9<\/b><span>Item N 9<\/span><\/span>/);
  assert.match(rows[1], /<div class="sr-l"><span>[^<]*the key is missing[^<]*<\/span><\/div><\/div>$/, "why it is held comes first");
});

test("a press summarizes one lane or all of them, and a redraw keeps the choice", async () => {
  const d = await draw(state(TWO)), shown = () => [d.lanes().map(l => [l.sum, l.button, l.cards, l.rows.length]), d.all()];
  d.press(0);
  assert.deepEqual(shown(), [[[true, "true", 0, 2], [false, "false", 2, 0]], "false"], "that lane alone, and the button of all lanes is pressed only when every lane is");
  assert.deepEqual(d.scrolled, [[0, { block: "nearest", behavior: "auto" }]], "the window stays at the summarized lane");
  d.redraw();
  assert.deepEqual(shown(), [[[true, "true", 0, 2], [false, "false", 2, 0]], "false"], "drawn again as it was left");
  d.press(undefined);
  assert.deepEqual(shown(), [[[true, "true", 0, 2], [true, "true", 0, 2]], "true"], "the button of all lanes summarizes the rest");
  assert.deepEqual(d.scrolled.at(-1), ["section", { block: "nearest", behavior: "auto" }]);
  d.press(undefined);
  assert.deepEqual(shown(), [[[false, "false", 2, 0], [false, "false", 2, 0]], "false"], "and pressed again it shows every lane in full");
  d.press(1);
  d.press(1);
  assert.deepEqual(shown(), [[[false, "false", 2, 0], [false, "false", 2, 0]], "false"], "a lane's own button shows it in full again");
  assert.equal(d.scrolled.length, 3, "showing a lane in full moves nothing");
});

test("a link to a card in a summarized lane shows that lane in full and goes to the card", async () => {
  const d = await draw(state(TWO));
  d.press(undefined);
  assert.equal(d.follow("#i-N3"), true, "the page goes there itself: the link was drawn again");
  assert.deepEqual(d.lanes().map(l => l.sum), [true, false], "the lane of the card, and no other");
  assert.deepEqual([d.went, d.scrolled.at(-1)], [["#i-N3"], ["i-N3", { block: "start", behavior: "auto" }]]);
  assert.deepEqual([d.follow("#i-N3"), d.follow("#i-N0"), d.went.length], [false, false, 1], "a link to a card that is drawn, or to none, is the browser's to follow");
  d.redraw();
  assert.deepEqual(d.lanes().map(l => l.sum), [true, false]);
});

test("the words of a hold stand once on the page: not in a row whose to-do says them", async () => {
  const held = state([["One", item("N1", "active", { phases: 2, hold: "the key is missing" })]]), d = await draw(held);
  const times = () => d.app.innerHTML.split("the key is missing").length - 1, before = times();
  d.press(0);
  assert.equal(times(), before, "as many as with the card");
});

// Written once for both sides of a promotion (channel.cjs): no summary in Stable while it is an experiment, the same one after.
test("Stable's dashboard has the summary exactly when flow-summary is promoted", async () => {
  const has = stableHas("flow-summary"), d = await draw(state(TWO), { hub: STABLE }), p = await draw(state(TWO));
  assert.equal(/sm-b|data-sum|class="rows"|class="sr /.test(d.app.innerHTML), has);
  assert.equal(/sumAll|\.sm-b/.test(page(STABLE)), has);
  assert.equal(d.lanes().length, 2, "its lanes are drawn in either case");
  if (!has) return;
  const flow = drawn => noFolds(drawn.flow()); // without what the preview's fold-sections adds to the section's stub
  assert.equal(flow(d), flow(p), "every lane in full at first");
  d.press(0); p.press(0);
  assert.equal(d.lanes()[0].sum, true);
  assert.equal(flow(d), flow(p), "and a summarized lane drawn as the preview draws it");
  // The packager adds the preview's strip under the body tag, and moves the place of the update notice into it. Stable's
  // page is taken as the preview packages it: with the experiments of the profile, which are not this feature's.
  assert.equal(page(PREVIEW).replace(/\n<style>#vc\{.*\n<div id="vc">.*/, ""), require("./helpers.cjs").asPreview("templates/dashboard.html").replace(/\n<style>#vs\{.*\n<div id="vs">.*/, ""), "the two pages differ by the channel's strip and the profile's experiments alone");
});

test("the summary's styles stand in a sheet of their own, and a row that waits or is stuck is drawn like the others", () => {
  const sheets = [...page(PREVIEW).matchAll(/<style>\n([\s\S]*?)<\/style>/g)].map(m => m[1]), own = sheets.filter(s => /\.sm-b\b/.test(everyView(s))); // the views of view-settings set its sizes again, in a sheet of theirs
  assert.equal(page(STABLE).match(/<style>([\s\S]*?)<\/style>/)[1], page(PREVIEW).match(/<style>([\s\S]*?)<\/style>/)[1], "the page's own sheet is Stable's");
  assert.equal(own.length, 1);
  assert.match(own[0], /^\.rows \{ display: grid; grid-template-columns: max-content fit-content\(38%\) minmax\(0, 1fr\) auto auto;/m, "the rows share the lane's columns");
  assert.match(own[0], /^\.sr \{[^}]*grid-template-columns: subgrid;[^}]*border-left: 3px solid var\(--s\);/m, "a row has the colour of its state on its edge");
  assert.doesNotMatch(own[0], /\.k-(wait|stop|soon|ready)\b/, "only a merged row steps back");
  assert.doesNotMatch(own[0], /(^|[ ,}])\.(sum|tk|hb|node)\b[^{]*\{[^}]*grid-template-columns/m, "and no rule of the cards is set again");
});
