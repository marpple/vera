"use strict";
// closing-page and start-page: the tabs of the three stages on the dashboard, the start page and the closing page. Each leads to a page that the hub folder holds and says why where there is none.
// The pages are the ones pages.cjs builds in a folder of the test, drawn over the state.js and the live.js of a case, and one case runs the copy's real sync.cjs. How the tabs look and move is seen in a browser.
require("./git-env.cjs");
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), vm = require("node:vm"), { spawn, execFileSync } = require("node:child_process");
const { draw, cssRules, DASHBOARD, ASKS } = require("./page.cjs"), { until, atEnd } = require("./helpers.cjs"), { endOwn } = require("./own.cjs"), { copies } = require("./channel.cjs"), { question, text, strip, stages, rooms, hub: folder, open } = require("./start.cjs");

const ROOT = path.join(__dirname, ".."), HOME = "dashboard.html", START = "start-page.html", CLOSE = "closing.html";
const REPORT = JSON.stringify({ feature: "F", lead: "L", span: { began: "", merged: null }, ...Object.fromEntries(["items", "other", "care", "followUps", "settled", "alone", "noCi", "specChanges", "offBaseline", "kept", "checks", "stalls"].map(k => [k, []])) });
const SAID = { en: { names: ["Start", "Development", "Close"], loop: "a walkthrough for each PR", chat: "settled in the chat", opens: "opens after the start", later: "opens once all is merged", none: "has no page", left: "2 to decide", report: "Report", started: /^The hub has started already\. What was not answered here was settled in the hub chat/, yes: /^You approved this plan/, ran: /^The work started by this plan/ },
  ko: { names: ["시작", "개발", "마무리"], loop: "PR마다 워크스루", chat: "채팅에서 정했습니다", opens: "시작한 뒤에 열립니다", later: "모두 병합한 뒤에 열립니다", none: "화면이 없습니다", left: "정하실 것 2 건", report: "보고서", started: /^허브가 이미 시작했습니다\. 여기서 답하지 않으신 것은 허브 채팅에서 정했습니다/, yes: /^이 계획을 승인하셨습니다/, ran: /^이 계획으로 작업을 시작했습니다/ } };
const row = (S, ...tabs) => tabs.map(([to, small = ""], i) => [to, S.names[i], small]), early = html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1];
const PLAN = { id: "PLAN", status: "answered", text: "Start with this plan?", options: ["Start", "Change"], answer: "Start", items: [] };
const js = (name, value) => `window.${name} = ${JSON.stringify(value)};\n`, put = (h, ...names) => { for (const name of names) fs.writeFileSync(h.at(name), name === "state.js" ? js("HUB_STATE", { v: 2, lang: "en" }) : name === "report.json" ? REPORT : ""); };
// A tab's own storage, as it is while one page of the hub after another stands in it.
const shelf = (kept = {}) => ({ kept, before: `{ const kept = ${JSON.stringify(kept)}; window.sessionStorage = { kept, getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: k => { delete kept[k]; } }; }\n` }), leave = p => { p.tell("pagehide"); return shelf(JSON.parse(JSON.stringify(p.ctx.sessionStorage.kept))); };

// What stands before every other listener hears of a press or a key on `q` that began before the page was drawn: whether it was stopped.
const hear = (p, q, ...types) => { let no = false; for (const type of types) for (const l of p.listeners.filter(l => l.type === type && l.capture)) l.fn({ type, detail: 1, timeStamp: 0, preventDefault() { no = true; }, stopImmediatePropagation() {}, target: { closest: s => s === q ? {} : null } }); return no; };

for (const { name, root } of copies("start-page")) for (const [lang, S] of Object.entries(SAID)) {
  const it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn), board = async (state, live, o) => { const tabs = strip(), p = await draw(root + DASHBOARD, { state: { lang, ...state }, live, parts: { tabs }, ...o }); return { p, tabs, row: () => stages(tabs.innerHTML) }; };
  const closing = async (h, state, live) => { assert.equal(h.run("pages.cjs", "closing"), "ok: closing.html"); const tabs = strip(); closing.p = await draw(path.relative(ROOT, h.at(CLOSE)), { state: { lang, ...state }, live, parts: { tabs, report: { textContent: fs.readFileSync(h.at(CLOSE), "utf8").match(/id="report">([\s\S]*?)<\/script>/)[1] } }, early }); return stages(tabs.innerHTML); };

  it("the dashboard leads to the start page where the folder holds one, and to the closing page once it is there, also in a hub that is closed, and says why where it does not", async () => {
    const at = async (state, live) => (await board(state, live)).row(), dev = ["", S.loop], left = { closing: { left: 2 } };
    for (const [why, state, pages, start, close] of [
      ["it works, with a start page", {}, { start: true, dashboard: true }, [START], ["", S.later]], ["it was settled in the chat, or is older", {}, { start: false, dashboard: true }, ["", S.chat], ["", S.later]], ["a sync that does not say", {}, undefined, [""], ["", S.later]],
      ["it waits at its close", left, { start: true, dashboard: true, closing: true }, [START], [CLOSE, S.left]], ["it is closed", { ...left, closed: true }, { start: true, dashboard: true }, [START], [CLOSE, S.report]], ["closed without a page", { closed: true }, { start: false, dashboard: true }, ["", S.chat], ["", S.none]],
      ["state.js names a page that is not there", left, { start: true, dashboard: true, closing: false }, [START], ["", S.none]]]) assert.deepEqual(await at(state, { pages }), row(S, start, dev, close), why);
    assert.deepEqual(await at({}, null), row(S, [""], dev, ["", S.later]), "before live.js is there it says nothing of the start");
    const on = await board({ closed: true, ...left }, { pages: { start: true } }); on.p.set({ live: { pages: { start: true }, at: new Date(0).toISOString() } }); await on.p.tick();
    assert.deepEqual([on.row()[0][0], on.tabs.writes], [START, ["all"]], "the sync of a closed hub is gone, and what it wrote last still holds");
  });

  it("the closing page leads to the start page and to the dashboard where the folder holds them, and says why where not, with no sync to ask", async t => {
    const h = folder(t, root, { lang, serve: false }); fs.writeFileSync(h.at("state.js"), js("HUB_STATE", { v: 2, lang })); put(h, "report.json");
    for (const [files, start, dev] of [[[], ["", S.chat], ["", S.none]], [[HOME], ["", S.chat], [HOME, S.loop]], [[START, HOME], [START], [HOME, S.loop]]]) { put(h, ...files); assert.deepEqual(await closing(h, { closed: true, closing: { left: 0 } }, null), row(S, start, dev, [""]), files.join()); }
    fs.rmSync(h.at(HOME)); assert.deepEqual(await closing(h, {}, null), row(S, [START], ["", S.none], [""]));
  });

  it("the start page leads to the dashboard and to the closing page where the folder holds them, and says when each opens, or that there is none", async t => {
    const h = folder(t, root, { lang, serve: false }), at = async (state, live, files = []) => { put(h, ...files); return stages((await open(h, { of: { state: state && { lang, ...state }, live } })).tabs.innerHTML); };
    assert.deepEqual(await at(null, null), row(S, [""], ["", S.opens], ["", S.later]));
    assert.deepEqual(await at({}, { pages: { dashboard: false } }), row(S, [""], ["", S.opens], ["", S.later]));
    assert.deepEqual(await at({}, { pages: { dashboard: true } }), row(S, [""], [HOME, S.loop], ["", S.later]), "a page that was not built again after the start");
    for (const [state, live, close] of [[{}, {}, ["", S.later]], [{ closing: { left: 2 } }, {}, [CLOSE]], [{ closing: { left: 0 }, closed: true }, null, [CLOSE]], [{ closed: true }, null, ["", S.none]], [{ closing: { left: 2 } }, { pages: { closing: false } }, ["", S.none]]]) assert.deepEqual(await at(state, live, [HOME]), row(S, [""], [HOME, S.loop], close), JSON.stringify([state, live]));
  });

  it("a start page that is open since the start gets each link once its page is there, with no reload, and no other tab is drawn anew", async t => {
    const h = folder(t, root, { lang }), at = await open(h), pages = { start: true, dashboard: true }, look = async (...of) => { if (of.length) at.p.set({ state: { lang, ...of[0] }, live: of[1] }); await at.p.tick(); return stages(at.tabs.innerHTML).map(x => x[0]); };
    at.tabs.writes.length = 0; const room = rooms(at.tabs.innerHTML); assert.deepEqual(room, [[S.names[0]], [`${S.names[1]} ${S.loop}`, `${S.names[1]} ${S.opens}`].sort(), [S.names[2], `${S.names[2]} ${S.later}`, `${S.names[2]} ${S.none}`].sort()], "each tab has room from the start for all it can come to say, so that it never runs over the next one");
    assert.deepEqual([await look(), at.p.loads.includes("state.js")], [["", "", ""], false], "while the server takes the answers nothing else is read");
    put(h, "state.js"); await h.ends(); const stood = []; at.p.ctx.scrollTo = o => stood.push(o.top); let tall = 0; at.p.app.querySelectorAll = q => q === ".sec" ? [{ getBoundingClientRect: () => ({ top: 90 + 46 * tall++, bottom: 900 }) }] : [];
    assert.deepEqual([await look({}, { pages }), await look(), at.tabs.writes], [["", HOME, ""], ["", HOME, ""], [1]]);
    assert.equal(stood.at(-1), 0, "and a page that stands at its top still does, tabs in sight, though what stands under them got longer");
    assert.deepEqual([await look({ closing: { left: 2 } }, { pages }), await look({ closing: { left: 1 } }, { pages }), at.tabs.writes], [["", HOME, CLOSE], ["", HOME, CLOSE], [1, 2]]);
    assert.deepEqual(rooms(at.tabs.innerHTML), room, "and keeps it, so that nothing beside or below it moves"); assert.ok([...at.tabs.innerHTML.matchAll(/<(?:a|span) class="was"[^>]*>/g)].every(m => m[0].endsWith(' inert aria-hidden="true">') && !m[0].includes("href")), "what only keeps the room is no link and is not read out");
  });

  it("opened after the start, the start page shows every answer that was given and takes none, however the start went on", async t => {
    const h = folder(t, root, { lang, questions: [question("built", "made"), question("days", "rest")] }); let at = await open(h);
    await at.press(1, "pick", 0); await at.press(0, "all"); await at.press(0, "end"); await at.press(0, "send");
    const gave = at.now(), pid = Number(fs.readFileSync(h.at("start-page.pid"), "utf8")); assert.ok(gave[0].startsWith("This built") && gave[1].startsWith("That days"));
    endOwn([{ pid, at: Date.now(), words: h.at() }]); await until("the server to be gone", () => { try { return !process.kill(pid, 0); } catch { return true; } });
    const of = { state: { lang, autonomy: "low", decisions: [PLAN] }, live: { pages: { start: true, dashboard: true } } }, shows = (page, why, says = S.yes) => { assert.deepEqual([page.now().slice(0, 2), page.takes()], [gave, false], why); assert.match(text(page.p.html().split('class="what" role="status">')[1]), says, why); assert.ok(stages(page.tabs.innerHTML)[1][0], why); };
    at.p.run("{ const was = Date.now; Date.now = () => was() + 180000; }"); at.p.set(of); await at.p.tick(); shows(at, "its server ended without a word, and another session built the hub");
    put(h, "state.js", HOME); shows(await open(h, { of }), "built again");
    fs.rmSync(h.at("start-page.js")); shows(await open(h, { of }), "start-page.js is gone");
    shows(await open(h, { of: { ...of, live: null } }), "a closed hub, or one whose sync does not run");
    shows(await open(h, { of: { ...of, state: { ...of.state, autonomy: "high" } } }), "the level was raised later", S.ran);
    const part = folder(t, root, { lang }), one = await open(part); await one.press(1, "pick", 0); const { asked } = JSON.parse(fs.readFileSync(part.at("start-page.html"), "utf8").match(/id="start">([\s\S]*?)<\/script>/)[1]);
    const late = await open(part, { of, live: v => ({ ...v, answer: { asked, answers: [{ id: "built", option: "This built", by: "self", text: "" }] } }) }); assert.ok(!/class="next" href/.test(late.p.html()) && late.p.html().includes('data-c="left">0<'), "a question that was left open then was settled since");
  });

  it("a start that was settled in the chat says so once the hub runs, calls nothing open, and takes no press, no key and no draft of before", async t => {
    for (const live of [() => null, v => ({ ...v, port: undefined, ended: "stopped" }), v => ({ ...v, asked: undefined }), v => v]) {
      const h = folder(t, root, { lang }), stored = {}, first = await open(h, { stored }); await first.press(1, "pick", 3); await first.press(2, "pick", 0); put(h, HOME);
      const at = await open(h, { stored, live, of: { state: { lang }, live: {} } }), html = text(at.p.html());
      assert.match(at.line(), S.started); assert.deepEqual([at.takes(), at.now().filter(x => x !== "open" && x), at.p.html().includes('class="next" href'), /vf-ask/.test(at.p.html()), at.p.html().match(/data-c="left">(\d+)/)[1]], [false, [], false, false, "0"]);
      assert.ok(!/Not decided yet|To decide before|아직 정하지|시작하기 전에/.test(html)); assert.ok(html.split(lang === "ko" ? "채팅에서 정했습니다" : "Settled in the chat").length > 1);
      const was = at.p.html(); at.level.press(0); at.level.key(1, "ArrowUp"); at.p.press(at.near(2, "pick", 1)); at.p.press(at.near(0, "all")); at.p.press(at.near(0, "end")); at.p.press(at.near(0, "send")); await at.idle();
      assert.deepEqual([at.p.posts, at.p.html() === was, h.saved()], [[], true, []]);
    }
  });

  it("a press on a tab counts from the first moment, while one on a button that answers does not yet", async t => {
    const h = folder(t, root, { lang, serve: false }); put(h, HOME); const start = await open(h), end = folder(t, root, { lang, serve: false }); put(end, HOME, START, "report.json", "state.js"); await closing(end, { closing: { left: 2 } }, {});
    for (const p of [start.p, closing.p]) assert.deepEqual([hear(p, "#tabs a", "pointerdown", "click"), hear(p, "button, a", "pointerdown", "click")], [false, true]);
  });

  it("what was typed or chosen and not sent is there again after a look at another page, on the dashboard and on the start page", async t => {
    const first = await board(ASKS.state, ASKS.live, { early: () => shelf().before }), form = (p, n) => p.run(`ACTS.findIndex(a => a.key === ${JSON.stringify(n)})`), key = first.p.html().match(/data-reason="(.*?)"/)[1];
    first.p.run(`DRAFT["decision:K1"] = WROTE.x = "half a <b>sentence"; WROTE["decision:K1"] = JSON.stringify(ACTS[${form(first.p, "decision:K1")}].extra); PICK["decision:K1"] = { k: 1, of: WROTE["decision:K1"] }; promptStatus(${JSON.stringify(key)}).reason = "because";`);
    const back = await board(ASKS.state, ASKS.live, { early: () => leave(first.p).before }), n = form(back.p, "decision:K1");
    assert.match(back.p.html(), /<textarea[^>]*>half a &lt;b&gt;sentence<\/textarea>/); assert.match(back.p.html(), new RegExp(`data-ans="${n}" data-opt="1"[^>]* aria-pressed="true"`)); assert.match(back.p.html(), /data-reason="[^>]* value="because"/);
    assert.deepEqual(Object.keys(back.p.ctx.sessionStorage.kept), [], "taken back once, so that a page which broke off brings back nothing that was sent since");
    // The field of a talk is an element of its own, which the stand-in of the page does not make: one that holds what the page asks of it.
    const talk = p => { const ta = { value: "", style: {}, scrollHeight: 20 }; p.ctx.requestAnimationFrame = fn => fn(); p.ctx.document.createElement = () => ({ dataset: {}, firstChild: { addEventListener() {} }, querySelector: () => ta }); p.run('qaBoxOf("K1")'); return ta; };
    talk(back.p).value = "why <ten>?"; const again = await board(ASKS.state, ASKS.live, { early: () => leave(back.p).before }), unseen = await board(ASKS.state, ASKS.live, { early: () => leave(again.p).before });
    assert.equal(talk(unseen.p).value, "why <ten>?", "also where the talk was not opened in between"); talk(unseen.p).value = "";
    const changed = await board({ ...ASKS.state, decisions: [{ ...ASKS.state.decisions[1], text: "Another question?" }] }, ASKS.live, { early: () => leave(back.p).before });
    assert.ok(!/<textarea[^>]*>half/.test(changed.p.html()) && !/aria-pressed="true"/.test(changed.p.html()), "it answers no other question");
    // The open list of all the hub's suggestions, with one row left out, the level they were about to ask for, and the lists they opened.
    const all = { decisions: ["K1", "K2", "K3"].map(id => ({ id, status: "open", text: `Which ${id}?`, options: ["This", "That"], recommend: "That" })) }, press = (p, q, e, type = "click") => { for (const l of p.listeners.filter(l => l.type === type)) { try { l.fn({ type, detail: 1, preventDefault() {}, target: { matches: s => s === q, closest: s => s === q ? e : null, ...e } }); } catch {} } };
    const list = await board(all, {}, { early: () => shelf().before }); press(list.p, "[data-bk]", { dataset: { bk: "apply" } }); list.p.run("BULK.off[bulkOf()[1].a.key] = true; lvOpen = true; lvSel = 'medium'; OPEN.log = true; SUM.Lane = true; QA_OPEN.add('K1');");
    const rows = p => p.run("[bulkOf().map(x => [pickOf(x.a), !!BULK?.off[x.a.key]]), lvOpen, lvSel, lvConfirm, OPEN.log, SUM.Lane, QA_OPEN.has('K1')]"), had = JSON.stringify(rows(list.p)), went = await board(all, {}, { early: () => leave(list.p).before });
    assert.equal(had, JSON.stringify([[[1, false], [1, true], [1, false]], true, "medium", false, true, true, true])); assert.equal(JSON.stringify(rows(went.p)), had); assert.equal((went.p.run("bulkHtml()").match(/type="checkbox"[^>]*checked/g) || []).length, 2, "the list is open, with the row left out");
    went.p.ctx.setTimeout = fn => fn(); hear(went.p, "#tabs a", "pointerdown", "click"); went.p.run("lvClose()"); hear(went.p, "#tabs a", "pointerdown", "click"); const next = async more => rows((await board(all, {}, { early: () => leave(went.p).before + (more || "") })).p);
    assert.equal(JSON.stringify(await next()), had, "the press on the tab itself, which shuts the panel of the level as any press beside it does, loses no level, however slow the next page is and however often they press");
    for (const view of ["s", "m"]) assert.equal((await next(`document.documentElement.dataset.view = "${view}"; Object.assign(document.getElementById("app"), { children: [], style: { setProperty() {} } });`))[5], view === "s" ? undefined : true, `the lanes start as the view shows them where it was changed to or from "at a glance" meanwhile: ${view}`);
    hear(went.p, "", "pointerdown"); assert.deepEqual([...await next()].slice(1, 3), [false, ""], "after a press elsewhere the panel is as that press left it");
    const h = folder(t, root, { lang, serve: false }), of = { state: { lang, autonomy: "low", decisions: [{ ...PLAN, status: "open", items: ["N1"] }] }, live: {} }; put(h, HOME); const plan = await open(h, { of, before: shelf().before });
    for (const l of plan.p.listeners.filter(l => l.type === "input")) l.fn({ target: { value: "N1 <last>", closest: q => q === "[data-plan]" ? {} : null } });
    assert.match((await open(h, { of, before: leave(plan.p).before })).p.html(), /<textarea class="own" data-plan[^>]*>N1 &lt;last&gt;<\/textarea>/);
  });
}

for (const { name, root } of copies("start-page")) {
  test(`${name}: the sync writes which pages the folder holds, what it wrote last stays once the hub is closed, and it saves no answer to the questions of a start`, { timeout: 120000 }, async t => {
    const h = folder(t, root, { serve: false }), write = more => { fs.writeFileSync(h.at("new"), js("HUB_STATE", { v: 2, runtime: "claude-app", lang: "en", title: "T", owner: "D", lanes: [], workers: [], decisions: [], needs: [], log: [], ...more })); fs.renameSync(h.at("new"), h.at("state.js")); };
    const live = () => { try { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(h.at("live.js"), "utf8"), c); return JSON.parse(JSON.stringify(c.window.HUB_LIVE)); } catch { return null; } }, says = pages => until(JSON.stringify(pages), () => JSON.stringify(live()?.pages) === JSON.stringify(pages));
    write(); fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), h.at("sync.cjs")); fs.mkdirSync(h.at("transcripts"));
    const kid = spawn(process.execPath, [h.at("sync.cjs")], { stdio: "ignore", env: { ...process.env, VERA_CYCLE_MS: "60", VERA_TRANSCRIPTS: h.at("transcripts"), VERA_UPDATE_CHECK: "0" } }), over = () => kid.exitCode !== null || kid.signalCode !== null;
    atEnd(t, async () => { kid.kill("SIGKILL"); await until("the sync to exit", over); });
    await says({ start: false, dashboard: false }); put(h, START, HOME); await says({ start: true, dashboard: true });
    const { port, token } = await until("its door", () => live()?.walk), base = `http://127.0.0.1:${port}`, { asked } = JSON.parse(fs.existsSync(h.at(START)) && h.run("pages.cjs", "start-page") && fs.readFileSync(h.at(START), "utf8").match(/id="start">([\s\S]*?)<\/script>/)[1]);
    for (const body of [{ asked, answers: [{ id: "level", option: "High", by: "self", text: "" }] }, { kind: "start", ref: "start", asked, answers: [] }]) { const r = await fetch(`${base}/answer`, { method: "POST", headers: { origin: base }, body: JSON.stringify({ token, ...body }) }); assert.ok(r.status >= 400 && r.status < 500, `${r.status}`); await r.text(); }
    assert.deepEqual(h.saved(), []); assert.equal((await fetch(`${base}/${START}`)).status, 200, "and it serves the page the tab leads to");
    write({ closing: { left: 1 } }); await says({ start: true, dashboard: true, closing: false }); put(h, CLOSE); await says({ start: true, dashboard: true, closing: true });
    write({ closing: { left: 0 }, closed: true }); await until("the sync to end", over); assert.deepEqual(live().pages, { start: true, dashboard: true, closing: true });
  });

  test(`${name}: each of the two experiments without the other has no tab that leads to a page it lacks`, { skip: root ? false : "no experiment here" }, async t => {
    const alone = feature => { const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-tabs-"))); atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true }); execFileSync("git", ["apply", "--unidiff-zero", path.join(ROOT, "tools/canary", `${feature}.patch`)], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dir) } }); return dir; };
    const one = alone("closing-page"), two = alone("start-page"), tabs = strip(), has = (dir, file) => fs.existsSync(path.join(dir, "skills/hub", file));
    assert.deepEqual([[one, "pages/start-page.html"], [two, "pages/closing.html"], [two, "scripts/pages.cjs"]].map(x => has(...x)), [false, false, false], "what each lacks");
    await draw(path.relative(ROOT, path.join(one, DASHBOARD)), { live: { pages: { start: false, dashboard: true } }, parts: { tabs } }); assert.deepEqual(stages(tabs.innerHTML).map(x => x[0]), ["", "", ""]);
    const html = fs.readFileSync(path.join(two, DASHBOARD), "utf8"); assert.deepEqual([html.includes('id="tabs"'), /href="(?:start-page|closing)\.html"/.test(html)], [false, false], "no tabs at all, and no page that could be built");
  });

  test(`${name}: what a tab says of a page that is not there is read at every width, and the page's own stage is no link`, () => {
    const html = fs.readFileSync(path.join(ROOT, root, DASHBOARD), "utf8"), css = html.match(/\nnav\.ph \{[\s\S]*?<\/style>/)[0].replace("</style>", "");
    const hides = cssRules(css).filter(r => /display: none|font-size: 0/.test(r.body) && /small/.test(r.selector)).map(r => r.selector); assert.ok(hides.length);
    for (const s of hides) assert.ok(/\.on\b|> a\b|:has\(b\)/.test(s), `${s} hides only what stands beside a name that leads somewhere, or the page's own`);
  });
}
