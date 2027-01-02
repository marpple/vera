#!/usr/bin/env node
"use strict";
// Takes the developer's answers on the start page before a hub runs: a small server for one hub folder, which holds what the page sends against what was asked and
// saves it once for the hub to read. sync.cjs cannot do it: it needs a state.js and a Run, and a folder with a state.js is a start that has ended.
//   node <this skill's folder>/scripts/startserve.cjs <hub> <command>
//   --start                 starts the server as a process of its own and returns once it takes answers. One that runs already stays as it is
//   --feedback [--follow]   prints the saved answers that are not handled yet, as a JSON list, the oldest first. --follow waits until there is one: in Claude Code
//                           as a background command, whose end wakes the session, in Codex in the foreground. While start-page.json does not fit, both name that
//                           in place of a list, --follow once it lasted 10 seconds
//   --answered <id>...      marks them as handled: answers/<id>.json becomes <id>.done.json, and --feedback never lists it again
//   --stop                  ends the server of this folder and no other process
//
// What is asked, <hub>/start-page.json. The hub writes it, and nobody else changes it.
//   lang, runtime   "ko" or "en"; "orca" or "claude-app", as in state.js
//   questions       [{ id, group, name, ask, text, cells, options: [{ name, text }], recommend, why, words, bulk }], in the order they are asked, which is the order of their groups
//     id            small letters, digits and hyphens. "level" is the autonomy level and "merge" what a merge sets off, and no other question has one of these two. An id with a number behind it, as "merge-2", is asked once more and follows every rule of its first form
//     group         "settings" what every start settles, "made" whether what is made is right, "left" what the last close handed over, "yours" a decision the developer judges themselves, "rest" one where the recommendation will do
//     name          what the question is about, in one or two short words: it stands beside the number
//     ask, text     the question, and what it is about in a sentence or two
//     cells         [{ name, text, mark }], the small texts they judge by, or none. mark, where there is one: "seen" reproduced, "calc" calculated, "none" not confirmed, "fact" a fact
//     options       the answers to choose from, each with a name of its own and, in text, what it leads to. Those of "level" are the four levels, each once, as { level, name } and nothing else: level is "very-low",
//                   "low", "medium" or "high", name what LEVELS below calls it in the language of the page, which says by itself what each leads to
//                   "worker-agent" and "worker-count" are the agent the workers run on and how many work at once, and startcrew.cjs writes both. An option of the first is { agent, state, name, text }: "claude" and "codex", and how it
//                   stands by the facts beside the questions (`standing` below). One of SHUT is shown and never an answer. One of the second is { count, name, text }: "auto", then 1 to 5; beside them stand now and carries, what
//                   "auto" comes to on this computer now and how many it carries, or null for both. A count above carries is an answer like the others and is never lowered
//     recommend     the name of the option the hub recommends, and in `why` the reason. "" for "worker-agent" alone, where no agent can work: then nothing answers it, and bulk is false
//     words         true when words of the developer's own may stand with the answer. Never true for "level"
//     bulk          true when one press on several questions may answer it, by the recommendation. Never true for "level" and "merge"
//     of, given     of a question of "left" alone, which startleft.cjs writes and nobody else: where it is from, and { option, note }, what the close decided. One with `given` is shown with that answer, `bulk` is false, and the
//                   page opens it for another answer only by a press of its own
//   repo, title, lead          the repo, what the hub makes in a few words, and in a sentence
//   made, notMade, touches     [{ title, text }]: what is made, what is not made this time, and the facts that touch the development. Each may be an empty list
//   facts                      what startfacts.cjs printed, as it is, also where a fact was not read
//   settled                    [{ id, name, option, text }], where something was settled before the page: what was answered already, each with the id its question would have. It is shown and not asked
//   handed                     [{ hub, name, filed }], the hubs that handed something over, by startleft.cjs: what stands there has its issue and is not asked
//   Whatever else a later page shows stands beside these, under any other name, at the top or in a question. What the developer judges an answer by belongs into its
//   question: an answer counts for `questions` as the page showed them, with every word in them, and for nothing at the top, which may change meanwhile. Several
//   things settled in one ticket are a question each. `plan`, at the top, is kept for the work plan, which another session may write once the answers are in.
//
// What the page sends, all at once: POST /answer { token, asked, answers }, with each question once, and no content type of its own (a file: page would have to ask first).
//   { id, option, by, text }   by "self" they chose it, by "recommended" a press took the recommendation for this question, by "bulk" for several. "level" is answered by "self" alone. text: their words, or ""
//                              by "close" they left what the last close decided as it was: option is the one of `given`, text is "", and the saved answer gets the words of `given`. A question with `given` is never sent as open
//   { id, open: true, text }   nobody answered it: it is no yes, whatever the words say
// It gets 201 { id }, or { why }, and then nothing was saved. 409: "changed" the questions did, "sent" they have an answer, "started" state.js is there, "form" start-page.json does
//   not fit, "missing" a question is, or stands twice; with the id of the question: "option", "bulk", "words". 403 "host", "origin", "token"; 400 "request", 405 "method", 413 "size", 500 "save".
// An answer is saved as <hub>/answers/<id>.json, { id, at, kind: "start", asked, answers }, and never written again. For a script that reads no language, the one to "level" also holds the level, the one to "worker-agent" the agent and the one to "worker-count" the count, each as its option does. `stale` in the list of --feedback: the questions changed since, so it answers nothing.
// What the page reads, <hub>/start-page.js: window.START_PAGE = { at, port, token, asked, answer, links }: when it was written, every 5 seconds; where to send; the hash of the questions as
//   they are now, none while the form does not fit; and the answer they have, with `handled`; once they have one, the link of each issue of what the last close handed over, by the id of its question (startleft.cjs), for a page that is open. Once the start or the server ended, `ended` stands in place of port and token: "started", "stopped", "nobody" or "lost", and
//   `dashboard` says whether dashboard.html was there when the server ended.
//
// The server listens on 127.0.0.1. On the Claude app, where no page opens from file://, it also serves the folder's .html, .js and .md files, start-page.html for /. It ends when state.js and dashboard.html are there or the folder
// is gone, and after 72 hours in which the hub wrote nothing and no answer came: a start left on a Friday evening can be answered on Monday morning, and its facts are old after that.
// So long it waits for a session that lives. It ends once the one that ran --start last is gone for longer than it may (owner.cjs): start-page.owner names it, and a session that goes on with the start becomes it by --start.
//   started: pid <n>[, <address>], running: ..., stopped: ..., not ended: ..., none: ..., answered: <id>      exit 0
//   problem: <what>        one line for each thing that does not fit start-page.json, or that --answered does not know: exit 1. Nothing was started or listed
//   not ended: pid <n> is another program ...   it was given the words of the server and lives on: exit 1
//   usage: ...             exit 2
//   cannot serve: <why>    no server can run here, or ended: <what>, none runs any more for --follow: exit 3, and the hub asks in the terminal
//   ended: the session ... --follow alone, once the session that started it is gone (owner.cjs): exit 4, and nobody reads it
const crypto = require("node:crypto"), fs = require("node:fs"), http = require("node:http"), path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const { writeTemp, rename } = require("./statefile.cjs"), { findOwner, ownerToName, ownerGone, OWNER_GONE, alone } = require("./owner.cjs"), { linked } = require("./startleft.cjs");

const VALUES = { level: "level", "worker-agent": "agent", "worker-count": "count" }; // what the saved answer to a question holds beside the words of a language, by its id
const first = id => String(id).replace(/-\d+$/, ""), keyOf = id => Object.hasOwn(VALUES, first(id)) ? VALUES[first(id)] : ""; // the first form of an id, by which every rule goes, here and in startsteps.cjs
const ALONE = ["level", "merge"], BY = ["self", "recommended", "bulk", "close"], WORDS = 2000, BODY = 262144, LIMIT = 10000;
const CYCLE = Number(process.env.VERA_CYCLE_MS) || 5000, NOBODY = Number(process.env.VERA_START_NOBODY_MS) || 72 * 3600000; // the two are for the tests, as VERA_PORT is
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".md": "text/plain; charset=utf-8" };
// The autonomy levels, as the dashboard names them in each language.
const LEVELS = { ko: { "very-low": "매우 낮음", low: "낮음", medium: "중간", high: "높음" }, en: { "very-low": "Very low", low: "Low", medium: "Medium", high: "High" } };
// The two agents a worker can run on, and how many work at once: "auto" follows the room on this computer (splitting.md, "How many workers at once").
const most = (...names) => Object.fromEntries(["auto", 1, 2, 3, 4, 5].map((n, i) => [n, names[Math.min(i, 1)].replace("#", n)]));
const AGENTS = { claude: "Claude Code", codex: "Codex" }, COUNTS = { ko: most("자동", "최대 #명"), en: most("Automatic", "At most #") };
// How an agent stands by the facts: only one that is "ready" was seen to work, and one of SHUT cannot. "barred": on the Claude app every worker is a Claude Code session (claude-app.md).
const SHUT = ["barred", "missing", "signed-out"], standing = (facts, runtime, id, a = facts?.agents?.[id]) => runtime === "claude-app" && id === "codex" ? "barred" : a?.installed === false ? "missing" : a?.signedIn === undefined ? "unread" : a.signedIn ? "ready" : "signed-out";
const said = v => typeof v === "string" && v.trim() !== "", isObj = v => v !== null && typeof v === "object" && !Array.isArray(v), flat = e => String(e.message || e).replace(/\s+/g, " ").trim();
const say = (line, code = 0) => { console.log(line); process.exitCode = code; }, sleep = ms => new Promise(done => setTimeout(done, ms));
const [dir, command, ...rest] = process.argv.slice(2);
let hub = "";
try { hub = fs.statSync(dir).isDirectory() ? fs.realpathSync.native(dir) : ""; } catch {} // none: the usage. native: the name as the disk holds it, since macOS reaches one folder in any letter case
const ASKED = path.join(hub, "start-page.json"), LIVE = path.join(hub, "start-page.js"), PID = path.join(hub, "start-page.pid"), OWNER = path.join(hub, "start-page.owner"), ANSWERS = path.join(hub, "answers"), STATE = path.join(hub, "state.js");

// What the page shows of a fact, and the kind of each: startfacts.cjs says what they are. A fact that was read has all of them, and one that was not has some or none.
const list = of => v => Array.isArray(v) && v.every(of), one = (...of) => v => of.includes(v), flag = one(true, false), none = of => v => v === null || of(v), count = v => Number.isInteger(v) && v >= 0, time = v => said(v) && !Number.isNaN(Date.parse(v)), agent = v => isObj(v) && flag(v.installed) && (v.signedIn === undefined || flag(v.signedIn));
const FACTS = {
  account: { login: said, right: one("admin", "write", "read", "none") }, agents: { claude: agent, codex: agent }, startBranch: { name: said, exists: flag }, head: { sha: none(said), short: none(said), subject: none(said), at: none(time) }, folder: { branch: none(said), tracked: count, untracked: count, unpushed: count },
  ci: { required: list(said), workflows: list(said), lastRun: none(v => isObj(v) && said(v.name) && said(v.conclusion)) }, pullRequests: { count }, vera: { version: said, channel: said, newer: none(said) },
};
const GROUPS = ["settings", "made", "left", "yours", "rest"], MARKS = [undefined, "seen", "calc", "none", "fact"], entry = (...keys) => e => isObj(e) && keys.every(k => said(e[k]));
// What does not fit of what the page shows beside the questions.
function shows(data) {
  const wrong = ["repo", "title", "lead"].filter(k => !said(data[k])).map(k => `${k} says nothing`), facts = data.facts;
  for (const key of ["made", "notMade", "touches"]) {
    if (!Array.isArray(data[key])) wrong.push(`${key} is no list`);
    else data[key].forEach((e, i) => { if (!entry("title", "text")(e)) wrong.push(`${key} ${i + 1} lacks its title or its text`); });
  }
  if (!isObj(facts) || facts.form !== 1 || !time(facts.at)) return [...wrong, "facts is not what startfacts.cjs prints"];
  for (const [key, kinds] of Object.entries(FACTS)) {
    const f = facts[key];
    if (!isObj(f) || !flag(f.ok)) wrong.push(`facts.${key} is no fact`);
    else if (!f.ok && !said(f.why)) wrong.push(`facts.${key} does not say why it was not read`);
    else if (key !== "folder" || f.bare !== true) for (const [k, kind] of Object.entries(kinds)) if (k in f ? !kind(f[k]) : f.ok) wrong.push(`facts.${key}.${k} is missing or of another kind`);
  }
  if (data.handed !== undefined && !list(h => entry("hub", "name")(h) && list(f => said(f.title) && ["option", "note", "url"].every(k => typeof f[k] === "string"))(h.filed))(data.handed)) wrong.push("handed is not what startleft.cjs writes");
  const asked = new Set((Array.isArray(data.questions) ? data.questions : []).map(q => q?.id));
  if (data.settled !== undefined && !Array.isArray(data.settled)) wrong.push("settled is no list");
  else (data.settled || []).forEach((e, i) => { if (!entry("id", "name", "option", "text")(e)) wrong.push(`settled ${i + 1} lacks its id, its name, its option or its text`); else if (asked.has(e.id)) wrong.push(`settled ${i + 1} is asked as well (${e.id})`); });
  return wrong;
}
// What is wrong with the options of the level, or "". Each has to be one of the four, once: what an answer allows hangs on the level, so neither a name of another level nor a text that the page does not show may stand there.
function unlike(options, names) {
  const all = Object.entries(names), is = ([level, name]) => options.filter(o => isObj(o) && o.level === level && o.name === name && Object.keys(o).length === 2).length === 1, each = all.map(([level, name]) => `"${name}" (${level})`);
  return options.length === all.length && all.every(is) ? "" : `its options are not ${each.slice(0, -1).join(", ")} and ${each.at(-1)}, each once and with nothing but its name and its level`;
}
// What is wrong with a question about the workers, or "": its options have to be the ones startcrew.cjs writes, and say of an agent what the facts on the same page say.
function unstaffed(q, { facts, runtime, lang }) {
  const like = wanted => Array.isArray(q.options) && q.options.length === wanted.length && wanted.every((w, i) => isObj(q.options[i]) && Object.entries(w).every(([k, v]) => q.options[i][k] === v));
  if (first(q.id) === "worker-agent") {
    const all = Object.entries(AGENTS).map(([agent, name]) => ({ agent, name, state: standing(facts, runtime, agent) }));
    if (!like(all)) return `its options are not ${all.map(o => `"${o.name}" (${o.agent}, ${o.state})`).join(" and ")}, in this order and as the facts say`;
    return SHUT.includes(all.find(o => o.name === q.recommend)?.state) ? "recommend names an agent that cannot work" : "";
  }
  if (first(q.id) !== "worker-count" || !COUNTS[lang]) return "";
  const { auto, ...many } = COUNTS[lang], whole = v => Number.isInteger(v) && v > 0;
  if (!like([{ count: "auto", name: auto }, ...Object.entries(many).map(([n, name]) => ({ count: Number(n), name }))])) return `its options are not "${auto}" (auto) and "${many[1]}" (1) to "${many[5]}" (5), in this order`;
  if (!(q.now === null && q.carries === null || whole(q.now) && whole(q.carries) && q.now <= q.carries)) return "now and carries are neither two whole numbers, the first not above the second, nor both null";
  return q.recommend === auto ? "" : `recommend is not "${auto}"`;
}
// What does not fit the form, a sentence for each. The id of a question is named only where it is one, so that no text begins a line of its own.
function check(data) {
  if (!isObj(data)) return ["start-page.json holds no object"];
  const wrong = [], ids = new Set();
  if (!["ko", "en"].includes(data.lang)) wrong.push('lang is neither "ko" nor "en"');
  if (!["orca", "claude-app"].includes(data.runtime)) wrong.push('runtime is neither "orca" nor "claude-app"');
  wrong.push(...shows(data));
  if (!Array.isArray(data.questions) || !data.questions.length) return [...wrong, "questions holds no question"];
  data.questions.forEach((q, i) => {
    const named = isObj(q) && typeof q.id === "string" && /^[a-z0-9-]{1,40}$/.test(q.id), no = why => wrong.push(`question ${i + 1}${named ? ` (${q.id})` : ""}: ${why}`);
    if (!isObj(q)) return no("it is no object");
    const kind = first(q.id), key = keyOf(q.id) || ALONE.includes(kind) ? kind : q.id; // of these one page holds one
    if (!named) no("id is not made of small letters, digits and hyphens");
    else if (ids.has(key)) no("another question has its id");
    ids.add(key);
    if (!GROUPS.includes(q.group)) no(`group is none of ${GROUPS.join(", ")}`);
    else if (GROUPS.indexOf(q.group) < GROUPS.indexOf(data.questions[i - 1]?.group)) no("its group stands over the one before it on the page");
    for (const key of ["name", "ask", "text"]) if (!said(q[key])) no(`${key} says nothing`);
    if (!list(c => entry("name", "text")(c) && MARKS.includes(c.mark))(q.cells)) no("cells is no list of names with a text");
    if (first(q.id) === "defaults" && Array.isArray(q.cells) && !q.cells.length) no("cells is empty, and the answer would say nothing of what the defaults are");
    const names = Array.isArray(q.options) ? q.options.map(o => isObj(o) && o.name) : [];
    if (!names.length || !names.every(said)) no("options holds no option, or one without a name");
    else if (new Set(names).size < names.length) no("two of its options have one name");
    const wanted = kind === "level" && LEVELS[data.lang], other = wanted && names.length && unlike(q.options, wanted);
    if (other) no(other);
    if (kind !== "level" && names.length && names.every(said) && !q.options.every(entry("text"))) no("an option says nothing of what it leads to");
    const staff = unstaffed(q, data), idle = kind === "worker-agent" && q.recommend === "" && !staff && q.options.every(o => SHUT.includes(o.state)); // idle: no agent can work
    if (staff) no(staff);
    if (!idle && (!said(q.recommend) || !names.includes(q.recommend))) no("recommend names none of its options");
    if (!said(q.why)) no("why says nothing");
    for (const key of ["words", "bulk"]) if (typeof q[key] !== "boolean") no(`${key} is neither true nor false`);
    if ((ALONE.includes(kind) || idle) && q.bulk === true) no("bulk has to be false: a press on several never answers it");
    if (q.group === "left" ? !(isObj(q.of) && said(q.of.hub) && Number.isInteger(q.of.n) && typeof q.of.about === "string") || q.given !== undefined && !(isObj(q.given) && names.includes(q.given.option) && typeof q.given.note === "string" && q.bulk === false) : q.given !== undefined || q.of !== undefined) no("of and given are not what startleft.cjs writes");
    if (kind === "level" && q.words === true) no("words has to be false: a level takes no words");
  });
  return wrong;
}
// What is asked now: { data, wrong, asked }, where asked is the hash of the questions, and none while the form does not fit.
function load(file = ASKED) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return { wrong: [e.code === "ENOENT" ? "start-page.json is not there" : `start-page.json cannot be read: ${flat(e)}`] }; }
  const wrong = check(data);
  return { data, wrong, ...(wrong.length ? {} : { asked: crypto.createHash("sha256").update(JSON.stringify(data.questions)).digest("hex").slice(0, 32) }) };
}

// A file is put in place whole: a page that reads it, and a command, never see half of it.
function put(file, text) {
  const temps = [];
  try { rename(writeTemp(file, text, temps), file); } finally { for (const tmp of temps) fs.rmSync(tmp, { force: true }); }
}
// The saved answers, the oldest first: ".json" the ones that wait for the hub, ".done.json" the handled ones. The folder is the inbox of every page, and the other answers are for sync.cjs.
function saved(end) {
  let names = [];
  try { names = fs.readdirSync(ANSWERS); } catch {} // none was saved yet
  return names.filter(n => n.endsWith(end) && /^[0-9a-f-]{36}$/.test(n.slice(0, -end.length))).flatMap(n => { try { const a = JSON.parse(fs.readFileSync(path.join(ANSWERS, n), "utf8")); return a.kind === "start" ? [a] : []; } catch { return []; } }).sort((a, b) => a.at - b.at);
}
const answerTo = asked => [".json", ".done.json"].flatMap(end => saved(end).map(a => ({ ...a, handled: end !== ".json" }))).find(a => a.asked === asked);

const named = () => { try { return Number(fs.readFileSync(PID, "utf8").match(/^\d{1,10}$/)) || 0; } catch { return 0; } };
const alive = pid => { try { return pid > 0 && process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; } };
// What ps shows of a process: "" for one that is gone, null when it gives no answer. ps escapes the bytes of a path outside ASCII unless its locale is UTF-8, and macOS reaches one
// folder by its name in NFC or in NFD.
function psOf(pid, field = "command=") {
  if (!alive(pid)) return "";
  const env = { ...process.env, LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" };
  try { return execFileSync("ps", ["-ww", "-p", String(pid), "-o", field], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", env, stdio: ["ignore", "pipe", "ignore"] }).trim().normalize("NFC") || null; }
  catch { return alive(pid) ? null : ""; }
}
const WORDS_OF = `/startserve.cjs ${hub} --serve`.normalize("NFC");
// Whether the process start-page.pid names is the server of this folder: by its command, since after a restart the id can belong to another program. All of it has to be the
// Node program, the script by its whole path, which may be that of another copy of the skill, and this folder: an editor or a tail can be given the same last words. null: that
// cannot be told. Such a process is never ended; when it is the server after all, --start finds that by its token, and after --stop it ends by itself, since start-page.pid does
// not name it any more.
function own(pid) {
  const cmd = psOf(pid), head = cmd?.endsWith(WORDS_OF) ? cmd.slice(0, -WORDS_OF.length) : "", here = ` ${__dirname}`.normalize("NFC");
  if (!head) return cmd === null ? null : false;
  const at = head.endsWith(here) ? head.length - here.length : head.lastIndexOf(" /");
  return at > 0 && isNode(pid, head.slice(0, at));
}
// As sync.cjs tells it, which has to be able to stand alone: tests/canary-start-page.test.cjs compares the two.
function isNode(pid, program) {
  if (program === process.execPath.normalize("NFC") || /^(\/\S*\/)?node$/.test(program)) return true;
  if (!/^\/.*\/node$/.test(program)) return false;
  // The folder of a Node can hold a space, as fnm's does, and so can "/usr/bin/tail -f /x/node". On macOS ps names the program alone as well, also when an update removed it: then
  // the rest are its arguments. On Linux it is a short name without a folder, for a Node the one that its main thread has: node in Node 22, MainThread and then
  // node-MainThread since. One that is like them can be a later Node's.
  const name = psOf(pid, "comm=");
  if (name === program) return true;
  const another = name !== null && (name.includes("/") ? program.startsWith(name + " ") : !/node|mainthread/i.test(name));
  return another ? false : fs.existsSync(program) || null;
}

const keep = said => put(LIVE, `window.START_PAGE = ${JSON.stringify(said)};\n`);
function show(door) {
  const { data, asked } = load(), answer = asked && answerTo(asked), links = answer && data.questions.some(q => q.of) ? linked(hub) : undefined;
  keep({ at: Date.now(), ...door, asked, answer, links });
}
// Issues are filed after the start too, when no server is left to say so: startsteps.cjs --file then puts their links beside what the last one wrote.
function link() {
  const last = shown();
  if (last.at && !own(named())) keep({ ...last, links: linked(hub) });
}
const shown = () => { try { return JSON.parse(fs.readFileSync(LIVE, "utf8").replace(/^.*?= |;\n$/g, "")); } catch { return {}; } };
const address = () => (load().data || {}).runtime === "claude-app" ? `, http://127.0.0.1:${shown().port}/` : "";
// Whether a server answers at the port in start-page.js and knows the token beside it: only the one of this folder does. Asked where ps does not tell.
const answers = () => new Promise(done => {
  const { port, token } = shown();
  if (!port) return done(false);
  const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST", timeout: 2000 }, res => { let text = ""; res.setEncoding("utf8").on("data", d => { text += d; }).on("end", () => done(/"why":"(changed|form|origin|started)"/.test(text))); });
  req.on("timeout", () => req.destroy()).on("error", () => {}).on("close", () => done(false)).end(JSON.stringify({ token }));
});

// Holds what the page sent against the questions, in their order: { answers } as they are saved, or { why, id } of the first that does not fit.
function held(questions, given) {
  const of = questions.map(q => [q, ...(Array.isArray(given) ? given : []).filter(a => isObj(a) && a.id === q.id)]);
  if (!Array.isArray(given) || given.length !== questions.length || of.some(x => x.length !== 2)) return { why: "missing" };
  const answers = [];
  for (const [{ id, options, recommend, words, bulk, given: was }, { open, option, by, text }] of of) {
    const left = open === true, at = options.find(o => o.name === option && !(first(id) === "worker-agent" && SHUT.includes(o.state))), value = keyOf(id);
    if (left ? option !== undefined || by !== undefined || was : !at || !BY.includes(by) || (by === "close" ? option !== was?.option : by !== "self" && option !== recommend)) return { why: "option", id };
    if (by === "bulk" && !bulk) return { why: "bulk", id };
    if (first(id) === "level" && by === "recommended") return { why: "option", id }; // the button that names the level is the only one that sets it
    if (typeof text !== "string" || text.length > WORDS || text && (!words || by === "close")) return { why: "words", id };
    answers.push(left ? { id, open, text } : { id, option, by, text: by === "close" ? was.note : text, ...(value && { [value]: at[value] }) });
  }
  return { answers };
}

// POST /answer, with the checks of POST /answer in sync.cjs.
function take(req, end, token) {
  if (req.method !== "POST") return end(405, { why: "method" });
  let input = "";
  req.setEncoding("utf8").on("data", d => { if (input.length <= BODY) input += d; }).on("end", () => {
    if (input.length > BODY) return end(413, { why: "size" });
    let b;
    try { b = JSON.parse(input); } catch {}
    if (!isObj(b)) return end(400, { why: "request" });
    const mine = Buffer.from(token), given = Buffer.from(typeof b.token === "string" ? b.token : "");
    if (given.length !== mine.length || !crypto.timingSafeEqual(given, mine)) return end(403, { why: "token" });
    const { data, asked } = load();
    if (!asked) return end(409, { why: "form" });
    // An Orca page is a file: tab, whose Origin is "null" or absent; a page of the Claude app is this server's own.
    if (data.runtime === "claude-app" ? req.headers.origin !== `http://${req.headers.host}` : ![undefined, "null"].includes(req.headers.origin)) return end(403, { why: "origin" });
    if (fs.existsSync(STATE)) return end(409, { why: "started" }); // the hub reads none any more
    if (b.asked !== asked) return end(409, { why: "changed" });
    if (answerTo(asked)) return end(409, { why: "sent" });
    const { answers, ...not } = held(data.questions, b.answers);
    if (!answers) return end(409, not);
    const a = { id: crypto.randomUUID(), at: Date.now(), kind: "start", asked, answers };
    try { fs.mkdirSync(ANSWERS, { recursive: true, mode: 0o700 }); put(path.join(ANSWERS, `${a.id}.json`), JSON.stringify(a)); } catch { return end(500, { why: "save" }); }
    end(201, { id: a.id });
  });
}

// The page and the other .html, .js and .md files of the folder, for the Claude app, as sync.cjs serves them beside the dashboard there: by the real path, so that a link in the folder leads to no file outside it.
function page(req, res, name) {
  let file = "";
  try { file = fs.realpathSync(path.join(hub, name || "start-page.html")); } catch {}
  const type = TYPES[path.extname(file)], { data } = load();
  if (req.headers["sec-fetch-site"] === "cross-site") return res.writeHead(403).end();
  if (!data || data.runtime !== "claude-app" || !type || !file.startsWith(hub + path.sep)) return res.writeHead(404).end();
  fs.readFile(file, (e, text) => e ? res.writeHead(404).end() : res.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(text));
}

function serve() {
  const token = crypto.randomBytes(16).toString("hex"), tell = why => process.send(why, () => { if (why) process.exit(3); });
  let door;
  const again = () => { try { show(door); } catch {} }; // what cannot be written now is written at the next look
  const server = http.createServer((req, res) => {
    const end = (status, result) => { if (status === 201) again(); res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...(req.headers.origin === "null" ? { "access-control-allow-origin": "null" } : {}) }).end(JSON.stringify(result)); };
    // Another name that leads to this machine is another site's (DNS rebinding).
    if (!["127.0.0.1", "localhost"].includes(String(req.headers.host || "").replace(/:\d+$/, ""))) return end(403, { why: "host" });
    let name;
    try { name = decodeURIComponent(new URL(`http://x${req.url}`).pathname).slice(1); } catch { return end(400, { why: "request" }); }
    if (name === "favicon.ico") return res.writeHead(204).end(); // a browser asks for it by itself, and notes a 404 as an error
    return name === "answer" ? take(req, end, token) : page(req, res, name);
  });
  const leave = ended => {
    const id = named();
    if (!id || id === process.pid) try { show({ ended: door.ended || ended, dashboard: fs.existsSync(path.join(hub, "dashboard.html")) }); } catch {} // another id: the page is that server's now
    if (id === process.pid) for (const file of [PID, OWNER]) fs.rmSync(file, { force: true });
    process.exit(0);
  };
  const wrote = file => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } }, seen = {};
  server.on("error", e => tell(flat(e))).listen(Number(process.env.VERA_PORT) || 0, "127.0.0.1", () => {
    for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => leave("stopped"));
    try { put(OWNER, process.env.VERA_START_OWNER || "{}"); put(PID, String(process.pid)); show(door = { port: server.address().port, token }); } catch (e) { for (const file of [PID, OWNER]) fs.rmSync(file, { force: true }); return tell(flat(e)); }
    tell("");
    setInterval(() => {
      if (named() !== process.pid) leave("stopped"); // --stop took the id away, the folder is gone, or a server that was started after this one has it
      if (fs.existsSync(STATE)) door = { ended: "started" }; // it takes none any more, and stays until the open page can lead to the dashboard
      if (door.ended && fs.existsSync(path.join(hub, "dashboard.html"))) leave("started");
      if (Date.now() - Math.max(...[PID, ASKED, ANSWERS].map(wrote)) > NOBODY) leave("nobody");
      const asks = wrote(ASKED), lost = alone(OWNER, seen, CYCLE, asks !== seen.asks); // the hub wrote what it asks: a session is at work
      seen.asks = asks;
      if (lost) leave("lost");
      again();
    }, CYCLE);
  });
}

const problems = wrong => wrong.map(why => `problem: ${why}`).join("\n");
async function start() {
  const { wrong } = load(), pid = named(), owner = JSON.stringify({ owner: ownerToName() });
  if (fs.existsSync(STATE)) return say("problem: state.js is there, so this start has ended", 1);
  if (wrong.length) return say(problems(wrong), 1);
  if (pid) put(OWNER, owner); // before the look: a server that runs is this session's from now on, and one that ends in this moment is seen to be gone
  const mine = own(pid);
  if (mine || mine === null && await answers()) return say(`running: pid ${pid}${address()}`);
  // detached: a session of its own, which a signal to the group of the command that ran this does not reach.
  const child = spawn(process.execPath, [__filename, hub, "--serve"], { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"], env: { ...process.env, VERA_START_OWNER: owner } });
  const done = why => { say(why ? `cannot serve: ${why}` : `started: pid ${child.pid}${address()}`, why ? 3 : 0); process.exit(); };
  child.on("message", done).on("error", e => done(flat(e))).on("exit", () => done("the server ended at once"));
  setTimeout(() => { child.kill("SIGKILL"); done(`it did not listen within ${LIMIT / 1000} seconds`); }, LIMIT);
}

async function stop() {
  const pid = named(), mine = own(pid);
  if (!mine) {
    const like = mine === false && (psOf(pid) || "").endsWith(WORDS_OF);
    for (const file of [PID, OWNER]) fs.rmSync(file, { force: true });
    if (like) return say(`not ended: pid ${pid} is another program, whose command only ends with the words of the server. No server of this folder runs`, 1);
    return say(mine === null ? `not ended: ps does not tell whose pid ${pid} is. The server of this folder ends by itself at its next look, within ${CYCLE / 1000} seconds` : "none: no server of this folder runs");
  }
  process.kill(pid, "SIGTERM");
  for (const by = Date.now() + LIMIT; alive(pid) && Date.now() < by;) await sleep(50);
  say(alive(pid) ? `problem: pid ${pid} still runs: run --stop again` : `stopped: pid ${pid}`, alive(pid) ? 1 : 0);
}

async function feedback(wait) {
  const owner = wait ? findOwner() : null;
  for (let there = wait && own(named()) !== false, fitted = Date.now(); ; there = alive(named())) { // looked at before the list, so that an answer saved right before the end is still seen
    const { wrong, asked } = load(), list = saved(".json").map(a => a.asked === asked ? a : { ...a, stale: "the questions changed after they answered" });
    if (asked) {
      fitted = Date.now();
      if (!wait || list.length) return say(JSON.stringify(list));
    } else if (!wait || !there || Date.now() - fitted > 2 * CYCLE) return say(problems(wrong), 1); // whether an answer is stale cannot be told. A wait goes on while the file is only being written
    if (!there) return say("ended: no server of this folder runs, so no answer can come", 3);
    if (ownerGone(owner)) return say(OWNER_GONE, 4);
    await sleep(Math.min(CYCLE, 1000));
  }
}

function answered(ids) {
  for (const id of ids) {
    const file = end => path.join(ANSWERS, id + end), known = end => saved(end).some(a => a.id === id);
    if (known(".json")) fs.renameSync(file(".json"), file(".done.json"));
    say(known(".done.json") ? `answered: ${id}` : `problem: no answer ${flat(id)}`, known(".done.json") ? process.exitCode : 1);
  }
}

const wait = rest[0] === "--follow", fits = { "--start": !rest.length, "--stop": !rest.length, "--serve": !rest.length, "--feedback": !rest.length || wait && rest.length === 1, "--answered": rest.length > 0 };
if (require.main !== module) module.exports = { load, check, saved, answerTo, own, named, put, link, AGENTS, COUNTS, LEVELS, first, keyOf, SHUT, standing, hub, ASKED, STATE }; // for pages.cjs, which draws only what fits, startcrew.cjs, which writes the questions about the workers, and startsteps.cjs, which takes the answers on
else if (!hub || !fits[command]) { console.error("usage: node startserve.cjs <hub> --start | --stop | --feedback [--follow] | --answered <id>..."); process.exitCode = 2; }
else ({ "--start": start, "--stop": stop, "--serve": serve, "--feedback": () => feedback(wait), "--answered": () => answered(rest) })[command]();
