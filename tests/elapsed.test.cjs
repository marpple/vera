"use strict";
// The elapsed time in the dashboard's header and in the bar that stays: it runs each second while the hub is open, and stands still at the
// close, at what the work took, on a page left open and on one opened later. The time of the close is what the data holds already: `stateAt` of
// `live.js`, the time of the hub's last edit of `state.js`, and, where the sync wrote nothing after that edit or not yet, `updatedAt` of `state.js`
// and the page's own last look at an open hub.
// The page is drawn from data (`page.cjs`), in both copies: skills/hub/templates/dashboard.html and canary/skills/hub/templates/dashboard.html.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { draw, DASHBOARDS } = require("./page.cjs");

const two = n => String(n).padStart(2, "0");
// A time of the day the run was on, in the clock of this machine, as the hub types it (`updatedAt`) and as the sync reads it.
const at = (h, m, s = 0) => new Date(2026, 11, 30, h, m, s), typed = d => `2026-12-30 ${two(d.getHours())}:${two(d.getMinutes())}`;

// The page at `now`, with an element for each place the time stands in; what they show, now and `ms` later.
async function clockOf(file, { state = {}, live = {}, now }) {
  const p = await draw(file, { state, live: { startedAt: at(9, 0).toISOString(), ...live }, now }), places = [{ textContent: "" }, { textContent: "" }];
  p.app.querySelectorAll = q => q === ".since b" ? places : [];
  const shown = () => { assert.equal(places[0].textContent, places[1].textContent); return places[0].textContent; };
  return { p, after: async ms => { await p.tick(ms); return shown(); } };
}

for (const file of DASHBOARDS) for (const lang of ["en", "ko"]) {
  test(`${file}, ${lang}: the elapsed time runs while the hub is open, and stands still at the close`, async () => {
    // Open: each second is counted, however long ago the hub wrote.
    const live = { startedAt: at(9, 0).toISOString(), stateAt: at(9, 30, 12).toISOString() };
    const open = await clockOf(file, { state: { lang, updatedAt: typed(at(9, 30)) }, live, now: at(9, 42, 33) });
    assert.deepEqual([await open.after(1000), await open.after(1000)], ["00:42:34", "00:42:35"]);

    // The hub closes while the page is open, two seconds after the page's last look. The page finds it closed before the sync, which looks each
    // 15 seconds, read that edit: the time stands at that look, no more than those seconds short, and not at the minute the hub typed.
    await open.p.tick(5000); // 09:42:40, and the hub is open
    const end = at(9, 42, 42), closed = { lang, closed: true, updatedAt: typed(end) };
    open.p.set({ state: closed });
    await open.p.tick(5000);
    assert.deepEqual([await open.after(1000), await open.after(1000)], ["00:42:40", "00:42:40"]);
    // The sync wrote for the last time: the time is the close's, to the second, and stays.
    open.p.set({ live: { ...live, stateAt: end.toISOString() } });
    await open.p.tick(5000);
    assert.deepEqual([await open.after(1000), await open.after(60000)], ["00:42:42", "00:42:42"]);

    // A page opened the next day says the same. No second of a closed hub is counted: its readings write the time.
    const later = await clockOf(file, { state: closed, live: { stateAt: end.toISOString() }, now: new Date(+end + 86400000) });
    assert.equal(await later.after(5000), "00:42:42");
  });

  test(`${file}, ${lang}: the close is timed by state.js where the sync wrote nothing after it, and never lies ahead`, async () => {
    const now = at(11, 0), end = at(9, 42, 12), of = async (updatedAt, stateAt) => (await clockOf(file, { state: { lang, closed: true, updatedAt }, live: { stateAt }, now })).after(5000);
    // A sync that ended before the close read an older edit: the hub's own time of the close counts, to the minute.
    assert.equal(await of(typed(end), at(9, 10).toISOString()), "00:42:00");
    assert.equal(await of(typed(end), undefined), "00:42:00");
    // A state.js whose time cannot be read leaves the sync's.
    assert.equal(await of("", end.toISOString()), "00:42:12");
    // A typed time ahead of the clock is no time of a close that was. With no other, the time runs on, as nothing says when it ended.
    assert.equal(await of(typed(at(15, 0)), end.toISOString()), "00:42:12");
    assert.equal(await of(typed(at(15, 0)), undefined), "02:00:05");
  });

  test(`${file}, ${lang}: the time stops at the close also while a text is being typed, which holds the page's redraw`, async () => {
    const live = { startedAt: at(9, 0).toISOString(), stateAt: at(9, 30, 12).toISOString() }, end = at(9, 42, 42);
    const h = await clockOf(file, { state: { lang, updatedAt: typed(at(9, 30)) }, live, now: at(9, 42, 33) }), before = h.p.html();
    h.p.run('lastInput = Date.now(); document.activeElement = { matches: q => q === "form.say textarea" };');
    h.p.set({ state: { lang, closed: true, updatedAt: typed(end) }, live: { ...live, stateAt: end.toISOString() } });
    await h.p.tick(5000);
    await h.p.tick(5000);
    assert.equal(h.p.html(), before, "not drawn again: the text would be lost");
    assert.deepEqual([await h.after(1000), await h.after(1000)], ["00:42:42", "00:42:42"]);
  });
}
