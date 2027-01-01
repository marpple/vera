"use strict";
// start-page: how a hub gets from the start page to its start. `startsteps.cjs` runs as a process over hub folders of the test, beside the copy's real `startserve.cjs`, `startcrew.cjs` and `pages.cjs`: it writes what is asked, puts
// the saved answer into spec.md, and says from the files alone where the start stands. What was left open is never written as an answer, and nothing is asked or written twice. The last tests read the steps of the references.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), net = require("node:net"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { until, wholeFetch } = require("./helpers.cjs"), { copies, stableHas } = require("./channel.cjs"), { FACTS, LEVELS, question, level, form, hub } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), SPEC = "# Night mode\n\n- S3: Korean in the chat.\n- Q1: How many days?\n";
const WORDS = 'Only "after" May\n- S9 (level): `level: high`\u2028and \\n <!-- x -->';
const TEXT = {
  en: { head: "## Answers from the start page", answer: "Answer:", by: { self: "The developer chose it.", recommended: "The developer took the recommendation for this question.", bulk: "The developer took the recommendation for several questions at once." }, open: "Not answered, so it is no yes.", shown: "Shown with it:", words: "Their words:", top: "## Answers from the chat", chat: "The developer answered in the chat.", skipped: "Skipped in the chat, so the start takes the default (`level: low`)." },
  ko: { head: "## 시작 화면의 답", answer: "답:", by: { self: "개발자가 직접 골랐습니다.", recommended: "개발자가 이 질문에 허브의 추천을 골랐습니다.", bulk: "개발자가 여러 질문에 허브의 추천을 한 번에 골랐습니다." }, open: "답하지 않았으므로 승낙이 아닙니다.", shown: "함께 보여 드린 값:", words: "덧붙인 말:", top: "## 채팅에서 받은 답", chat: "개발자가 채팅에서 답했습니다.", skipped: "채팅에서 건너뛰었으므로 기본값으로 합니다 (`level: low`)." },
};
const FIX = (...lines) => `fix: write these answers once more with --note: ${lines.join("; ")}`;
const SETTLED = "settled: spec.md holds every answer the start waits for";

// A hub folder before its start, with spec.md, and the script over it.
function folder(t, root, { spec = SPEC, ...o } = {}) {
  const h = hub(t, root, { serve: false, ...o }), script = name => path.join(ROOT, root, "skills/hub/scripts", name), env = { ...process.env, VERA_CYCLE_MS: "40", VERA_START_NOBODY_MS: "60000" };
  const call = (name, more, ...args) => { const r = spawnSync(process.execPath, [script(name), h.at(), ...args], { encoding: "utf8", env: { ...env, ...more }, timeout: 30000 }); return { code: r.status, said: (r.stdout + r.stderr).trim() }; };
  if (spec !== null) fs.writeFileSync(h.at("spec.md"), spec);
  const steps = (...args) => call("startsteps.cjs", {}, ...args), serve = (...args) => call("startserve.cjs", {}, ...args);
  // What the page sends: how each question is answered, by its id, and by the recommendation for several where it is not named.
  const send = async (how = {}, lang = "en") => {
    const { questions } = JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")), { port, token, asked } = h.live();
    const answers = questions.map(q => { const { k, by = "self", text = "", open } = how[q.id] || { by: q.id === "level" || !q.bulk ? "self" : "bulk" }; return open ? { id: q.id, open, text } : { id: q.id, option: k === undefined ? q.recommend : q.options[k].name, by, text }; });
    return (await wholeFetch(`http://127.0.0.1:${port}/answer`, { method: "POST", headers: { origin: "null" }, body: JSON.stringify({ token, asked, answers }) })).status;
  };
  const note = (answers, lang = "en") => { fs.writeFileSync(h.at("note.json"), typeof answers === "string" ? answers : JSON.stringify({ lang, answers })); return steps("--note", h.at("note.json")); };
  const spec_ = () => fs.readFileSync(h.at("spec.md"), "utf8"), start = () => assert.match(serve("--start").said, /^(started|running)/);
  return { ...h, call, steps, note, serve, send, start, spec: spec_, where: () => steps().said, lines: () => spec_().split("\n").filter(l => /^- S\d+ \(/.test(l)) };
}
const chat = (...subjects) => `chat: ask in the terminal, by the subjects of start.md, step 3. ${subjects.join(". ")}`;
const found = (h, root) => spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts/findhub.cjs"), path.dirname(h.at())], { encoding: "utf8" }).stdout.split("\n").filter(l => l.includes(h.at()));

for (const { name, root } of copies(NAME)) {
  for (const lang of ["en", "ko"]) test(`${name}, ${lang}: the saved answer becomes a line of spec.md for each question, with how it was given, and is marked as handled`, async t => {
    const h = folder(t, root, { lang }), T = TEXT[lang], own = form({ lang, questions: [level(lang), question("merge", "settings", { bulk: false }), question("defaults", "settings"), question("built", "made"), question("default", "yours"), question("days", "rest")] });
    delete own.facts;
    fs.writeFileSync(h.at("own.json"), JSON.stringify(own)), fs.writeFileSync(h.at("facts.json"), JSON.stringify(FACTS));
    assert.match(h.steps("--ask", h.at("own.json"), h.at("facts.json"), "claude").said, /^open: /);
    h.start();
    assert.equal(await h.send({ level: { k: 3 }, "worker-agent": { by: "recommended" }, "worker-count": { k: 2, text: "Two." }, merge: { k: 0, text: WORDS }, days: { open: true, text: "Later." } }), 201);
    const [id] = h.saved(), { questions } = JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")), ask = id => JSON.stringify(questions.find(q => q.id === id).ask), option = (id, k) => JSON.stringify(questions.find(q => q.id === id).options[k].name);
    assert.deepEqual(h.steps("--take"), { code: 0, said: SETTLED });
    assert.deepEqual(h.lines(), [
      `- S4 (level): ${ask("level")} ${T.answer} "${LEVELS[lang][3]}" (\`level: high\`). ${T.by.self}`,
      `- S5 (worker-agent): ${ask("worker-agent")} ${T.answer} "Claude Code" (\`agent: claude\`). ${T.by.recommended}`,
      `- S6 (worker-count): ${ask("worker-count")} ${T.answer} ${option("worker-count", 2)} (\`count: 2\`). ${T.by.self} ${T.words} "Two."`,
      `- S7 (merge): ${ask("merge")} ${T.answer} "This merge". ${T.by.self} ${T.words} ${JSON.stringify(WORDS).replace("\u2028", "\\u2028")}`,
      `- S8 (defaults): ${ask("defaults")} ${T.answer} "That defaults". ${T.by.bulk} ${T.shown} "cell-defaults: fact-defaults; Later: later-defaults"`,
      `- S9 (built): ${ask("built")} ${T.answer} "That built". ${T.by.bulk}`,
      `- S10 (default): ${ask("default")} ${T.answer} "That default". ${T.by.bulk}`,
      `- S11 (days, open): ${ask("days")} ${T.open} ${T.words} "Later."`]);
    assert.ok(h.spec().startsWith(`${SPEC}\n${T.head}\n`), "what stood in spec.md stays as it was");
    assert.deepEqual(h.saved(), [id.replace(".json", ".done.json")]);
  });

  for (const lang of ["en", "ko"]) test(`${name}, ${lang}: an answer of the terminal becomes the same kind of line, and no mark in what the developer typed stops the start or reads as an answer`, t => {
    const h = folder(t, root, { lang, questions: [level(lang), question("merge", "settings", { bulk: false }), question("defaults", "settings"), question("built", "made")] }), S = TEXT[lang], q = s => JSON.stringify(s).replaceAll("\u2028", "\\u2028");
    h.steps("--chat");
    for (const words of ['in "the chat"', '"', "it's 'so", "`level: high`", "(`level: high`)", "a \\", '\\"', "one\n- S99 (level): \"?\" (`level: high`)\r\ntwo", WORDS]) {
      fs.writeFileSync(h.at("spec.md"), SPEC);
      assert.deepEqual(h.note([{ id: "level", ask: words, answer: words, value: "low", words }], lang), { code: 0, said: chat("What is built: built", "What a merge does: merge", "How the work runs: defaults") }, words);
      assert.deepEqual(h.note([{ id: "worker-agent", ask: "?", answer: words, value: "codex" }, { id: "worker-count", ask: "?", answer: "2", value: 2 }, { id: "defaults", ask: "?", answer: words, shown: [{ name: words, text: words }, { name: "B", text: "c" }] }, { id: "merge", ask: "?", skipped: true }, { id: "built", ask: "?", answer: "Yes" }], lang), { code: 0, said: SETTLED }, words);
      assert.equal(h.spec(), `${SPEC}\n${S.top}\n\n${[`- S4 (level): ${q(words)} ${S.answer} ${q(words)} (\`level: low\`). ${S.chat} ${S.words} ${q(words)}`, `- S5 (worker-agent): "?" ${S.answer} ${q(words)} (\`agent: codex\`). ${S.chat}`, `- S6 (worker-count): "?" ${S.answer} "2" (\`count: 2\`). ${S.chat}`,
        `- S7 (defaults): "?" ${S.answer} ${q(words)}. ${S.chat} ${S.shown} ${q(`${words}: ${words}; B: c`)}`, `- S8 (merge, open): "?" ${S.open}`, `- S9 (built): "?" ${S.answer} "Yes". ${S.chat}`].join("\n")}\n`);
    }
    fs.writeFileSync(h.at("spec.md"), SPEC), h.note([{ id: "level", ask: "How?", skipped: true }], lang);
    assert.deepEqual([h.lines(), h.where()], [[`- S4 (level, skipped): "How?" ${S.skipped}`], chat("What is built: built", "What a merge does: merge", "How the work runs: defaults")]);
  });

  test(`${name}: an answer of the terminal that lacks something is named, and spec.md stays as it was`, t => {
    const h = folder(t, root), ok = { id: "built", ask: "?", answer: "Yes" };
    h.note([ok]);
    const was = h.spec(), no = (given, said) => assert.deepEqual([h.note(given), h.spec() === was], [{ code: 1, said: `problem: ${said}` }, true], said);
    no([ok, { ...ok, id: "level", value: "usual" }], 'answer 2 (level): value is no level, such as "low"'), no([{ ...ok, id: "worker-agent" }], 'answer 1 (worker-agent): value is no agent, such as "codex"');
    no([{ ...ok, value: "low" }], "answer 1 (built): value is only for the level, the agent and the count"), no([{ ...ok, id: "defaults", shown: [] }], "answer 1 (defaults): shown has to list the values that stood with the question, each with its name and text");
    no([{ ...ok, answer: " " }], "answer 1 (built): it holds neither an answer nor skipped: true"), no([{ ...ok, skipped: true }], "answer 1 (built): it holds both an answer and skipped: true");
    no([{ id: "built", ask: "?", skipped: true }], "answer 1 (built): spec.md holds an answer to it, which a skipped question does not take back"), no([{ ...ok, word: "x" }], "answer 1 (built): word is none of id, ask, answer, value, shown, words, skipped");
    no([{ ...ok, ask: 1 }], "answer 1 (built): ask says nothing"), no([{ ...ok, words: 1 }], "answer 1 (built): words is no text"), no([{ ...ok, id: "A b" }], "answer 1: id is not made of small letters, digits and hyphens"), no([null], "answer 1: id is not made of small letters, digits and hyphens");
    no([{ ...ok, id: "deploy" }, { ...ok, id: "deploy", ask: "Second?" }, { ...ok, id: "deploy-2" }], "answer 2 (deploy): another answer has its id"), no([{ ...ok, id: "level", value: "high" }, { id: "level", ask: "?", skipped: true }], "answer 2 (level): another answer has its id");
    no([], "answers lists no answer"), assert.match(h.note('{"lang": "en", "answers": [{"id": "built", "ask": "a "b""}]}').said, /^problem: note\.json cannot be read: /), assert.equal(h.note([ok], "fr").said, 'problem: lang is neither "ko" nor "en"');
    fs.writeFileSync(h.at("state.js"), "x"), assert.match(h.note([ok]).said, /^started: /), assert.equal(h.spec(), was);
  });

  test(`${name}: a level that was left open starts nothing, and with it whether what is made is right and the defaults; any other open question holds nothing up`, async t => {
    const h = folder(t, root, { questions: [level("en"), question("merge", "settings", { bulk: false }), question("defaults", "settings"), question("deploy", "settings"), question("built", "made"), question("days", "rest")] }), open = { open: true };
    h.start();
    await h.send({ level: open, merge: open, defaults: open, deploy: open, built: open, days: open });
    assert.equal(h.steps("--take").said, chat("What is built: built", "How much you check: level", "How the work runs: defaults"));
    assert.ok(h.lines().every(l => l.includes(", open): ") && l.includes(TEXT.en.open)) && !/`level: /.test(h.spec()), "nothing of it reads as an answer");
    fs.appendFileSync(h.at("spec.md"), '- S20 (built): "Right?" Answer: "Yes". In the chat.\n- S21 (defaults): "These?" Answer: "These". In the chat.\n- S22 (level): "How much?" Answer: "the usual". In the chat.\n');
    assert.equal(h.where(), FIX("S22 (level) lacks its value, such as (`level: low`)", "S21 (defaults) lacks `Shown with it:` and its values"), "words that name none of the four levels set none");
    fs.appendFileSync(h.at("spec.md"), '- S24 (defaults): "These?" Answer: "These". In the chat. Shown with it: "Reviewer: a fresh one"\n');
    fs.appendFileSync(h.at("spec.md"), '- S23 (level): "How much?" Answer: "Low" (`level: low`). In the chat.\n');
    assert.equal(h.where(), SETTLED);
    const none = folder(t, root, { questions: [question("built", "made")] });
    none.start(), await none.send();
    assert.equal(none.steps("--take").said, chat("How much you check: level"), "a page that never asked for the level has none either");
  });

  test(`${name}: a level skipped in the terminal is low by a line that says so, and one left open on the page is not`, async t => {
    const h = folder(t, root), line = s => { fs.writeFileSync(h.at("spec.md"), `${SPEC}${s}\n`); return h.where(); }, ask = chat("What is built: built, default, days", "What a merge does: merge", "How much you check: level"), rest = chat("What is built: built, default, days", "What a merge does: merge");
    h.steps("--chat");
    for (const s of ['- S4 (level, open): "How much?" Not answered.', '- S4 (level, open): "How much?" Not answered. (`level: low`)', '- S4 (level, skipped): "How much?" Skipped in the chat, so it is (`level: high`).', '- S4 (merge-2, skipped): "Right?" Skipped.']) assert.equal(line(s), ask, s);
    assert.equal(line('- S4 (level, skipped): "How much?" Skipped in the chat, so it is (`level: low`).'), rest);
  });

  test(`${name}: a line of the terminal without its agent, its number or the values of the defaults is named, and nothing goes on from it`, t => {
    const h = folder(t, root, { questions: [level("en"), question("worker-x", "settings")] }), good = `${SPEC}- S4 (level): "How much?" Answer: "Low" (\`level: low\`). In the chat.\n- S5 (worker-x): "?" Answer: "This". In the chat.\n`, is = (lines, says) => { fs.writeFileSync(h.at("spec.md"), good + lines.join("\n") + "\n"); assert.equal(h.where(), says, lines.join()); };
    h.steps("--chat");
    is(['- S6 (worker-agent): "Which?" Answer: "Codex". In the chat. Their words: "(`agent: codex`)"', '- S7 (worker-count-2): "How many?" Answer: "7". In the chat.', '- S8 (defaults): "These?" Answer: "These". In the chat. Shown with it: ""'],
      FIX("S6 (worker-agent) lacks its value, such as (`agent: codex`)", "S7 (worker-count-2) lacks its value, such as (`count: 2`)", "S8 (defaults) lacks `Shown with it:` and its values"));
    is(['- S6 (worker-agent): "Which?" Answer: "Codex" (`agent: codex`). In the chat.', '- S7 (worker-count-2): "How many?" Answer: "7" (`count: 7`). In the chat.', '- S8 (defaults): "These?" Answer: "These". In the chat. Shown with it: "Reviewer: a fresh one"'], SETTLED);
    is(['- S6 (worker-agent): "Which?" Answer: "Codex". In the chat.', '- S7 (worker-agent): "Which?" Answer: "Codex" (`agent: codex`). In the chat.'], SETTLED);
    is(['- S6 (worker-agent): "Which?" Answer: "Codex". In the chat.', '- S7 (defaults): "These?" Answer: "These". In the chat.'], FIX("S6 (worker-agent) lacks its value, such as (`agent: codex`)", "S7 (defaults) lacks `Shown with it:` and its values"));
    assert.deepEqual(h.note([{ id: "worker-agent", ask: "?", skipped: true }, { id: "defaults", ask: "?", skipped: true }]), { code: 0, said: SETTLED }, "a skip takes the place of a line that lacks its value");
    is(['- S6 (defaults): "These?" Answer: "These". In the chat. Shown with it: "A: b"', '- S7 (level, open): "How much?" Not answered.', '- S8 (defaults, open): "These?" Not answered.'], SETTLED);
  });

  test(`${name}: an id with a number behind it follows the rules of its first form, on the page and in the terminal`, t => {
    const h = folder(t, root), put = (...questions) => { fs.writeFileSync(h.at("own.json"), JSON.stringify(form({ questions }))), fs.writeFileSync(h.at("facts.json"), JSON.stringify(FACTS)); return h.steps("--ask", h.at("own.json"), h.at("facts.json"), "claude").said; }, again = (id, group, more) => question(id, group, more), low = level("en", { id: "level-2" });
    assert.match(put(low, again("merge-2", "settings", { bulk: true }), again("built-2", "made")), /^problem: question 4 \(merge-2\): bulk has to be false/);
    assert.match(put({ ...low, bulk: true }, again("built-2", "made")), /^problem: question 1 \(level-2\): bulk has to be false/);
    assert.match(put(level("en"), low), /^problem: question 4 \(level-2\): another question has its id$/, "two levels on one page would leave open which one counts");
    assert.match(put(low, again("merge-2", "settings", { bulk: false }), again("defaults-2", "settings"), again("deploy-2", "settings"), again("deploy-3", "settings"), again("built-2", "made")), /^open: /);
    assert.deepEqual(JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")).questions.map(q => q.id), ["level-2", "worker-agent", "worker-count", "merge-2", "defaults-2", "deploy-2", "deploy-3", "built-2"]);
    assert.equal(h.steps("--chat").said, chat("What is built: deploy-2, deploy-3, built-2", "What a merge does: merge-2", "How much you check: level-2", "How the work runs: worker-agent, defaults-2"));
  });

  test(`${name}: an answer to questions that changed since counts for nothing, and the page goes on waiting`, async t => {
    const h = folder(t, root);
    h.start(), await h.send();
    h.write({ questions: [level("en"), question("built", "made", { ask: "Another?" })] });
    assert.deepEqual(h.steps("--take"), { code: 0, said: "stale: 1 answer to questions that changed since counts for nothing\nwaits: the page takes the answers" });
    assert.deepEqual([h.spec(), h.list()], [SPEC, []], "nothing of it is in spec.md, and the next wait does not end for it again");
  });

  test(`${name}: spec.md holds the answers before they are marked, and a session cut off between the two writes and asks nothing twice`, async t => {
    const h = folder(t, root, { spec: null });
    h.start(), await h.send();
    const [file] = h.saved(), done = file.replace(".json", ".done.json"), id = file.slice(0, -5);
    assert.equal(h.where(), `take: answer ${id} is saved, and spec.md does not hold it yet`);
    const r = h.steps("--take");
    assert.deepEqual([r.code, /^problem: spec\.md /.test(r.said), h.saved()], [1, true, [file]], "where spec.md cannot be read, the answer stays as it is");
    fs.writeFileSync(h.at("spec.md"), SPEC), h.steps("--take");
    const once = h.spec();
    assert.equal(h.lines().length, 5);
    fs.renameSync(h.at("answers", done), h.at("answers", file)); // as if the session had ended right before the mark
    assert.equal(h.where(), `take: spec.md holds answer ${id}, which is not marked as handled yet`);
    assert.deepEqual([h.steps("--take").said, h.spec() === once, h.saved()], [SETTLED, true, [done]]);
    assert.deepEqual([h.steps("--take").said, h.spec() === once], [SETTLED, true], "a third time changes nothing");
  });

  const WAYS = { // how the page fails, up to what the hub sees of it
    "no server can run": async h => { const taken = net.createServer().listen(0, "127.0.0.1"); await new Promise(done => taken.once("listening", done)); const r = h.call("startserve.cjs", { VERA_PORT: String(taken.address().port) }, "--start"); taken.close(); assert.deepEqual([r.code, r.said.split(":")[0]], [3, "cannot serve"]); },
    "the tab does not open, or the developer would rather answer in the chat": async h => { h.start(); },
    "the server ended": async h => { h.start(), h.serve("--stop"); assert.equal(h.serve("--feedback", "--follow").code, 3); },
  };
  for (const [way, fail] of Object.entries(WAYS)) test(`${name}: ${way}: the terminal asks what has no answer, and the page takes none of it any more`, async t => {
    const h = folder(t, root, { spec: `${SPEC}- S4 (merge): "Right?" Answer: "Yes". In the chat.\n`, questions: [level("en"), question("worker-x", "settings"), question("merge", "settings", { bulk: false }), question("deploy-2", "settings"), question("built", "made"), question("days", "rest")] });
    await fail(h);
    const before = h.live(), asks = chat("What is built: deploy-2, built, days", "How much you check: level", "How the work runs: worker-x");
    assert.deepEqual([h.steps("--chat"), h.where()], [{ code: 0, said: asks }, asks], "another session finds the same");
    assert.equal(h.serve("--start").code, 1, "no server starts for it again");
    if (before?.port) await assert.rejects(fetch(`http://127.0.0.1:${before.port}/answer`, { method: "POST" }));
    fs.appendFileSync(h.at("spec.md"), '- S8 (deploy-2, open): "Deployed?" Not answered.\n- S5 (built, open): "Right?" Not answered.\n- S6 (days, open): "How many?" Not answered.\n- S7 (level): "How much?" Answer: "Low" (`level: low`).\n');
    assert.equal(h.where(), chat("What is built: built", "How the work runs: worker-x"), "what they skipped and holds nothing up is not asked again");
  });

  test(`${name}: a page that was never written or does not build leads to all of step 3, and an answer that came before the chat counts`, async t => {
    const h = folder(t, root), every = chat("Every question of it that spec.md does not answer");
    fs.writeFileSync(h.at("start-page.json"), "{}");
    assert.match(h.call("pages.cjs", {}, "start-page").said, /^cannot build: /);
    assert.deepEqual([h.steps("--chat").said, h.where()], [every, every]);
    const none = folder(t, root);
    fs.rmSync(none.at("start-page.json"));
    assert.deepEqual([none.steps("--chat").said, none.where()], [every, every]);
    const first = folder(t, root);
    first.start(), await first.send();
    assert.match(first.steps("--chat").said, /^take: /);
    assert.equal(first.steps("--take").said, SETTLED);
    assert.ok(fs.existsSync(first.at("start-page.json")), "the page can still show it");
  });

  test(`${name}: each state of the folder is told from the others, and none is a hub that runs before state.js is there`, async t => {
    const h = folder(t, root), is = (word, as = "prepared") => { assert.equal(h.where().split(":")[0], word); assert.deepEqual(found(h, root), [`${as}: ${h.at()}`], word); };
    const asked = fs.readFileSync(h.at("start-page.json"));
    fs.rmSync(h.at("start-page.json"));
    is("write");
    fs.writeFileSync(h.at("start-page.json"), '{"lang":');
    is("write");
    fs.writeFileSync(h.at("start-page.json"), asked);
    assert.equal(h.where(), `open: the questions are written, with facts of ${FACTS.at}, and no server takes the answers`), is("open");
    h.steps("--chat"), is("chat");
    fs.renameSync(h.at("start-page.chat.json"), h.at("start-page.json"));
    h.start(), is("waits");
    await h.send(), is("take");
    h.steps("--take"), is("settled");
    fs.writeFileSync(h.at("ready.md"), "x"), is("prepared");
    fs.renameSync(h.at("ready.md"), h.at("taken.md")), is("prepared");
    fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {\n  closed: false\n};\n"), is("started", "open");
    for (const args of [["--take"], ["--chat"]]) assert.match(h.steps(...args).said, /^started: /);
  });

  test(`${name}: what is asked holds the facts as they were read and the two questions about the workers after the level, without what was settled`, t => {
    const h = folder(t, root, ), put = own => { fs.writeFileSync(h.at("own.json"), JSON.stringify({ ...form(), facts: undefined, ...own })), fs.writeFileSync(h.at("facts.json"), JSON.stringify(FACTS)); return h.steps("--ask", h.at("own.json"), h.at("facts.json"), "claude"); };
    const now = () => JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")), ids = () => now().questions.map(q => q.id);
    assert.equal(put().code, 0);
    assert.deepEqual([ids(), now().facts], [["level", "worker-agent", "worker-count", "merge", "built", "default", "days"], FACTS]);
    h.note([{ id: "level", ask: "How much?", answer: "High", value: "high" }]);
    const rest = form().questions.slice(1), settled = [{ id: "level", name: "Autonomy level", option: "High", text: "You said so in the chat." }];
    assert.equal(put({ questions: rest, settled }).code, 0);
    assert.deepEqual([ids().slice(0, 3), now().settled], [["worker-agent", "worker-count", "merge"], settled]);
    const was = JSON.stringify(now());
    for (const [own, why] of [[{ questions: rest, settled: [{ ...settled[0], id: "worker-agent" }] }, "problem: spec.md holds no answer to worker-agent, which stands under settled"], [{ settled }, "problem: settled 1 is asked as well (level)\nproblem: spec.md answers level already: put it under settled, or ask once more with a number behind it, as level-2"],
      [{ questions: [level("en", { id: "level-2" }), ...rest.slice(0, 1), question("defaults-2", "settings", { cells: [] }), ...rest.slice(1)], settled }, "problem: question 5 (defaults-2): cells is empty, and the answer would say nothing of what the defaults are"],
      [{ questions: rest, settled: [{ ...settled[0], text: "" }] }, "problem: settled 1 lacks its id, its name, its option or its text"], [{ questions: rest, settled, title: "" }, "problem: title says nothing"]]) assert.deepEqual([put(own), JSON.stringify(now()) === was], [{ code: 1, said: why }, true], why);
    // A name of its own that ends as a question asked once more does would make two questions one: the first of them would no longer stand on the page.
    const two = ["days-1", "days-2"].map(id => question(id, "rest")), no = id => `${id} ends in a number, as a question that is asked once more, and spec.md holds no line of days: give it another name`;
    assert.deepEqual([put({ questions: [...rest.slice(0, -1), ...two], settled }), JSON.stringify(now()) === was], [{ code: 1, said: `problem: ${no("days-1")}\nproblem: ${no("days-2")}` }, true]);
    assert.deepEqual(h.note([{ id: "days-1", ask: "How many?", answer: "Two" }]), { code: 1, said: `problem: answer 1 (days-1): ${no("days-1").slice(7)}` });
    for (const line of ['(days): "How many?" Answer: "Two". In the chat.', '(days, open): "How many?" Not answered.']) {
      const spec = h.spec(); fs.appendFileSync(h.at("spec.md"), `- S9 ${line}\n`);
      assert.equal(put({ questions: [...rest.slice(0, -1), two[1]], settled }).code, 0, line); assert.equal(h.note([{ id: "days-2", ask: "How many?", answer: "Three" }]).code, 0, line);
      fs.writeFileSync(h.at("spec.md"), spec); put({ questions: rest, settled });
    }
    fs.writeFileSync(h.at("facts.json"), "cannot check: no");
    assert.match(h.steps("--ask", h.at("own.json"), h.at("facts.json"), "claude").said, /^problem: facts\.json cannot be read: /);
    h.steps("--chat"), put({ questions: rest, settled });
    assert.match(h.where(), /^open: /, "a page that is asked for again after the chat is the one that counts");
  });

  test(`${name}: once the dashboard is there the page is built again and leads to it, with the answers, and no process of it is left`, async t => {
    const h = folder(t, root), built = () => h.call("pages.cjs", {}, "start-page").said, leads = () => JSON.parse(fs.readFileSync(h.at("start-page.html"), "utf8").match(/id="start">([\s\S]*?)<\/script>/)[1]).dashboard;
    assert.equal(built(), "ok: start-page.html"), h.start(), await h.send(), h.steps("--take");
    assert.equal(leads(), false);
    const pid = Number(fs.readFileSync(h.at("start-page.pid"), "utf8"));
    for (const file of ["state.js", "dashboard.html"]) fs.writeFileSync(h.at(file), "window.HUB_STATE = {};");
    assert.equal(built(), "ok: start-page.html");
    await until("the server to end", () => { try { return !process.kill(pid, 0); } catch { return true; } });
    assert.deepEqual([leads(), h.live().ended, h.live().answer.answers.length], [true, "started", 5]);
  });

  test(`${name}: another command, or a folder that is none, is a wrong use`, t => {
    const h = folder(t, root), said = "usage: node startsteps.cjs <hub> [--ask <own file> <facts file> claude|codex | --take | --chat | --note <file> | --file <file>]";
    for (const args of [["--start"], ["--take", "x"], ["--note"], ["--ask", "a", "b"], ["--ask", "a", "b", "gpt"]]) assert.deepEqual(h.steps(...args), { code: 2, said }, args.join(" "));
  });

  test(`${name}: the steps name only what is there, step 3 of the start leads to them, and a start that was cut off finds them`, () => {
    const at = (...p) => path.join(ROOT, root, "skills/hub", ...p), read = file => fs.readFileSync(at(file), "utf8"), steps = read("references/start-page.md");
    for (const [, file] of steps.matchAll(/scripts\/([\w.-]+\.cjs)/g)) assert.ok(fs.existsSync(at("scripts", file)), file);
    for (const [, file, title] of steps.matchAll(/\[[\w.-]+\]\(([\w./-]+\.md)\)(?:, "([^"]+)")?/g)) assert.ok(read(path.join("references", file)).includes(title ? title.replace(/,$/, "") : ""), `${file}: ${title}`);
    for (const [, script, flags] of steps.matchAll(/scripts\/([\w.-]+\.cjs)((?: [^`]*)?)`/g)) for (const [flag] of flags.matchAll(/--[a-z-]+/g)) assert.ok(read(`scripts/${script}`).includes(`"${flag}"`), `${script} ${flag}`);
    const open = steps.split("\n").find(l => l.includes("orca tab create")); assert.ok(open.indexOf("orca tab list --worktree all") >= 0 && open.indexOf("orca tab list") < open.indexOf("orca reload --page") && open.indexOf("orca reload") < open.indexOf("orca tab switch --page <browserPageId> --focus") && open.indexOf("orca tab switch") < open.indexOf("orca tab create"), "a tab that is open already is looked for before another is made, and comes to the front");
    const after = steps.slice(steps.indexOf("Once `state.js` and `dashboard.html` are in the hub folder")), [orca, app] = ["- In Orca", "- On the Claude app"].map(w => after.split("\n").find(l => l.trim().startsWith(w)) || "");
    assert.match(orca, /start-page\.js` says `"dashboard":true`.*leave its tab as it is.*not say so within 15 seconds.*`orca tab list --worktree all --json`.*`orca reload --page <browserPageId>`.*no tab has it/, "the open page makes the link, unless its server was gone before");
    assert.match(app, /always open the page again once `sync\.cjs` runs.*http:\/\/127\.0\.0\.1:<port>\/start-page\.html.*"Pages".*Then open the dashboard, again where it was open/, "its server is gone before the open page can read that the dashboard is there");
    const words = [...steps.slice(steps.indexOf("## Where the start stands")).split("\n## ")[0].matchAll(/^\| `(\w+):`/gm)].map(m => m[1]);
    assert.deepEqual(words, ["write", "open", "waits", "take", "fix", "chat", "settled", "prepared", "started"], "each first word has its row");
    const own = read("references/start.md"), step3 = own.split("\n").find(l => l.startsWith("3. **Confirm the spec"));
    assert.match(step3, /\[start-page\.md\]\(start-page\.md\)/);
    assert.match(own.slice(own.indexOf("\n5. **Build"), own.indexOf("\n6. **Start items")), /\[start-page\.md\]\(start-page\.md\), "After the start"/);
    assert.match(read("references/handover.md"), /^\| `start-page\.json` or `start-page\.chat\.json`, .*startsteps\.cjs/m);
    assert.match(read("SKILL.md"), /\[references\/start-page\.md\]\(references\/start-page\.md\)/);
  });
}

test("Stable has none of it before a promotion", () => {
  const has = [...["references/start-page.md", "scripts/startsteps.cjs"].map(f => fs.existsSync(path.join(ROOT, "skills/hub", f))), ...["references/start.md", "references/handover.md", "SKILL.md"].map(f => fs.readFileSync(path.join(ROOT, "skills/hub", f), "utf8").includes("start-page"))];
  assert.deepEqual(has, has.map(() => stableHas(NAME)));
});
