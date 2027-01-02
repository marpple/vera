#!/usr/bin/env node
"use strict";
// Builds a hub's final report from its own records (cleanup.md, "Closing the hub", step 4). The facts come from the records, the words for
// the developer from the hub, and no report is written while a record stands nowhere or an entry has no words.
//   node <this skill's folder>/scripts/report.cjs <hub folder>
// It reads state.js, archive.js, reviews/, walkthroughs/ and the names in handoff/, and writes report.json and report.md, no other file.
// report.json is the one source of the report. Each run takes the facts anew and keeps every word of the hub. The hub writes:
//   lead         text: what became of the feature, one or two sentences
//   noCi         [id]     the merged items no CI ran for
//   care         [{ of, text }]   what the developer should know: what nobody verified, and anything else they would miss
//   followUps    [{ of, group, seen, title, text, issue }]   what is left to do. of: the records it stands for, [] for one the hub adds.
//                group: "bug" | "old" (it was there before) | "more" (would make it better) | "put" (put off). The kind the reviewer gave
//                decides it; the hub writes it where no reviewer named one. seen, for a bug: true only when it was seen to happen.
//                issue: the link, once it is filed
//   settled      [{ of, why }]    records nothing is left of: fixed since, verified since, or not true
//   alone        the script fills it with the decisions the hub took alone and the findings it set aside ("<item> overruled.<i>", with the reason
//                state.js holds after the last " — "); the hub adds each why that is empty
//   specChanges  [text]   each line of the spec the developer changed, with what it said before
//   offBaseline  [text]   each worker started off the baseline model or effort, with the reason
//   kept         [text]   each kept branch, and each patch and bundle in handoff/, by its file name
//   next         text: in a stage hub, the stages that can start now, and what the others wait for
//   deleted      [text]   what the developer had deleted of the folder after the close
// A list that is null was not answered yet; [] says there is nothing.
// The script writes, and takes anew each time: feature, items, records and each entry's n, text of a decision and answer. A record is one of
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

const GROUPS = ["bug", "old", "more", "put"];
const GROUP_OF = { unconfirmed: "bug", late: "bug", existing: "old" }; // every other kind, and none, would make it better
const LISTS = ["noCi", "specChanges", "offBaseline", "kept"];
const ENTRIES = { followUps: ["title", "text", "issue"], care: ["text"], settled: ["why"], alone: ["why"] }; // lists of objects, and the texts in each
const FACTS = ["feature", "items", "jobs", "other", "notes", "records"];
const WORDS = {
  en: {
    title: f => `${f}: final report`, merged: "Merged pull requests", jobs: "Finished without a pull request", table: ["Item", "PR", "Commit", "What changed", "Review", "Walkthrough"], rounds: n => `${n} round${n === 1 ? "" : "s"}`, noCi: "no CI ran",
    checked: "How each was checked", after: "Changed after the walkthrough was approved", other: "Not merged", held: n => `Its reviews left ${n} note${n === 1 ? "" : "s"}, in `+"`reviews/`"+".", care: "What to know",
    left: "What is left", none: "Nothing is left to do.", groups: { seen: "Bugs", bug: "Suspected bugs, not confirmed", old: "Problems from before this work", more: "What would make it better", put: "Put off" },
    count: (all, done) => `The reviews left ${all} note${all === 1 ? "" : "s"} that did not block. ${done === all ? all === 1 ? "It needs nothing more" : "None of them needs anything more" : `${done} of them ${done === 1 ? "needs" : "need"} nothing more`}.`,
    aside: (item, what) => `The review of ${item} said: "${what}". The hub set it aside:`,
    specChanges: "What you changed on the way", alone: "What the hub decided alone", offBaseline: "Workers started on another model or effort", kept: "What was kept", next: "The next stages", deleted: "What was deleted from this folder",
    end: "The hub is closed, and you can close this session.",
  },
  ko: {
    title: f => `${f}: 최종 보고서`, merged: "병합한 PR", jobs: "PR 없이 끝난 작업", table: ["항목", "PR", "병합 커밋", "달라진 점", "리뷰", "워크스루"], rounds: n => `${n}회`, noCi: "CI 없음",
    checked: "PR마다 확인한 것", after: "워크스루를 승인하신 뒤에 바뀐 것", other: "병합하지 않은 것", held: n => `리뷰 지적 ${n}건은 `+"`reviews/`"+"에 있습니다.", care: "알아 두실 것",
    left: "남은 일", none: "남은 일이 없습니다.", groups: { seen: "버그", bug: "버그 의심", old: "기존 문제", more: "보강할 것", put: "미뤄 둔 일" },
    count: (all, done) => `리뷰에서 병합을 막지 않은 지적이 ${all}건 나왔고, ${done === all ? "모두" : `그중 ${done}건은`} 더 할 일이 없습니다.`,
    aside: (item, what) => `${item} 리뷰의 지적을 받아들이지 않았습니다: "${what}".`,
    specChanges: "진행 중에 바꾸신 약속", alone: "허브가 혼자 정한 것", offBaseline: "다른 모델이나 노력 수준으로 시작한 작업자", kept: "남겨 둔 것", next: "다음 단계", deleted: "이 폴더에서 지운 것",
    end: "허브를 닫았습니다. 이 세션은 닫으셔도 됩니다.",
  },
};

const cannot = why => { console.log(`cannot report: ${String(why).replace(/\s*\n\s*/g, " ")}`); process.exit(2); };
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const list = v => Array.isArray(v) ? v : [];
const texts = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => typeof x === "string" ? x : isObj(x) ? said(x.what) ? x.what : JSON.stringify(x) : String(x)).filter(said); // an older record can hold one text for a list
const said = v => typeof v === "string" && v.trim() !== "";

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
  const left = names(path.join(hub, "handoff")).filter(n => /\.(patch|bundle)$/i.test(n)).sort();
  // A job without a pull request (`pr: false`) is told apart from what merged.
  const jobs = new Set(all.filter(i => i.pr === false).map(i => i.id));
  return { state, items: items.filter(i => !jobs.has(i.id)), jobs: items.filter(i => jobs.has(i.id)), other, records, raised, done, alone: [...alone.values(), ...aside], left };
}

// What in report.json has another form than the head of this file says, or null. The hub wrote it, so it is said and never dropped.
function misshaped(r) {
  const known = ["lead", "next", "deleted", ...LISTS, ...Object.keys(ENTRIES), ...FACTS], text = v => v === undefined || v === null || typeof v === "string";
  for (const key of Object.keys(r)) if (!known.includes(key)) return `it knows no "${key}"`;
  for (const key of ["lead", "next"]) if (!text(r[key])) return `"${key}" has to be a text`;
  for (const key of [...LISTS, "deleted"]) if (r[key] !== undefined && r[key] !== null && !(Array.isArray(r[key]) && r[key].every(x => typeof x === "string"))) return `"${key}" has to be a list of texts`;
  for (const [key, fields] of Object.entries(ENTRIES)) {
    if (r[key] === undefined || r[key] === null) continue;
    if (!Array.isArray(r[key]) || !r[key].every(isObj)) return `"${key}" has to be a list of { } entries`;
    for (const [i, e] of r[key].entries()) {
      for (const f of fields) if (!text(e[f])) return `${key} ${i + 1}: "${f}" has to be a text`;
      if (key !== "alone" && e.of !== undefined && !(Array.isArray(e.of) && e.of.every(id => typeof id === "string"))) return `${key} ${i + 1}: "of" has to be a list of records, such as ["N1 r1.1"]`;
      if (key === "followUps" && e.group && !GROUPS.includes(e.group)) return `${key} ${i + 1}: "group" is one of ${GROUPS.join(", ")}`;
      if (key === "followUps" && ![undefined, null, true, false].includes(e.seen)) return `${key} ${i + 1}: "seen" is true or false`;
    }
  }
  return null;
}

// The hub's words on this run's facts, and what is still missing.
function merge(old, now) {
  const missing = [], miss = (where, what) => missing.push(`missing: ${where}: ${what}`), taken = new Map();
  // The entries with words take their records first. One the script made and nobody wrote in gives way: the hub joined or settled its records.
  const take = (key, blank) => list(old[key]).map((e, i) => ({ key, e, where: `${key} ${i + 1}`, of: list(e.of), blank: blank(e) }));
  const mine = { settled: take("settled", () => false), care: take("care", e => !said(e.text)), followUps: take("followUps", e => !said(e.title) && !said(e.text)) };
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
  for (const id of Object.keys(now.records)) if (!taken.has(id)) (/ (unverified\.|w)\d+$/.test(id) ? care.push({ of: [id], text: "" }) : followUps.push({ of: [id], title: "", text: "" }));

  const wordless = { care: [], followUps: [], settled: [], group: [], seen: [] }, name = e => e.of.join(" + ") || "one of your own";
  for (const e of settled) if (!said(e.why)) wordless.settled.push(name(e));
  for (const e of care) if (!said(e.text)) wordless.care.push(name(e));
  const shown = followUps.map(e => {
    const named = [...new Set(e.of.map(id => (now.records[id] || {}).group).filter(Boolean))];
    if (named.length > 1) miss(name(e), `they are of different kinds (${named.join(", ")}); give each kind an entry of its own`);
    const group = named[0] || (GROUPS.includes(e.group) ? e.group : "");
    if (!group && !named.length) wordless.group.push(name(e));
    if (group === "bug" && typeof e.seen !== "boolean") wordless.seen.push(name(e));
    if (!said(e.title) || !said(e.text)) wordless.followUps.push(name(e));
    const { n, seen, title = "", text = "", issue = "", ...rest } = e;
    return { ...rest, group, ...(group === "bug" ? { seen: typeof seen === "boolean" ? seen : null } : {}), title, text, issue };
  });
  if (wordless.followUps.length) miss("followUps", `write "title" and "text" for ${wordless.followUps.join("; ")}`);
  if (wordless.group.length) miss("followUps", `set "group" to bug, old, more or put, since no reviewer named the kind of ${wordless.group.join("; ")}`);
  if (wordless.seen.length) miss("followUps", `set "seen", true only for a bug that was seen to happen, else false: ${wordless.seen.join("; ")}`);
  if (wordless.care.length) miss("care", `write "text", or move it to "settled" when it was verified since: ${wordless.care.join("; ")}`);
  if (wordless.settled.length) miss("settled", `write "why" nothing is left of ${wordless.settled.join("; ")}`);
  // The possible bugs first, and of those the ones that happened.
  const rank = e => (GROUPS.indexOf(e.group) + 1 || 9) * 2 - (e.seen === true ? 1 : 0);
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

// The walkthroughs are linked as files: the page of the report can come from a server that ends with the hub.
function markdown(r, lang, files) {
  const w = WORDS[lang === "en" ? "en" : "ko"], md = [`# ${w.title(flat(r.feature))}`, r.lead.trim()];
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
  section(w.other, r.other.map(i => `- ${i.id}: ${flat(i.title)}${i.pr ? ` (${link(i)})` : ""}${said(i.ext) ? `. ${flat(i.ext)}` : ""}${i.notes ? ` ${w.held(i.notes)}` : ""}`));
  const about = e => [...new Set(e.of.map(id => r.records[id].item))].join(", ");
  section(w.care, r.care.map(e => `- ${about(e) ? `${about(e)}: ` : ""}${flat(e.text)}`));
  md.push(`## ${w.left}`);
  if (r.notes.raised) md.push(w.count(r.notes.raised, r.notes.done + r.settled.flatMap(e => e.of).filter(id => / r\d+\.\d+$/.test(id)).length));
  if (!r.followUps.length) md.push(w.none);
  for (const g of ["seen", ...GROUPS]) {
    const mine = r.followUps.filter(e => g === "seen" ? e.group === "bug" && e.seen : e.group === g && !(g === "bug" && e.seen));
    if (!mine.length) continue;
    md.push(`**${w.groups[g]}**`, mine.map(e => {
      const places = [...new Set(e.of.map(id => r.records[id].place).filter(Boolean))].map(p => `\`${p}\``);
      const where = [about(e), ...places].filter(Boolean).join(", ");
      return `${e.n}. ${flat(e.title)}${/[.!?。]$/.test(flat(e.title)) ? "" : ":"} ${flat(e.text)}${where ? ` (${where})` : ""}${said(e.issue) ? ` → ${e.issue.trim()}` : ""}`;
    }).join("\n"));
  }
  section(w.specChanges, r.specChanges.map(l => `- ${flat(l)}`));
  section(w.alone, r.alone.map(d => `- ${[...(/ overruled\.\d+$/.test(d.id) ? [w.aside(d.id.split(" ")[0], flat(d.text))] : [d.text, d.answer]), d.why].filter(said).map(flat).join(" ")}`));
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

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0] || args[0].startsWith("--")) cannot("usage: report.cjs <hub folder>");
  const hub = path.resolve(args[0]), file = path.join(hub, "report.json"), now = facts(hub);
  let old = {};
  if (fs.existsSync(file)) {
    try { old = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { cannot(`report.json is not JSON (${e.message}); correct it, your words are in it`); }
    if (!isObj(old)) cannot("report.json holds no object; move it aside to begin again");
    if (Array.isArray(old.care)) old.care = old.care.filter(e => !isObj(e) || !("lost" in e)); // the script's own entry, written anew
    const wrong = misshaped(old);
    if (wrong) cannot(`report.json: ${wrong}; correct it, your words are in it`);
  }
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
