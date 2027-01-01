"use strict";
// What the dashboard says of the hub and its workers is true when it is read, in both copies drawn from data (page.cjs) and in both locales: no promise for
// a hub that is late or without a live.js, why a worker at rest stopped and until when its limit holds, what was last read as last read, a number
// that stays with its to-do, that a closed page is not renewed, and which words of a to-do are a change.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, item, cssRules, viewsOf, DASHBOARDS } = require("./page.cjs");

const NOW = Date.parse("2026-12-30T10:00:00Z"), ago = m => new Date(NOW - m * 60000).toISOString(), ROOT = path.join(__dirname, "..");
const two = n => String(n).padStart(2, "0"), hm = ms => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const WORDS = {
  ko: { goes: /허브가 (?:스스로|이어서) 진행/, plain: ["지금 답하실 것은 없습니다", "결정이나 승인이 필요해지면 여기에 나타납니다."], calm: "지금은 편히 계셔도 됩니다", error: "오류로 멈췄습니다", limit: "사용 한도로 멈췄습니다", until: at => ` · 풀리는 시각 ${at}`, day: d => `${d.getMonth() + 1}월 ${d.getDate()}일 `, last: x => `마지막으로 읽은 상태: ${x}`, min: m => `${m}분 전`,
    closed: "이 허브는 닫혔습니다. 화면은 더 이상 갱신되지 않으며, 아래는 마지막으로 읽은 값입니다.", prompt: "HUB가 자기 세션의 권한 요청 앞에서 기다립니다 · 14분째", ask: d => `${d}일 보관할까요?` },
  en: { goes: /hub (?:carries on|is working on its own)/, plain: ["Nothing to answer right now", "A decision or an approval the hub needs from you shows here."], calm: "Take it easy for now", error: "Stopped by an error", limit: "Stopped by a usage limit", until: at => ` · limit until ${at}`, day: d => `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, `, last: x => `At the last reading: ${x}`, min: m => `${m} min ago`,
    closed: "This hub is closed. The page no longer updates, and what it shows is from the last reading.", prompt: "The hub waits at a permission prompt in its own session · for 14 min", ask: d => `Keep it ${d} d?` } };
const text = html => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const empty = html => (html.match(/<div class="rn-b"><b>(.*?)<\/b>(?:<p>(.*?)<\/p>)?/) || []).slice(1);
const row = html => (html.match(/<span class="wn-say">([^<]*)<\/span><\/div><span class="wn-age">([^<]*)</) || []).slice(1), card = html => (html.match(/<div class="now">[^]*?<div>([^<]*)<\/div><div class="age">([^<]*)</) || []).slice(1);
const stubs = html => [...html.matchAll(/<(?:span|button)[^>]* ?class="stub[^>]*><b>(.*?)<\/b>/g)].map(m => m[1]);
const lanes = (...items) => [{ name: "Lane", countsAsPr: true, items }], session = (state, o) => ({ hubSession: { state, since: ago(20), say: "", wakes: { count: 1, at: ago(6) }, ...o } });
const worker = (tone = "active") => [{ item: "N1", worktree: "w1", path: "/w/1", state: "", tone }], ended = (stop, o) => ({ workers: { N1: { state: "done", at: ago(12), say: "x", stop, ...o } } });

for (const file of DASHBOARDS) for (const lang of ["ko", "en"]) {
  const W = WORDS[lang], name = `${file.startsWith("canary") ? "Canary" : "Stable"}, ${lang}`;
  const page = (state, live, o) => draw(file, { now: NOW, state: { lang, ...state }, live, ...o }), show = async (...a) => (await page(...a)).html();

  test(`${name}: the empty to-do card promises nothing of a hub that is late or that has no live.js`, async () => {
    for (const [why, live] of [["late", session("late")], ["no live.js", null]]) {
      const html = await show({}, live);
      assert.deepEqual(empty(html), W.plain, why);
      assert.doesNotMatch(html, W.goes, why);
    }
    const merged = { lanes: lanes(item("N1", "merged", 8, { pr: 1 })) };
    assert.equal(empty(await show(merged, session("late")))[0], W.plain[0], "a close that is overdue");
    for (const live of [session("working"), session("waiting")]) assert.match(empty(await show({}, live))[1], W.goes, "a hub that goes on");
    assert.equal(empty(await show(merged, session("waiting")))[0], W.calm);
  });

  test(`${name}: a worker at rest after its pull request opened is said to have stopped, and since when, as on its card`, async () => {
    const pr = { lanes: lanes(item("N1", "pr", 6, { pr: 7 })), workers: worker("idle") };
    for (const stop of ["error", "limit"]) { const html = await show(pr, ended(stop)); assert.deepEqual([row(html), card(html)], [[W[stop], W.min(12)], [W[stop], W.min(12)]], stop); }
    const well = row(await show(pr, ended(undefined)));
    assert.ok(well[0] && !well[0].includes(W.error) && well[1] === "", `one that ended well: ${well}`);
    assert.ok(!row(await show({ ...pr, lanes: lanes(item("N1", "merged", 8, { pr: 7 })) }, ended("error")))[0].includes(W.error), "a merged item needs its worker no more");
  });

  test(`${name}: a usage limit is shown with its end where the page knows it, and without one where it does not`, async () => {
    const at = async (until, stop = "limit") => { const html = await show({ workers: worker() }, ended(stop, { until })); assert.equal(row(html)[0], card(html)[0]); return row(html)[0]; };
    const soon = NOW + 5 * 60000, far = NOW + 4 * 86400000;
    assert.equal(await at(new Date(soon).toISOString()), W.limit + W.until((new Date(soon).toDateString() === new Date(NOW).toDateString() ? "" : W.day(new Date(soon))) + hm(soon)));
    assert.equal(await at(new Date(far).toISOString()), W.limit + W.until(W.day(new Date(far)) + hm(far)), "on another day");
    for (const until of [undefined, null, "", "soon"]) assert.equal(await at(until), W.limit, String(until));
    assert.equal(await at(new Date(soon).toISOString(), "error"), W.error, "an error has no end");
    // The day that comes with midnight is no change.
    const p = await page({ workers: worker() }, ended("limit", { until: new Date(soon).toISOString() })), steady = when => { p.run(`WHEN = ${when}; Date.now = () => WHEN; L.at = new Date(WHEN).toISOString(); render()`); return p.run("steadyHtml(drawn)").match(/class="wn-say">([^<]*)</)[1]; };
    assert.ok([NOW, NOW + 86400000].map(steady).every((x, _, all) => x === all[0] && x.includes(hm(soon))), "a day later");
    assert.ok(row(p.html())[0].includes(W.day(new Date(soon))), "which then names the day");
  });

  test(`${name}: what stopped a worker is said as last read while Orca does not answer or the sync stopped`, async () => {
    for (const [why, o] of [["Orca does not answer", { workersStale: true }], ["the sync stopped", { at: ago(30) }]]) for (const stop of ["error", "limit"]) {
      const html = await show({ workers: worker() }, { ...ended(stop), ...o });
      assert.deepEqual([row(html)[0], card(html)[0]], [W.last(W[stop]), W.last(W[stop])], `${why}: ${stop}`);
    }
    assert.equal(row(await show({ workers: worker() }, ended("error")))[0], W.error, "a fresh reading is the present");
  });

  test(`${name}: the number of a to-do stays while a warning or a worker's prompt stands over it`, async () => {
    const needs = { needs: [{ text: "Add the secret" }, { text: "Turn on the flag" }], workers: worker() }, own = html => stubs(html).filter(x => /^\d+$/.test(x));
    assert.deepEqual(stubs(await show(needs, {})), ["01", "02"]);
    for (const [why, live, first] of [["the sync stopped", { at: ago(35) }, "SYNC"], ["the hub does not answer", session("stalled"), "HUB"], ["the hub's own prompt", session("waiting", { cause: "prompt", prompt: "permission" }), "HUB"],
      ["a worker's prompt", { workers: { N1: { state: "working", at: ago(1), wait: { source: "hook", since: 1 }, waits: [{ wait: { source: "hook", since: 1 }, terminal: "term_1" }] } } }, "N1"]]) {
      const html = await show(needs, live);
      assert.deepEqual([stubs(html)[0], own(html)], [first, ["01", "02"]], why);
    }
    const p = await page(needs, {}); p.set({ state: null }); await p.tick();
    assert.deepEqual(stubs(p.html()), ["FILE", "01", "02"], "a state.js that cannot be read");
    if (file.startsWith("canary")) assert.deepEqual(stubs(await show({ needs: needs.needs, lanes: lanes(item("N1", "merged", 8)), closing: { left: 3 } }, {})), ["03", "01", "02"], "the closing page's own");
  });

  test(`${name}: the page of a closed hub says in its text that it is no longer updated, once, and an open one does not`, async () => {
    for (const needs of [[], [{ text: "Add the secret" }]]) assert.equal(text(await show({ closed: true, needs }, {})).split(W.closed).length, 2, `${needs.length} to-dos`);
    assert.ok(!(await show({}, {})).includes(W.closed));
  });

  test(`${name}: words of a to-do or a decision that hold an age are a change, which wakes the page, and the page's own ages are none`, async () => {
    const q = d => ({ lang, decisions: [{ id: "Q1", status: "open", text: W.ask(d) }] }), live = { ...session("waiting"), ...ended("error"), stateAt: ago(3) }, p = await page(q(3), live), rests = () => Object.hasOwn(p.ctx.document.documentElement.dataset, "rest");
    for (let s = 0; s < 120; s += 5) await p.tick();
    assert.ok(rests(), "its own ages went on for two minutes");
    p.set({ state: q(7) }); await p.tick();
    assert.ok(!rests() && p.html().includes(W.ask(7)));
    assert.doesNotMatch(p.html(), /[\x00-\x08]/, "no mark of an age is left in what is drawn");
  });

  // "At a glance" lays the header out as a grid and gives each part its place by `order`: one without it would stand first and push the title aside.
  if (file.startsWith("canary")) test(`${name}: in the view "At a glance" each part of a closed hub's header has its place, and the sentence a row of its own under the others`, async () => {
    const html = (await page({ closed: true }, {}, { stored: { "vera-view": JSON.stringify({ view: "s", motion: "high" }) } })).html(), parts = [];
    let deep = 0; for (const [tag, end, of] of html.split('<div class="about">')[1].matchAll(/<(\/?)\w+(?: class="(\w+))?[^>]*>/g)) { if (!end && !deep && of) parts.push(of); if (end) deep--; else if (!tag.endsWith("/>")) deep++; if (deep < 0) break; }
    const rules = [...fs.readFileSync(path.join(ROOT, file), "utf8").matchAll(/<style[^>]*>([^]*?)<\/style>/g)].flatMap(m => cssRules(m[1])).filter(r => viewsOf(r)?.includes("s") && !r.at.length && r.selector.includes(".top .about > "));
    const place = of => { const r = rules.find(r => r.selector.endsWith("> ." + of) && /order: \d/.test(r.body)); return r ? Number(r.body.match(/order: (\d)/)[1]) : 0; };
    assert.deepEqual([...parts].sort(), ["ended", "facts", "identity", "pulse"]);
    assert.deepEqual([...parts].sort((a, b) => place(a) - place(b)), ["identity", "pulse", "facts", "ended"]);
    assert.ok(rules.some(r => r.selector.endsWith("> .ended") && r.body.includes("grid-column: 1 / -1")), "as wide as the header");
  });

  if (file.startsWith("canary")) test(`${name}: the folded "Agents" says how long the hub has stood at its prompt, as its to-do does`, async () => {
    const p = await page({}, session("waiting", { cause: "prompt", prompt: "permission", since: ago(14) }));
    assert.equal(text((p.html().match(/<div class="q">([^]*?)<\/div>/) || [])[1]), W.prompt);
    const line = text(p.run("LINES.agents").replace(/[\x01\x02]/g, "")); // without the marks of the ages
    assert.ok(line.startsWith(W.prompt), line);
  });
}

test("the reference says what the page does with a stop it last read, and when nothing on it moves", () => {
  for (const root of ["", "canary/"]) {
    const ref = fs.readFileSync(path.join(ROOT, root, "skills/hub/references/dashboard.md"), "utf8");
    assert.ok(ref.includes("none counts as running, stopped, or long on one step, and what stopped a worker before shows as last read"), root);
    assert.match(ref.split("**What moves.**")[1].split("\n\nSo clear")[0], /\n\nNothing moves at all on a page at rest, from a minute after the last input or change until the next, or on that of a closed hub\./, root);
  }
});
