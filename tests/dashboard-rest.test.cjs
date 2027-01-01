"use strict";
// When a reading of the files has the dashboard drawn anew, in both copies drawn from data (page.cjs).
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { draw, item, DASHBOARDS } = require("./page.cjs");

const NOW = "2026-12-30T10:00:00.000Z";
const STATE = { lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active", 2), item("N2", "todo", 0)] }], log: ["10:00 · Started"], workers: [{ item: "N1", worktree: "w1", path: "/w/1", state: "", tone: "active" }] };
const LIVE = { hubSession: { state: "waiting", since: NOW, say: "" }, workers: { N1: { state: "working", at: NOW, say: "Reads the code" } } };
const open = (file, { state, live, ...o } = {}) => draw(file, { now: NOW, state: { ...STATE, ...state }, live: { ...LIVE, ...live }, ...o });
const wait = async (p, s) => { for (let k = 0; k < s; k += 5) await p.tick(5000); };
// Counts what the page does from here on: each time it is written anew, and each time its ids are measured.
const count = p => { const n = { drawn: 0, fits: 0 }; let html = p.app.innerHTML; Object.defineProperty(p.app, "innerHTML", { get: () => html, set: v => { n.drawn++; html = v; } }); p.ctx.fit = () => n.fits++; p.run("{ const was = fitIds; fitIds = () => { fit(); was(); }; }"); return n; };

for (const file of DASHBOARDS) {
  test(`${file}: a reading that changes nothing draws nothing and measures no id, and an age is drawn once a minute`, async () => {
    const p = await open(file, { live: { hubSession: undefined, workers: {}, stateAt: null } }), n = count(p);
    await wait(p, 120);
    assert.deepEqual(n, { drawn: 0, fits: 0 }, "the sync wrote its time and nothing else");
    p.set({ live: { hubSession: { state: "waiting", since: NOW, say: "" }, workers: {}, stateAt: null } }); await p.tick();
    assert.deepEqual(n, { drawn: 1, fits: 1 }, "a change is drawn once");
    await wait(p, 180);
    assert.ok(n.drawn >= 3 && n.drawn <= 5, `an age is drawn once a minute: ${n.drawn}`);
  });

  test(`${file}: a button that could not open its session is drawn anew by a reading that changes nothing`, async () => {
    const p = await open(file, { live: { hubSession: undefined, workers: {}, stateAt: null }, fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) }), n = count(p);
    for (const [sel, dataset] of [["button[data-focus]", { focus: "N1" }], ["button[data-hub]", {}]]) {
      const b = { dataset, setAttribute() {}, textContent: "N1" }, was = n.drawn;
      p.press({ [sel]: b }); await p.settle(); assert.ok(b.dataset.fail && b.disabled);
      await wait(p, 35); assert.equal(n.drawn, was + 1, sel);
    }
  });
}
