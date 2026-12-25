"use strict";
// The Canary experiment code-bar: the dashboard's overall progress is the bar code on the lower edge of the header's ticket,
// lit as far as the work went, and the bar of the header that stays on top is the same code. Only the style changes: the page
// draws the bar as before. The dashboard's own script runs here in a stand-in window; how the code looks is checked in a real browser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), NAME = "code-bar", CANARY = "canary/skills/hub";
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const cssOf = hub => page(hub).match(/<style>([\s\S]*?)<\/style>/)[1];
// What the rule for exactly this selector declares, the last one when there are several.
const rule = (css, selector) => { const at = css.split("\n").flatMap(l => l.split("}")).filter(r => r.split("{")[0].trim() === selector); assert.ok(at.length, `no rule for ${selector}`); return at.pop().split("{")[1].trim(); };
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, status, phases) => ({ id, title: `Item ${id}`, status, phases, base: "main" });

async function draw(items, hub = CANARY) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const s = { v: 2, runtime: "orca", runId: "run_1", autonomy: "high", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items }], workers: [], decisions: [], needs: [], log: [] };
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { if (e.src.split("?")[0] !== "state.js") return e.onerror(); ctx.HUB_STATE = structuredClone(s); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  assert.match(app.innerHTML, /<header class="top">/, "the page drew");
  return app.innerHTML;
}

test("the bar is a code of three rows of bars, on the ticket's edges and against its lower one", () => {
  const css = cssOf(CANARY), code = css.match(/^:root \{ --bars: (.*); \}$/m);
  assert.ok(code, "the code is one value, for both bars");
  const rows = code[1].split(/, (?=repeating-linear-gradient)/).map(r => /^repeating-linear-gradient\(90deg, #000 0 (\d+)px, transparent \1px (\d+)px\)$/.exec(r));
  assert.ok(rows.every(Boolean), code[1]);
  // Steps that share no divisor: the rows fall on each other again only after the product of the three, wider than a third of the widest header.
  const steps = rows.map(r => Number(r[2])), gcd = (a, b) => b ? gcd(b, a % b) : a;
  assert.strictEqual(steps.length, 3);
  for (const a of steps) for (const b of steps) if (a !== b) assert.strictEqual(gcd(a, b), 1, `${a} and ${b}`);
  assert.ok(steps.reduce((a, b) => a * b) >= 385, "no stretch of the code looks like the next");
  for (const r of rows) assert.ok(Number(r[1]) < Number(r[2]), "each row leaves room between its bars");
  assert.strictEqual(rule(css, ".prog"), "position: relative; z-index: 1; height: 16px; background: #33352f; display: flex; mask: var(--bars);");
  assert.strictEqual(rule(css, ".mprog"), "display: flex; height: 6px; background: #33352f; mask: var(--bars);");
  // The notch that ends the ticket's perforation is a circle half in the ticket and half under it: the bar lies over the lower half.
  assert.match(rule(css, ".ticket::before, .ticket::after"), /position: absolute; z-index: 1;.*border-radius: 50%; background: var\(--bg\);$/);
  assert.ok(css.indexOf("\n.prog {") > css.indexOf("\n.ticket::before, .ticket::after {"), "of the two at one height, the later one is on top");
  for (const bar of [".prog", ".mprog"]) assert.doesNotMatch(rule(css, bar), /margin|transform/, `${bar}: no room around it and no slant`);
  // What the bar is made of stays: merged in green, reached and not merged in yellow, each growing from what it was.
  assert.match(css, /\.prog-done \{ background: var\(--good\); \}\n\.prog-move \{ background: var\(--clay\); \}/);
  assert.ok(css.includes(".prog > span, .mprog > span { transition: width var(--t4) var(--ease); }"));
});

test("the page draws the bar as before: the share merged, then the share reached and not merged", async () => {
  const html = await draw([item("N1", "merged", 8), item("N2", "active", 2), item("N3", "todo", 0), item("N4", "todo", 0)]);
  const fill = '<span class="prog-done" style="width:25.00%"></span><span class="prog-move" style="width:6.25%"></span>';
  assert.ok(html.includes(`<div class="prog" role="progressbar" aria-valuenow="31" aria-valuemin="0" aria-valuemax="100" aria-label="Overall progress" aria-valuetext="31% · Merged 1/4" title="Merged 1/4">${fill}</div></header>`), "the last thing in the header, under the ticket");
  assert.ok(html.includes(`<div class="mprog" aria-hidden="true">${fill}</div>`), "and in the header that stays on top");
  assert.strictEqual(await draw([item("N1", "merged", 8), item("N2", "active", 2), item("N3", "todo", 0), item("N4", "todo", 0)], "skills/hub").then(h => h.includes(fill)), true, "Stable draws the same two parts");
});

test("Stable keeps its slanted bar", () => {
  const css = cssOf("skills/hub");
  assert.match(rule(css, ".prog"), /transform: skew\(-22deg\); mask: repeating-linear-gradient\(90deg,#000 0 11px,transparent 11px 13px\);$/);
  assert.doesNotMatch(css, /--bars/);
});

// The experiment touches only the bar's own rules: it applies to the clean root alone, and before and after each of the others.
test("the experiment applies to the clean root alone, and before and after the others in the profile's order", t => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== NAME);
  assert.ok(others.length < features.length, "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
    return path.relative(ROOT, path.join(dir, "skills/hub"));
  };
  assert.strictEqual(rule(cssOf(apply([NAME])), ".prog"), "position: relative; z-index: 1; height: 16px; background: #33352f; display: flex; mask: var(--bars);");
  others.forEach((_, k) => { const some = others.slice(0, k + 1); for (const names of [[NAME, ...some], [...some, NAME]]) apply(names); });
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});
