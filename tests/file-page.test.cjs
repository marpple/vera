"use strict";
// The dashboard of a Claude app hub that is opened as a file: the sync takes a request of such a hub only from its own address, so the page sends none and
// offers nothing that would, and one line over the to-dos says why and where to answer. On the sync's address, and for an Orca hub, whose pages are files,
// everything is offered as before. The walkthrough of such a hub asks the sync nothing either. Both copies, drawn from data (page.cjs), in both locales, with the sync alive.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { draw, controls, noFolds, ASKS, DASHBOARDS } = require("./page.cjs");

const LINE = { en: "This page was opened as a file, so nothing is sent from here. Open it by the hub's link, or say it in the hub chat.", ko: "파일로 연 페이지여서 여기서는 아무것도 보내지 않습니다. 허브가 알려 준 주소로 열거나 허브 대화에서 말해 주세요." };
const CHAT = { en: "This page cannot send the request now. Ask the hub in its chat to update.", ko: "지금은 이 페이지에서 요청을 보낼 수 없습니다. 허브 대화에서 업데이트를 요청해 주세요." };
const OFF = { en: "While the live sync runs, the level changes here. For now, say so in the hub chat.", ko: "실시간 동기화가 켜져 있으면 여기서 수준을 바꿀 수 있습니다. 지금은 허브 채팅에서 말하세요." }; // the level's table while no sync runs
const CUT = { id: "CUT-1", by: "hub", status: "answered", verdict: "keep", count: 17, limit: 20, text: "Record", answer: "Stays here", items: [] };
const K2 = { id: "K2", status: "open", text: "And this one?", options: ["This", "That"], recommend: "This" }; // with K1, two suggestions to send at once
const STATE = { ...ASKS.state, decisions: [...ASKS.state.decisions, K2, CUT] }, LIVE = { ...ASKS.live, answers: [], update: { version: "9.9.9" } };
// Counted on the page as it was before it looked at how it was opened.
const ALL = { todo: 35, bulk: 1, seen: 1, level: 4, update: 1, session: 3 }, PROMPT = 4; // PROMPT: a worker's permission prompt, which an Orca hub's page answers
const APP = { runtime: "claude-app", workers: [{ ...ASKS.state.workers[0], session: "local_00000000-0000-4000-a000-000000000001" }] }, FILE = { protocol: "file:" }, HTTP = { protocol: "http:" };

// What the page offers that sends a request, by the place it stands in, and the line's places: over the to-dos and in the level's table.
async function offers(file, state, how) {
  const mark = { innerHTML: "", contains: () => false };
  const p = await draw(file, { state: { ...STATE, ...state }, live: LIVE, now: ASKS.clock, parts: { "vera-update": mark }, ...how });
  p.run("lvOpen = upOpen = true; upHtml = ''; drawUpdate()");
  const html = noFolds(p.html()), level = p.run("levelHtml()"), n = (text, re) => (text.match(re) || []).length, line = LINE[state.lang];
  return { p, html, level, note: mark.innerHTML, says: [html.includes(`<p class="as-file">${line}</p><ol class="todo">`), level.includes(`<span class="lv-foot">${line}</span>`)],
    has: { todo: controls(html).filter(x => !/^<summary| disabled/.test(x)).length, bulk: n(html, /data-bk="/g), seen: n(html, /data-seen="/g), level: n(level, /data-lv-sel="|data-lv="apply"/g), update: n(mark.innerHTML, /data-up="go"/g), session: n(html, /data-focus="|href="claude:/g) } };
}

for (const file of DASHBOARDS) for (const lang of ["en", "ko"]) {
  const name = `${file.startsWith("canary") ? "Canary" : "Stable"}, ${lang}`, NONE = { todo: 0, bulk: 0, seen: 0, level: 0, update: 0, session: ALL.session }; // a session of the app is a link, which asks the sync nothing

  test(`${name}: a Claude app hub's page opened as a file offers nothing that sends, and says where to answer`, async () => {
    const { p, has, says, note } = await offers(file, { ...APP, lang }, FILE);
    assert.deepEqual(has, NONE);
    assert.deepEqual(says, [true, true], "over the to-dos, and in the level's table");
    assert.ok(note.includes(CHAT[lang]), "the update's note keeps its own words");
    assert.deepEqual(p.posts, []);
  });

  for (const [why, state, how] of [["a Claude app hub's page on the sync's address", APP, HTTP], ["an Orca hub's page, which is a file", {}, FILE]]) test(`${name}: ${why} offers everything, and has no such line`, async () => {
    const { has, says } = await offers(file, { ...state, lang }, how);
    assert.deepEqual(has, { ...ALL, todo: ALL.todo + (state.runtime ? 0 : PROMPT) });
    assert.deepEqual(says, [false, false]);
  });

  test(`${name}: with nothing to answer, only a page the sync takes requests from asks for new stories, and a closed hub's file says nothing of answers`, async () => {
    const asked = async how => (await draw(file, { state: { ...APP, lang, workers: [] }, live: { reading: true }, ...how })).posts.map(x => x.url);
    assert.deepEqual([await asked(FILE), await asked(HTTP)], [[], ["http://127.0.0.1:4321/reading"]]);
    assert.deepEqual((await offers(file, { ...APP, lang, closed: true }, FILE)).says, [false, false]);
  });

  // The address the line names is the sync's own: once the sync stopped, only the page's words for that hold.
  for (const [why, live] of [["stopped an hour ago", { ...LIVE, at: "2026-12-30T09:01:00.000Z" }], ["left no live.js", null]]) test(`${name}: a Claude app hub's file whose sync ${why} names no link, and keeps the words for a sync that is off`, async () => {
    const { has, says, html, level } = await offers(file, { ...APP, lang }, { ...FILE, live });
    assert.deepEqual([has, says, html.includes('class="as-file"')], [NONE, [false, false], false]);
    assert.ok(level.includes(`<span class="lv-foot">${OFF[lang]}</span>`));
  });

  test(`${name}: an answer that is out stays on its ticket and its record on a Claude app hub's file, without the controls`, async () => {
    const live = { ...LIVE, answers: [{ id: "a", at: Date.parse(ASKS.clock), kind: "decision", ref: "K1", option: "That" }, { id: "b", at: Date.parse(ASKS.clock), kind: "seen", ref: "CUT-1" }] };
    const out = html => [/<div class="sent" role="status"[^>]*>[^<]*<\/div>/g, /<div class="ds" role="status">[^<]*<\/div>/g].map(re => html.match(re) || []);
    const [asFile, served] = [await offers(file, { ...APP, lang }, { ...FILE, live }), await offers(file, { ...APP, lang }, { ...HTTP, live })];
    assert.deepEqual(out(served.html).map(x => x.length), [1, 1]);
    assert.deepEqual([out(asFile.html), asFile.has], [out(served.html), NONE]);
  });

  test(`${name}: with no to-do, the line stands over the empty card of a Claude app hub's file, where a record lost its button`, async () => {
    const idle = { ...APP, lang, needs: [], decisions: [CUT], workers: [], lanes: [] }, html = async how => (await draw(file, { state: idle, live: { ...LIVE, workers: {} }, ...how })).html();
    const over = `<p class="as-file">${LINE[lang]}</p><div class="rn">`, seen = /data-seen="/, [f, h] = [await html(FILE), await html(HTTP)];
    assert.deepEqual([f.includes(over), seen.test(f), h.includes('class="as-file"'), seen.test(h)], [true, false, false, true]);
  });

  // The walkthrough page draws its bar only from what the sync answers to its first request, and asks again at each reading.
  for (const [why, state, how, asks] of [["a Claude app hub's walkthrough opened as a file asks the sync nothing, and has no bar of answers", APP, FILE, 0], ["a Claude app hub's walkthrough on the sync's address asks at each reading, and has its bar", APP, HTTP, 2], ["an Orca hub's walkthrough, which is a file, asks at each reading, and has its bar", {}, FILE, 2]]) test(`${name}: ${why}`, async () => {
    const dock = { innerHTML: "", querySelector: () => null }, walk = { item: "N1", round: 1, head: "abc1234", qa: [], review: [] };
    const p = await draw(file.replace("dashboard", "walkthrough"), { state: { ...STATE, ...state, lang }, live: LIVE, search: "?w=N1-w1", parts: { reviewDock: dock, composer: { open: false } }, more: { "walkthroughs/N1-w1.js": ["HUB_WALK", walk] },
      fetch: () => ({ ok: !!asks, status: asks ? 200 : 403, json: async () => asks ? { level: "low", ready: true, mail: [] } : {} }), ...how });
    await p.tick();
    assert.deepEqual(p.posts.map(x => [x.url, x.body.action]), Array(asks).fill(["http://127.0.0.1:4321/walk", "read"]));
    assert.equal((dock.innerHTML.match(/data-review="/g) || []).length, asks ? 3 : 0);
    assert.equal(dock.hidden, !asks);
  });
}
