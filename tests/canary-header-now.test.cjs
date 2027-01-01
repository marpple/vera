"use strict";
// header-now, a part of Stable and of the preview: with no to-do, the last line of the dashboard's header says which item the run is at and
// which one starts next, in the place and at the height of the line that leads to a to-do. The dashboard's own script runs
// here in a stand-in window, over a state.js of the test and no sync.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, status = "todo", o = {}) => ({ id, title: `Item ${id}`, status, phases: 0, base: "main", ...o });
const state = (items, top = {}, more = []) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "high", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items }, ...more], workers: [], decisions: [], needs: [], log: [], ...top });

// What the page draws from that state: the header's last line, the one these tests are about or the one that leads to a to-do.
async function draw(s, hub = "canary/skills/hub") {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { if (e.src.split("?")[0] !== "state.js") return e.onerror(); ctx.HUB_STATE = structuredClone(s); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const head = app.innerHTML.split("</header>")[0];
  assert.match(head, /<header class="top">/, "the page drew");
  return { head, line: (head.match(/<div class="hnow">.*?<\/div>(?=<\/div><\/div>)/) || [""])[0], todo: /<a class="next" href="#requests">/.test(head) };
}
const ARR = '<svg class="arr" viewBox="0 0 16 10" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4"/></svg>', DOT = '<i class="dot" aria-hidden="true"></i>', REST = '<i class="dot rest" aria-hidden="true"></i>';
const now = (id, stage, more = "") => `<span class="k on">Now</span><b class="id"><a href="#i-${id}">${id}</a></b><span class="w on">${stage}${more}</span>`;
const next = (id, why = "") => `<span class="k">Next</span><b class="id"><a href="#i-${id}">${id}</a></b><span class="w" title="${why}">${why}</span>`;

test("with no to-do, the header ends with the item in progress and the one that starts next, in both locales", async () => {
  const items = [item("N6", "review", { phases: 3 }), item("N7"), item("N8")];
  const en = await draw(state(items));
  assert.strictEqual(en.line, `<div class="hnow">${DOT}${now("N6", "Review")}${ARR}${next("N7", "after N6")}</div>`);
  assert.strictEqual(en.todo, false);
  const ko = await draw(state(items, { lang: "ko" }));
  assert.strictEqual(ko.line, `<div class="hnow">${DOT}<span class="k on">지금</span><b class="id"><a href="#i-N6">N6</a></b><span class="w on">독립 리뷰</span>${ARR}<span class="k">다음</span><b class="id"><a href="#i-N7">N7</a></b><span class="w" title="N6 다음에 시작">N6 다음에 시작</span></div>`);
  assert.ok(ko.head.includes(`</div>${ko.line}</div></div>`), "the last thing in the ticket, after the facts, where the line to a to-do stands");
});

test("every stage in progress has the words of the stage strip", async () => {
  for (const [status, words] of [["active", "Implementation"], ["review", "Review"], ["pr", "PR open · CI"]])
    assert.strictEqual((await draw(state([item("N1", status, { pr: status === "pr" ? 7 : undefined }), item("N2")]))).line, `<div class="hnow">${status === "active" ? REST : DOT}${now("N1", words)}${ARR}${next("N2", "after N1")}</div>`, status);
});

test("what the next item waits for, in its own words when state.js has them", async () => {
  const d = await draw(state([item("N6", "active"), item("N7", "todo", { ext: "Needs <the key> & a review" })]));
  assert.strictEqual(d.line, `<div class="hnow">${REST}${now("N6", "Implementation")}${ARR}${next("N7", "Needs &lt;the key&gt; &amp; a review")}</div>`);
});

test("the last item says that nothing else waits", async () => {
  const d = await draw(state([item("N6", "merged", { phases: 8 }), item("N8", "active")]));
  assert.strictEqual(d.line, `<div class="hnow">${REST}${now("N8", "Implementation")}<span class="w">Nothing else waits</span></div>`);
});

test("several in progress: the first in the lanes' order, and how many more", async () => {
  const d = await draw(state([item("N1", "pr", { pr: 3 }), item("N2")], {}, [{ name: "Other", countsAsPr: true, items: [item("M1", "active"), item("M2", "review")] }]));
  assert.strictEqual(d.line, `<div class="hnow">${DOT}${now("N1", "PR open · CI", '<small title="M1, M2">+2</small>')}${ARR}${next("N2", "after N1")}</div>`);
});

test("next is the first waiting item with nothing waiting before it: not one on hold, nor one that follows a waiting item", async () => {
  // N2 is on hold, N3 follows it in the lane, M1 names N3: M2's lane is free, but M2 follows M1. P1 follows an id state.js does not hold, which counts as past.
  const lanes = [{ name: "Second", countsAsPr: true, items: [item("M1", "todo", { after: ["N3"] }), item("M2")] }, { name: "Third", countsAsPr: true, items: [item("P1", "todo", { after: "X9" })] }];
  const d = await draw(state([item("N1", "active"), item("N2", "todo", { hold: "the developer said so" }), item("N3")], {}, lanes));
  assert.strictEqual(d.line, `<div class="hnow">${REST}${now("N1", "Implementation")}${ARR}${next("P1")}</div>`);
  // Nothing in progress: the mark rests, and the line starts with what comes next.
  const idle = await draw(state([item("N1", "merged", { phases: 8 }), item("N2")]));
  assert.strictEqual(idle.line, `<div class="hnow">${REST}${next("N2")}</div>`);
});

test("an item on hold is not what the run is at, and with nothing in progress and nothing to start there is no line", async () => {
  for (const items of [[item("N1", "active", { hold: "wait" }), item("N2", "todo", { hold: "wait" })], [item("N1", "todo", { hold: "wait" })]]) {
    const d = await draw(state(items));
    assert.deepStrictEqual([d.line, d.todo], ["", false], JSON.stringify(items.map(i => i.status)));
  }
});

test("a to-do keeps its own line, and a run that is closed or all merged has neither", async () => {
  const items = [item("N6", "active"), item("N7")];
  const todo = await draw(state(items, { needs: ["Rotate the key"] }));
  assert.deepStrictEqual([todo.line, todo.todo], ["", true]);
  assert.match(todo.head, /<a class="next" href="#requests"><span>Your task ↘<\/span><b title="[^"]*">1<\/b><\/a><\/div><\/div>/, "as it was");
  for (const s of [state(items, { closed: true }), state([item("N6", "merged", { phases: 8 }), item("N7", "merged", { phases: 8 })])]) {
    const d = await draw(s);
    assert.deepStrictEqual([d.line, d.todo], ["", false]);
  }
});

test("with a worker limit the line ends with the occupied slots, one mark each up to eight", async () => {
  const items = [item("N6", "active"), item("N7", "active"), item("N8")], workers = [{ item: "N6", tone: "active" }, { item: "N6", tone: "active" }, { item: "N7", tone: "done" }];
  const end = async top => ((await draw(state(items, { workers, ...top }))).line.match(/<span class="end">.*<\/span>(?=<\/div>$)/) || [""])[0];
  assert.strictEqual(await end({ workerCap: 4 }), '<span class="end">Slots <b>1/4</b><span class="load" aria-hidden="true"><i class="on"></i><i></i><i></i><i></i></span></span>');
  assert.strictEqual(await end({ workerCap: 4, lang: "ko" }), '<span class="end">슬롯 <b>1/4</b><span class="load" aria-hidden="true"><i class="on"></i><i></i><i></i><i></i></span></span>');
  assert.strictEqual(await end({ workerCap: 12 }), '<span class="end">Slots <b>1/12</b></span>', "too many marks for a line");
  for (const workerCap of [undefined, 0, "many"]) assert.strictEqual(await end({ workerCap }), "", String(workerCap));
});

test("the line is as high as the one it stands in for, shortens before it wraps, and moves only for who did not ask for less", () => {
  const [css] = page("canary/skills/hub").split("<script>"), [still, motion] = css.split("@media (prefers-reduced-motion: no-preference) {");
  assert.match(still, /\n\.hnow \{ margin-top: auto; border-top: 1px dashed var\(--perf\); padding-top: 13px; min-height: calc\(\.9375rem \* 1\.55 \+ 14px\);[^}]*white-space: nowrap; overflow: hidden; \}/);
  assert.match(still, /\n\.next \{ margin-top: auto; border-top: 1px dashed var\(--perf\); padding-top: 13px;[^}]*font-size: \.9375rem;/, "the letters' size and the 13px + 1px that the height above repeats");
  assert.match(still, /\.hnow \.w \{ flex: 1 1 0; min-width: 0; max-width: max-content; overflow: hidden; text-overflow: ellipsis; \}/);
  assert.match(still, /@media \(max-width: 28\.75em\) \{ \.hnow \.end, \.hnow \.w:not\(\.on\) \{ display: none; \} \}/);
  assert.doesNotMatch(still, /\.hnow[^{}]*\{[^}]*animation/);
  assert.match(motion.split("\n}")[0], /\n  \.hnow \.dot:not\(\.rest\)::after \{[^}]*animation: wn-ping 1\.6s var\(--ease\) var\(--ever\); \}/);
});

test("Stable's header draws the same line", async () => {
  assert.match(page("skills/hub"), /const hnow = /);
  const d = await draw(state([item("N6", "active"), item("N7")], { workerCap: 2, workers: [{ item: "N6", tone: "active" }] }), "skills/hub");
  assert.strictEqual(d.line, `<div class="hnow">${REST}${now("N6", "Implementation")}${ARR}${next("N7", "after N6")}<span class="end">Slots <b>1/2</b><span class="load" aria-hidden="true"><i class="on"></i><i></i></span></span></div>`);
  assert.strictEqual(d.todo, false);
});
