"use strict";
// start-page: the developer answers on the start page. A case makes a hub folder with the questions of a start, builds the page with the copy's own `pages.cjs`, draws it with `page.cjs`, and follows a press to the file that the
// copy's real `startserve.cjs` saves. What the page shows is in canary-start-view.test.cjs, what the server takes in canary-start-page.test.cjs. How it looks and moves is seen in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), vm = require("node:vm");
const { spawnSync } = require("node:child_process");
const { draw } = require("./page.cjs"), { until, atEnd, wholeFetch } = require("./helpers.cjs"), { copies } = require("./channel.cjs"), { question, form } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), WORDS = 'Only <b>"after"</b> May\nand \'not\' ~~before~~ & then 🌙';
// Two that no press on several answers (1, the level, without words, and 2), two settings that it may (3, 4), what is made (5), two to judge (6, 7) and one the recommendation would do for (8). "That <id>" is recommended.
const ASKED = [question("level", "settings", { words: false, bulk: false }), question("merge", "settings", { bulk: false }), question("workers", "settings"), question("agent", "settings", { words: false }), question("built", "made"), question("default", "yours"), question("except", "yours"), question("days", "rest")], IDS = ASKED.map(q => q.id);
const SAID = {
  en: { took: "as recommended", same: "same as recommended", but: id => `recommended: That ${id}`, go: "Start with these", first: n => n === 1 ? "Decide the one left first" : `Decide the ${n} left first`, all: n => `All ${n} left as recommended`, other: n => `The other ${n} as recommended`, back: "Take back the answers as recommended", alone: "To decide one by one: 1 name-level, 2 name-merge", stay: "Go back", send: "Start", level: "The autonomy level is This level.", many: (n, all) => `${n} of the ${all} were taken by the recommendation.`, none: "You chose every answer yourself.",
    lines: { take: /^Decide them one at a time.*nothing is sent before/, read: /^This page is to read only\. Answer by number in the hub chat/, sent: /^The hub has your answers.*goes on in its own session/, old: /^The questions changed/, silent: /^The server that takes the answers does not respond.*in the hub chat/, form: /^The hub is writing the questions/, started: /^The hub has started/, stopped: /^The hub takes no answers here any more.*in the hub chat/, nobody: /^Nothing was answered for three days.*in the hub chat/, file: /opened as a file.*the hub's link/ }, unsent: "What you chose here was not sent.", own: /^[\x20-\x7e]+$/ },
  ko: { took: "추천대로", same: "추천과 같음", but: id => `추천은 That ${id}`, go: "이대로 시작", first: n => `남은 ${n}건 먼저 정하기`, all: n => `남은 ${n}건 모두 추천대로`, other: n => `그 밖의 ${n}건 추천대로`, back: "추천대로 답한 것 되돌리기", alone: "하나씩 정하실 것: 1 name-level, 2 name-merge", stay: "돌아가기", send: "시작", level: "자율 수준은 This level입니다.", many: (n, all) => `${all}건 가운데 ${n}건은 추천대로 답하셨습니다.`, none: "모든 답을 직접 고르셨습니다.",
    lines: { take: /^하나씩 정하시거나.*아무것도 보내지 않습니다/, read: /^이 화면은 읽기만 합니다\. 답은 허브 채팅에서/, sent: /^정하신 답을 허브가 받았습니다.*허브의 세션에서 이어집니다/, old: /질문이 바뀌었습니다/, silent: /^답을 받는 서버가 응답하지 않아.*허브 채팅에서/, form: /^허브가 질문을 쓰고 있어/, started: /^허브가 이미 시작했습니다/, stopped: /^허브가 여기서 답을 받는 일을 끝냈습니다.*허브 채팅에서/, nobody: /^사흘 동안 답이 없어.*허브 채팅에서/, file: /파일로 연 화면.*허브가 드린 링크/ }, unsent: "여기서 고르신 답은 보내지 않았습니다.", own: /[가-힣]/ } };
const text = x => x.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/[^\S\n]+/g, " ").trim(), one = (html, re) => text((html.match(re) || ["", ""])[1]);

// A hub folder at its start with those questions, and its server unless `serve` is false.
function hub(t, root, { serve = true, env: more, ...data } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-answer-"))), at = (...p) => path.join(dir, ...p), env = { ...process.env, VERA_CYCLE_MS: "40", VERA_START_NOBODY_MS: "60000", ...more };
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const run = (file, ...args) => spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", file), dir, ...args], { encoding: "utf8", env, timeout: 30000 }).stdout.trim();
  const write = now => { fs.writeFileSync(at("new"), JSON.stringify(form({ questions: ASKED, ...data, ...now }))); fs.renameSync(at("new"), at("start-page.json")); };
  const live = () => { try { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(at("start-page.js"), "utf8"), c); return JSON.parse(JSON.stringify(c.window.START_PAGE)); } catch { return null; } };
  write();
  if (serve) { atEnd(t, () => run("startserve.cjs", "--stop")); assert.match(run("startserve.cjs", "--start"), /^started/); }
  return { at, run, write, live, saved: () => fs.existsSync(at("answers")) ? fs.readdirSync(at("answers")) : [], list: () => JSON.parse(run("startserve.cjs", "--feedback")), ends: () => until("the server to end", () => live()?.ended) };
}

// The page as a browser has it, over the files of the folder as they are at each reading. live: changes what start-page.js says; wire(send): stands between the page and the server. A press is refused by the helper where the page draws no such control.
async function open(h, { stored = {}, calm = true, live = v => v, wire = send => send(), protocol } = {}) {
  assert.equal(h.run("pages.cjs", "start-page"), "ok: start-page.html");
  const textContent = fs.readFileSync(h.at("start-page.html"), "utf8").match(/id="start">([\s\S]*?)<\/script>/)[1], app = JSON.parse(textContent).start.runtime === "claude-app";
  const dlg = { innerHTML: "", open: false, opened: 0, showModal() { dlg.open = true; dlg.opened++; }, close() { dlg.open = false; p.tell("close"); }, querySelector: () => ({ focus() {} }) }, focus = [];
  const p = await draw(path.relative(ROOT, h.at("start-page.html")), { calm, stored, protocol, parts: { start: { textContent }, tabs: { innerHTML: "" }, end: dlg }, more: { "start-page.js": ["START_PAGE", () => live(h.live())] }, early: html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1],
    fetch: (url, o) => wire(() => wholeFetch(url, { ...o, headers: { origin: app ? new URL(url).origin : "null" } })) });
  Object.assign(p.ctx, { scrollY: 0, scrollTo() {} }); p.app.querySelector = s => ({ focus: () => focus.push(s), getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });
  const li = n => p.html().split(/(?=<li class="tn-ask)/).slice(1).find(x => x.includes(`data-n="${n}"`)) || "", foot = () => (p.html().match(/<footer class="dock">[\s\S]*/) || [""])[0];
  const near = (n, what, k) => ({ "button, a": {}, "[data-do]": { dataset: { do: what, k }, classList: { add() {} } }, ".dz": n && { dataset: { n: String(n) } } }), idle = async () => { await p.settle(); await until("the page to be calm", () => !p.run("busy")); await p.settle(); };
  const press = async (n, what, k) => { assert.match(n ? li(n) : p.html() + (dlg.open ? dlg.innerHTML : ""), new RegExp(`data-do="${what}"${k === undefined ? "" : ` data-k="${k}"`}(?! disabled)`), `the page draws ${what} ${k ?? ""} ${n || ""}`); p.press(near(n, what, k)); return idle(); };
  return { p, press, near, idle, li, foot, dlg, focus, type: (n, value) => { for (const l of p.listeners.filter(l => l.type === "input")) l.fn({ target: { value, closest: q => q === ".dz" ? { dataset: { n: String(n) } } : q === "[data-own]" ? {} : null } }); },
    // Of each question: "open", what was decided with the words, or "". The line over the first, what the page says went wrong, what its foot names as left, the last button for several, the page's own, and every control that answers.
    now: () => ASKED.map((_, i) => one(li(i + 1), /<div class="got"><span>([\s\S]*?)<\/span>/) || (/^<li class="[^"]*\bopen\b/.test(li(i + 1)) ? "open" : "")), line: () => one(p.html(), /<p class="none how"[^>]*>([\s\S]*?)<\/p>/), alert: () => one(p.html(), /role="alert">([\s\S]*?)<\/p>/), alone: () => [...foot().matchAll(/<small>(.*?)<\/small>/g)].map(m => text(m[1])),
    several: () => one(foot(), /<span class="rec-w">([\s\S]*?)<\/span>/), button: () => one(foot(), /class="big[^"]*"[^>]*>([\s\S]*?)<\/button>/), takes: () => /data-do=|<textarea|class="dock"/.test(p.html()) };
}
const same = (S, id) => `That ${id} ${S.same}`, took = (S, id) => `That ${id} ${S.took}`, gave = (id, option, by, words = "") => ({ id, option: `${option} ${id}`, by, text: words });
// Every question decided, the level by hand and the rest by as few presses as there are.
const decide = async at => { await at.press(1, "pick", 0); await at.press(2, "pick", 1); await at.press(0, "all"); };
const DECIDED = [gave("level", "This", "self"), gave("merge", "That", "self"), ...IDS.slice(2).map(id => gave(id, "That", "bulk"))];

// A press as a browser hands it on, which began at `from` and ended at `to`. Whether it reached the page.
const HOW = { "a mouse or a finger": ["pointerdown", { detail: 1 }], "Enter": ["keydown", { key: "Enter" }] }, HELD = ["keydown", { key: "Enter", repeat: true }];
async function tap(at, [down, more], near, from, to = from) {
  let no = false; const fire = (type, timeStamp, what) => { let stopped = false; for (const l of [true, false].flatMap(c => at.p.listeners.filter(l => l.type === type && l.capture === c))) if (!stopped) l.fn({ type, timeStamp, ...what, target: { closest: s => near[s] || null }, preventDefault() { no = true; }, stopImmediatePropagation() { stopped = true; } }); };
  fire(down, from, more); if (!no) fire("click", to, { detail: 0, ...more });
  await at.idle(); return !no;
}

for (const { name, root } of copies(NAME)) for (const [lang, S] of Object.entries(SAID)) {
  const it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn);

  for (const runtime of ["orca", "claude-app"]) it(`one answer by choice, one by its recommendation, a group and all that is left: one file holds each with how it was given, and the page then shows it as it was saved (${runtime})`, async t => {
    const h = hub(t, root, { lang, runtime }), at = await open(h, { protocol: runtime === "orca" ? "file:" : "http:" }), { p } = at;
    assert.match(at.line(), S.lines.take); assert.equal(at.now()[0], "open");
    await at.press(1, "pick", 0);
    assert.deepEqual(at.now().slice(0, 3), [`This level ${S.but("level")}`, "open", ""], "an answer opens the next");
    at.type(2, ` ${WORDS}\n`); await at.press(3, "rec"); await at.press(2, "pick", 1); await at.press(0, "group", 2);
    assert.deepEqual(at.now(), [`This level ${S.but("level")}`, `${same(S, "merge")} ${WORDS}`, took(S, "workers"), "open", "", took(S, "default"), took(S, "except"), ""]);
    await at.press(1, "redo"); assert.equal(at.now()[0], "open", "it can be changed until all are sent"); await at.press(1, "pick", 0);
    await at.press(0, "all");
    assert.deepEqual([at.button(), p.posts, h.saved()], [S.go, [], []], "no press of these sends anything");
    await at.press(0, "end"); p.run("{ const was = turn; globalThis.turns = []; turn = (change, where, still) => { was(change, where, still); turns.push([!!still, mode()]); }; }"); await at.press(0, "send"); await p.tick();
    assert.deepEqual(JSON.parse(JSON.stringify(p.ctx.turns)), [[false, "sent"]], "it is drawn once, so that the way to the top is not cut off");
    const [a, ...more] = h.list(), by = ["self", "self", "recommended", "bulk", "bulk", "bulk", "bulk", "bulk"];
    assert.deepEqual([a.answers, more, h.saved()], [IDS.map((id, i) => gave(id, i ? "That" : "This", by[i], i === 1 ? WORDS : "")), [], [`${a.id}.json`]]);
    assert.deepEqual([p.posts.length, at.takes(), at.now(), p.stored], [1, false, [`This level ${S.but("level")}`, `${same(S, "merge")} ${WORDS}`, ...IDS.slice(2).map(id => took(S, id))], {}], "to read, as it was saved, and the draft is gone");
    assert.match(at.line(), S.lines.sent); assert.equal(at.alert(), "");
    assert.equal(p.run("sent().id"), a.id, "by what start-page.js says");
  });

  it("the level and what a merge sets off are left open by a press on a group and on all, the foot names them, and the page's own button leads to the first and sends nothing", async t => {
    const h = hub(t, root, { lang }), at = await open(h), left = ["open", "", ...IDS.slice(2).map(id => took(S, id))];
    assert.deepEqual([at.several(), at.alone()], [S.other(6), [S.alone]]);
    await at.press(0, "group", 0); assert.deepEqual(at.now(), ["open", "", took(S, "workers"), took(S, "agent"), "", "", "", ""]);
    await at.press(0, "all"); assert.deepEqual([at.now(), at.button(), at.alone(), at.several()], [left, S.first(2), [S.alone], S.back], "the way back stands there at once");
    at.p.press({ ".dz": { dataset: { n: "2" } }, ".ask-q": {} }); assert.equal(at.now()[1], "open");
    await at.press(0, "end");
    assert.deepEqual([at.now(), at.focus.at(-1), at.dlg.opened], [left, '[data-n="1"] .ask-q', 0]);
    for (const what of ["end", "send"]) { at.p.press(at.near(0, what)); await at.idle(); }
    await at.press(1, "pick", 0); at.p.press(at.near(0, "send")); await at.press(0, "end");
    assert.deepEqual([at.now()[1], at.button(), at.dlg.opened, at.p.posts, h.saved()], ["open", S.first(1), 0, [], []]);
    await at.press(2, "pick", 0); assert.deepEqual([at.button(), at.alone()], [S.go, []]);
    const plain = await open(hub(t, root, { lang, questions: ASKED.slice(2) })); assert.deepEqual([plain.several(), plain.alone()], [S.all(6), []], "with none of these, all is all");
  });

  it("the way back takes back what the last press on several answered, and nothing else", async t => {
    const h = hub(t, root, { lang }), stored = {}, at = await open(h, { stored });
    await at.press(1, "pick", 0); await at.press(3, "rec"); await at.press(0, "group", 2); await at.press(0, "all");
    const before = at.now(); await at.press(2, "pick", 1);
    const late = await open(h, { stored }); await late.press(0, "back"); // also after a reload
    assert.deepEqual([before[4], late.now()], [took(S, "built"), [`This level ${S.but("level")}`, same(S, "merge"), took(S, "workers"), "open", "", took(S, "default"), took(S, "except"), ""]]);
    assert.deepEqual([late.several(), late.p.posts], [S.all(3), []]);
  });

  it("words of their own stand only where the question has room for them, and a question with words alone is left to them", async t => {
    const h = hub(t, root, { lang }), at = await open(h);
    assert.deepEqual(ASKED.map((_, i) => at.li(i + 1).includes("<textarea")), ASKED.map(q => q.words));
    at.type(8, WORDS); await decide(at); assert.equal(at.now()[7], "open"); await at.press(8, "pick", 0);
    await at.press(0, "end"); await at.press(0, "send");
    assert.deepEqual(h.list()[0].answers, [...DECIDED.slice(0, 7), gave("days", "This", "self", WORDS)]);
    assert.ok(!at.p.html().includes("<b>\"after"), "the words are text");
  });

  it("the window says what will happen, with the level by its name, how many came by the recommendation and every answer, and its button alone sends, once", async t => {
    const h = hub(t, root, { lang }), at = await open(h), says = () => text(at.dlg.innerHTML.replace(/<\/?b>/g, "")), lists = () => [...at.dlg.innerHTML.matchAll(/<li value="(\d)">([\s\S]*?)<\/li>/g)].map(m => `${m[1]} ${text(m[2])}`);
    at.type(2, WORDS); await decide(at); at.p.press(at.near(0, "send")); await at.press(0, "end");
    assert.ok(says().includes(S.level) && says().includes(S.many(6, 8)), says());
    assert.deepEqual(lists(), IDS.map((id, i) => `${i + 1} name-${id}: ${i ? "That" : "This"} ${id}${i === 1 ? ` ${WORDS}` : ""}`));
    assert.deepEqual([...at.dlg.innerHTML.matchAll(/data-do="(\w+)"[^>]*>(.*?)</g)].map(m => m.slice(1)), [["stay", S.stay], ["send", S.send]]);
    await at.press(0, "stay"); assert.deepEqual([at.dlg.open, at.p.posts], [false, []]);
    await at.press(0, "end"); const twice = at.near(0, "send"); at.p.press(twice); at.p.press(twice); await at.idle();
    assert.deepEqual([at.p.posts.length, h.saved().length], [1, 1]);
    const own = await open(hub(t, root, { lang, questions: ASKED.slice(1, 3) })); await own.press(1, "pick", 1); await own.press(2, "pick", 1); await own.press(0, "end");
    assert.ok(text(own.dlg.innerHTML).includes(S.none) && !own.dlg.innerHTML.includes(S.level.split(" ")[0] + " autonomy"), "a start that asks for no level says nothing of one");
    const coded = await open(hub(t, root, { lang, questions: [question("level", "settings", { words: false, bulk: false, options: [{ name: "`npm` level", text: "Why" }, { name: "That level", text: "Why" }] })] })); await coded.press(1, "pick", 0); await coded.press(0, "end");
    assert.deepEqual([coded.dlg.innerHTML.split("<b><code>npm</code> level</b>").length, coded.dlg.innerHTML.includes("`")], [3, false], "the name of an option as it stands on the page");
  });

  for (const calm of [true, false]) it(`a press counts only for what stood there when it began: a second click, a held Enter and one from before the page was drawn answer and send nothing (${calm ? "no motion" : "in motion"})`, async t => {
    for (const [how, keys] of Object.entries(HOW)) {
      const h = hub(t, root, { lang }), at = await open(h, { calm }), { p } = at; let clock = 1e6;
      assert.equal(await tap(at, keys, at.near(1, "pick", 0), 0), false, `${how}: begun before the page was drawn`);
      Object.assign(p.ctx, { performance: { now: () => clock }, setTimeout: fn => fn() });
      const stands = () => JSON.stringify([at.now(), at.dlg.open, p.posts.length]);
      for (const [on, ...then] of [[[1, "pick", 0], [2, "pick", 1]], [[2, "pick", 1], [3, "pick", 1]], [[0, "all"], [0, "back"], [0, "end"]], [[0, "end"], [0, "send"]], [[0, "send"], [0, "send"], [0, "end"]]]) {
        const was = stands(); assert.equal(await tap(at, keys, at.near(...on), clock += 810), true);
        const after = stands(); assert.notEqual(after, was, `${how}: ${on}`);
        for (const next of then) for (const ms of [0, 120, 790]) { await tap(at, keys, at.near(...next), clock + ms, clock + ms + 900); await tap(at, HELD, at.near(...next), clock + 2000); assert.equal(stands(), after, `${how}: ${next}, ${ms} ms after ${on}`); }
      }
      assert.deepEqual([p.posts.length, h.saved().length, h.list()[0]?.answers], [1, 1, DECIDED], how);
    }
  });

  it("two tabs show each other's answers, and the second that submits sends nothing", async t => {
    const h = hub(t, root, { lang }), stored = {}, a = await open(h, { stored }), b = await open(h, { stored });
    await decide(a); b.p.tell("storage"); await b.idle(); assert.deepEqual([b.now(), b.button()], [a.now(), S.go]);
    await b.press(0, "end"); await a.press(1, "redo"); await a.press(1, "pick", 1); await b.press(0, "send");
    assert.deepEqual([b.dlg.open, b.p.posts, h.saved(), b.now()], [false, [], [], a.now()], "what the window showed is over once the other tab changed an answer");
    await b.press(0, "end"); await a.press(0, "end"); await a.press(0, "send"); await b.press(0, "send");
    assert.deepEqual([a.p.posts.length, b.p.posts.length, h.saved().length, b.now(), b.takes()], [1, 0, 1, a.now(), false]); assert.match(b.line(), S.lines.sent);
  });

  it("one that did not arrive can be sent again, and one whose reply was lost is found and not sent twice", async t => {
    const h = hub(t, root, { lang }); let fate = "away";
    const at = await open(h, { live: v => fate === "late" ? { ...v, answer: undefined } : v, wire: async send => { if (fate === "away") throw Error("no way"); await send(); throw Error("the reply is lost"); } });
    await decide(at); await at.press(0, "end"); await at.press(0, "send");
    assert.match(at.alert(), S.own); assert.deepEqual([at.button(), h.saved(), Object.keys(at.p.stored).length], [S.go, [], 1], "the answers stay");
    fate = "late"; await at.press(0, "end"); await at.press(0, "send"); assert.deepEqual([h.saved().length, at.button()], [1, S.go], "nobody can tell yet");
    await at.press(0, "end"); fate = "lost"; await at.press(0, "send");
    assert.deepEqual([at.p.posts.length, h.saved().length, at.takes(), at.alert(), at.p.stored], [2, 1, false, "", {}]); assert.match(at.line(), S.lines.sent);
    const blind = hub(t, root, { lang }), sure = await open(blind, { live: v => ({ ...v, answer: undefined }) }); await decide(sure); await sure.press(0, "end"); await sure.press(0, "send");
    assert.deepEqual([sure.takes(), sure.now()[0], blind.saved().length], [false, `This level ${S.but("level")}`, 1], "one that was saved is not offered again, also where start-page.js does not say so yet"); assert.match(sure.line(), S.lines.sent);
    const gone = hub(t, root, { lang }), cut = await open(gone, { wire: async () => { gone.run("startserve.cjs", "--stop"); throw Error("lost"); } }); await decide(cut); await cut.press(0, "end"); await cut.press(0, "send");
    assert.match(cut.line(), S.lines.stopped); assert.ok(cut.alert() && !cut.line().includes(S.unsent), "what nobody can tell is not said");
    const other = hub(t, root, { lang }), found = await open(other, { wire: async send => { await send(); throw Error("lost"); } });
    await decide(found); await found.press(0, "end"); await found.press(0, "send");
    assert.deepEqual([found.takes(), found.alert(), other.saved().length], [false, "", 1], "or by the reading right after");
  });

  it("each reason the server can give is a sentence of its own, and the answers stay", async t => {
    const reasons = new Set([...fs.readFileSync(path.join(ROOT, root, "skills/hub/scripts/startserve.cjs"), "utf8").split("\nconst crypto")[1].matchAll(/why: "(\w+)"/g)].map(m => m[1])), h = hub(t, root, { lang }), seen = new Map(), stored = {}, TWIN = { origin: "host", method: "request" }; let why = "", out;
    assert.ok(reasons.size >= 15, [...reasons].join()); await decide(await open(h, { stored }));
    for (why of [...reasons, "nothing it knows"]) {
      out = false; // a token is refused once the server was started again, which start-page.js then says
      const at = await open(h, { stored: { ...stored }, live: v => out && why === "token" ? { ...v, token: "0".repeat(32) } : v, wire: () => { out = true; return Response.json({ why }, { status: ["host", "origin", "token"].includes(why) ? 403 : 409 }); } }); await at.press(0, "end"); await at.press(0, "send");
      const says = at.alert(); assert.match(says, S.own, why); assert.ok(says.length > 20 && says.split(/[.] ?/).length > 2, `${why}: what happened and what to do, in "${says}"`);
      for (const [other, said] of seen) assert.equal(says === said, other === TWIN[why] || why === TWIN[other], `${why} and ${other}`);
      seen.set(why, says);
      assert.deepEqual([at.button(), Object.keys(at.p.stored).length], [why === "changed" ? "" : S.go, 1], why);
    }
    assert.deepEqual(h.saved(), []);
  });

  it("questions that change after the page was opened: nothing is sent or saved, the page says so, and its draft answers no other questions", async t => {
    const h = hub(t, root, { lang }), stored = {}, at = await open(h, { stored }), old = h.live(), late = await open(h, { stored, live: v => ({ ...v, asked: old.asked }) });
    await decide(at); await at.press(0, "end"); late.p.tell("storage"); await late.idle(); await late.press(0, "end");
    h.write({ questions: ASKED.map(q => q.id === "level" ? { ...q, ask: "Another?" } : q) }); await until("the server to see it", () => h.live().asked !== old.asked);
    await at.press(0, "send"); assert.deepEqual([at.p.posts, at.takes(), h.saved()], [[], false, []]); assert.match(at.line(), S.lines.old); assert.ok(at.line().endsWith(S.unsent), at.line());
    await late.press(0, "send"); assert.deepEqual([late.p.posts.length, late.takes(), h.saved()], [1, false, []], "the server refuses what the page could not know"); assert.match(late.line(), S.lines.old);
    const now = await open(h, { stored }); assert.deepEqual([now.now(), now.button()], [["open", ...Array(7).fill("")], S.first(8)]);
  });

  it("where it takes no answer the page is to read and its line says why, with what was decided once it was answered", async t => {
    const SHOW = async (h, o) => { const at = await open(h, { stored: { ...o?.stored }, ...o }); assert.deepEqual([at.takes(), at.p.posts], [false, []]); return at; }, stored = {};
    const none = await SHOW(hub(t, root, { lang, serve: false })); assert.match(none.line(), S.lines.read);
    const h = hub(t, root, { lang }), tab = await open(h, { stored }); await tab.press(1, "pick", 0);
    for (const [line, live] of [["silent", v => ({ ...v, at: Date.now() - 180000 })], ["form", v => ({ ...v, asked: undefined })], ["nobody", v => ({ ...v, port: undefined, token: undefined, ended: "nobody" })]]) { const at = await SHOW(h, { stored, live }); assert.match(at.line(), S.lines[line], line); assert.deepEqual([at.now(), at.line().endsWith(S.unsent)], [["open", ...Array(7).fill("")], true], `${line}: a draft is no answer`); }
    h.run("startserve.cjs", "--stop"); await tab.p.tick(); assert.match(tab.line(), S.lines.stopped); assert.equal(tab.takes(), false, "a page that was open follows");
    h.run("startserve.cjs", "--start"); await tab.p.tick(); assert.deepEqual([tab.takes(), tab.now()[0]], [true, `This level ${S.but("level")}`], "and takes them again, with the draft");
    fs.writeFileSync(h.at("state.js"), ""); await h.ends(); await tab.p.tick(); assert.match(tab.line(), S.lines.started);
    const app = await SHOW(hub(t, root, { lang, runtime: "claude-app" }), { protocol: "file:" }); assert.match(app.line(), S.lines.file);
    const g = hub(t, root, { lang }), at = await open(g); await decide(at); await at.press(0, "end"); await at.press(0, "send");
    const shown = at.now(); g.run("startserve.cjs", "--answered", g.list()[0].id); fs.writeFileSync(g.at("state.js"), ""); await g.ends(); await at.p.tick();
    for (const page of [at, await SHOW(g)]) { assert.deepEqual([page.now(), page.takes()], [shown, false]); assert.match(page.line(), S.lines.sent); }
  });
}
