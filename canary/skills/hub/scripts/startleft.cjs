"use strict";
// What closed hubs handed over to this start, as questions of its start page. startsteps.cjs asks for it, and no model writes these texts again. It writes nothing.
//   handed(<hub folder>, "ko" | "en" or none for the document's own) → { lang, hubs, questions, all, wrong }
//   linked(<hub folder>) → the link of each of `all` that has one, by its id
// It reads each folder beside <hub> whose handover.taken names <hub> by its folder name, so a session that goes on with a start finds the same: handover.json as it was taken, and from report.json the links that were written since.
//   lang       the one it was asked for, else the one of the first document
//   hubs       [{ hub, name, filed: [{ title, option, note, url }] }]: the folder, the name of its feature, and what has its issue, with the link
//   questions  as startserve.cjs takes them, group "left", with `of` { hub, n, state, about, file }: the folder, the follow-up, where it stood, what its report says for the line of spec.md, and the option that asks for an issue, where it has one.
//              What asks for an issue stands among them until it has one: startsteps.cjs says which are filed, and when
//              given { option, note } is there for what was decided and is work: it is shown with that answer and not asked. What was put off ("later") or not answered ("open") has none
//   all        [{ id, hub, n, title, url }]: each entry that was not decided against, by the id of its question, with its link or ""
//   wrong      a sentence for each document that cannot be read
// What was decided against is in none of them. Of each text only the option and the note are the developer's own.
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");

const T = {
  en: { kinds: { seen: "Bug", bug: "Suspected bug", old: "Older problem", more: "To improve", put: "Put off" }, other: "Left over", cells: ["When it is a problem", "If it is left", "Size of the fix", "Evidence"], place: "Place", note: "What you said then",
    work: "You decided this at the last close.", later: "You put this off at the last close.", open: "This was not answered at the last close." },
  ko: { kinds: { seen: "버그", bug: "버그 의심", old: "기존 문제", more: "보강할 것", put: "미뤄 둔 일" }, other: "남은 일", cells: ["언제 문제가 되나", "그대로 두면", "고치는 크기", "근거"], place: "위치", note: "그때 하신 말씀",
    work: "지난 마무리에서 정하신 일입니다.", later: "지난 마무리에서 나중에 정하기로 하신 일입니다.", open: "지난 마무리에서 답하지 않으신 일입니다." },
};
const FILE = ["File it as an issue", "이슈로 등록"]; // the option of report.cjs that asks for an issue
const said = v => typeof v === "string" && v.trim() !== "", isObj = v => v !== null && typeof v === "object" && !Array.isArray(v), list = v => (Array.isArray(v) ? v : []).filter(isObj);
const json = file => JSON.parse(fs.readFileSync(file, "utf8"));

function handed(hub, lang) {
  const root = path.dirname(hub), all = { lang, hubs: [], questions: [], all: [], wrong: [] };
  for (const from of fs.readdirSync(root).sort()) {
    const at = name => path.join(root, from, name);
    try { if (json(at("handover.taken")).slug !== path.basename(hub)) continue; } catch { continue; } // nobody took it, or takeover.cjs says that the mark cannot be read
    let doc, report = {};
    try { doc = json(at("handover.json")); if (!isObj(doc) || !Array.isArray(doc.entries) || !doc.entries.every(isObj)) throw Error("it is no hand-over document"); } catch (e) { all.wrong.push(`handover.json of ${from} cannot be read: ${e.code || e.message}`); continue; }
    try { report = json(at("report.json")); } catch (e) { if (e.code !== "ENOENT") { all.wrong.push(`report.json of ${from} cannot be read: ${e.code || e.message}`); continue; } }
    all.lang ||= doc.lang === "ko" ? "ko" : "en";
    const W = T[all.lang] || T.en, filed = [], key = crypto.createHash("sha256").update(from).digest("hex").slice(0, 6), link = n => list(report.followUps).find(f => f.n === n)?.issue;
    for (const e of doc.entries.filter(e => e.state !== "none")) {
      const id = `left-${key}-n${e.n}`, url = [link(e.n), e.issue].find(said) || "", file = (e.options || []).find(o => FILE.includes(o?.name))?.name, { option = "", note = "" } = e.answer || {}, places = [...new Set(list(e.found).map(f => f.place).filter(said))].join(" · ");
      all.all.push({ id, hub: from, n: e.n, title: e.title, url });
      if (url) { filed.push({ title: e.title, option, note, url }); continue; }
      const work = e.state === "work", cells = [...[e.when, e.leave, e.size, e.evidence].map((text, i) => ({ name: W.cells[i], text, ...(i === 3 && said(e.mark) && { mark: e.mark }) })), { name: W.place, text: places }, { name: W.note, text: note }];
      all.questions.push({ id, group: "left", name: W.kinds[e.group === "bug" && e.mark === "seen" ? "seen" : e.group] || W.other, ask: e.title, text: `${W[e.state]} ${e.text || ""}`.trim(), cells: cells.filter(c => said(c.text)),
        options: e.options, recommend: e.recommend, why: e.why, words: true, bulk: !work, of: { hub: from, n: e.n, state: e.state, about: [e.text, places, e.evidence].filter(said).join(" · "), file }, ...(work && { given: { option, note } }) });
    }
    all.hubs.push({ hub: from, name: said(doc.feature) ? doc.feature : from, filed });
  }
  for (const h of all.hubs) if (all.hubs.some(o => o !== h && o.name === h.name)) h.same = true; // two of one name are told apart by their folders
  for (const h of all.hubs) if (h.same) { h.name = `${h.name} (${h.hub})`; delete h.same; }
  return all;
}
const linked = hub => Object.fromEntries(handed(hub).all.filter(e => e.url).map(e => [e.id, e.url]));
module.exports = { handed, linked, FILE };
