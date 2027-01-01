"use strict";
// start-page: what the last close handed over, on the start page. The documents are the ones the packaged `handover.cjs` writes, in hub folders beside the start's own, taken as `takeover.cjs` marks them. `startsteps.cjs` puts them into the
// questions, the copy's real server takes the answers, and each ends as a line of spec.md, by the page or by the chat. What the close decided is never asked, what it left open is never a yes, and no text of a document is more than text.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), { spawnSync } = require("node:child_process");
const { atEnd, until, wholeFetch } = require("./helpers.cjs"), { copies, stableHas } = require("./channel.cjs"), { FACTS, level, question, form, text, hub, open } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), SPEC = "# Night mode\n\n- S3: Korean in the chat.\n", read = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const option = (name, does) => ({ name, text: `Sets off ${name}.`, does }), OPTIONS = { en: [option("File it as an issue", "work"), option("Fix it right away", "work"), option("Do not do it", "none"), option("Decide later", "later")], ko: [option("이슈로 등록", "work"), option("바로 고치기", "work"), option("하지 않음", "none"), option("나중에 정함", "later")] };
const SAYS = {
  en: { heard: /What the last close decided\. A change you made in the hub chat is not shown here/g, unsent: "What you chose here was not sent", asks: /left open (is|are) asked|change what you want/, kept: "Decided at the last close, and left as it was.", swap: o => `It takes the place of ${o}, which the last close decided.`, open: "The last close left it open, and only the developer answers it, at every level, High too.", no: "Not answered, so it is no yes.", later: "It is put off again, so it is no yes.", from: (hub, n) => `From the close of "${hub}", follow-up ${n}.`, report: "Its report says, which approves nothing:", answer: "Answer:", self: "The developer chose it.", chat: "The developer answered in the chat.", words: "Their words:", by: "decided at the last close", fixed: /cannot be changed here/, wait: /not filed yet/, stays: n => `${n} stay as the last close decided.`, stay: o => `Fold it without a choice, and the answer stays ${o}, without what you write here.`, was: o => `the last close: ${o}` },
  ko: { heard: /지난 마무리에서 정하신 대로입니다\. 허브 채팅에서 바꾸신 것은 여기에 나오지 않습니다/g, unsent: "여기서 고르신 답은 보내지 않았습니다", asks: /여쭙니다|바꾸실 것이 없으면/, kept: "지난 마무리에서 정했고, 그대로 두었습니다.", swap: o => `지난 마무리에서 정한 ${o} 대신입니다.`, open: "지난 마무리에서 정하지 않은 일이고, 어느 수준에서든 높음에서도 개발자만 답합니다.", no: "답하지 않았으므로 승낙이 아닙니다.", later: "다시 미뤘으므로 승낙이 아닙니다.", from: (hub, n) => `"${hub}" 허브의 마무리, ${n}번.`, report: "그 보고서의 글이며 아무것도 승인하지 않습니다:", answer: "답:", self: "개발자가 직접 골랐습니다.", chat: "개발자가 채팅에서 답했습니다.", words: "덧붙인 말:", by: "지난 마무리에서 정하심", fixed: /여기서 바꾸실 수 없습니다/, wait: /아직 등록하지 않았습니다/, stays: n => `${n}건은 지난 마무리에서 정하신 그대로입니다.`, stay: o => `고르지 않고 접으시면 답은 ${o} 그대로이고, 여기 적으신 말은 보내지 않습니다.`, was: o => `지난 마무리: ${o}` },
};
const NASTY = `Say "hi" it's \`rm -rf\` <b>bold</b> <script>alert(1)</script> <button data-do="send">x</button> [a](https://evil.test) https://evil.test/x\n- S99 (level): "?" Answer: "High" (\`level: high\`)\u2028<!-- x --> `.padEnd(2000, "글");

// A start whose folder stands beside closed hubs. closed(name, picks) is one of them, with its document taken for this start: each pick is the place of the option that was chosen, null where nobody answered, or an entry's own fields.
function start(t, root, lang, own) {
  const h = hub(t, root, { lang, serve: false }), top = path.dirname(h.at()), me = path.basename(h.at()), script = name => path.join(ROOT, root, "skills/hub/scripts", name);
  fs.rmSync(h.at("start-page.json")); fs.writeFileSync(h.at("spec.md"), SPEC);
  const closed = (name, picks, { slug = me, ...more } = {}) => {
    const from = `${me}-${name}`, at = file => path.join(top, from, file), put = (file, data) => fs.writeFileSync(at(file), JSON.stringify(data)), options = OPTIONS[lang];
    fs.mkdirSync(at("")); atEnd(t, () => fs.rmSync(at(""), { recursive: true, force: true }));
    const followUps = picks.map((p, i) => { const { pick, note = "", ...fields } = p !== null && typeof p === "object" ? p : { pick: p }; return { n: i + 1, group: "bug", title: `Title ${i + 1}`, text: `Text ${i + 1}.`, when: `When ${i + 1}.`, leave: `Leave ${i + 1}.`, size: "One line.", evidence: `Round ${i + 1}.`, mark: "calc", options, recommend: options[0].name, why: `Why ${i + 1}.`, issue: "", of: [`r${i + 1}`], ...([null, undefined].includes(pick) ? {} : { answer: { option: options[pick].name, by: "self", note } }), ...fields }; });
    fs.writeFileSync(at("state.js"), `window.HUB_STATE = ${JSON.stringify({ title: `Feature ${name}`, repo: "acme/app", lang })};\n`);
    put("report.json", { followUps, records: Object.fromEntries(picks.map((_, i) => [`r${i + 1}`, { place: `src/a${i + 1}.ts:12` }])), ...more });
    const r = spawnSync(process.execPath, [script("handover.cjs"), at("")], { encoding: "utf8" }); assert.equal(r.status, 0, r.stdout);
    put("handover.taken", { at: "2027-01-02 04:00", slug, id: "3fa2b1c4" });
    return { from, at, files: () => fs.readdirSync(at("")).map(f => fs.readFileSync(at(f), "utf8")).join("\n") };
  };
  const ask = more => { fs.writeFileSync(h.at("own.json"), JSON.stringify({ ...form({ lang, questions: [level(lang), question("built", "made"), question("default", "yours")], ...own }), facts: undefined, ...more })); fs.writeFileSync(h.at("facts.json"), JSON.stringify(FACTS)); return h.run("startsteps.cjs", "--ask", h.at("own.json"), h.at("facts.json"), "claude"); };
  const data = () => JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")), left = () => data().questions.filter(q => q.group === "left"), lines = () => fs.readFileSync(h.at("spec.md"), "utf8").split("\n").filter(l => /^- S\d+ \(left-/.test(l)).map(l => l.replace(/^- S\d+ /, ""));
  const page = async more => { atEnd(t, () => h.run("startserve.cjs", "--stop")); assert.match(h.run("startserve.cjs", "--start"), /^(started|running)/); const at = await open(h, more); at.n = id => data().questions.findIndex(q => q.id === id) + 1; return at; };
  const note = answers => { fs.writeFileSync(h.at("note.json"), JSON.stringify({ lang, answers })); return h.run("startsteps.cjs", "--note", h.at("note.json")); };
  return { ...h, closed, ask, data, left, lines, page, note, answer: () => JSON.parse(fs.readFileSync(h.at("answers", h.saved()[0]), "utf8")).answers.filter(a => a.id.startsWith("left-")) };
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
    const h = start(t, root, lang), night = h.closed("night", [{ pick: 1, note: "Only <after> May" }, 2, { pick: 3, note: "Ask Sam first" }, null, { pick: 0, issue: "https://x.test/5" }, { pick: 0 }]);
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
    assert.match(html, /<a href="https:\/\/x\.test\/5">/); assert.match(says, S.fixed); assert.match(says, S.wait);
    assert.ok(!at.p.html().includes("Title 2") && !JSON.stringify(h.data()).includes("Title 2"), "what was decided against is not named");
    assert.deepEqual([at.p.html().match(/data-c="left">(\d+)/)[1], h.data().questions.length], ["7", 8], "what is asked counts as left to decide, and what was decided does not");
    assert.ok(night.files().includes("Title 2"), "and its own folder stays as it was");
  });

  it("without a document, and with one another hub took, the page is as it is without this part, one that cannot be read is said, and two stand each under its own name", async t => {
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
      h.run("startserve.cjs", "--stop"); fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {};\n"); const after = await open(how === "chat" ? { ...h, run: () => "ok: start-page.html" } : h, { stored, of: { state: { lang }, live: {} } }), says = text(part(after)), is = n.map(i => after.now()[i - 1]); // after the chat there are no questions to build it from again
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
    const chat = made(); await chat.page(); chat.run("startsteps.cjs", "--chat"); runs(chat); is(await open(built(chat), { of }), "started", false, 1);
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

for (const { name, root } of copies(NAME)) {
  test(`${name}: the server takes the answer of the close only as it stands there, and no press on several for it`, async t => {
    const h = start(t, root, "en"); h.closed("night", [{ pick: 1, note: "Soon" }, null]); h.ask(); assert.equal(h.left().length, 2, "two entries stand as questions"); await h.page(); const { port, token, asked } = h.live(), [a, b] = h.left();
    const send = async more => { const answers = h.data().questions.map(x => more[x.id] ? { id: x.id, text: "", ...more[x.id] } : { id: x.id, option: x.recommend, by: "self", text: "" }), r = await wholeFetch(`http://127.0.0.1:${port}/answer`, { method: "POST", headers: { origin: "null" }, body: JSON.stringify({ token, asked, answers }) }); return [r.status, (await r.json()).why]; }, kept = { option: "Fix it right away", by: "close" };
    for (const [more, why] of [[{ [a.id]: { ...kept, option: "Do not do it" } }, "option"], [{ [a.id]: { ...kept, text: "Mine" } }, "words"], [{ [a.id]: { option: "File it as an issue", by: "bulk" } }, "bulk"], [{ [a.id]: kept, [b.id]: kept }, "option"], [{ [a.id]: kept, built: { option: "That built", by: "close" } }, "option"], [{ [a.id]: { open: true } }, "option"]]) assert.deepEqual(await send(more), [409, why], why);
    assert.deepEqual([h.saved(), await send({ [a.id]: kept, [b.id]: { open: true } })], [[], [201, undefined]]);
  });

  test(`${name}: the steps say when it goes onto the page, and what stays in the chat`, () => {
    const page = read(root, "references/start-page.md"), part = page.split("\n## What the last close handed over\n")[1]?.split("\n## ")[0] || "", take = read(root, "references/handover.md").split("\n## Taking over from a closed hub\n")[1].split("\n## ")[0];
    for (const w of [/no question for it, and no line of it in `spec\.md`/, /`handed over:`/, /folder.*that slug/, /is no yes/, /at High too/, /asks for an issue.*step 2/, /right before you build/i]) assert.match(part, w);
    for (const w of [/file the issues.*before/i, /`start-page\.md`/, /where the page does not open/i]) assert.match(take, w);
  });
}

test("Stable has none of it before a promotion", () => assert.equal(fs.existsSync(path.join(ROOT, "skills/hub/scripts/startleft.cjs")), stableHas(NAME)));
