"use strict";
// hub-watch, a part of Stable and of the preview, on the packaged dashboard: the agents section starts with a HUB card that says whether the hub
// works, waits, is late or does not answer, on what and since when, and its stub opens the hub's session through the sync.
// The workers hang on it as branches, the summary has its shape, and under it the stages stand as stations on one track.
// A hub that does not answer is the developer's first to-do.
// In the development flow a lane is one band with its cards under it.
// The page script runs in node:vm with a small document stub, and the sync with a fake `orca`: no browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), vm = require("node:vm");
const { spawn } = require("node:child_process"), { until, atEnd } = require("./helpers.cjs");
const page = require("./page.cjs");

const HUB = path.join(__dirname, "..", "canary", "skills", "hub"), PAGE = path.join(HUB, "templates", "dashboard.html");
// Stable's page, for the cases that spell out the count and the foot: hub-plan draws both, and tests/canary-hub-plan.test.cjs holds its own cases on the preview's page.
const STABLE = { file: path.join(__dirname, "..", "skills", "hub", "templates", "dashboard.html") };
const NOW = Date.parse("2026-12-24T09:00:00Z"), ago = min => new Date(NOW - min * 60000).toISOString(), TOKEN = "a".repeat(32);
const lag = { hub: { count: 2, oldestAt: ago(6), items: { N4: { count: 2 } } } }, count = (html, piece) => html.split(piece).length - 1; // lag: two messages of N4 wait for the hub

// N1 and N2 are at work, N5 was just found started, N3 is in review, and N4's worker rests: five rows, three occupied slots, no activity readings.
const item = (id, status) => ({ id, title: `Title ${id}`, status, phases: 2, base: "main" }), worker = (id, tone) => ({ item: id, tone, state: "At it" });
const STATE = { v: 2, title: "Notify", owner: "Dev", lang: "en", autonomy: "high", updatedAt: "2026-12-24 08:20", workerCap: 5, hubWorktree: "/w/hub", ask: "",
  log: ["08:43 · N2 opened its pull request", "08:40 · N1 started"], decisions: [], workers: [worker("N1", "active"), worker("N2", "active"), worker("N3", "support"), worker("N4", "support")],
  lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active"), item("N2", "active"), item("N3", "review"), item("N4", "pr"), item("N5", "todo")] }] };
const LIVE = { at: ago(0), stateAt: ago(4), workers: {}, prs: {}, discovered: { N5: {} }, focus: { port: 4321, token: TOKEN } };
const session = (state, o = {}) => ({ hubSession: { state, since: ago(12), say: "Reading the review of N3", wakes: { count: 0, at: null }, ...o } });

// The page as it draws `state` with `live`; click: an element pressed on it, with what the page's fetch answers; next: what state.js says at the
// page's next reading, all: what its querySelectorAll finds, calm: whether the reader asked for less motion.
async function draw(state = {}, live = {}, { file = PAGE, click, fetch, next, nextLive, all = () => [], calm } = {}) {
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: q => all(q, app.innerHTML) }, clicks = [], timers = [];
  const files = { "state.js": ["HUB_STATE", { ...STATE, ...state }], "live.js": ["HUB_LIVE", { ...LIVE, ...live }] };
  const ctx = { console, queueMicrotask, setInterval: fn => timers.push(fn), addEventListener() {}, fetch, matchMedia: calm === undefined ? undefined : () => ({ matches: calm }) };
  ctx.window = ctx;
  ctx.document = { documentElement: {}, getElementById: () => app, createElement: () => ({ remove() {} }), addEventListener: (type, fn) => { if (type === "click") clicks.push(fn); },
    head: { appendChild(el) { const [name, value] = files[el.src.split("?")[0]] || []; queueMicrotask(() => { if (!name) return el.onerror(); ctx[name] = structuredClone(value); el.onload(); }); } } };
  vm.runInContext(`Date.now = () => ${NOW}; Math.random = () => 0;`, vm.createContext(ctx)); // 0: two draws of one state have the same wording of the empty ticket
  vm.runInContext(fs.readFileSync(file, "utf8").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  if (next || nextLive) {
    files["state.js"][1] = { ...STATE, ...state, ...next };
    files["live.js"][1] = { ...LIVE, ...live, ...nextLive };
    for (const fn of timers) fn();
    await settle();
  }
  if (click) { for (const fn of clicks) fn({ target: { closest: q => q === `button[data-${click.dataset.focus ? "focus" : "hub"}]` ? click : null } }); await settle(); }
  return app.innerHTML;
}
// A state's sign as `[key]`, or `[key: words]` where the sign says words that are printed nowhere else; `~` marks one that holds still.
const signs = html => html.replace(/<svg class="si si-\w+( still)?"[^>]*>(?:<title>([^<]*)<\/title>)?<use href="#ph-([a-z]+)".*?<\/svg>/g, (_, still, words, key) => `[${key}${still ? "~" : ""}${words === undefined ? "" : ": " + words}]`);
// The dot before a worker's row: its sign, and a name under the pointer that a screen reader gets too.
const dot = (row, sign) => assert.match(row, new RegExp(`<span class="wn-dot(?: \\w+)?" role="img" aria-label="([^"]+)" title="\\1">\\[${sign}\\]</span>`));
const cardOf = html => { const m = html.match(/<div class="sec-b">(<div class="tk hb [\s\S]*?<\/dl><\/div><\/div>)/); assert.ok(m, "no section starts with a HUB card"); return m[1]; };
const bodyOf = html => (signs(cardOf(html)).match(/^<div class="tk hb (s-\w+)"[\s\S]*?<div class="tk-body">([\s\S]*?)<\/div><div class="tk-foot">/) || []).slice(1);
// The page without the button of the preview's display settings (view-settings), which is all that they add to the header, and without what fold-sections adds to
// the stubs of a page with no section folded.
const noSettings = html => page.noFolds(html.replace(/<span class="vw-g">(.*?)<button type="button" class="vw-b"[^>]*>.*?<\/button><\/span>/, "$1"));
const headOf = html => noSettings(html).match(/<\/svg>(?:<b[^>]*>[^<]*<\/b>)?<span>(.*?)<\/span><\/span><button/)[1];
const body = (state, say, time = "", ...small) => `<div class="hb-text"><div class="hb-state">${state}</div>${say && `<div class="hb-say">${say}</div>`}${small.map(x => `<div class="hb-woke">${x}</div>`).join("")}</div>${time && `<span class="hb-time">${time}</span>`}`;

test("the card says in words and in colour whether the hub works, waits, is late or does not answer, on what and for how long, and the header says the same", async () => {
  // Two messages of N4 are 6 minutes old in each case. The wakes that live.js still counts while the hub works or waits stay off the card.
  const say = "Reading the review of N3", old = { wakes: { count: 1, at: ago(3) } }, woke = { ...old, since: ago(6), say: "N4: ci-green" }, long = { since: ago(89), say: "API Error", wakes: { count: 2, at: ago(81) } };
  const en = "2 worker messages not handled yet (N4)", ko = "아직 처리하지 않은 작업자 메시지 2건 (N4)";
  for (const [lang, state, o, words, head] of [
    ["en", "working", old, ["[hub]Working", say, "for <b>12</b> min", en], "HUB working"], ["ko", "working", old, ["[hub]작업 중", say, "<b>12</b>분째", ko], "HUB 작업 중"],
    // With nothing said yet in its turn the card names the worker messages the turn has before it, once: no tool, and no second count under it.
    ["en", "working", { say: null }, ["[hub]Working", "Handling 2 worker messages (N4)", "for <b>12</b> min"], "HUB working"], ["ko", "working", { say: null }, ["[hub]작업 중", "작업자 메시지 2건을 처리하는 중 (N4)", "<b>12</b>분째"], "HUB 작업 중"],
    ["en", "working", { say: null, since: ago(0) }, ["[hub]Working", "Handling 2 worker messages (N4)"], "HUB working"],
    ["en", "waiting", old, ["[wait]Waiting", say, "for <b>12</b> min", en], "HUB waiting for 12 min"], ["ko", "waiting", old, ["[wait]기다리는 중", say, "<b>12</b>분째", ko], "HUB 대기 12분째"],
    ["en", "late", woke, ["[late]Late, and woken again", "2 worker messages are not handled yet (N4)", "for <b>6</b> min", "The sync woke it once · last 3 min ago"], '<span class="pill watch">HUB late for 6 min</span>'],
    ["ko", "late", woke, ["[late]지연되어 다시 깨웠습니다", "작업자 메시지 2건이 처리되지 않았습니다 (N4)", "<b>6</b>분째", "동기화가 1번 깨웠습니다 · 마지막 3분 전"], '<span class="pill watch">HUB 지연 6분째</span>'],
    ["en", "stalled", long, ["[lost]Not answering", "API Error", "for <b>1</b> h <b>29</b> min", en, "The sync woke it 2 times · last 1 h 21 min ago"], '<b class="lost">HUB not answering for 1 h 29 min</b>'],
    ["ko", "stalled", long, ["[lost]응답하지 않습니다", "API Error", "<b>1</b>시간 <b>29</b>분째", ko, "동기화가 2번 깨웠습니다 · 마지막 1시간 21분 전"], '<b class="lost">HUB 응답 없음 1시간 29분째</b>'],
  ]) {
    const html = await draw({ lang }, { ...lag, ...session(state, o) });
    assert.deepEqual(bodyOf(html), ["s-" + state, body(...words)], `${lang}: ${state}`);
    assert.equal(headOf(html), head, `${lang}: ${state}`);
  }
  assert.deepEqual(bodyOf(await draw({}, session("working", { say: null }))), ["s-working", body("[hub]Working", "", "for <b>12</b> min")], "nothing said and no message waits: the state and its time alone");
  // Late over a message (its time is `since`), the card counts what waits and never writes the message's subject. Another overdue thing, and the
  // error an API gave, stand in their own words, and the messages under them once they are 3 minutes old.
  const counted = "2 worker messages are not handled yet (N4)", N4 = lag.hub, one = { count: 1, items: {}, oldestAt: ago(6) }, fresh = { ...N4, count: 1, oldestAt: ago(1) };
  for (const [lang, state, said, since, hub, ...lines] of [
    ["en", "stalled", "N4: verified", 6, N4, counted], ["en", "stalled", "N4: verified · API Error: 529", 6, N4, "API Error: 529", en], ["en", "stalled", "Q1: page answer", 8, N4, "Q1: page answer", en],
    ["en", "stalled", "N4: verified", 4, { ...N4, oldest: { subject: "N4: verified" } }, counted], ["en", "stalled", "Q1: page answer", 4, { ...N4, oldest: { subject: "N4: verified" } }, "Q1: page answer", en], // it answered since
    ["en", "late", "N4: verified · API Error: 529", 6, N4, counted + " · API Error: 529"], ["ko", "late", "N4: verified · API Error: 529", 6, N4, "작업자 메시지 2건이 처리되지 않았습니다 (N4) · API Error: 529"],
    ["en", "late", "N4: which API Errors do we retry?", 6, N4, counted], ["en", "stalled", "N4: which API Errors do we retry?", 6, N4, counted],
    ["en", "late", "Q1: page answer", 8, N4, "Q1: page answer", en], ["en", "late", "Q1: page answer · API Error: 529", 8, fresh, "Q1: page answer · API Error: 529"], ["en", "waiting", "For N4", 8, fresh, "For N4"],
    ["en", "late", "N4: verified", 6, one, "1 worker message is not handled yet"], ["en", "waiting", "For N4", 8, one, "For N4", "1 worker message not handled yet"],
    ["ko", "late", "N4: verified", 6, { ...N4, more: true, items: { N4: {}, N9: {} } }, "작업자 메시지 2건 이상이 처리되지 않았습니다 (N4, N9)"], ["ko", "waiting", "N4", 8, { ...N4, more: true }, "N4", "아직 처리하지 않은 작업자 메시지 2건 이상 (N4)"],
  ]) assert.deepEqual([...bodyOf(await draw({ lang }, { hub, ...session(state, { say: said, since: ago(since) }) }))[1].matchAll(/<div class="hb-(?:say|woke)">(.*?)<\/div>/g)].map(m => m[1]), lines, `${lang} ${state}: ${said}`);
  // Late for another thing with no wake sent (the session is gone, or says working without a sign), a turn that ended just now, and nothing said.
  assert.equal(bodyOf(await draw({}, session("late")))[1], body("[late]Late", say, "for <b>12</b> min"));
  const now = await draw({}, session("waiting", { since: ago(0), say: null }));
  assert.deepEqual([bodyOf(now)[1], headOf(now)], [body("[wait]Waiting", "", "just now"), "HUB waiting"]);
  assert.equal(bodyOf(await draw({}, session("waiting", { since: null })))[1], body("[wait]Waiting", say), "no time to count from");
});

// What the page's script decides alone, drawn by `page.cjs` from the data of a state no real hub is brought into, in both copies.
test("a hub that a usage limit stopped says until when it waits and what helps sooner, and is no to-do", async () => {
  const two = n => String(n).padStart(2, "0"), hm = d => `${two(d.getHours())}:${two(d.getMinutes())}`, far = new Date(Date.parse(ago(0)) + 4 * 86400000), near = new Date(Date.parse(ago(0)) + 60000);
  const today = near.toDateString() === new Date(Date.parse(ago(0))).toDateString();
  for (const [lang, until, text] of [
    ["ko", far, `사용 한도에 걸려 기다립니다. ${far.getMonth() + 1}월 ${far.getDate()}일 ${hm(far)}에 풀리면 스스로 이어 갑니다. 더 일찍 이어 가려면 계정이나 모델을 바꾸고 세션에 "계속"이라고 입력해 주세요.`],
    ["en", far, `It hit a usage limit and waits. The limit is lifted at ${far.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${hm(far)}, and the hub then goes on by itself. To go on sooner, change the account or the model and type "continue" in its session.`],
    ...(today ? [["ko", near, `사용 한도에 걸려 기다립니다. ${hm(near)}에 풀리면 스스로 이어 갑니다. 더 일찍 이어 가려면 계정이나 모델을 바꾸고 세션에 "계속"이라고 입력해 주세요.`]] : []),
    ["ko", null, '사용 한도에 걸려 기다립니다. 풀리는 시각은 알 수 없어, 때때로 다시 시도합니다. 더 일찍 이어 가려면 계정이나 모델을 바꾸고 세션에 "계속"이라고 입력해 주세요.'],
    ["en", null, 'It hit a usage limit and waits. When the limit is lifted is not known, so the hub tries again from time to time. To go on sooner, change the account or the model and type "continue" in its session.'],
  ]) for (const file of page.DASHBOARDS) {
    const drawn = live => page.draw(file, { state: { ...STATE, lang }, live: { ...LIVE, ...live }, now: NOW }).then(p => p.html());
    const html = await drawn(session("waiting", { cause: "limit", until: until && until.toISOString(), say: "You've hit your Fable limit" }));
    // The text is the page's own and ends with what helps, so it stands whole, where what the hub said last takes two lines at most.
    const whole = body(lang === "ko" ? "[wait]사용 한도가 풀리기를 기다리는 중" : "[wait]Waiting for a usage limit", text, lang === "ko" ? "<b>12</b>분째" : "for <b>12</b> min").replace('class="hb-say"', 'class="hb-say whole"');
    assert.deepEqual(bodyOf(html), ["s-waiting", whole], file);
    assert.equal(headOf(html), lang === "ko" ? "HUB 한도 대기 12분째" : "HUB waiting for a limit for 12 min", file);
    assert.ok(!html.includes('<ol class="todo">'), "nothing asks the developer");
    // The other side: a hub that waits for its workers says what it said last, in two lines at most.
    const plain = bodyOf(await drawn(session("waiting", { say: "You've hit your Fable limit" })))[1];
    assert.ok(plain.includes('<div class="hb-say">You\'ve hit your Fable limit</div>') && !plain.includes("hb-say whole"), `${file}: ${plain}`);
  }
});

// The hub closes itself after the last merge, and nobody asked it to: a developer who sees every item merged may close its session in the middle of that.
test("once every PR is merged the card says that the hub is closing and that its session stays open, until the hub is closed", async () => {
  const SAYS = { en: "Every PR is merged, and the hub is closing. Keep its session open until its final report.", ko: "PR이 모두 병합되어 허브가 마무리하고 있습니다. 최종 보고가 나올 때까지 HUB 세션을 닫지 말아 주세요." };
  const own = (...statuses) => [{ name: "Lane", countsAsPr: true, items: statuses.map((status, k) => item("N" + (k + 1), status)) }], theirs = { name: "On hold", countsAsPr: false, items: [item("P1", "todo")] };
  for (const lang of ["en", "ko"]) for (const file of page.DASHBOARDS) {
    const says = async (state, live) => {
      const html = (await page.draw(file, { state: { ...STATE, lang, lanes: own("merged", "merged"), workers: [worker("N1", "done"), worker("N2", "support")], ...state }, live: { ...LIVE, discovered: {}, ...live }, now: NOW })).html();
      assert.equal(count(html, SAYS[lang]), count(html, `</div><div class="hb-say whole">${SAYS[lang]}</div>`), "it stands on the card, under the state, and is never cut");
      return count(html, SAYS[lang]);
    };
    // While the hub works at the close or waits, or does not answer though its session is there; and on the Claude app, whose hub has no session to read.
    for (const [why, state, live] of [["at work", {}, session("working")], ["its turn ended", {}, session("waiting")], ["late", {}, session("late")], ["not answering", {}, session("stalled", { cause: "silent" })], ["an item on hold in a lane of its own", { lanes: [...own("merged"), theirs] }, session("working")],
      ["the Claude app", { runtime: "claude-app" }, { hubSession: null }]]) assert.equal(await says(state, live), 1, `${file}, ${lang}: ${why}`);
    // Not before the last merge, not without a PR, not once the hub is closed, and not where the session is closed already or nobody knows what it does.
    for (const [why, state, live] of [["an item is open", { lanes: own("merged", "ready") }, session("working")], ["no item", { lanes: [theirs] }, session("working")], ["closed", { closed: true }, session("working")],
      ["the hub asks about work to add", { decisions: [{ id: "CUT-1", status: "open", text: "Go on up to 20?", options: ["Yes", "No"] }] }, session("waiting")],
      ["its session is closed", {}, session("late", { cause: "gone" })], ["the same, for long", {}, session("stalled", { cause: "gone" })], ["no session is listed", {}, { hubSession: null }], ["a sync that stopped", {}, { ...session("working"), at: ago(20) }]]) assert.equal(await says(state, live), 0, `${file}, ${lang}: ${why}`);
  }
});

test("a hub that does not answer is the first to-do: for how long and why, what helps in each case, and how many messages wait; its stub opens the session", async () => {
  const rows = html => ((signs(html).match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").split("</li>").slice(0, -1), Q1 = { id: "Q1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] };
  const next = html => (signs(html).match(/<a class="next" href="#requests"><span>(.*?)<\/span><b[^>]*>(\d+)<\/b>/) || []).slice(1), inBar = html => (html.match(/<a class="todo" href="#requests">(.*?) ↘/) || [])[1];
  const ticket = (stub, kind, q, how, tail) => `<li class="tn-bad">${stub}<b>HUB</b><small>[lost: ${kind}]</small></${stub.slice(1).split(" ")[0]}><div class="request-body"><div class="q">${q}</div><div class="how">${how}${tail && `<span class="tail">${tail}</span>`}</div></div>`;
  const button = (title, name) => `<button type="button" class="stub opens" data-hub title="${title}" aria-label="${name}">`, en = button("Shows the hub's worktree in Orca", "HUB, open session"), ko = button("Orca에서 HUB의 워크트리를 엽니다", "HUB, 세션 열기");
  const TYPE = 'Open its session and type "continue": it goes on from there.', GOON = 'HUB 세션을 열어 "계속"이라고 입력하면 이어서 진행합니다.';
  const stalled = o => session("stalled", { since: ago(89), say: "N4: ci-green", wakes: { count: 2, at: ago(81) }, ...o }), bad = 'API Error: <img src=x onerror="1">', safe = "API Error: &lt;img src=x onerror=&quot;1&quot;&gt;";
  for (const [lang, o, q, how] of [
    ["en", {}, "The hub has not answered for 1 h 29 min", TYPE], ["ko", {}, "HUB가 1시간 29분째 응답하지 않습니다", GOON],
    ["en", { say: "N4: ci-green · " + bad }, "The hub has not answered for 1 h 29 min: " + safe, TYPE], ["ko", { say: bad }, "HUB가 1시간 29분째 응답하지 않습니다: " + safe, GOON],
    ["en", { cause: "gone" }, "The hub has not answered for 1 h 29 min: its session is closed", "Open a new session and start the hub again."],
    ["ko", { cause: "gone" }, "HUB가 1시간 29분째 응답하지 않습니다: 세션이 닫혔습니다", "새 세션을 열어 허브를 다시 시작해 주세요."],
    ["en", { cause: "silent", say: "N4: ci-green · " + bad }, "The hub has not answered for 1 h 29 min: it says that it works, and gives no sign", "Look at its session: it goes on by itself once its connection is back."],
    ["ko", { cause: "silent" }, "HUB가 1시간 29분째 응답하지 않습니다: 작업 중이라고 하지만 아무 신호가 없습니다", "HUB 세션을 확인해 주세요. 연결이 돌아오면 스스로 이어서 진행합니다."],
  ]) {
    const html = await draw({ lang, decisions: [Q1] }, { ...lag, ...stalled(o) }), [first, second, ...more] = rows(html), [stub, kind, waits, bar] = lang === "en" ? [en, "Check the hub", "2 worker messages not handled yet (N4)", "To do 2"] : [ko, "HUB 확인", "아직 처리하지 않은 작업자 메시지 2건 (N4)", "할 일 2"];
    assert.equal(first, ticket(stub, kind, q, how, waits), `${lang}: ${JSON.stringify(o)}`);
    assert.ok(second.includes("<b>Q1</b>") && !more.length, "the decision stands after it");
    assert.deepEqual([next(html), inBar(html)], [["HUB · " + kind + " ↘", "2"], bar], "the header counts it and names it first");
  }
  const alone = rows(await draw({}, { ...stalled(), focus: undefined }));
  assert.deepEqual(alone, [ticket('<span class="stub">', "Check the hub", "The hub has not answered for 1 h 29 min", TYPE, "")], "no message waits, and no sync serves the stub");
  const stale = await draw({ ask: "Check the reviewer terminal for permission.", workers: [worker("N3", "support")] }, { ...stalled(), workers: { N3: { state: "working", wait: null } } });
  assert.deepEqual([rows(stale).length, next(stale)[1]], [1, "1"], "the stalled hub does not turn a closed terminal prompt into a second task");
  const asks = await draw({ ask: "Approve N3 first" }, stalled());
  assert.deepEqual([rows(asks).length, count(rows(asks)[1], '<div class="q">Approve N3 first</div>'), next(asks)[1]], [2, 1, "2"], "what the hub asks for without a row of its own still stands");
  for (const [why, state, live] of [["late", {}, session("late")], ["waiting", {}, session("waiting")], ["working", {}, session("working")], ["closed", { closed: true }, stalled()], ["the Claude app", { runtime: "claude-app" }, { hubSession: null }]]) {
    const html = await draw(state, live);
    assert.deepEqual([rows(html), next(html)], [[], []], why);
  }
  const lost = rows(await draw({}, { ...stalled(), at: ago(20) }));
  assert.ok(lost.length === 1 && lost[0].includes("<b>SYNC</b>"), "a sync that stopped: the one to-do is about the sync, and says nothing of a session it no longer reads");
});

// The page's own words for a hub that stands at a prompt: the ticket's title by the kind of the prompt, and what helps.
const PROMPTED = {
  ko: { kind: ["입력 대기", "input"], permit: ["권한 요청", "permit"], state: "[input]개발자의 답을 기다리는 중", head: t => `HUB 답변 대기${t}`, time: ["5분째", "<b>5</b>분째"], tail: "아직 처리하지 않은 작업자 메시지 2건 (N4)", bar: n => `할 일 ${n}`,
    text: { "": "HUB가 자기 세션에서 개발자의 답을 기다립니다", permission: "HUB가 자기 세션의 권한 요청 앞에서 기다립니다", question: "HUB가 자기 세션에서 질문하고 답을 기다립니다" },
    how: "HUB 세션을 열어 그 터미널에서 직접 답해 주세요. 답하면 HUB가 이어서 진행합니다. 이 페이지에서는 답할 수 없습니다.", both: " 같은 질문이 아래에도 있으면 HUB 세션에서만 답해 주세요. 그 전에는 HUB가 이 페이지의 답을 읽지 못합니다." },
  en: { kind: ["Input", "input"], permit: ["Access", "permit"], state: "[input]Waiting for your answer", head: t => `HUB waiting for you${t}`, time: ["for 5 min", "for <b>5</b> min"], tail: "2 worker messages not handled yet (N4)", bar: n => `To do ${n}`,
    text: { "": "The hub waits for your answer in its own session", permission: "The hub waits at a permission prompt in its own session", question: "The hub asks you a question in its own session" },
    how: "Open its session and answer in that terminal. The hub then goes on by itself. It cannot be answered on this page.", both: " If the same question stands below too, answer it in the hub's session alone: until then the hub reads no answer from this page." } };
const PROMPT = o => session("waiting", { since: ago(5), say: null, cause: "prompt", ...o }), Q1 = { id: "Q1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] };
const listed = html => ((signs(html).match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").split("</li>").slice(0, -1);
const nextOf = html => (signs(html).match(/<a class="next" href="#requests"><span>(.*?)<\/span><b[^>]*>(\d+)<\/b>/) || []).slice(1), barOf = html => (html.match(/<a class="todo" href="#requests">(.*?) ↘/) || [])[1];

test("a hub at a prompt in its own session is the first to-do: of what kind and for how long, where it is answered and how many messages wait; the card and the header say the same", async () => {
  for (const lang of ["ko", "en"]) for (const file of page.DASHBOARDS) {
    const W = PROMPTED[lang], drawn = (live, state = {}) => page.draw(file, { state: { ...STATE, lang, ...state }, live: { ...LIVE, ...live }, now: NOW }).then(p => page.noFolds(p.html())), at = `${file}, ${lang}`;
    for (const [prompt, [kind, sign]] of [[undefined, W.kind], ["permission", W.permit], ["question", W.kind], ["constructor", W.kind]]) {
      const html = await drawn({ ...lag, ...PROMPT({ prompt }) }), rows = listed(html), text = Object.hasOwn(W.text, prompt || "") ? W.text[prompt || ""] : W.text[""];
      assert.equal(rows.length, 1, at);
      const [, tone, stub, small, q, how, tail] = /^<li class="tn-(\w+)">(<button type="button" class="stub opens" data-hub [^>]*>)<b>HUB<\/b><small>(.*?)<\/small><\/button><div class="request-body"><div class="q">(.*?)<\/div><div class="how">(.*?)<span class="tail">(.*?)<\/span><\/div><\/div>$/.exec(rows[0]) || assert.fail(`${at}: ${rows[0]}`);
      assert.deepEqual([tone, small, q, how, tail], ["do", `[${sign}: ${kind}]`, `${text} · ${W.time[0]}`, W.how, W.tail], `${at}: ${prompt}`);
      assert.match(stub, /aria-label="HUB, /, "the stub opens the session");
      assert.deepEqual([nextOf(html), barOf(html)], [[`HUB · ${kind} ↘`, "1"], W.bar(1)], "counted, and named first in the header");
      assert.deepEqual([html.includes('<div class="rn">'), html.includes('data-ans=')], [false, false], "no card that says there is nothing to do, and nothing to answer with here");
      assert.deepEqual(bodyOf(html), ["s-waiting", body(W.state, text, W.time[1], W.tail)], at);
      assert.equal(headOf(html), `<span class="pill watch">${W.head(" " + W.time[0])}</span>`, at);
    }
    // Just come up, or with no time that Orca gives.
    for (const since of [ago(0), null]) assert.ok(listed(await drawn(PROMPT({ since })))[0].includes(`<div class="q">${W.text[""]}${since ? ` · ${lang === "ko" ? "방금" : "just now"}` : ""}</div>`), `${at}: ${since}`);
    // Before the developer's other to-dos. A question that stands there as a decision too is said to be one thing, answered in the session.
    for (const [prompt, both] of [["question", W.both], ["permission", ""], [undefined, ""]]) {
      const html = await drawn(PROMPT({ prompt }), { decisions: [Q1] }), rows = listed(html);
      assert.deepEqual([rows.length, rows[1].includes("<b>Q1</b>"), nextOf(html)[1]], [2, true, "2"], at);
      assert.ok(rows[0].includes(`<div class="how">${W.how}${both}</div>`), `${at}, ${prompt} beside a decision: ${rows[0]}`);
    }
    const asks = listed(await drawn(PROMPT(), { ask: "Approve N3 first" }));
    assert.deepEqual([asks.length, count(asks[1], '<div class="q">Approve N3 first</div>')], [2, 1], "what the hub asks for without a row of its own still stands");
    assert.ok(listed(await drawn({ ...PROMPT(), focus: undefined }))[0].startsWith('<li class="tn-do"><span class="stub"><b>HUB</b>'), "no sync serves the stub");
  }
});

test("the ticket of a hub at a prompt goes by itself, and no other state has one: an answered prompt, a hub that rests, an older live.js, a sync that stopped, a closed hub", async () => {
  for (const file of page.DASHBOARDS) {
    const p = await page.draw(file, { state: STATE, live: { ...LIVE, ...PROMPT({ prompt: "permission" }) }, now: NOW });
    assert.equal(listed(p.html()).length, 1);
    p.set({ live: { ...LIVE, ...session("working", { say: null }) } });
    await p.tick();
    assert.deepEqual([listed(p.html()).length, nextOf(p.html()), p.html().includes('<div class="rn">')], [0, [], true], `${file}: answered, in the next reading`);
    const plain = body("[wait]Waiting", "Reading the review of N3", "for <b>12</b> min");
    for (const [why, live, state, card] of [["a hub that rests, as an older live.js has a prompt too", session("waiting"), {}, plain], ["a cause this page does not know", session("waiting", { cause: "nap" }), {}, plain],
      ["closed", PROMPT(), { closed: true }], ["the Claude app", { hubSession: null }, { runtime: "claude-app" }]]) {
      const html = (await page.draw(file, { state: { ...STATE, ...state }, live: { ...LIVE, ...live }, now: NOW })).html();
      assert.deepEqual([listed(html), nextOf(html)], [[], []], `${file}: ${why}`);
      if (card) assert.equal(bodyOf(html)[1], card, `${file}: ${why}`);
    }
    const lost = listed((await page.draw(file, { state: STATE, live: { ...LIVE, ...PROMPT(), at: ago(20) }, now: NOW })).html());
    assert.ok(lost.length === 1 && lost[0].includes("<b>SYNC</b>"), `${file}: a sync that stopped has its own to-do in place of the prompt's`);
  }
});

test("the mark and the count have a place for each worker the cap allows, filled for each occupied slot", async () => {
  const seen = async o => {
    const card = cardOf(await draw(o, session("working"), STABLE)), n = piece => count(card, piece);
    return [n('<circle class="nd'), n('<circle class="nd on"'), n('<circle class="ans"'), n('<i class="on"></i>'), n("<i></i>"), (card.match(/<span class="heard">(Slots [^<]*)<\/span>/) || [])[1]];
  };
  assert.deepEqual(await seen({}), [5, 3, 3, 3, 2, "Slots 3/5"], "not the five rows below: one is a review, one rests");
  assert.deepEqual(await seen({ workerCap: 2 }), [2, 2, 2, 2, 0, "Slots 3/2"], "more at work than the cap");
  assert.deepEqual(await seen({ workerCap: undefined }), [3, 3, 3, 0, 0, undefined], "no cap: a place for each one at work");
  // The count stands on the stub, with a box for each place, and the foot's heading says it to who hears the page.
  const ko = cardOf(await draw({ lang: "ko" }, session("working"), STABLE));
  assert.match(ko, /<span class="hb-slots"><span class="n"><b>3<\/b>\/5<\/span><span class="load" aria-hidden="true">(<i class="on"><\/i>){3}(<i><\/i>){2}<\/span><small>슬롯<\/small><\/span>/);
  assert.match(ko, /<span class="heard">슬롯 3\/5<\/span>/);
  const none = cardOf(await draw({ workerCap: undefined, workers: [] }, { ...session("waiting"), discovered: {} }));
  assert.deepEqual([count(none, '<circle class="nd'), count(none, " on"), count(none, '<circle class="ans"')], [1, 0, 0], "nobody at work and no cap: one empty place");
});

test("the foot holds what happened just now, its time apart, and which items occupy slots", async () => {
  const plan = async o => cardOf(await draw(o, session("working"), STABLE)).match(/<dl class="plan">(.*)<\/dl>/)[1];
  const used = ["N1", "N2", "N5"].map(id => `<div><span class="ids"><b>${id}</b></span><small>Title ${id}</small></div>`).join("");
  assert.equal(await plan({}), `<div class="past"><dt>Just now</dt><dd><time>08:43</time><span class="said">N2 opened its pull request</span></dd></div><div class="cur"><dt>In use</dt><dd>${used}</dd></div>`);
  assert.equal(await plan({ lang: "ko", log: ["Started"] }), `<div class="past"><dt>방금</dt><dd><span class="said">Started</span></dd></div><div class="cur"><dt>점유 중</dt><dd>${used}</dd></div>`);
  const idle = { ...session("waiting"), discovered: {} };
  for (const [lang, now, none] of [["en", "In use", "None"], ["ko", "점유 중", "없음"]])
    assert.match(cardOf(await draw({ lang, log: [], workers: [], lanes: [] }, idle, STABLE)), new RegExp(`<dl class="plan"><div class="cur"><dt>${now}</dt><dd><span class="free">${none}</span></dd></div></dl>`));
});

test("on a narrow card the foot's parts are rows of a label and its content with a thin rule over each, and side by side where there is room; what the hub runs takes two lines at most, and a usage limit as many as it needs", () => {
  const all = (name, prop) => RULES.filter(r => r.name === name && r.prop === prop).map(r => [r.at, r.value]), narrow = "@container (max-width: 29.375rem)";
  assert.deepEqual(all(".hb .tk-foot", "container-type"), [["", "inline-size"]], "the card's own width decides, not the page's");
  assert.deepEqual([all(".plan", "display"), all(".hb .plan", "display")], [[["", "flex"]], [[narrow, "block"]]]);
  assert.deepEqual(["display", "grid-template-columns", "border-left", "border-top"].map(p => all(".hb .plan > div", p)), ["grid", "3em minmax(0, 1fr)", "0", "1px solid var(--line)"].map(v => [[narrow, v]]));
  assert.deepEqual(["display", "-webkit-line-clamp", "overflow"].map(p => all(".hb-say", p)[0]), ["-webkit-box", "2", "hidden"].map(v => ["", v]));
  assert.deepEqual(all(".hb-say.whole", "-webkit-line-clamp"), [["", "none"]]);
});

// What the foot says of the items that wait: { next: [[ids, sentence], …, [ids left over]], later: [ids] }, without a group that is not drawn.
const queueOf = html => Object.fromEntries([...cardOf(html).matchAll(/<div class="(soon|later)"><dt>[^<]*<\/dt><dd>(.*?)<\/dd><\/div>/g)].map(([, name, dd]) => {
  const ids = x => [...x.matchAll(/<b>(.*?)<\/b>/g)].map(m => m[1]).join(" ");
  return [name === "soon" ? "next" : name, name === "later" ? ids(dd) : [...dd.matchAll(/<div[^>]*>(.*?)<\/div>/g)].map(([, line]) => [ids(line), ...(line.match(/<small[^>]*>(.*?)<\/small>/) || []).slice(1)])];
}));
const lane = (...items) => ({ name: "Lane", countsAsPr: true, items }), todo = (id, ext, more = {}) => ({ ...item(id, "todo"), ext, ...more });
// The sync works out the same items for its wake about a free place (capacity in sync.cjs): each state drawn here is given to both.
const { capacity = () => ({ next: [] }) } = require(path.join(HUB, "templates", "sync.cjs"));
const waits = async (lanes, state = {}, live = {}) => {
  const page = queueOf(await draw({ workers: [], lanes, ...state }, { ...session("waiting"), discovered: {}, ...live })), ids = (page.next || []).flatMap(([line]) => line.split(" "));
  assert.deepEqual(capacity({ ...STATE, workers: [], lanes, ...state }, live.discovered).next.map(i => i.id).sort(), ids.sort(), "the sync and the page call the same items next");
  return page;
};

test("an item whose predecessors all left todo is next, with what it waits for, and one behind another waiting item is later; the sync says the same", async () => {
  const on = item("N1", "active"), B = todo("N2", "Starts once N1 is merged"), nextB = ["N2", "Starts once N1 is merged"];
  for (const [why, lanes, expected] of [
    ["a chain in a lane", [lane(on, B, todo("N3", "After N2"), todo("N4", "After N3"))], { next: [nextB], later: "N3 N4" }],
    ["the first of a lane", [lane(B)], { next: [nextB] }],
    ["after, across lanes", [lane(on), lane(todo("N2", "Starts once N1 is merged", { after: ["N1"] })), lane(todo("N3", "x", { after: ["N2"] })), lane(todo("N4", "x", { after: "N2" }))], { next: [nextB], later: "N3 N4" }],
    ["the lane is free, after is not", [lane(todo("N9", "Now")), lane(on, todo("N2", "x", { after: ["N1", "N9"] }))], { next: [["N9", "Now"]], later: "N2" }],
    ["after is free, the lane is not", [lane(on), lane(todo("N9", "Now"), todo("N2", "x", { after: ["N1"] }))], { next: [["N9", "Now"]], later: "N2" }],
    ["both are free", [lane(item("N9", "merged"), { ...B, after: ["N1"] }), lane(on)], { next: [nextB] }],
    ["only the one right before it in the lane counts", [lane(todo("N9", "Now"), item("N1", "merged"), B)], { next: [["N9", "Now"], nextB] }],
    ["a started one between two that wait", [lane(todo("N9", "Now"), item("N1", "active"), B, todo("N3", "x"))], { next: [["N9", "Now"], nextB], later: "N3" }],
    ["a parked item, and what comes after it", [{ name: "On hold", countsAsPr: false, items: [todo("N7", "Not in this stage")] }, lane(todo("N2", "x", { after: ["N7"] }))], { later: "N2" }],
    ["an item on hold, and what comes after it", [lane(todo("N7", "x", { hold: "Wait for me" }), todo("N2", "x"))], { later: "N2" }],
    ["an id state.js does not hold", [lane(todo("N2", "Starts once N1 is merged", { after: ["OLD-1", "constructor"] }))], { next: [nextB] }],
    ["two that wait for each other, and one for itself", [lane(todo("N2", "x", { after: ["N3"] })), lane(todo("N3", "x", { after: ["N2"] })), lane(todo("N4", "x", { after: ["N4"] }))], { later: "N2 N3 N4" }],
  ]) assert.deepEqual(await waits(lanes), expected, why);
  for (const status of ["active", "review", "walk", "pr", "ready", "blocked", "merged"]) assert.deepEqual(await waits([lane(item("N1", status), B)]), { next: [nextB] }, "after one in " + status);
  assert.deepEqual(await waits([lane(todo("N1", "Now"), B)]), { next: [["N1", "Now"]], later: "N2" }, "after one in todo");
  // The sync found N1 at work before the hub recorded it: it stands in "now", and what waits for it is next.
  assert.deepEqual(await waits([lane(todo("N1", "Now"), B)], {}, { discovered: { N1: {} } }), { next: [nextB] });
});

test("next has a line for each sentence, up to three and then ids alone, and says where the reason is missing", async () => {
  const each = (...a) => a.map(([id, ext]) => lane(todo(id, ext)));
  assert.deepEqual(await waits(each(["N5", "After N6"], ["N8", "After N1"], ["N7", " After N6 "])), { next: [["N5 N7", "After N6"], ["N8", "After N1"]] }, "one sentence, one line, where its first item stands");
  assert.deepEqual(await waits(each(["N1", "A"], ["N2", "B"], ["N3", "C"])), { next: [["N1", "A"], ["N2", "B"], ["N3", "C"]] });
  assert.deepEqual(await waits(each(["N1", "A"], ["N2", "B"], ["N3", "C"], ["N4", "D"], ["N5", "E"], ["N6", "D"], ["N7", "A"])), { next: [["N1 N7", "A"], ["N2", "B"], ["N3", "C"], ["N4 N5 N6"]] }, "in the order of state.js");
  for (const [lang, next, later, none] of [["en", "Next", "Later", "No reason written yet"], ["ko", "다음", "그 뒤", "아직 이유가 적히지 않았습니다"]]) {
    const html = cardOf(await draw({ lang, workers: [], lanes: [lane(todo("N1", "A"), todo("N2", "B")), lane(todo("N3")), lane(todo("N4", " "))] }, { ...session("working"), discovered: {} }, STABLE));
    assert.ok(html.endsWith(`<div class="soon"><dt>${next}</dt><dd><div><span class="ids"><b>N1</b></span><small>A</small></div><div><span class="ids"><b>N3</b> <b>N4</b></span><small class="gap">${none}</small></div></dd></div><div class="later"><dt>${later}</dt><dd><div class="rest"><b>N2</b></div></dd></div></dl></div></div>`), html);
  }
  // A line wraps, and no rule for another part of the page reaches these classes: the header has a .next of its own.
  assert.match(PAGE_CSS, /\n\.plan \{ display: flex; flex-wrap: wrap;[^\n]*\.plan > div \{[^}]*min-width: 0;/);
  // "Just now" and the reasons hold sentences, the other two ids: they get the width, and all four still stand side by side at 940 px (about 77ch).
  const [ids, past, soon] = [">? ?div", "\\.past", "\\.soon"].map(part => Number((PAGE_CSS.match(new RegExp(`\\.plan ${part} \\{[^}]*flex: \\d 1 (\\d+)ch`)) || [])[1]));
  assert.ok(past >= 2 * ids && soon > past && past + soon + 2 * ids <= 77, `${ids}, ${past}, ${soon}`);
  // An id keeps its line (VERA-305 has a hyphen), its column is never narrower than it, and one wider than the foot is made smaller (fitIds, tested with the first columns).
  assert.match(PAGE_CSS, /\n\.plan dd b \{ display: inline-block; white-space: nowrap;/);
  assert.match(PAGE_CSS, /\n\.plan [^\n]*\.plan \.cur, \.plan \.later \{ min-width: min-content; \} \.plan \.cur dd, \.plan \.later dd \{ max-width: calc\(100cqi - 30px\); \}/);
  assert.deepEqual(PAGE_CSS.match(/[^{}\n]*\.(soon|later|gap)\b[^{}]*\{/g).filter(rule => !rule.trim().startsWith(".plan ")), []);
});

test("what waits comes from state.js alone, and a group with no item is not drawn, nor is either once the hub is closed", async () => {
  const lanes = [lane(item("N1", "active"), todo("N2", "After N1"), todo("N3", "After N2"))], both = { next: [["N2", "After N1"]], later: "N3" };
  for (const [why, state, live] of [["the Claude app", { runtime: "claude-app" }, { hubSession: null }], ["a session Orca does not list", {}, { hubSession: null }], ["a sync that stopped", {}, { at: ago(20) }]]) assert.deepEqual(await waits(lanes, state, live), both, why);
  assert.deepEqual(await waits([lane(item("N1", "active"))]), {});
  assert.doesNotMatch(await draw({ closed: true, lanes }, session("working")), /class="(soon|later)"/);
});

test("with no session to trust the card shows what state.js holds, with no duration and no motion", async () => {
  const stale = { at: ago(20), stateAt: ago(21), ...session("working") };
  for (const [why, live, at, state] of [["a session Orca does not list", { hubSession: null }, "4 min ago"], ["the Claude app", { hubSession: null, focus: undefined }, "4 min ago", { runtime: "claude-app" }],
    ["a sync that stopped", stale, "2026-12-24 08:20"], ["a state of a newer sync", session("dreaming"), "4 min ago"]]) {
    const html = await draw(state, live);
    assert.deepEqual(bodyOf(html), ["s-none", body("Last updated " + at, "")], why);
    assert.equal(headOf(html), "Hub updated " + at, why + ": the header");
    assert.deepEqual(bodyOf(await draw({ ...state, ask: "Approve N3 first" }, live)), ["s-none", body("Waiting for your answer", "")], why);
  }
  const cleared = await draw({ ask: "Check the reviewer terminal for permission.", workers: [worker("N3", "support")] }, { hubSession: null, workers: { N3: { state: "working", wait: null } } });
  assert.deepEqual(bodyOf(cleared), ["s-none", body("Last updated 4 min ago", "")], "the closed prompt does not imply the hub is waiting for an answer");
  for (const [ask, decisions, words, times] of [["N3 먼저", [], "개발자의 답을 기다리는 중", 1], ["N3 먼저", [{ id: "Q1", status: "open", text: "순서?" }], "개발자의 답을 기다리는 중", 0], ["", [], "마지막 갱신 4분 전", 0]]) {
    const html = await draw({ lang: "ko", ask, decisions }, { hubSession: null });
    assert.deepEqual([bodyOf(html), count(html, "N3 먼저")], [["s-none", body(words, "")], times], "the to-do section shows the question, the card never repeats it");
  }
});

// The page without the summary buttons of flow-summary: with no lane summarized they are all that it adds to a lane's band.
const noSummary = html => html.replace(/<button type="button" class="sm-b[^"]*" data-sum[^>]*>.*?<\/button>/g, "");

test("a live.js of an older sync draws no card and a list without a trunk, and a closed hub has neither", async () => {
  const counted = /HUB: 2 unhandled messages · oldest 6 min ago/;
  const before = await draw({}, lag);
  assert.equal(noSettings(before), await draw({}, lag, { file: path.join(__dirname, "..", "skills", "hub", "templates", "dashboard.html") }), "Stable's page draws the same");
  assert.match(before, /<div class="sec-b"><div class="wn"><p class="wn-h">Workers 5<span>.*?<\/span><\/p><div class="wn-row /);
  assert.equal(listOf(before)[1], "Workers 5<span>0 working · 2 waiting · 3 unknown</span>");
  assert.match(before, counted);
  assert.doesNotMatch(await draw({}, { ...lag, ...session("late") }), counted, "the card names them, and the header has the hub's state");
  const app = await draw({ runtime: "claude-app" }, { ...lag, hubSession: null });
  assert.match(app, counted, "the header, where the page does not know the hub's state");
  assert.match(cardOf(app), /<div class="hb-say whole">2 worker messages not handled yet \(N4\) · oldest 6 min ago<\/div>/, "and the card");
  assert.doesNotMatch(app, /hb-woke/, "which names them once");
  assert.doesNotMatch(await draw({ closed: true }, session("working")), /class="tk hb|HUB working|class="wn/, "the last live.js of a closed hub still says that it works");
});

test("the HUB's stub asks the sync for the hub's own session, and is no button where no sync serves it", async () => {
  const stub = html => cardOf(html).match(/^<div class="tk hb s-\w+" role="group" aria-label="HUB">(<[^>]*>)<b>HUB<\/b><svg class="mk"/)[1];
  for (const [lang, title, name] of [["en", "Shows the hub's worktree in Orca", "HUB, open session"], ["ko", "Orca에서 HUB의 워크트리를 엽니다", "HUB, 세션 열기"]])
    assert.equal(stub(await draw({ lang }, session("working"))), `<button type="button" class="tk-stub opens" data-hub title="${title}" aria-label="${name}">`);
  for (const [why, state, live] of [["no sync", {}, { focus: undefined }], ["a sync that stopped", {}, { at: ago(20) }], ["no worktree", { hubWorktree: "" }, {}], ["the Claude app", { runtime: "claude-app" }, {}]])
    assert.equal(stub(await draw(state, { ...session("waiting"), ...live })), '<div class="tk-stub">', why);
  for (const [ok, fail, name] of [[true, undefined, "HUB, open session"], [false, "Could not open", "HUB, Could not open"]]) {
    const calls = [], b = { dataset: {}, name: "HUB, open session", setAttribute(k, v) { if (k === "aria-label") this.name = v; } };
    await draw({}, session("working"), { click: b, fetch: async (url, init) => { calls.push([url, init.method]); return { ok, status: ok ? 204 : 404 }; } });
    assert.deepEqual([calls, b.dataset.fail, b.name, b.disabled], [[[`http://127.0.0.1:4321/focus-hub?t=${TOKEN}`, "POST"]], fail, name, !ok]);
  }
});

test("POST /focus-hub shows the worktree state.js holds for the hub, and an item named HUB keeps its own", { timeout: 120000 }, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-hub-card-"))), log = path.join(dir, "calls"), put = s => { fs.writeFileSync(path.join(dir, "s.tmp"), `window.HUB_STATE = ${JSON.stringify({ v: 2, lanes: [], workers: [{ item: "HUB", tone: "active", path: "/w/item" }], ...s })};\n`); fs.renameSync(path.join(dir, "s.tmp"), path.join(dir, "state.js")); };
  fs.writeFileSync(path.join(dir, "orca"), `#!/bin/sh\necho "$*" >> "${log}"\necho '{}'\n`, { mode: 0o755 });
  fs.copyFileSync(path.join(HUB, "templates", "sync.cjs"), path.join(dir, "sync.cjs"));
  put({ hubWorktree: "/w/the hub" });
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: dir }, stdio: "ignore" });
  atEnd(t, async () => { kid.kill("SIGKILL"); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const focus = await until("focus in live.js", () => { const ctx = { window: {} }; try { vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); } catch {} return (ctx.window.HUB_LIVE || {}).focus; });
  const ask = async (where, method = "POST") => (await fetch(`http://127.0.0.1:${focus.port}${where}`, { method })).status, mine = `/focus-hub?t=${focus.token}`;
  const shown = () => fs.readFileSync(log, "utf8").split("\n").filter(l => l.startsWith("worktree activate"));
  assert.deepEqual([await ask(mine), await ask(`/focus/HUB?t=${focus.token}`)], [204, 204]);
  assert.deepEqual(shown(), ["worktree activate --worktree path:/w/the hub --json", "worktree activate --worktree path:/w/item --json"]);
  assert.deepEqual([await ask("/focus-hub"), await ask(`/focus-hub?t=${"0".repeat(32)}`), await ask(mine, "GET")], [403, 403, 405], "no token, another token, no POST");
  for (const [why, state] of [["no hubWorktree", {}], ["a path that is not absolute", { hubWorktree: "w/hub" }], ["the Claude app", { hubWorktree: "/w/the hub", runtime: "claude-app" }]]) { put(state); assert.equal(await ask(mine), 404, why); }
  assert.equal(shown().length, 2, "no refused request ran the command");
});

// The rows of the list: [the id, its tone, whether it is at work (a yellow stub and branch), its stub's tag].
const rowsOf = html => [...html.matchAll(/<div class="wn-row t-(\w+)( on)?">(<(\w+)(?: type="button")? class="wn-id[^>]*>)<b>([^<]*)<\/b><\/\4>/g)].map(m => [m[5], m[1], !!m[2], m[3]]);
// The heading of the list, its counts read back as words: each count is a sign that says the words, and the number beside it, which a screen reader skips.
const COUNT_SIGNS = { run: /working|작업 중/, wait: /waiting|대기/, late: /to check|확인 필요/, lost: /unknown|미확인/ };
const listOf = html => (signs(html).match(/<div class="(wn[^"]*)"><p class="wn-h">(.*?)<\/p>/) || []).slice(1).map((x, k) => k ? x.replace(/<span>((?:<span class="cnt">.*?<\/span>)+)<\/span>$/, (_, parts) => `<span>${parts.split(/(?<=<\/span>)(?=<span)/).map(part => {
  const [, sign, words, n] = part.match(/^<span class="cnt">\[([a-z]+): ([^\]]*)\]<b aria-hidden="true">(\d+)<\/b><\/span>$/) || [];
  assert.ok(COUNT_SIGNS[sign]?.test(words) && words.match(/\d+/)[0] === n, "a count's sign, words and number agree: " + part);
  return words;
}).join(" · ")}</span>`) : x);
const PAGE_CSS = fs.readFileSync(PAGE, "utf8").match(/<style>([\s\S]*?)<\/style>/)[1];
// Every rule of the page with the blocks it stands in, so that a number in a media query counts too.
const RULES = [], open = [];
for (const [, text, brace] of PAGE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*)([{}])/g)) {
  if (brace === "{") { open.push(text.trim()); continue; }
  const name = open.pop();
  if (!name.startsWith("@")) for (const d of text.split(";")) RULES.push({ name, at: open.join(" "), prop: d.split(":")[0].trim(), value: d.slice(d.indexOf(":") + 1).trim() });
}
const the = (name, prop) => RULES.filter(r => r.name === name && r.prop === prop).map(r => [r.at, r.value]);

test("the workers hang on the card under a heading that says how many work and how many wait, and only one at work is yellow", async () => {
  const runs = { state: "working", at: ago(1) }, prompt = { ...runs, wait: "Allow push?" }, more = { workers: [...STATE.workers, worker("N6", "done")] };
  const draws = async (state, live, lang = "en") => { const html = await draw({ lang, ...state }, { ...session("working"), ...live }); return [listOf(html), rowsOf(html).map(r => r.slice(0, 3).join(" "))]; };
  // N6 is cleaned up. N4 reported and watches CI again: something runs, and it takes no place under the cap. N1 has not reported, so it keeps its place.
  assert.deepEqual(await draws(more, { workers: { N1: runs, N4: runs } }), [["wn tree s-working", "Workers 5<span>2 working · 1 waiting · 2 unknown</span>"], ["N1 clay true", "N4 clay true", "N3 watch false", "N5 clay false", "N2 clay false"]]);
  assert.deepEqual(await draws(more, { workers: { N2: prompt, N4: { ...prompt, wait: "Allow rm?" } } }, "ko"), [["wn tree s-working", "작업자 5<span>0명 작업 중 · 3명 대기 · 2명 미확인</span>"], ["N2 bad false", "N4 bad false", "N3 watch false", "N5 clay false", "N1 clay false"]], "at a prompt first; it keeps its place under the cap");
  const quiet = { workers: [worker("N3", "support"), worker("N4", "support")] }, none = { discovered: {} };
  assert.deepEqual(await draws(quiet, none), [["wn tree s-working", "Workers 2<span>0 working · 2 waiting</span>"], ["N3 watch false", "N4 idle false"]]);
  assert.deepEqual((await draws(quiet, none, "ko"))[0][1], "작업자 2<span>0명 작업 중 · 2명 대기</span>");
  assert.deepEqual((await draws({ workers: [worker("N1", "active")], lanes: [{ name: "Lane", items: [item("N1", "active")] }] }, none))[0][1], "Workers 1<span>0 working · 1 unknown</span>");
  assert.deepEqual(await draws({ workers: [worker("N1", "done")], lanes: [] }, none), [[], []], "nobody left: no heading over nothing");
  // The trunk has the hub's tone, also where the card does not know the state, and in the agents section the count against the cap stands on the card alone
  // (header-now says it once more in the header, while there is no to-do).
  assert.deepEqual((await draws({}, { hubSession: null }))[0][0], "wn tree s-none");
  assert.equal(count((await draw({}, session("late"))).match(/<section class="sec" id="agents"[\s\S]*?<\/section>/)[0], "3/5"), 1);
  const rules = PAGE_CSS.split("\n").filter(l => /^\.(wn|tree)\b/.test(l) && !l.startsWith(".wn-dot")).join("\n").match(/[^{}]+\{[^}]*\}/g), of = color => rules.filter(r => r.includes(`var(--${color})`)).map(r => r.split("{")[0].trim());
  assert.ok(of("clay").length && of("clay").every(sel => sel.includes(".wn-row.on")), "yellow only at work: " + of("clay"));
  assert.ok(of("bad").length && of("bad").every(sel => sel.includes(".t-bad")), "red only at a prompt: " + of("bad"));
});

test("the card names reserved slots independently of activity, also while the sync still has one the hub just recorded, or found the one after a cleaned-up worker", async () => {
  const seen = async (state, live) => {
    const html = await draw(state, { ...session("working"), ...live }), card = cardOf(html);
    return [Number(card.match(/Slots (\d+)\/5/)[1]), count(card, '<circle class="nd on"'), [...card.matchAll(/<b>(N\d)<\/b>/g)].map(m => m[1]).sort(), Number(listOf(html)[1].match(/(\d+) working/)[1]), rowsOf(html).filter(r => r[2]).map(r => r[0]).sort()];
  };
  const reserved = (...ids) => [ids.length, ids.length, ids, 0, []], lane = (...items) => [{ name: "Lane", items }], runs = { state: "working", at: ago(1), say: "Starts over" };
  assert.deepEqual(await seen({ workers: [...STATE.workers, worker("N5", "active")] }), reserved("N1", "N2", "N5"), "recorded, and still in the sync's list for a cycle");
  assert.deepEqual(await seen({}, { workers: { N1: runs, N4: runs } }), [3, 3, ["N1", "N2", "N5"], 2, ["N1", "N4"]], "the count of those that run is the rows that run, one of them without a slot");
  const next = { workers: [worker("N1", "active"), { ...worker("N5", "done"), path: "/w/old", state: "Cleaned up" }], lanes: lane(item("N1", "active"), item("N5", "active")) };
  assert.deepEqual(await seen(next), reserved("N1", "N5"), "found after the first worker of N5 was cleaned up");
  const row = (await draw(next, { ...session("working"), workers: { N5: runs } })).match(/<div class="wn-row[^>]*><[^>]*><b>N5<.*?<\/div><\/div>/)[0];
  assert.match(row, /Starts over/); assert.doesNotMatch(row, /Cleaned up|data-focus/, "it does not open the worktree of the worker before it");
  assert.deepEqual(await seen({ ...next, lanes: lane(item("N1", "active"), item("N5", "merged")) }), reserved("N1"), "of a merged item: in neither");
});

test("a row says the worker's sentence and age beside its dot, without the tool it runs, and its id opens the session as the HUB's stub does", async () => {
  const at = (runtime, focus = LIVE.focus, o = {}) => draw({ runtime, workers: [{ ...worker("N1", "active"), path: "/w/n1", session: "local_n1" }, worker("N4", "support")] }, { ...session("working"), discovered: {}, focus, workers: { N1: { state: "working", at: ago(1), say: "Writes the test", tool: "Bash: node --test" } }, ...o });
  const html = await at(), name = 'aria-label="N1, open session"';
  assert.match(signs(html), /<\/button><div class="wn-main"><div class="wn-text"><span class="wn-dot run" role="img" aria-label="Running" title="Running">\[run\]<\/span><b class="wn-what">Title N1<\/b><span class="wn-say">Writes the test<\/span><\/div><span class="wn-age">1 min ago<\/span><\/div><\/div>/);
  const button = `<button type="button" class="wn-id opens" data-focus="N1" title="Shows this worker's worktree in Orca" ${name}>`, link = `<a class="wn-id opens" href="claude://code/continue?session=local_n1" title="Opens this worker's session in the Claude app" ${name}>`;
  for (const [why, page, tag] of [["Orca", html, button], ["the Claude app", await at("claude-app"), link], ["the Claude app, a sync that stopped", await at("claude-app", null, { at: ago(20) }), link], ["no sync serves it", await at(undefined, null), '<span class="wn-id">'], ["a sync that stopped", await at(undefined, LIVE.focus, { at: ago(20) }), '<span class="wn-id">']])
    assert.deepEqual(rowsOf(page).filter(r => r[0] !== "N3").map(r => r[3]), [tag, '<span class="wn-id">'], why + "; N4 has no path and no session");
  assert.doesNotMatch(html, /class="wn-open"|class="wn[^"]*"[^>]* href="#i-/, "no control of its own, and no jump: the numbers of the status section lead to the cards");
  assert.match(html, /<span class="ids"><a class="chip" href="#i-N1">N1<\/a>/);
  assert.match(PAGE_CSS, /\n\.wn-age \{ min-width: 0; \}/, "a long age (Worker stopped 1439 min) wraps in a row of 340 px");
  assert.match(PAGE_CSS, /\.wn-id\[data-fail\] \{ padding-bottom: 3rem; \}/, "room for the three lines of the English words at 340 px");
  for (const [ok, fail, said] of [[true, undefined, "N1, open session"], [false, "Could not open", "N1, Could not open"]]) {
    const calls = [], b = { dataset: { focus: "N1" }, textContent: "N1", name: "N1, open session", matches: q => q.includes(".opens"), setAttribute(k, v) { if (k === "aria-label") this.name = v; } };
    await draw({}, session("working"), { click: b, fetch: async (url, init) => { calls.push([url, init.method]); return { ok, status: ok ? 204 : 404 }; } });
    assert.deepEqual([calls, b.textContent, b.dataset.fail, b.name, b.disabled], [[[`http://127.0.0.1:4321/focus/N1?t=${TOKEN}`, "POST"]], "N1", fail, said, !ok]);
  }
});

test("a worker on the HUB card does not run, or stay on one step, from a reading that orca worktree ps no longer renews", async () => {
  const row = async o => (await draw({ workers: [worker("N1", "active")], lanes: [{ name: "Lane", items: [item("N1", "active")] }] }, { ...session("working"), discovered: {}, workers: { N1: { state: "working", at: ago(40), say: "Writes the test" } }, ...o })).replace(/<svg class="si .*?<use href="#ph-([a-z]+)".*?<\/svg>/g, "[$1]").match(/<span class="wn-dot (\w+)" role="img" aria-label="([^"]*)" title="[^"]*">\[([a-z]+)\]<\/span>.*?<span class="wn-say">(.*?)<\/span>.*?<span class="wn-age">(.*?)<\/span>/).slice(1);
  assert.deepEqual(await row({}), ["run", "Running", "run", "Writes the test", "Same step for 40 min"]);
  assert.deepEqual(await row({ workersStale: true }), ["rest", "Activity unknown", "lost", "At it", "40 min ago"]);
});

test("a row names its item's work in short and under it what happens now: the hub's own sentence while the item is in review", async () => {
  const said = async (items, live = {}, lang = "en", workers = items.map(i => worker(i.id, "active"))) => [...signs(await draw({ lang, workers, lanes: [lane(...items)] }, { ...session("working"), discovered: {}, ...live })).matchAll(/<div class="wn-text"><span class="wn-dot[^>]*>\[[a-z]+\]<\/span>(.*?)<\/div><span class="wn-age/g)].map(m => m[1]);
  const row = (title, does) => (title && `<b class="wn-what">${title}</b>`) + `<span class="wn-say">${does}</span>`, N3 = o => ({ ...item("N3", "review"), ...o }), prompt = { workers: { N3: { state: "working", at: ago(1), wait: "Allow push?" } } };
  for (const [lang, status, asks] of [["en", "In review", /<span class="wn-say">[^<]*Allow push\?/], ["ko", "리뷰 중", /<span class="wn-say">[^<]*Allow push\?/]]) {
    assert.deepEqual(await said([item("N1", "active")], { workers: { N1: { state: "working", at: ago(1) } } }, lang), [row("Title N1", "At it")], "at work");
    assert.deepEqual(await said([N3({ ext: " The second review runs " })], {}, lang), [row("Title N3", "The second review runs")], "in review: the item's ext");
    for (const ext of [undefined, "", " "]) assert.deepEqual(await said([N3({ ext })], {}, lang), [row("Title N3", status)], "no ext: the status");
    const [asked] = await said([N3({ ext: "The second review runs" })], prompt, lang);
    assert.match(asked, asks); assert.ok(asked.startsWith('<b class="wn-what">Title N3</b>') && !asked.includes("second review"), "a prompt is what the developer must see");
  }
  assert.deepEqual(await said([{ ...item("N1", "active"), title: undefined, ext: "x" }]), [row("", "At it")], "no title: one line, and ext is for a review");
  dot(signs(await draw({ workers: [worker("N1", "active")], lanes: [lane({ ...item("N1", "active"), title: undefined })] }, { ...session("working"), discovered: {} })), "lost");
  assert.deepEqual(await said([], {}, "en", [worker("N9", "support")]), [row("", "At it")], "a worker without its item");
  const of = (name, prop) => RULES.filter(r => r.name === name && r.prop === prop).map(r => r.value).join();
  assert.deepEqual(["overflow", "white-space", "text-overflow", "overflow-wrap"].map(p => of(".wn-what", p)), ["", "", "", "anywhere"], "the whole title, on as many lines as it takes, and never cut");
  assert.equal(of(".wn-say", "grid-column"), "2", "under the title, not under the dot");
});

// The summary card of a page, up to the stages under it, and its mark, whose dots have a test of their own.
const sumOf = html => (html.match(/<div class="sec-b">(<div class="tk sum">[\s\S]*?)\n<div class="track"/) || [])[1], DOTS = /<svg class="mk" viewBox="0 0 60 60" aria-hidden="true">((?:<circle [^>]*>)+)<\/svg>/;
const two = n => String(n).padStart(2, "0"), hm = min => { const d = new Date(NOW - min * 60000); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

test("the summary has the HUB card's shape: its name, a mark and the time on the stub, a lead and the other sentences, and the hub's own decisions in a foot", async () => {
  const own = [{ id: "D1", by: "hub", status: "answered", text: "Order?", answer: "N1 first" }], sum = async (state, live) => (sumOf(await draw({ autonomy: "high", ...state }, live)) || "").replace(DOTS, "<mark>");
  const card = (name, at, lines, foot = "") => `<div class="tk sum"><div class="tk-stub"><b>${name}</b><mark><small>${at}</small></div>${lines.length ? `<div class="tk-body">${lines.map((x, k) => `<p${k ? "" : ' class="lead"'}>${x}</p>`).join("")}</div>` : ""}${foot}</div>`;
  const S3 = ["N3 grew.", "N5 follows.", "N6 waits."], foot = said => `<div class="tk-foot"><a href="#decided">${said}</a></div>`, en = foot("The hub decided 1 question on its own."), ko = foot("허브가 스스로 정한 것이 1건 있습니다."), at = `as of <b>${hm(4)}</b>`;
  for (const n of [1, 2, 3]) assert.equal(await sum({ summary: S3.slice(0, n) }), card("Summary", at, S3.slice(0, n)), n + " and no decision: no foot");
  assert.equal(await sum({ summary: S3, decisions: own }), card("Summary", at, S3, en));
  assert.equal(await sum({ lang: "ko", summary: S3, decisions: own }), card("요약", `<b>${hm(4)}</b> 기준`, S3, ko));
  assert.equal(await sum({ lang: "ko", decisions: own }), card("요약", `<b>${hm(4)}</b> 기준`, [], ko), "no sentence");
  assert.equal(await sum({}), "", "nothing to say: no card");
  assert.equal(await sum({ autonomy: "low", decisions: own }), "", "that line is for a hub at high");
  // Another day is named, and without a live sync the time is the one the hub typed.
  const day = new Date(NOW - 3 * 864e5), date = `${two(day.getMonth() + 1)}/${two(day.getDate())} ${hm(0)}`;
  assert.equal(await sum({ summary: ["A"] }, { stateAt: day.toISOString() }), card("Summary", `as of <b>${date}</b>`, ["A"]));
  assert.equal(await sum({ lang: "ko", summary: ["A"] }, { stateAt: day.toISOString() }), card("요약", `<b>${date}</b> 기준`, ["A"]));
  const typed = new Date(NOW - 50 * 60000), text = `${typed.getFullYear()}-${two(typed.getMonth() + 1)}-${two(typed.getDate())} ${hm(50)}`;
  for (const [updatedAt, said] of [[text, hm(50)], ["a while ago", "a while ago"]]) assert.equal(await sum({ summary: ["A"], updatedAt }, { stateAt: null }), card("Summary", `as of <b>${said}</b>`, ["A"]));
});

test("the summary's mark has a dot for each PR item, as many filled as are merged, that stand apart inside the mark", async () => {
  const dots = async statuses => [...((sumOf(await draw({ summary: ["A"], lanes: [lane(...statuses.map((s, k) => item("N" + (k + 1), s)))] })).match(DOTS) || [])[1] || "").matchAll(/<circle class="nd( on)?" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"\/>/g)].map(([, on, ...at]) => [!!on, ...at.map(Number)]);
  for (const n of [1, 9, 15]) for (const done of new Set([0, Math.floor(n / 3), n])) {
    const seen = await dots(Array.from({ length: n }, (_, k) => k >= n - done ? "merged" : k % 2 ? "active" : "todo")), why = `${done} of ${n} merged`;
    assert.deepEqual(seen.map(d => d[0]), Array.from({ length: n }, (_, k) => k < done), why);
    for (const [k, [, x, y, r]] of seen.entries()) {
      assert.ok(r >= 3 && [x, y].every(v => v - r >= 0 && v + r <= 60), `${why}: dot ${k} at ${x} ${y}, ${r}`);
      for (const [, x2, y2] of seen.slice(0, k)) assert.ok(Math.hypot(x - x2, y - y2) >= 2 * r + 3, `${why}: dot ${k} touches another`);
    }
  }
  assert.deepEqual(await dots([]), [], "no PR item: no mark");
});

test("the summary wears the band's colour as a waiting HUB card does, and only its lead is bold with the rule in that colour", () => {
  const of = (sel, prop) => RULES.filter(r => r.name.split(",").some(x => sel.test(x.trim())) && r.prop === prop).map(r => r.value), lead = /^\.sum \.lead$/, line = /^\.sum p$/;
  assert.deepEqual([of(/\.sum$/, "--tone"), of(/^\.sum .*\.tk-stub$/, "background"), of(/^\.sum .*\.tk-stub$/, "color")], [[], [], []], "the tone and the stub of every card, whose first is the band");
  assert.deepEqual(of(/^\.tk$/, "--tone"), ["var(--band)"]);
  assert.deepEqual([of(line, "border-left"), of(lead, "border-left-color"), of(line, "color")], [["2px solid var(--line)"], ["var(--band)"], ["var(--text-2)"]]);
  assert.match(of(lead, "font").join(), /^800 /);
  assert.deepEqual(RULES.filter(r => /\.sum p\b/.test(r.name) && /^font/.test(r.prop) && /\b([6-9]00|bold)\b/.test(r.value)), [], "the others are quieter");
  // The stub is often higher than one short sentence, or than the hub's line alone: a rule stays as long as its sentence, and the line stands in the middle.
  assert.deepEqual([of(/^\.sum \.tk-body$/, "align-content"), of(/^\.sum \.tk-stub \+ \.tk-foot$/, "grid-row"), of(/^\.sum \.tk-stub \+ \.tk-foot$/, "align-self")], [["center"], ["1 / span 2"], ["center"]]);
});

// The track of a page: for each station its classes, count, name and chips, and the colour of the signal that leaves it. What a screen reader does
// not hear is hidden from it, and the rest stands in this order.
const trackOf = html => (html.match(/<div class="track" role="list" style="--n: \d+">[\s\S]*?(?=<\/div><\/section>)/) || [""])[0];
const STATION = /<div class="stage ([^"]*)" role="listitem" style="--at: (\d+)"><i class="stn" aria-hidden="true"><\/i><b class="n">(\d+)<\/b><div class="what"><span class="lbl">\[([a-z]+)(~?)\]([^<]*)<\/span><span class="ids">(.*?)<\/span><\/div><\/div>(?:<i class="beam ([^"]*)" aria-hidden="true" style="--at: (\d+)"><\/i>)?/g;
const STAGE_SIGNS = { todo: "todo", active: "run", review: "review", walk: "approve", pr: "ci", ready: "ready", merged: "merged", blocked: "blocked" };
const stationsOf = page => {
  const html = signs(page);
  const track = trackOf(html), all = [...track.matchAll(STATION)];
  assert.equal(track.replace(STATION, ""), `<div class="track" role="list" style="--n: ${all.length}"></div>`, "nothing else on the track");
  all.forEach(([, , at, , , , , , beam, from], k) => assert.deepEqual([at, from], [String(k + 1), beam && String(k + 1)], "its place, and the place its signal leaves"));
  for (const [, cls, , , sign, still] of all) assert.deepEqual([sign, !!still], [STAGE_SIGNS[cls.match(/^t-(\w+)/)[1]], cls.includes(" zero")], "the stage's sign, still where nothing is: " + cls);
  return all.map(([, cls, , n, , , name, chips, beam]) => [cls, Number(n), name, chips.replace(/<a class="chip" href="#i-([\w-]+)">\1<\/a>/g, "$1 ").trim(), ...(beam ? [beam] : [])]);
};

test("the stages stand on one track: a station for each, with its count, its name and the ids there as chips that open their cards, and a signal from each one at work", async () => {
  // N5 is in todo and its worker was just found, N6 and N7 wait for the developer below medium and not at high, and N9 is blocked after it reached its pull request.
  const lanes = [lane(item("N1", "active"), item("N2", "active"), item("N3", "review"), item("N4", "pr"), item("N5", "todo")), lane(item("N6", "walk"), item("N7", "ready"), item("N8", "merged"), item("N9", "blocked"), item("N10", "todo"))];
  const en = ["Waiting", "Implementation", "Review", "Walkthrough waiting", "PR open · CI", "Ready to merge", "Merged", "Blocked"], ko = ["대기", "구현 단계", "독립 리뷰", "워크스루 대기", "PR 열림·CI", "병합 준비됨", "병합됨", "막힘"];
  const at = (names, you) => [["t-todo", 1, names[0], "N10"], ["t-active at-work", 3, names[1], "N1 N2 N5", "t-active"], ["t-review at-work", 1, names[2], "N3", "t-review"], ["t-walk" + you, 1, names[3], "N6"],
    ["t-pr at-work", 1, names[4], "N4", "t-pr"], ["t-ready" + you, 1, names[5], "N7"], ["t-merged", 1, names[6], "N8"], ["t-blocked you", 1, names[7], "N9"]];
  for (const [lang, names] of [["en", en], ["ko", ko]]) for (const [autonomy, you] of [["low", " you"], ["high", ""]])
    assert.deepEqual(stationsOf(await draw({ lang, autonomy, lanes }, { workers: { N1: { state: "working", at: ago(1) } } })), at(names, you), `${lang} ${autonomy}`);
  // An empty station is hollow and sends nothing, also between two at work; without a blocked item there is no station for one.
  const few = async (...items) => stationsOf(await draw({ lanes: [lane(...items)] }, { discovered: {} }));
  assert.deepEqual(await few(item("N1", "pr"), item("N2", "merged")), en.slice(0, 7).map((name, k) => [["t-todo zero", 0, name, ""], ["t-active zero", 0, name, ""], ["t-review zero", 0, name, ""], ["t-walk zero", 0, name, ""], ["t-pr at-work", 1, name, "N1", "t-pr"], ["t-ready zero", 0, name, ""], ["t-merged", 1, name, "N2"]][k]));
  assert.deepEqual((await few()).map(s => [s[0].endsWith(" zero"), s[1], s.length]), Array(7).fill([true, 0, 4]), "no item at all");
  // An id that no card can carry is a chip with no link, and text.
  const bad = '<img src=x onerror="1">', odd = trackOf(await draw({ lanes: [lane(item(bad, "active"))] }, { discovered: {} }));
  assert.deepEqual([odd.includes("<img"), count(odd, '<span class="chip">&lt;img src=x onerror=&quot;1&quot;&gt;</span>')], [false, 1]);
});

test("the track takes its colours and its line from its stations at every page width, moves only for who did not ask for less motion, and the tiles are gone", () => {
  const page = fs.readFileSync(PAGE, "utf8");
  assert.deepEqual([page.includes('class="stages"'), RULES.filter(r => /\.stages\b/.test(r.name))], [false, []]);
  const ours = RULES.filter(r => /\.(track|stage|stn|chip|beam)\b/.test(r.name));
  assert.deepEqual([...new Set(ours.map(r => r.at))].sort(), ["", "@media (prefers-reduced-motion: no-preference)"], "one shape, whatever the width");
  assert.deepEqual([".t-active", ":is(.t-review, .t-pr)", ":is(.t-walk, .t-ready)", ".t-merged", ".you"].map(k => the(`.track ${k}`, "--tone")[0][1]), ["clay", "check", "amber", "good", "bad"].map(c => `var(--${c})`));
  assert.deepEqual([the(".stn", "background"), the(".zero .stn", "background"), the(".zero .stn", "box-shadow"), the(".t-merged .stn", "border-radius")],
    [[["", "var(--tone)"]], [["", "var(--card)"]], [["", "inset 0 0 0 2px var(--perf)"]], [["", "1px"]]], "filled, hollow, and a square for merged");
  // A station takes two rows of one height, so the line runs from the middle of the first to the middle of the last, and a signal to the middle of the next.
  assert.deepEqual([the(".stage", "grid-area"), the(".track::before", "grid-area"), the(".beam", "grid-area")], [[["", "calc(var(--at) * 2 - 1) / 1 / span 2"]], [["", "2 / 1 / calc(var(--n) * 2)"]], [["", "calc(var(--at) * 2) / 1 / span 2"]]]);
  // At 340 px a long name leaves no room beside it: the ids go under it as soon as they do not fit there on one line, and one that is wider than the line breaks.
  assert.deepEqual([the(".what", "flex-wrap"), the(".what", "min-width"), the(".stage .ids", "flex-wrap"), the(".chip", "max-width"), the(".chip", "overflow-wrap")].flat().map(r => r[1]), ["wrap", "0", "wrap", "100%", "anywhere"]);
  assert.deepEqual(the("a.chip:focus-visible", "outline-color"), [["", "var(--text)"]], "a chip at work has dark words, and the ring round it stands on the dark card");
  const moves = ours.filter(r => /^(animation|transition)/.test(r.prop));
  assert.deepEqual([...new Set(moves.map(r => r.at))], ["@media (prefers-reduced-motion: no-preference)"]);
  assert.deepEqual(moves.filter(r => r.prop === "animation").map(r => [r.name, r.value.split(" ")[0]]), [[".at-work .stn::after", "wn-ping"], [".beam::before", "t-run"], [".beam:has(+ .zero)::after", "t-lit"]]);
  assert.deepEqual([the(".beam::before", "transform"), the(".beam::after", "opacity")], [[["", "scaleY(0)"]], [["", "0"]]], "no signal where nothing moves");
});

test("a chip whose item changed its stage moves from its old station to the new one, a new one fades in, and one that stays does not move", async () => {
  // What the page reads of the layout: stations 44 px high and 26 more for a second line, chips of 40 px from the right, and the track lower on the page under a summary.
  const lanes = (...at) => ({ lanes: [lane(...at.map((status, k) => item("N" + (k + 1), status)))] });
  const run = async (before, after, calm = false) => {
    const calls = [], layout = (q, html) => {
      if (q !== ".stage .chip") return [];
      let top = html.includes('class="tk sum"') ? 100 : 0;
      const box = (left, top, more) => ({ getBoundingClientRect: () => ({ left, top }), ...more }), sec = box(0, 0), track = box(0, top);
      return stationsOf(html).flatMap(([, , name, chips]) => {
        const ids = chips.split(" ").filter(Boolean), y = top, stage = box(0, y, { querySelector: () => ({ textContent: name }) }); top += ids.length > 2 ? 70 : 44;
        return ids.map((id, k) => box(500 - 40 * (ids.length - k), y + 10, { textContent: id, classList: { add() {} }, closest: s => s.includes(".stage") ? stage : s.includes(".track") ? track : sec,
          animate: (frames, { duration }) => calls.push([id, frames[0].transform, "opacity" in frames[0], duration]) }));
      });
    };
    await draw(before, { discovered: {} }, { next: after, all: layout, calm });
    return calls;
  };
  const four = lanes("active", "active", "review", "pr");
  assert.deepEqual(await run(four, { ...lanes("review", "active", "review", "pr"), summary: ["N1 is in review."] }), [["N1", "translate(0px, -44px)", false, 720]], "the summary came above the track, and three stay where they are on it");
  assert.deepEqual(await run(four, lanes("active", "review", "review", "pr")), [["N1", "translate(-40px, 0px)", false, 300], ["N2", "translate(40px, -44px)", false, 720]], "N1 slides along its station to the place that N2 left");
  assert.deepEqual(await run(lanes("review", "review", "active", "pr"), lanes("review", "review", "review", "pr")).then(calls => calls.map(c => [c[0], c[3]])), [["N1", 300], ["N2", 300], ["N3", 720]], "N4 stays, under a station that grew");
  assert.deepEqual(await run(four, lanes("active", "active", "review", "pr", "merged")), [["N5", "translateY(-8px)", true, 260]]);
  assert.deepEqual(await run(four, lanes("active", "active", "blocked", "pr")).then(calls => calls.map(c => c[0])), ["N3"], "to the station of blocked items");
  assert.deepEqual(await run(four, { summary: ["Nothing moved."] }), []);
  assert.deepEqual(await run(four, lanes("review", "active", "review", "pr", "merged"), true), [], "less motion");
});

test("the to-dos fill the height of their strip, with none, one and many", async () => {
  const need = n => Array.from({ length: n }, (_, k) => ({ text: `Thing ${k}` })), body = async n => (await draw({ needs: need(n) })).match(/<section class="sec" id="requests"[\s\S]*?<div class="sec-b"><(\w+) class="(\w+)">([\s\S]*?)<\/section>/).slice(1);
  assert.deepEqual((await body(0)).slice(0, 2), ["div", "rn"]); // idle-news: the card of a hub that works on, which is higher than the strip's own height
  for (const n of [1, 7]) { const [tag, name, html] = await body(n); assert.deepEqual([tag, name, html.split(/<li(?: class="tn-[a-z]+")?>/).length - 1], ["ol", "todo", n]); }
  assert.match(PAGE_CSS, /\n\.sec-b:has\(> ol\.todo\) \{ display: grid; \}/, "the list is as high as the strip, and its tickets share that");
});

test("every first column of the page has one width, 56 px and in two steps 64 and 72 px on a wider page, and what stands in it scales with it", () => {
  const places = { "the card of no to-do": [/^\.rn$/, "grid-template-columns"], "a to-do": [/^ol\.todo (> )?li[\w.:()-]*$/, "grid-template-columns"], "its stub": [/^ol\.todo .*\.stub$/, "width"], "its line": [/\.busy::after$/, "left"],
    "the summary and the HUB card": [/(^|[ ,])[\w.-]*\.(tk|hb|sum)[\w.-]*$/, "grid-template-columns"], "an item card": [/(^|[ ,])[\w.-]*\.node[\w.-]*$/, "grid-template-columns"], "the checkpoint table": [/^\.tablewrap .*th:first-child$/, "width"],
    "a decision": [/li\.dec$/, "grid-template-columns"], "a line of the log": [/li\.logrow$/, "grid-template-columns"] };
  const last = {}; // what each selector says last, as the browser takes it; a rule in a media query counts for itself
  for (const [what, [name, prop]] of Object.entries(places)) for (const r of RULES) if (name.test(r.name) && r.prop === prop) (last[what] ??= {})[r.at + " " + r.name] = r.value.split(/\s/)[0];
  delete last["a decision"][" li.dec"]; // of the shared list; the cards' own rule, which is stronger, follows
  assert.deepEqual(Object.entries(last).map(([what, v]) => [what, [...new Set(Object.values(v))].join(" and ")]), Object.keys(places).map(what => [what, "var(--col)"]), "a number of its own");
  assert.deepEqual(RULES.filter(r => r.prop === "--col").map(r => [r.at, r.name, r.value]), [["", ":root", "3.5rem"], ["@media (width > 37.5em)", ":root", "4rem"], ["@media (width > 56.25em)", ":root", "4.5rem"]]);
  const the = (name, prop) => RULES.filter(r => r.name === name && r.prop === prop).map(r => r.value).at(-1) || "", share = v => Number((v.match(/calc\(var\(--col\) \* (\.\d+)\)/) || [])[1]);
  assert.ok(share(the(":root", "--id")) <= .5, "the large ids");
  for (const name of ["ol.todo .stub", ".node .id"]) assert.match(the(name, "font"), /^bold var\(--id\)\/1 /, name);
  for (const [name, prop, most] of [[".hb .tk-stub > b", "font", .5], [".sum .tk-stub > b", "font", .3], [".sum small b", "font", .3], [".mk", "width", .7], [".mk", "height", .7], [".rn-a", "width", .7], [".rn-a", "height", .7], [".tablewrap .pid", "font", .3], [".tablewrap thead th:first-child", "font", .3], ["ul.decs .did", "font", .3], [".node .links > *", "font", .2]])
    assert.ok(share(the(name, prop)) <= most, `${name}: ${the(name, prop)}`);
  // fitIds makes what is still wider smaller, which it cannot see of a word that breaks; a time with its day takes two lines.
  assert.deepEqual([the(".tk-stub > b", "white-space"), the(".tk-stub > b", "max-width"), the(".tablewrap .pid", "white-space"), the("li.logrow time", "white-space")], ["nowrap", "100%", "nowrap", ""]);
  const script = fs.readFileSync(PAGE, "utf8");
  assert.match(script, /querySelectorAll\("\.figs \.pct, \.tk-stub > b"\)/); assert.match(script, /querySelectorAll\("ol\.todo \.stub b, (?:\.td-nav b, )?\.node \.id b, \.wn-id b, \.tablewrap \.pid, \.plan dd b"\)/);
  assert.deepEqual([the(".tablewrap th:first-child", "text-align"), the(".tablewrap th:first-child", "padding-inline"), the(".tablewrap thead th:first-child", "text-align")], ["center", "0", ""], "the ids stand centred under PR");
});

test("the sections' rail is a middle grey with dark words, a faint line between its points, and one size of number at every width", () => {
  const the = (name, prop) => RULES.filter(r => r.name === name && r.prop === prop).map(r => [r.at, r.value]), dots = ".rail-h::after, .rail-h h2::after";
  assert.deepEqual(["--rail-bg", "background", "color"].map(p => the(".rail-h", p)), ["#a9aba1", "var(--rail-bg)", "var(--bg)"].map(v => [["", v]]));
  assert.deepEqual([the(".rail-h::before", "opacity"), the(dots, "width"), the(dots, "background")], [[["", ".3"]], [["", "11px"]], [["", "var(--bg)"]]], "the line steps back, the points stay");
  assert.deepEqual([...the(".rail-h h2 b", "font"), ...the(".rail-h h2 b", "font-size")], [["", "bold 1.625rem/.8 var(--display)"]]);
});

test("one band heads each group: the lists of decisions and the checkpoint table, and it stays under the top bar while its own rows scroll by", async () => {
  const the = (name, prop) => RULES.filter(r => r.name === name && r.prop === prop).map(r => r.value).at(-1), band = ["--gh-bg", "--gh-ink", "--gh-edge"], h3 = ".sec-b h3", head = ".tablewrap thead th";
  assert.deepEqual(band.map(p => the(":root", p)), ["var(--idle-bg)", "var(--band)", "inset 0 0 0 1px #4a4d45"], "dark grey, words in the colour of the stubs, a thin edge");
  for (const name of [h3, head]) assert.deepEqual(["background", "color", "position", "top"].map(p => the(name, p)), ["var(--gh-bg)", "var(--gh-ink)", "sticky", "var(--bar)"], name);
  assert.deepEqual([the(":root", "--bar"), the(h3, "box-shadow").split(", ")[0], the(head, "border-bottom"), the(h3, "margin"), the(h3, "align-items"), the(h3 + " i", "color")], ["calc(3.625rem + 8px)", "var(--gh-edge)", "0", "0", "center", undefined], "no edge under the table's head, no gap under a heading, the count level with the words and in their colour");
  assert.equal(the(h3 + " i", "flex"), "none", "a count of two digits stays in one piece beside words that take two lines");
  // Nothing around them may scroll by itself or say another place, background or colour: the head row would stick to that box, or not at all.
  // overflow-wrap is no such rule: it says where a word may break, and makes no box that scrolls.
  assert.deepEqual(RULES.filter(r => /tablewrap|\bsec-b$|\.sec$|\.grp/.test(r.name) && /^overflow(-x|-y|-inline|-block)?$/.test(r.prop)), []);
  assert.deepEqual(RULES.filter(r => /tablewrap.*(th|:first-child)$/.test(r.name) && r.name !== head && /^(position|left|top|background|color)$/.test(r.prop)).map(r => r.name), []);
  assert.deepEqual(RULES.filter(r => r.name.startsWith(h3) && r.name.endsWith("::after")), [], "no line of its own beside the words");
  // Each heading stands in one box with its own list, which ends its stay.
  const D = (id, o) => ({ id, status: "answered", text: `${id}?`, answer: "Yes", ...o }), decisions = [D("D1", { by: "hub" }), D("Q1"), D("W1", { status: "watching" })];
  for (const [lang, ...names] of [["en", "Still being checked", "Decided by the hub", "Decided by Dev"], ["ko", "아직 확인 중인 것", "허브가 스스로 정한 것", "Dev님이 정한 것"]]) {
    const html = await draw({ lang, decisions });
    assert.deepEqual([...html.matchAll(/<div class="grp"><h3>([^<]*)<i>(\d+)<\/i><\/h3><ul class="items decs">((?:(?!<\/ul>).)*)<\/ul><\/div>/g)].map(m => [m[1], m[2], ...[...m[3].matchAll(/<span class="did">(\w+)</g)].map(x => x[1])]), names.map((n, k) => [n, "1", ["W1", "D1", "Q1"][k]]));
  }
});

// The development flow of a page, and in it a card by its id.
const flowOf = html => (html.match(/<section class="sec" aria-label="(?:Work flow|개발 흐름)">[\s\S]*?<\/section>/) || [""])[0];
const nodeOf = (html, id) => flowOf(html).split('<div class="node ').find(c => c.includes(` id="i-${id}"`)) || "";
const railOf = html => (html.match(/<div class="rail" aria-hidden="true"(?: style="--at: (\d)")?>(.*?)<\/div>/) || []).slice(1);
const MOTION = "@media (prefers-reduced-motion: no-preference)", BAD = '<img src=x onerror="1">', SAFE = "&lt;img src=x onerror=&quot;1&quot;&gt;";

test("the line over the flow is set apart at its arrows, and stays one line of text without them", async () => {
  const line = async flowSummary => (flowOf(await draw({ flowSummary })).match(/<div class="lane-h">(.*?)<\/div>/) || [])[1];
  assert.equal(await line("State → Page and wake -> Release"), "<span>State</span> <span><i>→</i>Page and wake</span> <span><i>→</i>Release</span>");
  for (const [said, drawn] of [["State then page", "State then page"], ["→ Release", "→ Release"], [`${BAD} → B`, `<span>${SAFE}</span> <span><i>→</i>B</span>`], ["", undefined]]) assert.equal(await line(said), drawn, said);
  assert.match(the(".lane-h", "font").join(), /^,800 clamp\(1\.125rem, [\d.]+vw, 1\.375rem\)/, "a headline");
  assert.deepEqual(the(".lane-h i", "color"), [["", "var(--clay)"]]);
});

test("a lane is one band with its name and how many of its PRs are merged, over its cards in one column, and no card repeats the name", async () => {
  const lanes = [{ name: "Data " + BAD, countsAsPr: true, items: [item("N1", "merged"), item("N2", "active"), item("N3", "merged")] }, { name: "Empty", items: [] }, { name: "Theirs", countsAsPr: false, items: [item("X1", "walk")] }];
  for (const [lang, words] of [["en", "Merged"], ["ko", "병합"]]) {
    const flow = noSummary(flowOf(await draw({ lang, lanes }))), band = (name, count, ...boxes) => `<div class="lane"><div class="lane-t"><b>${name}</b><span>${words} ${count}<span class="load" aria-hidden="true">${boxes.map(on => `<i${on ? ' class="on"' : ""}></i>`).join("")}</span></span></div><div class="flow"><div class="node `;
    assert.ok(flow.includes(band("Data " + SAFE, "2/3", 1, 0, 1)) && flow.includes(band("Theirs", "0/1", 0)), flow);
    assert.deepEqual([count(flow, SAFE), count(flow, "Theirs"), count(flow, 'class="lane"'), flow.includes("<img")], [1, 1, 2, false], "each name once, and no band over nothing");
  }
  assert.deepEqual([the(".flow", "grid-template-columns"), the(".flow", "gap"), the(".flow", "margin-top")], [[["", "minmax(0, 1fr)"]], [["", "var(--gap)"]], []], "one column, right under the band");
  assert.deepEqual([the(".lane-t", "position"), the(".lane-t", "top"), the(".lane-t", "background"), the(".lane-t", "color")], [[["", "sticky"]], [["", "var(--bar)"]], [["", "var(--gh-bg)"]], [["", "var(--gh-ink)"]]]);
  assert.deepEqual([the(".lane:last-child", "margin-bottom"), the(".lane", "overflow")], [[["", "0"]], []], "the last lane ends with the rail, and nothing keeps a band from sticking");
  assert.deepEqual(the(".node, .node :is(a, button)", "scroll-margin-top"), [["", "4rem"], ["@media (max-width: 37.5em)", "5.375rem"]], "a jump to a card, or to a button in it, lands under the band: of two lines, and of three on a narrow page");
});

test("the page is one long ticket: one seam between any two pieces, and the same room on each side of the line where a section tears off", () => {
  assert.deepEqual(["--gap", "--cut", "--pad"].map(p => the(":root", p)), [[["", "2px"]], [["", "6px"]], [["", "18px"]]]);
  const seam = [["", "var(--gap)"]];
  for (const [name, prop] of [[".flow", "gap"], ["ul.decs", "gap"], [".lane", "margin-bottom"], [".tk", "margin-bottom"], [".wn-row + .wn-row", "margin-top"], ["ul.items li.logrow + li", "margin-top"],
    ["ul.decs + ul.decs", "margin-top"], [".grp + .grp", "margin-top"], [".nw", "margin-top"]]) assert.deepEqual(the(name, prop), seam, `${name} ${prop}`);
  assert.deepEqual(the(".fold", "margin-top").at(-1), seam[0], ".fold margin-top");
  // The to-dos alone stand further apart, 6px: each is a ticket of its own to answer, and a reader told two apart too slowly at a seam.
  assert.deepEqual(the("ol.todo", "gap").at(-1), ["", "6px"], "ol.todo gap");
  assert.deepEqual(the(".sec-b", "padding"), [["", "var(--cut) 0 var(--cut) var(--gap)"]], "the strip at the left is a piece too, on a narrow page as on a wide one");
  assert.deepEqual(RULES.filter(r => /\.sec-b$/.test(r.name) && r.prop === "padding-left"), []);
  // A band stays a seam below the bar at the top of the window: 3.625rem, which is 58px at the usual text size, and 6px more where the page has the code strip.
  const px = v => Number(v.match(/^(\d+)px$/)[1]), last = (name, prop) => the(name, prop).at(-1)[1], line = last(".mini > .line", "height"), strip = px(last(".mprog", "height")), gap = px(last(":root", "--gap"));
  assert.deepEqual([the(":root", "--bar"), the(":root:not(:has(.mprog))", "--bar")], [[["", `calc(${line} + ${strip + gap}px)`]], [["", `calc(${line} + ${gap}px)`]]]);
  // Its shadow hides what passes in that seam. A higher one would lie over the end of the piece before the band, or over the line above its section.
  for (const name of [".lane-t", ".sec-b h3", ".tablewrap thead th"]) assert.equal(last(name, "box-shadow").split(", ").at(-1), "0 calc(-1 * var(--gap)) 0 var(--bg)", name);
});

test("a card's badge names each of the fifteen states in a short label, and the stages and the workers' rows keep their words", async () => {
  const diff = "a".repeat(40), it = (id, status, o) => ({ ...item(id, status), ...o }), wait = { state: "working", at: ago(1), wait: "Allow push?" };
  const items = [it("A", "todo"), it("B", "active", { hold: "until Friday" }), it("C", "active"), it("D", "ready", { reviewedDiff: diff, mergeApproved: diff }), it("E", "review"), it("F", "pr"), it("G", "walk"), it("H", "walk", { walkthrough: "H-w1" }),
    it("I", "ready"), it("J", "pr", { walkPending: true }), it("K", "pr", { reviewPending: true }), it("L", "active"), it("M", "ready", { base: "feat/x" }), it("N", "merged"), it("O", "blocked"), it("P", "todo")];
  const badges = { en: ["Waiting", "On hold", "Working", "Hub goes on", "In review", "PR open · CI", "Walkthrough", "Sent", "Merge OK?", "Read again", "Review again", "Needs input", "Ready", "Merged", "Blocked", "Working"],
    ko: ["대기", "보류", "작업중", "허브진행", "리뷰중", "PR열림", "워크스루", "승인보냄", "병합대기", "재확인", "재리뷰", "입력대기", "병합준비", "병합됨", "막힘", "작업중"] };
  const stages = { en: ["Waiting", "Implementation", "Review", "Walkthrough waiting", "PR open · CI", "Ready to merge", "Merged", "Blocked"], ko: ["대기", "구현 단계", "독립 리뷰", "워크스루 대기", "PR 열림·CI", "병합 준비됨", "병합됨", "막힘"] };
  for (const lang of ["en", "ko"]) {
    const html = await draw({ lang, autonomy: "low", lanes: [{ name: "Lane", countsAsPr: true, items }], workers: [{ item: "D", tone: "support" }] }, { walkAsked: { H: { round: "H-w1" } }, workers: { L: wait, C: { state: "working", at: ago(1) }, P: { state: "working", at: ago(1) } }, discovered: { P: {} } });
    const said = items.map(i => (signs(nodeOf(html, i.id)).match(/<span class="sk">\[([a-z]+): ([^\]]*)\]<\/span>/) || []).slice(1));
    assert.deepEqual(said.map(x => x[1]), badges[lang], lang);
    assert.deepEqual(said.map(x => x[0]), ["todo", "hold", "run", "hub", "review", "ci", "approve", "sent", "merge", "reread", "again", "input", "ready", "merged", "blocked", "run"], lang + ": the badges' signs");
    assert.deepEqual([...signs(html).matchAll(/<(?:div|span) class="lbl">(?:\[[^\]]*\])?([^<]*)</g)].map(m => m[1]), stages[lang], lang);
    assert.match(html, lang === "en" ? /<span class="wn-say">Hub carries on</ : /<span class="wn-say">허브가 이어서 진행</);
  }
  for (const label of badges.ko) assert.ok(label.length <= 4, label);
});

test("the badge hangs from the card's line in the status colour, takes no height, and the id has that colour", () => {
  assert.deepEqual([the(".node", "border-top"), the(".node > .st", "position"), the(".node > .st", "top"), the(".node > .st", "right"), the(".node > .st", "background"), the(".node .id", "color")].flat(),
    ["3px solid var(--s)", "absolute", "-3px", "0", "var(--s)", "var(--s)"].map(v => ["", v]));
  assert.deepEqual([the(".node > .st", "min-width"), the(".node > .st", "width"), the(".node > .st", "white-space")], [[["", "7em"]], [], [["", "nowrap"]]], "four letters fit, and a longer label widens it");
  assert.deepEqual(RULES.filter(r => /\.k-(wait|stop|soon|ready)\b/.test(r.name)).map(r => r.prop).filter(p => p && p !== "--s"), [], "a card that waits or is stuck is drawn like the others");
  const hex = v => v.startsWith("var(") ? hex(RULES.find(r => r.name === ":root" && r.prop === v.slice(4, -1)).value) : v, lum = v => hex(v).match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((a, x, k) => a + x * [.2126, .7152, .0722][k], 0);
  const tones = RULES.filter(r => /^\.k-/.test(r.name) && r.prop === "--s").map(r => r.value);
  assert.equal(tones.length, 6);
  for (const tone of tones) assert.ok((lum(tone) + .05) / (lum("var(--on-solid)") + .05) >= 4.5, `the label reads on ${tone}`);
  assert.ok(lum(tones.at(-1)) < lum("var(--text-3)"), "waiting is a darker grey than the page's quiet words");
  assert.deepEqual([the(".node.chg", "animation"), the(".node.chg > .st", "animation")].flat(), ["m-line", "m-fill"].map(name => [MOTION, name + " var(--t4) var(--ease)"]), "a changed state");
  assert.deepEqual(RULES.filter(r => /@keyframes m-(line|fill)$/.test(r.at) && r.prop).map(r => [r.name, r.value]), [["from", "var(--from)"], ["from", "var(--from)"]], "comes from the colour it had");
  assert.deepEqual([the(".node .t", "padding-right"), the(".node .t", "padding-top")], [[["", "6.4em"], ["@media (max-width: 37.5em)", "0"]], [["@media (max-width: 37.5em)", "calc(1.9375rem - 15px)"]]], "a narrow title starts under the badge");
});

test("the PR number, the walkthrough and the task spec are three buttons in that order, each only where there is one", async () => {
  const links = async (lang, o, workers = [worker("N1", "active")]) => (nodeOf(await draw({ lang, workers, lanes: [lane({ ...item("N1", "pr"), ...o })] }), "N1").match(/<div class="hd"><span class="id"><b>N1<\/b><\/span>(.*?)<\/div>(?:<\/div>)?<div class="bd">/) || [])[1];
  const a = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`, pr = { pr: 7, prUrl: "https://example.com/7" }, walk = { walkthrough: "N1-w1" };
  for (const [lang, w, s] of [["en", "Walkthrough", "Task spec"], ["ko", "워크스루", "작업명세"]]) {
    const all = [a("https://example.com/7", "#7"), a("walkthrough.html?w=N1-w1#1", w), a("doc.html?f=specs/N1.md", s)], box = (...x) => `<div class="links">${x.join("")}`;
    assert.equal(await links(lang, { ...pr, ...walk }), box(...all), lang);
    assert.equal(await links(lang, walk), box(...all.slice(1)), "no PR");
    assert.equal(await links(lang, { pr: BAD }, []), box(`<span>#${SAFE}</span>`), "a PR without an address, and no document");
    assert.equal(await links(lang, {}, []), "", "nothing, and no empty box");
    assert.ok((await links(lang, { walkthrough: "Walkt-1-w1" })).includes(a("walkthrough.html?w=Walkt-1-w1#1", w)), "the word has no place to break, and the address is its own");
  }
  assert.ok(the(".node .links > *", "border").length && the(".node .links a:is(:hover, :focus-visible)", "color").length === 1);
  assert.deepEqual(RULES.filter(r => /\.node .*\.(hd|id)\b.*\b(a|span)\b/.test(r.name) && !/sess|links/.test(r.name)), [], "no look of its own for the PR number");
});

test("the line of the checkpoints is coloured up to the reached point, and charges on to the next only while the card moves", async () => {
  const rail = async (o, live) => railOf(nodeOf(await draw({ lanes: [lane({ ...item("N1", "active"), ...o })] }, live), "N1")), runs = { workers: { N1: { state: "working", at: ago(1) } } };
  for (const [why, at, pace, o, live] of [["running", "4", "run", { phases: 5 }, runs], ["none reached yet", "0", "run", { phases: 0 }, runs], ["waits for its review", "3", "wait", { status: "review", phases: 4 }], ["on hold", "4", "", { phases: 5, hold: "until Friday" }, runs],
    ["waiting to start", "0", "", { status: "todo", phases: 0 }], ["merged", "7", "", { status: "merged", phases: 6 }, runs]]) {
    const [reached, points] = await rail(o, live);
    assert.deepEqual([reached, (points.match(/<i class="(?:on )?(run|wait)">/) || ["", ""])[1]], [at, pace], why);
  }
  const from = ".rail:has(> :is(.run, .wait):not(:last-child))::before";
  assert.match(the(".rail", "background").join(), /^,linear-gradient\(90deg, var\(--s\) calc\(var\(--at\) \/ 7 \* 100%\), var\(--line\) 0\) center \/ 100% 2px no-repeat$/);
  assert.deepEqual([the(from, "height"), the(from, "background"), the(from, "transform")], [[["", "2px"]], [["", "var(--s)"]], [["", "scaleX(0)"]]], "as thick as the line, and not there until it moves");
  const moves = RULES.filter(r => /\.rail(?!-)\b/.test(r.name) && !/::after/.test(r.name) && /^(animation|transition)/.test(r.prop));
  assert.deepEqual([...new Set(moves.map(r => r.at))], [MOTION], "nothing moves for who asked for less motion");
  assert.deepEqual([the(from, "animation"), the(".rail i:is(.run, .wait) + i", "animation"), the(".rail:has(> .wait)::before, .rail i.wait + i", "animation-duration")].flat().map(r => r[1].split(" ").slice(0, 2).join(" ")), ["t-run 2.2s", "c-lit 2.2s", "4.4s"], "slower on a card that waits");
});

test("each checkpoint names its step in a small slanted label over it, on a dark ground", async () => {
  const steps = { en: ["Test fails", "Code passes", "Full check", "Review passed", "Walkthrough OK", "PR open", "CI passed", "Merged"], ko: ["테스트 실패 확인", "구현 통과", "전체 검증", "독립 리뷰 통과", "워크스루 승인", "PR 열림", "CI 통과", "병합"] };
  for (const lang of ["en", "ko"]) for (const status of ["active", "merged"])
    assert.deepEqual([...railOf(nodeOf(await draw({ lang, lanes: [lane(item("N1", status))] }), "N1"))[1].matchAll(/<i class="[^"]*">(?:<svg .*?<\/svg>)?<span>(.*?)<\/span><\/i>/g)].map(m => m[1]), steps[lang], `${lang} ${status}`);
  assert.deepEqual([the(".rail i > span", "opacity"), the(".rail i:hover > span", "opacity"), the(".rail i > span", "background"), the(".rail i:hover > span", "transform"), the(".rail i > span", "pointer-events")].flat().map(r => r[1]), ["0", "1", "var(--idle-bg)", "rotate(-32deg)", "none"]);
  assert.match(the(".rail i > span", "bottom").join(), /100%/, "over the point, where the pointer does not cover it");
});

// The table's head held two characters to a line, for names made of words of two. A word of three was cut in the middle.
test("the table's Korean checkpoint names break between their words, never inside one", () => {
  assert.deepEqual([the(".tablewrap:lang(ko) .ph", "width"), the(".tablewrap:lang(ko) .ph", "word-break"), the(".tablewrap:lang(ko) .ph", "overflow-wrap")].flat().map(r => r[1]), ["min-content", "keep-all", "normal"]);
  assert.match(the("body", "overflow-wrap").join(), /anywhere/, "which the page allows everywhere else, so the head has to say otherwise");
});

test("a hub that wrote nothing for 30 minutes while a worker works keeps the header's amber mark on its words", async () => {
  const N1 = { state: "working", at: ago(1) }, head = async (state, live, more) => headOf(await draw(more, { workers: { N1 }, ...session(state), ...live }));
  assert.match(await head("working", { stateAt: ago(45) }), /^<span class="pill watch" title="A worker is at work and the hub has not written its state\.[^"]*">HUB working<\/span>$/);
  assert.match(await head("working", { stateAt: ago(45) }, { lang: "ko" }), /^<span class="pill watch" title="작업자가 일하는 동안[^"]*">HUB 작업 중<\/span>$/);
  for (const [why, ...a] of [["29 minutes", "working", { stateAt: ago(29) }], ["nobody at work", "working", { stateAt: ago(45), workers: {} }], ["a to-do", "working", { stateAt: ago(45) }, { needs: ["Log in"] }]]) assert.equal(await head(...a), "HUB working", why);
  assert.equal(await head("waiting", { stateAt: ago(45) }), "HUB waiting for 12 min", "a hub that waits says since when");
});

test("what state.js and live.js say is text on the card, the list and the summary, and nothing in it moves for who asked for less motion", async () => {
  const bad = '<img src=x onerror="1">', safe = "&lt;img src=x onerror=&quot;1&quot;&gt;";
  const card = cardOf(await draw({ log: [`08:43 · ${bad}`], workers: [worker(bad, "active")] }, { hub: { count: bad, items: { [bad]: {} }, oldestAt: ago(12) }, ...session("stalled", { say: bad, wakes: { count: bad, at: bad } }) }));
  assert.ok(!card.includes("<img") && count(card, safe) === 4, card);
  for (const [state, said, hub] of [["working", bad], ["late", "API Error: " + bad, lag.hub], ["stalled", "API Error: " + bad, lag.hub], ["late", bad, { ...lag.hub, oldestAt: ago(5) }]])
    assert.equal(count(cardOf(await draw({ log: [] }, { hub, ...session(state, { say: said, since: ago(6) }) })), safe), 1, `${state}: ${said}`);
  assert.equal(count(cardOf(await draw({ log: [] }, { hub: { count: bad, items: { [bad]: {} }, oldestAt: ago(6) }, ...session("waiting") })), safe), 2, "the small line");
  assert.equal(count(cardOf(await draw({ updatedAt: bad, log: [] }, { hubSession: null, stateAt: null })), safe), 1, "from state.js alone");
  const queue = cardOf(await draw({ log: [], workers: [], lanes: [lane(todo(bad, bad), todo(bad + 2, "x")), ...["A", "B"].map(x => lane(todo(x, x))), lane(todo(bad + 4, "D"))] }, { ...session("working"), discovered: {} }));
  assert.deepEqual([queue.includes("<img"), count(queue, safe)], [false, 4], "the id and the sentence of what is next, an id left over, an id of later");
  const page = await draw({ summary: [bad], updatedAt: bad, workers: [worker("N1", "active"), { ...worker(bad, "support"), state: bad, path: "/w" }], lanes: [{ name: "Lane", countsAsPr: true, items: [{ ...item("N1", "active"), title: bad }, { ...item("N3", "review"), title: bad, ext: bad }] }] }, { ...session("working"), stateAt: null, discovered: {}, workers: { N1: { state: "working", at: ago(1), say: bad, tool: bad } } });
  const [list, sum] = [/<div class="wn tree[\s\S]*?<\/section>/, /<div class="tk sum">[\s\S]*?<div class="track"/].map(part => (page.match(part) || [""])[0]);
  assert.deepEqual([page.includes("<img"), count(list, safe), count(sum, safe)], [false, 6, 2], "the rows' id, title, state, sentence and ext, and never the tool; the summary's line and time");
  const css = fs.readFileSync(PAGE, "utf8").match(/<style>([\s\S]*?)<\/style>/)[1], moves = css.match(/\n@media \(prefers-reduced-motion: no-preference\) \{\n[\s\S]*?\n\}\n/)[0];
  // The HUB sends a wave, each filled place answers as it arrives, and the HUB takes the answers in; waiting, it breathes; late, it blinks and the answers knock.
  for (const [state, name] of [["working .mk .wv", "mk-wave 2.8s"], ["working .mk .nd.on", "mk-hit 2.8s linear var(--ever)"], ["working .mk .ans", "mk-answer 2.8s linear var(--ever)"], ["working .mk:has(.ans) .cr", "mk-take 2.8s linear var(--ever)"], ["working .mk .turn", "mk-turn 22s linear var(--ever)"],
    ["waiting .mk .cr", "mk-breathe 5s ease-in-out var(--ever)"], ["late .mk .cr", "mk-blink 1.6s"], ["late .mk .ans", "mk-knock 2.6s"]]) assert.ok(moves.includes(`.s-${state} { `) && moves.includes(`animation: ${name}`), name);
  assert.doesNotMatch(css.replace(moves, ""), /mk-(wave|hit|answer|take|turn|busy|knock|breathe|blink)|\.(opens|tk|hb|mk|tree|wn-(?!dot)[a-z]+)[^{}\n]*\{[^}]*(transition|animation)/, "only in the block for who did not");
});

test("dashboard.md says what the card, the list and the header show and that the hub writes nothing for it, and SKILL.md where waiting messages show", () => {
  const doc = fs.readFileSync(path.join(HUB, "references", "dashboard.md"), "utf8"), rowOf = start => doc.split("\n").find(l => l.startsWith("| " + start)) || "", row = rowOf("**HUB card**");
  assert.match(row, /The header says the same state, in place of how long ago you last wrote `state\.js` \(the first row\), and in its amber only while your session works\./);
  assert.match(row, /it says what `state\.js` holds: .*; and, as the header does, worker messages unhandled for 3 minutes\./);
  assert.match(rowOf("**`state.js` cannot be read, or the sync stopped**"), /to-dos in this order.*take no answer and leave by themselves.*\| nothing: /);
  for (const words of ["how many work and how many wait", "a permission prompt comes first, in red", "The id opens that worker's session", "`claude://`"]) assert.ok(rowOf("**Workers**").includes(words), words);
  assert.match(rowOf("**Summary**"), /a stub with a dot for each PR item, filled for each merged one.*when you last wrote `state\.js`.*the first of them in bold.*decided alone.*\| `summary`/);
  assert.doesNotMatch(doc, /\*\*(Working now|Worker activity|Open session)\*\*|with `ask` while/);
  for (const words of ["a station for each stage on one track", "blocked items at a station of their own", "each id is a chip that jumps to its card and moves to its new station", "from a station at work a signal runs to the next"]) assert.ok(rowOf("**Stage track**").includes(words), words);
  assert.doesNotMatch(doc, /stage strip/i);
  assert.match(row || "", /`hubSession`.*\| nothing: /, "no row for the card");
  for (const words of ["works, waits, is late, or does not answer", "`workerCap`", "`log`", "`ask`"]) assert.ok(row.includes(words), words);
  assert.ok(row.includes("which items come next and what each waits for (its `ext`), and which come later"), "the items that wait");
  assert.match(rowOf("item `ext`"), /in `todo`, the HUB card shows it.*in `review`, the row of its worker and the empty to-do card show it as what happens now/);
  assert.match(rowOf("**Workers**"), /A row holds the item's title.*in review it is the item's `ext`/);
  assert.match(rowOf("Checkpoint table"), /head row stays in view/); assert.match(rowOf("What was decided"), /each list under a heading that stays in view/);
  assert.match(fs.readFileSync(path.join(HUB, "references", "splitting.md"), "utf8"), /\n- \*\*A free place\.\*\* While a place under the ceiling is free, an item that waits for nothing starts, and the `ext` of each of the others says what it waits for, in words the developer can check[^\n]*write it again when that changes[^\n]*\n  - [^\n]*for 10 minutes[^\n]*asks you once[^\n]*"hub: overdue"[^\n]*again only when the items that come next change, also because one of them started, or when one they wait for is merged or ready\./);
  assert.match(fs.readFileSync(path.join(HUB, "references", "start.md"), "utf8"), /\n6\. \*\*Start items that can start\*\*[^]*?\n   The `ext` of each item you do not start says what it waits for: \[splitting\.md\]\(splitting\.md\), "A free place"\.\n[^]*?\n## The work plan/, "read whenever a place gets free");
  assert.match(rowOf("**Your session does not answer**"), /first to-do.*\| `hubSession` in `live\.js` \| nothing: /, "no row for its to-do");
  assert.match(rowOf("**Your session stands at a prompt**"), /first to-do.*answered in your session.*\| `hubSession` in `live\.js` \| nothing: /, "no row for its to-do");
  assert.match(rowOf("**Flow**"), /`flowSummary`.*a band for each lane.*how many of its PRs are merged.*stays at the top.*badge.*PR link, walkthrough and task spec/);
  const skill = fs.readFileSync(path.join(HUB, "SKILL.md"), "utf8");
  assert.match(skill, /\n- When you do not answer .*first to-do.*one macOS notification/, "what the developer sees then");
  assert.match(skill, /"hub not updated", and once it is 3 minutes old the HUB card names it \(the header too, where the page does not know what your session does\)/);
  assert.doesNotMatch(skill, /\bbanner\b/);
});

for (const [channel, file] of [["Stable", path.resolve("skills/hub/templates/dashboard.html")], ["Canary", PAGE]]) {
  for (const lang of ["en", "ko"]) test(channel + " separates worker activity from reserved slots in " + lang, async () => {
    const ko = lang === "ko", runs = { state: "working", at: ago(1) }, done = { state: "done", at: ago(1), say: "Waiting for equipment" };
    const page = (w, fields = {}, live = {}, nextLive) => draw({ lang, workers: [worker("N1", "active")],
      lanes: [{ name: "Lane", countsAsPr: true, items: [{ ...item("N1", "active"), ...fields }] }] },
      { ...session("waiting"), discovered: {}, workers: w ? { N1: w } : {}, ...live }, { file, nextLive });
    const check = (html, n, label, sign = "run") => {
      const summary = listOf(html)[1];
      assert.ok(summary.includes(ko ? n + "명 작업 중" : n + " working"), summary);
      assert.ok(cardOf(html).includes(ko ? "슬롯 1/5" : "Slots 1/5"), summary);
      const row = signs(html).match(/class="wn-row (.*?)<\/div>/)[1];
      assert.equal(row.includes("wn-dot run"), !!n);
      dot(row, sign);
      if (sign === "lost") assert.ok(row.includes(`aria-label="${label}"`), row);
      if (label) assert.ok(html.split('id="i-N1"')[1].includes(label), label);
      assert.equal(row.includes("[late]"), label === (ko ? "세션 확인" : "Check session"));
      assert.equal(row.split('"')[0].endsWith(" on"), !!n);
      assert.equal(html.includes("t-active at-work"), !!n);
    };
    check(await page(done), 0, ko ? "세션 확인" : "Check session", "late");
    check(await page(done, {}, {}, { workers: { N1: runs } }), 1);
    check(await page({ state: "idle", at: ago(4) }), 0, ko ? "유휴" : "Idle", "idle");
    check(await page({ state: "idle", at: ago(5) }), 0, ko ? "세션 확인" : "Check session", "late");
    const held = await page({ ...done, at: ago(18) }, { hold: "Equipment" });
    check(held, 0, ko ? "보류" : "On hold", "hold");
    assert.doesNotMatch(held, /Worker stopped|작업자 멈춤/);
    check(await page(done, { status: "blocked" }), 0, ko ? "막힘" : "Blocked", "blocked");
    for (const html of [await page(done, { waiting: "Equipment" }), await page(done, {}, { hub: { items: { N1: { last: { type: "worker_done" } } } } }), await page(runs, { askId: "msg_1" }),
      await page(runs, { pr: 7 }, { prs: { N1: { pr: 7, ci: "pending" } } }), await page({ ...runs, wait: "Allow push?" })]) {
      check(html, 0, html.includes("Allow push?") ? "Allow push?" : ko ? "대기 중" : "Waiting", html.includes("Allow push?") ? "input" : "wait");
      if (html.includes("Allow push?")) assert.ok(signs(html).match(/class="wn-row (.*?)<\/div>/)[1].includes('<span class="wn-say">') && signs(html).includes("Allow push?"));
      const words = listOf(html)[1].match(/<span>(.*)<\/span>/)[1];
      assert.ok(words.startsWith(ko ? "0명 작업 중 · 1명 대기" : "0 working · 1 waiting") && !/to check|확인 필요|unknown|미확인/.test(words), words);
    }
    check(await page(runs, { waiting: "Equipment" }), 1); // what the sync sees goes before a reason the hub left behind
    for (const html of [await page(), await page(done, {}, { workersStale: true }), await page(runs, {}, { at: ago(20) })])
      check(html, 0, ko ? "활동 미확인" : "Activity unknown", "lost");
  });

  for (const lang of ["en", "ko"]) test(channel + " says which worker needs a look, whatever Orca calls a session that stopped, in " + lang, async () => {
    const ko = lang === "ko", look = ko ? "세션 확인" : "Check session", stopped = m => ko ? `작업자 멈춤 ${m}분` : `Worker stopped ${m} min`;
    const page = (workers, items, live = {}, tones = {}) => draw({ lang, workers: items.map(i => worker(i.id, tones[i.id] || "active")), lanes: [{ name: "Lane", countsAsPr: true, items }] },
      { ...session("waiting"), discovered: {}, workers, ...live }, { file });
    const rows = html => [...signs(html).matchAll(/class="wn-row (.*?<span class="wn-age">.*?)<\/span>/g)].map(m => m[1]);
    const one = async (w, fields, live, tones) => { const html = await page({ N1: w }, [{ ...item("N1", "active"), ...fields }], live, tones), r = rows(html); assert.equal(r.length, 1); return [r[0], html]; };
    const counts = html => listOf(html)[1].match(/<span>(.*)<\/span>/)[1], check1 = ko ? "0명 작업 중 · 1명 확인 필요" : "0 working · 1 to check";
    // The sync writes an agent's state, or, once the session has none, its worktree's (sync.cjs, syncWorkers).
    for (const state of ["done", "idle", "inactive", "active", "waiting", "blocked", null]) {
      const [row, html] = await one({ state, at: ago(40), say: "Paused" });
      assert.ok(row.startsWith("t-watch") && row.endsWith(stopped(40)), `${state}: ${row}`);
      dot(row, "late");
      assert.ok(counts(html).startsWith(check1), `${state}: ${counts(html)}`);
      assert.ok(html.split('id="i-N1"')[1].includes(stopped(40)), `${state}: the card`);
    }
    // At once when the turn ended or the session asks for something Orca could not read; else it gets five minutes.
    for (const [state, at, sign] of [["waiting", ago(1), "late"], ["blocked", ago(1), "late"], ["inactive", ago(1), "idle"], ["active", null, "lost"]])
      dot((await one({ state, at }))[0], sign);
    // A wait for an answer or for CI does not hide that the session stopped, or stays at one step.
    const ci = { prs: { N1: { pr: 7, ci: "pending" } } }, same = ko ? "같은 단계 40분째" : "Same step for 40 min";
    for (const [state, fields, live, mark] of [["done", { askId: "msg_1" }, {}, stopped(40)], ["done", { pr: 7 }, ci, stopped(40)], ["working", { pr: 7 }, ci, same], ["working", { askId: "msg_1" }, {}, same]]) {
      const [row, html] = await one({ state, at: ago(40) }, fields, live);
      dot(row, "wait");
      assert.ok(row.endsWith(mark), row);
      assert.ok(counts(html).startsWith(ko ? "0명 작업 중 · 1명 대기" : "0 working · 1 waiting"), counts(html));
    }
    // One reopened after its worker_done holds no slot, and is named all the same when it stops. Without a reading its row says what state.js says, and the rest that nobody knows.
    for (const [live, sign, count, band] of [[{}, "late", check1, look], [{ workersStale: true }, "lost", ko ? "0명 작업 중 · 1명 미확인" : "0 working · 1 unknown", ko ? "활동 미확인" : "Activity unknown"]]) {
      const [row, html] = await one({ state: "done", at: ago(9) }, {}, live, { N1: "support" });
      assert.ok(row.includes('<span class="wn-say">At it</span>') && counts(html).startsWith(count), `${row} ${counts(html)}`);
      dot(row, sign);
      assert.ok(html.split('id="i-N1"')[1].includes(band), band);
    }
    // A worker the sync found after a cleaned-up one of the same item holds a slot and has its row. One that runs without a word has the stage's.
    const [replaced, bare] = await Promise.all([[[{ ...worker("N1", "done"), state: "Cleaned up" }], { N1: {} }], [[{ item: "N1", tone: "active" }], {}]].map(([workers, discovered]) =>
      draw({ lang, workers, lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active")] }] }, { ...session("waiting"), discovered, workers: { N1: { state: "working", at: ago(1), say: null } } }, { file })));
    for (const html of [replaced, bare]) {
      assert.ok(html.includes(ko ? "슬롯 1/5" : "Slots 1/5"));
      assert.match(rows(html)[0], /wn-dot run.*<span class="wn-say">[^<]+</);
      assert.doesNotMatch(rows(html)[0], /Cleaned up/);
    }
    // The one that stopped stands above those that run.
    const runs = { state: "working", at: ago(1) }, three = ["N1", "N2", "N3"].map(id => item(id, "active"));
    assert.deepEqual(rows(await page({ N1: runs, N2: runs, N3: { state: "done", at: ago(40) } }, three)).map(r => r.match(/N\d/)[0]), ["N3", "N1", "N2"]);
    // A hub that has written nothing for long while a worker waits inside its ask is marked, as while one works.
    const { hubSession, ...none } = session("waiting"), quiet = async askId => /<span class="pill watch" title="[^"]*">[^<]*(?:1 h 35 min|1시간 35분)/.test(await draw({ lang, workers: [worker("N1", "active")], lanes: [{ name: "Lane", countsAsPr: true, items: [{ ...item("N1", "active"), askId }] }] },
      { ...none, discovered: {}, stateAt: ago(95), workers: { N1: runs } }, { file }));
    assert.deepEqual([await quiet(undefined), await quiet("msg_1")], [true, true]);
  });
}

test("a worker's row says in words, not by its sign's shape alone, what its worker does", async () => {
  for (const file of [path.resolve("skills/hub/templates/dashboard.html"), PAGE]) for (const [word, w, fields] of [["Check session", "done", {}], ["Idle", "idle", {}], ["On hold", "done", { hold: "Equipment" }], ["Blocked", "done", { status: "blocked" }], ["Waiting", "working", { askId: "msg_1" }]]) {
    const html = await draw({ workers: [worker("N1", "active")], lanes: [lane({ ...item("N1", "active"), ...fields })] }, { ...session("waiting"), discovered: {}, workers: { N1: { state: w, at: ago(1), say: "Paused" } } }, { file });
    const row = html.match(/<div class="wn-row .*?<\/div><\/div>/)[0];
    assert.match(row, new RegExp(`(aria-label="|title="|<title>|>)${word}`), `${word}: ${signs(row)}`);
  }
});
