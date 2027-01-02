#!/usr/bin/env node
"use strict";
// Builds a hub's final report from its own records (cleanup.md, "Closing the hub", step 4). The facts come from the records, the words for
// the developer from the hub, and no report is written while a record stands nowhere or an entry has no words.
//   node <this skill's folder>/scripts/report.cjs <hub folder> [--answers <id> | --answers -]
// --answers writes the developer's decisions at the close into report.json first (decide(), below).
// It reads state.js, archive.js, live.js, reviews/, walkthroughs/ and the names in handoff/, and writes report.json and report.md, no other file.
// report.json is the one source of the report. Each run takes the facts anew and keeps every word of the hub. The hub writes:
//   lead         text: what became of the feature, one or two sentences
//   noCi         [id]     the merged items no CI ran for
//   care         [{ of, title, text }]   what the developer should know: what nobody verified, and anything else they would miss
//   followUps    [{ of, group, title, text, when, leave, size, evidence, mark, undo, options, recommend, why, issue }]   what is left to do. of: the
//                records it stands for, [] for one the hub adds.
//                group: "bug" | "old" (it was there before) | "more" (would make it better) | "put" (put off). The kind the reviewer gave
//                decides it; the hub writes it where no reviewer named one.
//                when: when it is a problem. leave: what happens if it is left. size: how large the fix is. evidence: where the hub knows it from
//                mark: "seen" (it was reproduced) | "calc" (calculated) | "none" (not confirmed) | "fact". It alone says whether a bug is only
//                suspected. An older report says seen, true or false, in its place: that stays until the mark is there, and is never read
//                undo: true when what is decided is hard to undo
//                options: [{ name, text, does }], the answers to choose from. text: what choosing it sets off. does: "work" | "none" | "later"
//                The script writes four standard ones where the hub wrote none; the hub's own are two or more, with names that differ and one
//                that does "later", and they stay. recommend: the name of one of them. why: the reason
//                issue: the link, once it is filed
//                answer: { option, by, note }, once the developer decided: the name of one of the options, "self" or "recommended", and their own
//                words or "". --answers writes it. Without it, nobody decided
//   settled      [{ of, why }]    records nothing is left of: fixed since, verified since, or not true
//   alone        the script fills it with the decisions the hub took alone and the findings it set aside ("<item> overruled.<i>", with the reason
//                state.js holds after the last " — "); the hub adds each why that is empty
//   specChanges  [text]   each line of the spec the developer changed, with what it said before
//   offBaseline  [text]   each worker started off the baseline model or effort, with the reason
//   kept         [text]   each kept branch, and each patch and bundle in handoff/, by its file name
//   checks       [{ title, text, ok }]   what was checked at the end of the run, what came out, and whether it passed
//   stalls       [{ item, title, text, minutes }]   what stood still during the run and for how long. item: its id, or "" for the whole run
//   span         { began, merged }   when the run began and the last pull request merged, as "YYYY-MM-DD HH:MM", "" when no record says it. The
//                script takes began from live.js, where the dashboard has it from; the hub writes it only where it is not there. merged is
//                null while no pull request merged
//   next         text: in a stage hub, the stages that can start now, and what the others wait for
//   deleted      [text]   what the developer had deleted of the folder after the close
// A list that is null was not answered yet; [] says there is nothing.
// The script writes, and takes anew each time: feature, items, records, each entry's n, text of a decision and answer, and
// ask, true on a follow-up that is hard to undo or not confirmed: the developer judges it themselves. A record is one of
//   "<item> r<round>.<i>"     a finding that did not block, and that nobody fixed or set aside (reviews/<item>.findings.json, or the saved verdicts)
//   "<item> later.<i>"        later work the last walkthrough names
//   "<item> unverified.<i>"   what the last walkthrough says nobody verified
//   "<item> r<round>", "<item> w<round>"   a saved verdict or a walkthrough that is not there or cannot be read
// Where archive.js lost the history of merged items (statefile.cjs, lost, or the item's own `lost`), `care` starts with an entry the script
//   writes anew each time, known by its `lost`, the ids, and the last line is "lost: <ids>: <what may be missing>", with exit 0 and with exit 1.
// Exit 0: "ok: report.md: <n> merged, <n> left to do", and nothing else but that line.
// Exit 1: "missing: <where>: <what>", a line for each; report.json is written and report.md is not. Then "look: <record> <place> (<why>)" for each
//   finding without words of which nobody knows whether it is still there: the hub reads its place in what merged first.
// Exit 2: "cannot report: <reason>"; no file changed. So does a key or a value of another form in report.json: nothing the hub wrote is
//   dropped without a word.
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { run } = require("./statefile.cjs");
const { savedRounds } = require("./findings.cjs");
const { asked } = require("./asked.cjs");

const GROUPS = ["bug", "old", "more", "put"];
const GROUP_OF = { unconfirmed: "bug", late: "bug", existing: "old" }; // every other kind, and none, would make it better
const LISTS = ["noCi", "specChanges", "offBaseline", "kept"];
const ENTRIES = { followUps: ["title", "text", "when", "leave", "size", "evidence", "recommend", "why", "issue"], care: ["title", "text"], settled: ["why"], alone: ["why"], checks: ["title", "text"], stalls: ["item", "title", "text"] }; // lists of objects, and the texts in each
const MARKS = ["seen", "calc", "none", "fact"], DOES = ["work", "none", "later"];
const option = (name, text, does) => ({ name, text, does });
const SPAN = { began: "when the run began", merged: "when the last pull request merged" }, TIME = /^(\d{4}-\d\d-\d\d \d\d:\d\d)?$/;
const FACTS = ["feature", "items", "jobs", "other", "notes", "records"];
const WORDS = {
  en: {
    title: f => `${f}: final report`, merged: "Merged pull requests", jobs: "Finished without a pull request", table: ["Item", "PR", "Commit", "What changed", "Review", "Walkthrough"], rounds: n => `${n} round${n === 1 ? "" : "s"}`, noCi: "no CI ran",
    checked: "How each was checked", after: "Changed after the walkthrough was approved", other: "Not merged", held: n => `Its reviews left ${n} note${n === 1 ? "" : "s"}, in `+"`reviews/`"+".", care: "What to know",
    decided: rec => rec ? "Decided, as recommended:" : "Decided:", left: "What is left", none: "Nothing is left to do.", groups: { seen: "Bugs", bug: "Suspected bugs, not confirmed", old: "Problems from before this work", more: "What would make it better", put: "Put off" },
    count: (all, done) => `The reviews left ${all} note${all === 1 ? "" : "s"} that did not block. ${done === all ? all === 1 ? "It needs nothing more" : "None of them needs anything more" : `${done} of them ${done === 1 ? "needs" : "need"} nothing more`}.`,
    aside: (item, what) => `The review of ${item} said: "${what}". The hub set it aside:`,
    checks: "What was checked at the end", passed: ok => ok ? "passed" : "failed", stalls: "What stood still", still: "Nothing stood still.", long: (h, m) => [h && `${h} h`, m && `${m} min`],
    span: (began, merged) => began ? `The run began at ${began}${merged ? `, and the last merge was at ${merged}` : ""}.` : `The last merge was at ${merged}.`,
    specChanges: "What you changed on the way", alone: "What the hub decided alone", offBaseline: "Workers started on another model or effort", kept: "What was kept", next: "The next stages", deleted: "What was deleted from this folder",
    end: "Once the hub is closed, you can close this session.",
    options: [option("File it as an issue", "A new session files the issue in the repo. It fixes nothing.", "work"), option("Fix it right away", "A new session fixes it in a small pull request, which goes through the review and your merge approval again.", "work"),
      option("Do not do it", "It stays in this report alone.", "none"), option("Decide later", "It goes into the hand-over as open, and the hub closes.", "later")],
  },
  ko: {
    title: f => `${f}: 최종 보고서`, merged: "병합한 PR", jobs: "PR 없이 끝난 작업", table: ["항목", "PR", "병합 커밋", "달라진 점", "리뷰", "워크스루"], rounds: n => `${n}회`, noCi: "CI 없음",
    checked: "PR마다 확인한 것", after: "워크스루를 승인하신 뒤에 바뀐 것", other: "병합하지 않은 것", held: n => `리뷰 지적 ${n}건은 `+"`reviews/`"+"에 있습니다.", care: "알아 두실 것",
    decided: rec => rec ? "추천대로 정하심:" : "정하신 것:", left: "남은 일", none: "남은 일이 없습니다.", groups: { seen: "버그", bug: "버그 의심", old: "기존 문제", more: "보강할 것", put: "미뤄 둔 일" },
    count: (all, done) => `리뷰에서 병합을 막지 않은 지적이 ${all}건 나왔고, ${done === all ? "모두" : `그중 ${done}건은`} 더 할 일이 없습니다.`,
    aside: (item, what) => `${item} 리뷰의 지적을 받아들이지 않았습니다: "${what}".`,
    checks: "마지막에 확인한 것", passed: ok => ok ? "통과" : "실패", stalls: "멈춘 일", still: "멈춘 일은 없습니다.", long: (h, m) => [h && `${h}시간`, m && `${m}분`],
    span: (began, merged) => [began && `${began}에 시작${merged ? "해" : "했습니다."}`, merged && `${merged}에 마지막으로 병합했습니다.`].filter(Boolean).join(" "),
    specChanges: "진행 중에 바꾸신 약속", alone: "허브가 혼자 정한 것", offBaseline: "다른 모델이나 노력 수준으로 시작한 작업자", kept: "남겨 둔 것", next: "다음 단계", deleted: "이 폴더에서 지운 것",
    end: "허브가 닫히면 이 세션은 닫으셔도 됩니다.",
    options: [option("이슈로 등록", "새 세션이 저장소에 이슈를 만듭니다. 고치지는 않습니다.", "work"), option("바로 고치기", "새 세션이 작은 PR로 고칩니다. 검토와 병합 승인을 다시 거칩니다.", "work"),
      option("하지 않음", "이 보고서에만 남깁니다.", "none"), option("나중에 정함", "인계 문서에 미결로 넘기고 허브는 닫습니다.", "later")],
  },
};

const wordsOf = lang => WORDS[lang === "en" ? "en" : "ko"];
// The options of an entry are the hub's own unless they read, name for name and text for text, like the standard ones of either language.
// A report.json from before two of their texts changed holds the former ones: they are the standard ones too.
const FORMER = { "Files the issue in the repo. It fixes nothing.": "A new session files the issue in the repo. It fixes nothing.", "It stays open, and the hub closes.": "It goes into the hand-over as open, and the hub closes.",
  "저장소에 이슈를 만듭니다. 고치지는 않습니다.": "새 세션이 저장소에 이슈를 만듭니다. 고치지는 않습니다.", "정하지 않은 일로 남기고 허브는 닫습니다.": "인계 문서에 미결로 넘기고 허브는 닫습니다." };
const reads = options => JSON.stringify(options.map(o => [o.name, FORMER[o.text] || o.text, o.does]));
const own = e => list(e.options).length > 0 && !Object.values(WORDS).some(w => reads(w.options) === reads(e.options));
const cannot = why => { console.log(`cannot report: ${String(why).replace(/\s*\n\s*/g, " ")}`); process.exit(2); };
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const list = v => Array.isArray(v) ? v : [];
const texts = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => typeof x === "string" ? x : isObj(x) ? said(x.what) ? x.what : JSON.stringify(x) : String(x)).filter(said); // an older record can hold one text for a list
const said = v => typeof v === "string" && v.trim() !== "";
const flag = v => typeof v === "boolean";
// What an entry has to hold: how a `missing:` line asks for the field, and when it is there. In this order the lines come.
const NEEDS = {
  followUps: {
    when: ['write "when", when it is a problem,', said], leave: ['write "leave", what happens if it is left,', said], size: ['write "size", how large the fix is,', said], evidence: ['write "evidence", where you know it from,', said],
    mark: ['set "mark" to seen (it was reproduced), calc (calculated), none (not confirmed) or fact', v => MARKS.includes(v)], undo: ['set "undo", true when what is decided is hard to undo, else false,', flag],
    recommend: ['set "recommend" to the name of one of its options,', said], why: ['write "why" you recommend it,', said],
  },
  checks: { title: ['write "title", what was checked,', said], text: ['write "text", what came out,', said], ok: ['set "ok", true when it passed, else false,', flag] },
  stalls: { item: ['set "item" to its id, or "" for the whole run,', v => typeof v === "string"], title: ['write "title", what stood still,', said], text: ['write "text", why and how it went on,', said], minutes: ['set "minutes", for how long,', v => v > 0] },
};

function load(file, global, mayBeMissing) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); }
  catch (e) { return e.code === "ENOENT" && mayBeMissing ? {} : cannot(`${path.basename(file)} cannot be read (${e.code || e.message})`); }
  let v;
  try { v = run(text)[global]; } catch (e) { cannot(`${path.basename(file)} does not run (${e.message})`); }
  return isObj(v) ? v : cannot(`${path.basename(file)} sets no ${global}`);
}

function names(dir) {
  try { return fs.readdirSync(dir); } catch (e) { return e.code === "ENOENT" ? [] : cannot(`${path.basename(dir)}/ cannot be read (${e.code || e.message})`); }
}

// The item's walkthroughs, the newest first: { n, walk }, or { n, unread } for one a worker left broken, which holds no close up.
function walks(hub, item) {
  const dir = path.join(hub, "walkthroughs");
  const rounds = names(dir).map(n => n.startsWith(`${item}-w`) ? Number((/^([1-9]\d*)\.js$/.exec(n.slice(item.length + 2)) || [])[1]) : NaN).filter(n => n > 0);
  return rounds.sort((a, b) => b - a).map(n => {
    try { const walk = run(fs.readFileSync(path.join(dir, `${item}-w${n}.js`), "utf8")).HUB_WALK; return isObj(walk) ? { n, walk } : { n, unread: "it sets no HUB_WALK" }; }
    catch (e) { return { n, unread: e.message }; }
  });
}

// Every finding of the item that did not block: { id, kind, file, line, what, why, suggests, outcome, look }.
function findings(hub, item, last) {
  const file = path.join(hub, "reviews", `${item}.findings.json`);
  let record = null;
  if (fs.existsSync(file)) {
    try { record = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { cannot(`reviews/${path.basename(file)} cannot be read (${e.message}); move it aside, and the saved verdicts are read in its place`); }
    if (!record || !Array.isArray(record.findings)) cannot(`reviews/${path.basename(file)} is no record of findings.cjs; move it aside, and the saved verdicts are read in its place`);
  }
  const from = record ? record.rounds : 0, known = record ? record.findings : [];
  const rounds = names(path.join(hub, "reviews")).length ? savedRounds(path.join(hub, "reviews"), item) : [];
  const unread = rounds.filter(r => r.unread).map(r => ({ id: `r${r.round}`, kind: "", file: "", line: 0, what: r.unread, why: "", suggests: "", outcome: "look", how: "its findings cannot be read" }));
  // A round the record does not hold: an older version kept none, or the hub did not run it again after the round.
  const later = rounds.filter(r => !r.unread && r.round > from).flatMap(r => r.findings).map(f => ({ ...f, outcome: "look", how: "nobody recorded what became of it" }));
  // A round that was held and whose verdict is gone.
  const lost = Array.from({ length: Math.max(0, last - from) }, (_, k) => from + 1 + k).filter(n => !rounds.some(r => r.round === n)).map(n => ({ id: `r${n}`, kind: "", file: "", line: 0, what: `reviews/${item}-r${n}.md is not there`, why: "", suggests: "", outcome: "look", how: "its findings cannot be read" }));
  return [...known, ...later, ...unread, ...lost];
}

// What the report says of the merged items whose history archive.js lost, in the developer's language, then the hub's own sentence for each (`lost`).
const { lost } = require("./statefile.cjs");
const LOST = {
  en: ids => ["Part of the hub's record is gone.", `The hub lost its own record of ${ids}. What it decided alone about them may be missing from this report.`],
  ko: ids => ["허브의 기록 일부가 사라졌습니다.", `${ids}에 대한 허브의 기록이 사라졌습니다. 허브가 이 항목들에 대해 혼자 정한 것이 이 보고서에 빠져 있을 수 있습니다.`],
};
function lostEntry(lang, items) {
  const ids = items.map(i => i.id), [title, text] = LOST[lang === "en" ? "en" : "ko"](ids.join(", ")), by = new Map();
  for (const i of items.filter(i => said(i.lost))) by.set(flat(i.lost), [...(by.get(flat(i.lost)) || []), i.id]);
  return { of: [], lost: ids, title, text: [text, ...[...by].map(([what, of]) => `${of.join(", ")}: ${what}`)].join(" ") };
}

function facts(hub) {
  const state = load(path.join(hub, "state.js"), "HUB_STATE"), archive = load(path.join(hub, "archive.js"), "HUB_ARCHIVE", true);
  const moved = isObj(archive.items) ? archive.items : {}, workers = [...list(archive.workers), ...list(state.workers)].filter(isObj).map(w => String(w.item));
  const all = list(state.lanes).filter(isObj).flatMap(l => list(l.items).filter(isObj).map(i => ({ ...moved[i.id], ...i, lane: l.countsAsPr !== false })));
  const items = [], other = [], aside = [], records = {}, gone = lost(state, archive, hub);
  let raised = 0, done = 0;
  for (const i of all) {
    const reviewed = findings(hub, i.id, Number(i.reviewRound) || 0), overruled = texts(i.overruled);
    if (i.status !== "merged") { other.push({ id: i.id, title: i.title || "", ext: i.ext || "", pr: i.pr || null, prUrl: i.prUrl || "", notes: reviewed.filter(f => !["fixed", "same"].includes(f.outcome)).length + overruled.length }); continue; }
    // Merged work of another owner, which the hub shows for its dependencies, is not of this report. A parked item that merged later is, and so is work without a pull request.
    const less = gone.includes(String(i.id)) || i.lost;
    if (!i.lane && i.pr && !workers.includes(String(i.id)) && !less) continue;
    const saved = walks(hub, i.id), seen = saved.filter(w => w.walk).map(w => w.walk), last = seen[0] || {}, put = (id, r) => { records[`${i.id} ${id}`] = { item: i.id, ...r }; };
    items.push({ id: i.id, title: i.title || "", done: i.done || "", pr: i.pr || null, prUrl: i.prUrl || "", mergeSha: String(i.mergeSha || ""), rounds: i.reviewRound || 0, walkthrough: i.walkthrough || "",
      checked: isObj(last.verify) && said(last.verify.summary) ? last.verify.summary : "", after: [...texts(i.sinceWalk), ...seen.filter(w => w.afterApproval === true).reverse().flatMap(w => texts(w.changes))] });
    if (less) items[items.length - 1].lost = said(i.lost) ? i.lost : "";
    for (const f of reviewed) {
      if (/\./.test(f.id)) raised++;
      // One the hub set aside is told with its decisions, and not a second time as something that is left.
      if (f.outcome === "fixed" || f.outcome === "same" || overruled.some(o => o.startsWith(f.what))) { done++; continue; }
      const at = f.now && f.now.line || f.line;
      put(f.id, { group: GROUP_OF[f.kind] || "more", place: f.file ? `${f.file}:${at}` : "", what: f.what, why: f.why, suggests: f.suggests, ...(f.outcome === "look" ? { look: f.how || "nobody looked" } : {}) });
    }
    for (const w of saved.filter(x => x.unread)) put(`w${w.n}`, { what: `walkthroughs/${i.id}-w${w.n}.js cannot be read (${w.unread})` });
    const round = /-w([1-9]\d*)$/.exec(i.walkthrough || "");
    if (round && !saved.some(w => w.n === Number(round[1]))) put(`w${round[1]}`, { what: `walkthroughs/${i.walkthrough}.js is not there` });
    overruled.forEach((o, k) => { const at = o.lastIndexOf(" — "); aside.push({ id: `${i.id} overruled.${k + 1}`, text: at < 0 ? o : o.slice(0, at), answer: "", why: at < 0 ? "" : o.slice(at + 3) }); });
    texts(last.followups).forEach((w, k) => put(`later.${k + 1}`, { what: w }));
    [].concat(last.unverified || []).filter(Boolean).forEach((u, k) => put(`unverified.${k + 1}`, { what: texts(u)[0] || "", risk: u.risk || "", check: u.check || "" }));
  }
  // A run of archive.cjs that was cut short leaves a decision in both files.
  const alone = new Map([...list(archive.decisions), ...list(state.decisions)].filter(d => isObj(d) && d.by === "hub" && d.status === "answered" && d.id !== "HIGH-TOLD")
    .map(d => ({ id: String(d.id || ""), text: String(d.text || ""), answer: String(d.answer || "") })).map(d => [JSON.stringify(d), d]));
  // When the hub's folder was made, which the dashboard shows as the start of the run. No close waits for a file of the sync.
  let live = {};
  try { live = run(fs.readFileSync(path.join(hub, "live.js"), "utf8")).HUB_LIVE || {}; } catch {}
  const at = Date.parse(live.startedAt), began = at > 0 ? new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace("T", " ") : null;
  const left = names(path.join(hub, "handoff")).filter(n => /\.(patch|bundle)$/i.test(n)).sort();
  // A job without a pull request (`pr: false`) is told apart from what merged.
  const jobs = new Set(all.filter(i => i.pr === false).map(i => i.id));
  return { state, items: items.filter(i => !jobs.has(i.id)), jobs: items.filter(i => jobs.has(i.id)), other, records, raised, done, alone: [...alone.values(), ...aside], left, began };
}

// What in report.json has another form than the head of this file says, or null. The hub wrote it, so it is said and never dropped.
function misshaped(r) {
  const known = ["lead", "next", "deleted", "span", ...LISTS, ...Object.keys(ENTRIES), ...FACTS], text = v => v === undefined || v === null || typeof v === "string";
  for (const key of Object.keys(r)) if (!known.includes(key)) return `it knows no "${key}"`;
  for (const key of ["lead", "next"]) if (!text(r[key])) return `"${key}" has to be a text`;
  for (const key of [...LISTS, "deleted"]) if (r[key] !== undefined && r[key] !== null && !(Array.isArray(r[key]) && r[key].every(x => typeof x === "string"))) return `"${key}" has to be a list of texts`;
  if (r.span !== undefined && r.span !== null && !(isObj(r.span) && Object.keys(SPAN).every(k => text(r.span[k]) && TIME.test(r.span[k] || "")))) return '"span" has to be { began, merged }, each a time as "YYYY-MM-DD HH:MM" or ""';
  for (const [key, fields] of Object.entries(ENTRIES)) {
    if (r[key] === undefined || r[key] === null) continue;
    if (!Array.isArray(r[key]) || !r[key].every(isObj)) return `"${key}" has to be a list of { } entries`;
    for (const [i, e] of r[key].entries()) {
      for (const f of fields) if (!text(e[f])) return `${key} ${i + 1}: "${f}" has to be a text`;
      if (key !== "alone" && e.of !== undefined && !(Array.isArray(e.of) && e.of.every(id => typeof id === "string"))) return `${key} ${i + 1}: "of" has to be a list of records, such as ["N1 r1.1"]`;
      if (key === "followUps" && e.group && !GROUPS.includes(e.group)) return `${key} ${i + 1}: "group" is one of ${GROUPS.join(", ")}`;
      if (key === "followUps" && ![undefined, null, "", ...MARKS].includes(e.mark)) return `${key} ${i + 1}: "mark" is one of ${MARKS.join(", ")}`;
      if (key === "followUps" && ![undefined, null].includes(e.options) && !(Array.isArray(e.options) && e.options.every(o => isObj(o) && text(o.name) && text(o.text) && [undefined, null, "", ...DOES].includes(o.does)))) return `${key} ${i + 1}: "options" has to be a list of { name, text, does }, where "does" is one of ${DOES.join(", ")}`;
      if (key === "followUps" && ![undefined, null].includes(e.answer) && !(isObj(e.answer) && said(e.answer.option) && ["self", "recommended"].includes(e.answer.by) && typeof e.answer.note === "string")) return `${key} ${i + 1}: "answer" has to be { option, by, note }, where "by" is self or recommended`;
      for (const f of key === "followUps" ? ["undo", "seen"] : []) if (![undefined, null, true, false].includes(e[f])) return `${key} ${i + 1}: "${f}" is true or false`;
      if (key === "checks" && ![undefined, null, true, false].includes(e.ok)) return `${key} ${i + 1}: "ok" is true or false`;
      if (key === "stalls" && ![undefined, null].includes(e.minutes) && !(Number.isInteger(e.minutes) && e.minutes > 0)) return `${key} ${i + 1}: "minutes" is a whole number above 0`;
    }
  }
  return null;
}

// The hub's words on this run's facts, and what is still missing.
function merge(old, now) {
  const missing = [], miss = (where, what) => missing.push(`missing: ${where}: ${what}`), taken = new Map();
  const needs = (key, entries, name) => { for (const [field, [how, there]] of Object.entries(NEEDS[key])) { const without = entries.filter(e => !there(e[field])); if (without.length) miss(key, `${how} for ${without.map(e => name(e, entries.indexOf(e))).join("; ")}`); } };
  // The entries with words take their records first. One the script made and nobody wrote in gives way: the hub joined or settled its records.
  const take = (key, blank) => list(old[key]).map((e, i) => ({ key, e, where: `${key} ${i + 1}`, of: list(e.of), blank: blank(e) }));
  const mine = { settled: take("settled", () => false), care: take("care", e => !said(e.title) && !said(e.text)), followUps: take("followUps", e => !ENTRIES.followUps.some(f => said(e[f])) && !e.mark && !flag(e.undo) && !flag(e.seen) && !own(e)) };
  // A number can come to name another record, when a file is repaired or a list gets shorter. The words were about the old one.
  const was = isObj(old.records) ? old.records : {}, same = id => now.records[id] && (!was[id] || was[id].what === now.records[id].what);
  for (const x of Object.values(mine).flat().filter(x => !x.blank)) x.of = x.of.map(id => {
    if (!now.records[id]) { miss(x.where, `${id} is no open record; take it out of "of", and correct the words that were about it`); return id; }
    if (!same(id)) { const before = `${id}, before: ${flat(was[id].what).slice(0, 60)}`; miss(x.where, `${id} is another record now; take "${before}" out of "of", and correct the words that were about it`); return before; }
    if (taken.has(id)) miss(x.where, `${id} stands in ${taken.get(id)} already; take it out of one`); else taken.set(id, x.where);
    return id;
  });
  for (const x of Object.values(mine).flat().filter(x => x.blank && x.of.length)) {
    x.of = x.of.filter(id => now.records[id] && !taken.has(id));
    x.gone = !x.of.length;
    for (const id of x.of) taken.set(id, x.where);
  }
  const [settled, care, followUps] = [mine.settled, mine.care, mine.followUps].map(xs => xs.filter(x => !x.gone).map(x => ({ ...x.e, of: x.of })));
  for (const id of Object.keys(now.records)) if (!taken.has(id)) (/ (unverified\.|w)\d+$/.test(id) ? care.push({ of: [id], title: "", text: "" }) : followUps.push({ of: [id], title: "", text: "" }));

  const wordless = { care: [], followUps: [], settled: [], group: [] }, name = e => e.of.join(" + ") || (said(e.title) ? `"${flat(e.title)}"` : "one of your own");
  for (const e of settled) if (!said(e.why)) wordless.settled.push(name(e));
  for (const e of care) if (!said(e.title) || !said(e.text)) wordless.care.push(name(e));
  const shown = followUps.map(e => {
    const named = [...new Set(e.of.map(id => (now.records[id] || {}).group).filter(Boolean))];
    if (named.length > 1) miss(name(e), `they are of different kinds (${named.join(", ")}); give each kind an entry of its own`);
    const group = named[0] || (GROUPS.includes(e.group) ? e.group : "");
    if (!group && !named.length) wordless.group.push(name(e));
    if (!said(e.title) || !said(e.text)) wordless.followUps.push(name(e));
    // An older report says "seen" where this one says "mark". It stays until the mark is there, and is never read.
    const { n, ask, seen, title = "", text = "", when = "", leave = "", size = "", evidence = "", mark = "", undo = null, options, recommend = "", why = "", issue = "", ...rest } = e;
    return { ...rest, group, ...(!mark && flag(seen) ? { seen } : {}), title, text, when, leave, size, evidence, mark, undo, ask: undo === true || mark === "none", options: own(e) ? options : wordsOf(now.state.lang).options, recommend, why, issue };
  });
  if (wordless.followUps.length) miss("followUps", `write "title" and "text" for ${wordless.followUps.join("; ")}`);
  if (wordless.group.length) miss("followUps", `set "group" to bug, old, more or put, since no reviewer named the kind of ${wordless.group.join("; ")}`);
  needs("followUps", shown, name);
  for (const e of shown) {
    const names = e.options.map(o => o.name), lacks = [names.length < 2 && "at least two", !e.options.every(o => said(o.name) && said(o.text) && o.does) && 'a "name", a "text" and a "does" in each', new Set(names).size < names.length && "names that differ", !e.options.some(o => o.does === "later") && 'one that "does" later'].filter(Boolean);
    if (lacks.length) miss(name(e), `"options" of its own need ${lacks.join(", ")}`);
    for (const [field, named] of [["recommend", e.recommend], ["answer", e.answer?.option]]) if (said(named) && !names.includes(named)) miss(name(e), `"${field}" is "${flat(named)}", and its options are ${names.map(n => `"${n}"`).join(", ")}`);
  }
  if (wordless.care.length) miss("care", `write "title" and "text", or move it to "settled" when it was verified since: ${wordless.care.join("; ")}`);
  if (wordless.settled.length) miss("settled", `write "why" nothing is left of ${wordless.settled.join("; ")}`);
  // The possible bugs first, and of those the ones that happened.
  const rank = e => (GROUPS.indexOf(e.group) + 1 || 9) * 2 - (e.mark === "seen" ? 1 : 0);
  const sorted = shown.map((e, i) => [e, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([e], i) => ({ n: i + 1, ...e }));

  // A decision is known by its id and its words: the id alone can be missing, or stand twice.
  const spoken = list(old.alone).filter(d => said(d.why)), key = d => JSON.stringify([d.id || "", d.text || "", d.answer || ""]), called = d => d.id || flat(d.text || d.answer || "one without words").slice(0, 60);
  const alone = now.alone.map(d => ({ ...d, why: (spoken.find(o => key(o) === key(d)) || d).why || "" }));
  for (const o of spoken.filter(o => !alone.some(d => key(d) === key(o)))) { alone.push(o); miss("alone", `no decision of yours in state.js reads like ${called(o)}; record it there first, or move its "why" and take it out`); }
  const silent = alone.filter(d => !said(d.why)).map(called);
  if (silent.length) miss("alone", `write "why" for ${silent.join("; ")}, from the log`);
  const less = [...now.items, ...now.jobs].filter(i => "lost" in i);
  if (less.length) care.unshift(lostEntry(now.state.lang, less));

  const out = { feature: now.state.title || "", lead: said(old.lead) ? old.lead : "", items: now.items, jobs: now.jobs, other: now.other, notes: { raised: now.raised, done: now.done }, care, followUps: sorted, settled, alone };
  if (!said(out.lead)) miss("lead", "say what became of the feature, in one or two sentences");
  for (const key of LISTS) {
    out[key] = old[key] ? old[key].filter(said) : null;
    if (!out[key]) miss(key, "write the list, or [] when there is nothing");
  }
  for (const key of ["checks", "stalls"]) {
    out[key] = old[key] || null;
    if (!out[key]) miss(key, "write the list, or [] when there is nothing"); else needs(key, out[key], (e, i) => said(e.title) ? `"${flat(e.title)}"` : `entry ${i + 1}`);
  }
  const nowhere = list(out.stalls).filter(e => said(e.item) && ![...now.items, ...now.jobs, ...now.other].some(i => i.id === e.item));
  if (nowhere.length) miss("stalls", `no item is called ${nowhere.map(e => e.item).join(", ")}`);
  // Where no pull request merged, there is no time of the last one yet: it stays open, for one that merges after this run.
  const { began = null, merged = null } = old.span || {};
  out.span = { ...old.span, began: now.began ?? began, merged };
  for (const [key, what] of Object.entries(SPAN)) if (out.span[key] === null && (key === "began" || now.items.some(i => i.pr))) miss("span", `write "${key}", ${what}, as "YYYY-MM-DD HH:MM", or "" when no record says it`);
  const strange = list(out.noCi).filter(id => !now.items.some(i => i.id === id));
  if (strange.length) miss("noCi", `no merged item is called ${strange.join(", ")}`);
  // The whole name: one can end like another.
  const unnamed = now.left.filter(n => !list(out.kept).some(k => k.split(n).some((part, i, all) => i < all.length - 1 && !/[\w.-]$/.test(part) && !/^[\w-]/.test(all[i + 1]))));
  if (out.kept && unnamed.length) miss("kept", `handoff/ holds ${unnamed.join(", ")}; say of each what it is`);
  out.next = typeof old.next === "string" ? old.next : null;
  if (now.state.project && out.next === null) miss("next", `name the stages that can start now and what the others wait for, or "" after the last stage`);
  out.deleted = list(old.deleted).filter(said);
  out.records = now.records;
  return { out, missing };
}

const cell = s => String(s).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim();
const flat = s => String(s).replace(/\s*\n\s*/g, " ").trim();
const plain = s => flat(s).replace(/[\\`*_[\]<>&#|~]/g, "\\$&"); // words that stand in the report as they were typed

// The walkthroughs are linked as files: the page of the report can come from a server that ends with the hub.
function markdown(r, lang, files) {
  const w = wordsOf(lang), md = [`# ${w.title(flat(r.feature))}`, r.lead.trim()];
  const section = (title, lines) => { if (lines.length) md.push(`## ${title}`, lines.join("\n")); };
  const link = i => i.pr ? i.prUrl ? `[#${i.pr}](${i.prUrl})` : `#${i.pr}` : "";
  if (r.items.length) {
    const row = cells => `| ${cells.join(" | ")} |`;
    md.push(`## ${w.merged}`, [row(w.table), row(w.table.map(() => "---")).replace(/ /g, ""),
      ...r.items.map(i => row([i.id, link(i) + (r.noCi.includes(i.id) ? ` (${w.noCi})` : ""), i.mergeSha.slice(0, 7), cell(i.done || i.title), i.rounds ? w.rounds(i.rounds) : "", i.walkthrough ? `[${i.walkthrough}](${files}/walkthrough.html?w=${i.walkthrough})` : ""]))].join("\n"));
  }
  section(w.jobs, r.jobs.map(i => `- ${i.id}: ${flat(i.done || i.title)}`));
  section(w.checked, r.items.filter(i => i.checked).map(i => `- ${i.id}: ${flat(i.checked)}`));
  section(w.after, r.items.flatMap(i => i.after.map(a => `- ${i.id}: ${flat(a)}`)));
  // A title is closed by its own full stop, or by a colon.
  const headed = e => `${flat(e.title)}${/[.!?。]$/.test(flat(e.title)) ? "" : ":"} ${flat(e.text)}`;
  section(w.checks, r.checks.map(c => `- ${headed({ title: c.title, text: `${w.passed(c.ok)}. ${c.text}` })}`));
  section(w.other, r.other.map(i => `- ${i.id}: ${flat(i.title)}${i.pr ? ` (${link(i)})` : ""}${said(i.ext) ? `. ${flat(i.ext)}` : ""}${i.notes ? ` ${w.held(i.notes)}` : ""}`));
  const about = e => [...new Set(e.of.map(id => r.records[id].item))].join(", ");
  section(w.care, r.care.map(e => `- ${about(e) ? `${about(e)}: ` : ""}${headed(e)}`));
  md.push(`## ${w.left}`);
  if (r.notes.raised) md.push(w.count(r.notes.raised, r.notes.done + r.settled.flatMap(e => e.of).filter(id => / r\d+\.\d+$/.test(id)).length));
  if (!r.followUps.length) md.push(w.none);
  for (const g of ["seen", ...GROUPS]) {
    const mine = r.followUps.filter(e => g === "seen" ? e.group === "bug" && e.mark === g : e.group === g && !(g === "bug" && e.mark === "seen"));
    if (!mine.length) continue;
    md.push(`**${w.groups[g]}**`, mine.map(e => {
      const places = [...new Set(e.of.map(id => r.records[id].place).filter(Boolean))].map(p => `\`${p}\``);
      const where = [about(e), ...places].filter(Boolean).join(", ");
      return `${e.n}. ${headed(e)}${where ? ` (${where})` : ""}${e.answer ? ` **${w.decided(e.answer.by === "recommended")}** ${[e.answer.option, e.answer.note].filter(said).map(plain).join(". ")}` : ""}${said(e.issue) ? ` → ${e.issue.trim()}` : ""}`;
    }).join("\n"));
  }
  section(w.specChanges, r.specChanges.map(l => `- ${flat(l)}`));
  section(w.alone, r.alone.map(d => `- ${[...(/ overruled\.\d+$/.test(d.id) ? [w.aside(d.id.split(" ")[0], flat(d.text))] : [d.text, d.answer]), d.why].filter(said).map(flat).join(" ")}`));
  const { began, merged } = r.span, long = s => w.long(Math.floor(s.minutes / 60), s.minutes % 60).filter(Boolean).join(" ");
  const stalls = r.stalls.map(s => `- ${said(s.item) ? `${s.item} (${long(s)})` : long(s)}: ${headed(s)}`);
  section(w.stalls, began || merged ? [w.span(began, merged), "", ...(stalls.length ? stalls : [w.still])] : stalls);
  section(w.offBaseline, r.offBaseline.map(l => `- ${flat(l)}`));
  section(w.kept, r.kept.map(l => `- ${flat(l)}`));
  if (said(r.next)) md.push(`## ${w.next}`, r.next.trim());
  section(w.deleted, r.deleted.map(l => `- ${flat(l)}`));
  md.push(w.end);
  return md.join("\n\n") + "\n";
}

function write(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
  catch (e) { fs.rmSync(tmp, { force: true }); cannot(`${path.basename(file)} cannot be written (${e.code || e.message})`); }
}

// The developer's decisions, each written under its follow-up, or none of them when one does not fit. `given` is the id of an answer that the sync saved, whose
// file has another end once the hub closed or marked it, or "-" for the answers of the chat: [{ n, title, option, by, note }]
// as JSON on standard input, for those they decided and no other. Never as an argument: a hub that had to quote it for a shell reworded what they had typed.
// The title is held against the report: a wrong number would settle another follow-up. A page's answers are held by the hash of what it showed.
function decide(hub, given, report) {
  const chat = given === "-";
  let answers = null;
  if (chat) { try { answers = JSON.parse(fs.readFileSync(0, "utf8")); } catch (e) { cannot(`what came on standard input is no JSON (${e.message})`); } }
  else {
    const file = /^[a-f0-9-]{36}$/.test(given) && ["", ".gone", ".done"].map(end => path.join(hub, "answers", `${given}${end}.json`)).find(f => fs.existsSync(f)), saved = file ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    if (saved.kind !== "close") cannot(`no answers of the close are saved as ${given}`);
    if (saved.shownHash !== asked(report)) cannot("the answers are about another report than this one: tell the developer and ask again");
    answers = saved.answers;
  }
  if (!list(answers).length) cannot("--answers names no follow-up");
  const done = new Set();
  for (const a of answers) {
    const { n, title = "", option, by, note = "" } = isObj(a) ? a : {}, e = report.followUps.find(e => e.n === n && !said(e.issue)), names = list(e?.options).map(o => o.name);
    const why = !e ? "no follow-up without an issue has this number" : chat && flat(title) !== flat(e.title) ? `"title" is "${flat(title)}", and the follow-up with this number is "${flat(e.title)}"`
      : done.has(n) ? "it stands there twice" : !names.includes(option) ? `"option" is "${option}", and its options are ${names.map(x => `"${x}"`).join(", ")}`
      : by !== "self" && !(by === "recommended" && option === e.recommend) ? '"by" is "self", or "recommended" with the option that "recommend" names' : typeof note !== "string" ? '"note" holds their own words, or ""' : "";
    if (why) cannot(`--answers, ${n}: ${why}`);
    done.add(n);
    e.answer = { option, by, note };
  }
}

function main() {
  const [dir, flag, id, ...more] = process.argv.slice(2);
  if (!dir || dir.startsWith("--") || more.length || (flag !== undefined && !(flag === "--answers" && id && !id.startsWith("[")))) cannot("usage: report.cjs <hub folder> [--answers <id> | --answers -]");
  const hub = path.resolve(dir), file = path.join(hub, "report.json"), now = facts(hub);
  let old = {};
  if (fs.existsSync(file)) {
    try { old = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { cannot(`report.json is not JSON (${e.message}); correct it, your words are in it`); }
    if (!isObj(old)) cannot("report.json holds no object; move it aside to begin again");
    if (Array.isArray(old.care)) old.care = old.care.filter(e => !isObj(e) || !("lost" in e)); // the script's own entry, written anew
    const wrong = misshaped(old);
    if (wrong) cannot(`report.json: ${wrong}; correct it, your words are in it`);
  }
  if (id) decide(hub, id, old);
  const { out, missing } = merge(old, now);
  write(file, JSON.stringify(out, null, 1) + "\n");
  if (!missing.length) write(path.join(hub, "report.md"), markdown(out, now.state.lang, pathToFileURL(hub).href));
  const gone = out.care.filter(e => e.lost).map(e => `lost: ${e.lost.join(", ")}: archive.js held their history and holds no more, so the report has no details of them but what the other records give, and decisions you took alone may be missing with them (references/lost-archive.md)`);
  const look = out.followUps.filter(e => !said(e.text)).flatMap(e => e.of).filter(id => (out.records[id] || {}).look).map(id => `look: ${id} ${out.records[id].place || out.records[id].what} (${out.records[id].look})`);
  console.log([...(missing.length ? missing : [`ok: report.md: ${out.items.length} merged, ${out.followUps.length} left to do`]), ...look, ...gone].join("\n"));
  process.exit(missing.length ? 1 : 0);
}

try { main(); }
catch (e) { cannot(`unexpected (${e && e.message})`); }
