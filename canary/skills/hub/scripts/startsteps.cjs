#!/usr/bin/env node
"use strict";
// The steps of a start between the questions of start-page.json and spec.md: references/start-page.md says when the hub runs each. Everything it says comes from the files of the hub folder, so a session that was cut off,
// or that took the hub over, finds the same as the one before it.
//   node <this skill's folder>/scripts/startsteps.cjs <hub>      prints where the start stands, as one line that begins with one of the words below, and changes nothing
//   --ask <own file> <facts file> claude|codex   writes start-page.json: what the hub wrote into <own file>, the facts as startfacts.cjs printed them into <facts file>, and after the level the two questions of startcrew.cjs,
//                 where claude|codex is the agent the hub runs on. It writes nothing that does not fit, and no answer under `settled` that spec.md does not hold
//   --take        puts the saved answer into spec.md, and only then marks it as handled. An answer to questions that changed since is marked and counts for nothing. A second time changes nothing
//   --chat        ends the page for this start: its server, and its questions, which become start-page.chat.json, so that the page can take no answer beside the terminal. An answer that came first counts
//   --note <file> puts answers of the terminal into spec.md: { lang, answers: [{ id, ask, answer, value, shown, words }] }, or { id, ask, skipped: true } for one they skipped. answer is the option or what they typed, value the level, agent or
//                 count for a script, shown the values that stood with "defaults" as [{ name, text }], and words what they added. It writes nothing when one of them lacks something
//   --file <file> files the issues that a `file:` line names (below), with their texts from <file>: [{ id, title, body }]. fileissues.cjs does it, says how each went, and files none twice. The start page is built again with the links, one that is open gets them from start-page.js, and a line "not shown: the start page: <why>" says that it was not
// What the last close handed over (startleft.cjs) comes in by itself: --ask puts it among the questions and says under its line what each hub handed over, --take and --chat write what the close decided and nobody changed, and --note takes its ids too.
// The last five print the same line once they are done.
//   write:     no questions are there, or they do not fit: why       open:      they are written, and no server takes the answers       waits:    a server takes them, and none came
//   take:      an answer waits for --take       chat:      the terminal has to ask, and what       settled:  spec.md holds all the start waits for
//   fix:       lines of spec.md lack what a later step takes from them, and nothing goes on before they have it
//   prepared:  ready.md or taken.md is there, and handover.md goes on       started:   state.js is there, and the start is over
// Under settled:, started: and prepared: with taken.md, and once the chat has the level and the defaults, a line for each issue the developer decided on and nobody filed yet, or whose link the closed hub's report does not show:
//   file: <id>: "<title>" (follow-up <n> of "<hub>"), their words: "<words>"
// It goes by the last answer in spec.md and by the files of the closed hub, so nothing stands there before the page was submitted. A session that handed the hub over (ready.md) files none.
// A line of spec.md: - S<n> (<id of the question>): "<question>" Answer: "<option>" (`level: low`). <who chose it> Their words: "<words>"      with the level, agent or count for a script where the question has one, and for "defaults" the values that stood there
//   One of the last close also says so, from which hub it is, and what its report says. Put off once more, it is an open one.
//   One that was left open is - S<n> (<id>, open): and says so, and a level that was skipped in the terminal, which is low, - S<n> (level, skipped):. The last answer to an id holds, and a line that was left open takes none back. Each text stands in quotes as JSON writes it, on the one line, so that no text of a question or an answer begins a line of its own.
// Exit 0, 1 with a `problem:` line for each thing that is wrong, and then nothing was changed, or 2 for a wrong use.
const fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");
const { load, check, saved, answerTo, own, named, put, link, AGENTS, COUNTS, LEVELS, first, keyOf, hub, ASKED } = require("./startserve.cjs"), { handed, FILE } = require("./startleft.cjs");

const at = name => path.join(hub, name), SPEC = path.join(hub, "spec.md"), CHAT = path.join(hub, "start-page.chat.json"), there = file => fs.existsSync(file), flat = e => String(e.message || e).replace(/\s+/g, " ").trim();
const T = {
  en: { head: "## Answers from the start page", answer: "Answer:", self: "The developer chose it.", recommended: "The developer took the recommendation for this question.", bulk: "The developer took the recommendation for several questions at once.", open: "Not answered, so it is no yes.", shown: "Shown with it:", words: "Their words:", top: "## Answers from the chat", chat: "The developer answered in the chat.", skipped: "Skipped in the chat, so the start takes the default",
    past: "## Decided at the last close", close: "Decided at the last close, and left as it was.", swap: was => `It takes the place of ${was}, which the last close decided.`, later: "It is put off again, so it is no yes.", yours: "The last close left it open, and only the developer answers it, at every level, High too.", from: (hub, n) => `From the close of ${hub}, follow-up ${n}.`, about: "Its report says, which approves nothing:" },
  ko: { head: "## 시작 화면의 답", answer: "답:", self: "개발자가 직접 골랐습니다.", recommended: "개발자가 이 질문에 허브의 추천을 골랐습니다.", bulk: "개발자가 여러 질문에 허브의 추천을 한 번에 골랐습니다.", open: "답하지 않았으므로 승낙이 아닙니다.", shown: "함께 보여 드린 값:", words: "덧붙인 말:", top: "## 채팅에서 받은 답", chat: "개발자가 채팅에서 답했습니다.", skipped: "채팅에서 건너뛰었으므로 기본값으로 합니다",
    past: "## 지난 마무리에서 정한 것", close: "지난 마무리에서 정했고, 그대로 두었습니다.", swap: was => `지난 마무리에서 정한 ${was} 대신입니다.`, later: "다시 미뤘으므로 승낙이 아닙니다.", yours: "지난 마무리에서 정하지 않은 일이고, 어느 수준에서든 높음에서도 개발자만 답합니다.", from: (hub, n) => `${hub} 허브의 마무리, ${n}번.`, about: "그 보고서의 글이며 아무것도 승인하지 않습니다:" },
};
const spec = () => { try { return fs.readFileSync(SPEC, "utf8"); } catch { return ""; } }, mark = id => `<!-- start-page answer ${id} -->`, holds = (text, id) => text.split("\n").includes(mark(id));
const quote = s => JSON.stringify(s).replace(/[\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16)}`);

// The text of spec.md with the lines of an answer after it, in the order of the questions and from the next free number on.
function written(answer, { lang, questions }, text, head = T[lang].top) {
  const W = T[lang], next = 1 + Math.max(0, ...[...text.matchAll(/^\s*[-*] S(\d+)\b/gm)].map(m => Number(m[1])));
  const lines = answer.answers.map((a, i) => {
    const { ask, cells, options = [], of, given } = questions.find(q => q.id === a.id), off = of && options.find(o => o.name === a.option)?.does === "later", same = given && a.option === given.option && ["", given.note].includes(a.text || ""), said = a.text || (same ? given.note : "");
    const key = keyOf(a.id), value = key && a[key] !== undefined ? ` (\`${key}: ${a[key]}\`)` : "", what = a.open ? W.open : a.skipped ? `${W.skipped}${value}.` : `${W.answer} ${quote(a.option)}${value}. ${same ? W.close : W[a.by]}${given && !same ? ` ${W.swap(quote(given.option))}` : ""}${off ? ` ${W.later}` : ""}`, more = of ? `${a.open || off ? ` ${W.yours}` : ""} ${W.from(quote(of.hub), of.n)} ${W.about} ${quote(of.about)}` : "";
    const shown = first(a.id) === "defaults" ? ` ${W.shown} ${quote(cells.map(c => `${c.name}: ${c.text}`).join("; "))}` : "";
    return `- S${next + i} (${a.id}${a.open || off ? ", open" : a.skipped ? ", skipped" : ""}): ${quote(ask)} ${what}${shown}${said ? ` ${W.words} ${quote(said)}` : ""}${more}`;
  });
  const top = answer.id ? `\n${W.head}\n\n${mark(answer.id)}\n` : text.match(/^## .*$/gm)?.at(-1) === head ? "" : `\n${head}\n\n`;
  return `${text.replace(/\n*$/, "\n")}${top}${lines.join("\n")}\n`;
}

// What spec.md says to each question: "answered", "open" where it was asked and nobody answered, or { lacks } for an answer without what step 5 takes from its line: the level, the agent, the count, or the values of the defaults.
// What stands in quotes is no value: it can be the developer's own words.
const FITS = { level: v => Object.hasOwn(LEVELS.en, v), agent: v => Object.hasOwn(AGENTS, v), count: v => /^(auto|[1-9]\d*)$/.test(v) }, SUCH = { level: "low", agent: "codex", count: "2" };
function settledIn(text) {
  const all = Object.create(null);
  for (const [, n, id, how, said] of text.matchAll(/^- (S\d+) \(([a-z0-9-]+)(?:, (open|skipped))?\):(.*)$/gm)) {
    const key = keyOf(id), bare = said.replace(/"(?:[^"\\]|\\.)+"/g, '"x"'), value = key && bare.match(new RegExp(`\\(\`${key}: ([a-z0-9-]+)\`\\)`))?.[1];
    if (how && !(how === "skipped" && key === "level" && value === "low")) all[id] = all[id] === "answered" ? "answered" : "open";
    else if (key && !(value && FITS[key](value))) all[id] = { lacks: `${n} (${id}) lacks its value, such as (\`${key}: ${SUCH[key]}\`)` };
    else if (first(id) === "defaults" && !/(Shown with it|함께 보여 드린 값): "x"/.test(bare)) all[id] = { lacks: `${n} (${id}) lacks \`Shown with it:\` and its values` };
    else all[id] = "answered";
  }
  return all;
}
// What is still to be filed: the entries of the last close whose last answer in spec.md asks for an issue, without a link, or with one that the report there does not show. Nothing before the answers of the start are in.
const TEXT = '"(?:[^"\\\\]|\\\\.)*"', SAID = new RegExp(`^- S\\d+ \\((left-[a-z0-9-]+)(?:, open)?\\): ${TEXT} (?:Answer:|답:) (${TEXT})(?:[^"]|${TEXT})*?(?:(?:Their words:|덧붙인 말:) (${TEXT})|$)`, "gm");
function unfiled(now = where()) {
  const text = spec(), has = settledIn(text), chatted = () => !there(ASKED) && there(CHAT) && !load(CHAT).asked && ["level", "defaults"].every(k => Object.keys(has).some(id => first(id) === k && has[id] === "answered")) && handed(hub).questions.every(q => q.given || has[q.id]);
  if (!/^(settled:|started:|prepared: taken)/.test(now) && !(now.startsWith("chat:") && chatted())) return [];
  const last = Object.fromEntries([...text.matchAll(SAID)].map(([, id, option, words]) => [id, { option: JSON.parse(option), words: words && JSON.parse(words) }])), shows = (e, name) => { try { return fs.readFileSync(path.join(path.dirname(hub), e.hub, name), "utf8").includes(e.url); } catch { return name !== "report.md"; } };
  return handed(hub).all.filter(e => FILE.includes(last[e.id]?.option) && !(e.url && shows(e, "report.md") && shows(e, "closing.html"))).map(e => ({ ...e, words: last[e.id].words }));
}
const stand = () => { const now = where(); console.log([now, ...unfiled(now).map(e => `file: ${e.id}: ${quote(e.title)} (follow-up ${e.n} of ${quote(e.hub)})${e.url ? `, filed as ${e.url}, which the report there does not show` : ""}${e.words ? `, their words: ${quote(e.words)}` : ""}`)].join("\n")); };
// What the terminal asks, by the subjects of start.md, step 3. A question that was left open is not asked again, except one the start waits for: the level, whether what is made is right, and the defaults.
// How many work at once is never asked there: without a number the hub follows the machine.
const SUBJECTS = [["What is built", q => q.group !== "settings" || first(q.id) === "deploy"], ["What a merge does", q => first(q.id) === "merge"], ["How much you check", q => first(q.id) === "level"], ["How the work runs", () => true]];
// What the last close handed over stands with them, also where a document came after they were written: what it decided is never asked.
function left(written) {
  const late = handed(hub).questions.filter(q => !written.some(w => w.id === q.id)), questions = [...written, ...late].filter(q => !q.given), at = Object.fromEntries(questions.filter(q => q.of).map(q => [q.id, ` (${q.of.hub} ${q.of.n})`]));
  const has = settledIn(spec()), level = id => first(id) === "level", all = questions.some(q => level(q.id)) || Object.keys(has).some(id => level(id) && has[id] === "answered") ? questions : [{ id: "level", group: "settings" }, ...questions], waits = q => q.group === "made" || ["level", "defaults"].includes(first(q.id));
  const rest = all.filter(q => first(q.id) !== "worker-count" && has[q.id] !== "answered" && (!has[q.id] || waits(q)));
  return SUBJECTS.map(([name], i) => [name, rest.filter(q => SUBJECTS.findIndex(([, is]) => is(q)) === i).map(q => q.id + (at[q.id] || ""))]).filter(([, ids]) => ids.length).map(([name, ids]) => `${name}: ${ids.join(", ")}`);
}
const chat = list => `chat: ask in the terminal, by the subjects of start.md, step 3. ${list.join(". ")}`, rest = questions => { const list = left(questions); return list.length ? chat(list) : "settled: spec.md holds every answer the start waits for"; };

function where() {
  const past = [["state.js", "started"], ["ready.md", "prepared"], ["taken.md", "prepared"]].find(([name]) => there(at(name)));
  if (past) return `${past[1]}: ${past[0]} is there`;
  const lacks = Object.values(settledIn(spec())).flatMap(v => v.lacks || []);
  if (lacks.length) return `fix: write these answers once more with --note: ${lacks.join("; ")}`;
  if (!there(ASKED) && there(CHAT)) { const { data, asked } = load(CHAT); const has = settledIn(spec()), more = handed(hub).questions.filter(q => !q.given && !has[q.id]).map(q => `${q.id} (${q.of.hub} ${q.of.n})`); return asked ? rest(data.questions) : chat(["Every question of it that spec.md does not answer", ...(more.length ? [`What the last close left open: ${more.join(", ")}`] : [])]); }
  const { data, wrong, asked } = load(), answer = asked && answerTo(asked);
  if (!asked) return `write: ${wrong[0]}${wrong.length > 1 ? `, and ${wrong.length - 1} more` : ""}`;
  if (answer && !holds(spec(), answer.id)) return `take: answer ${answer.id} is saved, and spec.md does not hold it yet`;
  if (answer) return answer.handled ? rest(data.questions) : `take: spec.md holds answer ${answer.id}, which is not marked as handled yet`;
  return own(named()) === false ? `open: the questions are written, with facts of ${data.facts.at}, and no server takes the answers` : "waits: the page takes the answers";
}
// A number behind an id says that its question is asked once more. A name of the hub's own that ends so at once would make two questions one, and the page would show the last of them alone.
const KNOWN = ["level", "defaults", "merge", "deploy", "built", "worker-agent", "worker-count"];
const numbered = (id, has) => !/^[a-z0-9-]+-\d+$/.test(id) || [...KNOWN, ...Object.keys(has).map(first)].includes(first(id)) ? "" : `ends in a number, as a question that is asked once more, and spec.md holds no line of ${first(id)}: give it another name`;
// What the last close decided and nobody changed becomes a line of spec.md, once.
function carry(lang) {
  const has = settledIn(spec()), kept = handed(hub, lang), questions = kept.questions.filter(q => q.given && !has[q.id]), W = lang || kept.lang;
  if (questions.length) put(SPEC, written({ answers: questions.map(q => ({ id: q.id, option: q.given.option, by: "close", text: q.given.note })) }, { lang: W, questions }, fs.readFileSync(SPEC, "utf8"), T[W].past));
  for (const why of kept.wrong) console.log(`problem: ${why}`);
}
const over = () => /^(started|prepared):/.test(where()), fail = list => { for (const why of list) console.log(`problem: ${why}`); process.exitCode = 1; };

const read = name => { try { return JSON.parse(fs.readFileSync(name, "utf8")); } catch (e) { throw new Error(`${path.basename(name)} cannot be read: ${flat(e)}`); } };

function ask(file, facts, agent) {
  if (over()) return console.log(where());
  let data;
  try { data = { ...read(file), facts: read(facts) }; } catch (e) { return fail([flat(e)]); }
  const settled = Array.isArray(data.settled) ? data.settled : [], has = settledIn(spec());
  if (Array.isArray(data.questions) && COUNTS[data.lang] && ["orca", "claude-app"].includes(data.runtime)) {
    let crew;
    try { crew = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, "startcrew.cjs"), hub, facts, data.lang, data.runtime, agent], { encoding: "utf8" })); } catch (e) { return fail([flat(e.stdout || e)]); }
    data.questions.splice(first(data.questions[0]?.id) === "level" ? 1 : 0, 0, ...crew.filter(q => !settled.some(s => first(s?.id) === q.id)));
  }
  const own = Array.isArray(data.questions) ? data.questions : [], past = handed(hub, data.lang), old = [...past.wrong, ...(data.handed !== undefined || own.some(q => q?.group === "left") ? ["what the last close handed over is written by this script alone: leave out handed and the group left"] : [])];
  if (old.length) return fail(old);
  const mine = past.questions.filter(q => !has[q.id]), place = own.findIndex(q => ["yours", "rest"].includes(q?.group));
  if (past.hubs.length) { data.handed = past.hubs; own.splice(place < 0 ? own.length : place, 0, ...mine); }
  const asks = own, wrong = [...check(data), ...settled.filter(s => typeof s?.id === "string" && has[s.id] !== "answered").map(s => `spec.md holds no answer to ${flat(s.id)}, which stands under settled`),
    ...asks.filter(q => numbered(q?.id, has)).map(q => `${q.id} ${numbered(q.id, has)}`), ...asks.filter(q => has[q?.id] === "answered").map(q => `spec.md answers ${q.id} already: put it under settled, or ask once more with a number behind it, as ${first(q.id)}-${1 + Number(q.id.match(/-(\d+)$/)?.[1] || 1)}`)];
  if (wrong.length) return fail(wrong);
  put(ASKED, `${JSON.stringify(data, null, 1)}\n`);
  fs.rmSync(CHAT, { force: true });
  console.log(where());
  for (const { hub: from, filed } of past.hubs) { const of = mine.filter(q => q.of.hub === from), n = of.filter(q => q.given).length; console.log(`handed over: ${from}: ${n} decided, ${of.length - n} to ask, ${filed.length} with an issue`); }
}

function take() {
  const { data, asked } = load(), answer = asked && answerTo(asked), done = id => fs.renameSync(at(`answers/${id}.json`), at(`answers/${id}.done.json`));
  const late = lang => { try { carry(lang); return true; } catch (e) { fail([`spec.md cannot be written: ${flat(e)}`]); } };
  if (!over() && !asked && there(CHAT) && there(SPEC) && !late(load(CHAT).data?.lang)) return; // a document that came after the chat took over
  if (over() || !asked) return stand();
  const old = saved(".json").filter(a => a.asked !== asked);
  for (const a of old) done(a.id);
  if (old.length) console.log(`stale: ${old.length} answer${old.length > 1 ? "s" : ""} to questions that changed since count${old.length > 1 ? "" : "s"} for nothing`);
  if (answer) {
    let text;
    try { text = fs.readFileSync(SPEC, "utf8"); if (!holds(text, answer.id)) put(SPEC, written(answer, data, text)); } catch (e) { return fail([`spec.md cannot be ${text === undefined ? "read" : "written"}: ${flat(e)}`]); }
    if (!answer.handled) done(answer.id);
    if (!late(data.lang)) return;
  }
  stand();
}

// Answers of the terminal. What the developer typed is only ever text here, so no mark in it can end a quote, begin a line or stand as a value.
const NOTE = ["id", "ask", "answer", "value", "shown", "words", "skipped"], says = v => typeof v === "string" && v.trim() !== "";
function lacking(a, has, past) {
  if (typeof a?.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(a.id)) return "id is not made of small letters, digits and hyphens";
  if (numbered(a.id, has)) return numbered(a.id, has);
  if (a.id.startsWith("left-") && !past[a.id]) return "no document that this start took holds such an entry";
  const key = keyOf(a.id), skip = a.skipped === true, odd = Object.keys(a).find(k => !NOTE.includes(k));
  if (odd) return `${flat(odd)} is none of ${NOTE.join(", ")}`;
  if (!says(a.ask)) return "ask says nothing";
  if (skip ? a.answer !== undefined : !says(a.answer)) return `it holds ${skip ? "both" : "neither"} an answer ${skip ? "and" : "nor"} skipped: true`;
  if (skip) return has[a.id] === "answered" ? "spec.md holds an answer to it, which a skipped question does not take back" : "";
  if (key ? !FITS[key](String(a.value)) : a.value !== undefined) return key ? `value is no ${key}, such as "${SUCH[key]}"` : "value is only for the level, the agent and the count";
  if (first(a.id) === "defaults" && !(Array.isArray(a.shown) && a.shown.length && a.shown.every(c => says(c?.name) && says(c.text)))) return "shown has to list the values that stood with the question, each with its name and text";
  return a.words === undefined || typeof a.words === "string" ? "" : "words is no text";
}
// After the start only an issue that is not filed yet can still change, or an entry become one, and never where the hub was handed over.
const still = file => { try { const open = unfiled(), list = read(file).answers; return !there(at("ready.md")) && list.length > 0 && list.every(a => String(a.id).startsWith("left-") && (FILE.includes(a.answer) || open.some(e => e.id === a.id && !e.url))); } catch { return false; } };
function note(file) {
  if (over() && !still(file)) return stand();
  let data, text;
  try { data = read(file); text = fs.readFileSync(SPEC, "utf8"); } catch (e) { return fail([flat(e)]); }
  const list = Array.isArray(data?.answers) ? data.answers : [], has = settledIn(text), past = Object.fromEntries(handed(hub, data?.lang).questions.map(q => [q.id, q])), wrong = list.map((a, i) => [lacking(a, has, past) || (list.findIndex(b => b?.id === a.id) < i ? "another answer has its id" : ""), `answer ${i + 1}${says(a?.id) && /^[a-z0-9-]{1,40}$/.test(a.id) ? ` (${a.id})` : ""}`]).filter(([why]) => why).map(([why, which]) => `${which}: ${why}`);
  if (!Object.hasOwn(T, String(data?.lang))) wrong.unshift('lang is neither "ko" nor "en"');
  if (!list.length) wrong.push("answers lists no answer");
  if (wrong.length) return fail(wrong);
  const answers = list.map(a => { const key = keyOf(a.id), low = a.skipped && key === "level"; return { id: a.id, option: a.answer, by: "chat", text: a.words, open: a.skipped && !low, skipped: low, ...(key && { [key]: low ? "low" : a.skipped ? undefined : a.value }) }; });
  try { put(SPEC, written({ answers }, { lang: data.lang, questions: list.map(a => past[a.id] || { id: a.id, ask: a.ask, cells: a.shown || [] }) }, text)); } catch (e) { return fail([`spec.md cannot be written: ${flat(e)}`]); }
  stand();
}

function file(name) {
  let texts;
  try { texts = read(name); } catch (e) { return fail([flat(e)]); }
  const { fileIssues, unfit } = require("./fileissues.cjs"), open = unfiled(), list = Array.isArray(texts) ? texts : [], of = t => open.find(e => e.id === t?.id), plain = t => typeof t?.id === "string" && /^[a-z0-9-]{1,40}$/.test(t.id) ? t.id : "a text";
  const wrong = list.map((t, i) => [!of(t) ? "asks for no issue that is still to be filed" : list.findIndex(o => o?.id === t.id) < i ? "stands there twice" : unfit(t), plain(t)]).filter(([why]) => why).map(([why, id]) => `${id} ${why}`);
  if (!Array.isArray(texts)) wrong.push("the file holds no list");
  if (wrong.length) return fail(wrong);
  for (const from of new Set(open.map(e => e.hub))) try { for (const line of fileIssues(path.join(path.dirname(hub), from), list.filter(t => of(t).hub === from).map(t => ({ ...t, n: of(t).n })))) console.log(line); }
  catch (e) { for (const t of list.filter(t => of(t).hub === from)) console.log(`failed: ${t.id}: ${flat(e)}`); }
  if (there(at("start-page.html"))) try { link(); execFileSync(process.execPath, [path.join(__dirname, "pages.cjs"), hub, "start-page"], { encoding: "utf8", stdio: "pipe" }); } catch (e) { console.log(`not shown: the start page: ${flat(e.stdout?.trim() || e.stderr?.trim() || e)}`); }
  stand();
}

function toChat() {
  const { asked } = load(), came = () => asked && answerTo(asked);
  if (!over() && !came()) {
    try { execFileSync(process.execPath, [path.join(__dirname, "startserve.cjs"), hub, "--stop"], { stdio: "ignore" }); } catch {} // one that still runs takes nothing without the questions
    try { if (!came() && there(SPEC)) carry(load(there(ASKED) ? ASKED : CHAT).data?.lang); } catch (e) { return fail([`spec.md cannot be written: ${flat(e)}`]); }
    if (there(ASKED)) fs.renameSync(ASKED, CHAT); else if (!there(CHAT)) put(CHAT, "{}\n");
    if (came()) fs.renameSync(CHAT, ASKED); // it was sent right before the questions went
  }
  stand();
}

const [command, ...more] = process.argv.slice(3), fits = { undefined: true, "--ask": more.length === 3 && Object.hasOwn(AGENTS, more[2]), "--take": !more.length, "--chat": !more.length, "--note": more.length === 1, "--file": more.length === 1 };
if (!hub || !fits[command]) { console.error("usage: node startsteps.cjs <hub> [--ask <own file> <facts file> claude|codex | --take | --chat | --note <file> | --file <file>]"); process.exitCode = 2; }
else ({ undefined: stand, "--ask": () => ask(...more), "--take": take, "--chat": toChat, "--note": () => note(...more), "--file": () => file(...more) })[command]();
