#!/usr/bin/env node
"use strict";
// Writes what was decided at a hub's close into one hand-over document, for the session that goes on: handover.json for a script and
// handover.md for a person, with the same in both. The hub runs it before it closes (references/cleanup.md, "The hand-over").
//   node <this skill's folder>/scripts/handover.cjs <hub folder>
// It reads report.json for what was left and decided, state.js for the title, the repo and the language, and the first line of spec.md, which
// says whether the hub is a stage. An entry of `followUps` in report.json may hold
//   answer: { option, by, note }   option: the name of one of the entry's options. by: "self", the developer chose it, or "recommended", they
//                                  took what the hub recommends. note: their own words, or ""
// Without an answer nobody answered, which is never a yes. handover.json holds
//   feature, repo, lang, date, from (the hub's folder name), report
//   begin     { slug, claude, codex }   the line to type in a new session of each client. slug is a name no folder beside the hub has. In a stage hub
//             next holds what report.json says of the stages that can start, "" after the last one: a stage that starts takes the document as well
//   work      how many entries lead to work
//   entries   each follow-up as report.json has it, with found (its records), answer ({ option, does, text, by, note } or null) and state:
//             "work" | "none" | "later" (put off, not decided) | "open" (nobody answered) | "done" (it has an issue)
// Exit 0: "ok: handover.md: <n> to do, <n> put off, <n> not answered". A second run with the same data writes nothing.
// Exit 2: "cannot hand over: <reason>"; no file changed.
const fs = require("node:fs");
const path = require("node:path");
const { run, writeTemp, rename } = require("./statefile.cjs");

const DOES = ["work", "none", "later"], BY = ["self", "recommended"];
const WORDS = {
  en: {
    title: (f, date) => `${f}: hand-over (${date})`, repo: "Repo", report: "Report", work: n => `Left to do: ${n}`, part: (name, n) => `${name} (${n})`, nothing: "Nothing is left.",
    begin: (b, stage) => `How to begin: ${stage ? "a stage that starts takes this by itself. To go on without one, " : ""}in a new session, type ${b.claude} (in Codex: ${b.codex})`, next: "The next stage", last: "No stage follows.",
    later: name => `Not decided, put off: ${name}`, open: "Not decided, nobody answered", undecided: "Nothing is decided here: the next start has to ask.", done: "Done, it has an issue",
    place: "Place", issue: "Issue", note: "The developer's words", by: "It follows the hub's recommendation.", sets: "What happens",
  },
  ko: {
    title: (f, date) => `${f}: 인계 (${date})`, repo: "저장소", report: "보고서", work: n => `이어서 할 일: ${n}건`, part: (name, n) => `${name} (${n}건)`, nothing: "남은 일이 없습니다.",
    begin: (b, stage) => `시작하는 법: ${stage ? "단계를 시작하면 그 세션이 이 문서를 이어받습니다. 단계 없이 이어 가려면 " : ""}새 세션에서 ${b.claude} (Codex에서는 ${b.codex})`, next: "다음 단계", last: "이어지는 단계가 없습니다.",
    later: name => `미결, 나중으로 미룸: ${name}`, open: "미결, 답이 없음", undecided: "아직 정한 것이 없습니다. 다음에 시작할 때 다시 여쭤야 합니다.", done: "끝남, 이슈가 있음",
    place: "위치", issue: "이슈", note: "개발자가 남긴 말", by: "허브의 추천을 따른 답입니다.", sets: "이렇게 됩니다",
  },
};

const cannot = why => { throw Error(why); };
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const said = v => typeof v === "string" && v.trim() !== "";
const flat = s => String(s ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim();
const code = s => `\`${flat(s).replace(/`/g, "'")}\``;
// A text of the report in one line of Markdown, for GitHub and for doc.html, which knows no backslash: a space keeps a link and a tag from
// opening, and an address stands as code. What is written as code stays, unless its marks could pair with others than their own.
function plain(s) {
  const text = flat(s), paired = !/\\`|``/.test(text) && text.split("`").length % 2;
  const shut = t => t.replace(/\](?=[(\[])/g, "] ").replace(/<(?=[a-z/!?])/gi, "< ").replace(/(?:(?:https?|ftp):\/\/|www\.)[^\s`]*[^\s`.,;:!?)\]'">]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi, "`$&`");
  return paired ? text.split("`").map((t, i) => i % 2 ? `\`${t}\`` : shut(t)).join("") : shut(text.replace(/`/g, "'"));
}

function load(file, parse, missing) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); }
  catch (e) { if (e.code === "ENOENT" && missing !== undefined) return missing; cannot(e.code === "ENOENT" ? `there is no ${path.basename(file)}${file.endsWith("report.json") ? ": report.cjs writes it first" : ""}` : `${path.basename(file)} cannot be read (${e.code})`); }
  try { return parse(text); } catch (e) { return cannot(`${path.basename(file)} cannot be read (${e.message})`); }
}

// An entry with its records, its answer and where it stands; what does not fit is refused.
function entryOf(e, i, records) {
  const name = `follow-up ${e.n ?? i + 1}`, options = Array.isArray(e.options) ? e.options.filter(isObj) : [], given = e.answer ?? null;
  if (!said(e.title)) cannot(`${name} has no title`);
  let answer = null;
  if (given !== null) {
    if (!isObj(given) || !["string", "undefined"].includes(typeof given.note)) cannot(`${name}: "answer" has to be { option, by, note }`);
    const option = options.find(o => said(o.name) && o.name === given.option);
    if (!option) cannot(`${name}: the answer is "${given.option ?? ""}", and its options are ${options.map(o => `"${o.name}"`).join(", ")}`);
    if (!BY.includes(given.by)) cannot(`${name}: "by" is self or recommended, not "${given.by ?? ""}"`);
    if (!DOES.includes(option.does)) cannot(`${name}: the option "${option.name}" does not say what it leads to: work, none or later`);
    answer = { option: option.name, does: option.does, text: option.text || "", by: given.by, note: given.note || "" };
  }
  const found = (Array.isArray(e.of) ? e.of : []).filter(id => isObj(records) && isObj(records[id])).map(id => ({ id, ...records[id] }));
  return { ...e, n: e.n ?? i + 1, options, found, answer, state: said(e.issue) ? "done" : answer ? answer.does : "open" };
}

function markdown(d, w) {
  const b = { claude: code(d.begin.claude), codex: code(d.begin.codex) }, { next } = d.begin;
  const md = [`# ${plain(w.title(d.feature, d.date))}`, [`- ${w.repo}: ${plain(d.repo)}`, `- ${w.report}: [${d.report}](${d.report})`, ...(next === undefined ? [] : [`- ${w.next}: ${next ? plain(next) : w.last}`]), `- ${w.begin(b, next)}`, `- ${w.work(d.work)}`].join("\n")];
  const part = (title, lead, entries, more) => {
    if (entries.length) md.push(`## ${w.part(plain(title), entries.length)}`, ...(lead ? [lead] : []), entries.map(e => [`- **${e.n}. ${plain(e.title)}**: ${plain(e.text)}`,
      ...[...new Set(e.found.map(f => f.place).filter(said))].map(p => `${w.place}: ${code(p)}`), ...(e.answer && said(e.answer.note) ? [`${w.note}: ${plain(e.answer.note)}`] : []), ...more(e)].join("\n  - ")).join("\n"));
  };
  // The options in the order in which the entries offer them, each by its name and by what it leads to.
  const key = o => JSON.stringify([o.name ?? o.option, o.does]), all = new Map(d.entries.flatMap(e => e.options).map(o => [key(o), o]));
  const chosen = o => d.entries.filter(e => e.state === o.does && key(e.answer) === key(o)), of = later => [...all.values()].filter(o => (o.does === "later") === later);
  for (const o of of(false)) {
    const entries = chosen(o), same = entries.every(e => e.answer.text === entries[0].answer.text);
    part(o.name, same && entries.length ? `${w.sets}: ${plain(entries[0].answer.text)}` : "", entries, e => [...(same ? [] : [`${w.sets}: ${plain(e.answer.text)}`]), ...(e.answer.by === "recommended" ? [w.by] : [])]);
  }
  for (const o of of(true)) part(w.later(o.name), w.undecided, chosen(o), () => []);
  part(w.open, w.undecided, d.entries.filter(e => e.state === "open"), () => []);
  part(w.done, "", d.entries.filter(e => e.state === "done"), e => [`${w.issue}: ${/^https:\/\/[^\s<>()`]+$/.test(e.issue.trim()) ? e.issue.trim() : plain(e.issue)}`]);
  if (!d.entries.length) md.push(w.nothing);
  return md.join("\n\n") + "\n";
}

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0] || args[0].startsWith("--")) cannot("usage: handover.cjs <hub folder>");
  const hub = path.resolve(args[0]), from = path.basename(hub), at = name => path.join(hub, name);
  if (fs.existsSync(at("handover.taken"))) cannot("a session took this document (handover.taken) and goes by what it read, so no file changes: put a new answer into report.json, and tell the developer to say it there");
  const state = load(at("state.js"), text => run(text).HUB_STATE), report = load(at("report.json"), JSON.parse), stage = load(at("spec.md"), text => /^\uFEFF?Project:/.test(text), false);
  if (!isObj(state)) cannot("state.js sets no HUB_STATE");
  if (!isObj(report) || !Array.isArray(report.followUps) || !report.followUps.every(isObj)) cannot('report.json holds no list of "followUps"');
  const entries = report.followUps.map((e, i) => entryOf(e, i, report.records));
  if (stage && typeof report.next !== "string") cannot("report.json does not say which stages can start next");
  const next = stage ? report.next.trim() : "";
  let slug = "";
  for (let k = 1; !slug || fs.existsSync(path.join(path.dirname(hub), slug)); k++) slug = `${from}-next${k > 1 ? `-${k}` : ""}`;
  const now = new Date(), day = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const data = { feature: state.title || report.feature || from, repo: state.repo || "", lang: state.lang === "en" ? "en" : "ko", date: day, from, report: "report.md",
    begin: { slug, claude: `/vera-canary:hub ${slug}`, codex: `$vera-canary:hub ${slug}`, ...(stage ? { next } : {}) }, work: entries.filter(e => e.state === "work").length, entries };
  // The date is the one of the first run with this data: a run on another day changes nothing.
  const old = load(at("handover.json"), text => { try { return JSON.parse(text); } catch { return null; } }, null);
  if (isObj(old) && JSON.stringify({ ...data, date: old.date }) === JSON.stringify(old)) data.date = old.date;
  const files = Object.entries({ "handover.md": markdown(data, WORDS[data.lang]), "handover.json": JSON.stringify(data, null, 1) + "\n" }).filter(([name, text]) => load(at(name), was => was, null) !== text), temps = [];
  try { for (const [file, tmp] of files.map(([name, text]) => [at(name), writeTemp(at(name), text, temps)])) rename(tmp, file); }
  catch (e) { for (const tmp of temps) fs.rmSync(tmp, { force: true }); throw e; }
  const count = state => entries.filter(e => e.state === state).length;
  console.log(`ok: handover.md: ${data.work} to do, ${count("later")} put off, ${count("open")} not answered`);
}

try { main(); }
catch (e) { console.log(`cannot hand over: ${flat(e.message)}`); process.exitCode = 2; }
