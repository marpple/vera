"use strict";
// answer-here: every to-do of the dashboard is answered where it stands, by a button and Send. A step of the stop list has its two options, says what it
// is and that it cannot be taken back, and its answer names the step; a hold is lifted on its ticket; what only the developer can do has Done. The copy's
// own page (page.cjs) sends here to the copy's own sync, over a hub folder each test makes, and what the sync saved is read from answers/.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until, atEnd } = require("./helpers.cjs");
const { copies, whileExperiment } = require("./channel.cjs");
const { draw, item, STATE } = require("./page.cjs");

const ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const SAYS = {
  ko: { data: /데이터를 바꾸는 단계입니다\. 실행하면 되돌릴 수 없습니다\./, money: /돈을 쓰는 단계입니다\. 실행하면 되돌릴 수 없습니다\./, secrets: /비밀 값이나 권한을 바꾸는 단계입니다\. 실행하면 되돌릴 수 없습니다\./, left: "되돌릴 수 없는 단계 1건은 여기에 들어가지 않습니다. 그 카드에서 직접 답해 주세요.",
    gone: "이 항목이 방금 바뀌었거나 이미 처리되었습니다.", lifts: "보류를 풀면 허브가 이 작업을 이어 가고, 승인이 필요한 일은 다시 묻습니다.", app: "Claude 앱에서는 허브 대화에 쓴 메시지로만 이 일을 이어 갈 수 있습니다.", later: "허브가 필요한 내용을 모두 적으면 승인 버튼이 여기에 나옵니다.", stop: ["지금은 병합을 승인할 수 없습니다.", "승인할 것이 없습니다."], chat: /허브 (?:대화|채팅)/ },
  en: { data: /This step changes data\. Once it runs, it cannot be taken back\./, money: /This step spends money\. Once it runs, it cannot be taken back\./, secrets: /This step changes secrets or permissions\. Once it runs, it cannot be taken back\./, left: "1 step that cannot be taken back is not part of this. Answer it on its own ticket.",
    gone: "This to-do just changed or was already handled.", lifts: "Once the hold is lifted, the hub goes on with this item and asks again for what needs your approval.", app: "In the Claude app only a message of yours in the hub's chat sets this going.", later: "The button to approve comes here once the hub has written all it needs.", stop: ["It cannot be approved now.", "There is nothing left to approve."], chat: /hub(?:'s)? chat|in its chat/ },
};
const step = (chat, o = {}) => ({ id: "K1", status: "open", text: "Drop the column quiet_hours?", options: ["Drop it", "Keep it"], recommend: "Drop it", chat, ...o });
const plain = (id, o = {}) => ({ id, status: "open", text: `Which for ${id}?`, options: ["Ten", "Twenty"], recommend: "Ten", ...o });
const lanes = (...items) => [{ name: "Lane", countsAsPr: true, items }], held = { hold: "Wait for the law team." };
const WALK = item("N1", "walk", 4, { walkthrough: "N1-w1", reviewedDiff: "d1" }), MERGE = item("N2", "ready", 7, { pr: 7, head: "abc1234", reviewedDiff: "d2" });

// A hub folder with the copy's sync running; `page` draws the copy's dashboard on it, and its answers go to that sync.
async function hub(t, root, lang, state) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-here-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin"), templates = path.join(ROOT, root, "skills/hub/templates");
  for (const d of [dir, bin]) fs.mkdirSync(d);
  for (const name of ["orca", "gh", "osascript"]) fs.writeFileSync(path.join(bin, name), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  fs.copyFileSync(path.join(templates, "sync.cjs"), path.join(dir, "sync.cjs"));
  const now = { ...STATE, lang, ...state }, write = s => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(Object.assign(now, s))};\n`);
  write();
  const env = { ...process.env, PATH: [bin, "/usr/bin", "/bin"].join(path.delimiter), VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_READING: "0", VERA_CACHE_DIR: path.join(top, "cache"), VERA_TRANSCRIPTS: path.join(top, "none") };
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  const saved = () => { try { return fs.readdirSync(path.join(dir, "answers")).filter(f => /^[0-9a-f-]{36}\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(dir, "answers", f), "utf8"))); } catch { return []; } };
  const page = (o, more) => open(path.join(root, "skills/hub/templates/dashboard.html"), lang, now, { walk: live().walk, ...more }, { fetch: (url, x) => /\/answer$/.test(url) ? fetch(url, { method: x.method, body: x.body }) : { ok: true, status: 202, json: async () => ({}) }, ...o });
  return { write, saved, page, dir, feedback: () => JSON.parse(execFileSync(process.execPath, [path.join(dir, "sync.cjs"), "--feedback"], { encoding: "utf8", env })), post: body => fetch(`http://127.0.0.1:${live().walk.port}/answer`, { method: "POST", body: JSON.stringify({ token: live().walk.token, ...body }) }) };
}
// The drawn page, and what a developer does on the ticket that holds `text`.
async function open(file, lang, state, live = {}, o = {}) {
  const p = await draw(file, { state: { lang, ...state }, live, ...o }), rows = () => ((p.html().match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").split("</li>").slice(0, -1), row = text => rows().find(x => x.includes(text)) || "";
  const ans = text => (row(text).match(/<form class="say" data-ans="(\d+)"/) || [])[1], near = (sel, e, more) => ({ preventDefault() {}, target: { closest: q => q === sel ? e : null }, ...more });
  const send = (text, value = "") => p.listener("submit", "form.say[data-ans]")(near("form.say[data-ans]", { dataset: { ans: ans(text) }, elements: { t: { value } }, querySelector: () => null, closest: () => null }));
  return { p, rows, row, send, ready: text => /<button class="send" title/.test(row(text)), labels: text => [...row(text).matchAll(/data-opt="\d+"[^>]*>(?:<span>)?([^<]*)/g)].map(m => m[1]), chosen: text => (row(text).match(/aria-pressed="true"/g) || []).length,
    press: (text, k) => { p.press({ "button[data-ans][data-opt]": { dataset: { ans: ans(text), opt: String(k) }, closest: () => null } }); p.run("render()"); }, posts: () => p.posts.filter(x => /\/answer$/.test(x.url)),
    sent: async n => { await until("the reply of the sync", () => p.run("!sending")); await p.settle(); return n; } };
}
const each = (name, fn) => { for (const c of copies("answer-here")) for (const lang of ["ko", "en"]) test(`${c.name}, ${lang}: ${name}`, t => fn(t, SAYS[lang], c.root, lang)); };

each("a step of the stop list is answered by its button and Send, and the saved answer names the decision, the step and the option", async (t, T, root, lang) => {
  for (const [k, name] of ["data", "money", "secrets"].entries()) {
    const h = await hub(t, root, lang, { decisions: [step(name)] }), a = await h.page({ calm: true }), Q = "quiet_hours", no = k % 2;
    assert.deepEqual([a.labels(Q).length, ...a.labels(Q).slice(0, 2)], [3, "Drop it", "Keep it"], name);
    assert.match(a.row(Q), T[name]);
    assert.doesNotMatch(a.row(Q), T.chat);
    assert.deepEqual([a.chosen(Q), a.ready(Q)], [0, false], "nothing is chosen beforehand, and Send cannot be pressed");
    a.send(Q); await a.p.settle();
    a.press(Q, no);
    assert.deepEqual([a.chosen(Q), a.ready(Q), a.posts(), h.saved()], [1, true, [], []], "a press alone sends and saves nothing");
    a.send(Q); await a.sent();
    assert.deepEqual(h.saved().map(x => [x.kind, x.ref, x.step, x.option]), [["decision", "K1", name, ["Drop it", "Keep it"][no]]]);
    assert.match(a.row(Q), /class="sent" role="status"/);
  }
});

each("every view shows the two buttons and the sentence, with none chosen", async (t, T, root, lang) => {
  for (const view of ["m", "s", "r", "l"]) {
    const a = await open(path.join(root, "skills/hub/templates/dashboard.html"), lang, { decisions: [step("data")] }, {}, { early: () => `document.documentElement.dataset.view = "${view}"; Object.assign(document.getElementById("app"), { children: [], style: { setProperty() {} } });` });
    assert.deepEqual([a.labels("quiet_hours").slice(0, 2), a.chosen("quiet_hours"), T.data.test(a.row("quiet_hours"))], [["Drop it", "Keep it"], 0, true], view);
  }
});

each("a question that changed before Send is refused, and the page says why", async (t, T, root, lang) => {
  for (const [what, before, after] of [["its words", step("data"), { text: "Drop the table users?" }], ["its options", step("data"), { options: ["Drop it", "Later"] }], ["its step", step("data"), { chat: "money" }], ["its step, which it had not", plain("K1"), { chat: "data" }], ["its step, which it lost", step("data"), { chat: undefined }]]) {
    const h = await hub(t, root, lang, { decisions: [before] }), a = await h.page({ calm: true });
    a.press("K1", 0); h.write({ decisions: [{ ...before, ...after }] }); a.p.set({ state: { lang, decisions: [{ ...before, ...after }] } });
    a.send("K1"); await a.sent();
    assert.deepEqual([h.saved(), a.row("K1").includes(T.gone), a.chosen("K1")], [[], true, 0], what);
  }
});

each("an answer whose step or hold changed after it was saved is told to the hub as stale", async (t, T, root, lang) => {
  const h = await hub(t, root, lang, { decisions: [step("data")] }), a = await h.page({ calm: true });
  a.press("K1", 0); a.send("K1"); await a.sent(); h.write({ decisions: [step("secrets")] });
  assert.deepEqual(h.feedback().map(x => [x.ref, x.step, x.stale]), [["K1", "data", "the step the decision asks for changed"]]);
  const g = await hub(t, root, lang, { lanes: lanes({ ...MERGE, ...held }) }), b = await g.page({ calm: true });
  b.press("<b>N2</b>", 0); b.send("<b>N2</b>"); await b.sent(); g.write({ lanes: lanes({ ...MERGE, hold: "Wait until Monday." }) });
  assert.deepEqual(g.feedback().map(x => [x.kind, x.hold, x.stale]), [["hold", held.hold, "the words of the hold changed"]]);
});

each("two tabs, a double press and a held Enter give one answer", async (t, T, root, lang) => {
  const h = await hub(t, root, lang, { decisions: [step("money")] }), a = await h.page({ calm: true }), b = await h.page({ calm: true });
  const enter = repeat => a.p.listener("keydown", "form.say, .opts > button[data-opt]")({ key: "Enter", metaKey: true, repeat, preventDefault() {}, target: { closest: () => ({ closest: () => ({ querySelector: () => ({ requestSubmit: () => a.send("K1") }) }) }) } });
  a.press("K1", 0); b.press("K1", 1);
  enter(true); assert.deepEqual(a.posts(), [], "a key that is held down sends nothing");
  enter(false); enter(true); a.send("K1"); a.send("K1"); await a.sent();
  b.send("K1"); await b.sent();
  assert.deepEqual([a.posts().length, h.saved().map(x => x.option)], [1, ["Drop it"]]);
});

each("all suggestions at once leave a step of the stop list open, and the band says so", async (t, T, root, lang) => {
  const a = await open(path.join(root, "skills/hub/templates/dashboard.html"), lang, { decisions: [step("data"), plain("K2"), plain("K3")] });
  assert.ok(a.p.html().includes(T.left), "before the press");
  a.p.press({ "[data-bk]": { dataset: { bk: "apply" } } }); a.p.run("render()");
  assert.deepEqual([a.chosen("K1"), a.chosen("K2"), a.chosen("K3"), a.p.html().includes(T.left)], [0, 1, 1, true]);
  a.press("K1", 1); a.p.press({ "[data-bk]": { dataset: { bk: "send" } } });
  await until("the band to end", () => a.p.run("!BULK")); await a.p.settle();
  assert.deepEqual(a.posts().map(x => x.body.ref), ["K2", "K3"], "also once they chose on its ticket");
  assert.ok(!(await open(path.join(root, "skills/hub/templates/dashboard.html"), lang, { decisions: [plain("K2"), plain("K3")] })).p.html().includes("bk-not"), "nothing is left out, nothing is said");
});

each("what only the developer can do is answered as done, but for what the Claude app takes by a message alone", async (t, T, root, lang) => {
  const needs = [{ text: "Type the key into the terminal.", chat: true }, "Log in to the console."], h = await hub(t, root, lang, { needs }), a = await h.page({ calm: true });
  for (const text of ["Type the key", "Log in"]) { assert.doesNotMatch(a.row(text), T.chat); a.press(text, 0); a.send(text); await a.sent(); }
  assert.deepEqual(h.saved().map(x => [x.kind, x.ref]).sort(), [["need", "Log in to the console."], ["need", "Type the key into the terminal."]]);
  const app = { runtime: "claude-app", hubSession: "local_ab-1", needs: [{ text: "Reply anything.", chat: true }] }, row = (await open(path.join(root, "skills/hub/templates/dashboard.html"), lang, app)).row("Reply anything");
  assert.ok(row.includes(T.app) && row.includes('href="claude://code/continue?session=local_ab-1"') && !row.includes("data-ans="), row);
  const move = { ...app, needs: [{ ...app.needs[0], how: "Write <move the hub> there." }] }, said = (await open(path.join(root, "skills/hub/templates/dashboard.html"), lang, move)).row("Reply anything");
  assert.ok(said.includes("Write &lt;move the hub&gt; there.") && !said.includes(T.app) && said.includes('href="claude://code/continue?session=local_ab-1"'), said);
  const g = await hub(t, root, lang, app), { port, token } = { ...(await g.page()).p.run("L.walk") };
  const reply = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", headers: { origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ token, kind: "need", ref: "Reply anything." }) });
  assert.deepEqual([reply.status, g.saved()], [409, []], "the sync takes no Done for it either");
});

each("a hold is lifted on its ticket, for the words it showed alone, and approves nothing", async (t, T, root, lang) => {
  const CODE = { id: "CODE-N5", status: "open", unit: 2, text: "Commit it?", options: ["Approve"], items: ["N5"] };
  for (const [id, state] of [["N1", { lanes: lanes({ ...WALK, ...held }) }], ["N2", { lanes: lanes({ ...MERGE, ...held }) }], ["CODE-N5", { autonomy: "very-low", lanes: lanes(item("N5", "active", 2, held)), decisions: [CODE] }]]) {
    const h = await hub(t, root, lang, state), a = await h.page({ calm: true }), b = await h.page({ calm: true }), at = `<b>${id}</b>`;
    assert.ok(a.row(at).includes(T.lifts) && a.row(at).includes("Wait for the law team") && a.labels(at).length === 3, a.row(at));
    assert.doesNotMatch(a.row(at), T.chat);
    a.press(at, 0); a.send(at); await a.sent();
    assert.deepEqual(h.saved().map(x => [x.kind, x.ref, x.hold]), [["hold", id.replace("CODE-", ""), held.hold]], id);
    fs.rmSync(path.join(h.dir, "answers"), { recursive: true });
    h.write(JSON.parse(JSON.stringify(state).replace(held.hold, "Wait until Monday.")));
    b.press(at, 0); b.send(at); await b.sent();
    assert.deepEqual([h.saved(), b.row(at).includes(T.gone)], [[], true], `${id}: another hold`);
  }
});

// Every kind of to-do, each in a state in which a page of today names the chat, with a live sync and without one.
const KINDS = { decision: { decisions: [plain("K2")] }, step: { decisions: [step("data")] }, "a step an older hub did not name": { decisions: [step(true)] }, need: { needs: ["Log in."] }, plan: { decisions: [{ id: "PLAN", status: "open", text: "Approve the plan?" }] },
  change: { autonomy: "very-low", lanes: lanes(item("N5", "active", 2)), decisions: [{ id: "CODE-N5", status: "open", unit: 2, text: "Commit it?" }] }, walk: { lanes: lanes(WALK) }, "walk, its PR closed": { lanes: lanes({ ...WALK, pr: 8 }), prs: { N1: { pr: 8, state: "CLOSED" } } },
  merge: { lanes: lanes(MERGE) }, "merge, in conflict": { lanes: lanes(MERGE), prs: { N2: { pr: 7, merge: "DIRTY" } } }, blocked: { lanes: lanes(item("N3", "blocked", 2, { ext: "No key" })) }, hold: { lanes: lanes({ ...MERGE, ...held }) } };
// Three whose button waits for what the hub has to write: the page cannot send for them, and says when it can.
const WAITS = { "walkthrough whose review is not recorded": { lanes: lanes(WALK), not: true }, "change without its number": { ...KINDS.change, decisions: [{ id: "CODE-N5", status: "open", text: "Commit it?" }] }, "merge without its head": { lanes: lanes({ ...MERGE, head: undefined }) } };
each("no kind of to-do sends the developer to the chat while the page can send, and each has its answer", async (t, T, root, lang) => {
  const file = path.join(root, "skills/hub/templates/dashboard.html");
  for (const [kind, { prs = {}, not, ...state }] of Object.entries({ ...KINDS, ...WAITS })) {
    const live = { prs, walkReady: not || prs.N1 ? [] : ["N1"] }, [row, ...more] = (await open(file, lang, state, live)).rows();
    assert.ok(row && !more.length, kind);
    assert.doesNotMatch(row, T.chat, kind);
    assert.equal(/<form class="say"/.test(row), !WAITS[kind], `${kind}: ${row}`);
    if (WAITS[kind]) assert.ok(row.includes(T.later), `${kind}: ${row}`);
    if (kind.includes(",")) assert.ok(!/data-opt="1"/.test(row) && row.includes(T.stop[prs.N1 ? 1 : 0]), `${kind}: no button approves`);
    assert.match((await open(file, lang, state, { ...live, walk: null, answers: null })).rows()[0].replace("Tell the hub", "hub chat"), T.chat, `${kind}, without a sync that takes answers`);
  }
  const asks = async live => (await open(file, lang, { ask: "Look at N3." }, { hubSession: { state: "waiting", cause: "prompt", since: Date.now() }, ...live })).row("Look at N3.");
  assert.deepEqual([await asks({}), await asks({ walk: null, answers: null })].map(x => [!!x, /<div class="how">[^<]/.test(x)]), [[true, false], [true, true]], "what the hub asks for without a row of its own");
});

each("an item whose id is a number leaves the page drawn, with its ticket and the others", async (t, T, root, lang) => {
  const file = path.join(root, "skills/hub/templates/dashboard.html"), at = (...items) => open(file, lang, { autonomy: "low", lanes: lanes(...items) }, { walkReady: ["N1"], prs: { 7: { pr: 7, merge: "DIRTY" } } });
  const held7 = await at(WALK, { ...MERGE, id: 7, ...held }), stop7 = await at(WALK, { ...MERGE, id: 7 });
  assert.deepEqual([held7, stop7].map(a => [a.rows().length, /<form class="say"/.test(a.row("<b>N1</b>"))]), [[2, true], [2, true]]);
  assert.ok(held7.row("<b>7</b>").includes(T.lifts)); assert.ok(stop7.row("<b>7</b>").includes(T.stop[0]));
  // An id that reads otherwise each time is the one way left for a ticket to have no item.
  held7.p.run('{ let n = 0; S.lanes[0].items[1].id = { toString: () => "x" + n++ }; render(); }');
  assert.deepEqual([held7.rows().length, /<form class="say"/.test(held7.row("<b>N1</b>"))], [1, true], "no ticket without its item");
});

each("a merge that GitHub stops asks for words only where it has a field for them", async (t, T, root, lang) => {
  const file = path.join(root, "skills/hub/templates/dashboard.html"), write = lang === "ko" ? "아래에 적어 주세요" : "Write below";
  for (const [pr, says] of [[{ merge: "DIRTY" }, T.stop[0]], [{ state: "CLOSED" }, T.stop[1]]]) for (const head of ["abc1234", undefined]) {
    const row = (await open(file, lang, { lanes: lanes({ ...MERGE, head }) }, { prs: { N2: { pr: 7, ...pr } } })).rows()[0];
    assert.deepEqual([row.includes(says), row.includes(write), /<form class="say"/.test(row)], [true, !!head, !!head], row);
  }
});

each("words typed on a ticket are shown while its item is on hold, are not sent with the lift, and are in the field again after it", async (t, T, root, lang) => {
  const file = path.join(root, "skills/hub/templates/dashboard.html"), [kept, apart] = lang === "ko" ? ["여기에 적었지만 허브에 전달되지 않은 내용입니다.", "여기에 적었지만 보낸 답에는 들어가지 않은 내용입니다."] : ["You wrote this here, but it did not reach the hub.", "You wrote this here, but it is not in the answer that was sent."];
  for (const [key, it, live] of [["walk:N1", WALK, { walkReady: ["N1"] }], ["merge:N2", MERGE, {}]]) {
    const at = `<b>${it.id}</b>`, a = await open(file, lang, { lanes: lanes(it) }, live, { fetch: () => ({ ok: true, status: 201, json: async () => ({}) }) }), box = () => (a.row(at).match(/<div class="kept"><small>([^<]*)<\/small><div class="kept-t"[^>]*>([^<]*)/) || []).slice(1);
    a.p.run(`{ const x = ACTS.find(a => a.key === "${key}"); DRAFT["${key}"] = "Is it <safe>?"; WROTE["${key}"] = JSON.stringify(x.extra); render(); }`);
    assert.match(a.row(at), /<textarea[^>]*>Is it &lt;safe&gt;\?<\/textarea>/);
    a.p.set({ state: { lang, lanes: lanes({ ...it, ...held }) } }); await a.p.tick();
    assert.deepEqual([box(), /<textarea[^>]*><\/textarea>/.test(a.row(at))], [[kept, "Is it &lt;safe&gt;?"], true], key);
    a.press(at, 0); a.send(at); await a.p.settle();
    assert.deepEqual(a.posts().map(x => [x.body.kind, x.body.ref, x.body.text || ""]), [["hold", it.id, ""]]);
    a.p.run("sending = null; render();"); // the answer has landed
    assert.match(a.row(at), /<div class="sent"/); assert.deepEqual(box(), [apart, "Is it &lt;safe&gt;?"], `${key}, once the lift was sent`);
    a.p.run('for (const k in SENT) delete SENT[k];'); a.p.set({ state: { lang, lanes: lanes(it) } }); await a.p.tick();
    assert.match(a.row(at), /<textarea[^>]*>Is it &lt;safe&gt;\?<\/textarea>/, `${key}, once it is lifted`); assert.deepEqual(box(), []);
  }
});

each("a to-do whose approval is stopped takes a note, and the sync saves it as one", async (t, T, root, lang) => {
  const h = await hub(t, root, lang, { lanes: lanes({ ...WALK, pr: 8 }) }), a = await h.page({ calm: true }, { prs: { N1: { pr: 8, state: "CLOSED" } } });
  a.send("<b>N1</b>", "Is it reviewed?"); await a.sent();
  assert.deepEqual(h.saved().map(x => [x.kind, x.ref, x.text]), [["note", "walk:N1", "Is it reviewed?"]]);
});

for (const { name, root } of copies("answer-here")) test(`${name}: the instructions say the same rule, and the check of state.js names a step it does not know`, t => {
  const doc = (...p) => read(root, "skills/hub", ...p), walk = doc("references/walkthrough.md"), skill = doc("SKILL.md");
  assert.match(walk, /\*\*A step of the stop list\.\*\* [^\n]*\n- \*\*Before you run that step\*\*[^\n]*`step` is the decision's `chat`, and they chose the option that confirms[^\n]*An answer typed in the chat counts as before/);
  assert.match(walk, /\| `hold` \| [^\n]*remove the item's `hold`[^\n]*approves nothing/);
  assert.match(walk, /\*\*Done on a `needs` row\.\*\* Check that it is so[^\n]*never the approval of a step/);
  assert.match(doc("references/merging.md"), /a button and Send on its ticket/);
  assert.match(walk, /An item with a `hold`, and one whose PR GitHub reports as closed, conflicting, or failing, has no button that approves\./);
  assert.match(doc("references/code-review.md"), /the row has no button and says that it comes once you have written what it needs; an answer in the chat counts as before\./);
  for (const text of [walk, skill, doc("references/dashboard.md"), doc("references/merging.md")]) assert.doesNotMatch(text, /Kept for the chat|no button then|with `chat`, the chat alone|shown without buttons|only the chat lifts one/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-here-")); atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ ...STATE, decisions: [step("data"), step(true, { id: "K2" }), step("money", { id: "K3", options: ["Buy it"] })] })};\n`);
  const out = (() => { try { return execFileSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts/statecheck.cjs"), dir], { encoding: "utf8", stdio: "pipe" }); } catch (e) { return String(e.stdout); } })();
  assert.match(out, /K2: chat is true, which names no stop-list step \("data", "money", "secrets"\): the page cannot say which step it is/);
  assert.match(out, /K3: it asks for a step of the stop list and has not two options/);
  assert.doesNotMatch(out, /warn: K1:/);
});

whileExperiment("answer-here", "the experiment has its line in the preview's README, and Stable still keeps the three steps for the chat", () => {
  assert.match(read("canary/README.md"), /^`answer-here` /m);
  assert.match(read("skills/hub/references/walkthrough.md"), /\*\*Kept for the chat\.\*\*/);
});
