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
  }
  const post = async (more = {}) => { const { port, token } = live().walk, r = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", body: JSON.stringify({ token, kind: "close", ref: "close", ...("shownHash" in more ? {} : { shownHash: asked() }), answers: BOTH, ...more }) }); return [r.status, (await r.json()).why]; };
  const next = async () => { const { at } = live(); await until("the sync's next cycle", () => live()?.at > at); return live(); };
  return { at, run, chat: input => start(input, "report.cjs", at(), "--answers", "-"), read, write, build, asked, live, next, post, edit: change => { const r = read("report.json"); change(r); fs.writeFileSync(at("report.json"), JSON.stringify(r)); }, feedback: () => JSON.parse(run("sync.cjs", "--feedback")), saved: () => fs.existsSync(at("answers")) ? fs.readdirSync(at("answers")).filter(f => f.endsWith(".json")) : [], calls: () => fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "" };
}

// The built page as a browser has it over the hub's files, with nothing moving. `live` null: no sync. A press is refused by the helper where the page draws no such control.
async function open(h, { state = {}, live = {}, stored = {}, calm = true, reply = () => [201, {}] } = {}) {
  assert.equal(h.run("pages.cjs", h.at(), "closing"), "ok: closing.html");
  const data = fs.readFileSync(h.at("closing.html"), "utf8").match(/id="report">([\s\S]*?)<\/script>/)[1], tabs = { innerHTML: "" }, p = await draw(path.relative(ROOT, h.at("closing.html")), { calm, stored, state: { closing: { left: 2 }, ...state }, live: live && { asked: h.asked(), ...live }, parts: { tabs, report: { textContent: data } }, early: html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1], fetch: async (url, o) => { const [status, body] = await reply(url, o); return { ok: status < 300, status, json: async () => body }; } });
  Object.assign(p.ctx, { scrollY: 0, scrollTo() {} });
  const text = x => x.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/[^\S\n]+/g, " ").trim(), dec = () => p.html().match(/<section class="sec" id="dec"[\s\S]*?<\/section>/)[0];
  const li = n => dec().split(/(?=<li class="tn-ask)/).find(x => x.includes(`data-n="${n}"`)) || "", part = (n, re) => (li(n).match(re) || ["", ""])[1];
  const near = (n, what, k) => ({ "button, a": {}, "[data-do]": { dataset: { do: what, k }, classList: { add() {} } }, ".dz": n && { dataset: { n: String(n) } } });
  const press = (n, what, k) => { assert.ok((n ? li(n) : p.html()).includes(`data-do="${what}"${k === undefined ? "" : ` data-k="${k}"`}`), `the page draws ${what} ${k ?? ""} ${n || ""}`); p.press(near(n, what, k)); return p.settle(); };
  return { p, press, near, dec, li, line: () => text((dec().match(/<p class="none how"[^>]*>([\s\S]*?)<\/p>/) || ["", ""])[1]), alert: () => text((p.html().match(/role="alert">([\s\S]*?)<\/p>/) || ["", ""])[1]), button: () => { const m = p.html().match(/<button [^>]*class="big"([^>]*)>([\s\S]*?)<\/button>/); return m && [text(m[2]), !m[1].includes("disabled")]; },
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
    for (const [lang, now, before] of [["en", ["Files the issue in the repo. It fixes nothing.", "It stays open, and the hub closes."], ["A new session files the issue in the repo. It fixes nothing.", "It goes into the hand-over as open, and the hub closes."]], ["ko", ["저장소에 이슈를 만듭니다. 고치지는 않습니다.", "정하지 않은 일로 남기고 허브는 닫습니다."], ["새 세션이 저장소에 이슈를 만듭니다. 고치지는 않습니다.", "인계 문서에 미결로 넘기고 허브는 닫습니다."]]]) {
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
    assert.deepEqual([at.now(), at.button()], [[`${FIX} as recommended ${WORDS} Change the answer`, "open"], ["1 decision is left", false]]);
    at.p.press({ "[data-do]": { dataset: { do: "send" } } });
    await at.press(2, "pick", 1);
    assert.deepEqual([at.now()[1], at.button(), sends()], [`${LATER} recommended: ${FIX} Change the answer`, ["Send the answers and close the hub", true], []]);
    await at.press(1, "redo");
    assert.deepEqual([at.now()[0], at.button(), at.words(1)], ["open", ["1 decision is left", false], WORDS], "changing one takes it back, and its words stay");
    at.p.press({ "[data-do]": { dataset: { do: "send" } } });
    await at.p.settle();
    assert.deepEqual(sends(), [], "no send while one question is open");
    await at.press(1, "pick", 1);
    await Promise.all([at.press(0, "send"), at.p.press({ "[data-do]": { dataset: { do: "send" } } })]);
    assert.deepEqual(sends(), [{ token: TOKEN, kind: "close", ref: "close", shownHash: h.asked(), answers: said([1, LATER, WORDS], [2, LATER]) }]);
    assert.deepEqual([at.button(), at.now().map(x => x.startsWith(LATER)), /data-do=|<textarea/.test(at.p.html())], [null, [true, true], false], "it takes nothing more, and shows what was sent");
    assert.match(at.line(), /^Your answers are with the hub/);
    assert.match(at.p.html(), /class="next"><span>All decided\.<\/span>/, "the line in the header stays, so that nothing under it moves");
    assert.ok(!at.p.html().includes("<b>\"after"), "the words are text");
    // A hub that did more work first and waits again asks anew, also in a page that sent once.
    for (const closing of [undefined, { left: 2 }]) { at.p.set({ state: { closing } }); await at.p.tick(); }
    assert.deepEqual(at.button(), ["Send the answers and close the hub", true]);
  });

  for (const calm of [true, false]) test(`${name}, ${calm ? "with no motion" : "in motion"}: a press counts only for what stood there to be read when it began, by a mouse, a finger or a key, and a held key presses once`, async t => {
    const h = await hub(t, root, { sync: false });
    for (const [how, keys] of Object.entries(HOW)) {
      let clock = 1e6;
      const at = await open(h, { calm, reply: () => [409, { why: "option" }] }), { p } = at, focus = [], decided = () => at.now().filter(x => x && x !== "open").length, sends = () => p.posts.length;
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
      await after("the last answer", at.near(0, "send"), sends);
      await after("a refusal", at.near(0, "send"), sends);
      p.set({ state: { closing: { left: 0 } } });
      assert.equal(await tap(p, keys, { "button, a": {}, a: {} }, clock += 810, clock + 900, () => p.tick()), false, `${how}: begun before the hub changed the page`);
    }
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
    assert.deepEqual([app.button(), /opened as a file.*in the hub chat/.test(app.line())], [null, true]);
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
    assert.match(first.line(), /^Decide them one at a time\. .*files? the issues.*new session/);
    await first.press(1, "pick", 0);
    for (const [why, o, line, now] of [["no sync", { live: null }, /takes no answer.*in the hub chat/], ["a sync that stopped", { live: { at: new Date(Date.now() - 180000).toISOString() } }, /takes no answer.*in the hub chat/], ["an older sync", { live: { asked: undefined } }, /takes no answer.*in the hub chat/], ["another report", { live: { asked: "0" } }, /newer page/],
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
    at.type(1, WORDS);
    await at.press(1, "pick", 0); await at.press(2, "pick", 1); await at.press(0, "send");
    const [a] = await until("the answer to be saved", () => h.saved().length && h.feedback());
    assert.deepEqual(a.answers, BOTH);
    assert.equal(h.build("--answers", a.id), OK);
    h.write({ closing: { left: 0 } });
    assert.match(h.run("sync.cjs", "--answered", a.id), /^answered /);
    h.edit(r => { r.followUps[0].issue = "https://example.com/issues/10"; }); h.build(); h.write({ closing: { left: 0 }, closed: true });
    const end = await open(h, { state: { closing: { left: 0 }, closed: true }, live: null });
    assert.deepEqual([end.now(), /issues\/10/.test(end.li(1)), /href="[^"]*after/.test(end.li(1))], [[`${FIX} as recommended ${WORDS}`, `${LATER} recommended: ${FIX}`], true, false]);
    assert.match(end.p.html(), /To decide <b[^>]*>0<\/b>/);
  });
}
