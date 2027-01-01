"use strict";
// start-page: the work plan on the start page, and its approval. Once state.js stands, the page shows the plan that its decision PLAN asks about and takes the answer by the way of the dashboard, `POST /answer` of sync.cjs.
// The first cases draw the page over a state.js and a live.js of the test, in both locales; the ones that send run the copy's real sync.cjs beside it, over the folder that the page's own start left. How it looks and moves is seen in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), { spawn, spawnSync } = require("node:child_process");
const { draw, TOKEN } = require("./page.cjs"), { until, atEnd } = require("./helpers.cjs"), { copies, stableHas } = require("./channel.cjs"), { question, text, one, hub: folder, open } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), WORDS = 'N5 <b>"first"</b>\nplease';
const GO = "Start with <this> plan", CHANGE = "Change the plan", PLAN = { id: "PLAN", status: "open", text: "Start with this plan? `no` worker starts before.", options: [GO, CHANGE], recommend: GO, items: ["N1"] };
const item = (id, more) => ({ id, title: `Title <${id}>`, status: "todo", phases: 0, base: "main", ...more }), lane = (name, ...items) => ({ name, countsAsPr: true, items });
// N1 and N5, whose `ext` is spaces alone, can start, N6 could but for a third place, N7 waits for a decision, N8 for what the hub wrote, N9 for the developer's word, N0 for somebody else's pull request, and the others for an item. P30 is merged, P31 somebody else's, and P32 was parked.
const LANES = [{ name: "Before", countsAsPr: false, items: [item("P30", { status: "merged" }), item("P31", { status: "pr", ext: "sam-builds-it" })] }, lane("Base", item("N1"), item("N2", { ext: "ext-of-N2" }), item("N3")), lane("UI", item("N4", { after: ["N3"], ext: "  " })), lane("A", item("N5", { ext: " \n " })), lane("B", item("N6")), lane("C", item("N7")), lane("D", item("N8", { after: ["N1"], ext: "same-file-as-N1" })), lane("E", item("N9", { hold: "until <Friday>" })), lane("F", item("N0", { after: ["P31"] })), { name: "On <hold>", countsAsPr: false, items: [item("P32", { ext: "you-want-it-later" })] }];
const Q1 = { id: "Q1", status: "open", text: "Which?", options: ["a", "b"], items: ["N7"] }, state = more => ({ autonomy: "low", workerCap: 2, lanes: LANES, decisions: [PLAN, Q1], ...more }), said = { ...PLAN, status: "answered", answer: GO, items: [] };
const SAID = {
  en: { now: "Starts once you approve", wait: "Waits", all: "The plan you approved", cap: n => `At most ${n} workers at a time.`, into: "Merges go into develop.", after: id => `Starts after ${id}`, ask: "Waits for an open decision", place: "Starts once a place is free", sent: /^Your approval is with the hub/, both: /^Your approval and your words are with the hub.*only if they ask for no change/, words: /^Your words are with the hub.*Nothing is approved/, yes: /^You approved this plan/, ran: /^The work started by this plan/, chat: /sync does not run.*"start" in the hub chat/, file: /opened as a file.*"start" in the hub chat/, anew: /^The plan changed.*counts for nothing/,
    empty: /^Write what to change/, lost: /^It did not reach the hub, so nothing is approved/, token: /started again, so nothing is approved/, starts: "Starts once you approve the plan", alone: "Waits for no other", twice: /^The hub already has an answer/, changed: /nothing was sent|nothing is approved/, line: /The work plan below waits/, next: "The plan waits for you", dev: "Open the development" },
  ko: { now: "승인하시면 바로 시작", wait: "기다렸다가 시작", all: "승인하신 계획", cap: n => `한 번에 최대 ${n}명이 일합니다.`, into: "병합은 develop 브랜치로 합니다.", after: id => `${id} 다음에 시작합니다`, ask: "아직 정하지 않은 결정을 기다립니다", place: "자리가 나면 시작합니다", sent: /^승인을 허브에 보냈습니다/, both: /^승인과 적으신 말씀을 허브에 보냈습니다.*바꾸실 것이 없을 때만/, words: /^적으신 말씀을 허브에 보냈습니다.*아직 승인된 것은 없습니다/, yes: /^이 계획을 승인하셨습니다/, ran: /^이 계획으로 작업을 시작했습니다/, chat: /동기화가 돌지 않아.*허브 채팅에서 "시작"/, file: /파일로 연 화면.*허브 채팅에서 "시작"/, anew: /^계획이 바뀌어.*승인으로 치지 않습니다/,
    empty: /^바꾸실 것을 먼저/, lost: /^허브에 닿지 않아 승인되지 않았습니다/, token: /다시 시작되어 승인되지 않았습니다/, starts: "계획을 승인하시면 시작합니다", alone: "따로 대기", twice: /^이 계획에 대한 답이 이미/, changed: /승인되지 않았습니다/, line: /아래의 작업 계획이 승인을 기다립니다/, next: "승인을 기다리는 작업 계획", dev: "개발 화면 열기" } };

// What the page shows of the plan, which has to be there: each band with its rows as [id, title, what it waits for], the lines over the rows, the question or what was said of it, what it says of the answer, what went wrong, and the buttons that answer.
const none = at => !at.p.html().includes('id="plan"');
function plan(at) {
  assert.ok(!none(at), "the page shows the plan");
  const html = (at.p.html().match(/<section class="sec" id="plan"[\s\S]*?<\/section>/) || [""])[0], li = (html.match(/<li class="tn-ask[\s\S]*<\/li>/) || [""])[0];
  return { bands: html.split('<div class="lane-t gb">').slice(1).map(b => [one(b, /^<b>([\s\S]*?)(?:<small>|<\/b>)/), [...b.matchAll(/<div class="rw[^"]*"><span class="s">([\s\S]*?)<\/span><div>([\s\S]*?)<\/div><\/div>/g)].map(m => [text(m[1]), one(m[2], /<b class="t">([\s\S]*?)<\/b>/), ...[...m[2].matchAll(/<p>([\s\S]*?)<\/p>/g)].map(p => text(p[1]))])]),
    top: one(html, /<p class="none"[^>]*>([\s\S]*?)<\/p>/), asks: one(li, /<div class="q"[^>]*>([\s\S]*?)<\/div>/), says: one(li, /<p class="what"[^>]*>([\s\S]*?)<\/p>/), alert: one(li, /role="alert">([\s\S]*?)<\/p>/), got: one(li, /<div class="got">([\s\S]*?)<\/div>/), done: / ans\b/.test(li.match(/class="([^"]*)"/)?.[1]),
    ways: [...li.matchAll(/<button [^>]*data-do="(\w+)" data-k="(\w+)"([^>]*)>([\s\S]*?)<\/button>/g)].map(m => [m[2], one(m[4], /class="on-l">([\s\S]*?)<\/span>/), ...(m[3].includes("disabled") ? ["dead"] : [])]), field: /<textarea/.test(li), typed: one(li, /<textarea[^>]*>([\s\S]*?)<\/textarea>/), still: /^<div class="pl">(?:(?!<ol|<div class="pl")[\s\S])*<\/div>\n<ol class="todo todo"><li class="tn-ask dz open[^>]*>/.test(html.split('<div class="sec-b">')[1]), dev: /<a href="dashboard\.html">/.test(html) && one(html, /<a href="dashboard\.html">([\s\S]*?)<\/a>/) };
}
const ids = (at, ...names) => plan(at).bands.filter(([b]) => names.includes(b)).flatMap(([, rows]) => rows.map(r => r[0])), GOES = at => at.press(0, "plan", "go"), SENDS = at => at.press(0, "plan", "change");
const type = (at, value) => { for (const l of at.p.listeners.filter(l => l.type === "input")) l.fn({ target: { value, closest: q => q === "[data-plan]" ? {} : null } }); };
// The page of a start that is over: the folder holds a dashboard, and no server of the start takes anything.
const shown = (h, of, more) => { fs.writeFileSync(h.at("dashboard.html"), ""); return open(h, { live: () => null, of: { live: {}, ...of }, ...more }); };
const only = (t, root, lang, more) => folder(t, root, { lang, serve: false, ...more });
// A press as a browser hands it on, which began at `from` and ended at `to`.
const HOW = { "a mouse or a finger": ["pointerdown", { detail: 1 }], "Enter": ["keydown", { key: "Enter" }] };
async function tap(at, [down, more], from, to = from) {
  let no = false; const near = at.near(0, "plan", "go"), fire = (type, timeStamp, what) => { let stopped = false; for (const l of [true, false].flatMap(c => at.p.listeners.filter(l => l.type === type && l.capture === c))) if (!stopped) l.fn({ type, timeStamp, ...what, target: { closest: s => near[s] || null }, preventDefault() { no = true; }, stopImmediatePropagation() { stopped = true; } }); };
  fire(down, from, more); if (!no) fire("click", to, { detail: 0, ...more });
  await at.idle();
}

// The folder of a start whose questions were answered on the page and taken by the first session, and in which another one then built the hub, with the copy's real sync. `h.page()` is its page, over the files as they are at each reading.
async function started(t, root, lang) {
  const h = folder(t, root, { lang, questions: [question("built", "made")] }), first = await open(h), bin = h.at("bin"), env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "60", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: h.at("transcripts") };
  await first.press(1, "pick", 1); await first.press(0, "end"); await first.press(0, "send");
  fs.writeFileSync(h.at("spec.md"), "# Night\n\n- S1 (level): \"?\" Answer: \"Low\" (`level: low`). x\n"); assert.match(h.run("startsteps.cjs", "--take"), /^(settled|chat):/);
  const js = (name, global) => { try { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(h.at(name), "utf8"), c); return JSON.parse(JSON.stringify(c.window[global])); } catch { return null; } };
  h.state = now => { fs.writeFileSync(h.at("state.new"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", runId: "run_1", lang, title: "Night", owner: "D", workers: [], needs: [], log: [], ...state(), ...now })};\n`); fs.renameSync(h.at("state.new"), h.at("state.js")); };
  h.hub = () => js("live.js", "HUB_LIVE"); h.sync = (...args) => spawnSync(process.execPath, [h.at("sync.cjs"), ...args], { encoding: "utf8", env, timeout: 30000 }).stdout.trim(); h.files = () => h.saved().filter(f => f.endsWith(".json") && !f.endsWith(".done.json"));
  h.state(); fs.writeFileSync(h.at("dashboard.html"), ""); await h.ends(); await until("the start's server to end", () => h.live().dashboard);
  fs.mkdirSync(bin); for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), h.at("sync.cjs"));
  h.kid = spawn(process.execPath, [h.at("sync.cjs")], { env, stdio: "ignore" }); h.end = async () => { h.kid.kill("SIGKILL"); await until("the sync to exit", () => h.kid.exitCode !== null || h.kid.signalCode !== null); }; atEnd(t, h.end);
  await until("the sync to take answers", () => h.hub()?.walk && h.hub().answers);
  const files = () => ({ state: js("state.js", "HUB_STATE"), live: h.hub() && { walk: undefined, answers: undefined, ...h.hub() } });
  h.page = async () => { let at; at = await open(h, { of: files(), wire: async send => { try { return await send(); } finally { at.p.set(files()); } } }); at.look = async () => { at.p.set(files()); await at.p.tick(); }; return at; };
  h.first = first; h.now = files;
  return h;
}

for (const { name, root } of copies(NAME)) for (const [lang, S] of Object.entries(SAID)) {
  const it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn);

  it("after a start by the chat the page that is built from its questions takes no answer to them, and still takes the approval of the plan", async t => {
    const h = only(t, root, lang, { questions: [question("built", "made")] }); fs.writeFileSync(h.at("spec.md"), "# Night\n"); h.run("startsteps.cjs", "--chat"); assert.ok(!fs.existsSync(h.at("start-page.json")) && fs.existsSync(h.at("start-page.chat.json")));
    const at = await shown(h, { state: state() }); assert.deepEqual([at.p.run("mode()"), plan(at).ways.map(w => w[0]), [...at.p.html().matchAll(/data-do="(\w+)"/g)].map(m => m[1])], ["started", ["go", "change"], ["plan", "plan"]]);
  });

  it("while PLAN is open at Low and Very low the page shows every pull request once, which ones start at once and what the others wait for, and how many work at a time", async t => {
    const h = only(t, root, lang);
    for (const autonomy of ["low", "very-low", undefined]) {
      const at = await shown(h, { state: state({ autonomy, baseBranch: "develop" }) }), { bands, top, asks, ways, field, alert } = plan(at), row = (id, ...why) => [id, `Title <${id}>`, ...why];
      assert.deepEqual(bands, [[S.now, [row("N1"), row("N5")]], [S.wait, [row("N2", "ext-of-N2"), row("N3", S.after("N2")), row("N4", S.after("N3")), row("N6", S.place), row("N7", S.ask), row("N8", "same-file-as-N1"), row("N9", "until <Friday>"), row("N0", S.after("P31"))]], ["Before", [row("P31", "sam-builds-it")]], ["On <hold>", [row("P32", "you-want-it-later")]]]);
      assert.deepEqual([top.startsWith(S.cap(2)), top.includes(S.into), asks, ways.map(w => w[1].replace(/ (Recommended|허브 권장)$/, "")), field, alert], [true, true, "Start with this plan? no worker starts before.", [GO, CHANGE], true, ""]);
      assert.match(at.line(), S.line); assert.ok(text(at.p.html()).includes(S.next), "the header leads there");
      assert.ok(at.p.html().indexOf('id="plan"') > at.p.html().indexOf('id="touch"'), "below what was settled");
    }
    const own = async (workerCap, ...exts) => { const at = await shown(h, { state: state({ workerCap, decisions: [PLAN], lanes: exts.map((ext, i) => lane(`L${i}`, item(`M${i}`, { ext }))) }) }); return [ids(at, S.now), ids(at, S.wait)]; };
    assert.deepEqual([await own(2, "", "Starts once M0 is merged: same file"), await own(1, "Starts once a place is free", "")], [[["M0"], ["M1"]], [["M1"], ["M0"]]], "the hub's own word decides which item waits");
    const busy = await shown(h, { state: state({ workers: [{ item: "N1", tone: "active" }] }) }), names = plan(busy).bands.flatMap(([, rows]) => rows.map(r => r[0]));
    assert.deepEqual([ids(busy, S.now), names.includes("N1"), names.includes("N5")], [["N5"], false, true], "one in todo that a live worker has stands in neither list");
    const many = await shown(h, { state: state({ workerCap: 4, decisions: [PLAN], lanes: [...Array(15)].map((_, i) => lane(`L${i}`, item(`M${i}`))) }) });
    assert.deepEqual([ids(many, S.now), ids(many, S.wait).length, plan(many).top.includes("develop")], [["M0", "M1", "M2", "M3"], 11, false]);
  });

  it("at Medium and High, with no PLAN and in a hub that closed on an open one, it shows nothing of it", async t => {
    const h = only(t, root, lang), bare = await shown(h, { state: { decisions: [] } });
    for (const more of [{ autonomy: "medium" }, { autonomy: "high" }, { decisions: [Q1] }, { closed: true }]) { const at = await shown(h, { state: state(more) }); assert.deepEqual([none(at), at.p.html() === bare.p.html()], [true, true], JSON.stringify(more)); }
    fs.rmSync(h.at("dashboard.html")); const before = await open(h, { live: () => null, of: { state: state() } });
    assert.equal(none(before), false, "a page that no server serves finds by itself that the hub runs");
    const risen = await shown(h, { state: state({ autonomy: "high", decisions: [said] }) }); assert.match(plan(risen).says, S.ran, "a plan that was answered before the level rose is no approval by that alone");
  });

  it("it says by the same hash as the dashboard which plan it showed, and sends only the first option as an approval", async t => {
    const at = await shown(only(t, root, lang), { state: state() }, { wire: async () => ({ status: 201, json: async () => ({}) }) }), dash = await draw(path.join(root, "skills/hub/templates/dashboard.html"), { state: state({ lang }) }), plan32 = dash.run("planOf(S)"), shownHash = dash.run('shownHash(S, "decision", S.decisions[0])');
    await GOES(at);
    assert.deepEqual(at.p.posts.map(p => [p.url, p.body]), [["http://127.0.0.1:4321/answer", { token: TOKEN, kind: "decision", ref: "PLAN", option: GO, text: "", plan: plan32, shownHash }]]);
    const words = await shown(only(t, root, lang), { state: state() }, { wire: async () => ({ status: 201, json: async () => ({}) }) });
    await SENDS(words); assert.match(plan(words).alert, S.empty); assert.deepEqual([words.p.posts, words.focus.at(-1)], [[], "[data-plan]"]);
    type(words, ` ${WORDS} `); await SENDS(words);
    assert.deepEqual(words.p.posts.map(p => p.body), [{ token: TOKEN, kind: "decision", ref: "PLAN", text: WORDS, plan: plan32, shownHash }], "no option: it is no approval");
    assert.match(plan(words).says, S.words); assert.deepEqual([plan(words).ways, plan(words).done], [[], false]);
    const both = await shown(only(t, root, lang), { state: state() }, { wire: async () => ({ status: 201, json: async () => ({}) }) }); type(both, WORDS); await GOES(both);
    assert.deepEqual([both.p.posts[0].body.option, both.p.posts[0].body.text], [GO, WORDS]); assert.match(plan(both).says, S.both, "words beside the approval can keep it from counting");
  });

  it("one press reaches the hub as the answer to PLAN, and the page says approved only once the hub wrote it", async t => {
    const h = await started(t, root, lang), at = await h.page(), other = await h.page();
    await h.first.p.tick(); h.first.p.set(h.now()); await h.first.p.tick();
    assert.deepEqual(plan(h.first), plan(at), "the page that stayed open and the one a second session built from the files show the same");
    await GOES(at);
    const list = JSON.parse(h.sync("--feedback")), now = at.p.run("planOf(S)"), still = [plan(other).still, plan(at).still];
    assert.deepEqual(list.map(a => [a.kind, a.ref, a.option, a.text, a.plan, a.stale]), [["decision", "PLAN", GO, undefined, now, undefined]]);
    assert.match(plan(at).says, S.sent); assert.deepEqual([plan(at).ways, plan(at).field, plan(at).done], [[], false, false], "it is sent, and not approved yet");
    await GOES(other); assert.deepEqual([h.files().length, plan(other).ways], [1, []], "a second tab saves nothing more"); assert.match(plan(other).says, S.sent); assert.match(plan(other).alert, S.twice);
    await at.look(); assert.match(plan(at).says, S.sent); at.p.press(at.near(0, "plan", "go")); await at.idle(); assert.equal(at.p.posts.length, 1);
    h.state({ decisions: [said] }); h.sync("--answered", list[0].id); await at.look();
    assert.match(plan(at).says, S.yes); assert.deepEqual([plan(at).bands.map(([b, rows]) => [b, rows.map(r => r.length)]), ids(at, S.all), plan(at).done, plan(at).got, plan(at).dev, plan(at).ways], [[[S.all, Array(10).fill(2)]], ["N1", "N2", "N3", "N4", "N5", "N6", "N7", "N8", "N9", "N0"], true, GO, S.dev, []]);
    assert.deepEqual([...still, plan(at).still], [true, true, true], "one block stands over the ticket at every step, so the page turns that ticket over and never draws another in its place");
    assert.ok(!text(at.p.html()).includes(S.next)); assert.ok(!S.line.test(at.line()));
  });

  for (const [how, down] of Object.entries(HOW)) it(`a double press of ${how} sends one answer, and a press that began before the plan was drawn sends none`, async t => {
    const at = await shown(only(t, root, lang), { state: state() }, { wire: async () => ({ status: 201, json: async () => ({}) }) }), t0 = performance.now();
    await tap(at, down, t0); assert.equal(at.p.posts.length, 0, "it was drawn a moment ago");
    await tap(at, down, t0 + 60000); await tap(at, down, performance.now()); await tap(at, down, t0 + 120000); if (how === "Enter") await tap(at, ["keydown", { key: "Enter", repeat: true }], t0 + 130000);
    assert.equal(at.p.posts.length, 1);
    const late = await shown(only(t, root, lang), { state: state() }), t1 = performance.now() + 5000; late.p.set({ state: state({ workerCap: 1 }) }); late.p.run("performance.now = (was => () => was() + 5000)(performance.now.bind(performance))"); await late.p.tick();
    await tap(late, down, t1 - 1000, t1 + 3000); assert.deepEqual([late.p.posts, ids(late, S.now)], [[], ["N1"]], "it began on the plan before");
  });

  it("a plan that changed is shown anew and says so, and a press on the old one approves nothing", async t => {
    const h = await started(t, root, lang), at = await h.page(), newer = { lanes: [lane("New", item("N8"), item("N9"))] };
    assert.equal(plan(at).says.match(S.anew), null); type(at, WORDS);
    h.state(newer); await GOES(at);
    assert.deepEqual([at.p.posts.length, h.files(), ids(at, S.now, S.wait), plan(at).ways.length, plan(at).done], [1, [], ["N8", "N9"], 2, false]); assert.match(plan(at).says, S.anew); assert.equal(plan(at).typed, WORDS, "what they typed stands in the new field: it goes with the next press");
    h.state({ ...newer, workerCap: 1, decisions: [{ ...PLAN, text: "And now?" }] }); await at.look(); assert.deepEqual([plan(at).asks, ids(at, S.now)], ["And now?", ["N8"]]); assert.match(plan(at).says, S.anew);
    await GOES(at); assert.deepEqual([h.files().length, JSON.parse(h.sync("--feedback"))[0].plan], [1, at.p.run("planOf(S)")], "the new one is approved by a press of its own");
    const kept = JSON.parse(h.sync("--feedback"))[0]; h.state({ ...newer, workerCap: 3 }); await at.look();
    await until("the sync to see it", () => !h.hub().answers.length); await at.look();
    assert.deepEqual([plan(at).ways.length, JSON.parse(h.sync("--feedback")).find(a => a.id === kept.id).stale], [2, "the plan changed"], "and an approval the plan changed under asks again");
  });

  it("where the answer cannot reach the hub the page says so, and never that the plan is approved", async t => {
    const h = only(t, root, lang), old = new Date(Date.now() - 180000).toISOString();
    for (const live of [null, { at: old }, { ended: { at: old, why: "gone" } }, { walk: undefined }]) { const at = await shown(h, { state: state(), live }); assert.match(plan(at).says, S.chat); assert.deepEqual([plan(at).ways, plan(at).field, plan(at).done, plan(at).bands.length], [[], false, false, 4]); }
    const late = await shown(h, { state: state() }); late.p.run("{ const was = Date.now; Date.now = () => was() + 180000; }"); await GOES(late); assert.deepEqual([late.p.posts, plan(late).ways], [[], []], "a sync that stopped since the page was drawn: the press sends nothing and the page says why"); assert.match(plan(late).says, S.chat);
    const app = await shown(h, { state: state({ runtime: "claude-app" }) }, { protocol: "file:" }); assert.match(plan(app).says, S.file); assert.deepEqual(plan(app).ways, []);
    const g = await started(t, root, lang), at = await g.page(), { walk } = g.hub();
    at.p.run('{ const was = PAGE.door; PAGE.door = () => ({ ...was(), token: "another hub\'s" }); }'); await GOES(at);
    assert.match(plan(at).alert, S.lost); assert.deepEqual([g.files(), plan(at).ways.length, plan(at).done], [[], 2, false]);
    const gone = await g.page(); await g.end(); type(gone, WORDS); await GOES(gone); assert.match(plan(gone).alert, S.lost); assert.deepEqual([gone.p.posts.length, gone.p.posts[0].body.text, g.files(), plan(gone).ways.length], [1, WORDS, [], 2]);
    assert.equal(gone.p.posts[0].url, `http://127.0.0.1:${walk.port}/answer`);
    for (const [why, says] of [["gone", S.changed], ["old", S.changed], ["token", S.lost]]) { const at = await shown(h, { state: state() }, { wire: async () => ({ status: why === "token" ? 403 : 409, json: async () => ({ why }) }) }); await GOES(at); assert.match(plan(at).alert, says, why); assert.equal(plan(at).done, false); }
    const moved = await shown(h, { state: state() }, { wire: async () => { moved.p.set({ live: { walk: { port: 4321, token: "new" } } }); return { status: 403, json: async () => ({}) }; } }); await GOES(moved); assert.match(plan(moved).alert, S.token);
  });

  it("what went wrong with a press goes once the plan stands elsewhere than it did", async t => {
    const h = only(t, root, lang), gives = (at, ...answers) => at.p.set({ live: { answers: answers.map(a => ({ id: "x", kind: "decision", ref: "PLAN", shownHash: at.p.run("hash(plan())"), ...a })) } });
    const failed = await shown(h, { state: state() }, { wire: async () => { throw Error("no network"); } }); await GOES(failed); assert.match(plan(failed).alert, S.lost);
    gives(failed, { option: GO }); await failed.p.tick(); assert.match(plan(failed).says, S.sent); assert.equal(plan(failed).alert, "", "another tab's approval did arrive");
    const second = await shown(h, { state: state() }, { wire: async () => { gives(second, { text: "N5 first" }); return { status: 409, json: async () => ({ why: "sent" }) }; } }); await GOES(second);
    assert.match(plan(second).says, S.words); assert.match(plan(second).alert, S.twice);
    gives(second); await second.p.tick(); assert.deepEqual([plan(second).ways.length, plan(second).alert], [2, ""], "the hub handled those words, so it has no answer any more");
  });

  it("the page, the dashboard and the state check say by one rule what starts with the approval", async t => {
    const h = only(t, root, lang), { capacity } = require(path.join(ROOT, root, "skills/hub/templates/sync.cjs")), works = [{ item: "N1", tone: "active", state: "", dispatch: "d" }], at1 = LANES.map(l => ({ ...l, items: l.items.map(i => i.id === "N1" ? { ...i, status: "active" } : i) }));
    const alike = async more => {
      const S1 = state(more), at = await shown(h, { state: S1 }), dash = await draw(path.join(root, "skills/hub/templates/dashboard.html"), { state: { ...S1, lang }, live: { hubSession: { state: "waiting", since: new Date().toISOString(), say: "", wakes: { count: 0, at: null } } } }), html = dash.html();
      const soon = [...html.slice(html.indexOf('<div class="soon">'), html.indexOf('<div class="later">')).matchAll(/<span class="ids">(.*?)<\/span><small[^>]*>(.*?)<\/small>/g)].map(m => [m[2], [...m[1].matchAll(/<b>(\w+)<\/b>/g)].map(x => x[1])]), bare = capacity(S1).next.filter(i => !String(i.ext || "").trim()).map(i => i.id);
      fs.rmSync(h.at("state.good.js"), { force: true }); fs.writeFileSync(h.at("state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", runId: "r", lang, title: "N", owner: "D", updatedAt: new Date().toISOString(), workers: [], needs: [], log: [], ...S1 })};\n`);
      const asked = [...h.run("statecheck.cjs").matchAll(/^warn: (\w+): it is in todo with an empty ext.*: write what it waits for$/gm)].map(m => m[1]), now = ids(at, S.now);
      assert.deepEqual([soon[0], soon.slice(1).some(([why]) => why === S.starts), bare.filter(id => !asked.includes(id))], [[S.starts, now], false, now], JSON.stringify(more || {})); return [now, asked, html];
    };
    const [now, asked, html] = await alike(); assert.deepEqual([now, asked], [["N1", "N5"], ["N6", "N7", "N0"]]);
    for (const [more, starts] of [[{ workerCap: 1 }, ["N1"]], [{ workerCap: 9 }, ["N1", "N5", "N6"]], [{ lanes: at1, workers: works }, ["N5"]], [{ workers: works }, ["N5"]], [{ lanes: [...["x", "y", "z"].map(ext => lane(ext, item(`M${ext}`, { ext }))), lane("L", item("N1"))] }, ["N1"]]]) assert.deepEqual((await alike(more))[0], starts);
    if (html.includes('class="fm-b')) assert.deepEqual([...html.matchAll(/<(a|div) class="fm-i ([^"]*)"[^>]*data-k="(N\d)"[^>]*>([\s\S]*?)<\/\1>/g)].filter(m => m[4].includes(`<small>${S.alone}</small>`)).map(m => m[3]).sort(), ["N1", "N5", "N6", "N7"], "in the diagram these wait for no other item");
  });

  it("no press for several questions and no other press of the page answers it", async t => {
    const h = folder(t, root, { lang }); fs.writeFileSync(h.at("dashboard.html"), ""); const at = await open(h, { of: { state: state() } });
    assert.deepEqual([[...at.p.html().matchAll(/data-do="(\w+)"/g)].map(m => m[1]), plan(at).ways.length], [["plan", "plan"], 2], "once state.js stands the questions of the start take nothing, so none of their buttons stands beside the plan");
    for (const of of [[1, "pick", 1], [2, "pick", 1], [0, "group", 2], [0, "all"], [0, "end"], [0, "send"]]) { at.p.press(at.near(...of)); await at.idle(); } await at.p.tick();
    assert.deepEqual([at.p.posts, plan(at).ways.length, plan(at).done], [[], 2, false]);
  });
}

for (const { name, root } of copies(NAME)) test(`${name}: the steps build the page again wherever the plan is shown, bring it to the front, keep the plan in the message, and start no worker before the answer`, () => {
  const read = f => fs.readFileSync(path.join(ROOT, root, "skills/hub/references", f), "utf8"), start = read("start.md"), steps = read("start-page.md"), mine = steps.split("\n## ").find(s => s.startsWith("The plan on the page")) || "", has = (s, ...parts) => { let from = 0; for (const p of parts) { const i = s.indexOf(p, from); assert.ok(i >= 0, `${p}: not there, or not in this order`); from = i + p.length; } };
  has(start.split("\n## ").find(s => s.startsWith("The work plan")), "start no worker", "a resume, a compaction or a hand-over", '[start-page.md](start-page.md), "The plan on the page"', "After a resume or a compaction with `PLAN` still open", "**At `medium` and `high`**");
  has(mine, "`very-low` and `low`", "nothing it needs is outside the hub folder", "scripts/pages.cjs <hub> start-page`", "`cannot build:`", "orca tab list --worktree all --json", "orca tab switch --page <browserPageId> --focus", "orca reload --page <browserPageId>", 'orca tab create --url "file://<hub>/start-page.html" --split right --focus --json', "On the Claude app", "the whole plan", '"start"', "first option", "No worker starts");
  has(mine, "starts with the approval", "empty `ext`", "its `after`", "`statecheck.cjs`", "look at those yourself", "scripts/pages.cjs");
  has(steps.split("\n## ").find(s => s.startsWith("After the start")), "On the Claude app", "While `PLAN` is open", '"The plan on the page"');
  assert.match(mine, /`medium` and `high`[^.]*nothing/);
});
for (const { name, root } of copies(NAME)) test(`${name}: what starts with the approval is one line of code, the same in the page, the dashboard and the state check`, () => {
  const [page, ...others] = ["pages/start-page.html", "templates/dashboard.html", "scripts/statecheck.cjs"].map(f => fs.readFileSync(path.join(ROOT, root, "skills/hub", f), "utf8").split("\n").find(l => l.startsWith("const planStarts = ")));
  assert.ok(page); assert.deepEqual(others, [page, page]);
});
test("Stable's start says nothing of it before a promotion", () => assert.equal(fs.readFileSync(path.join(ROOT, "skills/hub/references/start.md"), "utf8").includes("The plan on the page"), stableHas(NAME)));
