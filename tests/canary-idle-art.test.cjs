"use strict";
// The Canary experiment idle-art: the ticket of an empty to-do list carries one of 24 drawings in place of the cup alone,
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
// The cup, as Stable draws it: the first of them.
const CUP = '<path d="M14 28h30v14a12 12 0 0 1-12 12h-6a12 12 0 0 1-12-12z"/><path d="M44 32h4a5 5 0 0 1 0 10h-4"/><path d="M8 59h42"/><path class="hi" d="M21 21q-3-4 0-8"/><path class="hi" d="M29 21q-3-4 0-8"/><path class="hi" d="M37 21q-3-4 0-8"/>';
// The group each drawing stands in, in the list's order: by turns something to rest with, to play with and to move with. The cup stands in none.
const KINDS = ["", "a-dj", "a-pil", "a-bath", "a-run", "a-cat", "a-bird", "a-ham", "a-pad", "a-bike", "a-nap", "a-uke", "a-rope", "a-book", "a-kite", "a-bell", "a-zen", "a-fish", "a-hoop", "a-pot", "a-dice", "a-swim", "a-plane", "a-dog"], N = KINDS.length;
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
  const art = () => (/<div class="none"><span class="cup"><svg class="art(?: in)?" viewBox="0 0 64 64" aria-hidden="true">(.*?)<\/svg><\/span>/.exec(app.innerHTML) || [null, null])[1];
  // The clock goes on by `ms`, the state may change, and the page polls: it draws again when a half minute began or the state changed.
  const after = async (ms, next) => { at.now += ms; if (next) at.s = next; await polls[0](); await settle(); return art(); };
  return { art, after, html: () => app.innerHTML };
}

test("the list holds the cup and 23 more, each in a group of its own with a part in the page's yellow", async () => {
  const seen = [];
  for (let k = 0; k < N; k++) seen.push((await open({ dice: k / N })).art());
  // The dice names the one before the first: the ticket comes with the page, so the next one is drawn.
  assert.deepStrictEqual(seen.map(kindOf), [...KINDS.slice(1), ""], "24 drawings, in the list's order from wherever the dice fell");
  assert.strictEqual(seen[N - 1], CUP, "the cup is the one Stable draws");
  for (const art of seen) {
    assert.match(art, /<(?:path|circle) class="hi[ "]/, "a part in the yellow of the page");
    assert.doesNotMatch(art, /<svg|fill=|stroke=|<text|[^\x20-\x7e]/, "lines alone, in the colours of the style sheet");
    // A style holds only what a movement of the style sheet asks for: its centre, angle, way and time.
    for (const [, style] of art.matchAll(/ style="([^"]*)"/g)) for (const d of style.split(";").filter(Boolean)) assert.match(d, /^(--[oabdwsxyer]|animation-delay|animation-duration):[^:]+$/, d);
    for (const tag of art.match(/<[a-z]+ /g)) assert.ok(["<path ", "<circle ", "<rect ", "<g "].includes(tag), tag);
    assert.strictEqual((art.match(/<g /g) || []).length, (art.match(/<\/g>/g) || []).length, "every group closes");
  }
  assert.strictEqual((await open({ dice: 0.999999 })).art(), seen[N - 1], "the highest the dice can fall is the last one");
});

test("a drawing stays for a minute of redraws, then the next one comes, and after the last the first", async () => {
  const p = await open({ dice: (N - 1) / N }), order = [p.art()];
  assert.strictEqual(order[0], CUP);
  assert.strictEqual(await p.after(5000, state({ log: ["10:00 · A"] })), CUP, "a redraw for a changed state.js");
  assert.strictEqual(await p.after(30000), CUP, "a redraw for the next half minute");
  assert.strictEqual(await p.after(24999, state({ log: ["10:00 · A2"] })), CUP, "a redraw a millisecond before the minute is over");
  for (let k = 1; k <= N; k++) {
    order.push(await p.after(k === 1 ? 1 : 60000, state({ log: [`10:0${k} · B`] })));
    assert.strictEqual(await p.after(30000), order[k], "and it stays through the next redraw");
  }
  assert.deepStrictEqual(order.map(kindOf), [...KINDS, ""]);
  // A page that was not drawn for longer (a tab asleep) moves on by one, not by the minutes it missed.
  assert.strictEqual(kindOf(await p.after(600000)), "a-dj");
});

test("the ticket that comes back after a to-do carries the next drawing, however soon", async () => {
  const p = await open({ dice: (N - 1) / N });
  assert.strictEqual(p.art(), CUP);
  assert.strictEqual(await p.after(5000, state(ASKED)), null, "a to-do has the section");
  assert.match(p.html(), /<ol class="todo">/);
  assert.strictEqual(kindOf(await p.after(5000, state())), "a-dj", "ten seconds after the cup");
  assert.strictEqual(kindOf(await p.after(5000, state({ log: ["10:00 · A"] }))), "a-dj", "and that one stays for its minute");
  // A page that opens on a to-do draws none, and the first ticket is the one after the dice.
  const q = await open({ dice: 2 / N, s: state(ASKED) });
  assert.strictEqual(q.art(), null);
  assert.strictEqual(await q.after(600000), null, "no drawing passes unseen");
  assert.strictEqual(kindOf(await q.after(5000, state())), "a-bath");
});

const SAY = {
  en: { how: "The hub works on by itself, so rest easy. The moment it needs a decision or an approval, it calls you right here.", t: ["Go get a coffee", "Put a record on", "Have a good stretch", "Take a long soak", "Go for a run", "Laze about like a cat", "Time for a chat", "Swing in a hammock", "Play a round", "Take the bike out", "Take a nap", "Strum a tune", "Skip some rope", "Open that book", "Go fly a kite", "Lift a few", "Take a deep breath", "Cast a line", "Shoot some hoops", "Water the plants", "Roll the dice", "Go for a swim", "Fly a paper plane", "Walk the dog"] },
  ko: { how: "허브가 알아서 일을 진행하고 있으니 마음 편히 계세요. 결정이나 승인이 필요해지면 바로 여기서 부르겠습니다.", t: ["커피 한 잔 하고 오세요", "한 곡 틀어 두셔도 됩니다", "기지개 한번 켜고 오세요", "느긋하게 몸을 담그고 오세요", "한 바퀴 뛰고 와도 됩니다", "고양이처럼 늘어져도 좋습니다", "수다 떨 시간이 났습니다", "해먹에 누워 쉬어도 좋습니다", "게임 한 판 하고 오세요", "자전거 한 바퀴 돌고 오세요", "눈 좀 붙이고 오세요", "한 곡 퉁겨 보세요", "줄넘기 백 개만 하고 오세요", "읽던 책을 펼쳐 보세요", "연 날리기 좋은 날입니다", "덤벨 몇 번 들고 오세요", "숨 한번 깊게 쉬어 보세요", "낚싯대를 드리워도 좋습니다", "슛 몇 개 던지고 오세요", "화분에 물 줄 시간입니다", "주사위 한번 굴려 보세요", "물살 한번 가르고 오세요", "종이비행기 한 대 날려 보세요", "강아지와 산책 다녀오세요"] } };

test("each drawing has a line of its own, in both locales, and a run that is over keeps the plain one", async () => {
  for (const lang of ["en", "ko"]) for (let n = 0; n < N; n++) {
    const q = await open({ s: state({ lang }), dice: ((n + N - 1) % N + .5) / N });
    assert.strictEqual(kindOf(q.art()), KINDS[n], `${lang} ${n}`);
    assert.ok(q.html().includes(`</svg></span><div><b>${SAY[lang].t[n]}</b><span>${SAY[lang].how}</span></div>`), `${lang}: ${SAY[lang].t[n]}`);
  }
  assert.match((await open({ s: state({ closed: true }) })).html(), /<\/svg><\/span><div><b>Nothing for you to do now<\/b><\/div><\/div>/);
});

test("every part that moves names a movement of the style sheet, and none of it runs for who asked for less motion", async () => {
  const html = page(CANARY), css = html.match(/<style>([\s\S]*?)<\/style>/)[1], moves = new Set();
  for (const kind of KINDS.slice(1)) {
    const art = (html.match(new RegExp(`^  \`(<g class="${kind}">.*</g>)\`,?$`, "m")) || [])[1];
    assert.ok(art, `${kind} is drawn`);
    const named = [...art.matchAll(/ class="([^"]*)"/g)].slice(1).flatMap(m => m[1].split(" "));
    assert.ok(named.some(c => c !== "st"), `${kind} moves`);
    for (const c of named) moves.add(c);
  }
  // The yellow part drifts up as the cup's steam, unless it is held still (.st) or names another movement.
  assert.match(css, /\.art \.hi \{ stroke: var\(--clay\); stroke-width: 2\.6; animation: art-steam 3s ease-in-out infinite; \}/);
  assert.ok(css.includes("svg.art .st { animation: none; }"));
  for (const c of [...moves].filter(c => c !== "hi" && c !== "st")) assert.match(css, new RegExp(`^svg\\.art \\.${c} \\{[^}]*animation: art-`, "m"), `.${c} has a rule that beats the steam's`);
  for (const name of new Set(css.match(/animation(?:-name)?: art-[a-z]+/g).map(a => a.split(" ")[1]))) assert.ok(css.includes(`@keyframes ${name} {`), `${name} has its frames`);
  assert.ok(css.includes(".art [class] { transform-origin: var(--o, 32px 32px); }"), "a part turns about the centre its style names");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^\n]*\.art \*[^{]*\{ animation: none !important; \}/);
  // Still, the runner stands in a stride: each leg and arm holds its own angle without the swing.
  assert.ok(css.includes("svg.art .thigh, svg.art .arm { transform: rotate(var(--r)); }"));
  assert.deepStrictEqual([...html.matchAll(/<g class="(thigh|arm)" style="[^"]*--r:(-?\d+)deg"/g)].map(m => m[1] + m[2]), ["thigh-34", "thigh26", "arm30", "arm-34"]);
  // The drawings loop, so a redraw puts each of them back in phase with the page, as the page's other loops.
  assert.match(html, /function inPhase\(\) \{ if \(app\.getAnimations\) for \(const a of app\.getAnimations\(\{ subtree: true \}\)\)/);
  // A drawing that is new on the ticket draws its lines once: the redraws of its minute do not draw them again.
  assert.match(css, /^\.art\.in :is\(path, circle, rect\):not\(\.hi\) \{ animation: art-draw \.9s [^;]* backwards; \}/m);
  const p = await open({ dice: 0 }), cls = () => /<svg class="(art(?: in)?)" viewBox/.exec(p.html())[1];
  assert.strictEqual(cls(), "art in", "new with the page");
  await p.after(5000, state({ log: ["10:00 · A"] }));
  assert.strictEqual(cls(), "art", "a redraw in its minute");
  await p.after(60000);
  assert.strictEqual(cls(), "art in", "the next one");
});

test("Stable keeps the cup alone", () => {
  const html = page("skills/hub");
  assert.ok(html.includes(`<svg class="art" viewBox="0 0 64 64" aria-hidden="true">${CUP}</svg>`));
  assert.doesNotMatch(html, /ARTS|a-cat|art-rot/);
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
  assert.strictEqual(kindOf((await open({ dice: 4 / N, hub: alone })).art()), "a-cat");
  before.forEach((_, k) => apply([...before.slice(0, k + 1), NAME]));
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});
