#!/usr/bin/env node
"use strict";
// The steps of a start between the questions of start-page.json and spec.md: references/start-page.md says when the hub runs each. Everything it says comes from the files of the hub folder, so a session that was cut off,
// or that took the hub over, finds the same as the one before it.
//   node <this skill's folder>/scripts/startsteps.cjs <hub>      prints where the start stands, as one line that begins with one of the words below, and changes nothing
//   --ask <own file> <facts file> claude|codex   writes start-page.json: what the hub wrote into <own file>, the facts as startfacts.cjs printed them into <facts file>, and after the level the two questions of startcrew.cjs,
//                 where claude|codex is the agent the hub runs on. It writes nothing that does not fit, and no answer under `settled` that spec.md does not hold
//   --take        puts the saved answer into spec.md, and only then marks it as handled. An answer to questions that changed since is marked and counts for nothing. A second time changes nothing
//   --chat        ends the page for this start: its server, and its questions, which become start-page.chat.json, so that the page can take no answer beside the terminal. An answer that came first counts
// The last three print the same line once they are done.
//   write:     no questions are there, or they do not fit: why       open:      they are written, and no server takes the answers       waits:    a server takes them, and none came
//   take:      an answer waits for --take       chat:      the terminal has to ask, and what       settled:  spec.md holds all the start waits for
//   fix:       lines of spec.md lack what a later step takes from them, and nothing goes on before they have it
//   prepared:  ready.md or taken.md is there, and handover.md goes on       started:   state.js is there, and the start is over
// A line of spec.md: - S<n> (<id of the question>): "<question>" Answer: "<option>" (`level: low`). <who chose it> Their words: "<words>"      with the level, agent or count for a script where the question has one, and for "defaults" the values that stood there
//   One that was left open is - S<n> (<id>, open): and says so, and a level that was skipped in the terminal, which is low, - S<n> (level, skipped):. The last line of an id holds. Each text stands in quotes as JSON writes it, on the one line, so that no text of a question or an answer begins a line of its own.
// Exit 0, 1 with a `problem:` line for each thing that is wrong, and then nothing was changed, or 2 for a wrong use.
const fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");
const { load, check, saved, answerTo, own, named, put, AGENTS, COUNTS, LEVELS, first, keyOf, hub, ASKED } = require("./startserve.cjs");

const at = name => path.join(hub, name), SPEC = path.join(hub, "spec.md"), CHAT = path.join(hub, "start-page.chat.json"), there = file => fs.existsSync(file), flat = e => String(e.message || e).replace(/\s+/g, " ").trim();
const T = {
  en: { head: "## Answers from the start page", answer: "Answer:", self: "The developer chose it.", recommended: "The developer took the recommendation for this question.", bulk: "The developer took the recommendation for several questions at once.", open: "Not answered, so it is no yes.", shown: "Shown with it:", words: "Their words:" },
  ko: { head: "## 시작 화면의 답", answer: "답:", self: "개발자가 직접 골랐습니다.", recommended: "개발자가 이 질문에 허브의 추천을 골랐습니다.", bulk: "개발자가 여러 질문에 허브의 추천을 한 번에 골랐습니다.", open: "답하지 않았으므로 승낙이 아닙니다.", shown: "함께 보여 드린 값:", words: "덧붙인 말:" },
};
const spec = () => { try { return fs.readFileSync(SPEC, "utf8"); } catch { return ""; } }, mark = id => `<!-- start-page answer ${id} -->`, holds = (text, id) => text.split("\n").includes(mark(id));
const quote = s => JSON.stringify(s).replace(/[\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16)}`);

// The text of spec.md with the lines of an answer after it, in the order of the questions and from the next free number on.
function written(answer, { lang, questions }, text) {
  const W = T[lang], next = 1 + Math.max(0, ...[...text.matchAll(/^\s*[-*] S(\d+)\b/gm)].map(m => Number(m[1])));
  const lines = answer.answers.map((a, i) => {
    const key = keyOf(a.id), value = key && a[key] !== undefined ? ` (\`${key}: ${a[key]}\`)` : "", what = a.open ? W.open : `${W.answer} ${quote(a.option)}${value}. ${W[a.by]}`;
    const { ask, cells } = questions.find(q => q.id === a.id), shown = first(a.id) === "defaults" ? ` ${W.shown} ${quote(cells.map(c => `${c.name}: ${c.text}`).join("; "))}` : "";
    return `- S${next + i} (${a.id}${a.open ? ", open" : ""}): ${quote(ask)} ${what}${shown}${a.text ? ` ${W.words} ${quote(a.text)}` : ""}`;
  });
  return `${text.replace(/\n*$/, "\n")}\n${W.head}\n\n${mark(answer.id)}\n${lines.join("\n")}\n`;
}

// What spec.md says to each question: "answered", "open" where it was asked and nobody answered, or { lacks } for an answer without what step 5 takes from its line: the level, the agent, the count, or the values of the defaults.
// What stands in quotes is no value: it can be the developer's own words.
const FITS = { level: v => Object.hasOwn(LEVELS.en, v), agent: v => Object.hasOwn(AGENTS, v), count: v => /^(auto|[1-9]\d*)$/.test(v) }, SUCH = { level: "low", agent: "codex", count: "2" };
function settledIn(text) {
  const all = Object.create(null);
  for (const [, n, id, how, said] of text.matchAll(/^- (S\d+) \(([a-z0-9-]+)(?:, (open|skipped))?\):(.*)$/gm)) {
    const key = keyOf(id), bare = said.replace(/"(?:[^"\\]|\\.)+"/g, '"x"'), value = key && bare.match(new RegExp(`\\(\`${key}: ([a-z0-9-]+)\`\\)`))?.[1];
    if (how && !(how === "skipped" && key === "level" && value === "low")) all[id] ??= "open";
    else if (key && !(value && FITS[key](value))) all[id] = { lacks: `${n} (${id}) lacks its value, such as (\`${key}: ${SUCH[key]}\`)` };
    else if (first(id) === "defaults" && !/(Shown with it|함께 보여 드린 값): "x"/.test(bare)) all[id] = { lacks: `${n} (${id}) lacks \`Shown with it:\` and its values` };
    else all[id] = "answered";
  }
  return all;
}
// What the terminal asks, by the subjects of start.md, step 3. A question that was left open is not asked again, except one the start waits for: the level, whether what is made is right, and the defaults.
// How many work at once is never asked there: without a number the hub follows the machine.
const SUBJECTS = [["What is built", q => q.group !== "settings" || first(q.id) === "deploy"], ["What a merge does", q => first(q.id) === "merge"], ["How much you check", q => first(q.id) === "level"], ["How the work runs", () => true]];
function left(questions) {
  const has = settledIn(spec()), level = id => first(id) === "level", all = questions.some(q => level(q.id)) || Object.keys(has).some(id => level(id) && has[id] === "answered") ? questions : [{ id: "level", group: "settings" }, ...questions], waits = q => q.group === "made" || ["level", "defaults"].includes(first(q.id));
  const rest = all.filter(q => first(q.id) !== "worker-count" && has[q.id] !== "answered" && (!has[q.id] || waits(q)));
  return SUBJECTS.map(([name], i) => [name, rest.filter(q => SUBJECTS.findIndex(([, is]) => is(q)) === i).map(q => q.id)]).filter(([, ids]) => ids.length).map(([name, ids]) => `${name}: ${ids.join(", ")}`);
}
const chat = list => `chat: ask in the terminal, by the subjects of start.md, step 3. ${list.join(". ")}`, rest = questions => { const list = left(questions); return list.length ? chat(list) : "settled: spec.md holds every answer the start waits for"; };

function where() {
  const past = [["state.js", "started"], ["ready.md", "prepared"], ["taken.md", "prepared"]].find(([name]) => there(at(name)));
  if (past) return `${past[1]}: ${past[0]} is there`;
  const lacks = Object.values(settledIn(spec())).flatMap(v => v.lacks || []);
  if (lacks.length) return `fix: correct these lines of spec.md first: ${lacks.join("; ")}`;
  if (!there(ASKED) && there(CHAT)) { const { data, asked } = load(CHAT); return asked ? rest(data.questions) : chat(["Every question of it that spec.md does not answer"]); }
  const { data, wrong, asked } = load(), answer = asked && answerTo(asked);
  if (!asked) return `write: ${wrong[0]}${wrong.length > 1 ? `, and ${wrong.length - 1} more` : ""}`;
  if (answer && !holds(spec(), answer.id)) return `take: answer ${answer.id} is saved, and spec.md does not hold it yet`;
  if (answer) return answer.handled ? rest(data.questions) : `take: spec.md holds answer ${answer.id}, which is not marked as handled yet`;
  return own(named()) === false ? `open: the questions are written, with facts of ${data.facts.at}, and no server takes the answers` : "waits: the page takes the answers";
}
const over = () => /^(started|prepared):/.test(where()), fail = list => { for (const why of list) console.log(`problem: ${why}`); process.exitCode = 1; };

function ask(file, facts, agent) {
  if (over()) return console.log(where());
  const read = name => { try { return JSON.parse(fs.readFileSync(name, "utf8")); } catch (e) { throw new Error(`${path.basename(name)} cannot be read: ${flat(e)}`); } };
  let data;
  try { data = { ...read(file), facts: read(facts) }; } catch (e) { return fail([flat(e)]); }
  const settled = Array.isArray(data.settled) ? data.settled : [], has = settledIn(spec());
  if (Array.isArray(data.questions) && COUNTS[data.lang] && ["orca", "claude-app"].includes(data.runtime)) {
    let crew;
    try { crew = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, "startcrew.cjs"), hub, facts, data.lang, data.runtime, agent], { encoding: "utf8" })); } catch (e) { return fail([flat(e.stdout || e)]); }
    data.questions.splice(first(data.questions[0]?.id) === "level" ? 1 : 0, 0, ...crew.filter(q => !settled.some(s => first(s?.id) === q.id)));
  }
  const wrong = [...check(data), ...settled.filter(s => typeof s?.id === "string" && has[s.id] !== "answered").map(s => `spec.md holds no answer to ${flat(s.id)}, which stands under settled`)];
  if (wrong.length) return fail(wrong);
  put(ASKED, `${JSON.stringify(data, null, 1)}\n`);
  fs.rmSync(CHAT, { force: true });
  console.log(where());
}

function take() {
  const { data, asked } = load(), answer = asked && answerTo(asked), done = id => fs.renameSync(at(`answers/${id}.json`), at(`answers/${id}.done.json`));
  if (over() || !asked) return console.log(where());
  const old = saved(".json").filter(a => a.asked !== asked);
  for (const a of old) done(a.id);
  if (old.length) console.log(`stale: ${old.length} answer${old.length > 1 ? "s" : ""} to questions that changed since count${old.length > 1 ? "" : "s"} for nothing`);
  if (answer) {
    let text;
    try { text = fs.readFileSync(SPEC, "utf8"); if (!holds(text, answer.id)) put(SPEC, written(answer, data, text)); } catch (e) { return fail([`spec.md cannot be ${text === undefined ? "read" : "written"}: ${flat(e)}`]); }
    if (!answer.handled) done(answer.id);
  }
  console.log(where());
}

function toChat() {
  const { asked } = load(), came = () => asked && answerTo(asked);
  if (!over() && !came()) {
    try { execFileSync(process.execPath, [path.join(__dirname, "startserve.cjs"), hub, "--stop"], { stdio: "ignore" }); } catch {} // one that still runs takes nothing without the questions
    if (there(ASKED)) fs.renameSync(ASKED, CHAT); else if (!there(CHAT)) put(CHAT, "{}\n");
    if (came()) fs.renameSync(CHAT, ASKED); // it was sent right before the questions went
  }
  console.log(where());
}

const [command, ...more] = process.argv.slice(3), fits = { undefined: true, "--ask": more.length === 3 && Object.hasOwn(AGENTS, more[2]), "--take": !more.length, "--chat": !more.length };
if (!hub || !fits[command]) { console.error("usage: node startsteps.cjs <hub> [--ask <own file> <facts file> claude|codex | --take | --chat]"); process.exitCode = 2; }
else ({ undefined: () => console.log(where()), "--ask": () => ask(...more), "--take": take, "--chat": toChat })[command]();
