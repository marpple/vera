"use strict";
// When the dashboard moves and when it rests, in both copies drawn from data (page.cjs): the page of a closed hub has no movement without end, an open one
// comes to rest about a minute after the last input or the last change of what it shows, and moves again with the next one. Whether a movement of the sheets
// has an end is read from their text; how the marks stop and start was looked at in a browser, frame by frame. The mascot's rest is in canary-hub-bot.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, item, DASHBOARDS } = require("./page.cjs");

const NOW = "2026-12-30T10:00:00.000Z", INPUTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll", "focus"];
const STATE = { lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active", 2), item("N2", "todo", 0)] }], log: ["10:00 · Started"], workers: [{ item: "N1", worktree: "w1", path: "/w/1", state: "", tone: "active" }] };
const LIVE = { hubSession: { state: "waiting", since: NOW, say: "" }, workers: { N1: { state: "working", at: NOW, say: "Reads the code" } } };
const open = (file, { state, live, ...o } = {}) => draw(file, { now: NOW, state: { ...STATE, ...state }, live: { ...LIVE, ...live }, ...o });
const rests = p => Object.hasOwn(p.ctx.document.documentElement.dataset, "rest");
const wait = async (p, s) => { for (let k = 0; k < s; k += 5) await p.tick(5000); };
// Counts what the page does from here on: each time it is written anew, and each time its ids are measured.
const count = p => { const n = { drawn: 0, fits: 0 }; let html = p.app.innerHTML; Object.defineProperty(p.app, "innerHTML", { get: () => html, set: v => { n.drawn++; html = v; } }); p.ctx.fit = () => n.fits++; p.run("{ const was = fitIds; fitIds = () => { fit(); was(); }; }"); return n; };

for (const file of DASHBOARDS) {
  const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8"), rules = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1]));

  test(`${file}: every movement without end hangs on one switch, which a page at rest and a closed hub turn off`, async () => {
    const off = rules.filter(r => /--ever:/.test(r.body)).map(r => [r.selector, r.body.match(/--ever: \w+/)[0]]);
    assert.deepEqual(off, [[":root", "--ever: infinite"], [":root[data-rest]", "--ever: 0"]]);
    // The mascot's parts have a rest of their own: it ends its act first.
    assert.deepEqual([...new Set(rules.filter(r => /infinite/.test(r.body.replace("--ever: infinite", ""))).map(r => r.selector))], [".bot b", ".bot b::before", ".bot b::after"]);
    assert.ok(rules.filter(r => /animation:[^;]*var\(--ever\)/.test(r.body)).length > 20, "the marks of what works or waits move");
    const p = await open(file, { state: { closed: true } });
    assert.ok(rests(p), "closed: from its first drawing on");
    for (const type of INPUTS) p.tell(type);
    assert.ok(rests(p), "and through every input");
    const q = await open(file);
    assert.ok(!rests(q)); q.set({ state: { ...STATE, closed: true } }); await q.tick();
    assert.ok(rests(q), "also a page that was open at the close");
  });

  test(`${file}: the page rests a minute after the last input or change, and not before; time that passes is no change`, async () => {
    const p = await open(file);
    // What a timer of the page turns by itself is none either: the lists of the card without a to-do, and the title in the folded line; nor is the bar that a scroll brought.
    for (let s = 5; s < 60; s += 5) { await p.tick(); p.run(`boardAt = ["under", "next"][${s} % 2]; readPeek++; BAR = ${s > 30}`); assert.ok(!rests(p), `${s} s`); }
    await p.tick(); await p.tick();
    assert.ok(rests(p), "the sync wrote its time at each reading, and the ages went on");
    await wait(p, 4000);
    assert.ok(rests(p), "from minutes to hours");
    assert.match(p.html(), /1 h \d+ min ago|<b>1<\/b> h/, "while the ages on the page still go on");
  });

  // A hub that works says for how long from the first full minute on: an age that comes is none more than one that goes on.
  test(`${file}: an age that was not shown before is no change either, for a hub at work`, async () => {
    const p = await open(file, { live: { hubSession: { state: "working", since: NOW, say: "" } } }), had = /class="hb-time"/.test(p.html());
    for (let s = 0; s < 60; s += 5) await p.tick();
    await p.tick();
    assert.deepEqual([had, /class="hb-time"/.test(p.html()), rests(p)], [false, true, true]);
  });

  for (const lang of ["ko", "en"]) test(`${file}: an age in any of the page's words is no change (${lang})`, async () => {
    const p = await open(file, { state: { lang } }), same = (a, b) => assert.equal(p.run(`steadyHtml(${JSON.stringify(a)})`), p.run(`steadyHtml(${JSON.stringify(b)})`), `${a} | ${b}`), R = `READ.${lang}`;
    assert.equal(p.run("typeof steadyHtml"), "function", "the page tells an age from a change");
    for (const [a, b] of [["T.justNow", "T.minAgo(1)"], ["T.minAgo(59)", "T.hAgo(1, 0)"], ["T.waitMin(4)", "T.waitMin(5)"], ["T.syncLost(4)", "T.syncLost(5)"], ["T.hubCard.lasts(0, 59)", "T.hubCard.lasts(1, 0)"], ["T.justNow", "T.hubCard.lasts(0, 1)"], [`${R}.hours(23)`, `${R}.days(1)`]]) same(p.run(a), p.run(b));
    assert.notEqual(p.run("steadyHtml('CI 3/7')"), p.run("steadyHtml('CI 4/7')"), "a count is one");
  });

  test(`${file}: each input wakes it at once, and it rests again a minute later`, async () => {
    const p = await open(file);
    for (const type of INPUTS) { await wait(p, 65); assert.ok(rests(p), `before ${type}`); p.tell(type); assert.ok(!rests(p), type); }
    await wait(p, 55); assert.ok(!rests(p)); await wait(p, 10); assert.ok(rests(p));
    p.tell("pointermove");
    assert.ok(rests(p), "a pointer that did not move: the browser tells of it when the page moves under it");
    p.tell("visibilitychange"); assert.ok(!rests(p), "the tab is shown again");
  });

  test(`${file}: a change of what it shows wakes it, in the state, from a worker and in the update's notice`, async () => {
    const p = await open(file);
    for (const [what, o] of [["a new to-do", { state: { ...STATE, needs: [{ text: "Add the secret" }] } }], ["a worker's words", { live: { ...LIVE, workers: { N1: { state: "working", at: NOW, say: "Writes the test" } } } }], ["the hub's own state", { live: { ...LIVE, hubSession: { state: "working", since: NOW, say: "" } } }]]) {
      await wait(p, 65); assert.ok(rests(p), `before ${what}`);
      p.set(o); await p.tick(); assert.ok(!rests(p), what);
    }
    assert.match(html, /upHtml = html;\n  stir\(\);/);
  });

  test(`${file}: a reading that changes nothing draws nothing and measures no id, and one that moves an age wakes nothing`, async () => {
    const p = await open(file, { live: { hubSession: undefined, workers: {}, stateAt: null } }), n = count(p);
    await wait(p, 120);
    assert.deepEqual(n, { drawn: 0, fits: 0 }, "the sync wrote its time and nothing else");
    p.set({ live: { hubSession: { state: "waiting", since: NOW, say: "" }, workers: {}, stateAt: null } }); await p.tick();
    assert.deepEqual(n, { drawn: 1, fits: 1 }, "a change is drawn once");
    await wait(p, 180);
    assert.ok(n.drawn >= 3 && n.drawn <= 5 && rests(p), `an age is drawn once a minute, at rest: ${n.drawn}`);
  });

  test(`${file}: a button that could not open its session is drawn anew by a reading that changes nothing`, async () => {
    const p = await open(file, { live: { hubSession: undefined, workers: {}, stateAt: null }, fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) }), n = count(p);
    for (const [sel, dataset] of [["button[data-focus]", { focus: "N1" }], ["button[data-hub]", {}]]) {
      const b = { dataset, setAttribute() {}, textContent: "N1" }, was = n.drawn;
      p.press({ [sel]: b }); await p.settle(); assert.ok(b.dataset.fail && b.disabled);
      await wait(p, 35); assert.equal(n.drawn, was + 1, sel);
    }
  });

  test(`${file}: what is planned, on hold or idle stands still, and so do the icons of the sections; what works or waits for the developer moves`, async () => {
    const p = await open(file), still = key => / si-still"/.test(p.run(`stIcon("${key}")`));
    assert.deepEqual(p.run("Object.keys(ST_MOVE).join()").split(",").filter(still), ["todo", "idle", "hold", "ready", "merged"]);
    assert.deepEqual(rules.filter(r => /\.rail-h|\.i-/.test(r.selector) && /animation:(?! none)/.test(r.body) && !/\.boot/.test(r.selector)).map(r => r.selector), []);
  });
}
