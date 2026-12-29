"use strict";
// todo-bulk, a part of Stable and of the preview: one press chooses the hub's suggestion on every decision that has one and sends nothing;
// the band over the to-do list then lists what would go, and a second press sends them, one POST /answer for each.
// The dashboard's own script runs here in a stand-in window; the look was checked in a browser in both locales.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { stableHas, whileExperiment } = require("./channel.cjs");

const ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const page = dir => read(dir, "skills/hub/templates/dashboard.html"), CANARY = page("canary"), STABLE = page(".");
const TOKEN = "ab".repeat(16);
const dec = (id, o = {}) => ({ id, text: `Question of ${id}?`, options: [`${id} first`, `${id} second`], recommend: `${id} first`, status: "open", ...o });

// The page over one state.js, with a sync that takes answers. `press` and `tick` act as a developer would; `posts` holds what was sent.
async function open(state = {}, { html = CANARY, status = () => 201 } = {}) {
  const el = () => ({ innerHTML: "", scrollTop: 0, querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), bk = el(), now = new Date().toISOString();
  const files = { "state.js": ["HUB_STATE", { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-28 10:00", hubWorktree: "/w/hub", log: [], needs: [],
    decisions: [dec("Q1"), dec("Q2"), dec("Q3")], workers: [], lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Title N1", status: "todo", phases: 0, base: "main" }] }], ...state }],
    "live.js": ["HUB_LIVE", { at: now, stateAt: now, prs: {}, workers: {}, discovered: {}, focus: { port: 4321, token: TOKEN }, walk: { port: 4321, token: TOKEN }, answers: [] }] };
  const on = {}, posts = []; let band = false;
  app.querySelector = sel => sel === "ol.todo" && app.innerHTML.includes('<ol class="todo">') ? { insertAdjacentHTML(where, html) { band = where === "beforebegin" && html === '<div class="bk" id="bk"></div>'; } } : null;
  bk.remove = () => { band = false; bk.innerHTML = ""; };
  const ctx = { console, performance, setTimeout: () => 0, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: false }),
    fetch: async (url, o) => { if (!/\/answer$/.test(url)) return { ok: true, status: 204 }; const body = JSON.parse(o.body); posts.push(body); const s = status(body); return { status: s, json: async () => (s === 201 ? {} : { why: "changed" }) }; } };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : k === "bk" && (band || /<div class="bk" id="bk">/.test(app.innerHTML)) ? bk : null,
    addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild: e => queueMicrotask(() => { const [name, value] = files[e.src.split("?")[0]] || []; if (!name) return e.onerror(); ctx[name] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const wait = async () => { for (let k = 0; k < 60; k++) await new Promise(r => setImmediate(r)); };
  await wait();
  const fire = (type, target) => { for (const fn of on[type] || []) fn({ target, detail: 1, preventDefault() {} }); };
  return { app, bk, posts, wait,
    // What the page drew over the list: the band's inside, "" for a list with no band, null for no list.
    drawn: () => { const m = app.innerHTML.match(/<div class="sec-b">(?:<div class="bk" id="bk">([\s\S]*?)<\/div>)?<ol class="todo">/); return m ? m[1] || "" : null; },
    press: what => { fire("click", { closest: sel => sel === "[data-bk]" ? { dataset: { bk: what } } : null }); },
    pick: (n, k) => { fire("click", { closest: sel => sel === "button[data-ans][data-opt]" ? { dataset: { ans: String(n), opt: String(k) }, closest: () => null } : null }); },
    box: (n, checked) => { fire("change", { matches: sel => sel === "input[data-bk-row]", dataset: { bkRow: String(n) }, checked }); } };
}
const rows = html => [...html.matchAll(/<li><label><input type="checkbox" data-bk-row="(\d+)"( checked)?( disabled)?>(?:<b>([^<]*)<\/b>)?<span>([^<]*)<\/span><\/label><div><span>([^<]*)<\/span><i class="tag( own)?">([^<]*)<\/i><\/div><\/li>/g)]
  .map(m => ({ n: Number(m[1]), on: !!m[2], id: m[4] || "", q: m[5], answer: m[6], own: !!m[7], tag: m[8] }));

test("the band offers the press once two decisions have a suggestion, counts them, and takes no plan and no change that waits for its commit", async () => {
  for (const [lang, lead, all] of [["en", "3 decisions have a hub suggestion", "Apply all hub suggestions"], ["ko", "허브 권장안이 있는 결정 3건", "허브 권장안 모두 적용"]]) {
    const p = await open({ lang, decisions: [dec("Q1"), dec("Q2"), dec("Q3"), dec("Q4", { recommend: undefined }), dec("PLAN", { options: ["Approve"], recommend: "Approve" }), dec("CODE-N1", { unit: "u1", options: ["Approve"], recommend: "Approve" })] });
    assert.equal(p.drawn(), `<div class="bk-lead"><span>${lead}</span><button type="button" class="bk-go" data-bk="apply">${all}</button></div>`, lang);
  }
  assert.equal((await open({ decisions: [dec("Q1"), dec("Q2", { recommend: undefined })] })).drawn(), "", "one suggestion alone has its own ticket");
  assert.equal((await open({ decisions: [] })).drawn(), null, "no to-do, no band");
});

test("the press chooses the suggested row of each and sends nothing; the band lists what would go", async () => {
  const p = await open();
  p.press("apply");
  assert.deepEqual(p.posts, []);
  assert.match(p.bk.innerHTML, /^<div class="bk-h"><b>3 answers to send<\/b><span>Nothing is sent yet\. Change an answer on its ticket, or leave a row out\.<\/span><\/div><ul class="bk-l" tabindex="0" aria-label="Answers to send">/);
  assert.deepEqual(rows(p.bk.innerHTML), [1, 2, 3].map((k, n) => ({ n, on: true, id: `Q${k}`, q: `Question of Q${k}?`, answer: `Q${k} first`, own: false, tag: "hub suggests" })));
  assert.match(p.bk.innerHTML, /<div class="bk-f"><button type="button" class="bk-x" data-bk="cancel">Cancel<\/button><button type="button" class="bk-go" data-bk="send">Send 3<\/button><\/div>$/);
});

test("another row chosen on a ticket shows in the list as their own choice, and a row left out is not counted", async () => {
  const p = await open();
  p.press("apply");
  p.pick(1, 1);
  assert.deepEqual(rows(p.bk.innerHTML)[1], { n: 1, on: true, id: "Q2", q: "Question of Q2?", answer: "Q2 second", own: true, tag: "your choice" });
  p.box(2, false);
  assert.equal(rows(p.bk.innerHTML)[2].on, false);
  assert.match(p.bk.innerHTML, /<b>2 answers to send<\/b>/);
  assert.match(p.bk.innerHTML, /data-bk="send">Send 2<\/button>/);
  p.box(2, true);
  assert.match(p.bk.innerHTML, /data-bk="send">Send 3<\/button>/);
});

test("Send posts one answer for each row that is in, as Send on its ticket would, with the hash of what was shown", async () => {
  const p = await open();
  p.press("apply"); p.pick(1, 1); p.box(2, false);
  p.press("send");
  await p.wait();
  assert.deepEqual(p.posts.map(b => [b.kind, b.ref, b.option, b.token]), [["decision", "Q1", "Q1 first", TOKEN], ["decision", "Q2", "Q2 second", TOKEN]]);
  for (const b of p.posts) assert.match(b.shownHash, /^[0-9a-f]+$/);
  // The two that went show as sent on their tickets; the one left out keeps its row chosen, and one suggestion alone offers no press.
  assert.equal((p.app.innerHTML.match(/<div class="sent" role="status"/g) || []).length, 2);
  assert.equal(p.drawn(), "");
});

test("an answer the sync refuses stops the others no more than it would on its ticket", async () => {
  const p = await open({}, { status: b => b.ref === "Q2" ? 409 : 201 });
  p.press("apply"); p.press("send");
  await p.wait();
  assert.deepEqual(p.posts.map(b => b.ref), ["Q1", "Q2", "Q3"]);
  assert.equal((p.app.innerHTML.match(/<div class="sent" role="status"/g) || []).length, 2);
});

test("Cancel takes back what the press chose and keeps a row they chose themselves", async () => {
  const p = await open();
  p.pick(0, 1);            // their own choice on Q1, before the press
  p.press("apply"); p.press("cancel");
  assert.match(p.bk.innerHTML, /^<div class="bk-lead"><span>2 decisions have a hub suggestion<\/span>/, "Q2 and Q3 are free again, and Q1 keeps their choice");
  p.press("apply");
  assert.deepEqual(rows(p.bk.innerHTML).map(r => [r.id, r.answer, r.own]), [["Q1", "Q1 second", true], ["Q2", "Q2 first", false], ["Q3", "Q3 first", false]]);
});

// Written once for both sides of a promotion (channel.cjs): none of it in Stable while it is an experiment, the same band after.
test("Stable's page has the band exactly when todo-bulk is promoted: a press chooses, the list says what would go, and Send sends each", async () => {
  for (const mark of ['data-bk="apply"', "bulkHtml"]) assert.equal(STABLE.includes(mark), stableHas("todo-bulk"), mark);
  if (!stableHas("todo-bulk")) return;
  const [mine, theirs] = [await open(), await open({}, { html: STABLE })];
  for (const p of [mine, theirs]) p.press("apply");
  assert.equal(theirs.bk.innerHTML, mine.bk.innerHTML, "the list of what would go");
  assert.deepEqual(theirs.posts, [], "the press sends nothing");
  theirs.press("send");
  await theirs.wait();
  assert.deepEqual(theirs.posts.map(a => [a.ref, a.option]), [["Q1", "Q1 first"], ["Q2", "Q2 first"], ["Q3", "Q3 first"]]);
});

whileExperiment("todo-bulk", "the experiment has its line in the preview's README, and its patch changes the page alone", () => {
  assert.match(read("canary", "README.md"), /^`todo-bulk` /m);
  assert.deepEqual(read("tools/canary/todo-bulk.patch").match(/^\+\+\+ b\/.*$/gm), ["+++ b/skills/hub/templates/dashboard.html"]);
});
