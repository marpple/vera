"use strict";
// The Canary experiment todo-refs: a to-do's pull request and walkthrough stand in its stub, under the id and the kind, in the
// boxes the items of the work flow carry them in, and no more as links after its title. The dashboard's own script runs here
// in a stand-in window; how the boxes look is checked in a real browser.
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

async function draw(hub = CANARY, lang = "en") {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const s = { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang, title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: ITEMS }], workers: [], decisions: [], needs: [], log: [] };
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { if (e.src.split("?")[0] !== "state.js") return e.onerror(); ctx.HUB_STATE = structuredClone(s); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  return (app.innerHTML.match(/<ol class="todo">[\s\S]*?<\/ol>/) || [""])[0];
}
// Each to-do: its id, what its stub holds after the kind, and its title line.
const rows = html => [...html.matchAll(/<li><span class="stub"><b>([^<]*)<\/b><small>[^<]*<\/small>(.*?)<\/span><div class="request-body"><div class="q">(.*?)<\/div>/g)].map(m => [m[1], m[2], m[3]]);
const PR = `<a href="${URL}12" target="_blank" rel="noopener">#12</a>`, walk = (w, text = "Walkthrough") => `<a href="walkthrough.html?w=${w}#1" target="_blank" rel="noopener">${text}</a>`;

test("a to-do's pull request and walkthrough stand in its stub, and its title holds neither", async () => {
  const got = rows(await draw());
  assert.deepStrictEqual(got.map(r => [r[0], r[1]]), [
    ["N1", `<span class="links">${walk("N1-w1")}</span>`],
    ["N2", `<span class="links">${PR}${walk("N2-w2")}</span>`],
    ["N3", `<span class="links"><span>#13</span></span>`], // a pull request without an address is a box that leads nowhere
    ["N4", ""]], "no box and no rule under the kind for an item without either");
  for (const [id, , title] of got) assert.doesNotMatch(title, /#1[23]|Walkthrough|walkthrough\.html| · /, `${id}: ${title}`);
  assert.match(got[1][2], /Item N2 <span class="pill watch">[^<]+<\/span>$/, "what changed after the approval stays beside the title");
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

test("Stable keeps them after the title", async () => {
  const got = rows(await draw("skills/hub"));
  assert.deepStrictEqual(got.map(r => r[1]), ["", "", "", ""]);
  assert.ok(got[1][2].includes(` · ${PR} · ${walk("N2-w2")}`), got[1][2]);
  assert.doesNotMatch(page("skills/hub"), /ol\.todo \.stub \.links/);
});

// It changes the line that draws a to-do, which question-card and explain-option change before it: it applies from there on.
test("the experiment applies after explain-option and each later one, and is in the profile after them", t => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== NAME), from = others.indexOf("explain-option");
  assert.ok(features.indexOf(NAME) > features.indexOf("explain-option") && from >= 0);
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
  };
  for (let k = from; k < others.length; k++) apply([...others.slice(0, k + 1), NAME]);
});
