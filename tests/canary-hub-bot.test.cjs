"use strict";
// hub-bot, a part of Stable and of the preview: Claude Code's creature lives on the stub of the dashboard's header, and what it does there
// says what the hub does, on a way around the percentage. The dashboard's own script runs here in a stand-in window, over a state.js and a live.js of the
// test; the mascot's own life (botShow, botTick) runs over a stand-in element that records what the script asks of it. Its style is read as text: which acts have a look, what its
// movements change, and what keeps them from being drawn anew in every frame.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, ".."), CANARY = "canary/skills/hub";
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const item = (id, status = "todo", o = {}) => ({ id, title: `Item ${id}`, status, phases: 0, base: "main", ...o });
const state = (items, top = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "high", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items }], workers: [], decisions: [], needs: [], log: [], ...top });
const live = (more = {}, ageMin = 0) => ({ at: new Date(Date.now() - ageMin * 60000).toISOString(), stateAt: new Date(Date.now() - ageMin * 60000).toISOString(), workers: {}, prs: {}, hub: { count: 0, items: {} }, ...more });
const hubIs = (s, more = {}) => live({ hubSession: { state: s, since: new Date().toISOString(), say: "" }, ...more });
const ITEMS = [item("N1", "active", { phases: 2 }), item("N2")];
const BODY = '<b class="bg"><b class="bb"><b class="ba"></b><b class="be"></b><b class="bm"></b></b><b class="bl"></b><b class="bl"></b></b><b class="bi"></b><b class="bx"></b></div>';
// The mark beside its head for what the hub does, as the page draws it by itself.
const SIGN = { working: " m-spin", waiting: "", ask: " m-ask", late: " m-drop", stalled: " m-dizzy", sleep: " m-zz", done: " m-star" };

// The page over that state and live file. With `room`, the page finds a mascot to move: an element that holds the class the
// page drew and records its place, its way there and the timer the script sets for its next act.
// With `eye`, the window has the observer that tells the page what it shows, which the test moves.
async function draw(s, l, { hub = CANARY, room = null, calm = false, hidden = false, eye = false } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), timers = [], reads = { n: 0 }, eyes = [];
  // The stub: every reading of its layout is counted, and the observer of the window is given this one object.
  const figs = room && { get clientWidth() { reads.n++; return room.width; }, getBoundingClientRect: () => (reads.n++, { left: 0, top: 0 }), querySelector: () => ({ getBoundingClientRect: () => (reads.n++, { top: room.ink[1] - 8, bottom: room.ink[3] + 6 }) }) };
  // The mascot: the classes it had in turn (a reading of its style between two of them makes each movement a new one, and is counted in flushes).
  const bot = room && { style: { transform: "", vars: {}, setProperty(k, v) { this.vars[k] = v; } }, name: "", had: [], flushes: 0, get className() { return this.name; }, set className(v) { this.name = v; this.had.push(v); },
    classList: { contains: c => bot.className.split(" ").includes(c), add: c => { if (!bot.className.split(" ").includes(c)) bot.className += " " + c; } }, getAnimations() { bot.flushes++; return []; },
    closest: q => q === ".figs" ? figs : null, get parentNode() { return { get offsetTop() { reads.n++; return room.floor; } }; } };
  if (bot) app.querySelector = q => { if (q !== ".bot") return null; const m = /<div class="(bot [^"]*)"/.exec(app.innerHTML); if (m && !bot.className) bot.className = m[1]; return m ? bot : null; };
  let tid = 0;
  // The tests move the bot's timestamps and fire its timers themselves. Advance its clock by a fixed fraction on each read so even a busy runner gives the same timing.
  let now = 1e6;
  const ctx = { console, performance: { now: () => (now += 0.01) }, setTimeout: (f, ms) => { timers.push({ f, ms, id: ++tid }); return tid; }, clearTimeout: id => { const k = timers.findIndex(x => x.id === id); if (k >= 0) timers.splice(k, 1); }, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: q => ({ matches: calm || !/reduce/.test(q) }), getComputedStyle: () => (reads.n++, { paddingTop: "8px", paddingBottom: "6px" }) };
  if (eye) ctx.IntersectionObserver = class { constructor(f) { this.f = f; this.on = []; eyes.push(this); } observe(e) { this.on.push(e); } disconnect() { this.on = []; } };
  const heard = {};
  ctx.document = { title: "", hidden, activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => (reads.n++, { left: room.ink[0], right: room.ink[2] }) }), getElementById: k => k === "app" ? app : null, addEventListener(type, f) { heard[type] = f; },
    head: { appendChild: e => queueMicrotask(() => { const name = e.src.split("?")[0]; if (name === "state.js") ctx.HUB_STATE = structuredClone(s); else if (name === "live.js" && l) ctx.HUB_LIVE = structuredClone(l); else return e.onerror(); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const head = app.innerHTML.split("</header>")[0];
  assert.match(head, /<header class="top">/, "the page drew");
  const run = code => vm.runInContext(code, ctx);
  // Where the test wants it, with nothing before it: the page chose its first act by itself, with the window's own dice.
  const park = (x = 40, y = -6) => { timers.length = 0; run(`Object.assign(BOT, { x: ${x}, y: ${y}, x0: ${x}, y0: ${y}, dur: 0, secs: 0, act: "look", did: "", next: "", then: null, path: [] })`); };
  // A value of the page, as one of the test's own: the window has its own arrays.
  const get = code => JSON.parse(run(`JSON.stringify(${code})`));
  return { head, mascot: (head.match(/<div class="bot [^>]*>.*?<\/b><b class="bx"><\/b><\/div>/) || [""])[0], bot, figs, timers, ctx, heard, reads, eyes, run, get, park, dice: f => { ctx.botDice = f; vm.runInContext("Math.random = () => botDice()", ctx); },
    // The class the script gives it for where it is and what it does.
    shown: () => run('`bot b-${BOT.hub} a-${BOT.act}${botMark(BOT.hub, BOT.act)}${BOT.dir && " d-" + BOT.dir}${BOT.wall && " wall-" + BOT.wall}${BOT.far ? " far" : ""}${BOT.secs ? " once" : ""}${BOT.dur ? BOT.leg ? " go2" : " go" : ""}`') };
}
const drawn = (is, act, words, still = "") => `<div class="bot b-${is} a-${act}${SIGN[is]}${still}" role="img" aria-label="${words}" title="${words}">${BODY}`;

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
  assert.match((await draw(asks, hubIs("stalled"))).mascot, /^<div class="bot b-stalled a-flip m-dizzy"/);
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
  const acts = d.run("BOT_ACTS.waiting.map(a => a[0])"), go = d.run("Object.keys(BOT_GO)"), seen = new Set(), rows = new Set(), dirs = new Set(), walls = new Set();
  assert.strictEqual(d.run("JSON.stringify(botRoom(app.querySelector('.bot')))"), JSON.stringify({ rows: [-6, 92], ways: [0, 118], maxX: 108 }), "over and under the digits, and a way at each side of them");
  d.run("BOT.t0 -= 1e6; BOT.since -= 1e6"); // its first way is over, and it has waited long enough to be tired
  assert.strictEqual(d.timers.length, 1, "one timer for the next act");
  let last = "", leg = d.run("BOT.leg");
  for (let k = 0; k < 600; k++) {
    let n = k; d.dice(() => (n = (n * 7 + 3) % 101) / 101);
    const chooses = d.run("!BOT.path.length && !BOT.then"), follows = d.run("BOT.next");
    d.timers.pop().f();
    const b = d.run("JSON.parse(JSON.stringify(BOT))");
    assert.ok(acts.includes(b.act) || b.act === "wake", b.act); seen.add(b.act);
    if (chooses) { if (follows) assert.strictEqual(b.did, follows, "what follows an act comes after it"); else assert.notStrictEqual(b.did, last, "no act twice in a row"); last = b.did; }
    clear(b, ROOM, `step ${k}`);
    assert.strictEqual(d.bot.className, d.shown());
    assert.strictEqual(/ once\b/.test(d.bot.className), d.run("Object.hasOwn(BOT_ONCE, BOT.act)"), "a movement is played once, a pose goes on");
    assert.strictEqual(b.far, Math.max(b.x, b.x0) > 108, "what it shows beside its head needs room at the right");
    assert.strictEqual(d.bot.style.transform, `translate(${b.x}px, ${b.y}px)`);
    assert.strictEqual(/ go2?$/.test(d.bot.className), go.includes(b.act), "the movement of a way only on one");
    assert.strictEqual(d.timers.length, 1, "and one timer");
    if (go.includes(b.act)) {
      const v = d.bot.style.vars; dirs.add(b.dir);
      // The way is a movement of the page's style: the script gives it its two ends, its time and its steps, and the other of its two names after a way, so that it starts anew.
      assert.deepStrictEqual([v["--x0"], v["--y0"], v["--x"], v["--y"], v["--gd"]], [...[b.x0, b.y0, b.x, b.y].map(n => n + "px"), Math.round(b.dur) + "ms"]);
      assert.ok(Math.abs(parseInt(v["--ga"])) < 50, "from its start");
      assert.notStrictEqual(b.leg, leg, "a way after another has the other name"); leg = b.leg;
      assert.ok(b.x === b.x0 || b.y === b.y0, "straight along a strip or a way"); assert.strictEqual(b.dir, b.x > b.x0 ? "r" : b.x < b.x0 ? "l" : b.y > b.y0 ? "d" : "u", "it faces where it goes");
      assert.ok(b.y === b.y0 || [0, 118].includes(b.x), "from strip to strip only by a way");
      assert.ok(b.act === "walk" || b.y === b.y0, "with a broom, on a board and in a cartwheel only along its strip: beside the digits it goes on foot");
      assert.strictEqual(Math.round(b.dur), Math.round(Math.hypot(b.x - b.x0, b.y - b.y0) / d.run(`botStep("${b.act}")`) * d.run("BEAT_MS")), "at the pace of that way, as far with each picture");
      const far = Math.hypot(b.x - b.x0, b.y - b.y0), fast = d.run(`BOT_GO.${b.act}`) > 40;
      assert.strictEqual(v["--ge"], b.act === "roll" ? "linear" : `steps(${Math.max(1, Math.round(far / (fast ? 2 : 1)))})`, "in whole pixels, two at a time on a fast way: drawn as often as the way has steps, and a cartwheel as smoothly as it turns");
      if (b.act === "roll") assert.deepStrictEqual([b.secs, Math.sign(b.turns), d.bot.style.vars["--n"]], [b.dur / 1000, Math.sign(b.x - b.x0), b.turns], "a cartwheel turns the way it goes, for as long as the way takes");
      assert.strictEqual(b.wall, b.y === b.y0 || Math.abs(b.y - b.y0) === 6 && [b.y, b.y0].includes(92) ? "" : b.x ? "r" : "l", "turned a quarter on the way, its legs on the edge, and upright again over the lower strip"); walls.add(b.wall);
      assert.strictEqual(d.timers[0].ms, b.dur + 120);
    } else { assert.deepStrictEqual([b.dir, b.wall], ["", ""]); assert.ok(d.timers[0].ms >= 1000, "seconds apart"); rows.add(b.y); }
    if (b.act === "hop") assert.strictEqual(b.y, -6, "it jumps on the upper strip, under the stub's edge and not under the digits");
    d.run(`BOT.t0 -= ${d.timers[0].ms}`); // the act is over
  }
  assert.deepStrictEqual([...seen].sort(), [...new Set(acts), "wake"].sort(), "every act of the list comes up, and the waking that follows its nap");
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
    clear(b, three, `three lines, step ${k}`); if (!b.dur) lines.add(b.y); if (b.act === "hop") assert.strictEqual(b.y, -6);
    run.run(`BOT.t0 -= ${run.timers[0].ms}`);
  }
  assert.deepStrictEqual([...lines].sort((a, b) => a - b), [-6, 86]);
  // A stub that leaves no strip either: it keeps its first place.
  const tight = await draw(state(ITEMS), hubIs("waiting"), { room: { width: 150, floor: 100, ink: [10, 12, 140, 90] } });
  assert.strictEqual(tight.run("JSON.stringify(botRoom(app.querySelector('.bot')))"), JSON.stringify({ rows: [0], ways: [], maxX: 108 }));
});

test("an act with a place is walked to first, corner by corner, and a state with one act of no end sets no timer", async () => {
  const d = await draw(state(ITEMS), hubIs("working"), { room: ROOM });
  d.park(); d.dice(() => .3); // on the upper strip: "type", at its desk on the lower one
  d.run("botTick()");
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
  assert.strictEqual(flat.bot.className, "bot b-stalled a-flip m-dizzy"); assert.strictEqual(flat.timers.length, 0);
});

test("a redraw goes on with the same act and way, and another state of the hub starts a new one at the place reached", async () => {
  const d = await draw(state(ITEMS), hubIs("late"), { room: ROOM });
  d.park(4); const dice = [.9, .9, 0]; d.dice(() => dice.shift()); d.run("botTick()"); // "run", far along its own strip
  const b = d.run("JSON.parse(JSON.stringify(BOT))"); assert.strictEqual(b.act, "run"); assert.strictEqual(b.dir, "r"); assert.ok(b.dur > 0);
  // What a redraw draws: a new element, which knows no clock yet.
  d.run(`BOT.t1 = BOT.t0 = performance.now() - BOT.dur / 2`); d.bot.className = "bot b-late a-sweat m-drop"; delete d.bot.botAt; delete d.bot.botLife; delete d.bot.botGo; d.bot.style.vars = {}; d.run("botShow()");
  assert.strictEqual(d.bot.className, `bot b-late a-run m-drop d-r ${b.leg ? "go2" : "go"}`, "the same way, under its name");
  const v = d.bot.style.vars; assert.deepStrictEqual([v["--x0"], v["--x"], v["--gd"]], [b.x0 + "px", b.x + "px", Math.round(b.dur) + "ms"]);
  assert.ok(Math.abs(parseInt(v["--ga"]) + b.dur / 2) < 50, "from where it was on its way");
  assert.ok(Math.abs(parseInt(d.bot.style.vars["--at"]) + b.dur / 2) < 50, "its legs as far in their step as the run is old"); assert.match(d.bot.style.vars["--life"], /^-\d+ms$/);
  // The same element once more, as a new width of the window asks: a clock that changed under a running movement would move it on.
  Object.assign(d.bot.style.vars, { "--at": "kept", "--life": "kept", "--ga": "kept" }); d.run("botShow()");
  assert.deepStrictEqual([d.bot.style.vars["--at"], d.bot.style.vars["--life"], d.bot.style.vars["--ga"]], ["kept", "kept", "kept"]);
  d.bot.className = "bot b-waiting a-look"; d.dice(() => 0); d.run("botShow()");
  const c = d.run("JSON.parse(JSON.stringify(BOT))"); assert.deepStrictEqual([c.hub, c.act, c.y], ["waiting", "look", -6]);
  assert.ok(Math.abs(c.x - (b.x0 + b.x) / 2) <= 4, "it stays where its way had brought it");
  // On the way beside the digits, a new state first takes it on to a strip, down that way.
  d.run("Object.assign(BOT, { hub: '', x: 0, y: 92, x0: 0, y0: -6, t0: performance.now() - 1000, dur: 4000, path: [[4, 92]], then: null })"); d.dice(() => .99); d.bot.className = "bot b-waiting a-look"; d.run("botShow()");
  const e = d.run("JSON.parse(JSON.stringify(BOT))"); clear(e, ROOM, "from the way"); assert.strictEqual(e.x, 0); assert.deepStrictEqual([e.act, e.x0, e.y0 > -6 && e.y0 < 92, e.y, e.then && e.then[0]], ["walk", 0, true, -6, "stretch"], "to the nearer strip, and there the act that has no place"); assert.strictEqual(e.wall, "l");
});

test("when the stub's layout changes under it, it takes a place of its new room at once", async () => {
  const room = { ...ROOM }, d = await draw(state(ITEMS), hubIs("stalled"), { room });
  d.run("Object.assign(BOT, { x: 100, y: 92, x0: 100, y0: 92, dur: 0, path: [], then: null })"); d.run("botShow()"); // on its back, at the right of the lower strip
  assert.strictEqual(d.bot.style.transform, "translate(100px, 92px)", "a redraw of the same stub leaves it there");
  Object.assign(room, { width: 128, floor: 119, ink: [20, 26, 110, 92] }); d.run("botShow()"); // a narrower and lower stub, with no way beside its digits
  const b = d.run("JSON.parse(JSON.stringify(BOT))"); clear(b, room, "after the change");
  assert.deepStrictEqual([b.act, b.x, b.y, d.bot.style.transform], ["flip", 86, 84, "translate(86px, 84px)"], "the end of the strip next to it, and no walk there");
  assert.doesNotMatch(d.bot.className, /\bgo2?\b/); assert.strictEqual(d.timers.length, 0);
  // On its way down beside the digits when they grow to the stub's width: it is put on the strip next to it.
  const wide = await draw(state(ITEMS), hubIs("waiting"), { room: WIDE });
  wide.run("Object.assign(BOT, { x: 0, y: 92, x0: 0, y0: -6, t0: performance.now() - 3000, dur: 4000, path: [[4, 92]], then: null, did: '', next: '' })"); wide.dice(() => 0); wide.run("botShow()");
  const c = wide.run("JSON.parse(JSON.stringify(BOT))"); clear(c, WIDE, "no way any more"); assert.deepStrictEqual([c.act, c.y], ["look", 92]);
  // On the upper strip at the head of the left way, which it was to go down next, when the digits grow over that way: where it stands is still a place of its room, the corners
  // before it are not. They were those of the room before, so it chooses anew from where it is; in the same room it goes on with them.
  const grown = { ...ROOM }, g = await draw(state(ITEMS), hubIs("waiting"), { room: grown });
  const down = "Object.assign(BOT, { x: 0, y: -6, x0: 40, y0: -6, t0: performance.now() - 1e6, dur: 1000, path: [[0, 86, 1], [0, 92], [60, 92]], then: null, did: '', next: '' })";
  g.run(down); g.run("botShow()"); assert.strictEqual(g.get("BOT.path").length, 3, "a redraw of the same stub");
  grown.ink = [10, 28, 122, 96]; g.dice(() => 0); g.run("botShow()");
  const h = g.get("BOT"); clear(h, grown, "the way is gone"); assert.deepStrictEqual([h.act, h.x, h.y, h.path], ["look", 0, -6, []]);
  // The same behind another tab, where a redraw measures the room and the mascot sees nothing: back before its walk was over, it does not go on with those corners either.
  const tab = { ...ROOM }, v = await draw(state(ITEMS), hubIs("waiting"), { room: tab });
  v.run(down); v.ctx.document.hidden = true; tab.ink = [10, 28, 122, 96]; v.run("botShow()");
  assert.deepStrictEqual([v.run("BOT.hub"), v.timers.length], ["", 0], "its walk is dropped with its timer");
  v.ctx.document.hidden = false; v.dice(() => 0); v.heard.visibilitychange();
  const q = v.get("BOT"); clear(q, tab, "back from the other tab"); assert.deepStrictEqual([q.hub, q.act, q.x, q.y, q.path], ["waiting", "look", 0, -6, []]);
  // A way beside the digits is a place only between the two strips, also for a corner that a lower stub left under its floor. On a strip, the few px between its end and the head of
  // the right way are a place as well: a new state finds it there in the middle of a step, and it goes on from there in place of a jump to the strip's end.
  assert.deepStrictEqual(g.get("[[0, 40], [118, 86], [0, -6], [118, 92], [113, -6], [0, -12], [0, 98], [118, 120], [60, 40], [119, -6]].map(([x, y]) => botIn(x, y, [-6, 92], [0, 118], 108))"), [true, true, true, true, true, false, false, false, false, false]);
  assert.deepStrictEqual(g.get("[[108, -6], [109, -6]].map(([x, y]) => botIn(x, y, [-6, 92], [0], 108))"), [true, false], "and with no way at the right, the strip ends where it ends");
});

test("the stub keeps its size at every width of the page, and the header's lines shorten in place of wrapping", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], narrow = css.match(/@media \(max-width: 28\.75em\) \{ \.ticket \{ --stub: 8rem; \}[^\n]*/)[0];
  // What the page changes on a narrow one, each undone by a rule that holds against it.
  for (const [was, rule] of [[".ticket { --stub: 8rem; }", ".top .ticket { --stub: 9.375rem; }"], [".pct { font-size: 4.875rem; }", ".figs .pct { font-size: 5.75rem; }"], [".figs { padding: 14px 13px 10px; }", ".ticket .figs { padding: 23px 16px 12px; min-height: 13.25rem; } .ticket .figs .pct { margin-block: 0 auto; }"],
    [".about { padding: 13px 14px 14px; }", ".ticket .about { padding-block: 12px 13px; }"], [".identity { font-size: 1.375rem; }", ".about .identity { font-size: 1.5625rem; }"], [".top .docs { padding: 6px 8px; }", ".top .pulse .docs { padding: 6px 10px; }"]]) {
    assert.ok(narrow.includes(was), `the page still narrows ${was}`); assert.ok(css.includes(rule), rule);
  }
  assert.ok(css.includes(".about .pulse:not(:has(.pill)), .about .pulse:not(:has(.pill)) .sync { flex-wrap: nowrap; }"), "a sync line with a notice wraps as before: an error is read whole");
  assert.ok(css.includes(".about .pulse:not(:has(.pill)) .sync, .about .next span { overflow: hidden; text-overflow: ellipsis; }"), "the facts are not among them: they break into two lines, in room a title of one line leaves empty");
  assert.doesNotMatch(css.split("\n").filter(line => /identity/.test(line)).join("\n"), /nowrap|text-overflow|overflow: hidden/, "the title still wraps");
  assert.match(page(CANARY), /addEventListener\("resize", \(\) => \{ clearTimeout\(BOT\.fit\); BOT\.fit = setTimeout\(\(\) => \{ if \(S\) botShow\(\); \}, 200\); \}\);/);
});

test("it does nothing behind another tab, for who asked for less motion, or once the run is closed", async () => {
  const room = ROOM;
  const away = await draw(state(ITEMS), hubIs("waiting"), { room, hidden: true });
  assert.strictEqual(away.timers.length, 0); assert.doesNotMatch(away.bot.className, /\bgo2?\b/);
  away.ctx.document.hidden = false; away.heard.visibilitychange(); // back on the tab
  assert.strictEqual(away.timers.length, 1);
  for (const d of [await draw(state(ITEMS), hubIs("waiting"), { room, calm: true }), await draw(state(ITEMS, { closed: true }), null, { room })]) {
    assert.strictEqual(d.timers.length, 0); assert.strictEqual(d.bot.style.transform, "translate(4px, -6px)", "over the digits, not on them"); assert.doesNotMatch(d.bot.className, /\bgo2?\b/);
  }
  // A tab behind another one in Orca says that it is visible, and gets no frame: the timer is dropped at the second reading, none is set by what comes after, and it lives again with the next frame.
  const left = await draw(state(ITEMS), hubIs("waiting"), { room }), frames = []; left.ctx.requestAnimationFrame = f => frames.push(f); left.run("frameDue = 0");
  await left.run("tick()"); assert.deepStrictEqual([left.timers.filter(t => t.ms).length, frames.length], [1, 1]);
  await left.run("tick()"); left.run("botTick(); botShow()"); assert.strictEqual(left.timers.filter(t => t.ms).length, 0, "nobody sees it: no act and no timer");
  frames.pop()(); await settle(); assert.strictEqual(left.timers.filter(t => t.ms).length, 1, "its frame came: it lives");
  // A run that closes while it lives, as a hub in the sandbox repo showed: the redraw draws it still, and the act that was to come never does.
  const live = await draw(state(ITEMS), hubIs("waiting"), { room });
  assert.strictEqual(live.timers.length, 1);
  live.bot.className = "bot b-done a-cheer still"; live.run("botShow()");
  assert.deepStrictEqual([live.bot.style.transform, live.run("BOT.hub")], ["translate(4px, -6px)", ""]);
  assert.strictEqual(live.timers.length, 0, "its timer is dropped");
  live.run("botTick()"); // and one that fires all the same changes nothing
  assert.deepStrictEqual([live.bot.className, live.timers.length], ["bot b-done a-cheer still", 0]);
  // Less motion asked for while it lives: the act that was to come does not, and the next redraw draws it standing.
  const calm = await draw(state(ITEMS), hubIs("waiting"), { room });
  calm.ctx.matchMedia = () => ({ matches: true }); const was = calm.bot.className; calm.timers.pop().f();
  assert.deepStrictEqual([calm.bot.className, calm.timers.length, calm.run("BOT.hub")], [was, 0, ""]);
  // A new width of the window before that redraw: in the middle of a climb, it would stand turned a quarter over the digits. It takes the pose the page draws with its place.
  calm.bot.className = "bot b-waiting a-walk d-u wall-l go"; calm.run("botShow()");
  assert.deepStrictEqual([calm.bot.className, calm.bot.style.transform], ["bot b-waiting a-look", "translate(4px, -6px)"]);
});

test("on a page that rests it ends what it does, then stands where it is in the pose the page draws, and lives on with the next input", async () => {
  for (const hub of [CANARY, "skills/hub"]) {
    const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM, hub });
    assert.strictEqual(d.run("typeof settle"), "function", "the page can come to rest");
    const rest = on => { d.run(`stirred = ${on ? 0 : "Date.now()"}; ${on ? "settle()" : "stir()"}`); };
    d.park(40, -6); d.dice(() => 0.5); d.run("botDo('hop')"); d.run("BOT.path = [[60, -6]]");
    assert.match(d.bot.className, /\ba-hop\b/); rest(true);
    assert.match(d.bot.className, /\ba-hop\b/, "not cut off in the air");
    d.timers.pop().f(); assert.match(d.bot.className, /\bgo2?\b/, "nor on its way");
    d.run("BOT.t0 -= 60000"); d.timers.pop().f();
    assert.deepStrictEqual([d.bot.className, d.bot.style.transform, d.timers.length], ["bot b-waiting a-look rest", "translate(60px, -6px)", 0], "it stands, and no timer goes on");
    d.bot.className = "bot b-waiting a-look"; d.run("botShow()");
    assert.deepStrictEqual([d.bot.className, d.bot.style.transform, d.timers.length], ["bot b-waiting a-look rest", "translate(60px, -6px)", 0], "a redraw for an age finds it there");
    rest(false); assert.ok(d.timers.length === 1 && !/\brest\b/.test(d.bot.className), "the next input");
    // An act that lasts until the hub does something else has no end to wait for.
    const s = await draw(state(ITEMS), hubIs("stalled"), { room: ROOM, hub }); while (s.timers.length) { s.run("BOT.t0 -= 60000"); s.timers.pop().f(); }
    s.run("stirred = 0; settle()"); assert.strictEqual(s.bot.className, "bot b-stalled a-flip m-dizzy rest");
    assert.match(page(hub), /\n\.bot\.rest, \.bot\.rest b, \.bot\.rest b::before, \.bot\.rest b::after,\n\.bot\.still, [^{]*\{ animation: none !important; \}/);
  }
});

test("its movements only move, turn or fade a part, and none runs for who asked for less motion", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], frames = [...css.matchAll(/@keyframes (bot-[\w-]+) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.ok(frames.length >= 12, "the mascot's keyframes");
  for (const [, name, body] of frames) for (const [, decls] of body.matchAll(/\{([^{}]*)\}/g)) for (const d of decls.split(";").map(x => x.trim()).filter(Boolean)) assert.match(d, /^(transform|opacity|animation-timing-function): /, `${name}: ${d}`);
  const once = Object.keys(new Function(`return ${page(CANARY).match(/const BOT_ONCE = (\{[^\n]*\});\n/)[1]}`)());
  for (const act of new Set(Object.values(new Function(`return ${page(CANARY).match(/const BOT_ACTS = (\{[\s\S]*?\});\n/)[1]}`)()).flat().map(a => a[0]).concat(once))) assert.match(css, new RegExp(`\\.a-${act}\\b`), `a look for ${act}`);
  // A pose is held until the next: between two of them nothing is drawn. Only a movement that is played once goes smoothly, for its seconds.
  assert.match(css, /\.bot b, \.bot b::before, \.bot b::after \{ animation: 0s steps\(1\) var\(--at, 0s\) infinite; \}/);
  assert.match(css, /\.bot\.once :is\(\.bg, \.be, \.ba, \.bm\), [^{]*\{ animation-duration: var\(--d, 1s\); animation-timing-function: ease-in-out; animation-iteration-count: 1; animation-fill-mode: both; \}/);
  assert.match(css, /\.bot\.off, \.bot\.off b, \.bot\.off b::before, \.bot\.off b::after \{ animation-play-state: paused; \}/, "out of the window nothing runs");
  // On a closed run nothing of it moves, against every rule of an act: the sparks of the cheer, which a closed run is drawn with, are named with one class more than this rule has,
  // and were lit once at each redraw. No rule of an act says the same word against this one.
  assert.match(css, /\n\.bot\.still, \.bot\.still b, \.bot\.still b::before, \.bot\.still b::after \{ animation: none !important; \}/);
  const own = css.slice(css.indexOf("\n.bot { contain"), css.indexOf("@media (prefers-reduced-motion) { .bot"));
  assert.strictEqual(own.split("!important").length - 1, 1, "the one rule of the mascot's style that holds against the others");
  assert.match(css, /@media \(prefers-reduced-motion\) \{ \.bot, \.bot b, \.bot b::before, \.bot b::after \{ animation: none !important; transition: none !important; \} \}/);
  // Its way is a movement of the style, under two names that are one movement, and the script makes none: the stand-in element of this file has no animate().
  const way = n => css.match(new RegExp(`@keyframes ${n} \\{ (0% \\{ transform: translate\\(var\\(--x0\\), var\\(--y0\\)\\); \\} 100% \\{ transform: translate\\(var\\(--x\\), var\\(--y\\)\\); \\}) \\}`));
  assert.ok(way("bot-go") && way("bot-go2"), "from where it was to where it goes");
  for (const [cls, name] of [["go", "bot-go"], ["go2", "bot-go2"]]) assert.ok(css.includes(`.bot.${cls} { animation: ${name} var(--gd, 0s) var(--ge, linear) var(--ga, 0s) 1 both; }`), cls);
  const life = page(CANARY).match(/\/\/ The mascot's life on the stub\.[\s\S]*?addEventListener\("resize"/)[0];
  assert.doesNotMatch(life, /\.animate\(/); assert.strictEqual(life.split("getAnimations").length - 1, 1, "one reading of its style, where an act of one movement starts");
  // Each movement the style names has its keyframes, and no keyframes are left that nothing names.
  const named = new Set([...css.matchAll(/animation(?:-name)?: (bot-[\w-]+)/g)].map(m => m[1])), have = new Set(frames.map(m => m[1]));
  assert.deepStrictEqual([[...named].filter(n => !have.has(n)), [...have].filter(n => !named.has(n))], [[], []]);
  for (const dir of ["r", "l", "u", "d"]) assert.match(css, new RegExp(`\\.d-${dir} \\.be \\{ transform: translate[XY]\\(-?2px\\); \\}`), `it looks ${dir}`);
  assert.match(css, /\.figs, \.figs \.pct \{ position: relative; \} \.figs \.pct \{ z-index: 1; \}/, "the percentage stands before it");
  assert.doesNotMatch(page(CANARY).match(/function botPut[\s\S]*?\nfunction fitIds/)[0], /requestAnimationFrame|setInterval/);
});

test("the acts follow one another: it thinks after pacing, is tired only after a long wait, and wakes after its nap", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM }), over = () => { d.run("BOT.t0 -= 1e6"); d.timers.pop().f(); return d.run("[BOT.act, BOT.secs, BOT.x, BOT.y].join()"); };
  // A stroll: to a place that is no few steps away, and a look around once it is there.
  d.park(); d.dice(() => .2); d.run("botTick()");
  assert.deepStrictEqual(d.get("[BOT.act, BOT.dir, BOT.x, BOT.y, BOT.next]"), ["walk", "r", 88, -6, "look"], "24 px along its strip is 16 px from where it stands: it goes as far from the other end");
  assert.strictEqual(over(), "look,0,88,-6"); assert.strictEqual(d.timers[0].ms, 4200);
  // Tired only after a minute of waiting: until then the last of the list is the stretch.
  d.park(); d.run("BOT.since = performance.now()"); d.dice(() => .99); d.run("botTick()");
  assert.strictEqual(d.run("BOT.act"), "stretch");
  d.park(); d.run("BOT.since = performance.now() - 61000"); d.run("botTick()");
  assert.deepStrictEqual([d.run("BOT.act"), d.bot.className, d.bot.style.vars["--d"], d.timers[0].ms], ["yawn", "bot b-waiting a-yawn once", "2.4s", 2600]);
  assert.strictEqual(over(), "nap,0,40,-6"); assert.deepStrictEqual([d.bot.className, d.timers[0].ms], ["bot b-waiting a-nap m-zz", 8200]);
  assert.strictEqual(over(), "wake,2,40,-6"); assert.strictEqual(d.bot.className, "bot b-waiting a-wake once");
  d.dice(() => 0); assert.strictEqual(over(), "look,0,40,-6", "and then what it chooses again");
  // At work it stops to think where its pacing took it, and holds the percentage up under the digits.
  const w = await draw(state(ITEMS), hubIs("working"), { room: ROOM }), pace = [.75, .9, 0];
  w.park(); w.dice(() => pace.shift()); w.run("botTick()");
  assert.deepStrictEqual(w.get("[BOT.act, BOT.x, BOT.next]"), ["walk", 98, "think"]); w.run("BOT.t0 -= 1e6"); w.timers.pop().f();
  assert.deepStrictEqual([w.run("BOT.act"), w.bot.className, w.timers[0].ms], ["think", "bot b-working a-think m-spin", 5200]);
  w.park(4, 92); w.dice(() => .65); w.run("botTick()");
  assert.deepStrictEqual(w.get("[BOT.x, BOT.y, BOT.then[0], BOT.then[3]]"), [56, 92, "lift", "under"], "in the middle of the lower strip");
  // Late, a run ends out of breath, or flat on its face.
  const l = await draw(state(ITEMS), hubIs("late"), { room: ROOM });
  for (const [dice, after] of [[.5, "pant"], [.9, "trip"]]) {
    const roll = [dice, .9, 0]; l.park(4); l.dice(() => roll.shift()); l.run("botTick()");
    assert.deepStrictEqual(l.get("[BOT.act, BOT.next]"), ["run", after]); l.run("BOT.t0 -= 1e6"); l.timers.pop().f();
    assert.strictEqual(l.run("BOT.act"), after); assert.strictEqual(l.bot.className, `bot b-late a-${after} ${after === "trip" ? "m-dizzy once" : "m-drop"}`);
  }
});

test("an act of one movement starts at its beginning, and the pose a redraw finds it in is not eased", async () => {
  const d = await draw(state(ITEMS), hubIs("working"), { room: ROOM }), css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1];
  // The first pose of an element is the one a redraw finds it in, in the middle of a climb too: it is there at once. Only the next one is turned into.
  assert.match(css, /\n\.bot \.bg \{[^}]*transition: transform var\(--tr, 0s\) ease-in-out; \}/); assert.match(css, /\n\.bot \.be \{[^}]*transition: transform calc\(var\(--tr, 0s\) \* \.8\) ease-out; \}/);
  assert.strictEqual(d.bot.style.vars["--tr"], undefined);
  d.park(); d.dice(() => 0); d.run("botTick()"); assert.deepStrictEqual([d.run("BOT.act"), d.bot.style.vars["--tr"]], ["think", ".25s"]);
  // What a redraw draws knows none of it, and is turned into its pose only from its second one on.
  d.bot.className = "bot b-working a-think m-spin"; delete d.bot.botAt; delete d.bot.botLife; delete d.bot.botGo; d.bot.style.vars = {}; d.run("botShow()");
  assert.strictEqual(d.bot.style.vars["--tr"], undefined); d.timers.pop().f(); assert.strictEqual(d.bot.style.vars["--tr"], ".25s");
  // A jump for a merge, and one for an idea after it: the same movement of the same part, which the browser would go on with where the first ended.
  // Without its act for one reading of its style, the movement is a new one.
  const play = code => { d.timers.length = 0; d.bot.had.length = 0; const n = d.bot.flushes; d.run(code); return [d.bot.had.slice(), d.bot.flushes - n]; };
  d.park(); assert.deepStrictEqual(play("botDo('yay')"), [["bot", "bot b-working a-yay m-conf once"], 1]);
  assert.deepStrictEqual(play("Object.assign(BOT, { next: 'idea', then: null }); botTick()"), [["bot", "bot b-working a-idea m-bulb once"], 1]);
  // The same element does not start it again, as at a new width of the window.
  assert.deepStrictEqual(play("botShow()"), [["bot b-working a-idea m-bulb once"], 0]);
  // A redraw in the middle of it draws another element, which knows no clock: its movement is a new one, set as far as the act is old, and it is not turned into its pose.
  d.run("BOT.t1 -= 700"); d.bot.name = "bot b-working a-think m-spin"; delete d.bot.botAt; delete d.bot.botLife; delete d.bot.botGo; d.bot.style.vars = {};
  assert.deepStrictEqual(play("botShow()"), [["bot", "bot b-working a-idea m-bulb once"], 1]);
  assert.ok(Math.abs(parseInt(d.bot.style.vars["--at"]) + 700) < 50, `700 ms into its movement: ${d.bot.style.vars["--at"]}`); assert.deepStrictEqual([d.bot.style.vars["--d"], d.bot.style.vars["--tr"]], ["1.8s", undefined]);
  // A pose that repeats needs no such start: the style is not read for it.
  d.park(); d.dice(() => 0); assert.deepStrictEqual(play("botTick()"), [["bot b-working a-think m-spin"], 0]);
});

test("on the upper strip, no movement or pose lifts its body over the stub's edge", () => {
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], frames = new Map([...css.matchAll(/@keyframes (bot-[\w-]+) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map(m => [m[1], m[2]]));
  // A transform of the body, as what it does to it: how far down, turned by how much, and its size. One the test cannot read fails here, and not later with a wrong number.
  const read = v => { const p = { y: 0, deg: 0, sx: 1, sy: 1 }; if (v === "none") return p;
    const left = v.replace(/translateY\((-?[\d.]+)(?:px)?\)/g, (m, y) => (p.y += +y, "")).replace(/translate\(-?[\d.]+(?:px)?, (-?[\d.]+)(?:px)?\)/g, (m, y) => (p.y += +y, "")).replace(/translateX\(-?[\d.]+px\)/g, "")
      .replace(/rotate\((?:calc\(var\(--n, 1\) \* )?(-?[\d.]+)deg\)?\)/g, (m, a) => (p.deg += +a, "")).replace(/scale\((-?[\d.]+)(?:, (-?[\d.]+))?\)/g, (m, a, b) => (p.sx *= +a, p.sy *= +(b ?? a), "")).replace(/scaleX\((-?[\d.]+)\)/g, (m, a) => (p.sx *= +a, "")).replace(/scaleY\((-?[\d.]+)\)/g, (m, a) => (p.sy *= +a, ""));
    assert.strictEqual(left.trim(), "", `a transform this test reads: ${v}`); return p; };
  // The body is a box of 24 by 20 px with arms that reach 4 px past it at its middle, in a box of 32 by 20 px that turns and grows about its centre or, for a jump, about its feet.
  // On the upper strip the stub's edge is 6 px over that box (botRoom). The highest point of the box as the transform leaves it, from the edge down:
  const room = (p, feet) => { const a = p.deg * Math.PI / 180, s = Math.abs(Math.sin(a)), c = Math.abs(Math.cos(a)), o = feet ? 20 : 10;
    return 6 + o + p.y + (10 - o) * p.sy * Math.cos(a) - Math.max(12 * Math.abs(p.sx) * s + 10 * p.sy * c, 16 * Math.abs(p.sx) * s + 2 * p.sy * c); };
  // About which of the two it turns is said in the rule that names the movement or the pose, or nowhere (its centre): a rule that says it for a movement named elsewhere fails here.
  const moved = new Map();
  // Every rule of the mascot's style that poses or moves the body, whatever its selector says before it: on a way beside the digits (.wall-...) it is turned a quarter, and not on a strip.
  const rules = [...css.slice(css.indexOf("\n.bot { contain"), css.indexOf("@media (prefers-reduced-motion) { .bot")).split("\n").filter(line => !/^\s*@keyframes|^\/\*|^ {3}/.test(line)).join("\n").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, sel, decls]) => [sel.replace(/@keyframes[^{]*$/, "").trim(), decls]).filter(([sel]) => /\.bg\s*(?:,|$)/.test(sel) && !/\.wall-/.test(sel));
  assert.ok(rules.length >= 30, `the rules of the body: ${rules.length}`);
  for (const [sel, decls] of rules) {
    const pose = /(?:^|;)\s*transform: ([^;]+);/.exec(decls), name = /animation(?:-name)?: (bot-[\w-]+)/.exec(decls), about = /transform-origin: ([^;]+);/.exec(decls);
    if (about && sel !== ".bot .bg") { assert.strictEqual(about[1], "16px 20px", `${sel}: about its feet`); assert.ok(pose || name, `${sel}: what turns about them`); }
    if (pose) assert.ok(room(read(pose[1]), !!about && sel !== ".bot .bg") >= 0, `${sel}: its pose`);
    if (name) moved.set(`${name[1]} ${about ? "feet" : "centre"}`, [name[1], !!about]);
  }
  for (const [name, feet] of moved.values()) { const least = p => room(p, feet);
    // Its keyframes in their order, and between two of them the way from the one to the other, in steps of a few degrees of a turn. A cartwheel of two turns goes through the same poses as one.
    const steps = [...frames.get(name).matchAll(/([\d.%,\s]+)\{([^{}]*)\}/g)].flatMap(([, at, body]) => { const v = /transform: ([^;]+);/.exec(body); return v ? at.split(",").map(x => [parseFloat(x), read(v[1])]) : []; }).sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < steps.length; k++) { const a = steps[k][1], b = (steps[k + 1] || steps[k])[1];
      for (let n = 0; n <= 60; n++) { const p = {}; for (const key of ["y", "deg", "sx", "sy"]) p[key] = a[key] + (b[key] - a[key]) * n / 60;
        assert.ok(least(p) >= 0, `${name}, ${n} sixtieths after ${steps[k][0]}%: ${(-least(p)).toFixed(2)} px over the edge`); } }
  }
  // Each movement the style gives the body is one of those, under whatever selector: the jumps, the turns, the rise of a yawn and the sway of a walk.
  for (const name of ["bot-hop feet", "bot-jump feet", "bot-roll centre", "bot-flipb centre", "bot-fall centre", "bot-getup centre", "bot-rise feet", "bot-sway centre", "bot-bounce feet", "bot-dance centre"]) assert.ok(moved.has(name), name);
  assert.ok(moved.size >= 20, `the body's movements: ${moved.size}`);
});

test("past the end of the upper strip, at the head of the right way, it first goes back to where its mark has room", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM });
  // Where a new state of the hub, a step or the pointer can find it: 10 px past the strip's end, with the stub's edge where its mark would be.
  d.park(118, -6); d.dice(() => 0); d.run("botTick()");
  const b = d.run("JSON.parse(JSON.stringify(BOT))"); clear(b, ROOM, "back on the strip");
  assert.deepStrictEqual([b.act, b.x, b.y, b.then[0], b.far], ["walk", 108, -6, "look", true]); assert.match(d.bot.className, / far /, "and no mark on the way there");
  d.run("BOT.t0 -= 1e6"); d.timers.pop().f(); assert.deepStrictEqual(d.get("[BOT.act, BOT.x, BOT.far]"), ["look", 108, false]);
  // The same for what it does at once: a start at a request is played where the mark shows.
  d.park(118, -6); d.run("botDo('startle')"); assert.deepStrictEqual(d.get("[BOT.act, BOT.x, BOT.then[0]]"), ["walk", 108, "startle"]);
  d.run("BOT.t0 -= 1e6"); d.timers.pop().f(); assert.strictEqual(d.bot.className, "bot b-waiting a-startle m-bang once");
  // Found in the middle of the few steps between the two, it walks on from where it is.
  d.park(113, -6); d.run("botDo('startle')"); assert.deepStrictEqual(d.get("[BOT.act, BOT.x0, BOT.x, BOT.then[0]]"), ["walk", 113, 108, "startle"]);
  // One px past the end is the end: a way of one px is none, and it would start there with its mark hidden.
  d.park(109, -6); d.run("botDo('startle')"); assert.deepStrictEqual([d.get("[BOT.act, BOT.x, BOT.far]"), d.bot.className, d.bot.style.transform], [["startle", 108, false], "bot b-waiting a-startle m-bang once", "translate(108px, -6px)"]);
});

test("back in the window or before the other tabs, it plays what the hub reached meanwhile, and its wait goes on from before", async () => {
  const s = state([item("N1", "active", { phases: 2 }), item("N2"), item("N3")]), d = await draw(s, hubIs("working"), { room: ROOM, eye: true }), eye = d.eyes[0];
  const redraw = async () => { await d.run("tick()"); await settle(); };
  d.run("BOT.since -= 5e4"); const since = d.run("BOT.since");
  // Scrolled out: a step the hub reaches is none it sees, and the fist for it waits.
  eye.f([{ target: d.figs, isIntersecting: false }]); s.lanes[0].items[0].phases = 3; await redraw();
  assert.deepStrictEqual([d.run("BOT.hub"), d.timers.length, d.get("BOT.seen"), d.get("BOT.n")], ["", 0, [2, 0], [3, 0]]);
  d.park(); eye.f([{ target: d.figs, isIntersecting: true }]);
  assert.deepStrictEqual([d.run("BOT.act"), d.bot.className, d.run("BOT.since") === since], ["pump", "bot b-working a-pump m-spin once", true], "the time the hub has worked is not counted anew");
  const t1 = d.run("BOT.t1"); await redraw(); assert.deepStrictEqual([d.run("BOT.t1"), d.timers.length], [t1, 1], "and once is enough: the next redraw goes on with it");
  // Behind another tab: the same for a merge.
  d.ctx.document.hidden = true; s.lanes[0].items[1].status = "merged"; await redraw(); assert.deepStrictEqual(d.get("BOT.seen"), [3, 0]);
  d.ctx.document.hidden = false; d.park(); d.heard.visibilitychange(); await settle(); // hidden it drew nothing: the reading on its return shows the merge
  assert.deepStrictEqual([d.run("BOT.act"), d.run("BOT.since") === since], ["yay", true]);
  // The hub turns to something else meanwhile: that is another wait, counted from the redraw that showed it, which the mascot did not see.
  eye.f([{ target: d.figs, isIntersecting: false }]); d.bot.className = "bot b-ask a-wave m-ask"; d.run("botShow()"); const asked = d.run("BOT.since"); assert.ok(asked > since);
  d.park(); eye.f([{ target: d.figs, isIntersecting: true }]);
  assert.deepStrictEqual([d.run("BOT.act"), d.run("BOT.since") === asked, d.run("BOT.was")], ["startle", true, "ask"]);
  // A wait of a minute makes it tired. Not one that began while nobody looked: the hub worked and waits again behind another tab, or the run was closed and is open again.
  const w = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM }), tired = () => w.run("performance.now() - BOT.since >= 6e4");
  w.run("BOT.since -= 7e4"); assert.ok(tired());
  w.ctx.document.hidden = true; for (const is of ["working", "waiting"]) { w.bot.className = `bot b-${is} a-x`; w.run("botShow()"); }
  w.ctx.document.hidden = false; w.park(); w.dice(() => 0); w.heard.visibilitychange(); assert.deepStrictEqual([w.run("BOT.hub"), tired()], ["waiting", false]);
  w.run("BOT.since -= 7e4"); w.bot.className = "bot b-waiting a-look still"; w.run("botShow()"); w.bot.className = "bot b-waiting a-look"; w.run("botShow()");
  assert.deepStrictEqual([w.run("BOT.hub"), tired()], ["waiting", false], "a closed run is no wait");
  // For who asks for less motion in the middle of a wait and takes that back, it is the same wait.
  w.run("BOT.since -= 7e4"); w.ctx.matchMedia = () => ({ matches: true }); w.run("botShow()"); w.ctx.matchMedia = q => ({ matches: !/reduce/.test(q) }); w.run("botShow()");
  assert.deepStrictEqual([w.run("BOT.hub"), tired()], ["waiting", true]);
});

test("a turn of the hub is played before what belongs to the new state, and none on the first draw", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM });
  // What the hub did when the mascot last lived (was) is what it does now, unless the test says that it was out of the window meanwhile.
  const turn = (from, to, was = from) => { d.park(); d.run(`BOT.hub = "${from}"; BOT.was = "${was}"`); d.bot.className = `bot b-${to} a-x`; d.dice(() => 0); d.run("botShow()"); return d.run("BOT.act"); };
  for (const [from, to, act] of [["waiting", "stalled", "fall"], ["stalled", "working", "getup"], ["stalled", "ask", "getup"], ["sleep", "waiting", "wake"], ["working", "sleep", "yawn"], ["working", "ask", "startle"], ["waiting", "late", "startle"],
    ["ask", "working", "nod"], ["ask", "waiting", "nod"], ["working", "done", "yay"], ["waiting", "working", "think"], ["working", "waiting", "look"], ["", "stalled", "flip"], ["", "ask", "walk"]]) {
    assert.strictEqual(turn(from, to), act, `${from || "first"} to ${to}`);
    if (from && !["think", "look"].includes(act)) { assert.match(d.bot.className, / once$/); assert.strictEqual(d.timers[0].ms, d.run(`BOT_ONCE.${act}`) * 1000 + 200, "for its seconds"); }
  }
  // Out of the window or behind another tab it has no state (botTick): back, it plays the turn from what the hub did when it last lived, and none when that is what the hub still does.
  for (const [was, to, act] of [["working", "done", "yay"], ["waiting", "stalled", "fall"], ["stalled", "working", "getup"], ["ask", "working", "nod"], ["waiting", "waiting", "look"]]) assert.strictEqual(turn("", to, was), act, `back from ${was} to ${to}`);
  // On its back it stays: the fall is played once, and what follows has no end.
  assert.strictEqual(turn("waiting", "stalled"), "fall"); assert.strictEqual(d.bot.className, "bot b-stalled a-fall m-bang once");
  d.timers.pop().f(); assert.deepStrictEqual([d.bot.className, d.timers.length], ["bot b-stalled a-flip m-dizzy", 0]);
  // From a way beside the digits it first goes on to a strip, and plays the turn there.
  d.run("Object.assign(BOT, { hub: 'working', x: 0, y: 92, x0: 0, y0: -6, t0: performance.now() - 1000, dur: 4000, path: [[4, 92]], then: null, next: '' })"); d.bot.className = "bot b-ask a-x"; d.run("botShow()");
  assert.deepStrictEqual(d.get("[BOT.act, BOT.wall, BOT.then[0]]"), ["walk", "l", "startle"]);
  // The start at a request shows its mark, and its question after it.
  assert.strictEqual(turn("working", "ask"), "startle"); assert.strictEqual(d.bot.className, "bot b-ask a-startle m-bang once");
  d.timers.pop().f(); assert.match(d.bot.className, /^bot b-ask a-walk m-ask d-r/, "to the end next to the request, where it waves");
});

test("a step the hub reached gets a fist and a merge a jump, while it is up", async () => {
  const s = state([item("N1", "active", { phases: 2 }), item("N2"), item("N3")]), d = await draw(s, hubIs("working"), { room: ROOM });
  const redraw = async () => { d.park(); await d.run("tick()"); await settle(); return d.run("[BOT.act, BOT.secs].join()"); };
  assert.deepStrictEqual(d.get("BOT.n"), [2, 0], "the steps and the merges of the redraw");
  s.lanes[0].items[0].phases = 3; assert.strictEqual(await redraw(), "pump,1"); assert.strictEqual(d.bot.className, "bot b-working a-pump m-spin once");
  s.lanes[0].items[1].status = "merged"; assert.strictEqual(await redraw(), "yay,1.4"); assert.strictEqual(d.bot.className, "bot b-working a-yay m-conf once");
  s.log = [{ at: "10:01", text: "A line of the log." }]; assert.notStrictEqual((await redraw()).split(",")[0], "yay", "a redraw with no step more goes on");
  // On its back or asleep it sees none of it.
  const out = state([item("N1", "active", { phases: 2 }), item("N2")]), flat = await draw(out, hubIs("stalled"), { room: ROOM });
  out.lanes[0].items[0].phases = 5; await flat.run("tick()"); await settle();
  assert.deepStrictEqual([flat.run("BOT.act"), flat.get("BOT.n")], ["flip", [5, 0]]);
});

test("for the pointer it waves and winks, asleep it opens one eye, and on its back it does nothing", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM }), part = { closest: q => q === ".bot" ? d.bot : null }, on = { target: part, clientX: 30, clientY: 40 }, off = { target: { closest: () => null }, clientX: 300, clientY: 40 };
  d.park(); d.heard.pointerover(off); assert.strictEqual(d.timers.length, 0, "the pointer on anything else");
  d.heard.pointerover({ ...on, relatedTarget: part }); assert.strictEqual(d.timers.length, 0, "from one of its parts to another: its own movement under a pointer that rests");
  d.heard.pointerover(on);
  assert.deepStrictEqual([d.run("BOT.act"), d.bot.className, d.timers[0].ms], ["greet", "bot b-waiting a-greet m-heart once", 2000]);
  d.heard.pointerover(on); assert.strictEqual(d.timers.length, 1, "not in the middle of a movement");
  d.dice(() => 0); d.timers.pop().f(); d.park(); d.heard.pointerover({ ...on, clientX: 31 }); assert.strictEqual(d.timers.length, 0, "and not again at once");
  d.run("BOT.hi = -1e4"); d.heard.pointerover(on); assert.strictEqual(d.timers.length, 0, "nor later for a pointer that has not moved: the creature walked under it, or a redraw drew it there");
  // In its nap: one eye, and then it wakes. Asleep with the sync off, it sleeps on.
  d.run("BOT.act = 'nap'"); d.heard.pointerover({ ...on, clientX: 32 });
  assert.deepStrictEqual([d.bot.className, d.run("BOT.next")], ["bot b-waiting a-stir once", "wake"]);
  d.timers.pop().f(); assert.strictEqual(d.run("BOT.act"), "wake");
  const z = await draw(state(ITEMS), null, { room: ROOM });
  z.run("BOT.t0 -= 1e6"); while (z.timers.length) z.timers.pop().f(); assert.deepStrictEqual([z.bot.className, z.timers.length], ["bot b-sleep a-nap m-zz", 0], "at home, with no end");
  z.heard.pointerover({ target: { closest: () => z.bot }, clientX: 5, clientY: 5 }); assert.strictEqual(z.bot.className, "bot b-sleep a-stir once");
  z.timers.pop().f(); assert.deepStrictEqual([z.bot.className, z.timers.length], ["bot b-sleep a-nap m-zz", 0]);
  const flat = await draw(state(ITEMS), hubIs("stalled"), { room: ROOM });
  flat.heard.pointerover({ target: { closest: () => flat.bot }, clientX: 5, clientY: 5 }); assert.deepStrictEqual([flat.bot.className, flat.timers.length], ["bot b-stalled a-flip m-dizzy", 0]);
  // The digits' box lies over both strips, as a real page showed: without this rule the pointer never reaches the creature, nor its title.
  assert.ok(page(CANARY).includes("\n.figs .pct { pointer-events: none; }\n"));
});

test("an act reads no layout, and with the header out of the window nothing of it runs", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM, eye: true });
  // Its room is measured when the page is drawn and when the window has a new width, and kept between.
  d.run("BOT.t0 -= 1e6"); const reads = d.reads.n;
  for (let k = 0; k < 60; k++) { let n = k; d.dice(() => (n = (n * 7 + 3) % 101) / 101); d.timers.pop().f(); d.run(`BOT.t0 -= ${d.timers[0].ms}`); }
  assert.strictEqual(d.reads.n, reads, "sixty acts, and the layout is not read once");
  d.run("botShow()"); assert.ok(d.reads.n > reads, "a redraw measures it anew");
  // The window tells the page what it shows: scrolled out, its timer is dropped and its movements stand; back, it lives again.
  // The page's other observer, for what its clock moves, watches nothing here.
  const [eye, ...rest] = d.eyes.filter(e => e.on.length); assert.deepStrictEqual([rest.length, eye.on.length], [0, 1]);
  assert.strictEqual(eye.on[0], d.figs, "it watches the stub of this redraw, and no other: a creature that climbs out of a window that shows half of the stub lives on");
  eye.f([{ target: d.figs, isIntersecting: false }]);
  assert.deepStrictEqual([d.run("BOT.away"), d.run("BOT.hub"), d.bot.classList.contains("off"), d.timers.length], [true, "", true, 0], "its timer is dropped, and its movements stand");
  d.run("botTick()"); assert.strictEqual(d.timers.length, 0, "an act that is asked for all the same sets no timer");
  d.run("botShow()"); assert.strictEqual(d.timers.length, 0, "and a redraw out of the window starts nothing");
  eye.f([{ target: {}, isIntersecting: true }]); assert.strictEqual(d.run("BOT.away"), true, "the stub of a redraw before says nothing");
  eye.f([{ target: d.figs, isIntersecting: true }]);
  assert.deepStrictEqual([d.run("BOT.away"), d.run("BOT.hub"), d.timers.length, d.bot.classList.contains("off")], [false, "waiting", 1, false]);
  // What repeats is a pose that is held, and each mark the script names has a look.
  const css = page(CANARY).match(/<style>([\s\S]*?)<\/style>/)[1], marks = d.get("[...Object.values(BOT_SIGN), ...Object.values(BOT_MARK)].filter(Boolean)");
  for (const m of new Set(marks)) assert.match(css, new RegExp(`\\.m-${m}\\b`), `a look for the mark ${m}`);
  for (const rule of css.split("\n").filter(line => /^[^@/]*\.(a|m)-[\w-]+/.test(line)).join(" ").match(/[^{}]+\{[^{}]*\}/g))
    if (/animation(-timing-function)?:[^;]*(linear|ease)/.test(rule)) assert.match(rule, /\b1 both;/, `only a movement that is played once goes smoothly: ${rule.trim().slice(0, 60)}`);
});

test("a redraw puts the page's loops in phase and leaves the mascot's alone: they keep their own clocks, and stand with the header out of the window", async () => {
  const d = await draw(state(ITEMS), hubIs("waiting"), { room: ROOM });
  const loop = (inBot, iterations = Infinity, animationName = "x") => ({ animationName, startTime: 7, effect: { target: { closest: q => q === ".bot" && inBot ? d.bot : null }, getComputedTiming: () => ({ iterations }) } });
  const icon = loop(false), breath = loop(true), once = loop(false, 1), made = loop(false, Infinity, "");
  d.run("app").getAnimations = () => [icon, breath, once, made]; d.run("inPhase()");
  assert.deepStrictEqual([icon.startTime, breath.startTime, once.startTime, made.startTime], [0, 7, 7, 7], "only a loop of the page's style, and none of the mascot's");
});

test("Stable's stub has the same mascot, from the hub's session or, without one, from the workers", async () => {
  assert.match(page("skills/hub"), /const BOT_ACTS = [^]*function botShow\(/);
  for (const [l, ...is] of [[hubIs("late"), "late", "sweat", "Running late"], [live({ workers: { N1: { state: "working" } } }), "working", "think", "At work"], [live(), "waiting", "look", "Waiting"]])
    assert.strictEqual((await draw(state(ITEMS), l, { hub: "skills/hub" })).mascot, drawn(...is));
});
