"use strict";
// Where the warnings of the dashboard stand, on both copies drawn from data (page.cjs) and in both locales: worker messages the hub has not handled
// on the HUB card and in the header, a sync that stopped or ended and a state.js that cannot be read as the first tickets of the to-do list, none as a
// box between the header and the list, and nothing on the empty to-do card that one of them contradicts. A closed run has none.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const { draw, noFolds, DASHBOARDS } = require("./page.cjs");

const NOW = Date.parse("2026-12-24T09:00:00Z"), ago = min => new Date(NOW - min * 60000).toISOString();
const LAG = (min, o = {}) => ({ hub: { count: 4, oldestAt: ago(min), items: { N1: { count: 4 } }, ...o } }), APP = { runtime: "claude-app" };
const Q1 = { id: "Q1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] };
const session = (state, o = {}) => ({ hubSession: { state, since: ago(5), say: "Reading", wakes: { count: 0, at: null }, ...o } });
// Every word the page says of these states, written out: a label that changes changes here.
const SAYS = {
  ko: { head: (n, a) => `HUB 미처리 메시지 ${n}건 · 가장 오래된 것 ${a}`, card: (n, a) => `아직 처리하지 않은 작업자 메시지 ${n}건 (N1) · 가장 오래된 것 ${a}`, read: "아직 처리하지 않은 작업자 메시지 4건 (N1)", min: m => `${m}분 전`, unread: /메시지 4건/g,
    sync: ["lost: 멈춤", "실시간 동기화가 35분 전에 멈췄습니다", "허브 대화에서 동기화를 다시 시작해 달라고 해 주세요. 그 전까지 작업자 활동과 CI는 멈춘 때의 값이고, 이 페이지에서는 답할 수 없습니다."],
    gone: ["lost: 멈춤", "실시간 동기화가 끝나 이 화면이 더 이상 갱신되지 않습니다", "허브 대화에서 동기화를 다시 시작해 달라고 하면, 허브가 이 페이지를 새 주소로 다시 엽니다. 여기 보이는 것은 마지막으로 읽은 값이고, 이 페이지에서는 답할 수 없습니다."],
    ended: { gone: ["HUB 세션이 닫혀 실시간 동기화가 끝났습니다", "이 화면은 더 이상 갱신되지 않고, 여기서 답할 수도 없습니다. 새 세션을 열어 허브를 다시 시작하면 허브가 동기화를 다시 시작하고 이어서 진행합니다."],
      silent: ["허브의 신호가 끊겨 실시간 동기화가 끝났습니다", "이 화면은 더 이상 갱신되지 않고, 여기서 답할 수도 없습니다. 허브 세션이 열려 있으면 그 대화에서 동기화를 다시 시작해 달라고 하고, 닫혔으면 새 세션을 열어 허브를 다시 시작해 주세요."] },
    open: ids => ` 아직 열려 있는 작업자: ${ids}. 저장하지 않은 작업이 있을 수 있으니 허브가 확인할 때까지 닫지 마세요.`, now: "방금",
    file: ["fail: 오류", "state.js를 읽지 못해 마지막으로 읽은 화면을 보여 줍니다", "허브가 파일을 고치는 중이면 곧 저절로 사라집니다. 계속 남아 있으면 허브 대화에서 state.js를 확인해 달라고 해 주세요. 그 전에는 이 페이지에서 답할 수 없습니다."],
    next: (id, kind, n) => [`${id} · ${kind} ↘`, String(n)], bar: n => `할 일 ${n}`, done: "동기화 종료(완료)", closed: "이 허브는 닫혔습니다. 화면은 더 이상 갱신되지 않으며, 아래는 마지막으로 읽은 값입니다.",
    goes: /허브가 (?:스스로|이어서) 진행/, calm: "지금은 편히 계셔도 됩니다", plain: ["지금 답하실 것은 없습니다", "결정이나 승인이 필요해지면 여기에 나타납니다."], limit: /한도가 풀리면 스스로 이어 갑니다/ },
  en: { head: (n, a) => `HUB: ${n} unhandled messages · oldest ${a}`, card: (n, a) => `${n} worker messages not handled yet (N1) · oldest ${a}`, read: "4 worker messages not handled yet (N1)", min: m => `${m} min ago`, unread: /4 (?:worker|unhandled) messages/g,
    sync: ["lost: Off", "Live sync stopped 35 min ago", "Ask the hub in its chat to start it again. Until then the worker activity and CI are as they were when it stopped, and this page takes no answer."],
    gone: ["lost: Off", "Live sync has ended, so this page no longer updates", "Ask the hub in its chat to start it again: the hub then opens this page at a new address. What you see is from the last reading, and this page takes no answer."],
    ended: { gone: ["The hub's session is closed, so live sync has ended", "This page no longer updates and takes no answer. Open a new session and start the hub again: it starts the sync again and goes on from here."],
      silent: ["There was no more sign of the hub, so live sync has ended", "This page no longer updates and takes no answer. If the hub's session is open, ask it there to start the sync again. If it is closed, open a new session and start the hub again."] },
    open: ids => ` Workers still open: ${ids}. They may hold work that is not saved, so do not close them before the hub has looked.`, now: "just now",
    file: ["fail: Error", "state.js cannot be read, so this is the last good screen", "If the hub is editing the file, this goes by itself. If it stays, ask the hub in its chat to check state.js. Until then this page takes no answer."],
    next: (id, kind, n) => [`${id} · ${kind} ↘`, String(n)], bar: n => `To do ${n}`, done: "Sync ended (done)", closed: "This hub is closed. The page no longer updates, and what it shows is from the last reading.",
    goes: /hub (?:carries on|is working on its own)/, calm: "Take it easy for now", plain: ["Nothing to answer right now", "A decision or an approval the hub needs from you shows here."], limit: /goes on by itself once it is lifted/ } };

const signs = html => html.replace(/<svg class="si si-[^>]*>(?:<title>([^<]*)<\/title>)?<use href="#ph-([a-z]+)".*?<\/svg>/g, (_, words, key) => `[${key}${words === undefined ? "" : ": " + words}]`);
const rows = html => ((signs(html).match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").split("</li>").slice(0, -1);
const next = html => (signs(html).match(/<a class="next" href="#requests"><span>(.*?)<\/span><b[^>]*>(\d+)<\/b>/) || []).slice(1), bar = html => (html.match(/<a class="todo" href="#requests">(.*?) ↘/) || [])[1];
const ids = html => rows(html).map(r => /<b>(.*?)<\/b>/.exec(r)[1]);
// The ticket, whole: nothing in it but what is wrong and what helps, so no option, no field and no button.
const ticket = (id, [kind, text, how]) => `<li class="tn-bad"><span class="stub"><b>${id}</b><small>[${kind}]</small></span><div class="request-body"><div class="q">${text}</div><div class="how">${how}</div></div>`;
const pill = html => [...html.matchAll(/<span class="pill watch"[^>]*>([^<]*)<\/span>/g)].map(m => m[1]), card = html => [...html.matchAll(/<div class="hb-(say(?: whole)?|woke)">(.*?)<\/div>/g)].map(m => m.slice(1));
const empty = html => (html.match(/<div class="rn-b"><b>(.*?)<\/b>(?:<p>(.*?)<\/p>)?/) || []).slice(1);
// Between the bar that stays on top and the first section stands at most the headline.
const noBox = (html, why) => {
  const lines = html.slice(0, html.indexOf('<section class="sec"')).split("\n"), from = lines.findIndex(l => l.startsWith('<div class="mini'));
  assert.ok(from > 0, why);
  assert.deepEqual(lines.slice(from + 1).filter(l => l.trim() && !/^<h1>[^<]*<\/h1>$/.test(l)), [], `${why}: something stands between the header and the to-do list`);
  assert.ok(!/class="ask[ "]/.test(html), `${why}: a box`);
};
// One test for each copy in each locale. page(state, live, o): the page to read again; live: null for no file, and NONE where the sync could read no session of the hub.
const NONE = { hubSession: null }, FILES = live => live && { at: ago(0), stateAt: ago(1), ...live };
const GONE = { fetch: url => url === "live.js" ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve({ ok: true, status: 202, json: async () => ({}) }) };
const each = (name, fn) => { for (const file of DASHBOARDS) for (const lang of ["ko", "en"]) test(`${file.startsWith("canary") ? "Canary" : "Stable"}, ${lang}: ${name}`, () => {
  const page = async (state, live, o) => {
    const p = await draw(file, { state: { lang, ...state }, live: FILES(live), now: NOW, ...o });
    return { ...p, html: () => noFolds(p.html()), read: async (s, l) => { p.set({ state: s && { lang, ...s }, live: FILES(l) }); await p.tick(); return noFolds(p.html()); } };
  };
  return fn(SAYS[lang], { page, show: async (...a) => (await page(...a)).html() });
}); };
const unread = (T, html) => (html.match(T.unread) || []).length;

each("with no reading of the hub's session, messages past the limit stand on the HUB card and in the header, with their number and the oldest one's age, and nowhere else", async (T, { show }) => {
  for (const [why, state] of [["Orca", {}], ["the Claude app", APP]]) for (const min of [3, 31]) {
    const html = await show(state, { ...NONE, ...LAG(min) }), at = `${why}, ${min} min`;
    noBox(html, at);
    assert.deepEqual(pill(html), [T.head(4, T.min(min)), T.head(4, T.min(min))], `${at}: the header, and the bar that stays on top`);
    assert.deepEqual(card(html), [["say whole", T.card(4, T.min(min))]], `${at}: the card, never cut`);
    assert.equal(unread(T, html), 3, `${at}: said once in each of the three places`);
    assert.deepEqual([rows(html), next(html)], [[], []], `${at}: no to-do, for there is nothing to answer`);
  }
  const under = await show({}, { ...NONE, ...LAG(2) });
  noBox(under, "2 min");
  assert.deepEqual([pill(under), card(under), unread(T, under)], [[], [], 0], "just under the limit nothing is said");
});

each("a live.js of an older sync, which has no HUB card, says it in the header alone", async (T, { show }) => {
  const html = await show({}, LAG(31));
  noBox(html, "older");
  assert.deepEqual([pill(html), html.includes('class="tk hb'), unread(T, html)], [[T.head(4, T.min(31)), T.head(4, T.min(31))], false, 2]);
  assert.equal(unread(T, await show({}, LAG(2))), 0);
});

each("with a reading of the hub's session the card names the messages as before, and the header keeps the hub's state", async (T, { show }) => {
  const html = await show({}, { ...session("waiting"), ...LAG(31) });
  noBox(html, "a reading");
  assert.deepEqual([card(html), pill(html), unread(T, html)], [[["say", "Reading"], ["woke", T.read]], [], 1]);
});

each("the empty to-do card promises nothing while messages lie past the limit, with and without a reading, and says what it said just under it", async (T, { show }) => {
  for (const [why, live] of [["no reading", NONE], ["an older live.js", {}], ["a hub that waits", session("waiting")], ["a hub that is late", session("late")], ["a hub in its turn", session("working")]]) {
    const over = await show({}, { ...live, ...LAG(3) });
    assert.deepEqual(empty(over), T.plain, `${why}: over`);
    assert.ok(!T.goes.test(over), `${why}: nothing on the page says that the hub goes on by itself`);
    if (why === "a hub that is late") continue; // late is no reading that the hub works on, whatever its messages
    const under = empty(await show({}, { ...live, ...LAG(2) }));
    assert.ok(under[0] === T.calm && T.goes.test(under[1]), `${why}: under, ${under}`);
  }
  // A turn that has said nothing yet handles the messages, as the card says; and a usage limit is a reason of its own: the card says that the hub waits for it, also where the page does not know its end, as here.
  assert.match(empty(await show({}, { ...session("working", { say: null }), ...LAG(31) }))[1], T.goes);
  const limit = empty(await show({}, { ...session("waiting", { cause: "limit" }), ...LAG(31) }));
  assert.ok(limit[0] === T.calm && T.limit.test(limit[1]), String(limit));
});

each("a sync that stopped is the first to-do once its last reading is stale, takes no answer, and goes with the next reading", async (T, { page, show }) => {
  const p = await page({ decisions: [Q1] }, { ...NONE, at: ago(1) });
  assert.deepEqual([ids(p.html()), next(p.html())[1], p.html().includes("data-ans=")], [["Q1"], "1", true], "fresh");
  const html = await p.read({ decisions: [Q1] }, { ...NONE, at: ago(35), ...LAG(60) });
  noBox(html, "stopped");
  assert.equal(rows(html)[0], ticket("SYNC", T.sync));
  assert.deepEqual([ids(html), next(html), bar(html)], [["SYNC", "Q1"], T.next("SYNC", T.sync[0].slice(6), 2), T.bar(2)], "counted, and named first in the header");
  assert.deepEqual([html.includes("data-ans="), unread(T, html)], [false, 0], "nothing takes an answer, and no age is worked out from an old reading");
  const back = await p.read({ decisions: [Q1] }, NONE);
  assert.deepEqual([ids(back), next(back)[1], bar(back), back.includes("data-ans=")], [["Q1"], "1", T.bar(1), true], "over");
  const alone = await show({}, { ...NONE, at: ago(2) });
  assert.deepEqual([ids(alone), next(alone)[1], empty(alone), T.goes.test(alone)], [["SYNC"], "1", [], false], "alone, there is no empty card and no promise");
  const none = await show({}, null);
  assert.deepEqual([rows(none), next(none)], [[], []], "a hub with no live.js at all has no sync that stopped");
  noBox(none, "no live.js");
});

each("a sync that ended under a Claude app page is the first to-do at once, and one that still answers is not", async (T, { page }) => {
  for (const [why, live] of [["with a last reading", { ...NONE, ...LAG(31) }], ["with none", null]]) {
    const p = await page(APP, live, GONE), html = await p.read(null, null);
    noBox(html, why);
    assert.deepEqual([rows(html), next(html), bar(html), unread(T, html)], [[ticket("SYNC", T.gone)], T.next("SYNC", T.gone[0].slice(6), 1), T.bar(1), 0], why);
    assert.deepEqual([rows(await p.read(APP, NONE)), next(p.html())], [[], []], `${why}: over`);
  }
  assert.deepEqual(ids(await (await page(APP, NONE)).read(null, null)), ["FILE"], "it answers, so only the file is missing");
});

// The sync of a hub that is gone for good ends by itself and leaves `ended` in live.js (#980): there is no chat to ask in, so the page says what helps instead.
each("a sync that ended with its hub is the first to-do at once: why, how to go on, and which workers are still open", async (T, { page }) => {
  const workers = [{ item: "N1", tone: "active" }, { item: "N2", tone: "support" }, { item: "N0", tone: "done" }], lanes = [{ name: "L", countsAsPr: true, items: ["N0", "N1", "N2"].map(id => ({ id, title: id, status: "active", phases: 1 })) }];
  for (const why of ["gone", "silent"]) for (const [min, when] of [[0, T.now], [35, T.min(35)]]) {
    const [text, how] = T.ended[why], ended = { at: ago(min), why }, says = more => ticket("SYNC", [T.sync[0], `${text} · ${when}`, how + more]), at = `${why}, ${min} min`;
    const p = await page({ decisions: [Q1], workers, lanes }, { ...NONE, at: ago(min), ended, discovered: { N9: { path: "/w/n9" }, N1: {} } }), html = p.html();
    noBox(html, at);
    assert.equal(rows(html)[0], says(T.open('<a href="#i-N1">N1</a>, <a href="#i-N2">N2</a>, N9')), at);
    assert.deepEqual([ids(html), html.includes("data-ans=")], [["SYNC", "Q1"], false], `${at}: no answer is taken, also right after the end`);
    const back = await p.read({ decisions: [Q1], workers, lanes }, NONE);
    assert.deepEqual([ids(back), back.includes("data-ans=")], [["Q1"], true], `${at}: over once the sync runs again`);
    assert.equal(rows((await page({ workers: [] }, { ...NONE, at: ago(min), ended })).html())[0], says(""), `${at}: with no worker open`);
    const app = await page(APP, { ...NONE, at: ago(min), ended }, GONE);
    assert.equal(rows(await app.read(null, null))[0], says(""), `${at}: on the Claude app, after its server went too`);
    assert.deepEqual(ids((await page({ closed: true }, { ...NONE, at: ago(min), ended })).html()), [], `${at}: a closed run`);
  }
});

each("a state.js that cannot be read is the first to-do, takes no answer, and goes once the file is whole again", async (T, { page }) => {
  const p = await page({ decisions: [Q1] }, NONE), html = await p.read(null, NONE);
  noBox(html, "broken");
  assert.equal(rows(html)[0], ticket("FILE", T.file));
  assert.deepEqual([ids(html), next(html), bar(html), html.includes("data-ans=")], [["FILE", "Q1"], T.next("FILE", T.file[0].slice(6), 2), T.bar(2), false]);
  const whole = await p.read({ decisions: [Q1] }, NONE);
  assert.deepEqual([ids(whole), next(whole)[1], whole.includes("data-ans=")], [["Q1"], "1", true], "whole again");
});

each("two states at once are two tickets, and the one the other waits for stands first: the hub's session, then state.js, then the sync", async (T, { page }) => {
  const both = async live => { const p = await page({}, NONE), html = await p.read(null, live); noBox(html, JSON.stringify(live)); return [ids(html), next(html)[1], bar(html)]; };
  assert.deepEqual(await both({ ...NONE, at: ago(35) }), [["FILE", "SYNC"], "2", T.bar(2)]);
  assert.deepEqual(await both(session("waiting", { cause: "prompt" })), [["HUB", "FILE"], "2", T.bar(2)]);
  assert.deepEqual(await both(session("stalled")), [["HUB", "FILE"], "2", T.bar(2)]);
  const p = await page({}, NONE), html = await p.read(null, { ...NONE, ...LAG(31) });
  assert.deepEqual([ids(html), unread(T, html)], [["FILE"], 3], "messages beside it stay on the card and in the header");
});

each("what the hub asks for with no row of its own becomes a row under the ticket", async (T, { show }) => {
  const html = await show({ ask: "Approve N1 first" }, { ...NONE, at: ago(35) });
  assert.deepEqual([rows(html).length, rows(html)[1].includes('<div class="q">Approve N1 first</div>'), next(html)[1]], [2, true, "2"]);
});

each("a closed run has no warning, whatever its last files say, and its header says that it is closed", async (T, { page }) => {
  const shut = { closed: true }, says = new RegExp(`<span class="sync" title="${T.closed}"><svg.*?</svg><b class="">${T.done.replace(/[()]/g, "\\$&")}</b>`, "gs");
  for (const [why, state, live, o, then] of [["an old reading", shut, { ...NONE, at: ago(35), ...LAG(60) }], ["messages", shut, { ...NONE, ...LAG(31) }], ["a state.js that is gone", shut, NONE, {}, [null, null]],
    ["the Claude app's server gone", { ...shut, ...APP }, { ...NONE, ...LAG(31) }, GONE, [null, null]]]) {
    const p = await page(state, live, o), html = then ? await p.read(...then) : p.html();
    noBox(html, why);
    assert.deepEqual([rows(html), next(html), bar(html), pill(html), unread(T, html)], [[], [], undefined, [], 0], why);
    assert.equal([...html.matchAll(says)].length, 2, `${why}: in the header and in the bar`);
  }
});

test("the style of the box is gone from both copies", () => {
  for (const file of DASHBOARDS) assert.ok(!fs.readFileSync(path.join(__dirname, "..", file), "utf8").includes("warnbar"), file);
});
