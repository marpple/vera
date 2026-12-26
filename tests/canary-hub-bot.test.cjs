"use strict";
// The Canary experiment hub-bot: Claude Code's creature lives on the stub of the dashboard's header, and what it does there
// says what the hub does, on a way around the percentage. The dashboard's own script runs here in a stand-in window, over a state.js and a live.js of the
// test; the mascot's own life (botShow, botTick) runs over a stand-in element that records what the script asks of it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), NAME = "hub-bot", CANARY = "canary/skills/hub";
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, status = "todo", o = {}) => ({ id, title: `Item ${id}`, status, phases: 0, base: "main", ...o });
const state = (items, top = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "high", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items }], workers: [], decisions: [], needs: [], log: [], ...top });
const live = (more = {}, ageMin = 0) => ({ at: new Date(Date.now() - ageMin * 60000).toISOString(), stateAt: new Date(Date.now() - ageMin * 60000).toISOString(), workers: {}, prs: {}, hub: { count: 0, items: {} }, ...more });
const hubIs = (s, more = {}) => live({ hubSession: { state: s, since: new Date().toISOString(), say: "" }, ...more });
const ITEMS = [item("N1", "active", { phases: 2 }), item("N2")];
const BODY = '<b class="bg"><b class="bb"><b class="be"></b></b><b class="bl"></b><b class="bl"></b></b><b class="bx"></b></div>';

// The page over that state and live file. With `room`, the page finds a mascot to move: an element that holds the class the
// page drew and records its place, its way there and the timer the script sets for its next act.
async function draw(s, l, { hub = CANARY, room = null, calm = false, hidden = false } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), timers = [];
  const bot = room && { style: { transform: "", vars: {}, setProperty(k, v) { this.vars[k] = v; } }, ways: [], className: "", classList: { contains: c => bot.className.split(" ").includes(c) },
    getAnimations: () => bot.ways.filter(w => !w.over), animate(frames, opts) { const w = { frames, opts, currentTime: 0, over: false, cancel() { this.over = true; } }; bot.ways.push(w); return w; },
    closest: q => q === ".figs" ? { clientWidth: room.width, getBoundingClientRect: () => ({ left: 0, top: 0 }), querySelector: () => ({ getBoundingClientRect: () => ({ top: room.ink[1] - 8, bottom: room.ink[3] + 6 }) }) } : null, get parentNode() { return { offsetTop: room.floor }; } };
  if (bot) app.querySelector = q => { if (q !== ".bot") return null; const m = /<div class="(bot [^"]*)"/.exec(app.innerHTML); if (m && !bot.className) bot.className = m[1]; return m ? bot : null; };
  const ctx = { console, performance, setTimeout: (f, ms) => timers.push({ f, ms }), clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: q => ({ matches: calm || !/reduce/.test(q) }), getComputedStyle: () => ({ paddingTop: "8px", paddingBottom: "6px" }) };
  const heard = {};
  ctx.document = { title: "", hidden, activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ left: room.ink[0], right: room.ink[2] }) }), getElementById: k => k === "app" ? app : null, addEventListener(type, f) { heard[type] = f; },
    head: { appendChild: e => queueMicrotask(() => { const name = e.src.split("?")[0]; if (name === "state.js") ctx.HUB_STATE = structuredClone(s); else if (name === "live.js" && l) ctx.HUB_LIVE = structuredClone(l); else return e.onerror(); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const head = app.innerHTML.split("</header>")[0];
  assert.match(head, /<header class="top">/, "the page drew");
  return { head, mascot: (head.match(/<div class="bot [^>]*>.*?<\/b><b class="bx"><\/b><\/div>/) || [""])[0], bot, timers, ctx, heard, run: code => vm.runInContext(code, ctx), dice: f => { ctx.botDice = f; vm.runInContext("Math.random = () => botDice()", ctx); } };
}
const drawn = (is, act, words, still = "") => `<div class="bot b-${is} a-${act}${still}" role="img" aria-label="${words}" title="${words}">${BODY}`;

test("the mascot says what the hub does, from the hub's own session where the sync follows it", async () => {
  for (const [s, is, act, words] of [["working", "working", "think", "At work"], ["waiting", "waiting", "look", "Waiting"], ["late", "late", "sweat", "Running late"], ["stalled", "stalled", "flip", "Not answering"]])
    assert.strictEqual((await draw(state(ITEMS), hubIs(s))).mascot, drawn(is, act, words), s);
  // The hub works while a worker does, where the sync does not follow the hub's session.
  assert.strictEqual((await draw(state(ITEMS), live())).mascot, drawn("waiting", "look", "Waiting"));
  assert.strictEqual((await draw(state(ITEMS), live({ workers: { N1: { state: "working" } } }))).mascot, drawn("working", "think", "At work"));
});

test("an answer that is awaited comes before work, and a hub that is late or silent before that", async () => {
  const asks = state(ITEMS, { ask: "Approve the merge of N1." });
  assert.strictEqual((await draw(asks, hubIs("working"))).mascot, drawn("ask", "wave", "Waiting for you"));
  assert.strictEqual((await draw(asks, hubIs("waiting"))).mascot, drawn("ask", "wave", "Waiting for you"));
  assert.strictEqual((await draw(asks, hubIs("late"))).mascot, drawn("late", "sweat", "Running late"));
  assert.match((await draw(asks, hubIs("stalled"))).mascot, /^<div class="bot b-stalled a-flip"/);
});

test("it sleeps without a live sync, and is done once all is merged, standing still when the run is closed", async () => {
  assert.strictEqual((await draw(state(ITEMS), null)).mascot, drawn("sleep", "nap", "Sync off"));
  assert.strictEqual((await draw(state(ITEMS), live({ hubSession: { state: "working", since: new Date().toISOString(), say: "" } }, 600))).mascot, drawn("sleep", "nap", "Sync off"), "a sync that stopped long ago");
  const merged = [item("N1", "merged", { phases: 8 }), item("N2", "merged", { phases: 8 })];
  assert.strictEqual((await draw(state(merged), hubIs("working"))).mascot, drawn("done", "cheer", "Done"));
  assert.strictEqual((await draw(state(ITEMS, { closed: true }), null)).mascot, drawn("done", "cheer", "Done", " still"));
});

test("it stands in the box of the figures' lines, in Korean too, and a run without PR items has no stub and no mascot", async () => {
  const ko = await draw(state(ITEMS, { lang: "ko" }), hubIs("working"));
  assert.strictEqual(ko.mascot, drawn("working", "think", "작업 중"));
  assert.ok(ko.head.includes(`<b class="pct" aria-hidden="true">12%</b><div>${ko.mascot}`), "after the percentage, which it passes behind");
  assert.strictEqual((await draw(state([]), hubIs("working"))).mascot, "");
  const words = lang => Object.keys(new Function(`return ${page(CANARY).match(new RegExp(`\\n    bot: (\\{[^\\n]*${lang === "ko" ? "작업 중" : "At work"}[^\\n]*\\}),\\n`))[1]}`)());
  const acts = Object.keys(new Function(`return ${page(CANARY).match(/const BOT_ACTS = (\{[\s\S]*?\});\n/)[1]}`)());
  assert.deepStrictEqual(words("ko"), acts); assert.deepStrictEqual(words("en"), acts);
});

// The stub as the page lays it out at its usual width: 150 px wide, the digits' ink from 33 to 122 across and from 28 to 96 down, the figures' lines from 127 on.
// The creature's body and legs stand in a box of 32 by 20 px, 12 px under its place; turned a quarter on a way, in one of 20 by 32 px, 2 px from the stub's edge.
const ROOM = { width: 150, floor: 127, ink: [33, 28, 122, 96] }, WIDE = { ...ROOM, ink: [10, 28, 140, 96] };
const box = (x, y, wall) => wall ? [x + (wall === "l" ? 2 : 10), y + 6, x + (wall === "l" ? 22 : 30), y + 38] : [x, y + 12, x + 32, y + 32];
const over = (b, room) => b[0] < room.ink[2] && b[2] > room.ink[0] && b[1] < room.ink[3] && b[3] > room.ink[1];
// Every step of a way: where it starts, where it ends, and each place between.
function clear(b, room, what) {
  const n = Math.ceil(Math.hypot(b.x - b.x0, b.y - b.y0) / 2) || 1;
  for (let k = 0; k <= n; k++) { const x = b.x0 + (b.x - b.x0) * k / n, y = b.y0 + (b.y - b.y0) * k / n;
    const at = box(x, y, b.wall);
    assert.ok(!over(at, room), `${what}: over the percentage at ${x}, ${y}`);
    assert.ok(at[0] >= 0 && at[2] <= room.width && at[1] >= (b.wall ? 0 : 2) && at[3] <= room.floor, `${what}: out of its room at ${x}, ${y}`); }
}

test("it chooses its next act by itself among those of what the hub does, and walks around the percentage, never over it", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM });
  const acts = d.run("BOT_ACTS.waiting.map(a => a[0])"), seen = new Set(), rows = new Set(), dirs = new Set(), walls = new Set();
  assert.strictEqual(d.run("JSON.stringify(botRoom(app.querySelector('.bot')))"), JSON.stringify({ rows: [-6, 92], ways: [0, 118], maxX: 108 }), "over and under the digits, and a way at each side of them");
  d.run("BOT.t0 -= 1e6"); // its first way is over
  assert.strictEqual(d.timers.length, 1, "one timer for the next act");
  for (let k = 0; k < 400; k++) {
    let n = k; d.dice(() => (n = (n * 7 + 3) % 101) / 101);
    d.timers.pop().f();
    const b = d.run("JSON.parse(JSON.stringify(BOT))");
    assert.ok(acts.includes(b.act), b.act); seen.add(b.act);
    clear(b, ROOM, `step ${k}`);
    assert.strictEqual(d.bot.className, `bot b-waiting a-${b.act}${b.dir && " d-" + b.dir}${b.wall && " wall-" + b.wall}${b.far ? " far" : ""}`);
    assert.strictEqual(b.far, Math.max(b.x, b.x0) > 108, "what it shows beside its head needs room at the right");
    assert.strictEqual(d.bot.style.transform, `translate(${b.x}px, ${b.y}px)`);
    assert.ok(d.bot.getAnimations().length <= 1, "one way at a time");
    assert.strictEqual(d.timers.length, 1, "and one timer");
    if (b.act === "walk") {
      const w = d.bot.getAnimations()[0]; dirs.add(b.dir);
      assert.strictEqual(w.frames.map(f => f.transform).join(" > "), `translate(${b.x0}px, ${b.y0}px) > translate(${b.x}px, ${b.y}px)`);
      assert.ok(b.x === b.x0 || b.y === b.y0, "straight along a strip or a way"); assert.strictEqual(b.dir, b.x > b.x0 ? "r" : b.x < b.x0 ? "l" : b.y > b.y0 ? "d" : "u", "it faces where it goes");
      assert.ok(b.y === b.y0 || [0, 118].includes(b.x), "from strip to strip only by a way");
      assert.strictEqual(b.wall, b.y === b.y0 || Math.abs(b.y - b.y0) === 6 && [b.y, b.y0].includes(92) ? "" : b.x ? "r" : "l", "turned a quarter on the way, its legs on the edge, and upright again over the lower strip"); walls.add(b.wall);
      assert.strictEqual(d.timers[0].ms, b.dur + 120);
    } else { assert.deepStrictEqual([b.dir, b.wall], ["", ""]); assert.ok(d.timers[0].ms >= 1000, "seconds apart"); rows.add(b.y); }
    if (b.act === "hop") assert.strictEqual(b.y, -6, "it jumps on the upper strip, under the stub's edge and not under the digits");
    d.run(`BOT.t0 -= ${d.timers[0].ms}`); // the act is over
  }
  assert.deepStrictEqual([...seen].sort(), [...acts].sort(), "every act of the list comes up");
  assert.deepStrictEqual([[...rows].sort((a, b) => a - b), [...dirs].sort(), [...walls].sort()], [[-6, 92], ["d", "l", "r", "u"], ["", "l", "r"]], "it rests on both strips, goes every way, and climbs both edges");
});

test("with digits as wide as the stub there is no way beside them, and it stays on the strip it is on", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: WIDE });
  assert.strictEqual(d.run("JSON.stringify(botRoom(app.querySelector('.bot')))"), JSON.stringify({ rows: [-6, 92], ways: [], maxX: 108 }));
  for (let k = 0; k < 200; k++) {
    let n = k; d.dice(() => (n = (n * 7 + 3) % 101) / 101);
    d.timers.pop().f();
    const b = d.run("JSON.parse(JSON.stringify(BOT))");
    clear(b, WIDE, `step ${k}`); assert.strictEqual(b.y, -6);
    d.run(`BOT.t0 -= ${d.timers[0].ms}`);
  }
  // A running hub's stub has three lines of figures, which leave less under the digits: it still has both strips, and jumps on the upper one.
  const three = { width: 150, floor: 120, ink: [48, 28, 106, 94] }, run = await draw(state(ITEMS), hubIs("waiting"), { room: three });
  assert.strictEqual(run.run("JSON.stringify(botRoom(app.querySelector('.bot')))"), JSON.stringify({ rows: [-6, 86], ways: [0, 118], maxX: 108 }));
  run.run("BOT.t0 -= 1e6");
  const lines = new Set();
  for (let k = 0; k < 200; k++) {
    let n = k; run.dice(() => (n = (n * 7 + 3) % 101) / 101); run.timers.pop().f(); const b = run.run("JSON.parse(JSON.stringify(BOT))");
    clear(b, three, `three lines, step ${k}`); if (b.act !== "walk") lines.add(b.y); if (b.act === "hop") assert.strictEqual(b.y, -6);
    run.run(`BOT.t0 -= ${run.timers[0].ms}`);
  }
  assert.deepStrictEqual([...lines].sort((a, b) => a - b), [-6, 86]);
  // A stub that leaves no strip either: it keeps its first place.
  const tight = await draw(state(ITEMS), hubIs("waiting"), { room: { width: 150, floor: 100, ink: [10, 12, 140, 90] } });
  assert.strictEqual(tight.run("JSON.stringify(botRoom(app.querySelector('.bot')))"), JSON.stringify({ rows: [0], ways: [], maxX: 108 }));
});

test("an act with a place is walked to first, corner by corner, and a state with one act of no end sets no timer", async () => {
  const d = await draw(state(ITEMS), hubIs("working"), { room: ROOM });
  d.run("Object.assign(BOT, { x: 40, y: -6, x0: 40, y0: -6, dur: 0, then: null, path: [] })"); d.dice(() => .5); // on the upper strip: "type", at its desk on the lower one
  d.timers.length = 0; d.run("botTick()");
  const steps = [];
  for (let k = 0; k < 5; k++) { steps.push(d.run("[BOT.act, BOT.dir, BOT.wall, BOT.x, BOT.y, BOT.then && BOT.then[0]].join()")); clear(d.run("JSON.parse(JSON.stringify(BOT))"), ROOM, steps[k]); d.run("BOT.t0 -= BOT.dur"); assert.strictEqual(d.timers.length, 1); if (k < 4) d.timers.pop().f(); }
  // Along its strip to the nearer way, down it turned a quarter, upright again over the last 6 px, and along the lower strip.
  assert.deepStrictEqual(steps, ["walk,l,,0,-6,type", "walk,d,l,0,86,type", "walk,d,,0,92,type", "walk,r,,4,92,type", "type,,,4,92,"]);
  assert.strictEqual(d.timers[0].ms, 8200);
  // And up again by the same way: the turn takes the first 6 px.
  d.run("BOT_ACTS.working.push(['look', 1e6, 1, 'home'])"); d.dice(() => .999999); d.run("BOT.t0 -= 1e6"); d.timers.pop().f();
  const up = [];
  for (let k = 0; k < 5; k++) { up.push(d.run("[BOT.act, BOT.dir, BOT.wall, BOT.x, BOT.y].join()")); clear(d.run("JSON.parse(JSON.stringify(BOT))"), ROOM, up[k]); d.run("BOT.t0 -= BOT.dur"); if (k < 4) d.timers.pop().f(); }
  assert.deepStrictEqual(up, ["walk,l,,0,92", "walk,u,,0,86", "walk,u,l,0,-6", "walk,r,,4,-6", "look,,,4,-6"]);
  const flat = await draw(state(ITEMS), hubIs("stalled"), { room: ROOM });
  assert.strictEqual(flat.bot.className, "bot b-stalled a-flip"); assert.strictEqual(flat.timers.length, 0);
});

test("a redraw goes on with the same act and way, and another state of the hub starts a new one at the place reached", async () => {
  const d = await draw(state(ITEMS), hubIs("late"), { room: ROOM });
  d.run("Object.assign(BOT, { x: 4, y: -6, x0: 4, y0: -6, dur: 0, then: null, path: [] })"); const dice = [.9, .9, 0]; d.dice(() => dice.shift()); d.timers.length = 0; d.run("botTick()"); // "run", far along its own strip
  const b = d.run("JSON.parse(JSON.stringify(BOT))"); assert.strictEqual(b.act, "run"); assert.strictEqual(b.dir, "r"); assert.ok(b.dur > 0);
  d.run(`BOT.t0 = performance.now() - BOT.dur / 2`); d.bot.className = "bot b-late a-sweat"; d.run("botShow()"); // what a redraw draws
  assert.strictEqual(d.bot.className, "bot b-late a-run d-r");
  const w = d.bot.getAnimations(); assert.strictEqual(w.length, 1);
  assert.ok(Math.abs(w[0].currentTime - b.dur / 2) < 50, "from where it was on its way");
  assert.match(d.bot.style.vars["--at"], /^-\d+ms$/);
  d.bot.className = "bot b-waiting a-look"; d.dice(() => 0); d.run("botShow()");
  const c = d.run("JSON.parse(JSON.stringify(BOT))"); assert.deepStrictEqual([c.hub, c.act, c.y], ["waiting", "look", -6]);
  assert.ok(Math.abs(c.x - (b.x0 + b.x) / 2) <= 4, "it stays where its way had brought it");
  // On the way beside the digits, a new state first takes it on to a strip, down that way.
  d.run("Object.assign(BOT, { hub: '', x: 0, y: 92, x0: 0, y0: -6, t0: performance.now() - 1000, dur: 4000, path: [[4, 92]], then: null })"); d.dice(() => .99); d.bot.className = "bot b-waiting a-look"; d.run("botShow()");
  const e = d.run("JSON.parse(JSON.stringify(BOT))"); clear(e, ROOM, "from the way"); assert.strictEqual(e.x, 0); assert.deepStrictEqual([e.act, e.x0, e.y0 > -6 && e.y0 < 92, e.y, e.then && e.then[0]], ["walk", 0, true, -6, "nap"], "to the nearer strip, and its nap there"); assert.strictEqual(e.wall, "l");
});

test("when the stub's layout changes under it, it takes a place of its new room at once", async () => {
  const room = { ...ROOM }, d = await draw(state(ITEMS), hubIs("stalled"), { room });
  d.run("Object.assign(BOT, { x: 100, y: 92, x0: 100, y0: 92, dur: 0, path: [], then: null })"); d.run("botShow()"); // on its back, at the right of the lower strip
  assert.strictEqual(d.bot.style.transform, "translate(100px, 92px)", "a redraw of the same stub leaves it there");
  Object.assign(room, { width: 128, floor: 119, ink: [20, 26, 110, 92] }); d.run("botShow()"); // a narrower and lower stub, with no way beside its digits
  const b = d.run("JSON.parse(JSON.stringify(BOT))"); clear(b, room, "after the change");
  assert.deepStrictEqual([b.act, b.x, b.y, d.bot.style.transform], ["flip", 86, 84, "translate(86px, 84px)"], "the end of the strip next to it, and no walk there");
  assert.strictEqual(d.bot.getAnimations().length, 0); assert.strictEqual(d.timers.length, 0);
  // On its way down beside the digits when they grow to the stub's width: it is put on the strip next to it.
  const wide = await draw(state(ITEMS), hubIs("waiting"), { room: WIDE });
  wide.run("Object.assign(BOT, { x: 0, y: 92, x0: 0, y0: -6, t0: performance.now() - 3000, dur: 4000, path: [[4, 92]], then: null })"); wide.dice(() => 0); wide.run("botShow()");
  const c = wide.run("JSON.parse(JSON.stringify(BOT))"); clear(c, WIDE, "no way any more"); assert.deepStrictEqual([c.act, c.y], ["look", 92]);
});

test("the stub keeps its size at every width of the page, and the header's lines shorten in place of wrapping", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], narrow = css.match(/@media \(max-width: 460px\) \{ \.ticket \{ --stub: 128px; \}[^\n]*/)[0];
  // What the page changes on a narrow one, each undone by a rule that holds against it.
  for (const [was, rule] of [[".ticket { --stub: 128px; }", ".top .ticket { --stub: 150px; }"], [".pct { font-size: 78px; }", ".figs .pct { font-size: 92px; }"], [".figs { padding: 12px 11px 9px; }", ".ticket .figs { padding: 20px 14px 10px; min-height: 212px; } .ticket .figs .pct { margin-block: 0 auto; }"],
    [".about { padding: 11px 12px 12px; }", ".ticket .about { padding-block: 12px 13px; }"], [".identity { font-size: 22px; }", ".about .identity { font-size: 25px; }"], [".top .docs { padding: 5px 7px; }", ".top .pulse .docs { padding: 5px 9px; }"]]) {
    assert.ok(narrow.includes(was), `the page still narrows ${was}`); assert.ok(css.includes(rule), rule);
  }
  assert.ok(css.includes(".about .pulse:not(:has(.pill)), .about .pulse:not(:has(.pill)) .sync, .about .facts { flex-wrap: nowrap; }"), "a sync line with a notice wraps as before: an error is read whole");
  assert.ok(css.includes(".about .pulse:not(:has(.pill)) .sync, .about .facts > :not(.lv), .about .next span { overflow: hidden; text-overflow: ellipsis; }"), "the level's box is not cut: what it opens hangs out of it");
  assert.doesNotMatch(css.split("\n").filter(line => /identity/.test(line)).join("\n"), /nowrap|text-overflow|overflow: hidden/, "the title still wraps");
  assert.match(page(CANARY), /addEventListener\("resize", \(\) => \{ clearTimeout\(BOT\.fit\); BOT\.fit = setTimeout\(\(\) => \{ if \(S\) botShow\(\); \}, 200\); \}\);/);
});

test("it does nothing behind another tab, for who asked for less motion, or once the run is closed", async () => {
  const room = ROOM;
  const away = await draw(state(ITEMS), hubIs("waiting"), { room, hidden: true });
  assert.strictEqual(away.timers.length, 0); assert.strictEqual(away.bot.ways.length, 0);
  away.ctx.document.hidden = false; away.heard.visibilitychange(); // back on the tab
  assert.strictEqual(away.timers.length, 1);
  for (const d of [await draw(state(ITEMS), hubIs("waiting"), { room, calm: true }), await draw(state(ITEMS, { closed: true }), null, { room })]) {
    assert.strictEqual(d.timers.length, 0); assert.strictEqual(d.bot.style.transform, "translate(4px, -6px)", "over the digits, not on them"); assert.strictEqual(d.bot.ways.length, 0);
  }
  // A run that closes while it lives, as a hub in the sandbox repo showed: the redraw draws it still, and the act that was to come never does.
  const live = await draw(state(ITEMS), hubIs("waiting"), { room });
  assert.strictEqual(live.timers.length, 1);
  live.bot.className = "bot b-done a-cheer still"; live.run("botShow()");
  assert.deepStrictEqual([live.bot.style.transform, live.run("BOT.hub")], ["translate(4px, -6px)", ""]);
  assert.match(page(CANARY), /clearTimeout\(BOT\.timer\); BOT\.hub = "";\n    return void/, "its timer is dropped");
  live.timers.pop().f(); // and a timer that fires all the same changes nothing
  assert.deepStrictEqual([live.bot.className, live.timers.length], ["bot b-done a-cheer still", 0]);
});

test("its movements only move, turn or fade a part, and none runs for who asked for less motion", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], frames = [...css.matchAll(/@keyframes (bot-[\w-]+) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.ok(frames.length >= 12, "the mascot's keyframes");
  for (const [, name, body] of frames) for (const [, decls] of body.matchAll(/\{([^{}]*)\}/g)) for (const d of decls.split(";").map(x => x.trim()).filter(Boolean)) assert.match(d, /^(transform|opacity|animation-timing-function): /, `${name}: ${d}`);
  for (const act of new Set(Object.values(new Function(`return ${page(CANARY).match(/const BOT_ACTS = (\{[\s\S]*?\});\n/)[1]}`)()).flat().map(a => a[0]).concat("run"))) assert.match(css, new RegExp(`\\.a-${act}\\b`), `a look for ${act}`);
  assert.match(css, /\.bot b, \.bot b::before, \.bot b::after \{ animation: 0s ease-in-out var\(--at, 0s\) infinite; \}/);
  assert.match(css, /@media \(prefers-reduced-motion\) \{ \.bot b, \.bot b::before, \.bot b::after \{ animation: none !important; transition: none !important; \} \}/);
  for (const dir of ["r", "l", "u", "d"]) assert.match(css, new RegExp(`\\.d-${dir} \\.be \\{ transform: translate[XY]\\(-?2px\\); \\}`), `it looks ${dir}`);
  assert.match(css, /\.figs, \.figs \.pct \{ position: relative; \} \.figs \.pct \{ z-index: 1; \}/, "the percentage stands before it");
  assert.doesNotMatch(page(CANARY).match(/function botPut[\s\S]*?\nfunction fitIds/)[0], /requestAnimationFrame|setInterval/);
});

test("Stable's stub has no mascot", async () => {
  assert.doesNotMatch(page("skills/hub"), /class="bot|BOT_ACTS|botShow/);
  assert.strictEqual((await draw(state(ITEMS), live(), { hub: "skills/hub" })).mascot, "");
});

// Each set is applied for real, one patch after the other: `git apply --check a b` compares each with the clean root alone.
test("the experiment applies to the clean root alone, and before and after the others in the profile's order", t => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== NAME);
  assert.ok(others.length < features.length, "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
    return path.join(dir, "skills/hub/templates/dashboard.html");
  };
  assert.match(fs.readFileSync(apply([NAME]), "utf8"), /const BOT_ACTS = /);
  others.forEach((_, k) => { const some = others.slice(0, k + 1); for (const names of [some, [NAME, ...some], [...some, NAME]]) apply(names); });
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});

test("alone on the root, the page draws the mascot from the workers, as it knows no session of the hub", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-alone-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
  execFileSync("git", ["apply", "--no-index", path.join(ROOT, "tools/canary", NAME + ".patch")], { cwd: dir, stdio: "pipe" });
  const hub = path.relative(ROOT, path.join(dir, "skills/hub"));
  assert.strictEqual((await draw(state(ITEMS), live({ workers: { N1: { state: "working" } } }), { hub })).mascot, drawn("working", "think", "At work"));
  assert.strictEqual((await draw(state(ITEMS), live(), { hub })).mascot, drawn("waiting", "look", "Waiting"));
});
