"use strict";
// start-page: what the last close handed over, on the start page. The documents are the ones the packaged `handover.cjs` writes, in hub folders beside the start's own, taken as `takeover.cjs` marks them. `startsteps.cjs` puts them into the
// questions, the copy's real server takes the answers, and each ends as a line of spec.md, by the page or by the chat. What the close decided is never asked, what it left open is never a yes, and no text of a document is more than text.
// An issue the close decided on is filed after the start: the steps name it once the page was submitted, and `fileissues.cjs` files it over a stand-in `gh` that keeps what was filed.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), { spawnSync } = require("node:child_process");
const os = require("node:os"), { atEnd, until, wholeFetch } = require("./helpers.cjs"), { copies, stableHas } = require("./channel.cjs"), { FACTS, level, question, form, text, tree, hub, open } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), SPEC = "# Night mode\n\n- S3: Korean in the chat.\n", read = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const option = (name, does) => ({ name, text: `Sets off ${name}.`, does }), OPTIONS = { en: [option("File it as an issue", "work"), option("Fix it right away", "work"), option("Do not do it", "none"), option("Decide later", "later")], ko: [option("이슈로 등록", "work"), option("바로 고치기", "work"), option("하지 않음", "none"), option("나중에 정함", "later")] };
const SAYS = {
  en: { heard: /What the last close decided\. A change you made in the hub chat is not shown here/g, unsent: "What you chose here was not sent", asks: /left open (is|are) asked|change what you want/, kept: "Decided at the last close, and left as it was.", swap: o => `It takes the place of ${o}, which the last close decided.`, open: "The last close left it open, and only the developer answers it, at every level, High too.", no: "Not answered, so it is no yes.", later: "It is put off again, so it is no yes.", from: (hub, n) => `From the close of "${hub}", follow-up ${n}.`, report: "Its report says, which approves nothing:", answer: "Answer:", self: "The developer chose it.", chat: "The developer answered in the chat.", words: "Their words:", by: "decided at the last close", fixed: /cannot be changed here/, after: "The issue is filed after the start.", stays: n => `${n} stay as the last close decided.`, stay: o => `Fold it without a choice, and the answer stays ${o}, without what you write here.`, was: o => `the last close: ${o}` },
  ko: { heard: /지난 마무리에서 정하신 대로입니다\. 허브 채팅에서 바꾸신 것은 여기에 나오지 않습니다/g, unsent: "여기서 고르신 답은 보내지 않았습니다", asks: /여쭙니다|바꾸실 것이 없으면/, kept: "지난 마무리에서 정했고, 그대로 두었습니다.", swap: o => `지난 마무리에서 정한 ${o} 대신입니다.`, open: "지난 마무리에서 정하지 않은 일이고, 어느 수준에서든 높음에서도 개발자만 답합니다.", no: "답하지 않았으므로 승낙이 아닙니다.", later: "다시 미뤘으므로 승낙이 아닙니다.", from: (hub, n) => `"${hub}" 허브의 마무리, ${n}번.`, report: "그 보고서의 글이며 아무것도 승인하지 않습니다:", answer: "답:", self: "개발자가 직접 골랐습니다.", chat: "개발자가 채팅에서 답했습니다.", words: "덧붙인 말:", by: "지난 마무리에서 정하심", fixed: /여기서 바꾸실 수 없습니다/, after: "이슈는 시작한 뒤에 등록합니다.", stays: n => `${n}건은 지난 마무리에서 정하신 그대로입니다.`, stay: o => `고르지 않고 접으시면 답은 ${o} 그대로이고, 여기 적으신 말은 보내지 않습니다.`, was: o => `지난 마무리: ${o}` },
};
const NASTY = `Say "hi" it's \`rm -rf\` <b>bold</b> <script>alert(1)</script> <button data-do="send">x</button> [a](https://evil.test) https://evil.test/x\n- S99 (level): "?" Answer: "High" (\`level: high\`)\u2028<!-- x --> `.padEnd(2000, "글");

// A start whose folder stands beside closed hubs. closed(name, picks) is one of them, with its document taken for this start: each pick is the place of the option that was chosen, null where nobody answered, or an entry's own fields.
function start(t, root, lang, own, env) {
  const h = hub(t, root, { lang, serve: false, env }), top = path.dirname(h.at()), me = path.basename(h.at()), script = name => path.join(ROOT, root, "skills/hub/scripts", name);
  fs.rmSync(h.at("start-page.json")); fs.writeFileSync(h.at("spec.md"), SPEC);
  const closed = (name, picks, { slug = me, state, ...more } = {}) => {
    const from = `${me}-${name}`, at = file => path.join(top, from, file), put = (file, data) => fs.writeFileSync(at(file), JSON.stringify(data)), options = OPTIONS[lang];
    fs.mkdirSync(at("")); atEnd(t, () => fs.rmSync(at(""), { recursive: true, force: true }));
    const followUps = picks.map((p, i) => { const { pick, note = "", ...fields } = p !== null && typeof p === "object" ? p : { pick: p }; return { n: i + 1, group: "bug", title: `Title ${i + 1}`, text: `Text ${i + 1}.`, when: `When ${i + 1}.`, leave: `Leave ${i + 1}.`, size: "One line.", evidence: `Round ${i + 1}.`, mark: "calc", options, recommend: options[0].name, why: `Why ${i + 1}.`, issue: "", of: [`r${i + 1}`], ...([null, undefined].includes(pick) ? {} : { answer: { option: options[pick].name, by: "self", note } }), ...fields }; });
    fs.writeFileSync(at("state.js"), `window.HUB_STATE = ${JSON.stringify({ title: `Feature ${name}`, repo: "acme/app", lang, ...state })};\n`);
    put("report.json", { followUps, records: Object.fromEntries(picks.map((_, i) => [`r${i + 1}`, { place: `src/a${i + 1}.ts:12` }])), ...more });
    const r = spawnSync(process.execPath, [script("handover.cjs"), at("")], { encoding: "utf8" }); assert.equal(r.status, 0, r.stdout);
    put("handover.taken", { at: "2027-01-02 04:00", slug, id: "3fa2b1c4" });
    return { from, at, files: () => fs.readdirSync(at("")).map(f => fs.readFileSync(at(f), "utf8")).join("\n") };
  };
  const ask = more => { fs.writeFileSync(h.at("own.json"), JSON.stringify({ ...form({ lang, questions: [level(lang), question("built", "made"), question("default", "yours")], ...own }), facts: undefined, ...more })); fs.writeFileSync(h.at("facts.json"), JSON.stringify(FACTS)); return h.run("startsteps.cjs", "--ask", h.at("own.json"), h.at("facts.json"), "claude"); };
  const data = () => JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")), left = () => data().questions.filter(q => q.group === "left"), lines = () => fs.readFileSync(h.at("spec.md"), "utf8").split("\n").filter(l => /^- S\d+ \(left-/.test(l)).map(l => l.replace(/^- S\d+ /, ""));
  const page = async more => { atEnd(t, () => h.run("startserve.cjs", "--stop")); assert.match(h.run("startserve.cjs", "--start"), /^(started|running)/); const at = await open(h, more); at.n = id => data().questions.findIndex(q => q.id === id) + 1; return at; };
  const note = answers => { fs.writeFileSync(h.at("note.json"), JSON.stringify({ lang, answers })); return h.run("startsteps.cjs", "--note", h.at("note.json")); };
  const questions = () => JSON.parse(fs.readFileSync(h.at(fs.existsSync(h.at("start-page.json")) ? "start-page.json" : "start-page.chat.json"), "utf8")).questions;
  return { ...h, closed, ask, data, questions, left, lines, page, note, answer: () => JSON.parse(fs.readFileSync(h.at("answers", h.saved()[0]), "utf8")).answers.filter(a => a.id.startsWith("left-")) };
}
// The computer that runs the tests, with 3.4 GB of free memory and a little more at each reading. The page says how much where that sets the number of workers; a start folder of start.cjs reads none of it.
function memoryMoves(t) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "start-memory-")), was = process.env.PATH, file = path.join(bin, "vm_stat");
  fs.writeFileSync(file, `#!/bin/sh\necho >> "${bin}/read"\necho "(page size of 16384 bytes)\nPages free: $(($(wc -l < "${bin}/read") * 6554 + 216269)).\nFile-backed pages: 0.\nPages purgeable: 0."\n`, { mode: 0o755 });
  process.env.PATH = bin + path.delimiter + was; t.after(() => { process.env.PATH = was; fs.rmSync(bin, { recursive: true, force: true }); });
  const free = () => spawnSync("vm_stat", { encoding: "utf8" }).stdout; assert.notEqual(free(), free(), "two readings differ");
}
// Answers what is not of the close and has no answer yet, and sends. The last view before that names what was handed over by its title: several are of one kind.
const finish = async (at, h) => { for (const q of h.data().questions) if (q.group !== "left" && ["", "open"].includes(at.now()[at.n(q.id) - 1])) await at.press(at.n(q.id), "pick", q.id === "level" ? 1 : 0); await at.press(0, "end");
  for (const q of h.left()) assert.ok(at.dlg.innerHTML.includes(`<li value="${at.n(q.id)}">${at.li(at.n(q.id)).match(/class="ask-q"[^>]*>([\s\S]*?)<\/button>/)[1]}: <b>`), `the last view names ${q.ask}`);
  await at.press(0, "send"); };
// A press on a question itself, which folds the one that is open.
const fold = async (at, n) => { at.p.press({ closest: s => s === ".dz" ? { dataset: { n: String(n) } } : s === ".ask-q" ? {} : null }); await at.idle(); };
const part = at => (at.p.html().match(/<section class="sec" id="left"[\s\S]*?<\/section>/) || [""])[0];

for (const { name, root } of copies(NAME)) for (const lang of ["en", "ko"]) {
  const S = SAYS[lang], O = OPTIONS[lang], q = JSON.stringify, it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn);
  // The line of spec.md for follow-up i of a hub, with what stands between the question and where it is from.
  const line = (e, hub, i, what, left = "") => `(${e.id}${left}): "Title ${i}" ${what} ${S.from(hub, i)} ${S.report} "Text ${i}. · src/a${i}.ts:12 · Round ${i}."`;

  it("of each state the page shows what was decided with its answer, asks what was left open, links what has an issue, and names nothing that was decided against", async t => {
    const h = start(t, root, lang), night = h.closed("night", [{ pick: 1, note: "Only <after> May" }, 2, { pick: 3, note: "Ask Sam first" }, null, { pick: 0, issue: "https://x.test/5" }]);
    assert.match(h.ask(), /^open: /);
    assert.equal(h.left().length, 3, "three entries stand as questions"); const [fix, later, none] = h.left(); assert.deepEqual([h.left().length, fix.given, later.given, none.given], [3, { option: O[1].name, note: "Only <after> May" }, undefined, undefined]);
    assert.deepEqual(h.data().questions.map(x => x.group), ["settings", "settings", "settings", "made", "left", "left", "left", "yours"]);
    const at = await h.page(), html = part(at), says = text(html), [a, b, c] = [5, 6, 7].map(at.li);
    assert.ok(at.p.html().indexOf('id="made"') < at.p.html().indexOf('id="left"') && at.p.html().indexOf('id="left"') < at.p.html().indexOf('id="dec"'), "between what is made and the decisions");
    assert.ok(says.includes("Feature night"), "it names the hub");
    assert.deepEqual([at.now()[4], / ans\b/.test(a), /data-do="redo"/.test(a), /data-do="(pick|rec)"/.test(a)], [`${O[1].name} ${S.by} Only <after> May`, true, true, false]);
    for (const s of ["Title 1", "Text 1.", "src/a1.ts:12", "Round 1."]) assert.ok(text(a).includes(s), s);
    for (const li of [b, c]) assert.deepEqual([(li.match(/data-do="pick"/g) || []).length, (li.match(/class="tag"/g) || []).length, / ans\b/.test(li)], [4, 1, false]);
    assert.ok(text(b).includes("Ask Sam first"), "what they said when they put it off"); assert.ok(text(c).includes("Why 4."));
    assert.match(html, /<a href="https:\/\/x\.test\/5">/); assert.match(says, S.fixed);
    assert.ok(!at.p.html().includes("Title 2") && !JSON.stringify(h.data()).includes("Title 2"), "what was decided against is not named");
    assert.deepEqual([at.p.html().match(/data-c="left">(\d+)/)[1], h.data().questions.length], ["7", 8], "what is asked counts as left to decide, and what was decided does not");
    assert.ok(night.files().includes("Title 2"), "and its own folder stays as it was");
  });

  it("an entry that asks for an issue stands with its answer and can be changed, and says that it is filed after the start; one that has its issue cannot", async t => {
    const h = start(t, root, lang); h.closed("night", [{ pick: 0, note: "Soon" }, { pick: 0, issue: "https://x.test/2" }, 3]); assert.match(h.ask(), /: 1 decided, 1 to ask, 1 with an issue$/);
    assert.deepEqual(h.left().map(e => [e.ask, e.given]), [["Title 1", { option: O[0].name, note: "Soon" }], ["Title 3", undefined]]); const at = await h.page(), [a, b] = h.left().map(e => at.n(e.id)), says = n => text(at.li(n)).includes(S.after);
    assert.deepEqual([at.now()[a - 1], /data-do="redo"/.test(at.li(a)), says(a), says(b)], [`${O[0].name} ${S.by} Soon`, true, true, false]); assert.match(part(at), /<a href="https:\/\/x\.test\/2">/);
    await at.press(a, "redo"); assert.deepEqual([says(a), (at.li(a).match(/data-do="pick"/g) || []).length], [false, 4], "while it is open"); await at.press(a, "pick", 1); assert.equal(says(a), false, "changed to a fix"); await at.press(b, "pick", 0); assert.equal(says(b), true, "what was put off, answered with an issue");
  });

  it("without a document, and with one another hub took, the page is as it is without this part, one that cannot be read is said, and two stand each under its own name", async t => {
    memoryMoves(t);
    const h = start(t, root, lang); h.ask(); const bare = h.data();
    h.closed("day", [1, null], { slug: "another" }); assert.match(h.ask(), /^open: [^\n]*$/); assert.deepEqual(h.data(), bare);
    assert.equal(part(await h.page()), "");
    const two = start(t, root, lang), one = two.closed("a", [1, null]), other = two.closed("b", [3]);
    assert.ok(two.ask().endsWith(`handed over: ${one.from}: 1 decided, 1 to ask, 0 with an issue\nhanded over: ${other.from}: 0 decided, 1 to ask, 0 with an issue`));
    const at = await two.page(), bands = part(at).split('<div class="lane-t gb">').slice(1); assert.deepEqual(bands.map(b => [/Feature [ab]/.exec(b)[0], b.split('<li class="tn-ask').length - 1]), [["Feature a", 2], ["Feature b", 1]]);
    const was = JSON.stringify(two.data()); const whole = fs.readFileSync(other.at("handover.json")); fs.writeFileSync(other.at("handover.json"), "{");
    assert.match(two.ask(), new RegExp(`^problem: handover\\.json of ${other.from} cannot be read: `)); assert.equal(JSON.stringify(two.data()), was); fs.writeFileSync(other.at("handover.json"), whole);
    assert.match(two.ask({ questions: [level(lang), ...JSON.parse(was).questions.filter(q => q.group === "left")] }), /^problem: what the last close handed over is written by this script alone/m);
  });

  it("an answer of the close that nobody touched or that was opened and left is sent as it was, a changed one as a new answer, and spec.md tells them apart", async t => {
    const h = start(t, root, lang), night = h.closed("night", [{ pick: 1, note: "Soon" }, 1, 1, 3, null]), before = night.files(); h.ask();
    const at = await h.page(), ids = h.left().map(e => e.id), n = ids.map(at.n);
    await at.press(n[1], "redo"); assert.equal(at.now()[n[1] - 1], "open");
    assert.ok(text(at.li(n[1])).includes(S.stay(O[1].name)), "it says what becomes of it"); await fold(at, n[1]); assert.equal(at.now()[n[1] - 1], `${O[1].name} ${S.by}`, "left without a press, it is what it was");
    await at.press(n[1], "redo"); at.type(n[1], "Typed and left"); await fold(at, n[3]); assert.deepEqual([at.now()[n[1] - 1], at.now()[n[3] - 1]], [`${O[1].name} ${S.by}`, "open"], "also when another one is opened");
    for (const [one, then] of [[1, 0], [0, 1]]) { await at.press(n[one], "redo"); await at.press(n[then], "redo"); assert.deepEqual([at.now()[n[one] - 1].startsWith(`${O[1].name} ${S.by}`), at.now()[n[then] - 1]], [true, "open"], "also when that one is of the close, before it or after it"); await fold(at, n[then]); }
    await at.press(n[2], "redo"); at.type(n[2], " Not now "); await at.press(n[2], "pick", 2); assert.ok(at.now()[n[2] - 1].startsWith(O[2].name) && at.now()[n[2] - 1].includes(S.was(O[1].name)), at.now()[n[2] - 1]);
    await at.press(n[2], "redo"); assert.ok(text(at.li(n[2])).includes(S.stay(O[2].name)), "it names the answer they chose last"); await fold(at, n[2]); assert.ok(at.now()[n[2] - 1].startsWith(O[2].name) && at.now()[n[2] - 1].endsWith("Not now"), "an answer they changed is not taken back to the one of the close");
    await at.press(n[3], "pick", 1); await at.press(n[4], "pick", 3);
    for (const x of h.data().questions) if (x.group !== "left") await at.press(at.n(x.id), "pick", x.id === "level" ? 1 : 0);
    await at.press(0, "end"); assert.ok(text(at.dlg.innerHTML).includes(S.stays(2))); await at.press(0, "send");
    assert.deepEqual(h.answer(), [{ id: ids[0], option: O[1].name, by: "close", text: "Soon" }, { id: ids[1], option: O[1].name, by: "close", text: "" }, { id: ids[2], option: O[2].name, by: "self", text: "Not now" }, { id: ids[3], option: O[1].name, by: "self", text: "" }, { id: ids[4], option: O[3].name, by: "self", text: "" }]);
    assert.equal(at.now()[n[0] - 1], `${O[1].name} ${S.by} Soon`, "after it was sent too");
    assert.match(h.run("startsteps.cjs", "--take"), /^settled: /); const [a, b, c, d, e] = h.data().questions.filter(x => x.group === "left");
    assert.deepEqual(h.lines(), [line(a, night.from, 1, `${S.answer} ${q(O[1].name)}. ${S.kept} ${S.words} "Soon"`), line(b, night.from, 2, `${S.answer} ${q(O[1].name)}. ${S.kept}`), line(c, night.from, 3, `${S.answer} ${q(O[2].name)}. ${S.self} ${S.swap(q(O[1].name))} ${S.words} "Not now"`),
      line(d, night.from, 4, `${S.answer} ${q(O[1].name)}. ${S.self}`), line(e, night.from, 5, `${S.answer} ${q(O[3].name)}. ${S.self} ${S.later} ${S.open}`, ", open")]);
    assert.equal(night.files(), before, "the closed hub's folder is as it was");
  });

  it("the words of the close stand beside the question, and only new words are sent as the developer's", async t => {
    const h = start(t, root, lang); h.closed("night", [{ pick: 1, note: "After May" }, { pick: 1, note: "After May" }, { pick: 1, note: "After May" }]); h.ask(); const at = await h.page(), ids = h.left().map(e => e.id), n = ids.map(at.n), field = i => at.li(i).match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)[1];
    for (const i of n) { await at.press(i, "redo"); assert.deepEqual([field(i), /<dd>After May/.test(at.li(i))], ["", true], "the field is empty, and a cell holds them"); if (i === n[1]) at.type(i, "In June"); await at.press(i, "pick", i === n[2] ? 1 : 2); }
    assert.equal(at.now()[n[2] - 1], `${O[1].name} ${S.by} After May`, "the same answer once more is that of the close");
    await finish(at, h); assert.deepEqual(h.answer(), [{ id: ids[0], option: O[2].name, by: "self", text: "" }, { id: ids[1], option: O[2].name, by: "self", text: "In June" }, { id: ids[2], option: O[1].name, by: "close", text: "After May" }]);
  });

  it("an answer of the close is opened and changed while the page is open in another tab, and each tab gives back only what was left there", async t => {
    const h = start(t, root, lang); h.closed("night", [1, 1]); h.ask(); const stored = {}, a = await h.page({ stored }), b = await open(h, { stored }), [x, y] = h.left().map(e => a.n(e.id)), other = async at => { at.p.tell("storage"); await at.idle(); await at.p.tick(); };
    await a.press(x, "redo"); await other(b); await other(a); assert.deepEqual([a.now()[x - 1], /data-do="pick"/.test(a.li(x))], ["open", true], "the other tab does not take it back");
    await b.press(y, "redo"); await other(a); await a.press(x, "pick", 2); await other(b); assert.deepEqual([b.now()[x - 1].startsWith(O[2].name), b.now()[y - 1]], [true, "open"]);
    await fold(b, y); await other(a); assert.equal(a.now()[y - 1], `${O[1].name} ${S.by}`);
    await a.press(y, "redo"); const late = await open(h, { stored }); assert.equal(late.now()[y - 1], `${O[1].name} ${S.by}`, "a page that opens anew shows it as it was");
  });

  it("once the hub runs the page shows each of them as it was settled, asks for nothing and takes nothing, however the start went on", async t => {
    for (const how of ["page", "chat"]) {
      const h = start(t, root, lang), stored = {}; h.closed("night", [{ pick: 1, note: "Soon" }, 1, 3]); h.closed("other", [1]); h.ask(); const at = await h.page({ stored }), ids = h.left().map(e => e.id), n = ids.map(at.n);
      await at.press(n[1], "redo"); at.type(n[1], "Half a word"); if (how === "page") { await at.press(n[1], "pick", 2); await at.press(n[2], "pick", 0); await finish(at, h); }
      else { await fold(at, n[1]); h.run("startsteps.cjs", "--chat"); h.note([{ id: ids[1], ask: "?", answer: O[2].name }, { id: ids[2], ask: "?", answer: O[0].name }]); assert.ok(h.lines().some(l => l.includes(`"${O[2].name}". ${S.chat}`)), "the chat changed what the close decided"); }
      h.run("startserve.cjs", "--stop"); fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {};\n"); const after = await open(h, { stored, of: { state: { lang }, live: {} } }), says = text(part(after)), is = n.map(i => after.now()[i - 1]);
      assert.deepEqual([is[0], is[3]], [`${O[1].name} ${S.by} Soon`, `${O[1].name} ${S.by}`], how); assert.ok(how === "chat" ? is[1] === `${O[1].name} ${S.by}` && !is[2] : is[1].startsWith(O[2].name) && is[1].endsWith("Half a word") && is[2].startsWith(O[0].name), `${how}: ${is}`);
      assert.ok(!/data-do=|<textarea/.test(part(after)) && !after.takes(), "it takes nothing"); assert.ok(says.includes("Feature night") && says.includes("Feature other")); assert.doesNotMatch(says, S.asks, "and no heading asks for an answer or a change");
      assert.equal((says.match(S.heard) || []).length, how === "chat" ? 2 : 0, `${how}: each hub's heading says that a change made in the chat is not here`); assert.ok(!text(after.p.html()).includes(S.unsent), "an answer of the close that was opened and folded is no choice of theirs");
    }
  });

  it("the heading of what was handed over asks only while the page waits for answers, and names the chat only after a start that was settled there", async t => {
    const made = () => { const h = start(t, root, lang); h.closed("night", [1, null]); h.ask(); return h; }, runs = h => { h.run("startserve.cjs", "--stop"); fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {};\n"); }, of = { state: { lang }, live: {} }, built = h => ({ ...h, run: () => "ok: start-page.html" });
    const is = (at, mode, asks, heard) => { const says = text(part(at)); assert.deepEqual([at.p.run("mode()"), S.asks.test(says), says.match(S.heard)?.length || 0], [mode, asks, heard]); };
    const h = made(), at = await h.page(), left = h.left()[1].id; is(at, "take", true, 0); await at.press(at.n(left), "pick", 0); await finish(at, h); is(at, "sent", false, 0); runs(h); is(await open(h, { of }), "sent", false, 0);
    const two = made(), early = await two.page(); two.ask({ questions: [level(lang), question("other", "made")] }); await until("the new questions", () => two.live()?.asked && two.live().asked !== early.p.run("asked")); const old = fs.readFileSync(two.at("start-page.html")); const now = await two.page(); await now.press(now.n(two.left()[1].id), "pick", 0); await finish(now, two); fs.writeFileSync(two.at("start-page.html"), old); runs(two); is(await open(built(two), { of }), "old", false, 0);
    const chat = made(); await chat.page(); chat.run("startsteps.cjs", "--chat"); runs(chat); is(await open(chat, { of }), "started", false, 1);
  });

  it("once the page takes no answer it promises no issue, since it may be taken back in the chat, and shows the link of each that was filed, however the start went on", async t => {
    for (const how of ["page", "chat"]) {
      const h = start(t, root, lang), night = h.closed("night", [0, 0, 3]); h.ask(); const at = await h.page(), [a, b, c] = h.left().map(e => e.id), n = [a, b, c].map(at.n), say = (id, k) => h.note([{ id, ask: "?", answer: O[k].name }]); assert.ok(text(at.li(n[0])).includes(S.after) && text(at.li(n[1])).includes(S.after));
      if (how === "page") { await at.press(n[2], "pick", 0); await finish(at, h); h.run("startsteps.cjs", "--take"); } else { h.run("startsteps.cjs", "--chat"); say(c, 0); } say(b, 2); assert.ok(h.lines().at(-1).includes(`"${O[2].name}". ${S.chat}`), "taken back in the chat");
      const look = async of => { const now = await open(h, { of }); return n.map(i => now.li(i)); }, no = async of => assert.ok((await look(of)).every(li => !text(li).includes(S.after) && !/data-do=/.test(li)), `${how}, ${of ? "the hub runs" : "before state.js"}`), runs = { state: { lang }, live: {} };
      h.run("startserve.cjs", "--stop"); await no(); fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {};\n"); await no(runs);
      const report = JSON.parse(fs.readFileSync(night.at("report.json"), "utf8")); for (const i of [0, 2]) report.followUps[i].issue = `https://x.test/${i}`; fs.writeFileSync(night.at("report.json"), JSON.stringify(report)); assert.deepEqual((await look(runs)).map(li => li.match(/<a href="(.*?)">/)?.[1]), ["https://x.test/0", undefined, "https://x.test/2"], how);
    }
  });

  it("words that were typed beside an answer of the close are there again after a look at another page", async t => {
    const h = start(t, root, lang), stored = {}; h.closed("night", [1]); h.ask(); const at = await h.page({ stored }), [n] = h.left().map(e => at.n(e.id)); await at.press(n, "redo"); at.type(n, "Half a word");
    const back = await open(h, { stored }); assert.equal(back.now()[n - 1], `${O[1].name} ${S.by}`); await back.press(n, "redo"); assert.match(back.li(n), /<textarea[^>]*>Half a word<\/textarea>/);
  });

  it("no press on several changes an answer of the close, for its part, for the page or while it is open", async t => {
    for (const how of [["group", 2], ["all"]]) for (const opened of [false, true]) {
      const h = start(t, root, lang); h.closed("night", [1, null, 3]); h.ask(); const at = await h.page(), [a] = h.left().map(e => at.n(e.id)), is = () => at.now().slice(a - 1, a + 2), kept = `${O[1].name} ${S.by}`;
      if (opened) await at.press(a, "redo");
      await at.press(0, ...how); assert.deepEqual([is()[0], is().slice(1).every(x => x.startsWith(O[0].name))], [opened ? "open" : kept, true]);
      if (opened) await fold(at, a);
      assert.equal(is()[0], kept); if (how[0] === "all") { await at.press(0, "back"); assert.deepEqual(is(), [kept, "", ""], "nor does the way back"); await at.press(0, ...how); }
      await finish(at, h); assert.deepEqual(h.answer().map(x => x.by), ["close", "bulk", "bulk"]);
    }
  });

  it("no text of a document is more than text, on the page and in spec.md", async t => {
    const h = start(t, root, lang), own = { title: NASTY, text: NASTY, when: NASTY, leave: NASTY, size: NASTY, evidence: NASTY, why: NASTY }; h.closed("night", [{ pick: 1, note: NASTY, ...own }, { pick: null, ...own }, { pick: 0, note: NASTY, issue: 'javascript:alert("1")', ...own }]); h.ask();
    const at = await h.page(), html = part(at); assert.ok(text(html).includes("<script>alert(1)</script>"));
    for (const bad of ["<b>bold", "<script>alert", 'data-do="send">x', 'href="https://evil', 'href="javascript', "<!-- x"]) assert.ok(!html.includes(bad), bad);
    await at.press(at.n(h.left()[1].id), "rec"); await finish(at, h); h.run("startsteps.cjs", "--take");
    assert.equal(h.lines().length, 2); assert.ok(h.lines().every(l => l.includes(JSON.stringify(NASTY).replaceAll("\u2028", "\\u2028")))); assert.ok(!/^- S99|level: high`\)\.? /m.test(fs.readFileSync(h.at("spec.md"), "utf8").replace(/"(?:[^"\\]|\\.)*"/g, '""')));
  });

  it("where the page does not open the chat asks the same, and spec.md gets the same lines", async t => {
    for (const written of [true, false]) {
      const h = start(t, root, lang), { from } = h.closed("night", [{ pick: 1, note: "Soon" }, 1, null, 3, null]); h.ask(); assert.equal(h.left().length, 5, "five entries stand as questions"); const [a, b, c, d, e] = h.left(); if (!written) fs.rmSync(h.at("start-page.json"));
      const says = h.run("startsteps.cjs", "--chat"); assert.match(says, /^chat: /);
      for (const [x, i] of [[c, 3], [d, 4], [e, 5]]) assert.ok(says.includes(`${x.id} (${from} ${i})`), "what was left open is asked"); for (const x of [a, b]) assert.ok(!says.includes(x.id), "and what was decided is not");
      assert.deepEqual(h.lines(), [line(a, from, 1, `${S.answer} ${q(O[1].name)}. ${S.kept} ${S.words} "Soon"`), line(b, from, 2, `${S.answer} ${q(O[1].name)}. ${S.kept}`)]); h.run("startsteps.cjs", "--chat"); assert.equal(h.lines().length, 2, "once");
      const now = h.note([{ id: b.id, ask: "?", answer: O[2].name }, { id: c.id, ask: "?", answer: O[1].name, words: "Small" }, { id: d.id, ask: "?", answer: O[3].name }, { id: e.id, ask: "?", skipped: true }]); for (const x of [c, d, e]) assert.ok(!now.includes(x.id), "none is asked again");
      assert.deepEqual(h.lines().slice(2), [line(b, from, 2, `${S.answer} ${q(O[2].name)}. ${S.chat} ${S.swap(q(O[1].name))}`), line(c, from, 3, `${S.answer} ${q(O[1].name)}. ${S.chat} ${S.words} "Small"`), line(d, from, 4, `${S.answer} ${q(O[3].name)}. ${S.chat} ${S.later} ${S.open}`, ", open"), line(e, from, 5, `${S.no} ${S.open}`, ", open")]);
      const later = h.closed("later", [1, 2, null]), took = h.run("startsteps.cjs", "--take"); assert.ok(took.startsWith("chat: ") && took.includes(`(${later.from} 3)`) && !took.includes(`(${later.from} 1)`), "a document that came after the chat began"); assert.ok(h.lines().at(-1).includes(`${S.kept} ${S.from(later.from, 1)}`)); const all = h.lines().length; h.run("startsteps.cjs", "--take"); assert.equal(h.lines().length, all, "once");
      h.note([{ id: a.id, ask: "?", answer: O[1].name }]); assert.equal(h.lines().at(-1), line(a, from, 1, `${S.answer} ${q(O[1].name)}. ${S.kept} ${S.words} "Soon"`), "the same answer in the chat is no new one");
      assert.match(h.note([{ id: "left-000000-n1", ask: "?", answer: "x" }]), /^problem: answer 1 \(left-000000-n1\): /);
    }
  });

  it("a start that was cut off finds all of it again in the files, and a document that is taken later is not lost", async t => {
    const h = start(t, root, lang), night = h.closed("night", [1, null]); h.ask(); const was = h.left(); assert.equal(was.length, 2, "two entries stand as questions"); fs.rmSync(h.at("start-page.json")); assert.match(h.run("startsteps.cjs"), /^write: /);
    const links = JSON.parse(fs.readFileSync(night.at("report.json"), "utf8")); h.ask(); assert.deepEqual(h.left(), was);
    links.followUps[0].issue = "https://x.test/1"; fs.writeFileSync(night.at("report.json"), JSON.stringify(links)); h.ask(); assert.deepEqual([h.left().length, h.data().handed[0].filed[0].url], [1, "https://x.test/1"], "a link that was written after the document");
    const at = await h.page(); await at.press(at.n(was[1].id), "pick", 1); await finish(at, h); assert.match(h.run("startsteps.cjs", "--take"), /^settled: /);
    const day = h.closed("day", [1, null]), asks = s => s.includes(`(${day.from} 2)`) && !s.includes(`(${day.from} 1)`); assert.ok(asks(h.note([{ id: "more", ask: "?", answer: "x" }])), "what it decided is asked by no step"); const says = h.run("startsteps.cjs", "--take"); assert.match(says, /^chat: /); assert.ok(asks(says)); assert.ok(h.lines().at(-1).includes(S.kept) && h.lines().at(-1).includes(day.from));
    h.run("startsteps.cjs", "--ask", h.at("own.json"), h.at("facts.json"), "claude"); assert.equal(h.lines().length, 2);
  });
}

// A gh of the test, which keeps what was filed in gh.json. how.json says what goes wrong at the n-th `issue create`: "fails" files nothing, "cut" ends the script that asked before it files, "lost" files it and then ends that script, and `list` lets the search fail.
const GH = `#!/usr/bin/env node
const fs = require("fs"), at = n => require("path").join(__dirname, n), a = process.argv.slice(2), read = (n, none) => { try { return JSON.parse(fs.readFileSync(at(n), "utf8")); } catch { return none; } }, all = read("gh.json", { calls: [], issues: [] }), how = read("how.json", {}), of = k => a[a.indexOf(k) + 1];
all.calls.push({ a, token: process.env.GH_TOKEN || "" }); const keep = () => fs.writeFileSync(at("gh.json"), JSON.stringify(all)), no = why => { keep(); console.error(why); process.exit(1); }, end = () => { keep(); process.kill(process.ppid, "SIGKILL"); process.exit(1); };
if (a[0] === "auth") { keep(); console.log("token-of-" + of("--user")); }
else if (a[1] === "list") { if (how.list) no("no network"); keep(); console.log(JSON.stringify(all.issues.filter(i => i.repo === of("--repo")).map(({ url, body }) => ({ url, body })))); }
else { const n = all.calls.filter(c => c.a[1] === "create").length, what = how[n], body = fs.readFileSync(of("--body-file") === "-" ? 0 : of("--body-file"), "utf8"); if (what === "fails") no("HTTP 403: no right"); if (what === "cut") end(); const url = "https://x.test/" + of("--repo") + "/issues/" + (all.issues.length + 1); all.issues.push({ url, repo: of("--repo"), title: of("--title"), body }); if (what === "lost") end(); keep(); console.log(url); }
`, WHOLE = { lead: "Done.", care: [], settled: [], alone: [], noCi: [], specChanges: [], offBaseline: [], kept: [], checks: [], stalls: [], span: { began: "", merged: "" } }, ISSUE = { pick: 0, of: [], undo: false };
function filing(t, root, picks, more, lang = "en") {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "start-gh-")), at = n => path.join(bin, n); atEnd(t, () => fs.rmSync(bin, { recursive: true, force: true })); fs.writeFileSync(at("gh"), GH, { mode: 0o755 });
  const h = start(t, root, lang, {}, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, GH_TOKEN: "" }), night = h.closed("night", picks.map(p => p !== null && typeof p === "object" ? { ...ISSUE, ...p } : { ...ISSUE, pick: p }), { ...WHOLE, ...more });
  const named = says => [...says.matchAll(/^file: (left-[a-z0-9-]+): /gm)].map(m => m[1]), gh = () => { try { return JSON.parse(fs.readFileSync(at("gh.json"), "utf8")); } catch { return { calls: [], issues: [] }; } }, links = () => JSON.parse(fs.readFileSync(night.at("report.json"), "utf8")).followUps.map(f => f.issue);
  const file = (ids = named(h.run("startsteps.cjs")), texts = {}) => { fs.writeFileSync(h.at("texts.json"), JSON.stringify(ids.map(id => ({ id, title: `Issue ${id.match(/\d+$/)?.[0]}`, body: "What is wrong.", ...texts })))); return h.run("startsteps.cjs", "--file", h.at("texts.json")); };
  const sent = async (press = async () => {}) => { const at = await h.page(); await press(at, h.left().map(e => at.n(e.id))); await finish(at, h); return h.run("startsteps.cjs", "--take"); };
  const asks = n => { h.ask(); assert.equal(h.left().length, n, "each entry without an issue stands as a question"); };
  const alone = (texts, dir = night.at("")) => { fs.writeFileSync(h.at("alone.json"), JSON.stringify(texts)); const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts/fileissues.cjs"), dir, h.at("alone.json")], { encoding: "utf8", env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, GH_TOKEN: "" } }); return [r.status, r.stdout.trim()]; };
  return { ...h, asks, alone, night, named, gh, links, file, sent, how: v => fs.writeFileSync(at("how.json"), JSON.stringify(v)), ns: says => named(says).map(id => Number(id.match(/\d+$/)[0])), filed: () => gh().issues.map(i => i.title).sort() };
}
const MARK = n => `<!-- hand-over 3fa2b1c4, follow-up ${n} -->`;

for (const { name, root } of copies(NAME)) {
  const it = (title, fn) => test(`${name}: ${title}`, fn), q = JSON.stringify, FILE = OPTIONS.en[0].name;

  for (const lang of ["en", "ko"]) it(`${lang}: once the page was submitted the steps name each entry that asks for an issue now, and no other, for every session that builds the hub`, async t => {
    const h = filing(t, root, [0, { pick: 0, note: "Soon" }, 0, 1, 3, { pick: 0, issue: "https://x.test/9" }, null, 0], {}, lang); h.asks(7); assert.deepEqual(h.ns(h.run("startsteps.cjs")), [], "the questions are written");
    const says = await h.sent(async (at, [, , c, d, e, f, g]) => { assert.match(h.run("startsteps.cjs"), /^waits: [^\n]*$/, "a page that waits was not submitted"); assert.match(h.run("startsteps.cjs", "--take"), /^waits: [^\n]*$/);
      await at.press(c, "redo"); await at.press(c, "pick", 1); await at.press(d, "redo"); await at.press(d, "pick", 0); await at.press(e, "pick", 0); await at.press(f, "pick", 3); await at.press(g, "redo"); await at.press(g, "pick", 2); });
    assert.match(says, /^settled: /); assert.deepEqual(h.ns(says), [1, 2, 4, 5]); assert.ok(says.includes(`: "Title 2" (follow-up 2 of "${h.night.from}"), their words: "Soon"`), says);
    assert.deepEqual(h.lines().map(l => l.match(/(?:Answer|답): "(.*?)"/)[1]), [0, 0, 1, 0, 0, 3, 2].map(i => OPTIONS[lang][i].name), "what spec.md holds of each, without the one that has its issue");
    for (const [file, all] of [["ready.md", []], ["taken.md", [1, 2, 4, 5]], ["state.js", [1, 2, 4, 5]]]) { fs.writeFileSync(h.at(file), ""); assert.deepEqual(h.ns(h.run("startsteps.cjs")), all, file); fs.rmSync(h.at(file)); }
  });

  it("an issue the developer chose in the chat before the page is not named while the page is open or waits, and is once it was submitted", async t => {
    const h = filing(t, root, [3, 0]); h.asks(2); const [a] = h.left().map(e => e.id); h.note([{ id: a, ask: "?", answer: FILE }]); h.asks(1); assert.match(h.lines()[0], /Answer: "File it as an issue"/);
    const none = state => { assert.match(h.run("startsteps.cjs"), new RegExp(`^${state}: [^\\n]*$`)); assert.match(h.file([a]), new RegExp(`^problem: ${a} asks for no issue`)); assert.deepEqual(h.gh(), { calls: [], issues: [] }); };
    none("open"); assert.deepEqual(h.ns(await h.sent(async () => none("waits"))), [1, 2]);
  });

  it("the chat names the same once the developer answered there, also where no page was ever written, and nothing before", async t => {
    for (const written of [true, false]) {
      const h = filing(t, root, [0, 0, 1, 3, { pick: 0, note: "Soon" }]); h.asks(5); const [, b, c, d] = h.left().map(e => e.id); if (!written) fs.rmSync(h.at("start-page.json"));
      assert.deepEqual(h.ns(h.run("startsteps.cjs", "--chat")), [], "it was not confirmed"); const said = (id, answer, more) => ({ id, ask: "?", answer, ...more });
      assert.deepEqual(h.ns(h.note([said(b, OPTIONS.en[2].name), said(c, FILE), said(d, FILE), said("built", "That built"), said("default", "This default"), said("worker-agent", "Claude Code", { value: "claude" })])), [], "the level is still open");
      assert.deepEqual(h.ns(h.note([said("level", "Low", { value: "low" }), said("defaults", "Start", { shown: [{ name: "Language", text: "English" }] })])), [1, 3, 4, 5]);
      if (written) { assert.match(h.run("pages.cjs", "start-page"), /^ok: /); const says = h.file(), page = fs.readFileSync(h.at("start-page.html"), "utf8"); assert.ok(h.links().filter(Boolean).length === 4 && h.links().every(url => page.includes(url)), "the start page that is there shows the links"); assert.doesNotMatch(says, /^not shown:/m); }
    }
  });

  it("an answer that changes after the start is written down too, for an issue that is not filed yet and for nothing else", async t => {
    const h = filing(t, root, [0, 0, 1]); h.asks(3); const [a, b, c] = h.left().map(e => e.id); await h.sent(); const change = id => h.note([{ id, ask: "?", answer: OPTIONS.en[2].name }]);
    fs.writeFileSync(h.at("taken.md"), ""); assert.deepEqual(h.ns(change(a)), [2]); assert.equal(h.lines().length, 4); change(c); h.note([{ id: "more", ask: "?", answer: "x" }]); assert.equal(h.lines().length, 4, "the start is over for all else");
    fs.writeFileSync(h.at("state.js"), ""); assert.deepEqual(h.ns(change(b)), []); fs.rmSync(h.at("state.js")); fs.writeFileSync(h.at("ready.md"), ""); h.note([{ id: c, ask: "?", answer: FILE }]); assert.equal(h.lines().length, 5, "and for a session that handed over");
  });

  it("each is filed once with its line, and its link stands in the report and the page of the closed hub and on the start page", async t => {
    const h = filing(t, root, [0, 1, 0]); h.asks(3); const id = h.left()[0].id; await h.sent(); const says = h.file(), [one, two] = h.gh().issues; assert.equal(h.gh().issues.length, 2, "two are filed");
    assert.equal(says.replace(/^(settled): .*/m, "$1"), `filed: ${id}: ${one.url}\nfiled: ${id.replace(/1$/, "3")}: ${two.url}\nsettled`); assert.deepEqual([one.title, one.body, one.repo, two.title], ["Issue 1", `What is wrong.\n\n${MARK(1)}\n`, "acme/app", "Issue 3"]);
    assert.deepEqual(h.links(), [one.url, "", two.url]); for (const f of ["report.md", "closing.html"]) assert.ok([one, two].every(i => fs.readFileSync(h.night.at(f), "utf8").includes(i.url)), f);
    assert.ok([one, two].every(i => fs.readFileSync(h.at("start-page.html"), "utf8").includes(i.url)), "the start page is built again"); assert.match(h.file([id]), /^problem: .*asks for no issue/); assert.equal(h.gh().issues.length, 2);
    const at = await open(h), li = at.li(at.n ? at.n(id) : h.data().questions.findIndex(x => x.id === id) + 1); assert.ok(li.includes(`<a href="${one.url}">`), "opened again"); assert.ok(!text(li).includes(SAYS.en.after) && !li.includes('data-do="redo"'));
  });

  it("a page that is open shows each link once the issue is filed, without being loaded again, while its server runs, once it ended and after an answer in the chat, keeps its place and what was typed, and draws nothing where nothing changed", async t => {
    for (const how of ["runs", "ended", "chat"]) {
      const h = filing(t, root, [0, 1, 0, { pick: 0, issue: "https://x.test/old" }]); h.asks(3); const at = await h.page(), ids = h.left().map(e => e.id), n = ids.map(at.n), shown = () => n.map(i => at.li(i).match(/<p class="filed">[^<]*<a href="(.*?)">/)?.[1]);
      assert.equal(h.live().links, undefined, "no link is written while the page takes answers");
      if (how === "chat") { h.run("startsteps.cjs", "--chat"); h.note([...h.questions().filter(x => !ids.includes(x.id)).map(x => ({ id: x.id, ask: "?", answer: x.options?.[0].name || "Start", ...(x.id === "level" ? { value: "low" } : x.id === "worker-agent" ? { value: "claude" } : x.id === "worker-count" ? { value: "auto" } : x.id === "defaults" ? { shown: [{ name: "a", text: "b" }] } : {}) }))]); } else { await finish(at, h); h.run("startsteps.cjs", "--take"); }
      if (how === "ended") h.run("startserve.cjs", "--stop"); await at.p.tick();
      // Once the hub runs they type into the open work plan, under what was handed over.
      if (how !== "runs") { at.p.set({ state: { autonomy: "low", decisions: [{ id: "PLAN", status: "open", text: "Start?", options: ["Go", "Change"], recommend: "Go", items: ["N1"] }] }, live: {} }); await at.p.tick(); }
      const app = tree(at, 0), field = how === "runs" ? app.querySelectorAll(".sec").at(-1) : app.querySelector("[data-plan]"), top = () => field.getBoundingClientRect().top; at.p.ctx.scrollY = top() - 200; at.p.ctx.document.activeElement = field; field.value = "Half a sent"; if (how !== "runs") for (const l of at.p.listeners.filter(l => l.type === "input")) l.fn({ target: field });
      at.p.run("var drawn = 0; { const draw = PAGE.draw; PAGE.draw = () => { drawn++; return draw(); }; }");
      const written = async () => { for (const _ of [1, 2]) { const last = h.live().at; if (how === "runs") await until("the server to write again", () => h.live().at > last); } }, still = async what => { const was = at.p.run("drawn"); await written(); await at.p.tick(); await at.p.tick(); assert.equal(at.p.run("drawn"), was, `${how}: ${what}`); };
      await still("before"); assert.deepEqual(shown(), [undefined, undefined, undefined]); const before = h.live(), stood = at.p.ctx.scrollY; h.file(); const [one, two] = h.gh().issues.map(i => i.url); assert.ok(one && two, how);
      await written(); await at.p.tick(); assert.deepEqual([shown(), at.p.run("drawn")], [[one, undefined, two], 1], `${how}: both at once, and what asks for no issue has none`);
      assert.deepEqual([app.contains(field), field.value, top(), app.all.indexOf(field) * 20 - 200 > stood], [true, "Half a sent", 200, true], `${how}: the field is the one they type in, with its words, and stands where it stood in the window, though the page over it got longer`); await still("after");
      const { at: _, links, ...now } = h.live(), { at: __, links: ___, ...was } = before; assert.deepEqual(now, was, "nothing else of start-page.js is other than it was");
    }
  });

  it("a start that is cut before the first, between two, or after one was filed and before its link was written files each once, also when another session goes on", async t => {
    for (const [how, filed, linked] of [[{ 1: "cut" }, 0, 0], [{ 2: "cut" }, 1, 1], [{ 2: "lost" }, 2, 1]]) {
      const h = filing(t, root, [0, 0, 0]); h.asks(3); await h.sent(); h.how(how); h.file(); assert.deepEqual([h.gh().issues.length, h.links().filter(Boolean).length], [filed, linked], q(how)); h.how({}); fs.writeFileSync(h.at("taken.md"), "");
      const left = h.ns(h.run("startsteps.cjs")); assert.ok(left.includes(3) && left.includes(2), "what is left is named from the files"); h.file(); assert.deepEqual([h.filed(), h.links(), h.ns(h.run("startsteps.cjs"))], [["Issue 1", "Issue 2", "Issue 3"], h.gh().issues.map(i => i.url), []], q(how));
      for (const url of h.links()) assert.ok(fs.readFileSync(h.night.at("report.md"), "utf8").includes(url), "the report shows a link that was written before the cut");
    }
  });

  it("a start that is cut after the last link names it until the closed hub's report shows it, and files none for it", async t => {
    const h = filing(t, root, [0]); h.asks(1); await h.sent(); h.file(); const [url] = h.links();
    for (const old of [["report.md", "closing.html"], ["report.md"], ["closing.html"]]) {
      for (const n of old) fs.writeFileSync(h.night.at(n), "old"); const says = h.run("startsteps.cjs"); assert.deepEqual(h.ns(says), [1], q(old)); assert.ok(says.includes(`, filed as ${url}, which the report there does not show`));
      assert.deepEqual([h.ns(h.file([])), h.filed()], [[], ["Issue 1"]]); for (const n of old) assert.ok(fs.readFileSync(h.night.at(n), "utf8").includes(url), n);
    }
  });

  it("one that gh refuses is said and named again, the others are filed, and a search that fails files none", async t => {
    const h = filing(t, root, [0, 0, 0]); h.asks(3); const two = h.left()[1].id; await h.sent(); h.how({ list: true }); const none = h.file(); assert.equal((none.match(/^failed: .*no network/gm) || []).length, 3); assert.deepEqual([h.gh().issues.length, h.links()], [0, ["", "", ""]]);
    h.how({ 2: "fails" }); const says = h.file(); assert.match(says, new RegExp(`^failed: ${two}: .*no right`, "m")); assert.match(says, /^settled: /m, "the start goes on"); assert.deepEqual([h.filed(), h.links()[1], h.ns(says)], [["Issue 1", "Issue 3"], "", [2]]);
    fs.rmSync(h.at("start-page.html")); fs.mkdirSync(h.at("start-page.html")); h.how({}); const last = h.file(); assert.match(last, /^not shown: the start page: ./m); assert.deepEqual(h.ns(last), []); assert.deepEqual([h.filed(), h.links().every(Boolean)], [["Issue 1", "Issue 2", "Issue 3"], true]);
  });

  it("nothing is filed for a page that was not submitted, for an entry that was changed away, or for a text that lacks something", async t => {
    const h = filing(t, root, [0, 0]); h.asks(2); const [a, b] = h.left().map(e => e.id); assert.match(h.file([a]), new RegExp(`^problem: ${a} asks for no issue`)); await h.sent(async (at, [x]) => { await at.press(x, "redo"); await at.press(x, "pick", 2); });
    for (const [ids, more] of [[[a, b]], [[b, b]], [[b], { title: " " }], [[b], { body: 1 }], [["level"]]]) assert.match(h.file(ids, more), /^problem: /, q([ids, more])); assert.deepEqual(h.gh(), { calls: [], issues: [] });
  });

  it("an issue goes into the repo of its item, as the account of the closed hub", async t => {
    const lanes = [{ items: [{ id: "N1", title: "x", status: "merged", repo: "acme/web" }] }], h = filing(t, root, [{ of: ["N1 r1.1"] }, 0], { records: { "N1 r1.1": { item: "N1", place: "src/a.ts:1" } }, state: { ghUser: "sam", lanes } }); h.asks(2); await h.sent(); h.file();
    assert.deepEqual(h.gh().issues.map(i => i.repo), ["acme/web", "acme/app"]); assert.ok(h.gh().calls.every(c => c.a[0] === "auth" ? c.a.includes("sam") : c.token === "token-of-sam")); assert.ok(!JSON.stringify(h.night.files()).includes("token-of"));
  });

  it("a document whose mark names no id, or a report that cannot be read, files nothing and says why", async t => {
    const h = filing(t, root, [0]); h.asks(1); await h.sent(); const at = h.night.at("handover.taken"), was = fs.readFileSync(at, "utf8"), id = h.left()[0].id; fs.writeFileSync(at, was.replace("3fa2b1c4", "")); assert.match(h.file([id]), /^failed: .*names no id/m); fs.writeFileSync(at, was);
    assert.equal(h.gh().issues.length, 0); h.file(); assert.equal(h.gh().issues.length, 1);
  });

  it("where no hub is built the script files what it is given by its number, once, and nothing when a text does not fit", async t => {
    const h = filing(t, root, [0, 0]), text = (n, more) => ({ n, title: `Issue ${n}`, body: "What is wrong.", ...more });
    for (const bad of [[], {}, [text(1), text(1)], [text("1")], [text(1, { title: "" })], [text(1), text(2, { body: "" })]]) { const [code, says] = h.alone(bad); assert.deepEqual([code, says.slice(0, 13)], [2, "cannot file: "], q(bad)); } assert.deepEqual(h.gh(), { calls: [], issues: [] });
    h.how({ 1: "lost" }); h.alone([text(1)]); h.how({ 2: "fails" }); const [one] = h.gh().issues; assert.deepEqual(h.alone([text(1), text(2)]), [1, `found: 1: ${one.url}\nfailed: 2: HTTP 403: no right`]); h.how({}); assert.deepEqual(h.alone([text(1), text(2), text(7)]), [1, `found: 1: ${one.url}\nfiled: 2: ${h.gh().issues[1].url}\nfailed: 7: the document or the report there holds no such follow-up`]);
    assert.deepEqual([h.links(), h.alone([text(2)])[0], h.filed()], [h.gh().issues.map(i => i.url), 0, ["Issue 1", "Issue 2"]]); assert.match(h.alone([text(1)], h.night.at("none"))[1], /^cannot file: handover\.json cannot be read/);
  });

  it("no text of an issue reaches a shell", async t => {
    const h = filing(t, root, [0]); h.asks(1); await h.sent(); const made = h.at("made"), body = `It's "x" \`touch ${made}\` $(touch ${made})\n--title y\n; touch ${made}`; h.file(undefined, { title: `-t "a" \`touch ${made}\` $(touch ${made})\nb`, body });
    assert.deepEqual(h.gh().issues.map(i => [i.title, i.body]), [[`-t "a" \`touch ${made}\` $(touch ${made}) b`, `${body}\n\n${MARK(1)}\n`]]); assert.ok(!fs.existsSync(made));
  });
}

for (const { name, root } of copies(NAME)) {
  test(`${name}: the server takes the answer of the close only as it stands there, and no press on several for it`, async t => {
    const h = start(t, root, "en"); h.closed("night", [{ pick: 1, note: "Soon" }, null]); h.ask(); assert.equal(h.left().length, 2, "two entries stand as questions"); await h.page(); const { port, token, asked } = h.live(), [a, b] = h.left();
    const send = async more => { const answers = h.data().questions.map(x => more[x.id] ? { id: x.id, text: "", ...more[x.id] } : { id: x.id, option: x.recommend, by: "self", text: "" }), r = await wholeFetch(`http://127.0.0.1:${port}/answer`, { method: "POST", headers: { origin: "null" }, body: JSON.stringify({ token, asked, answers }) }); return [r.status, (await r.json()).why]; }, kept = { option: "Fix it right away", by: "close" };
    for (const [more, why] of [[{ [a.id]: { ...kept, option: "Do not do it" } }, "option"], [{ [a.id]: { ...kept, text: "Mine" } }, "words"], [{ [a.id]: { option: "File it as an issue", by: "bulk" } }, "bulk"], [{ [a.id]: kept, [b.id]: kept }, "option"], [{ [a.id]: kept, built: { option: "That built", by: "close" } }, "option"], [{ [a.id]: { open: true } }, "option"]]) assert.deepEqual(await send(more), [409, why], why);
    assert.deepEqual([h.saved(), await send({ [a.id]: kept, [b.id]: { open: true } })], [[], [201, undefined]]);
  });

  test(`${name}: the steps say when it goes onto the page, and what stays in the chat`, () => {
    const page = read(root, "references/start-page.md"), part = page.split("\n## What the last close handed over\n")[1]?.split("\n## ")[0] || "", take = read(root, "references/handover.md").split("\n## Taking over from a closed hub\n")[1].split("\n## ")[0];
    for (const w of [/no question for it, and no line of it in `spec\.md`/, /`handed over:`/, /folder.*that slug/, /is no yes/, /at High too/, /right before you build/i, /files? no issue.*"File the issues"/i]) assert.match(part, w);
    for (const w of [/file no issue before the developer submitted it/i, /`start-page\.md`/, /where the page does not open/i]) assert.match(take, w);
    const file = page.split("\n## File the issues\n")[1]?.split("\n## ")[0] || "", start = read(root, "references/start.md"), close = read(root, "references/cleanup.md").split("\n## Closing the hub\n")[1].split("\n1. ")[0];
    for (const w of [/the session that builds the hub/i, /hands it over files none/i, /`file:`/, /--file <hub>\/start-page\.issues\.json/, /something else than an issue.*ask/, /holds up nothing/, /neither the slug nor a path/]) assert.match(file, w);
    assert.ok(start.indexOf('"File the issues"') > start.indexOf("\n4. **Plan items**") && start.indexOf('"File the issues"') < start.indexOf("\n5. **Build the folder.**"), "between the plan and the folder"); assert.match(close, /"File the issues"/); assert.match(page.split("\n## After the start\n")[1].split("\n## ")[0], /"File the issues"/);
  });
}

test("Stable has none of it before a promotion", () => assert.equal(fs.existsSync(path.join(ROOT, "skills/hub/scripts/startleft.cjs")), stableHas(NAME)));
