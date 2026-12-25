"use strict";
// The Canary experiment idle-art: the ticket of an empty to-do list carries one of seven drawings in place of the cup alone,
// and the next one each time that ticket comes and after each minute it stayed. The dashboard's own script runs here in a
// stand-in window, over a state.js, a clock and a dice of the test. How the drawings look and move is checked in a real browser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), NAME = "idle-art", CANARY = "canary/skills/hub";
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const state = (top = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "high", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00",
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 1, base: "main" }] }], workers: [], decisions: [], needs: [], log: [], ...top });
const ASKED = { decisions: [{ id: "Q1", status: "open", text: "Which one?", options: ["A", "B"], recommend: "A", items: ["N1"] }] };
// The cup, as Stable draws it: the first of the seven.
const CUP = '<path d="M14 28h30v14a12 12 0 0 1-12 12h-6a12 12 0 0 1-12-12z"/><path d="M44 32h4a5 5 0 0 1 0 10h-4"/><path d="M8 59h42"/><path class="hi" d="M21 21q-3-4 0-8"/><path class="hi" d="M29 21q-3-4 0-8"/><path class="hi" d="M37 21q-3-4 0-8"/>';
const KINDS = ["", "a-dj", "a-pil", "a-bath", "a-run", "a-cat", "a-bird"]; // the group each drawing stands in, in the list's order; the cup in none
const kindOf = art => art === CUP ? "" : (/^<g class="(a-[a-z]+)">.*<\/g>$/.exec(art) || [])[1];

// A page that is open: `dice` is what Math.random() says, `now` the page's clock in ms, and `s` the state.js it reads at each poll.
async function open({ dice = 0, s = state(), hub = CANARY } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const at = { now: Date.parse("2026-12-24T10:00:00Z"), s }, polls = [];
  const Clock = class extends Date { constructor(...a) { if (a.length) super(...a); else super(at.now); } static now() { return at.now; } };
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {},
    Date: Clock, Math: Object.assign(Object.create(Math), { random: () => dice }), setInterval: (fn, ms) => { if (ms === 5000) polls.push(fn); }, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { if (e.src.split("?")[0] !== "state.js") return e.onerror(); ctx.HUB_STATE = structuredClone(at.s); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  assert.match(app.innerHTML, /<header class="top">/, "the page drew");
  assert.strictEqual(polls.length, 1, "the page polls every five seconds");
  // What stands on the ticket's stub, or null while a to-do has the section.
  const art = () => (/<div class="none"><span class="cup"><svg class="art" viewBox="0 0 64 64" aria-hidden="true">(.*?)<\/svg><\/span>/.exec(app.innerHTML) || [null, null])[1];
  // The clock goes on by `ms`, the state may change, and the page polls: it draws again when a half minute began or the state changed.
  const after = async (ms, next) => { at.now += ms; if (next) at.s = next; await polls[0](); await settle(); return art(); };
  return { art, after, html: () => app.innerHTML };
}

test("the list holds the cup and six more, each in a group of its own with a part in the page's yellow", async () => {
  const seen = [];
  for (let k = 0; k < 7; k++) seen.push((await open({ dice: k / 7 })).art());
  // The dice names the one before the first: the ticket comes with the page, so the next one is drawn.
  assert.deepStrictEqual(seen.map(kindOf), [...KINDS.slice(1), ""], "seven drawings, in the list's order from wherever the dice fell");
  assert.strictEqual(seen[6], CUP, "the cup is the one Stable draws");
  for (const art of seen) {
    assert.match(art, /<path class="hi" /, "a path in the yellow of the page");
    assert.doesNotMatch(art, /<svg|style=|fill=|stroke=|<text|[^\x20-\x7e]/, "lines alone, in the colours of the style sheet");
    for (const tag of art.match(/<[a-z]+ /g)) assert.ok(["<path ", "<circle ", "<rect ", "<g "].includes(tag), tag);
    assert.strictEqual((art.match(/<g /g) || []).length, (art.match(/<\/g>/g) || []).length, "every group closes");
  }
  assert.strictEqual((await open({ dice: 0.999999 })).art(), seen[6], "the highest the dice can fall is the last one");
});

test("a drawing stays for a minute of redraws, then the next one comes, and after the last the first", async () => {
  const p = await open({ dice: 6 / 7 }), order = [p.art()];
  assert.strictEqual(order[0], CUP);
  assert.strictEqual(await p.after(5000, state({ log: ["10:00 · A"] })), CUP, "a redraw for a changed state.js");
  assert.strictEqual(await p.after(30000), CUP, "a redraw for the next half minute");
  assert.strictEqual(await p.after(24999, state({ log: ["10:00 · A2"] })), CUP, "a redraw a millisecond before the minute is over");
  for (let k = 1; k <= 7; k++) {
    order.push(await p.after(k === 1 ? 1 : 60000, state({ log: [`10:0${k} · B`] })));
    assert.strictEqual(await p.after(30000), order[k], "and it stays through the next redraw");
  }
  assert.deepStrictEqual(order.map(kindOf), [...KINDS, ""]);
  // A page that was not drawn for longer (a tab asleep) moves on by one, not by the minutes it missed.
  assert.strictEqual(kindOf(await p.after(600000)), "a-dj");
});

test("the ticket that comes back after a to-do carries the next drawing, however soon", async () => {
  const p = await open({ dice: 6 / 7 });
  assert.strictEqual(p.art(), CUP);
  assert.strictEqual(await p.after(5000, state(ASKED)), null, "a to-do has the section");
  assert.match(p.html(), /<ol class="todo">/);
  assert.strictEqual(kindOf(await p.after(5000, state())), "a-dj", "ten seconds after the cup");
  assert.strictEqual(kindOf(await p.after(5000, state({ log: ["10:00 · A"] }))), "a-dj", "and that one stays for its minute");
  // A page that opens on a to-do draws none, and the first ticket is the one after the dice.
  const q = await open({ dice: 2 / 7, s: state(ASKED) });
  assert.strictEqual(q.art(), null);
  assert.strictEqual(await q.after(600000), null, "no drawing passes unseen");
  assert.strictEqual(kindOf(await q.after(5000, state())), "a-bath");
});

const SAY = {
  en: { how: "The hub works on by itself, so rest easy. The moment it needs a decision or an approval, it calls you right here.", t: ["Go get a coffee", "Put a record on", "Have a good stretch", "Take a long soak", "Go for a run", "Laze about like a cat", "Time for a chat"] },
  ko: { how: "허브가 알아서 일을 진행하고 있으니 마음 편히 계세요. 결정이나 승인이 필요해지면 바로 여기서 부르겠습니다.", t: ["커피 한 잔 하고 오세요", "한 곡 틀어 두셔도 됩니다", "기지개 한번 켜고 오세요", "느긋하게 몸을 풀어 두세요", "한 바퀴 뛰고 와도 됩니다", "고양이처럼 늘어져도 좋습니다", "수다 떨 시간이 났습니다"] } };

test("each drawing has a line of its own, in both locales, and a run that is over keeps the plain one", async () => {
  for (const lang of ["en", "ko"]) for (let n = 0; n < 7; n++) {
    const q = await open({ s: state({ lang }), dice: ((n + 6) % 7 + .5) / 7 });
    assert.strictEqual(kindOf(q.art()), KINDS[n], `${lang} ${n}`);
    assert.ok(q.html().includes(`</svg></span><div><b>${SAY[lang].t[n]}</b><span>${SAY[lang].how}</span></div>`), `${lang}: ${SAY[lang].t[n]}`);
  }
  assert.match((await open({ s: state({ closed: true }) })).html(), /<\/svg><\/span><div><b>Nothing for you to do now<\/b><\/div><\/div>/);
});

test("every group has its movement in the style sheet, and none of it for who asked for less motion", () => {
  const html = page(CANARY), css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  for (const kind of KINDS.slice(1)) {
    assert.ok(html.includes(`<g class="${kind}">`), `${kind} is drawn`);
    // The bath steams by the cup's own rule: its three lines of steam are its fourth to sixth paths, as the cup's are.
    if (kind === "a-bath") assert.match(html, /<g class="a-bath">(<path d="[^"]*"\/>){3}(<path class="hi" d="[^"]*"\/>){3}/);
    else assert.match(css, new RegExp(`\\.${kind} [^{]*\\{[^}]*animation: art-`), `${kind} moves`);
  }
  for (const name of new Set(css.match(/animation(?:-name)?: art-[a-z]+/g).map(a => a.split(" ")[1]))) assert.ok(css.includes(`@keyframes ${name} {`), `${name} has its frames`);
  assert.match(css, /\.art \.hi \{ stroke: var\(--clay\); stroke-width: 2\.6; animation: art-steam 3s ease-in-out infinite; \}/, "the steam is the rule of every yellow part that has no other");
  // A part that is not steam takes that rule's place with one more class, wherever the two stand in the sheet.
  for (const rule of [".art .a-dj .hi, .art .a-pil .hi, .art .a-bird .hi { animation: none; }", ".art .a-dj .kn { animation: art-fade", ".art .a-run .hi { animation: art-wind", ".art .a-cat .hi { transform-origin: 45px 56px; animation: art-tail"])
    assert.ok(css.includes(rule), rule);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^\n]*\.art \*[^{]*\{ animation: none !important; \}/);
  // Still, the runner stands in a stride: the legs and the arms are apart without the swing.
  assert.ok(css.includes(".a-run .l1, .a-run .r2 { transform: rotate(-30deg); } .a-run .l2, .a-run .r1 { transform: rotate(30deg); }"));
  // The drawings loop, so a redraw puts each of them back in phase with the page, as the page's other loops.
  assert.match(html, /function inPhase\(\) \{ if \(app\.getAnimations\) for \(const a of app\.getAnimations\(\{ subtree: true \}\)\)/);
});

test("Stable keeps the cup alone", () => {
  const html = page("skills/hub");
  assert.ok(html.includes(`<svg class="art" viewBox="0 0 64 64" aria-hidden="true">${CUP}</svg>`));
  assert.doesNotMatch(html, /ARTS|a-cat|art-tail/);
});

// The experiment touches no line another one reads: it applies to the clean root alone, and after any of the others that stand before it in the profile.
test("the experiment applies to the clean root alone and after the others, and its page draws there", async t => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), before = features.slice(0, features.indexOf(NAME));
  assert.ok(features.includes(NAME), "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
    return path.relative(ROOT, path.join(dir, "skills/hub"));
  };
  const alone = apply([NAME]);
  assert.strictEqual(kindOf((await open({ dice: 4 / 7, hub: alone })).art()), "a-cat");
  before.forEach((_, k) => apply([...before.slice(0, k + 1), NAME]));
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});
