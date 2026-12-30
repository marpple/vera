"use strict";
// hub-plan, a part of Stable and of the preview: the foot of the HUB card is a list in the order of time, one row for each part, and the
// count of places stands on the card's stub.
// The dashboard's own script runs here in a stand-in window; the look was checked in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, ".."), page = dir => fs.readFileSync(path.join(ROOT, dir, "skills/hub/templates/dashboard.html"), "utf8"), CANARY = page("canary"), STABLE = page(".");
const TOKEN = "ab".repeat(16), item = (id, status, o = {}) => ({ id, title: "Title " + id, status, phases: status === "active" ? 2 : 0, base: "main", ...o });
const worker = id => ({ item: id, tone: "active", state: "At it", path: "/w/" + id });

// The HUB card the page draws over one state.js, for a hub in its turn.
async function card(html, state = {}) {
  const el = () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), now = new Date().toISOString();
  const files = { "state.js": ["HUB_STATE", { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-27 10:00", hubWorktree: "/w/hub", workerCap: 4, log: ["09:58 · Started the worker for N1"], needs: [], decisions: [],
    workers: [worker("N1")], lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active"), item("N2", "todo", { ext: "Stacked on N1." }), item("N3", "todo", { after: ["N2"] })] }], ...state }],
    "live.js": ["HUB_LIVE", { at: now, stateAt: now, prs: {}, workers: {}, discovered: {}, focus: { port: 4321, token: TOKEN }, walk: { port: 4321, token: TOKEN }, answers: [], hubSession: { state: "working", since: now, say: "Reading the review", wakes: { count: 0, at: null } } }] };
  const ctx = { console, performance, setTimeout: () => 0, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: false }), fetch: async () => ({ ok: true, status: 204 }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { const [name, value] = files[e.src.split("?")[0]] || []; if (!name) return e.onerror(); ctx[name] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r));
  const hub = app.innerHTML.match(/<div class="tk hb [\s\S]*?<\/dl><\/div><\/div>/);
  assert.ok(hub, "the page drew a HUB card");
  return hub[0].replace(/<svg class="(mk|si)[\s\S]*?<\/svg>/g, "");
}
const boxes = (on, off) => `<span class="load" aria-hidden="true">${'<i class="on"></i>'.repeat(on)}${"<i></i>".repeat(off)}</span>`;
const stub = html => html.match(/<(?:button|div)[^>]*class="tk-stub[^>]*>([\s\S]*?)<\/(?:button|div)><div class="tk-body">/)[1];
const plan = html => html.match(/<dl class="plan">([\s\S]*)<\/dl>/)[1], head = html => html.match(/<div class="foot-h">([\s\S]*?)<\/div>/)[1];

test("the stub counts the places under the name, with a box for each, and the foot's heading says the count only to who hears the page", async () => {
  for (const [lang, word, title, said] of [["en", "Slots", "HUB progress", "Slots 1/4"], ["ko", "슬롯", "HUB의 진행", "슬롯 1/4"]]) {
    const html = await card(CANARY, { lang });
    assert.equal(stub(html), `<b>HUB</b><span class="hb-slots"><span class="n"><b>1</b>/4</span>${boxes(1, 3)}<small>${word}</small></span>`, lang);
    assert.equal(head(html), `<span>${title}</span><span class="heard">${said}</span>`, lang + ": the stub is a button with a name of its own");
  }
  const full = await card(CANARY, { workerCap: 2, workers: [worker("N1"), worker("N2")], lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active"), item("N2", "active")] }] });
  assert.match(stub(full), new RegExp(`<b>2</b>/2</span>${boxes(2, 0).replace(/[/]/g, "\\/")}`), "every place taken");
  const none = await card(CANARY, { workerCap: 0 });
  assert.equal(stub(none), "<b>HUB</b>", "no cap, no count");
  assert.equal(head(none), "<span>HUB progress</span>");
});

test("the foot is one row for each part in the order of time: an id or the entry's time in one column, the words in the next", async () => {
  assert.equal(plan(await card(CANARY)),
    '<div class="past"><dt>Just now</dt><dd><time>09:58</time><span class="said">Started the worker for N1</span></dd></div>' +
    '<div class="cur"><dt>In use</dt><dd><div><span class="ids"><b>N1</b></span><small>Title N1</small></div></dd></div>' +
    '<div class="soon"><dt>Next</dt><dd><div><span class="ids"><b>N2</b></span><small>Stacked on N1.</small></div></dd></div>' +
    '<div class="later"><dt>Later</dt><dd><div class="rest"><b>N3</b></div></dd></div>');
  // Two items that wait for the same thing share a row, one without a reason says so, and what is past the third reason stands in a row of ids.
  const lanes = [["N1", "Same"], ["N2", "Same"], ["N3", ""], ["N4", "B"], ["N5", "C"]].map(([id, ext]) => ({ name: "L" + id, countsAsPr: true, items: [item(id, "todo", { ext })] }));
  const idle = plan(await card(CANARY, { workers: [], log: [], lanes }));
  assert.equal(idle, '<div class="cur"><dt>In use</dt><dd><span class="free">None</span></dd></div>' +
    '<div class="soon"><dt>Next</dt><dd><div><span class="ids"><b>N1</b> <b>N2</b></span><small>Same</small></div><div><span class="ids"><b>N3</b></span><small class="gap">No reason written yet</small></div>' +
    '<div><span class="ids"><b>N4</b></span><small>B</small></div><div class="rest"><b>N5</b></div></dd></div>');
  const bad = '<img src=x onerror="x">';
  assert.ok(!(await card(CANARY, { lanes: [{ name: "Lane", countsAsPr: true, items: [{ ...item("N1", "active"), title: bad }] }] })).includes("<img"), "a title is text");
});

test("its styles stand in a sheet of their own, after the page's, and the rows share three columns", () => {
  const sheets = html => [...html.matchAll(/<style>\n([\s\S]*?)<\/style>/g)].map(m => m[1]), views = s => s.startsWith("/* The display settings"), all = sheets(CANARY), own = all.filter(s => s.includes(".hb-slots") && !views(s));
  assert.equal(all[0], sheets(STABLE)[0], "the page's own sheet is Stable's");
  assert.ok(own.length === 1 && own[0] !== all[0]);
  assert.match(own[0], /^\.hb \.plan \{ display: grid; grid-template-columns: max-content max-content minmax\(0, 1fr\);/m);
  assert.match(own[0], /^\.hb \.plan > div \{ grid-column: 1 \/ -1; display: grid; grid-template-columns: subgrid;/m);
  // Four boxes to a row (four of 10px and three gaps of 3px), and fewer stand in the middle, under the count.
  assert.match(own[0], /\.hb-slots \.load \{ display: flex; flex-wrap: wrap; justify-content: center; gap: 3px; max-width: 49px;/);
  assert.match(own[0], /\.hb-slots \.load i \{ width: 10px;/);
  // The preview's other sheets reach none of the words this one adds to the card, but for that of view-settings, whose views give them sizes of their own.
  for (const name of ["heard", "said", "ids", "free", "rest", "hb-slots"]) for (const other of all.slice(1).filter(s => s !== own[0] && !views(s))) assert.doesNotMatch(other, new RegExp("\\." + name + "\\b"), name);
  assert.deepEqual(sheets(require("./helpers.cjs").asPreview("templates/dashboard.html")), all, "Stable's page has the same sheets, but for what an experiment of the profile adds to one");
});

test("Stable's card is the preview's: the count on the stub, and the foot in rows", async () => {
  for (const lang of ["en", "ko"]) assert.equal(await card(STABLE, { lang }), await card(CANARY, { lang }), lang);
  const html = await card(STABLE);
  assert.equal(stub(html), `<b>HUB</b><span class="hb-slots"><span class="n"><b>1</b>/4</span>${boxes(1, 3)}<small>Slots</small></span>`);
  assert.equal(head(html), '<span>HUB progress</span><span class="heard">Slots 1/4</span>');
});
