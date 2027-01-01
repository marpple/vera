"use strict";
// What an open dashboard costs, in both copies drawn from data (page.cjs) over a stand-in for the browser's movements: one clock of the page moves what is in the window, a few
// times a second, and it stands wherever nothing may move; a reading without news builds nothing; out of sight the page reads its title alone, and is right at once when it is back.
// Last, a guard over every page: a movement without end and a timer of less than five seconds stand on a list here, each with its reason. What it costs in a browser is in the pull request.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, item, DASHBOARDS } = require("./page.cjs");

const NOW = "2026-12-30T10:00:00.000Z", BEAT = 200;
const STATE = { title: "First", lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active", 2), item("N2", "todo", 0)] }], log: ["10:00 · Started"], workers: [{ item: "N1", worktree: "w1", path: "/w/1", state: "", tone: "active" }] };
const LIVE = { startedAt: "2026-12-30T09:00:00.000Z", stateAt: NOW, hubSession: { state: "waiting", since: NOW, say: "" }, workers: { N1: { state: "working", at: NOW, say: "Reads the code" } } };
// The browser's side: the movements a test puts there, and the observer that says which of their elements are in the window.
const BROWSER = `var MOVES = [], EYES = [], getComputedStyle = () => ({}); document.timeline = { get currentTime() { return performance.now(); } }; document.getAnimations = () => MOVES.filter(a => a.playState !== "idle");
  var IntersectionObserver = class { constructor(f) { this.f = f; this.on = new Set(); EYES.push(this); } observe(e) { this.on.add(e); } unobserve(e) { this.on.delete(e); } disconnect() { this.on.clear(); } };`;
const move = (o = {}) => { const target = { isConnected: true, closest: () => null, ownerSVGElement: null, animate() {} };
  const a = { animationName: "si-rot", playState: "running", startTime: 0, end: Infinity, seen: true, sets: 0, at: 0, get effect() { return { target, getKeyframes: () => [], getComputedTiming: () => ({ iterations: a.end === Infinity ? Infinity : 1, endTime: a.end, activeDuration: a.end }) }; },
    pause() { a.playState = "paused"; }, finish() { a.playState = "finished"; }, cancel() { a.playState = "idle"; }, get currentTime() { return a.at; }, set currentTime(t) { a.at = t; a.sets++; if (a.playState === "idle") a.playState = "paused"; }, ...o };
  return a; };
const open = (file, { state, live, ...o } = {}) => draw(file, { now: NOW, state: { ...STATE, ...state }, live: { ...LIVE, ...live }, early: () => BROWSER, ...o });
const wait = async (p, s) => { for (let k = 0; k < s; k += 5) await p.tick(5000); };
// The movements are on the page: the browser says that they began, and which of them are in the window.
const put = (p, ...all) => { p.ctx.MOVES.push(...all); p.tell("animationstart"); p.later(); look(p); };
const look = p => { for (const eye of p.ctx.EYES) { const on = p.ctx.MOVES.filter(a => eye.on.has(a.effect.target)); if (on.length) eye.f(on.map(a => ({ target: a.effect.target, isIntersecting: a.seen }))); } };
const clocks = p => p.intervals.filter(i => i.ms < 1000).map(i => i.ms), short = p => p.intervals.filter(i => i.ms < 5000).map(i => i.ms).sort((a, b) => a - b);
const sight = (p, to) => { p.ctx.document.visibilityState = to; p.ctx.document.hidden = to === "hidden"; p.tell("visibilitychange"); };

for (const file of DASHBOARDS) {
  test(`${file}: one clock moves all that moves without end and is in the window, and the browser moves none of it`, async () => {
    const p = await open(file), near = move(), far = move({ seen: false }), once = move({ animationName: "m-drop", end: 260 });
    put(p, near, far, once);
    assert.deepEqual([near.playState, far.playState, once.playState], ["paused", "paused", "running"], "what has an end is the browser's, at its full rate");
    assert.deepEqual(clocks(p), [BEAT], "one clock for all of them");
    await p.tick(BEAT); await p.tick(BEAT);
    assert.deepEqual([near.sets >= 2, far.sets, once.sets], [true, 0, 0], "outside the window nothing is moved");
    far.seen = true; look(p); await p.tick(BEAT);
    assert.ok(far.sets > 0, "and from when it comes into the window on, it is");
    assert.ok(Math.abs(far.at - near.at) < 50, "where it would be had it moved all the time");
  });

  test(`${file}: each picture is as far from the last as every other, however late the timer comes`, async () => {
    const p = await open(file), a = move(), at = []; let now = 50000; p.ctx.performance = { now: () => now }; put(p, a);
    for (const late of [3, 40, 0, 71, 12]) { now = 50000 + (at.length + 1) * BEAT + late; await p.tick(BEAT); at.push(a.at); }
    assert.deepEqual(at.slice(1).map((t, k) => Math.round(t - at[k])), [BEAT, BEAT, BEAT, BEAT]);
    now += 10 * BEAT; await p.tick(BEAT); assert.ok(Math.abs(now - a.at) < BEAT, "and after a stop of the whole page it is where it belongs");
  });

  test(`${file}: the mascot's legs and what else of it repeats fast change with the pictures of the clock, and each way goes as far with each`, async () => {
    const p = await open(file), css = cssRules(fs.readFileSync(path.join(__dirname, "..", file), "utf8").match(/<style>([\s\S]*?)<\/style>/g).join("\n"));
    assert.equal(p.run("BEAT_MS"), BEAT);
    for (const [act, px] of Object.entries({ walk: 5, run: 12, sweep: 2, skate: 12, roll: 9 })) assert.equal(p.run(`botStep("${act}")`), px, act);
    const of = s => css.filter(r => r.selector.split(/,(?![^(]*\))/).some(x => x.trim() === s)).map(r => /animation-duration: ([^;]+);/.exec(r.body)?.[1]).filter(Boolean).pop(), pictures = n => `calc(var(--pic, 200ms) * ${n})`;
    for (const [s, n] of [[":is(.a-walk, .a-run, .a-sweep) .bl", 2], [":is(.a-walk, .a-run, .a-sweep) .bg", 4], [".a-run .bg", 2], [".a-sweep .bl", 4], [".a-sweep .bg", 8], [".a-sweep .bi", 8], [".a-dance .bl", 2], [".a-dance .bg", 8],
      [".a-type .bb::before", 20], [".a-type .bb::after", 20], [".a-yoyo .bi::after", 8], [".a-pant .bb", 4], [".a-sweat .bg", 12], [".m-spin .bx::before", 4], [".m-spin .bx::after", 4]]) assert.equal(of(s), pictures(n), s);
    assert.ok(!css.some(r => /^\.a-run \.bl$/.test(r.selector) && /duration/.test(r.body)), "at a run the legs go with the pictures as well: more would be missed");
  });

  test(`${file}: the clock takes along what comes again by itself, the radar's beat, and all that the mascot does, to their ends`, async () => {
    const p = await open(file), t = performance.now(), wave = move({ animationName: "wave", end: 1500, startTime: t }), way = move({ animationName: "bot-go2", end: 60, startTime: t - 100 });
    const act = move({ animationName: "bot-jump", end: 1400, startTime: t }), turn = move({ animationName: undefined, transitionProperty: "transform", end: 250, startTime: t }), other = move({ animationName: undefined, transitionProperty: "width", end: 800 });
    for (const a of [way, act, turn]) a.effect.target.closest = q => q === ".bot" ? {} : null;
    put(p, wave, way, act, turn, other); await p.tick(BEAT);
    assert.deepEqual([wave, way, act, turn, other].map(a => a.playState), ["paused", "finished", "paused", "finished", "running"], "the turn into another pose is too short for a step; what moves once, for a change or a press, is the browser's");
    assert.ok(wave.sets > 0 && wave.at < 1500);
  });

  test(`${file}: the clock stands where nothing may move`, async () => {
    const stands = async (what, o, then) => { const p = await open(file, o), a = move(); put(p, a); await then?.(p, a); assert.deepEqual(clocks(p), [], what); const n = a.sets; await p.tick(BEAT); assert.equal(a.sets, n, what); return [p, a]; };
    await stands("folded, or scrolled away", {}, (p, a) => { assert.deepEqual(clocks(p), [BEAT]); a.seen = false; look(p); });
    await stands("out of sight", {}, p => sight(p, "hidden"));
    // The sheets end the movement: with a rest, with a closed hub, with motion off and for who asked for less motion.
    await stands("at rest", {}, async (p, a) => { Object.defineProperty(p.ctx.document.documentElement.dataset, "rest", { enumerable: true, set() { a.end = 0; }, get: () => "" }); await wait(p, 65); });
    await stands("motion off, or less motion asked for", {}, (p, a) => { a.playState = "idle"; p.tell("animationcancel"); p.later(); });
    const p = await open(file, { state: { closed: true } }); assert.deepEqual(short(p), [], "closed");
  });

  test(`${file}: a movement that the sheets ended is never set going again by the clock`, async () => {
    const p = await open(file), a = move(), b = move(); put(p, a, b);
    a.playState = "idle"; const n = a.sets; await p.tick(BEAT); // before the browser told the page of it
    assert.deepEqual([a.playState, a.sets], ["idle", n]);
  });

  test(`${file}: the clock of the hub's time wakes each second while it goes on and is seen, and not for a closed hub or out of sight`, async () => {
    const p = await open(file); assert.deepEqual(short(p), [1000]);
    sight(p, "hidden"); assert.deepEqual(short(p), [], "no timer of less than five seconds out of sight");
    sight(p, "visible"); await p.settle(); assert.deepEqual(short(p), [1000]);
    p.set({ state: { ...STATE, closed: true } }); await p.tick(); assert.deepEqual(short(p), [], "the hub closed under an open page");
  });

  test(`${file}: while something moves, the clock of what moves writes the hub's time too, so that it takes no frame of its own`, async () => {
    const p = await open(file), b = { textContent: "" }, a = move(); p.app.querySelectorAll = q => q === ".since b" ? [b] : [];
    put(p, a); assert.deepEqual(short(p), [BEAT]); await p.tick(BEAT); assert.equal(b.textContent, "01:00:00");
    a.seen = false; look(p); assert.deepEqual(short(p), [1000], "and has its own timer again once nothing does");
  });

  test(`${file}: a reading without news builds nothing, the radar beats all the same, and a sync that stops or comes back is drawn by the next one`, async () => {
    const p = await open(file); p.ctx.built = 0; p.run("{ const was = render; render = (...a) => { built++; return was(...a); }; }");
    const beats = []; p.app.querySelectorAll = q => q === ".radar" ? [{ classList: { remove() {}, add: c => beats.push(c) }, getBoundingClientRect() {} }] : [];
    let n = 0; const at = () => new Date(Date.parse(NOW) + (n += 5000)).toISOString();
    for (let k = 0; k < 5; k++) { p.set({ live: { ...LIVE, at: at(), cycleMs: 700 + k } }); await p.tick(); }
    assert.equal(p.ctx.built, 0, "only the sync's own time moved"); assert.equal(beats.length, 5);
    const stopped = { ...LIVE, at: new Date(Date.parse(NOW) + n).toISOString() }; p.set({ live: stopped }); await wait(p, 130);
    assert.match(p.html(), /radar lost/); const was = p.ctx.built;
    n += 130000; p.set({ live: { ...LIVE, at: at() } }); await p.tick();
    assert.ok(p.ctx.built > was && !/radar lost/.test(p.html()), "back: drawn at once, and not at the next half minute");
  });

  // The card of no to-do turns its lists over, and the folded reading list its titles, every few seconds and in place.
  test(`${file}: what the page turned over by itself is on it already, and the next reading puts nothing of the page in anew for it`, async () => {
    const stories = [1, 2, 3].map(n => ({ id: String(n), title: `Story ${n}`, url: `https://www.example.com/${n}`, points: 1, comments: 1, at: NOW }));
    const p = await open(file, { live: { reading: true } }); p.run(`NEWS = { from: "hn", at: "${NOW}", lists: { top: ${JSON.stringify(stories)}, new: [], best: [] } }; readHide = true; render()`);
    let puts = 0, html = p.html(); Object.defineProperty(p.app, "innerHTML", { get: () => html, set: v => { html = v; puts++; } });
    const read = async (n, say = "Reads the code") => { puts = 0; p.set({ live: { ...LIVE, reading: true, workers: { N1: { state: "working", at: new Date(Date.parse(NOW) + n).toISOString(), say } } } }); await p.tick(); return puts; };
    assert.ok(/class="rn-p on" data-list="under"/.test(html) && /class="nw-p"[^>]*>Story 1</.test(html), "both are there");
    assert.equal(await read(1000), 0, "nothing turned"); p.run('boardAt = "next"'); assert.equal(await read(2000), 0, "the other list");
    p.run("BAR = true"); assert.equal(await read(3000), 0, "the bar that a scroll brought"); p.run("readPeek++"); assert.equal(await read(4000), 0, "the next title");
    assert.equal(await read(6000, "Runs the tests"), 1, "what a worker says anew is drawn"); assert.ok(/Runs the tests/.test(html) && /class="rn-p on" data-list="next"/.test(html) && />Story 2</.test(html), "with what was turned to");
  });

  // An answer on its way stands for twenty seconds without the sync's word, and a failure for a minute: nothing in the files says that they are over.
  test(`${file}: for a minute and a half after a press each reading builds the page anew, since what a press leaves there ends by itself`, async () => {
    const p = await open(file, { fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) }), b = { dataset: { focus: "N1" }, setAttribute() {}, textContent: "N1" };
    p.ctx.built = 0; p.run("{ const was = render; render = (...a) => { built++; return was(...a); }; }");
    await p.tick(); assert.equal(p.ctx.built, 0);
    p.press({ "button[data-focus]": b }); await p.settle(); assert.ok(b.disabled && b.dataset.fail); await p.tick();
    assert.equal(p.ctx.built, 1, "the button can be pressed again with the next reading"); await wait(p, 80); assert.ok(p.ctx.built > 15, String(p.ctx.built));
    await wait(p, 10); const n = p.ctx.built; await wait(p, 15); assert.ok(p.ctx.built <= n + 1, "and then only the half minute does");
  });

  test(`${file}: out of sight a reading takes the title and nothing else, and back in sight the page is right within one pass`, async () => {
    const p = await open(file), html = p.html(); sight(p, "hidden"); p.loads.length = 0;
    p.set({ state: { ...STATE, title: "Second", needs: [{ text: "Add the secret" }] } }); await p.tick();
    assert.deepEqual([...new Set(p.loads)], ["state.js"]); assert.match(p.ctx.document.title, /Second/); assert.equal(p.html(), html);
    sight(p, "visible"); await p.settle();
    assert.match(p.html(), /Add the secret/); assert.match(p.html(), /Second/);
  });

  // Orca keeps a tab behind another one "visible" and draws it no more: no observer and no event tells the page, only the frame that it asks for and does not get.
  test(`${file}: a page that the browser draws no more is out of sight, whatever it says of itself, and right at once with its next frame`, async () => {
    const p = await open(file, { early: () => `${BROWSER} var FRAMES = [], requestAnimationFrame = f => FRAMES.push(f);` }), frame = async () => { for (const f of p.ctx.FRAMES.splice(0)) f(); await p.settle(); }, a = move(); put(p, a);
    await frame(); await p.tick(); await frame(); assert.deepEqual(clocks(p), [BEAT], "while its frames come it is in sight");
    await p.tick(); await p.tick(); assert.deepEqual(short(p), [], "a whole reading without its frame: no short timer"); assert.equal(p.ctx.document.visibilityState ?? "visible", "visible");
    const list = on => ({ dataset: { list: on ? "under" : "next" }, classList: { contains: k => on && k === "on", add() {}, remove() {}, toggle() {} } }), ps = [list(true), list(false)], none = p.app.querySelector;
    p.app.querySelector = q => q === ".rn-w" ? { querySelectorAll: () => ps, parentNode: { matches: () => false } } : q === ".nw-p" ? { matches: () => false, classList: { add() {} } } : null;
    p.run("readShown = readHide = true; readPeek = 0; boardAt = 'under'"); await p.tick(6000); assert.deepEqual(p.run("[boardAt, readPeek]").join(), "under,0", "no list and no title turns over"); p.app.querySelector = none;
    p.loads.length = 0; p.set({ state: { ...STATE, title: "Second" } }); await p.tick(); assert.deepEqual([...p.loads].map(l => l.split("?")[0]), ["state.js"]); assert.match(p.ctx.document.title, /Second/); assert.doesNotMatch(p.html(), /Second/);
    await frame(); assert.match(p.html(), /Second/, "drawn with the first frame that comes"); assert.deepEqual(clocks(p), [BEAT]);
  });

  test(`${file}: back from behind another tab, the frame that was asked for before is forgotten: the page wakes and reads once`, async () => {
    const p = await open(file, { early: () => `${BROWSER} var FRAMES = [], requestAnimationFrame = f => FRAMES.push(f);` }), a = move(); put(p, a);
    const old = p.ctx.FRAMES.splice(0); sight(p, "hidden"); await p.tick(); await p.tick(); assert.deepEqual(short(p), []);
    p.loads.length = 0; sight(p, "visible"); await p.settle(); assert.deepEqual(clocks(p), [BEAT], "its clock goes on, and no old frame stops it");
    for (const f of [...old, ...p.ctx.FRAMES.splice(0)]) f(); await p.settle(); assert.equal(p.loads.filter(l => l.startsWith("live.js")).length, 1, "one reading, and not one more with the frame"); assert.deepEqual(clocks(p), [BEAT]);
  });

  // Five pictures a second show a short movement once, in its middle, and then it is gone: a fade cut off. So each that ends is seen in its steps down to its end, or is a plain cut.
  test(`${file}: a movement on the clock that ends is shown in even steps down to its end, and one too short for a step between is a plain cut`, async () => {
    const p = await open(file); let now = 50000; p.ctx.performance = { now: () => now };
    const shown = async (end, o = {}) => { const at = [], a = move({ end, startTime: now, finish() { a.playState = "finished"; at.push(end); }, ...o }); const was = Object.getOwnPropertyDescriptor(a, "currentTime"); Object.defineProperty(a, "currentTime", { get: was.get, set: v => { at.push(v); was.set.call(a, v); } });
      put(p, a); for (let k = 0; k < end / BEAT + 2; k++) { now += BEAT; await p.tick(BEAT); } now += 70; return at; };
    for (const end of [BEAT * 2, 900, 1500, 1900]) { const at = await shown(end, { animationName: "wave" }); assert.ok(at.length > 1 && at.at(-1) === end, `${end}: ${at}`); at.reduce((a, b) => (assert.ok(b >= a && b - a <= BEAT + 1, `${end}: ${at}`), b), 0); }
    for (const end of [80, 200, 250, 300]) assert.deepEqual(await shown(end, { animationName: "wave" }), [end], "its end at once, and no picture between");
    const turned = move({ animationName: "nw-in", end: 450 }); put(p, turned); assert.equal(turned.playState, "running", "what a press sets off is the browser's");
  });

  test(`${file}: a page that opens behind another tab is drawn once all the same`, async () => {
    assert.match((await open(file, { visible: "hidden" })).html(), /N1/);
  });
}

// What may move without end, and why. Each of these is on the dashboard's clock, which costs by the frame and not by the movement. A new one costs on every screen, for hours: before it goes on this list,
// ask whether it says something that stands still would not, and measure the page with it. `steps()` and `will-change` make none of them cheaper.
const ENDLESS = {
  "a sign of what works, waits or went wrong": [".si-blink .m", ".si-dim .m", ".si-lift .m", ".si-alt :is(.m, .m2)", ".si-nudge .m", ".si-shake .m", ".si-shake2 .m", ".si-slash .m", ".si-orbit .m", ".si-rot .m", ".si-wave .b",
    ".si-wave .m", ".si-fly .m", ".si-flip .m", ".si-bob .m", ".si-stuck .m", ".si-cut .m"],
  "a dot or a ring of what is under way": [".rail i:is(.run, .wait)::after", ".box.now::after", ".up-b i::after", ".at-work .stn::after", ".hnow .dot:not(.rest)::after"],
  "the signal that runs from a station to the next": [".beam::before", ".beam:has(+ .zero)::after", ".rail:has(> :is(.run, .wait):not(:last-child))::before", ".rail i:is(.run, .wait) + i"],
  "the HUB's mark": [".s-working .mk .turn", ".s-waiting .mk .turn", ".s-working .mk .wv", ".s-working .mk .nd.on", ".s-working .mk .ans", ".s-working .mk:has(.ans) .cr", ".s-waiting .mk .cr", ".s-waiting .mk .nd.on", ".s-late .mk .cr", ".s-late .mk .ans"],
  "an answer, a level or a talk on its way": ["ol.todo li.busy::after", ".lv-dot", ".lv-note > i", "ol.todo .stub .links > button.qa-chip.wait::before", ".qa-now i"],
};
const MAY = new Set(Object.values(ENDLESS).flat());
// The timers that repeat in less than five seconds, by what they call.
const TIMERS = { beat: "the one clock of what moves, while something in the window does", clock: "the hub's time, in seconds, while it goes on and is seen" };
const PAGES = [...DASHBOARDS.flatMap(d => ["dashboard", "walkthrough", "doc"].map(n => d.replace("dashboard.html", `${n}.html`))), ...["closing", "start-page"].map(n => `canary/skills/hub/pages/${n}.html`)];

for (const file of PAGES) test(`${file}: no movement without end and no timer of less than five seconds beside those of the lists`, () => {
  const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8"), rules = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1]));
  const endless = rules.flatMap(r => [...r.body.matchAll(/animation:([^;]*)/g)].flatMap(m => m[1].split(/,(?![^(]*\))/)).filter(a => /var\(--ever\)|\binfinite\b/.test(a)).map(a => [r.selector.trim(), a.trim()]));
  assert.doesNotMatch(html, /iteration-count:[^;]*(?:infinite|--ever)|iterations: ?Infinity/, "nor in another way to write it");
  // The mascot's are on the clock too, and have a list of acts of their own (canary-hub-bot.test.cjs). The signs of the walkthrough's sections draw themselves for a minute, thirteen times, and then stand.
  assert.deepEqual(endless.filter(([s]) => !MAY.has(s) && !/^\.bot b(?:::\w+)?$/.test(s)), []);
  assert.deepEqual(endless.filter(([s, a]) => MAY.has(s) && !a.includes("var(--ever)")), [], "each ends with --ever, which the rest of the page sets to nothing");
  const named = Object.fromEntries([...html.matchAll(/\b([A-Z_]+_MS) = (\d+)/g)].map(m => [m[1], Number(m[2])]));
  const calls = html.split(/setInterval\(/).slice(1).map(rest => { let deep = 1, k = 0; while (deep) { const c = rest[k++]; deep += "({[".includes(c) ? 1 : ")}]".includes(c) ? -1 : 0; } const [, fn, ms] = rest.slice(0, k - 1).match(/^([^]*), ([\w.]+)$/); return [fn, Number(ms) || named[ms]]; });
  assert.ok(calls.length, "its reading of the files");
  assert.deepEqual(calls.filter(([fn, ms]) => !(ms >= 5000) && !Object.hasOwn(TIMERS, fn)), []);
});
