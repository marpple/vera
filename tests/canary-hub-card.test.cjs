"use strict";
// The Canary experiment hub-watch on the packaged dashboard: the agents section starts with a HUB card that says whether the hub
// works, waits, is late or does not answer, on what and since when, and its stub opens the hub's session through the sync.
// The page script runs in node:vm with a small document stub, and the sync with a fake `orca`: no browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), vm = require("node:vm");
const { spawn } = require("node:child_process"), { until } = require("./helpers.cjs");

const HUB = path.join(__dirname, "..", "canary", "skills", "hub"), PAGE = path.join(HUB, "templates", "dashboard.html");
const NOW = Date.parse("2026-12-24T09:00:00Z"), ago = min => new Date(NOW - min * 60000).toISOString(), TOKEN = "a".repeat(32);
const lag = { hub: { count: 2, oldestAt: ago(6), items: { N4: { count: 2 } } } }, count = (html, piece) => html.split(piece).length - 1; // lag: two messages of N4 wait for the hub

// N1 and N2 are at work, N5 was just found started, N3 is in review, and N4's worker rests: five rows, three workers at work.
const item = (id, status) => ({ id, title: `Title ${id}`, status, phases: 2, base: "main" }), worker = (id, tone) => ({ item: id, tone, state: "At it" });
const STATE = { v: 2, title: "Notify", owner: "Dev", lang: "en", autonomy: "high", updatedAt: "2026-12-24 08:20", workerCap: 5, hubWorktree: "/w/hub", ask: "",
  log: ["08:43 · N2 opened its pull request", "08:40 · N1 started"], decisions: [], workers: [worker("N1", "active"), worker("N2", "active"), worker("N3", "support"), worker("N4", "support")],
  lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active"), item("N2", "active"), item("N3", "review"), item("N4", "pr"), item("N5", "todo")] }] };
const LIVE = { at: ago(0), stateAt: ago(4), workers: {}, prs: {}, discovered: { N5: {} }, focus: { port: 4321, token: TOKEN } };
const session = (state, o = {}) => ({ hubSession: { state, since: ago(12), say: "Reading the review of N3", wakes: { count: 0, at: null }, ...o } });

// The page as it draws `state` with `live`; click: an element pressed on it, with what the page's fetch answers.
async function draw(state = {}, live = {}, { file = PAGE, click, fetch } = {}) {
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] }, clicks = [];
  const files = { "state.js": ["HUB_STATE", { ...STATE, ...state }], "live.js": ["HUB_LIVE", { ...LIVE, ...live }] };
  const ctx = { console, queueMicrotask, setInterval() {}, addEventListener() {}, fetch };
  ctx.window = ctx;
  ctx.document = { documentElement: {}, getElementById: () => app, createElement: () => ({ remove() {} }), addEventListener: (type, fn) => { if (type === "click") clicks.push(fn); },
    head: { appendChild(el) { const [name, value] = files[el.src.split("?")[0]] || []; queueMicrotask(() => { if (!name) return el.onerror(); ctx[name] = structuredClone(value); el.onload(); }); } } };
  vm.runInContext(`Date.now = () => ${NOW};`, vm.createContext(ctx));
  vm.runInContext(fs.readFileSync(file, "utf8").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  if (click) { for (const fn of clicks) fn({ target: { closest: q => q === "button[data-hub]" ? click : null } }); await settle(); }
  return app.innerHTML;
}
const cardOf = html => { const m = html.match(/<div class="sec-b">(<div class="tk hb [\s\S]*?<\/dl><\/div><\/div>)/); assert.ok(m, "no section starts with a HUB card"); return m[1]; };
const bodyOf = html => (cardOf(html).match(/^<div class="tk hb (s-\w+)"[\s\S]*?<div class="tk-body">([\s\S]*?)<\/div><div class="tk-foot">/) || []).slice(1);
const headOf = html => html.match(/<\/svg>(?:<b[^>]*>[^<]*<\/b>)?<span>(.*?)<\/span><\/span><button/)[1];
const body = (state, say, time = "", ...small) => `<div class="hb-text"><div class="hb-state">${state}</div>${say && `<div class="hb-say">${say}</div>`}${small.map(x => `<div class="hb-woke">${x}</div>`).join("")}</div>${time && `<span class="hb-time">${time}</span>`}`;

test("the card says in words and in colour whether the hub works, waits, is late or does not answer, on what and for how long, and the header says the same", async () => {
  // Two messages of N4 are 6 minutes old in each case. The wakes that live.js still counts while the hub works or waits stay off the card.
  const say = "Reading the review of N3", old = { wakes: { count: 1, at: ago(3) } }, woke = { ...old, since: ago(6), say: "N4: ci-green" }, long = { since: ago(89), say: "API Error", wakes: { count: 2, at: ago(81) } };
  const en = "2 worker messages not handled yet (N4)", ko = "아직 처리하지 않은 작업자 메시지 2건 (N4)";
  for (const [lang, state, o, words, head] of [
    ["en", "working", old, ["Working", say, "", en], "HUB working"], ["ko", "working", old, ["작업 중", say, "", ko], "HUB 작업 중"],
    ["en", "waiting", old, ["Waiting", say, "for <b>12</b> min", en], "HUB waiting for 12 min"], ["ko", "waiting", old, ["기다리는 중", say, "<b>12</b>분째", ko], "HUB 대기 12분째"],
    ["en", "late", woke, ["Late, and woken again", "2 worker messages are not handled yet (N4)", "for <b>6</b> min", "The sync woke it once · last 3 min ago"], '<span class="pill watch">HUB late for 6 min</span>'],
    ["ko", "late", woke, ["지연되어 다시 깨웠습니다", "작업자 메시지 2건이 처리되지 않았습니다 (N4)", "<b>6</b>분째", "동기화가 1번 깨웠습니다 · 마지막 3분 전"], '<span class="pill watch">HUB 지연 6분째</span>'],
    ["en", "stalled", long, ["Not answering", "API Error", "for <b>1</b> h <b>29</b> min", en, "The sync woke it 2 times · last 1 h 21 min ago"], '<b class="lost">HUB not answering for 1 h 29 min</b>'],
    ["ko", "stalled", long, ["응답하지 않습니다", "API Error", "<b>1</b>시간 <b>29</b>분째", ko, "동기화가 2번 깨웠습니다 · 마지막 1시간 21분 전"], '<b class="lost">HUB 응답 없음 1시간 29분째</b>'],
  ]) {
    const html = await draw({ lang }, { ...lag, ...session(state, o) });
    assert.deepEqual(bodyOf(html), ["s-" + state, body(...words)], `${lang}: ${state}`);
    assert.equal(headOf(html), head, `${lang}: ${state}`);
  }
  // Late over a message (its time is `since`), the card counts what waits and never writes the message's subject. Another overdue thing, and the
  // error an API gave, stand in their own words, and the messages under them once they are old enough for the page's banner.
  const counted = "2 worker messages are not handled yet (N4)", N4 = lag.hub, one = { count: 1, items: {}, oldestAt: ago(6) }, fresh = { ...N4, count: 1, oldestAt: ago(1) };
  for (const [lang, state, said, since, hub, ...lines] of [
    ["en", "stalled", "N4: verified", 6, N4, counted], ["en", "stalled", "N4: verified · API Error: 529", 6, N4, "API Error: 529", en], ["en", "stalled", "Q1: page answer", 8, N4, "Q1: page answer", en],
    ["en", "late", "N4: verified · API Error: 529", 6, N4, counted + " · API Error: 529"], ["ko", "late", "N4: verified · API Error: 529", 6, N4, "작업자 메시지 2건이 처리되지 않았습니다 (N4) · API Error: 529"],
    ["en", "late", "N4: which API Errors do we retry?", 6, N4, counted], ["en", "stalled", "N4: which API Errors do we retry?", 6, N4, counted],
    ["en", "late", "Q1: page answer", 8, N4, "Q1: page answer", en], ["en", "late", "Q1: page answer · API Error: 529", 8, fresh, "Q1: page answer · API Error: 529"], ["en", "waiting", "For N4", 8, fresh, "For N4"],
    ["en", "late", "N4: verified", 6, one, "1 worker message is not handled yet"], ["en", "waiting", "For N4", 8, one, "For N4", "1 worker message not handled yet"],
    ["ko", "late", "N4: verified", 6, { ...N4, more: true, items: { N4: {}, N9: {} } }, "작업자 메시지 2건 이상이 처리되지 않았습니다 (N4, N9)"], ["ko", "waiting", "N4", 8, { ...N4, more: true }, "N4", "아직 처리하지 않은 작업자 메시지 2건 이상 (N4)"],
  ]) assert.deepEqual([...bodyOf(await draw({ lang }, { hub, ...session(state, { say: said, since: ago(since) }) }))[1].matchAll(/<div class="hb-(?:say|woke)">(.*?)<\/div>/g)].map(m => m[1]), lines, `${lang} ${state}: ${said}`);
  // Late for another thing with no wake sent (the session is gone, or says working without a sign), a turn that ended just now, and nothing said.
  assert.equal(bodyOf(await draw({}, session("late")))[1], body("Late", say, "for <b>12</b> min"));
  const now = await draw({}, session("waiting", { since: ago(0), say: null }));
  assert.deepEqual([bodyOf(now)[1], headOf(now)], [body("Waiting", "", "just now"), "HUB waiting"]);
  assert.equal(bodyOf(await draw({}, session("waiting", { since: null })))[1], body("Waiting", say), "no time to count from");
});

test("the mark and the count have a place for each worker the cap allows, filled for each worker at work", async () => {
  const seen = async o => {
    const card = cardOf(await draw(o, session("working"))), n = piece => count(card, piece);
    return [n('<circle class="nd'), n('<circle class="nd on"'), n('<path class="sg"'), n('<i class="on"></i>'), n("<i></i>"), (card.match(/<span>(Workers [^<]*)/) || [])[1]];
  };
  assert.deepEqual(await seen({}), [5, 3, 3, 3, 2, "Workers 3/5"], "not the five rows below: one is a review, one rests");
  assert.deepEqual(await seen({ workerCap: 2 }), [2, 2, 2, 2, 0, "Workers 3/2"], "more at work than the cap");
  assert.deepEqual(await seen({ workerCap: undefined }), [3, 3, 3, 0, 0, undefined], "no cap: a place for each one at work");
  assert.match(cardOf(await draw({ lang: "ko" }, session("working"))), /<span>동시 작업 3\/5<span class="load" aria-hidden="true">(<i class="on"><\/i>){3}(<i><\/i>){2}<\/span><\/span>/);
  const none = cardOf(await draw({ workerCap: undefined, workers: [] }, { ...session("waiting"), discovered: {} }));
  assert.deepEqual([count(none, '<circle class="nd'), count(none, " on"), count(none, '<path class="sg"')], [1, 0, 0], "nobody at work and no cap: one empty place");
});

test("the foot holds what happened just now, its time apart, and who works now", async () => {
  const plan = async o => cardOf(await draw(o, session("working"))).match(/<dl class="plan">(.*)<\/dl>/)[1];
  assert.equal(await plan({}), '<div class="past"><dt>Just now</dt><dd><time>08:43</time>N2 opened its pull request</dd></div><div class="cur"><dt>Now</dt><dd><b>N1</b> <b>N2</b> <b>N5</b></dd></div>');
  assert.equal(await plan({ lang: "ko", log: ["Started"] }), '<div class="past"><dt>방금</dt><dd>Started</dd></div><div class="cur"><dt>지금</dt><dd><b>N1</b> <b>N2</b> <b>N5</b></dd></div>');
  const idle = { ...session("waiting"), discovered: {} };
  for (const [lang, now, none] of [["en", "Now", "None"], ["ko", "지금", "없음"]])
    assert.match(cardOf(await draw({ lang, log: [], workers: [] }, idle)), new RegExp(`<dl class="plan"><div class="cur"><dt>${now}</dt><dd>${none}</dd></div></dl>`));
});

test("with no session to trust the card shows what state.js holds, with no duration and no motion", async () => {
  const stale = { at: ago(20), stateAt: ago(21), ...session("working") };
  for (const [why, live, at, state] of [["a session Orca does not list", { hubSession: null }, "4 min ago"], ["the Claude app", { hubSession: null, focus: undefined }, "4 min ago", { runtime: "claude-app" }],
    ["a sync that stopped", stale, "2026-12-24 08:20"], ["a state of a newer sync", session("dreaming"), "4 min ago"]]) {
    const html = await draw(state, live);
    assert.deepEqual(bodyOf(html), ["s-none", body("Last updated " + at, "")], why);
    assert.equal(headOf(html), "Hub updated " + at, why + ": the header");
    assert.deepEqual(bodyOf(await draw({ ...state, ask: "Approve N3 first" }, live)), ["s-none", body("Waiting for your answer", "Approve N3 first")], why);
  }
  for (const [ask, decisions, ...words] of [["N3 먼저", [], "개발자의 답을 기다리는 중", "N3 먼저"], ["N3 먼저", [{ id: "Q1", status: "open", text: "순서?" }], "개발자의 답을 기다리는 중", ""], ["", [], "마지막 갱신 4분 전", ""]])
    assert.deepEqual(bodyOf(await draw({ lang: "ko", ask, decisions }, { hubSession: null })), ["s-none", body(...words)], "a question that is a to-do stands there, not here too");
});

test("a live.js of an older sync draws the page as before, and a closed hub has no card", async () => {
  const banner = /2 worker messages are not yet in the hub/;
  const before = await draw({}, lag);
  assert.equal(before, await draw({}, lag, { file: path.join(HUB, "..", "..", "..", "skills", "hub", "templates", "dashboard.html") }), "as the page without this experiment");
  assert.match(before, banner);
  assert.doesNotMatch(await draw({}, { ...lag, ...session("late") }), banner, "the card names them");
  assert.match(await draw({ runtime: "claude-app" }, { ...lag, hubSession: null }), banner, "a card that does not know the hub's state leaves it");
  assert.doesNotMatch(await draw({ closed: true }, session("working")), /class="tk hb|HUB working/, "the last live.js of a closed hub still says that it works");
});

test("the HUB's stub asks the sync for the hub's own session, and is no button where no sync serves it", async () => {
  const stub = html => cardOf(html).match(/^<div class="tk hb s-\w+" role="group" aria-label="HUB">(<[^>]*>)<b>HUB<\/b><svg class="mk"/)[1];
  for (const [lang, title, name] of [["en", "Shows the hub's worktree in Orca", "HUB, open session"], ["ko", "Orca 에서 HUB 의 워크트리를 엽니다", "HUB, 세션 열기"]])
    assert.equal(stub(await draw({ lang }, session("working"))), `<button type="button" class="tk-stub opens" data-hub title="${title}" aria-label="${name}">`);
  for (const [why, state, live] of [["no sync", {}, { focus: undefined }], ["a sync that stopped", {}, { at: ago(20) }], ["no worktree", { hubWorktree: "" }, {}], ["the Claude app", { runtime: "claude-app" }, {}]])
    assert.equal(stub(await draw(state, { ...session("waiting"), ...live })), '<div class="tk-stub">', why);
  for (const [ok, fail, name] of [[true, undefined, "HUB, open session"], [false, "Could not open", "HUB, Could not open"]]) {
    const calls = [], b = { dataset: {}, name: "HUB, open session", setAttribute(k, v) { if (k === "aria-label") this.name = v; } };
    await draw({}, session("working"), { click: b, fetch: async (url, init) => { calls.push([url, init.method]); return { ok, status: ok ? 204 : 404 }; } });
    assert.deepEqual([calls, b.dataset.fail, b.name, b.disabled], [[[`http://127.0.0.1:4321/focus-hub?t=${TOKEN}`, "POST"]], fail, name, !ok]);
  }
});

test("POST /focus-hub shows the worktree state.js holds for the hub, and an item named HUB keeps its own", { timeout: 30000 }, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-hub-card-"))), log = path.join(dir, "calls"), put = s => { fs.writeFileSync(path.join(dir, "s.tmp"), `window.HUB_STATE = ${JSON.stringify({ v: 2, lanes: [], workers: [{ item: "HUB", tone: "active", path: "/w/item" }], ...s })};\n`); fs.renameSync(path.join(dir, "s.tmp"), path.join(dir, "state.js")); };
  fs.writeFileSync(path.join(dir, "orca"), `#!/bin/sh\necho "$*" >> "${log}"\necho '{}'\n`, { mode: 0o755 });
  fs.copyFileSync(path.join(HUB, "templates", "sync.cjs"), path.join(dir, "sync.cjs"));
  put({ hubWorktree: "/w/the hub" });
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: dir }, stdio: "ignore" });
  t.after(async () => { kid.kill("SIGKILL"); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const focus = await until("focus in live.js", () => { const ctx = { window: {} }; try { vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); } catch {} return (ctx.window.HUB_LIVE || {}).focus; });
  const ask = async (where, method = "POST") => (await fetch(`http://127.0.0.1:${focus.port}${where}`, { method })).status, mine = `/focus-hub?t=${focus.token}`;
  const shown = () => fs.readFileSync(log, "utf8").split("\n").filter(l => l.startsWith("worktree activate"));
  assert.deepEqual([await ask(mine), await ask(`/focus/HUB?t=${focus.token}`)], [204, 204]);
  assert.deepEqual(shown(), ["worktree activate --worktree path:/w/the hub --json", "worktree activate --worktree path:/w/item --json"]);
  assert.deepEqual([await ask("/focus-hub"), await ask(`/focus-hub?t=${"0".repeat(32)}`), await ask(mine, "GET")], [403, 403, 405], "no token, another token, no POST");
  for (const [why, state] of [["no hubWorktree", {}], ["a path that is not absolute", { hubWorktree: "w/hub" }], ["the Claude app", { hubWorktree: "/w/the hub", runtime: "claude-app" }]]) { put(state); assert.equal(await ask(mine), 404, why); }
  assert.equal(shown().length, 2, "no refused request ran the command");
});

test("what state.js and live.js say is text on the card, and nothing in it moves for who asked for less motion", async () => {
  const bad = '<img src=x onerror="1">', safe = "&lt;img src=x onerror=&quot;1&quot;&gt;";
  const card = cardOf(await draw({ log: [`08:43 · ${bad}`], workers: [worker(bad, "active")] }, { hub: { count: bad, items: { [bad]: {} }, oldestAt: ago(12) }, ...session("stalled", { say: bad, wakes: { count: bad, at: bad } }) }));
  assert.ok(!card.includes("<img") && count(card, safe) === 4, card);
  for (const [state, said, hub] of [["working", bad], ["late", "API Error: " + bad, lag.hub], ["stalled", "API Error: " + bad, lag.hub], ["late", bad, { ...lag.hub, oldestAt: ago(5) }]])
    assert.equal(count(cardOf(await draw({ log: [] }, { hub, ...session(state, { say: said, since: ago(6) }) })), safe), 1, `${state}: ${said}`);
  assert.equal(count(cardOf(await draw({ log: [] }, { hub: { count: bad, items: { [bad]: {} }, oldestAt: ago(6) }, ...session("waiting") })), safe), 2, "the small line");
  for (const ask of [bad, ""]) assert.equal(count(cardOf(await draw({ ask, updatedAt: bad, log: [] }, { hubSession: null, stateAt: null })), safe), 1, "from state.js alone");
  const css = fs.readFileSync(PAGE, "utf8").match(/<style>([\s\S]*?)<\/style>/)[1], moves = css.match(/\n@media \(prefers-reduced-motion: no-preference\) \{\n[\s\S]*?\n\}\n/)[0];
  for (const [state, name] of [["working .mk .sg", "mk-send 1.8s linear infinite"], ["waiting .mk .cr", "mk-breathe 5s ease-in-out infinite"], ["late .mk .cr", "mk-blink 1.6s"]]) assert.ok(moves.includes(`.s-${state} { `) && moves.includes(`animation: ${name}`), name);
  assert.match(css, /\n\.hb \.tk-stub b \{[^}]* white-space: nowrap;/, "a wide face is made smaller by fitIds, which sees no overflow in a word that breaks");
  assert.doesNotMatch(css.replace(moves, ""), /mk-(send|breathe|blink)|\.(opens|tk|hb|mk)[^{}\n]*\{[^}]*(transition|animation)/, "only in the block for who did not");
});

test("dashboard.md says what the card shows and that the hub writes nothing for it, and SKILL.md where waiting messages show", () => {
  const row = fs.readFileSync(path.join(HUB, "references", "dashboard.md"), "utf8").split("\n").find(l => l.startsWith("| **HUB card**"));
  assert.match(row || "", /`hubSession`.*\| nothing: /, "no row for the card");
  for (const words of ["works, waits, is late, or does not answer", "`workerCap`", "`log`", "`ask`"]) assert.ok(row.includes(words), words);
  const skill = fs.readFileSync(path.join(HUB, "SKILL.md"), "utf8");
  assert.match(skill, /"hub not updated", and once it is 3 minutes old the HUB card names it \(a banner does where the page does not know what your session does\)/);
  assert.doesNotMatch(skill, /with a banner once it is 3 minutes old/);
});
