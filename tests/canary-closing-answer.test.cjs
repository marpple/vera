"use strict";
// closing-page: the developer decides what is left on the closing page. A case makes a hub folder that waits at its close, runs the packaged sync over it, and follows an answer from the
// press on the built page, or from the chat, to report.json. How the page looks and moves is seen in a browser; what it shows is in canary-closing-view.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), vm = require("node:vm");
const { spawn, spawnSync } = require("node:child_process");
const { draw, TOKEN } = require("./page.cjs"), { until, atEnd } = require("./helpers.cjs"), { copies } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), FIX = "Fix it <now>", LATER = "Decide later", WORDS = 'Only <b>"after"</b> May\nand \'not\' ~~before~~ & then';
const left = (title, more) => ({ of: [], group: "put", mark: "fact", undo: false, title, text: "x", when: "x", leave: "x", size: "x", evidence: "x", why: "x", recommend: FIX, options: [{ name: FIX, text: "x", does: "work" }, { name: LATER, text: "x", does: "later" }], ...more });
const REPORT = { lead: "It merged.", noCi: [], care: [], followUps: [left("First"), left("Second"), left("Filed", { issue: "https://example.com/issues/9" })], settled: [], alone: [], specChanges: [], offBaseline: [], kept: [], checks: [], stalls: [], span: { began: "2026-11-08 08:08", merged: "2026-11-08 14:20" } };
const FAILED = { left: 0, then: "go-on", session: "failed", line: "/vera-canary:hub f-next", why: "14:31: it stands at a <sign-in>." };
// What the page says of the close, by language: the window, the band of the hand-over, and what it says where it can send nothing.
const ENDS = {
  en: { head: n => n ? `The hub closes, and ${n} things are left to go on with` : "The hub closes, and nothing is left to go on with", says: /asks you before it builds anything.*The hub writes the hand-over document after that/, stay: "Go back", only: "Close only", on: "Close and go on", close: "Close", sent: /^Your answers are with the hub.*a new session/, n: n => `${n}`, write: "The hub is writing the hand-over document", opening: "A new session is being opened", taken: "The new session took over", ends: "The hub is closing", closed: "The hub is closed", none: "No stage that is left can start yet",
    there: /The new session has what you decided/, later: /type this line in a new session/, put: /put off/, rest: /session may be closed too/, failed: "The new session did not take over", again: "Try again", out: { again: "The hub has your word and tries again.", close: "The hub has your word and only closes." }, chat: /in the hub chat[^<]*try again[^<]*close only/ },
  ko: { head: n => n ? `허브를 닫습니다. 이어서 할 일이 ${n}건 있습니다` : "허브를 닫습니다. 이어서 할 일은 없습니다", says: /무엇이든 만들기 전에 먼저 여쭙니다.*인계 문서는 허브가 그 뒤에 씁니다/, stay: "돌아가기", only: "닫기만", on: "닫고 이어서 시작", close: "닫기", sent: /^답을 허브에 보냈습니다.*새 세션/, n: n => `${n} 건`, write: "인계 문서를 쓰고 있습니다", opening: "새 세션을 열고 있습니다", taken: "새 세션이 이어받았습니다", ends: "허브를 닫고 있습니다", closed: "허브를 닫았습니다", none: "남은 단계가 아직 시작할 수 없어",
    there: /정하신 내용은 새 세션에 있습니다/, later: /새 세션에 이 명령을 입력/, put: /나중으로 미루신/, rest: /세션도 닫으셔도 됩니다/, failed: "새 세션이 이어받지 못했습니다", again: "다시 시도", out: { again: "허브가 답을 받았습니다. 다시 시도합니다.", close: "허브가 답을 받았습니다. 닫기만 합니다." }, chat: /허브 채팅에서[^<]*다시 시도[^<]*닫기만/ } };
const OK = "ok: report.md: 1 merged, 3 left to do", said = (...of) => of.map(([n, option, note = "", by = "self"]) => ({ n, option, by, note })), BOTH = said([1, FIX, WORDS], [2, LATER]);

// A hub folder that waits for two decisions, a third being an issue already. `sync`: its sync runs, with an `orca` that only notes what it was asked.
async function hub(t, root, { sync = true, ...top } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "closing-answer-"))), at = (...p) => path.join(dir, "hub", ...p), bin = path.join(dir, "bin"), calls = path.join(dir, "calls"), env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "60", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: path.join(dir, "transcripts") };
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const d of [at(), bin]) fs.mkdirSync(d);
  for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
  const read = name => JSON.parse(fs.readFileSync(at(name), "utf8")), js = (name, global) => { try { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(at(name), "utf8"), c); return JSON.parse(JSON.stringify(c.window[global])); } catch { return null; } };
  const write = more => fs.writeFileSync(at("state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "F", lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "T", status: "merged", pr: 4 }] }], workers: [], decisions: [], needs: [], log: [], closing: { left: 2 }, ...top, ...more })};\n`);
  const start = (input, file, ...args) => spawnSync(process.execPath, [file === "sync.cjs" ? at(file) : path.join(ROOT, root, "skills/hub/scripts", file), ...args], { encoding: "utf8", env, input, timeout: 30000 }).stdout.trim(), run = (...args) => start("", ...args);
  write();
  fs.writeFileSync(at("report.json"), JSON.stringify(REPORT));
  const build = (...args) => run("report.cjs", at(), ...args), asked = () => require(path.join(ROOT, root, "skills/hub/scripts/asked.cjs")).asked(read("report.json")), live = () => js("live.js", "HUB_LIVE");
  assert.equal(build(), OK);
  if (sync) {
    fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), at("sync.cjs"));
    const kid = spawn(process.execPath, [at("sync.cjs")], { env, stdio: "ignore" });
    atEnd(t, async () => { kid.kill("SIGKILL"); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); });
    await until("the sync to take answers", () => live()?.walk && live().answers);
    top.kid = kid;
  }
  const post = async (more = {}) => { const { port, token } = live().walk, r = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", body: JSON.stringify({ token, kind: "close", ref: "close", ...("shownHash" in more ? {} : { shownHash: asked() }), answers: BOTH, ...more }) }); return [r.status, (await r.json()).why]; };
  const next = async () => { const { at } = live(); await until("the sync's next cycle", () => live()?.at > at); return live(); };
  // A wait of the hub for an answer, once it runs; out(): what it listed when it ended.
  const follow = async () => { const up = path.join(dir, "up.cjs"); fs.writeFileSync(up, 'setImmediate(() => process.stderr.write("up"));'); const f = spawn(process.execPath, ["-r", up, at("sync.cjs"), "--feedback", "--follow"], { env }), said = { out: "", err: "" }; f.stdout.on("data", d => { said.out += d; }); f.stderr.on("data", d => { said.err += d; }); atEnd(t, () => f.kill("SIGKILL")); await until("the wait to run", () => said.err.includes("up")); return async () => { await until("the wait to end", () => f.exitCode !== null); return JSON.parse(said.out); }; };
  return { at, run, follow, kid: top.kid, chat: input => start(input, "report.cjs", at(), "--answers", "-"), read, write, build, asked, live, next, post, edit: change => { const r = read("report.json"); change(r); fs.writeFileSync(at("report.json"), JSON.stringify(r)); }, feedback: () => JSON.parse(run("sync.cjs", "--feedback")), saved: () => fs.existsSync(at("answers")) ? fs.readdirSync(at("answers")).filter(f => f.endsWith(".json")) : [], calls: () => fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "" };
}

// The built page as a browser has it over the hub's files, with nothing moving. `live` null: no sync. A press is refused by the helper where the page draws no such control.
async function open(h, { state = {}, live = {}, stored = {}, calm = true, reply = () => [201, {}] } = {}) {
  assert.equal(h.run("pages.cjs", h.at(), "closing"), "ok: closing.html");
  const data = fs.readFileSync(h.at("closing.html"), "utf8").match(/id="report">([\s\S]*?)<\/script>/)[1], tabs = { innerHTML: "" }, dlg = { innerHTML: "", open: false, opened: 0, showModal() { dlg.open = true; dlg.opened++; }, close() { dlg.open = false; p.tell("close"); }, querySelector: () => ({ focus() {} }) }, p = await draw(path.relative(ROOT, h.at("closing.html")), { calm, stored, state: { closing: { left: 2 }, ...state }, live: live && { asked: h.asked(), ...live }, parts: { tabs, end: dlg, report: { textContent: data } }, early: html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1], fetch: async (url, o) => { const [status, body] = await reply(url, o); return { ok: status < 300, status, json: async () => body }; } });
  Object.assign(p.ctx, { scrollY: 0, scrollTo() {} });
  const text = x => x.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/[^\S\n]+/g, " ").trim(), dec = () => p.html().match(/<section class="sec" id="dec"[\s\S]*?<\/section>/)[0];
  const li = n => dec().split(/(?=<li class="tn-ask)/).find(x => x.includes(`data-n="${n}"`)) || "", part = (n, re) => (li(n).match(re) || ["", ""])[1];
  const near = (n, what, k) => ({ "button, a": {}, "[data-do]": { dataset: { do: what, k }, classList: { add() {} } }, ".dz": n && { dataset: { n: String(n) } } });
  // "send" is a press on a closing button of the window, which the button at the foot opens first.
  const press = async (n, what, k) => { if (what === "send" && !dlg.open) await press(0, "end"); if (what === "send") k ??= "close"; assert.match(n ? li(n) : p.html() + (dlg.open ? dlg.innerHTML : ""), new RegExp(`data-do="${what}"${k === undefined ? "" : ` data-k="${k}"`}(?! disabled)`), `the page draws ${what} ${k ?? ""} ${n || ""}`); p.press(near(n, what, k)); return p.settle(); };
  // Each button that answers by the recommendation, as [what it does, what it says, whether it is alive]; and what became of the questions `of`: "" for one that waits.
  const bulk = () => [...p.html().matchAll(/<button type="button" class="rec-b[^"]*" data-do="(group|all|back)"(?: data-k="\d")?([^>]*)>(.*?)<\/button>/g)].map(m => [m[1], text(m[3]), !m[2].includes("disabled")]);
  const one = (html, re) => text((html.match(re) || ["", ""])[1]), ways = html => [...html.matchAll(/<button type="button"[^>]*? data-do="([\w-]+)"(?: data-k="([\w-]+)")?([^>]*)>(.*?)<\/button>/g)].map(m => [m[2] || m[1], text(m[4]), ...(m[3].includes("disabled") ? ["dead"] : [])]);
  // The window, null while it is shut, and the band of the hand-over, null where there is none: its count, its words, how many of its steps are done, the line to type and its buttons.
  const win = () => !dlg.open ? null : { head: one(dlg.innerHTML, /<b id="end-t"[^>]*>(.*?)<\/b>/), lists: dlg.innerHTML.split("<h3>").slice(1).map(x => [one(x, /^(.*?)<\/h3>/), ...[...x.matchAll(/<li value="(\d+)">([\s\S]*?)<\/li>/g)].map(m => `${m[1]} ${text(m[2])}`)]), ways: ways(dlg.innerHTML) };
  const band = () => { const b = (p.html().match(/<section class="nv"[\s\S]*?<\/section>/) || [""])[0]; return !b ? null : { n: one(b, /<div class="nv-v">[\s\S]*?<b>(.*?)<\/b>/), head: one(b, /<b class="nv-h">(.*?)<\/b>/), says: one(b, /<p class="nv-p">([\s\S]*?)<\/p>/), did: b.includes('class="nv-s"') ? b.split('<li class="did"').length - 1 : null, line: one(b, /<code class="nv-l">(.*?)<\/code>/), ways: ways(b), alert: one(b, /role="alert">([\s\S]*?)<\/p>/) }; };
  return { p, press, near, dec, li, bulk, dlg, win, band, gave: (...of) => of.map(n => text(part(n, /<div class="got">([\s\S]*?)<\/div>/)).replace(/ Change the answer$/, "")), line: () => text((dec().match(/<p class="none how"[^>]*>([\s\S]*?)<\/p>/) || ["", ""])[1]), alert: () => text((p.html().match(/role="alert">([\s\S]*?)<\/p>/) || ["", ""])[1]), button: () => { const m = p.html().match(/<button [^>]*class="big"([^>]*)>([\s\S]*?)<\/button>/); return m && [text(m[2]), !m[1].includes("disabled")]; },
    type: (n, value) => { for (const l of p.listeners.filter(l => l.type === "input")) l.fn({ target: { value, closest: q => q === ".dz" ? { dataset: { n: String(n) } } : q === "[data-own]" ? {} : null } }); },
    // Of each question: "open", what was decided with the words, or "".
    now: () => [1, 2].map(n => /^<li class="[^"]*\bopen\b/.test(li(n)) ? "open" : text(part(n, /<div class="got">([\s\S]*?)<\/div>/))), words: n => text(part(n, /<textarea[^>]*>([\s\S]*?)<\/textarea>/)) };
}

// A press as a browser hands it on, which began at `from` and ended at `to`: a mouse or a finger goes down and clicks, a key clicks the button it goes down on unless that is prevented. Whether it reached the page.
const HOW = { "a mouse or a finger": ["pointerdown", { detail: 1 }], "Enter": ["keydown", { key: "Enter" }], "Space": ["keydown", { key: " " }] }, HELD = ["keydown", { key: "Enter", repeat: true }];
async function tap(p, [down, more], near, from, to = from, meanwhile) {
  let no = false; const fire = (type, timeStamp, what) => { let stopped = false; for (const l of [true, false].flatMap(c => p.listeners.filter(l => l.type === type && l.capture === c))) if (!stopped) l.fn({ type, timeStamp, ...what, target: { closest: s => near[s] || null }, preventDefault() { no = true; }, stopImmediatePropagation() { stopped = true; } }); };
  fire(down, from, more); await meanwhile?.();
  if (!no) fire("click", to, { detail: 0, ...more });
  await p.settle(); return !no;
}

for (const { name, root } of copies(NAME)) {
  test(`${name}: the answers of a close are one file with every question once, the hub is told once, and a second send is refused`, async t => {
    const h = await hub(t, root), asked = h.asked();
    assert.equal(await until("the sync to say which report it takes answers for", () => h.live().asked), asked);
    assert.deepEqual(await h.post(), [201, undefined]);
    assert.deepEqual([await h.post(), await h.post({ answers: said([1, LATER], [2, LATER]) }), h.saved().length], [[409, "sent"], [409, "sent"], 1]);
    assert.deepEqual((await until("the answers in live.js", () => h.live().answers.find(a => a.kind === "close"))).answers, BOTH, "every open page can show them");
    await until("the hub to be told", () => h.calls().includes("--subject close: page answer"));
    const [a, ...more] = h.feedback();
    assert.deepEqual([a.kind, a.ref, a.answers, a.shownHash, a.stale, more], ["close", "close", BOTH, asked, undefined, []]);
    assert.equal(h.calls().split("page answer").length, 2, "one notice");
    // The hub writes it into the report while it still waits. That asks nothing new: the answer stays good, and the sync takes answers for the same report.
    assert.deepEqual([h.build("--answers", a.id), h.asked(), h.feedback().map(x => [x.id, x.stale]), (await h.next()).asked], [OK, asked, [[a.id, undefined]], asked]);
    // The report changes before the hub acted: the answer is about other questions, and a new page may send its own.
    h.edit(r => { r.followUps[0].title = "Another"; });
    assert.equal(h.feedback()[0].stale, "the report changed after they answered");
    h.build();
    assert.deepEqual([await h.post(), h.feedback().length], [[201, undefined], 1]);
    // The hub takes the last one: nothing is open any more.
    h.write({ closing: { left: 0 } });
    assert.deepEqual(h.feedback(), []);
  });

  test(`${name}: the sync refuses what does not fit the close as it is now, says why, and saves nothing`, async t => {
    const h = await hub(t, root), one = BOTH[0], two = BOTH[1];
    for (const [what, body, ...expected] of [["a wrong token", { token: "0".repeat(32) }, 403, undefined], ["a page that does not say what it asked", { shownHash: undefined }, 400, "old"], ["another report", { shownHash: "0".repeat(32) }, 409, "changed"], ["no answers", { answers: undefined }, 409, "missing"], ["a question missing", { answers: [one] }, 409, "missing"],
      ["a question twice", { answers: [one, one] }, 409, "missing"], ["one more", { answers: [one, two, two] }, 409, "missing"], ["one that is an issue", { answers: [one, two, { ...one, n: 3 }] }, 409, "missing"], ["an option that is none", { answers: [one, { ...two, option: "Yes" }] }, 409, "option"], ["no option", { answers: [one, { n: 2, by: "self", note: "Later" }] }, 409, "option"],
      ["a recommendation that is none", { answers: [one, { ...two, by: "recommended" }] }, 409, "option"], ["somebody else", { answers: [one, { ...two, by: "hub" }] }, 409, "option"], ["words without end", { answers: [one, { ...two, note: "x".repeat(2001) }] }, 409, "words"], ["words that are none", { answers: [one, { ...two, note: {} }] }, 409, "words"], ["another name", { ref: "x" }, 409, "gone"]]) assert.deepEqual(await h.post(body), expected, what);
    const asked = h.asked();
    for (const [what, change, why] of [["a word of the report changed", () => h.edit(r => { r.followUps[1].why = "y"; }), "changed"], ["no report, which nobody can read", () => fs.rmSync(h.at("report.json")), undefined], ["a report with nothing left to ask", () => fs.writeFileSync(h.at("report.json"), JSON.stringify({ ...REPORT, followUps: [] })), "gone"]]) { change(); assert.deepEqual(await h.post({ shownHash: asked }), [409, why], what); }
    fs.writeFileSync(h.at("report.json"), JSON.stringify(REPORT)); h.build();
    for (const [what, more, why] of [["nothing left", { closing: { left: 0 } }, "gone"], ["no close", { closing: undefined }, "gone"], ["a closed hub", { closed: true }, "closed"]]) { h.write(more); assert.deepEqual(await h.post(), [409, why], what); }
    assert.deepEqual(h.saved(), []);
  });

  test(`${name}: the answer says how the close goes on: go-on only where an answer leads to work, close without a word of it, and nothing else`, async t => {
    const h = await hub(t, root), none = said([1, LATER], [2, LATER]);
    for (const [what, body] of [["another word", { then: "later" }], ["no word", { then: "" }], ["true", { then: true }], ["null", { then: null }], ["no work in any answer", { then: "go-on", answers: none }]]) assert.deepEqual(await h.post(body), [409, "then"], what);
    assert.deepEqual(h.saved(), []);
    for (const [then, answers, saved] of [["go-on", BOTH, "go-on"], ["close", BOTH, "close"], ["close", none, "close"], [undefined, BOTH, "close"]]) {
      assert.deepEqual(await h.post({ then, answers }), [201, undefined], `${then}`);
      const [a, ...more] = h.feedback();
      assert.deepEqual([a.then, a.answers, h.read(`answers/${a.id}.json`).then, more], [saved, answers, saved, []], `${then}`);
      assert.deepEqual([h.build("--answers", a.id), h.run("sync.cjs", "--answered", a.id)], [OK, `answered ${a.id}`]);
    }
  });

  test(`${name}: once a hand-over failed the sync takes one word of the page on it, for the failure the page showed, and a second failure with the same words is another one`, async t => {
    const h = await hub(t, root, { closing: FAILED }), OPENING = { ...FAILED, session: "opening", why: undefined }, NEW = { ...FAILED, why: "No sign-in." }, shown = (id, c = FAILED) => JSON.stringify([id, c.line, c.why]), failure = not => until("the sync to say which failure it takes a word for", () => h.live()?.failed !== not && h.live()?.failed), listed = () => h.feedback().map(a => [a.kind, a.option, a.stale]);
    let id = ""; const say = (option, more) => h.post({ kind: "handover", ref: "handover", option, shownHash: shown(id), ...more });
    assert.deepEqual(await say("again", { shownHash: undefined }), [400, "old"], "a page that does not say what it showed");
    id = await failure();
    for (const [what, option, more, ...expected] of [["another word", "yes", {}, 400, undefined], ["no word", undefined, {}, 400, undefined], ["other words of the hub", "again", { shownHash: shown(id, NEW) }, 409, "changed"], ["another failure", "again", { shownHash: shown("1.0") }, 409, "changed"], ["another name", "again", { ref: "x" }, 409, "gone"]]) assert.deepEqual(await say(option, more), expected, what);
    for (const [what, more, why] of [["decisions wait", { closing: { left: 2 } }, "gone"], ["it is being opened", { closing: OPENING }, "gone"], ["it only closes", { closing: { left: 0, then: "close" } }, "gone"], ["a closed hub", { closed: true, closing: OPENING }, "closed"]]) { h.write(more); assert.deepEqual(await say("again"), [409, why], what); }
    assert.deepEqual(h.saved(), []);
    const again = await hub(t, root, { closing: FAILED }); Object.assign(h, again); id = await failure(); // the sync of a closed hub ended
    assert.deepEqual([await say("again"), await say("again"), await say("close"), h.saved().length, listed()], [[201, undefined], [409, "sent"], [409, "sent"], 1, [["handover", "again", undefined]]]);
    await until("the hub to be told", () => h.calls().includes("--subject handover: page answer"));
    assert.equal(h.calls().split("page answer").length, 2, "one notice");
    assert.equal((await until("every open page to hear of it", () => h.live()?.answers?.find(a => a.kind === "handover"))).option, "again");
    h.write({ closing: NEW }); assert.deepEqual(listed(), [["handover", "again", "the hand-over failed anew after they answered"]]);
    // The hub acts on it and fails again with the very same words, so fast that the sync sees nothing in between; then it tries again for a word in the chat, which the sync sees.
    h.write(); h.run("sync.cjs", "--answered", h.saved()[0].slice(0, 36));
    for (const seen of [false, true]) {
      if (seen) { h.write({ closing: OPENING }); await until("the sync to see it", () => h.live()?.failed === undefined); h.write(); }
      const now = await failure(id);
      assert.deepEqual([await say("again"), listed()], [[409, "changed"], []], "a page that still shows the failure before");
      id = now;
    }
    assert.deepEqual([await say("close"), listed()], [[201, undefined], [["handover", "close", undefined]]]);
    // A word in the chat, and a second launch that failed within one cycle of the sync: the hub's own --feedback between the two tells them apart. An answer that was open then and that the hub had not read is listed, and every one is set aside.
    for (const open of ["one it had read", "one it had not read", "none"]) {
      const unread = open === "one it had not read"; if (unread) assert.deepEqual(await say("again"), [201, undefined]);
      h.kid.kill("SIGSTOP");
      h.write({ closing: OPENING }); const between = h.feedback(); if (unread) h.run("sync.cjs", "--answered", between[0]?.id);
      h.write(); h.kid.kill("SIGCONT");
      const now = await failure(id);
      assert.deepEqual([between.map(a => [a.kind, !!a.closed]), await say("again"), listed()], [unread ? [["handover", true]] : [], [409, "changed"], []], `an open answer: ${open}`);
      id = now;
    }
  });

  test(`${name}: a wait of the hub that began before the hand-over failed hears the word on it as it is, and not as an old one`, async t => {
    const h = await hub(t, root, { closing: { ...FAILED, session: "opening", why: undefined } }), ended = await h.follow();
    h.write({ closing: FAILED });
    const id = await until("the sync to see the failure", () => h.live()?.failed);
    assert.deepEqual(await h.post({ kind: "handover", ref: "handover", option: "again", shownHash: JSON.stringify([id, FAILED.line, FAILED.why]) }), [201, undefined]);
    assert.deepEqual((await ended()).map(a => [a.kind, a.option, a.stale]), [["handover", "again", undefined]]);
  });

  test(`${name}: where stages are left and none can start yet, the page offers no session that goes on and says what they wait for, and the sync takes none`, async t => {
    const WAITS = "Stage 3 waits for the <deploy> of stage 2.", h = await hub(t, root), file = JSON.stringify({ ...h.read("report.json"), waits: WAITS });
    assert.deepEqual(await h.post({ then: "go-on", answers: said([1, FIX], [2, FIX]) }).then(r => (fs.rmSync(h.at("answers"), { recursive: true }), r)), [201, undefined], "without the field");
    const before = await open(h, { reply: () => [409, { why: "then" }] }); await before.press(1, "pick", 0); await before.press(2, "pick", 0); await before.press(0, "end"); await before.press(0, "send", "go-on");
    assert.match(before.dec(), /The report changed before your answers arrived/, "a page from before it"); assert.equal(before.button(), null);
    fs.writeFileSync(h.at("report.json"), file); assert.deepEqual([h.build(), h.read("report.json").waits], [OK, WAITS], "report.cjs keeps it");
    assert.deepEqual([await h.post({ then: "go-on", answers: said([1, FIX], [2, FIX]) }), h.saved()], [[409, "then"], []]);
    for (const [lang, W] of Object.entries(ENDS)) {
      h.write({ lang }); const at = await open(h, { state: { lang } });
      await at.press(1, "pick", 0); await at.press(2, "pick", 0); await at.press(0, "end");
      assert.deepEqual([at.win().head, at.win().ways], [W.head(2), [["stay", W.stay], ["close", W.close]]]);
      assert.match(at.dlg.innerHTML, new RegExp(`${W.none}.*Stage 3 waits for the &lt;deploy&gt; of stage 2\\.`));
    }
    h.edit(r => { r.waits = 3; }); assert.match(h.build(), /"waits" has to be a text/);
  });

  test(`${name}: a report that cannot be read sets no saved answer aside, and the answer is there as it was once the file is whole`, async t => {
    const h = await hub(t, root), asked = h.asked(), file = h.at("report.json"), whole = fs.readFileSync(file, "utf8"), seen = () => [h.feedback().map(a => [a.answers, a.stale, a.closed]), h.saved().map(f => f.slice(36))];
    assert.deepEqual(await h.post(), [201, undefined]);
    for (const [what, spoil] of [["cut off", () => fs.writeFileSync(file, whole.slice(0, 40))], ["empty", () => fs.writeFileSync(file, "")], ["away", () => fs.rmSync(file)]]) {
      spoil();
      const { asked: now, answers } = await h.next();
      assert.deepEqual([now, answers.length, await h.post({ shownHash: asked }), ...seen()], [asked, 1, [409, undefined], [[BOTH, undefined, undefined]], [".json"]], what);
      fs.writeFileSync(file, whole);
      assert.deepEqual([(await h.next()).asked, await h.post(), ...seen()], [asked, [409, "sent"], [[BOTH, undefined, undefined]], [".json"]], `${what}, and whole again`);
    }
  });

  test(`${name}: 60 questions with long words each fit into one send, and no other answer may be that long`, async t => {
    const h = await hub(t, root), note = "말".repeat(2000);
    h.edit(r => { r.followUps = Array.from({ length: 60 }, (_, i) => left(`Q${i}`)); }); h.build();
    assert.deepEqual(await h.post({ kind: "need", ref: "x", text: "x".repeat(17000) }), [413, undefined]);
    assert.deepEqual(await h.post({ answers: Array.from({ length: 60 }, (_, i) => ({ n: i + 1, option: LATER, by: "self", note })) }), [201, undefined]);
  });

  test(`${name}: report.cjs copies the answers of the saved file into the report, keeps them on every run, and report.md says what was decided`, async t => {
    const h = await hub(t, root, { sync: false }), id = "0a".repeat(18), answers = () => h.read("report.json").followUps.map(e => e.answer), before = h.read("report.json");
    const put = (end, more) => { fs.mkdirSync(h.at("answers"), { recursive: true }); fs.writeFileSync(h.at("answers", id + end), JSON.stringify({ id, kind: "close", ref: "close", shownHash: h.asked(), answers: said([1, FIX, WORDS, "recommended"], [2, LATER]), ...more })); };
    for (const [why, more, which, line] of [["no such file", null, id, `no answers of the close are saved as ${id}`], ["a path", null, "../state", "no answers of the close are saved as ../state"], ["an answer to something else", { kind: "need" }, id, `no answers of the close are saved as ${id}`], ["another report", { shownHash: "0" }, id, "the answers are about another report than this one: tell the developer and ask again"]]) { if (more) put(".json", more); assert.deepEqual([h.build("--answers", which), h.read("report.json")], [`cannot report: ${line}`, before], why); }
    fs.rmSync(h.at("answers", `${id}.json`));
    put(".gone.json"); // the hub set `left: 0` first: the sync has put the file aside
    for (const args of [["--answers", id], ["--answers", id], []]) assert.deepEqual([h.build(...args), answers()], [OK, [{ option: FIX, by: "recommended", note: WORDS }, { option: LATER, by: "self", note: "" }, undefined]]);
    assert.deepEqual(fs.readFileSync(h.at("report.md"), "utf8").split("\n").filter(l => /^\d\. /.test(l)), ["1. First: x **Decided, as recommended:** Fix it \\<now\\>. Only \\<b\\>\"after\"\\</b\\> May and 'not' \\~\\~before\\~\\~ \\& then", "2. Second: x **Decided:** Decide later", "3. Filed: x → https://example.com/issues/9"]);
  });

  test(`${name}: an answer of the chat goes into the report by the same script, one that nobody gave stays open, and one that does not fit is refused whole`, async t => {
    const h = await hub(t, root, { sync: false }), take = (...of) => h.chat(JSON.stringify(of)), answers = () => h.read("report.json").followUps.map(e => e.answer), one = { n: 1, title: "First", option: FIX, by: "recommended" }, options = `its options are "${FIX}", "${LATER}"`;
    for (const [of, line] of [[[], "--answers names no follow-up"], [[{ ...one, n: 4 }], "--answers, 4: no follow-up without an issue has this number"], [[{ ...one, n: 3 }], "--answers, 3: no follow-up without an issue has this number"], [[one, one], "--answers, 1: it stands there twice"], [[one, { ...one, n: 2, title: "Second", option: "Yes" }], `--answers, 2: "option" is "Yes", and ${options}`],
      [[one, { ...one, n: 2 }], '--answers, 2: "title" is "First", and the follow-up with this number is "Second"'], [[{ ...one, title: undefined }], '--answers, 1: "title" is "", and the follow-up with this number is "First"'],
      [[{ ...one, by: "hub" }], '--answers, 1: "by" is "self", or "recommended" with the option that "recommend" names'], [[{ ...one, option: LATER }], '--answers, 1: "by" is "self", or "recommended" with the option that "recommend" names'], [[{ ...one, note: 1 }], '--answers, 1: "note" holds their own words, or ""']]) assert.deepEqual([take(...of), answers()], [`cannot report: ${line}`, [undefined, undefined, undefined]]);
    for (const cut of ["", "[", '[{ "n": 1, "title": "Fir', "[{n:1}]"]) assert.match(h.chat(cut), /^cannot report: what came on standard input is no JSON \(/, cut);
    for (const none of ["{}", "null", '"First"']) assert.equal(h.chat(none), "cannot report: --answers names no follow-up", none);
    assert.deepEqual([h.build("--answers", JSON.stringify([one])), answers()], ["cannot report: usage: report.cjs <hub folder> [--answers <id> | --answers -]", [undefined, undefined, undefined]], "one way for the chat, and no shell in it");
    assert.deepEqual([take({ ...one, note: WORDS }), answers()], [OK, [{ option: FIX, by: "recommended", note: WORDS }, undefined, undefined]]);
    assert.deepEqual([take({ n: 2, title: " Second\n", option: LATER, by: "self" }), answers()[0].note, answers()[1]], [OK, WORDS, { option: LATER, by: "self", note: "" }], "a later answer leaves the earlier one");
    // What stands in report.json is held against the same form on every run, since a hub writes links and corrections there by hand.
    for (const [answer, line] of [[{ option: "Yes", by: "self", note: "" }, `missing: "First": "answer" is "Yes", and ${options}`], ...["Fix it", { option: FIX }, { option: FIX, by: "hub", note: "" }].map(a => [a, 'cannot report: report.json: followUps 1: "answer" has to be { option, by, note }, where "by" is self or recommended; correct it, your words are in it'])]) { h.edit(r => { r.followUps[0].answer = answer; }); assert.equal(h.build(), line); }
  });

  test(`${name}: what the developer typed in the chat comes back from the report letter for letter, by the command of the step in a real shell`, async t => {
    const h = await hub(t, root, { sync: false }), note = "Don't touch `list`, \"40~45\" files in $HOME\\new are fine.\nEOF\n$(exit 1) isn't 'one' \\";
    const shown = fs.readFileSync(path.join(ROOT, root, "skills/hub/references/cleanup.md"), "utf8").match(/\n( +)```sh\n(\1node <skill folder>\/scripts\/report\.cjs <hub> --answers - [\s\S]*?)\n\1```/);
    assert.ok(shown, "step 5 shows the command with the JSON on standard input");
    const [, indent, block] = shown, [command, example, ...end] = block.split("\n").map(l => l.slice(indent.length));
    assert.deepEqual([Object.keys(JSON.parse(example)[0]), end], [["n", "title", "option", "by", "note"], ["EOF"]], "one line of JSON, as the script takes it");
    const typed = [command.replace("node <skill folder>", () => `"${process.execPath}" "${path.join(ROOT, root, "skills/hub")}"`).replace("<hub>", () => `"${h.at()}"`), JSON.stringify([{ n: 2, title: "Second", option: FIX, by: "self", note }]), ...end].join("\n");
    assert.equal(spawnSync("sh", ["-c", typed], { encoding: "utf8", timeout: 30000 }).stdout.trim(), OK);
    assert.deepEqual(h.read("report.json").followUps[1].answer, { option: FIX, by: "self", note });
  });

  test(`${name}: the standard options say what holds at this close, and a report from before still counts as having them`, async t => {
    for (const [lang, now, before] of [["en", ["A new session files the issue in the repo. It fixes nothing.", "It goes into the hand-over as open, and the hub closes."], ["Files the issue in the repo. It fixes nothing.", "It stays open, and the hub closes."]], ["ko", ["새 세션이 저장소에 이슈를 만듭니다. 고치지는 않습니다.", "인계 문서에 미결로 넘기고 허브는 닫습니다."], ["저장소에 이슈를 만듭니다. 고치지는 않습니다.", "정하지 않은 일로 남기고 허브는 닫습니다."]]]) {
      const h = await hub(t, root, { sync: false, lang }), texts = () => { const o = h.read("report.json").followUps[0].options; return [o[0].text, o.at(-1).text]; };
      h.edit(r => { r.followUps[0].options = []; }); h.build();
      assert.deepEqual(texts(), now, lang);
      h.edit(r => { const o = r.followUps[0].options; [o[0].text, o[3].text] = before; }); h.build();
      assert.deepEqual(texts(), now, `${lang}: the former words are no words of the hub's own`);
    }
  });

  test(`${name}: an answer is given, changed and sent: nothing leaves the page before its own button, which waits for every question, and one press sends all of them once`, async t => {
    const h = await hub(t, root, { sync: false }), at = await open(h), sends = () => at.p.posts.map(x => x.body);
    assert.deepEqual([at.now(), at.button()], [["open", ""], ["2 decisions are left", false]]);
    assert.deepEqual([...at.li(1).matchAll(/class="on-l">(.*?)<\/span>/g)].map(m => m[1]), ['Fix it &lt;now&gt;<i class="tag">Recommended</i>', LATER], "the mark stands right after the name");
    assert.doesNotMatch(at.li(3), /data-do=|textarea/, "one that is an issue is no question");
    at.type(1, WORDS);
    await at.press(1, "pick", 0);
    assert.deepEqual([at.now(), at.button()], [[`${FIX} same as recommended ${WORDS} Change the answer`, "open"], ["1 decision is left", false]]);
    for (const what of ["end", "send"]) at.p.press({ "[data-do]": { dataset: { do: what, k: "close" } } });
    await at.press(2, "pick", 1);
    assert.deepEqual([at.now()[1], at.button(), sends()], [`${LATER} recommended: ${FIX} Change the answer`, ["Finish the decisions and close the hub", true], []]);
    await at.press(1, "redo");
    assert.deepEqual([at.now()[0], at.button(), at.words(1)], ["open", ["1 decision is left", false], WORDS], "changing one takes it back, and its words stay");
    for (const what of ["end", "send"]) at.p.press({ "[data-do]": { dataset: { do: what, k: "close" } } });
    await at.p.settle();
    assert.deepEqual([sends(), at.dlg.opened], [[], 0], "no window and no send while one question is open");
    await at.press(1, "pick", 1);
    await at.press(0, "end"); await Promise.all([at.press(0, "send"), at.p.press({ "[data-do]": { dataset: { do: "send", k: "close" } } })]);
    assert.deepEqual(sends(), [{ token: TOKEN, kind: "close", ref: "close", then: "close", shownHash: h.asked(), answers: said([1, LATER, WORDS], [2, LATER]) }]);
    assert.deepEqual([at.button(), at.now().map(x => x.startsWith(LATER)), /data-do=|<textarea/.test(at.p.html())], [null, [true, true], false], "it takes nothing more, and shows what was sent");
    assert.match(at.line(), /^Your answers are with the hub/);
    assert.match(at.p.html(), /class="next"><span>All decided\.<\/span>/, "the line in the header stays, so that nothing under it moves");
    assert.ok(!at.p.html().includes("<b>\"after"), "the words are text");
    // A hub that did more work first and waits again asks anew, also in a page that sent once.
    for (const closing of [undefined, { left: 2 }]) { at.p.set({ state: { closing } }); await at.p.tick(); }
    assert.deepEqual(at.button(), ["Finish the decisions and close the hub", true]);
  });

  for (const calm of [true, false]) test(`${name}, ${calm ? "with no motion" : "in motion"}: a press counts only for what stood there to be read when it began, by a mouse, a finger or a key, and a held key presses once`, async t => {
    const h = await hub(t, root, { sync: false });
    for (const [how, keys] of Object.entries(HOW)) {
      let clock = 1e6;
      const at = await open(h, { calm, reply: () => [409, { why: "option" }] }), { p } = at, focus = [], decided = () => at.now().filter(x => x && x !== "open").length, sends = () => p.posts.length, opens = () => at.dlg.opened;
      assert.equal(await tap(p, keys, at.near(1, "pick", 0), 0), false, `${how}: begun before the page was drawn`);
      Object.assign(p.ctx, { performance: { now: () => clock }, setTimeout: fn => fn() });
      p.app.querySelector = s => ({ focus: () => focus.push(s), getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });
      // What the page has just drawn takes no press for a moment, however long it is held, and then it does.
      const after = async (what, near, count) => {
        const was = count();
        for (const ms of [0, 120, 400, 790]) assert.deepEqual([await tap(p, keys, near, clock + ms, clock + ms + 900), await tap(p, HELD, near, clock + 2000), count()], [false, false, was], `${how}, ${ms} ms after ${what}`);
        await tap(p, keys, near, clock += 810);
        assert.equal(count(), was + 1, `${how}, later than ${what}`);
      };
      await at.press(1, "pick", 0); await after("an answer", at.near(2, "pick", 1), decided);
      await at.press(1, "redo"); await after("an answer is opened again", at.near(1, "pick", 1), decided);
      assert.equal(focus.at(-1), ".dock p", "after the last answer the focus is on what sends nothing");
      assert.match(p.html(), /<footer class="dock"><div><p tabindex="-1">(?:(?!<button|<a |tabindex).)*<button [^>]*class="big"/, "and the button is one Tab away");
      await after("the last answer", at.near(0, "end"), opens); await after("the window opened", at.near(0, "stay"), () => +!at.win());
      await after("the window is shut, and shows a question again", at.near(1, "redo"), () => 2 - decided()); await at.press(1, "pick", 0);
      await after("the last answer", at.near(0, "end"), opens); await after("the window opened", at.near(0, "send", "go-on"), sends);
      await after("a refusal", at.near(0, "end"), opens); at.dlg.close();
      p.set({ state: { closing: { left: 0 } } });
      assert.equal(await tap(p, keys, { "button, a": {}, a: {} }, clock += 810, clock + 900, () => p.tick()), false, `${how}: begun before the hub changed the page`);
    }
  });

  // Two that are the developer's own to judge (1, 2), two that the recommendation would do for (3, 4), and one that is an issue.
  const five = async (t, o) => { const h = await hub(t, root, { sync: false, ...o }); h.edit(r => { r.followUps = [left("A", { mark: "none" }), left("B", { mark: "none" }), left("C"), left("D"), left("E", { issue: "https://example.com/issues/9" })]; }); h.build(); return h; };
  const TOOK = `${FIX} as recommended`, OWN = `${LATER} recommended: ${FIX}`, SAME = `${FIX} same as recommended`, sent = at => at.p.posts.map(x => x.body.answers.map(a => [a.n, a.option, a.by, a.note]));

  test(`${name}: one press takes the recommendation for one question, for a group or for all that is left, leaves what was answered as it is, and sends nothing`, async t => {
    const at = await open(await five(t));
    assert.deepEqual([1, 2, 3, 4, 5].map(n => at.li(n).includes('data-do="rec"')), [false, true, true, true, false], "a button on each folded question, none on the open one and on an issue");
    assert.match(at.li(3), /<div class="sug">Recommended: <b>Fix it &lt;now&gt;<\/b><\/div><button type="button" class="rec-b" data-do="rec"[^>]*>As recommended<\/button>/, "beside the line that names it");
    assert.deepEqual(at.bulk(), [["group", "All as recommended", true], ["group", "All as recommended", true], ["all", "All 4 left as recommended", true]]);
    await at.press(3, "rec");
    assert.deepEqual([at.gave(1, 2, 3, 4), at.now()[0]], [["", "", TOOK, ""], "open"], "the open question stays open");
    await at.press(1, "pick", 1); await at.press(0, "group", 0);
    assert.deepEqual([at.gave(1, 2, 3, 4), at.bulk()], [[OWN, TOOK, TOOK, ""], [["group", "All as recommended", false], ["group", "All as recommended", true], ["all", "The last one as recommended", true]]]);
    assert.match(at.li(4), /class="tn-ask dz[^"]* open"/, "the next question opens");
    await at.press(0, "all");
    assert.deepEqual([at.gave(1, 2, 3, 4, 5), at.button(), at.p.posts], [[OWN, TOOK, TOOK, TOOK, ""], ["Finish the decisions and close the hub", true], []], "one that is an issue gets no answer");
    await at.press(0, "send");
    assert.deepEqual(sent(at), [[[1, LATER, "self", ""], [2, FIX, "recommended", ""], [3, FIX, "recommended", ""], [4, FIX, "recommended", ""]]]);
  });

  test(`${name}: the take-back undoes what the last press on a group or on all answered and nothing else, also after a reload, and an answer changed by hand is the developer's own`, async t => {
    const h = await five(t), stored = {}, at = await open(h, { stored }), back = ["back", "Take back the answers as recommended", true], again = () => open(h, { stored });
    await at.press(2, "pick", 1); await at.press(0, "group", 1);
    assert.deepEqual(at.bulk().at(-1), ["all", "The last one as recommended", true], "while a question is left it is the button for all");
    await at.press(1, "pick", 0);
    assert.deepEqual([at.gave(1, 2, 3, 4), at.bulk().at(-1)], [[SAME, OWN, TOOK, TOOK], back], "an answer given alone, before or after the press, is no part of it");
    await at.press(3, "redo"); await at.press(3, "pick", 0); // to the very option it had: from then on it is theirs
    const late = await again();
    assert.deepEqual([late.gave(1, 2, 3, 4), late.bulk().at(-1)], [[SAME, OWN, SAME, TOOK], back], "a reload changes nothing of it");
    await late.press(0, "back");
    assert.deepEqual([late.gave(1, 2, 3, 4), late.button()[1], late.bulk().at(-1)], [[SAME, OWN, SAME, ""], false, ["all", "The last one as recommended", true]]);
    for (const n of [1, 2, 3]) await late.press(n, "redo");
    await late.press(0, "group", 0); await late.press(0, "all"); // the last of the two
    assert.deepEqual([late.gave(1, 2, 3, 4), late.bulk().at(-1)], [[TOOK, TOOK, TOOK, TOOK], back]);
    const last = await again(); await last.press(0, "back");
    assert.deepEqual(last.gave(1, 2, 3, 4), [TOOK, TOOK, "", ""]);
    assert.match(last.li(3), /data-k="0" aria-pressed="true"/, "one that was open to be changed is so again, with the option they had pressed");
    for (const n of [3, 4]) await last.press(n, "pick", 1);
    assert.deepEqual(last.bulk().map(b => b[0]), ["group", "group"], "once it is taken back, or with no such press, nothing offers it");
    assert.deepEqual(last.p.posts, []);
  });

  test(`${name}: a question with words and no option is left out by a group and by all, the page says that it is theirs, and its own button takes the recommendation with the words`, async t => {
    const h = await five(t), stored = {}, at = await open(h, { stored }), foot = () => (at.p.html().match(/<footer class="dock">[\s\S]*/) || [""])[0], OURS = "with your own words is yours to decide";
    assert.ok(!foot().includes("your own words"));
    at.type(1, "  "); assert.equal(at.bulk().at(-1)?.[1], "All 4 left as recommended", "spaces are no words");
    at.type(1, WORDS); at.type(3, "Why?");
    assert.deepEqual([at.bulk().at(-1)[1], /2 with your own words are yours to decide/.test(foot())], ["All 2 left as recommended", true], "the button names what it would answer");
    await at.press(0, "group", 0);
    assert.deepEqual([at.gave(1, 2, 3, 4), at.bulk()[0]], [["", TOOK, "", ""], ["group", "All as recommended", false]], "a group that holds nothing else is dead");
    await at.press(0, "all");
    assert.deepEqual([at.gave(1, 2, 3, 4), at.bulk().map(b => b[0]), at.button()], [["", TOOK, "", TOOK], ["group", "group"], ["2 decisions are left", false]]);
    await at.press(3, "rec");
    assert.deepEqual([at.gave(3), foot().includes(`1 ${OURS}`)], [[`${TOOK} Why?`], true]);
    assert.equal(at.words(1), WORDS);
    await at.press(1, "pick", 0); await at.press(0, "back");
    assert.deepEqual([at.gave(1, 2, 3, 4), (await open(h, { stored })).gave(1, 2, 3, 4)], Array(2).fill([`${SAME} ${WORDS}`, TOOK, `${TOOK} Why?`, ""]), "words stay where they stood");
  });

  for (const [lang, S] of Object.entries({ en: { one: "As recommended", group: "All as recommended", all: n => n === 1 ? "The last one as recommended" : `All ${n} left as recommended`, back: "Take back the answers as recommended" }, ko: { one: "추천대로", group: "모두 추천대로", all: n => n === 1 ? "남은 1건 추천대로" : `남은 ${n}건 모두 추천대로`, back: "추천대로 답한 것 되돌리기" } }))
    test(`${name}, ${lang}: which of the buttons stand and what they say, with nothing left, one left, a group without a question, and issues alone`, async t => {
      const h = await five(t, { lang }), first = await open(h);
      assert.deepEqual([first.bulk(), first.li(2).match(/data-do="rec"[^>]*>(.*?)</)?.[1]], [[["group", S.group, true], ["group", S.group, true], ["all", S.all(4), true]], S.one]);
      await first.press(0, "all");
      assert.deepEqual(first.bulk(), [["group", S.group, false], ["group", S.group, false], ["back", S.back, true]]);
      await first.press(0, "back"); assert.deepEqual(first.bulk().at(-1), ["all", S.all(4), true]);
      const issue = { issue: "https://example.com/issues/9" }, page = async (state, live, ...of) => { h.edit(r => { r.followUps = of; }); h.build(); return open(h, { state, live }); };
      assert.deepEqual((await page({}, {}, left("A", { mark: "none", ...issue }), left("B"))).bulk(), [["group", S.group, false], ["group", S.group, true], ["all", S.all(1), true]]);
      assert.deepEqual((await page({ closing: { left: 0 } }, { asked: undefined }, left("A", issue), left("B", issue))).bulk(), [], "with issues alone the hub does not wait, and its sync names no report");
      const read = await page({ closed: true }, {}, left("A"), left("B"));
      assert.deepEqual([read.bulk(), read.p.html().includes('data-do="rec"')], [[], false], "a page to read offers none");
    });

  for (const [lang, W] of Object.entries(ENDS)) test(`${name}, ${lang}: the button at the foot opens a window that shows what is handed over as the answers stand, by option, and only a closing button of it sends, with the way out, once`, async t => {
    const h = await five(t, { lang }), stored = {}, at = await open(h, { stored }), stands = () => [at.win(), at.p.posts, at.gave(1, 2, 3, 4).filter(Boolean).length], shut = [null, [], 4];
    at.type(1, WORDS); await at.press(1, "pick", 0); await at.press(2, "pick", 1); await at.press(0, "all"); await at.press(0, "end");
    const open1 = { head: W.head(3), lists: [[`${FIX} 3`, `1 A ${WORDS}`, "3 C", "4 D"], [`${LATER} 1`, "2 B"]], ways: [["stay", W.stay], ["close", W.only], ["go-on", W.on]] };
    assert.deepEqual(at.win(), open1); assert.match(at.dlg.innerHTML, W.says);
    assert.deepEqual(at.p.posts, [], "it sends nothing by itself");
    for (const [what, leave] of [["its first button", () => at.press(0, "stay")], ["Escape, which the browser does", () => at.dlg.close()]]) { await leave(); assert.deepEqual(stands(), shut, what); await at.press(0, "end"); assert.deepEqual(at.win(), open1, `${what}, and opened again`); }
    // Another tab changes an answer meanwhile: what the window showed is over, and it goes.
    const other = await open(h, { stored }); await other.press(1, "redo"); await other.press(1, "pick", 1);
    await at.press(0, "send", "go-on"); assert.deepEqual(stands(), shut, "a press on what is over sends nothing");
    for (const n of [3, 4]) { await at.press(n, "redo"); await at.press(n, "pick", 1); }
    await at.press(0, "end");
    assert.deepEqual(at.win(), { head: W.head(0), lists: [[`${LATER} 4`, `1 A ${WORDS}`, "2 B", "3 C", "4 D"]], ways: [["stay", W.stay], ["close", W.close]] }, "no answer leads to work");
    await at.press(0, "stay"); at.p.press(at.near(0, "send", "close")); await at.p.settle(); assert.deepEqual(stands(), shut, "no send without the window");
    await at.press(4, "redo"); await at.press(4, "pick", 0); await at.press(0, "end"); const twice = at.near(0, "send", "go-on"); at.p.press(twice); at.p.press(twice); await at.p.settle();
    assert.deepEqual([at.p.posts.map(x => [x.body.kind, x.body.then, x.body.answers.length]), at.win(), at.button()], [[["close", "go-on", 4]], null, null]);
    assert.match(at.line(), W.sent);
  });

  for (const [lang, W] of Object.entries(ENDS)) test(`${name}, ${lang}: a band says how the hand-over goes, by what the hub wrote alone: the same on a tab that was open and after a reload, and no step is done before the hub says so`, async t => {
    const h = await five(t, { lang }), answer = (...of) => h.edit(r => of.forEach((option, i) => { r.followUps[i].answer = { option, by: "self", note: "" }; })), { line } = FAILED, ON = { left: 0, then: "go-on" }, CLOSE = { left: 0, then: "close" };
    answer(FIX, FIX, LATER, LATER); const tab = await open(h);
    for (const [what, closing, closed, want] of [["no answer yet", { left: 4 }, false, null], ["an answer, and nobody knows how it goes on", { left: 0 }, false, null], ["closed with nothing to decide", { left: 0 }, true, null], ["the document is being written", ON, false, { head: W.write, did: 0 }], ["the session is being opened", { ...ON, session: "opening", line }, false, { head: W.opening, did: 1 }],
      ["it took it", { ...ON, session: "taken", line }, false, { head: W.taken, did: 3 }], ["and the hub is closed", { ...ON, session: "taken", line }, true, { head: W.taken, did: 3 }], ["it only closes", CLOSE, false, { head: W.ends }], ["closed only", { ...CLOSE, line }, true, { head: W.closed, line }]]) {
      const state = { closing, closed }; tab.p.set({ state }); await tab.p.tick();
      for (const [where, at] of [["an open tab", tab], ["a reload", await open(h, { state })]]) { const b = at.band(); assert.deepEqual(b && { ...b, says: !!b.says }, want && { n: W.n(2), did: null, line: "", ways: [], alert: "", says: true, ...want }, `${what}, ${where}`); if (closed && want) assert.match(b.says, want.line ? W.later : W.there, what); }
    }
    answer(LATER, LATER, LATER, LATER);
    const put = (await open(h, { state: { closing: { ...CLOSE, line }, closed: true } })).band(); assert.deepEqual([put.n, put.head, put.line, W.put.test(put.says)], ["", W.closed, line, true], "put off, and not lost");
    h.edit(r => { for (const e of r.followUps) e.options.push({ name: "Drop it", text: "x", does: "none" }); }); answer(...Array(4).fill("Drop it"));
    const end = (await open(h, { state: { closing: { ...CLOSE, line }, closed: true } })).band(); assert.deepEqual([end.n, end.head, end.line, W.rest.test(end.says)], ["", W.closed, "", true], "nothing is left to do");
  });

  for (const [lang, W] of Object.entries(ENDS)) test(`${name}, ${lang}: when the session did not take it the page says why and what to type, and sends each of its two words once, for the failure it shows`, async t => {
    const h = await five(t, { lang }), state = { closing: FAILED }, live = { asked: undefined, failed: "7.0" }, word = option => ({ id: "a", kind: "handover", ref: "handover", option }), WAYS = [["again", W.again], ["close", W.only]];
    for (const option of ["again", "close"]) {
      const at = await open(h, { state, live }), other = await open(h, { state, live }), b = at.band(); assert.ok(b, "the page says it");
      assert.deepEqual([b.head, b.says, b.line, b.ways, b.did], [W.failed, FAILED.why, FAILED.line, WAYS, null]);
      await at.press(0, option); at.p.press(at.near(0, "again")); at.p.press(at.near(0, "close")); await at.p.settle();
      assert.deepEqual(at.p.posts.map(x => x.body), [{ token: TOKEN, kind: "handover", ref: "handover", option, shownHash: JSON.stringify(["7.0", FAILED.line, FAILED.why]) }]);
      other.p.set({ live: { ...live, answers: [word(option)] } }); await other.p.tick();
      for (const page of [at, other]) assert.deepEqual([page.band().ways, page.p.html().includes(W.out[option])], [[], true], `${option} is out`);
      at.p.set({ live: { ...live, failed: "9.1" } }); await at.p.tick(); assert.deepEqual(at.band().ways, WAYS, "a second failure is another one");
    }
    const seen = new Set(), old = new Date(0).toISOString();
    for (const [status, why] of [[409, "sent"], [409, "changed"], [409, "gone"], [500, undefined]]) { const at = await open(h, { state, live, reply: () => [status, { why }] }); await at.press(0, "again"); seen.add(at.band().alert); assert.deepEqual([at.band().alert.length > 15, at.band().ways], [true, WAYS], `${status} ${why}`); }
    // What changed meanwhile took the buttons away: nothing is left to choose again, and the page says only what stands.
    for (const [what, later] of [["it is opened again", { state: { closing: { ...FAILED, session: "opening", why: undefined } } }], ["no sync", { live: { ...live, failed: undefined } }]]) { const at = await open(h, { state, live, reply: () => { at.p.set(later); return [409, { why: "changed" }]; } }); await at.press(0, "again"); assert.deepEqual([at.band().ways, at.band().alert], [[], ""], what); }
    assert.equal(seen.size, 3, "a state that is over is one thing to say");
    for (const [what, o] of [["no sync", { live: null }], ["a sync that stopped", { live: { ...live, at: old } }], ["an older sync", { live: { asked: undefined } }], ["a file of the Claude app", { state: { ...state, runtime: "claude-app" }, live, file: true }]]) {
      const at = await open(h, { state, ...o }); if (o.file) { at.p.ctx.location.protocol = "file:"; at.p.tell("focus"); }
      assert.deepEqual([at.band().ways, at.band().line, W.chat.test(at.p.html())], [[], FAILED.line, true], what);
    }
  });

  for (const calm of [true, false]) test(`${name}, ${calm ? "with no motion" : "in motion"}: a second press, a held key and one begun too early send no second word after a hand-over that failed`, async t => {
    const h = await five(t);
    for (const [how, keys] of Object.entries(HOW)) for (const option of ["again", "close"]) {
      let clock = 1e6; const at = await open(h, { calm, state: { closing: FAILED }, live: { asked: undefined, failed: "7.0" } }), { p } = at;
      Object.assign(p.ctx, { performance: { now: () => clock } });
      assert.equal(await tap(p, keys, at.near(0, option), 0), false, `${how}: begun before the page was drawn`);
      assert.equal(await tap(p, keys, at.near(0, option), clock += 810), true);
      for (const next of ["again", "close"]) for (const ms of [0, 120, 790, 900]) { await tap(p, keys, at.near(0, next), clock + ms); await tap(p, HELD, at.near(0, next), clock + ms); }
      assert.equal(p.posts.length, 1, `${how}: ${option}`);
    }
  });

  // The button that takes back stands where the one for all stood, and the page's own beside it.
  for (const calm of [true, false]) test(`${name}, ${calm ? "with no motion" : "in motion"}: the second click of a double click, a held key and a press begun too early do nothing on each button of the recommendation`, async t => {
    const h = await five(t);
    for (const [how, keys] of Object.entries(HOW)) {
      let clock = 1e6;
      const at = await open(h, { calm }), { p } = at, stands = () => JSON.stringify([at.gave(1, 2, 3, 4), at.bulk(), p.posts.length]);
      Object.assign(p.ctx, { performance: { now: () => clock }, setTimeout: fn => fn() });
      p.app.querySelector = () => ({ focus() {}, getBoundingClientRect: () => ({ top: 0, bottom: 0 }) });
      for (const [what, on, then] of [["one question", [2, "rec"], [[3, "rec"], [1, "pick", 0]]], ["a group", [0, "group", 1], [[0, "group", 0], [0, "all"]]], ["all that is left", [0, "all"], [[0, "back"], [0, "end"]]], ["the take-back", [0, "back"], [[0, "all"], [0, "group", 1]]]]) {
        const before = stands();
        assert.ok((on[0] ? at.li(on[0]) : p.html()).includes(`data-do="${on[1]}"`), `the page draws ${what}`);
        assert.equal(await tap(p, keys, at.near(...on), clock += 810), true);
        const after = stands();
        assert.notEqual(after, before, `${how}: ${what}`);
        for (const next of [on, ...then]) for (const ms of [0, 120, 400, 790]) assert.deepEqual([await tap(p, keys, at.near(...next), clock + ms, clock + ms + 900), await tap(p, HELD, at.near(...next), clock + 2000), stands()], [false, false, after], `${how}: ${next.join(" ")}, ${ms} ms after ${what}`);
        assert.deepEqual(p.posts, [], `${what} sends nothing, now or later`);
      }
    }
  });

  test(`${name}: a press that gave no click leaves no time behind, so a click of assistive technology counts`, async t => {
    const h = await hub(t, root, { sync: false }), left = { "a right press": ["pointerdown", "contextmenu"], "a finger that scrolls": ["pointerdown", "pointercancel"], "a press that is let go elsewhere": ["pointerdown"], "a key let go elsewhere": ["keydown", "keyup"] };
    for (const [what, types] of Object.entries(left)) for (const detail of what.startsWith("a key") || types.length === 1 ? [0] : [0, 1]) {
      let clock = 1e6;
      const at = await open(h), { p } = at, late = [];
      Object.assign(p.ctx, { performance: { now: () => clock }, setTimeout: fn => late.push(fn) });
      await at.press(1, "pick", 0);
      const near = at.near(2, "pick", 1), fire = (type, more) => { for (const l of p.listeners.filter(l => l.type === type)) l.fn({ type, timeStamp: clock, key: " ", ...more, target: { closest: s => near[s] || null }, preventDefault() {}, stopImmediatePropagation() {} }); };
      clock += 200; for (const type of types) fire(type);
      for (const fn of late.splice(0)) fn();
      clock += 3000; await tap(p, ["none", { detail }], near, clock);
      assert.equal(at.gave(2)[0], `${LATER} recommended: ${FIX}`, `${what}, then a click with detail ${detail}`);
    }
  });

  test(`${name}: two tabs of the page agree, and a press in one never goes over what the other just answered`, async t => {
    const h = await five(t), stored = {}, a = await open(h, { stored }), b = await open(h, { stored }), OWNED = [OWN, TOOK, TOOK, TOOK];
    await a.press(1, "pick", 1);
    await b.press(0, "all"); // it did not hear of the first tab yet
    assert.deepEqual(b.gave(1, 2, 3, 4), OWNED);
    a.p.tell("storage"); await a.p.settle();
    assert.deepEqual([a.gave(1, 2, 3, 4), a.bulk(), a.button()], [OWNED, b.bulk(), b.button()]);
    await b.press(2, "redo"); await b.press(2, "pick", 1); await a.press(0, "end");
    assert.deepEqual([a.win(), a.p.posts, a.gave(1, 2, 3, 4), a.button()[1]], [null, [], [OWN, OWN, TOOK, TOOK], true], "no window on what the page does not show yet: it shows that first");
    await a.press(0, "back"); b.p.tell("storage"); await b.p.settle();
    assert.deepEqual([b.gave(1, 2, 3, 4), b.bulk()], [[OWN, OWN, "", ""], a.bulk()]);
    b.type(4, "Why"); await a.press(1, "redo"); await a.press(1, "pick", 0); b.type(4, "Why?"); b.p.tell("storage"); await b.p.settle();
    assert.deepEqual(b.gave(1, 2, 3, 4), [SAME, OWN, "", ""], "also what the other did while words are typed here");
  });

  test(`${name}: from a press on all to report.md, and an open page shows what became of its answers once the hub took them, the link of a filed issue too, as does a tab that sent nothing`, async t => {
    const h = await hub(t, root), live = await until("the sync to take the close", () => h.live().asked && h.live()), url = "https://example.com/issues/10", send = { live, reply: async (u, o) => { const r = await fetch(u, { ...o, headers: { origin: "null" } }); return [r.status, await r.json()]; } }, at = await open(h, send), other = await open(h, { live }), late = await open(h, { live, reply: async (...a) => { const r = await send.reply(...a); late.p.set({ live: h.live() }); return no = r; } });
    let no;
    await at.press(1, "pick", 1); await at.press(0, "all"); await at.press(0, "send"); await until("the answer in live.js", () => h.live().answers.length);
    await late.press(1, "pick", 0); await late.press(2, "pick", 1); await late.press(0, "send"); await until("the refusal", () => no); await late.p.settle();
    assert.deepEqual([no[1].why, late.gave(1, 2), late.line()], ["sent", [OWN, TOOK], at.line()], "what the sync refused is not shown as given: the page shows what it has");
    const [a] = await until("the answer to be saved", () => h.saved().length && h.feedback()), shows = async (page, live, state) => { page.p.set({ live, state }); await page.p.tick(); return [page.gave(1, 2), /href="https:\/\/example\.com\/issues\/10"/.test(page.li(2)), page.p.html().includes("data-do")]; };
    assert.equal("became" in h.live(), false, "nothing of it while the hub still waits");
    // As the hub goes on: the answers into the report, its edit, the issue, the report again, the close.
    assert.deepEqual([a.answers, h.build("--answers", a.id), h.read("report.json").followUps.map(e => e.answer?.by)], [[...said([1, LATER]), ...said([2, FIX, "", "recommended"])], OK, ["self", "recommended", undefined]]);
    assert.match(fs.readFileSync(h.at("report.md"), "utf8"), /\n1\. First: x \*\*Decided:\*\* Decide later\n2\. Second: x \*\*Decided, as recommended:\*\* Fix it/);
    h.write({ closing: { left: 0 } }); h.run("sync.cjs", "--answered", a.id);
    assert.deepEqual(await shows(at, { ...h.live(), became: undefined }, { closing: { left: 0 } }), [[OWN, TOOK], false, false], "until the sync says what became of them, it is what was sent");
    h.edit(r => { r.followUps[1].issue = url; }); h.build();
    const now = await until("the link in live.js", () => h.live()?.became?.[1].issue && h.live());
    assert.deepEqual(now.became, [{ n: 1, title: "First", issue: "", answer: { option: LATER, by: "self", note: "" } }, { n: 2, title: "Second", issue: url, answer: { option: FIX, by: "recommended", note: "" } }, { n: 3, title: "Filed", issue: "https://example.com/issues/9" }]);
    for (const page of [at, other]) for (const closed of [false, true]) assert.deepEqual(await shows(page, now, { closing: { left: 0 }, closed }), [[OWN, TOOK], true, false], `closed: ${closed}`);
    // They change one in the chat, as the page tells them to: each open page shows that one, over what it sent and what the sync still lists.
    assert.equal(h.chat(JSON.stringify([{ n: 1, title: "First", option: FIX, by: "self", note: WORDS }])), OK);
    const then = await until("the changed answer in live.js", () => h.live()?.became?.[0].answer.option === FIX && h.live());
    for (const page of [at, other, late]) for (const answers of [[], a]) for (const closed of [false, true]) assert.deepEqual((await shows(page, { ...then, answers: [].concat(answers) }, { closing: { left: 0 }, closed }))[0], [`${SAME} ${WORDS}`, TOOK], `changed in the chat, closed: ${closed}`);
    // The chat settled the first question alone, while the page had sent both: no tab shows an answer the report does not hold, also while the sync still lists what was sent.
    const one = { ...then, became: then.became.map(({ answer, ...e }) => e.n === 2 ? e : { ...e, answer }) };
    for (const page of [at, other, late]) for (const answers of [[], [a]]) assert.deepEqual((await shows(page, { ...one, answers }, { closing: { left: 0 } }))[0], [`${SAME} ${WORDS}`, ""], "settled in the chat");
    // It is about the report the page was built from: one with another question under that number changes nothing there.
    assert.equal((await shows(at, { ...now, became: [{ ...now.became[1], title: "Another", issue: "https://example.com/issues/11" }] }, { closing: { left: 0 } }))[1], true);
    h.write({ closing: { left: 0 }, closed: true });
    await until("the last live.js", () => !fs.existsSync(h.at("sync.pid")));
    assert.equal(h.live().became[1].issue, url, "it stays there when the sync ends with its hub");
  });

  for (const [lang, said] of [["en", "The hub's session is closed. Open a new session and start the hub again."], ["ko", "HUB 세션이 닫혔습니다. 새 세션을 열어 허브를 다시 시작해 주세요."]]) test(`${name}, ${lang}: the page says when the session of the hub is gone, and nothing of it while it is there or nobody knows`, async t => {
    const h = await hub(t, root, { sync: false, lang }), gone = { state: "stalled", cause: "gone" }, out = { id: "a", kind: "close", ref: "close", answers: BOTH }, at = await open(h);
    for (const [why, hubSession, is] of [["it is there", { state: "waiting" }, ""], ["it does not answer", { state: "stalled", cause: "silent" }, ""], ["it is gone", gone, said], ["nobody knows", null, ""]]) { at.p.set({ live: { asked: h.asked(), hubSession } }); await at.p.tick(); assert.equal(at.alert(), is, why); assert.ok(at.button(), "an answer is still taken: the next session finds it"); }
    const old = { at: new Date(Date.now() - 180000).toISOString() };
    for (const [why, o, is] of [["the answers are sent", { live: { hubSession: gone, answers: [out] } }, said], ["the hub took them", { live: { hubSession: gone }, state: { closing: { left: 0 } } }, said], ["it is closed", { live: { hubSession: gone }, state: { closed: true } }, ""], ["a sync that stopped", { live: { hubSession: gone, ...old } }, ""]]) assert.equal((await open(h, o)).alert(), is, why);
  });

  test(`${name}: a sync that starts again, a reply that is lost, a second tab and a page opened as a file leave the page right`, async t => {
    const h = await hub(t, root, { sync: false }), stored = {}, out = { id: "a", kind: "close", ref: "close", answers: BOTH }, both = async o => { const at = await open(h, o); await at.press(1, "pick", 0); await at.press(2, "pick", 1); return at; };
    // The first live.js of a sync that starts has no walk, no answers and nothing it asks, since its server does not listen yet.
    let clock = 1e6;
    const start = { live: { walk: undefined, answers: undefined, asked: undefined } }, at = await open(h, { stored });
    at.p.ctx.performance = { now: () => clock };
    await at.p.tick(); at.p.set(start); clock += 5000; await at.p.tick();
    assert.ok(at.button(), "one reading without them takes nothing away");
    clock += 10000; await at.p.tick();
    assert.deepEqual([at.button(), /in the hub chat/.test(at.line())], [null, true], "a sync that stays so takes none");
    for (const [why, change, reply, said, line, button] of [
      ["refused by a sync that starts", start, [403, {}], /^Could not send/, /^Decide/, true], ["saved, and the reply lost", { live: { asked: h.asked(), answers: [out] } }, [500, {}], /^$/, /^Your answers are with the hub/, undefined],
      ["saved, the reply lost, and the hub was faster", { state: { closing: { left: 0 } }, live: { asked: undefined } }, [500, {}], /^$/, /^The hub has your answers/, undefined],
      ["lost, and no sync", { live: { asked: h.asked(), at: new Date(0).toISOString() } }, [500, {}], /did not confirm/, /in the hub chat/, undefined]]) {
      const one = await both({ reply: () => { one.p.set(change); return reply; } });
      await one.press(0, "send");
      assert.match(one.alert(), said, why); assert.match(one.line(), line, why); assert.equal(one.button()?.[1], button, why);
    }
    const a = await open(h, { stored }), b = await open(h, { stored });
    await a.press(1, "pick", 0); await b.press(2, "pick", 1);
    assert.deepEqual((await open(h, { stored })).now().map(x => !!x && x !== "open"), [true, true], "neither tab drops the draft of the other");
    const app = await open(h, { state: { runtime: "claude-app" } });
    app.p.ctx.location.protocol = "file:"; await app.p.tick();
    assert.deepEqual([app.button(), /opened as a file.*in the hub chat.*a new session goes on.*only closes/.test(app.line())], [null, true]);
  });

  for (const [lang, own] of [["en", /^[\x20-\x7e]+$/], ["ko", /[가-힣]/]]) test(`${name}, ${lang}: a send that is refused is said in a sentence of its own, and the answers stay`, async t => {
    const h = await hub(t, root, { sync: false, lang }), seen = new Set();
    for (const [status, why] of [[409, "sent"], [409, "closed"], [409, "gone"], [409, "changed"], [400, "old"], [409, "missing"], [409, "option"], [409, "words"], [403, "restarted"], [500, undefined], [403, undefined]]) {
      const at = await open(h, { reply: () => { if (why === "restarted") at.p.set({ live: { asked: h.asked(), walk: { port: 4321, token: "cd".repeat(16) } } }); return [status, { why }]; } }), older = ["changed", "old"].includes(why);
      await at.press(1, "pick", 0); await at.press(2, "pick", 1); await at.press(0, "send");
      assert.match(at.alert(), own, `${status} ${why}`);
      // Of a token that is refused and is still the sync's own, only the general one is true: to press again would never help.
      if (status === 403 && !why) assert.equal(at.alert(), [...seen].at(-1));
      else assert.ok(at.alert().length > 20 && !seen.has(at.alert()), `${status} ${why}: ${at.alert()}`);
      seen.add(at.alert());
      assert.deepEqual([JSON.parse(Object.values(at.p.stored)[0]).said[1].option, at.dec().includes('data-do="load"'), at.button()?.[1]], [FIX, older, older ? undefined : true], "an older page offers the new one, and every other can send again");
    }
  });

  test(`${name}: a reload keeps the draft for the same report, words without an option included, and drops it for another`, async t => {
    const h = await hub(t, root, { sync: false }), stored = {}, at = await open(h, { stored });
    at.type(2, WORDS);
    await at.press(1, "pick", 0);
    const again = await open(h, { stored });
    assert.deepEqual([again.now(), again.words(2)], [at.now(), WORDS]);
    h.edit(r => { r.followUps[1].leave = "y"; });
    const other = await open(h, { stored });
    assert.deepEqual([other.now(), other.words(2)], [["open", ""], ""]);
  });

  test(`${name}: where the page takes no answer it is to read, says why in one line, and shows no draft as decided`, async t => {
    const h = await hub(t, root, { sync: false }), stored = {}, first = await open(h, { stored }), out = { id: "a", kind: "close", ref: "close", answers: BOTH };
    assert.match(first.line(), /^Decide them one at a time, or take the hub's recommendation for one, a group or all that is left\. .*hand-over document.*issues too.*new session/);
    await first.press(1, "pick", 0);
    for (const [why, o, line, now] of [["no sync", { live: null }, /takes no answer.*in the hub chat.*a new session goes on.*only closes/], ["a sync that stopped", { live: { at: new Date(Date.now() - 180000).toISOString() } }, /takes no answer.*in the hub chat/], ["an older sync", { live: { asked: undefined } }, /takes no answer.*in the hub chat/], ["another report", { live: { asked: "0" } }, /newer page/],
      ["sent from another page", { live: { answers: [out] } }, /^Your answers are with the hub/, [FIX, LATER]], ["taken by the hub", { state: { closing: { left: 0 } } }, /^The hub has your answers/], ["closed", { state: { closed: true } }, /^The hub is closed/], ["no close yet", { state: { closing: undefined } }, /^This page is to read only/]]) {
      const at = await open(h, { stored, ...o });
      assert.match(at.line(), line, why);
      assert.deepEqual([at.button(), /data-do="(?!load)|<textarea/.test(at.p.html()), at.p.html().includes('data-do="load"'), at.p.posts], [null, false, why === "another report", []], why);
      assert.deepEqual(at.now().map((x, i) => now ? x.startsWith(now[i]) : x), now ? [true, true] : ["open", ""], why);
    }
    // It follows the hub while it is open, and a text that is being typed is left alone until then.
    assert.deepEqual([first.button() !== null, (first.p.app.innerHTML += " ", await first.p.tick(), first.p.html().endsWith(" "))], [true, true], "no redraw without a reason");
    first.p.set({ state: { closing: { left: 2 }, closed: true } });
    await first.p.tick();
    assert.deepEqual([first.button(), first.now()], [null, ["", "open"]]);
    first.p.set({ state: null, live: null });
    await first.p.tick();
    assert.match(first.line(), /^The hub is closed/, "also once the server of a Claude app hub has ended");
  });

  // An Orca page is a file, whose origin is "null"; the Claude app's comes from the sync's own server, and the sync takes no other origin there.
  for (const [runtime, origin] of [["orca", () => "null"], ["claude-app", url => new URL(url).origin]]) test(`${name}, ${runtime}: from the press to the closed hub: the sync saves the page's send, and the page that is built again shows what was decided`, async t => {
    const h = await hub(t, root, { runtime }), live = await until("the sync to take the close", () => h.live().asked && h.live()), at = await open(h, { live, reply: async (url, o) => { const r = await fetch(url, { ...o, headers: { origin: origin(url) } }); return [r.status, await r.json()]; } });
    at.type(1, WORDS); const then = runtime === "orca" ? "go-on" : "close";
    await at.press(1, "pick", 0); await at.press(2, "pick", 1); await at.press(0, "end"); await at.press(0, "send", then);
    const [a] = await until("the answer to be saved", () => h.saved().length && h.feedback());
    assert.deepEqual([a.answers, a.then, h.read(`answers/${a.id}.json`).then], [BOTH, then, then]);
    assert.equal(h.build("--answers", a.id), OK);
    h.write({ closing: { left: 0 } });
    assert.match(h.run("sync.cjs", "--answered", a.id), /^answered /);
    h.edit(r => { r.followUps[0].issue = "https://example.com/issues/10"; }); h.build(); h.write({ closing: { left: 0 }, closed: true });
    const end = await open(h, { state: { closing: { left: 0 }, closed: true }, live: null });
    assert.deepEqual([end.now(), /issues\/10/.test(end.li(1)), /href="[^"]*after/.test(end.li(1))], [[`${FIX} same as recommended ${WORDS}`, `${LATER} recommended: ${FIX}`], true, false]);
    assert.match(end.p.html(), /To decide <b[^>]*>0<\/b>/);
  });
}
