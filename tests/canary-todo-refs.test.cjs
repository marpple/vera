"use strict";
// The Canary experiment todo-refs: a to-do's pull request and walkthrough stand in its stub, under the id and the kind, in the
// boxes the items of the work flow carry them in, and no more as links after its title. Its title does not repeat the id, and
// every to-do has one look, none lit for standing first: the stub says by its colour what the to-do asks for, the options stand
// in the frame of the field, and the send key is a sign. The dashboard's own script runs here in a stand-in window; how the
// tickets look is checked in a real browser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), NAME = "todo-refs", CANARY = "canary/skills/hub";
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, status, more = {}) => ({ id, title: `Item ${id}`, status, phases: 8, base: "main", ...more });
const URL = "https://github.com/acme/app/pull/";
// A walkthrough to approve, a merge to approve whose code changed after the walkthrough was approved, and two blocked items.
const ITEMS = [item("N1", "walk", { walkthrough: "N1-w1" }), item("N2", "ready", { pr: 12, prUrl: URL + 12, walkthrough: "N2-w2", walkApproved: "N2-w1" }),
  item("N3", "blocked", { pr: 13 }), item("N4", "blocked")];

async function draw(hub = CANARY, lang = "en", more = {}, platform = "") {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const s = { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang, title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: ITEMS }], workers: [], decisions: [], needs: [], log: [], ...more };
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { if (e.src.split("?")[0] !== "state.js") return e.onerror(); ctx.HUB_STATE = structuredClone(s); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  return (app.innerHTML.match(/<ol class="todo">[\s\S]*?<\/ol>/) || [""])[0];
}
// Each to-do: its id, what its stub holds after the kind, and its title line.
const rows = html => [...html.matchAll(/<li(?: class="tn-[a-z]+")?><span class="stub"><b>([^<]*)<\/b><small>[^<]*<\/small>(.*?)<\/span><div class="request-body"><div class="q">(.*?)<\/div>/g)].map(m => [m[1], m[2], m[3]]);
const PR = `<a href="${URL}12" target="_blank" rel="noopener">#12</a>`, walk = (w, text = "Walkthrough") => `<a href="walkthrough.html?w=${w}#1" target="_blank" rel="noopener">${text}</a>`;

test("a to-do's pull request and walkthrough stand in its stub, and its title holds neither", async () => {
  const got = rows(await draw());
  assert.deepStrictEqual(got.map(r => [r[0], r[1]]), [
    ["N1", `<span class="links">${walk("N1-w1")}</span>`],
    ["N2", `<span class="links">${PR}${walk("N2-w2")}</span>`],
    ["N3", `<span class="links"><span>#13</span></span>`], // a pull request without an address is a box that leads nowhere
    ["N4", ""]], "no box and no rule under the kind for an item without either");
  for (const [id, , title] of got) assert.doesNotMatch(title, /#1[23]|Walkthrough|walkthrough\.html| · /, `${id}: ${title}`);
  // The title leads to the item's card, and does not say the id the stub holds.
  assert.deepStrictEqual(got.map(r => r[2]), ["N1", "N2", "N3", "N4"].map(id => `<a class="to" href="#i-${id}">Item ${id}</a>${id === "N2" ? ' <span class="pill watch">Changed after OK</span>' : ""}`), "what changed after the approval stays beside the title");
  assert.deepStrictEqual(rows(await draw(CANARY, "ko")).map(r => r[1])[1], `<span class="links">${PR}${walk("N2-w2", "워크스루")}</span>`);
});

test("the boxes are the work flow's, in the colour of the stub they stand in", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.ok(css.includes("ol.todo .stub .links { display: grid; gap: 6px; margin: 10px 6px 0; padding-top: 10px; border-top: 1px dashed var(--edge, var(--perf)); }"));
  const box = /\{ padding: \.125rem 0; border: 1px solid ([^;]+); border-radius: var\(--r-ctl\); color: ([^;]+); font: 600 min\(12px, calc\(var\(--col\) \* \.19\)\)\/1\.4 var\(--sans\); letter-spacing: -\.03em; text-decoration: none; \}/;
  const flow = css.match(new RegExp("\\.node \\.links > \\* " + box.source)), todo = css.match(new RegExp("ol\\.todo \\.stub \\.links > \\* " + box.source));
  assert.ok(flow && todo, "one box, but for its two colours");
  assert.deepStrictEqual(todo.slice(1), ["color-mix(in srgb, currentColor 40%, transparent)", "inherit"], "the first to-do's stub has another colour than the others: the box takes the one it stands in");
});

test("every to-do has one look, and the first is not lit", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1];
  // Stable lights the first ticket: these rules stand before its own in the sheet and hold against them by naming the class twice.
  assert.ok(css.includes("ol.todo li:first-child { background: var(--text); color: var(--bg); }"), "the rule they replace is still Stable's");
  assert.match(css, /^ol\.todo\.todo > li:nth-child\(n\) \{ background: var\(--card\); color: var\(--text\); --ink: var\(--text\);/m);
  assert.match(css, /^ol\.todo\.todo > li:nth-child\(n\) > \.stub \{ background: var\(--bad\); color: var\(--on-solid\);/m, "the colour of the developer's turn in the status list");
  assert.match(css, /ol\.todo\.todo > li:nth-child\(n\) form\.say button\.opt, ol\.todo\.todo > li:nth-child\(n\) form\.say button\.opt:hover \{ background: var\(--clay\); border-color: var\(--clay\); color: var\(--on-solid\); \}/, "the arrow is dark on the yellow button");
  assert.match(css, /ol\.todo\.todo > li:nth-child\(n\) form\.say textarea \{ border: 1px solid var\(--line\); background: #ffffff0a; \}/);
  // --field is also the colour of the mark on the button that asks to explain: it stays the page's dark.
  assert.match(css, /^ol\.todo\.todo > li:nth-child\(n\) \{[^}]*--field: var\(--bg\);/m);
});

test("a walkthrough to-do says approve under its id in Korean, and its line is short in both locales", async () => {
  const ko = await draw(CANARY, "ko"), en = await draw();
  assert.match(ko, /<b>N1<\/b><small>승인<\/small>/);
  assert.ok(ko.includes('<div class="how">워크스루를 읽고 허브 대화에서 승인하거나 질문하세요. 승인하면 PR 이 열립니다.</div>'));
  assert.ok(en.includes('<div class="how">Read the walkthrough, then approve or ask in the hub chat. The PR opens once you approve.</div>'));
  assert.match(await draw("skills/hub", "ko"), /<small>워크스루 승인<\/small>/);
});

test("the stub names what the to-do asks for: a problem, an approval, a question, or a task of the developer's own", async () => {
  const more = { needs: ["Log in to the staging database"], decisions: [{ id: "Q1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] }] };
  const tones = html => [...html.matchAll(/<li class="tn-([a-z]+)"><span class="stub"><b>([^<]*)<\/b>/g)].map(m => [m[2], m[1]]);
  for (const lang of ["en", "ko"]) assert.deepEqual(tones(await draw(CANARY, lang, more)).sort(), [["01", "do"], ["N1", "go"], ["N2", "go"], ["N3", "bad"], ["N4", "bad"], ["Q1", "ask"]], lang);
  // A question whose first option approves, a plan or a change that waits for its commit, has a class of its own: its stub
  // is a question's, and its first option an approval's.
  const own = { decisions: [{ id: "CODE-N1", status: "open", text: "N1: adds the rule.", options: ["Approve", "Ask for changes"], items: ["N1"], unit: 3 }, { id: "PLAN", status: "open", text: "Start the plan?", options: ["Approve", "Change"] }] };
  assert.deepEqual(tones(await draw(CANARY, "en", { decisions: own.decisions, autonomy: "very-low" })).filter(([id]) => /CODE|PLAN/.test(id)).sort(), [["CODE-N1", "ok"], ["PLAN", "ok"]]);
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1];
  // In English the long word under an id stands in the narrow face of the id, on one line.
  assert.match(css, /^:lang\(en\) ol\.todo \.stub small, :lang\(en\) ol\.todo \.stub \.links > \* \{ font: 600 12px\/1\.4 var\(--display\); letter-spacing: \.02em; \} :lang\(en\) ol\.todo \.stub \.links \{ margin-inline: 2px; \} @media \(max-width: 600px\) \{ :lang\(en\) ol\.todo \.stub \.links \{ margin-inline: 0; \} :lang\(en\) ol\.todo \.stub \.links > \* \{ letter-spacing: 0; \} \}$/m);
  // The red of a problem is the rule every stub has: the three others stand after it and weigh more.
  assert.match(css, /^ol\.todo\.todo > li\.tn-go > \.stub \{ background: var\(--clay\); --edge: #7a6a00; \} ol\.todo\.todo > li:is\(\.tn-ask, \.tn-ok\) > \.stub \{ background: var\(--check\); --edge: #3f6690; \} ol\.todo\.todo > li\.tn-do > \.stub \{ background: var\(--text-3\); --edge: #55574f; \}$/m);
  assert.ok(css.indexOf("li.tn-go > .stub") > css.indexOf("ol.todo.todo > li:nth-child(n) > .stub"));
  assert.doesNotMatch(page("skills/hub"), /tn-go|toneOf/);
});

test("the options stand in the field's frame, and the box of a letter is a line that fills under the pointer", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], rule = sel => (css.split("\n").find(l => l.includes(sel + " {")) || "").split(sel + " {")[1].split("}")[0];
  assert.match(rule("ol.todo.todo .opts:has(button)"), /border: 1px solid var\(--line\); background: #ffffff0a;/);
  // Each option names its colour once, and the box draws its line and its letter in it.
  for (const [sel, colour] of [["ol.todo.todo .opts > button.opt.rec", "clay"], ["ol.todo.todo .opts > button.opt.unsure", "text-3"], ["ol.todo.todo > li:is(.tn-go, .tn-do, .tn-ok) .opts > button.opt:first-child:not(.unsure)", "good"]])
    assert.equal(rule(sel).trim(), `--k: var(--${colour}); --kt: var(--${colour});`, sel);
  const box = "ol.todo.todo .opts > button.opt::before, ol.todo.todo .opts > button.opt.rec::before, ol.todo.todo .opts > button.opt.unsure::before";
  assert.equal(rule(box).trim(), "border: 1px solid var(--k); background: none; color: var(--kt);");
  assert.equal(css.split("\n").find(l => l.startsWith("ol.todo.todo .opts > button.opt.unsure::before {")), "ol.todo.todo .opts > button.opt.unsure::before { border-style: dashed; }");
  // The row of the hub's choice and of the button that asks to explain is not filled, and under the pointer every row,
  // that button's too, takes one ground while its box fills with its colour under dark words.
  assert.match(rule("ol.todo.todo .opts > button.opt.rec, ol.todo.todo .opts > button.opt.unsure"), /background: none;/);
  const over = "ol.todo.todo .opts > button.opt:is(:hover, :focus-visible), ol.todo.todo .opts > button.opt.unsure:is(:hover, :focus-visible)";
  // The line between two rows keeps its colour there: the base rule would draw it in the ink, a bright bar across the frame.
  assert.equal(rule(over).trim(), "background: var(--hover); border-color: var(--line);");
  // Pressed, the hub's choice is swept in yellow under dark words as every other is, its tag too.
  assert.match(css, /^ol\.todo\.todo \.opts > button\.opt\.rec::after \{ background: var\(--clay\); box-shadow: none; \} ol\.todo\.todo \.opts > button\.opt\.go \.tag \{ color: inherit; \}/m);
  assert.equal(rule(over.replaceAll(":focus-visible)", ":focus-visible)::before")).trim(), "border-style: solid; background: var(--k); color: var(--on-solid);");
});

test("the field names the key that sends it with the sign of Enter", async () => {
  const sign = async platform => (page(CANARY).match(/const SEND_KEY = [^\n]*/)[0].match(platform ? /\? "([^"]+)"/ : /: "([^"]+)";/) || [])[1];
  assert.deepEqual([await sign("MacIntel"), await sign("")], ["⌘ + ↵", "Ctrl + ↵"]);
  assert.match(page("skills/hub"), /"⌘ \+ Enter" : "Ctrl \+ Enter"/);
});

test("Stable keeps them after the title", async () => {
  const got = rows(await draw("skills/hub"));
  assert.deepStrictEqual(got.map(r => r[1]), ["", "", "", ""]);
  assert.ok(got[1][2].startsWith('<a href="#i-N2">N2</a> Item N2') && got[1][2].includes(` · ${PR} · ${walk("N2-w2")}`), got[1][2]);
  assert.doesNotMatch(page("skills/hub"), /ol\.todo \.stub \.links/);
});

// It changes the line that draws a to-do, which question-card and explain-option change before it, and the line of the send
// key, which stands beside one of worker-actions: it applies from there on. What stands after it in the profile builds on it.
test("the experiment applies after worker-actions and each one up to its place in the profile", t => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.slice(0, features.indexOf(NAME)), from = others.indexOf("worker-actions");
  assert.ok(features.indexOf(NAME) > features.indexOf("worker-actions") && from >= 0);
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
  };
  for (let k = from; k < others.length; k++) apply([...others.slice(0, k + 1), NAME]);
});
