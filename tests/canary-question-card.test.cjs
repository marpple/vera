"use strict";
// The Canary experiment question-card: the to-do card of a question shows its id once, on the stub, with no word under it
// that says it is a decision, and its text starts with the question's own words. The dashboard's own script runs here in a
// stand-in window, over a state.js of the test and no sync.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "todo", phases: 0, base: "main", ...o });
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: o.items || [] }], workers: [], decisions: o.decisions || [], needs: o.needs || [], log: [], ...o.top });

// What the page draws from that state, and its to-do rows by what stands on their stub.
async function draw(s, hub = "canary/skills/hub") {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { if (e.src.split("?")[0] !== "state.js") return e.onerror(); ctx.HUB_STATE = structuredClone(s); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const rows = app.innerHTML.split(/<li(?: class="tn-[a-z]+")?>/).slice(1).map(r => r.split("</li>")[0]).filter(r => r.startsWith('<span class="stub">'));
  return { html: app.innerHTML, rows, row: id => rows.find(r => r.startsWith(`<span class="stub"><b>${id}</b>`)) || "" };
}
// The word under the id stays in the row's markup, which another experiment draws: a question's text carries a mark, and this
// rule of the page hides the word of the row that holds it. The stand-in window applies no style, so the tests read both.
const HIDES = "ol.todo li:has(.q > .ask-q) .stub small { display: none; }", MARK = '<div class="q"><span class="ask-q">';
const QUESTION = { id: "Q13", status: "open", text: "Which limit?", options: ["Ten", "Twenty"], recommend: "Ten", items: ["N2"] };

test("a question's card holds its id once, on the stub, and its text starts with the question", async () => {
  const d = await draw(state({ items: [item("N2")], decisions: [QUESTION] })), row = d.row("Q13");
  assert.ok(row.startsWith(`<span class="stub"><b>Q13</b><small>Decision</small></span><div class="request-body">${MARK}Which limit?</span></div>`), row);
  assert.strictEqual(row.match(/Q13/g).length, 1, "nowhere else in the card");
  assert.ok(page("canary/skills/hub").includes(HIDES), "no word under the id that says what a question is: the rule hides it by the mark");
  assert.match(row, /<span class="opt chat">Ten · hub suggests<\/span><span class="opt chat">Twenty<\/span>/, "its options stand as before");
  assert.match(row, /Waiting on this: <a[^>]*>N2<\/a>/);
});

test("the header still names it a decision to make, in both locales", async () => {
  for (const [lang, word, under] of [["en", "Q13 · Decision to make ↘", "Decision"], ["ko", "Q13 · 결정해야 할 것 ↘", "결정"]]) {
    const d = await draw(state({ decisions: [QUESTION], top: { lang } }));
    assert.match(d.html, new RegExp(`<a class="next" href="#requests"><span>${word}</span>`), lang);
    assert.ok(d.row("Q13").includes(`<small>${under}</small></span><div class="request-body">${MARK}`), `${lang}: the word is under the mark's rule`);
  }
});

test("a question without an id has the number of its place on the stub, and nothing before its words", async () => {
  const d = await draw(state({ decisions: [{ status: "open", text: "Which colour?", options: ["Red", "Blue"] }] }));
  assert.strictEqual(d.rows.length, 1);
  assert.ok(d.rows[0].startsWith(`<span class="stub"><b>01</b><small>Decision</small></span><div class="request-body">${MARK}Which colour?</span></div>`), d.rows[0]);
});

test("a change that waits for its commit keeps the number of the change after its words", async () => {
  const d = await draw(state({ items: [item("N2", { status: "active" })], decisions: [{ id: "CODE-N2", status: "open", text: "N2: adds the rule.", options: ["Approve", "Ask for changes"], items: ["N2"], unit: 3 }], top: { autonomy: "very-low" } }));
  assert.ok(d.row("CODE-N2").startsWith(`<span class="stub"><b>CODE-N2</b><small>Decision</small></span><div class="request-body">${MARK}N2: adds the rule.</span> <span class="pill">Change 3</span></div>`), d.row("CODE-N2"));
});

test("every other kind of to-do keeps the word under its id", async () => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "aa" }), ready = item("N3", { status: "ready", phases: 7, pr: 7, head: "d4e5f6a", walkthrough: "N3-w1", walkApproved: "N3-w1", reviewedDiff: "bb" });
  const d = await draw(state({ items: [walk, ready, item("N4", { status: "blocked", ext: "No key." })], needs: ["Rotate the key"], decisions: [QUESTION] }));
  assert.match(d.row("N1"), /^<span class="stub"><b>N1<\/b><small>Walkthrough<\/small>(?:<span class="links">.*?<\/span>)?<\/span><div/); // the links in the stub: the experiment todo-refs
  assert.match(d.row("N3"), /^<span class="stub"><b>N3<\/b><small>Merge<\/small>(?:<span class="links">.*?<\/span>)?<\/span><div/);
  assert.match(d.row("N4"), /^<span class="stub"><b>N4<\/b><small>Blocked<\/small>(?:<span class="links">.*?<\/span>)?<\/span><div/);
  assert.ok(d.rows.some(r => /^<span class="stub"><b>\d\d<\/b><small>Your task<\/small><\/span>/.test(r)), "a task of the developer's own");
  assert.deepStrictEqual(d.rows.filter(r => r.includes("ask-q")).map(r => r.slice(0, 31)), ['<span class="stub"><b>Q13</b><s'], "only the question carries the mark that hides it");
});

test("Stable's card is as it was: the id before the question, and the word under it", async () => {
  const d = await draw(state({ decisions: [QUESTION] }), "skills/hub");
  assert.ok(d.row("Q13").startsWith('<span class="stub"><b>Q13</b><small>Decision</small></span><div class="request-body"><div class="q"><b>Q13</b> Which limit?</div>'), d.row("Q13"));
  assert.ok(!d.html.includes("ask-q") && !page("skills/hub").includes("ask-q"), "and no rule that hides it");
});

// Each set is applied for real, one patch after the other: `git apply --check a b` compares each with the clean root alone.
test("the experiment applies to the clean root alone, and before and after the others in the profile's order", t => {
  const NAME = "question-card", { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== NAME);
  assert.ok(others.length < features.length, "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
  };
  apply([NAME]);
  // The first other one, the first two, and so on: a later one may need those before it.
  others.forEach((_, k) => { const some = others.slice(0, k + 1); for (const names of [some, [NAME, ...some], [...some, NAME]]) apply(names); });
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});
