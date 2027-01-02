"use strict";
// An answer the dashboard could not deliver, on both copies drawn from data (page.cjs) and in both locales: its reason stands on the ticket for a minute,
// with and without controls, and its words stay until they are used or another answer is in. Words written before a to-do changed stand beside its
// field and never in it: no approval takes them along, by Send, by its keys or with all suggestions at once. What a ticket says of kept words and of its
// pull request is true: under an answer that was sent, for one text and for two, and for a pull request that is closed or merged.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { draw, item, ASKS, DASHBOARDS } = require("./page.cjs");

const SAYS = {
  ko: { gone: "이 항목이 방금 바뀌었거나 이미 처리되었습니다. 새로 그려진 내용을 확인해 주세요.", fail: "보내지 못했습니다. 허브 대화에서 답해 주세요.", open: "워크스루에서 보낸 질문이 아직 열려 있습니다. 허브의 답을 받은 뒤 승인합니다.",
    old: "이 항목이 바뀌기 전에 적은 내용입니다. 지금 보내는 답에는 들어가지 않습니다.", kept: "여기에 적었지만 허브에 전달되지 않은 내용입니다.", put: "답에 넣기", apart: "여기에 적었지만 보낸 답에는 들어가지 않은 내용입니다.", long: "답은 2,000자까지라서 넣지 못했습니다. 지워진 내용은 없으니 필요한 부분만 복사해 넣어 주세요.", drop: "지우기", how: "여기서 답하신 할 일은 더 이상 열려 있지 않습니다. 필요한 내용이면 허브 대화에서 전해 주세요.", none: ["답할 것 없음", "지금 답하실 것은 없습니다"], line: "전달되지 않은 답이 있습니다.",
    isOpen: "PR은 이미 열려 있습니다.", closed: "GitHub에서 닫힘", merged: "GitHub에서 이미 병합됨", left: /^(?:허브 대화에 알립니다\. )?승인할 것이 없습니다\./ },
  en: { gone: "This to-do just changed or was already handled. Check what the page shows now.", fail: "Could not send it. Answer in the hub chat.", open: "A question you sent from the walkthrough is still open. Approve after the hub answers it.",
    old: "You wrote this before the to-do changed. It does not go with the answer you send now.", kept: "You wrote this here, but it did not reach the hub.", put: "Put in the answer", apart: "You wrote this here, but it is not in the answer that was sent.", long: "Not put in: an answer holds 2,000 characters, and this would be longer. Nothing was deleted. Copy the part you need.", drop: "Discard", how: "The to-do you answered here is no longer open. If the hub needs to know, say it in the hub chat.", none: ["No answer due", "Nothing to answer right now"], line: "An answer did not arrive.",
    isOpen: "The PR is open already.", closed: "Closed on GitHub", merged: "Already merged on GitHub", left: /^(?:Tell the hub: t|T)here is nothing left to approve\./ } };
const WORDS = "Rename <b>it</b> first\nthen merge", HTML = "Rename &lt;b&gt;it&lt;/b&gt; first\nthen merge";
const dec = (id, o = {}) => ({ id, status: "open", text: `Which one for ${id}?`, options: ["This", "That"], recommend: "That", ...o });
const lanes = (...items) => [{ name: "Lane", countsAsPr: true, items }], walk = (n, o = {}) => ({ lanes: lanes(item("N1", "walk", 4, { walkthrough: `N1-w${n}`, reviewedDiff: `d${n}`, ...o })) });
const merge = head => ({ lanes: lanes(item("N2", "ready", 7, { pr: 7, head, walkthrough: "N2-w1", walkApproved: "N2-w1" })) }), stuck = ext => ({ lanes: lanes(item("N3", "blocked", 2, { ext })) }), ask = text => ({ decisions: [dec("K1", { text })] }), task = title => ({ needs: ["Add the secret"], title });
const code = unit => ({ decisions: [dec("CODE-N4", { text: "Commit this?", unit, items: ["N4"] })], lanes: lanes(item("N4", "active", 3)) });
const READY = { walkReady: ["N1"] }, TAKEN = { status: 201, json: async () => ({}) }, no = (why, status = 409) => ({ status, json: async () => ({ why }) });

// The page over a state, and what a developer does on a ticket: the field holds what the page drew into it, or what they typed since, and a send sends that.
async function open(file, lang, state, live, o) {
  const at = {}, typed = {}, p = await draw(file, { state: { lang, ...state }, live, now: "2026-12-31T09:00:00Z", fetch: url => /\/answer$/.test(url) ? at.reply() : { ok: true, status: 202, json: async () => ({}) }, ...o });
  const row = id => (p.html().match(/<ol class="todo">([\s\S]*?)<\/ol>/) || ["", ""])[1].split("</li>").find(x => x.includes(`<b>${id}</b>`)) || "", get = (id, re) => (row(id).match(re) || [])[1];
  const plain = s => s && s.replace(/&lt;/g, "<").replace(/&gt;/g, ">"), field = id => plain(get(id, /<textarea[^>]*>([^<]*)<\/textarea>/)), ans = id => get(id, /<form class="say" data-ans="(\d+)"/);
  const form = id => { const f = { dataset: { ans: ans(id) }, elements: { t: { value: typed[id] && typed[id].on === p.html() ? typed[id].value : field(id), focus() {}, style: {} } }, querySelector: () => null, closest: () => null }; return f; };
  const near = (sel, e) => ({ preventDefault() {}, target: { closest: q => q === sel ? e : null } }), submit = f => p.listener("submit", "form.say[data-ans]")(near("form.say[data-ans]", f));
  return Object.assign(at, { p, row, field, reply: () => TAKEN, posts: () => p.posts.filter(x => /\/answer$/.test(x.url)).map(x => x.body),
    reasons: id => [...row(id).matchAll(/<div class="sent fail" role="alert">([^<]*)</g)].map(m => m[1]),
    kept: id => { const [, says, words, rest] = row(id).match(/<div class="kept"><small>([^<]*)<\/small><div class="kept-t"[^>]*>([^<]*)<\/div>(.*?)<\/div>/) || []; return says ? [says, words, (rest.match(/>([^<]*)<\/button>/) || [])[1]] : []; },
    title: id => get(id, /<div class="q">(.*?)<\/div>/), count: () => p.html().match(/id="requests"[^]*?<b>(\d+)<\/b><\/h2>/)[1], none: () => [/<\/svg>([^<]*)<\/div><div class="rn-b">/, /<div class="rn-b"><b>([^<]*)</].map(re => (p.html().match(re) || [])[1]),
    drop: (key, detail = 1) => p.listener("click", "button[data-drop]")({ ...near("button[data-drop]", { dataset: { drop: key } }), detail }), pick: (id, k) => p.press({ "button[data-ans][data-opt]": { dataset: { ans: ans(id), opt: String(k) }, closest: () => null } }),
    type: (id, value) => { const f = form(id); f.elements.t.value = value; typed[id] = { on: p.html(), value }; p.listener("input", "form.say[data-ans]")({ type: "input", ...near("form.say[data-ans]", f) }); },
    send: async id => { submit(form(id)); await p.settle(); },
    keys: async id => { const f = form(id); f.requestSubmit = () => submit(f); p.listener("keydown", "form.say, .opts")({ key: "Enter", metaKey: true, ...near("form.say, .opts > button[data-opt]", { closest: () => ({ querySelector: () => f }) }) }); await p.settle(); },
    put: (id, talk) => { const says = where => ({ insertAdjacentHTML: (_, html) => { at.said = [where, html.replace(/<[^>]*>/g, "")]; } }), f = form(id), li = { querySelector: q => q === "form.say" ? f : q === "form.say textarea" ? f.elements.t : q === ".kept" ? row(id).includes('class="kept"') && says("over the old words") : q === ".request-body" ? { lastElementChild: says("under them") } : null }; at.said = null; p.ctx.Event = class {}; f.elements.t.dispatchEvent = () => p.listener("input", "form.say[data-ans]")({ type: "input", ...near("form.say[data-ans]", f) });
      const b = { dataset: { qaPut: talk }, textContent: "", classList: { add() {} }, closest: q => q === "li" ? li : { remove() {} } }; p.press({ [talk ? "[data-qa-put]" : "button[data-put]"]: b }); at.done = b.textContent; return f.elements.t.value; },
    read: async (s, l, ms) => { p.set({ state: { lang, ...s }, live: l }); await p.tick(); if (ms) { p.set({}); for (let k = 0; k < ms / 5000; k++) await p.tick(); } } });
}
const each = (name, fn) => { for (const file of DASHBOARDS) for (const lang of ["ko", "en"]) test(`${file.startsWith("canary") ? "Canary" : "Stable"}, ${lang}: ${name}`, () => fn(SAYS[lang], (...a) => open(file, lang, ...a))); };

each("a refused answer says why for a minute and keeps its words in the field while the ticket keeps its controls", async (T, page) => {
  for (const [why, reply, says] of [["the sync says no", () => no("questions"), T.open], ["the network failed", () => Promise.reject(new TypeError("Failed to fetch")), T.fail], ["a server error", () => no("", 500), T.fail]]) {
    const a = await page(walk(1), READY);
    a.reply = reply; a.type("N1", WORDS); a.pick("N1", 0); await a.send("N1");
    for (const [when, ms] of [["at once", 0], ["after a redraw", 5000], ["when its time is over", 60000]]) {
      if (ms) await a.read(walk(1), READY, ms - 5000);
      assert.deepEqual([a.reasons("N1"), a.field("N1"), a.kept("N1")], [ms === 60000 ? [] : [says], WORDS, []], `${why}, ${when}`);
    }
  }
});

each("a refused answer says why on a ticket that lost its controls, and its words stay there after the reason is over", async (T, page) => {
  const a = await page(walk(1), READY), off = { walkReady: [] };
  a.reply = () => { a.p.set({ live: off }); return no("changed"); };
  a.type("N1", WORDS); a.pick("N1", 0); await a.send("N1");
  for (const [when, ms] of [["at once", 0], ["after a redraw", 5000], ["when its time is over", 60000]]) {
    if (ms) await a.read(walk(1), off, ms - 5000);
    assert.deepEqual([a.field("N1"), a.reasons("N1"), a.kept("N1")], [undefined, ms === 60000 ? [] : [T.gone], [T.kept, HTML, undefined]], when);
  }
  await a.read(walk(1), READY);
  assert.deepEqual([a.field("N1"), a.kept("N1")], [WORDS, []], "the same round takes an answer again: they are back in its field");
});

each("the minute of a reason starts when the page is on the screen", async (T, page) => {
  const a = await page(walk(1), READY), doc = a.p.ctx.document;
  a.reply = () => { doc.visibilityState = "hidden"; return no("questions"); };
  a.pick("N1", 0); await a.send("N1");
  await a.read(walk(1), READY, 300000);
  assert.deepEqual(a.reasons("N1"), [T.open]);
  doc.visibilityState = "visible";
  await a.read(walk(1), READY, 30000);
  assert.deepEqual(a.reasons("N1"), [T.open], "shown for the first time");
  await a.read(walk(1), READY, 60000);
  assert.deepEqual(a.reasons("N1"), []);
});

each("words of an earlier round stand beside the next one's field, and its approval goes without them, by Send and by its keys", async (T, page) => {
  for (const by of ["send", "keys"]) for (const more of ["", "Good now"]) {
    const a = await page(walk(1), READY), why = `${by}, ${more || "nothing typed"}`;
    a.reply = () => { a.p.set({ state: { lang: a.p.ctx.HUB_STATE.lang, ...walk(2) } }); return no("changed"); };
    a.type("N1", WORDS); a.pick("N1", 0); await a.send("N1");
    for (let k = 0; k < 3; k++) { assert.deepEqual([a.field("N1"), a.kept("N1")], ["", [T.old, HTML, T.put]], `${why}, drawing ${k}`); await a.read(walk(2), READY); }
    if (more) { a.type("N1", more); await a.read(walk(2), READY); assert.deepEqual([a.field("N1"), a.kept("N1")[0]], [more, T.old], "what they type now is the new round's"); }
    a.p.run("movedAt = 0"); a.reply = () => TAKEN;
    a.pick("N1", 0); await a[by]("N1");
    assert.deepEqual(a.posts().slice(1).map(b => [b.kind, b.round, b.text]), [["walk", "N1-w2", more || undefined]], why);
    await a.read(walk(3), READY);
    assert.deepEqual([a.field("N1"), a.kept("N1")], ["", []], `${why}: over with the answer`);
  }
});

each("a press puts the old words into the field, after what is there, and they go with the answer", async (T, page) => {
  const a = await page(walk(1), READY);
  a.type("N1", WORDS); await a.read(walk(2), READY);
  a.type("N1", "Good now");
  assert.equal(a.put("N1"), `Good now\n${WORDS}`);
  await a.read(walk(2), READY);
  assert.deepEqual([a.field("N1"), a.kept("N1")], [`Good now\n${WORDS}`, []]);
  a.pick("N1", 0); await a.send("N1");
  assert.deepEqual(a.posts().map(b => [b.round, b.text]), [["N1-w2", `Good now\n${WORDS}`]]);
});

each("an answer that leaves the to-do open leaves the old words beside it: not yet, not sure, and a question", async (T, page) => {
  for (const [k, more] of [[1, ""], [2, ""], [1, "Not this way"], [null, "Why so?"]]) {
    const a = await page(walk(1), READY), why = `row ${k}, ${more || "nothing typed"}`;
    a.type("N1", WORDS); await a.read(walk(2), READY);
    if (more) a.type("N1", more);
    if (k !== null) a.pick("N1", k);
    await a.send("N1");
    assert.deepEqual(a.posts().map(b => [b.kind, b.text]), [["note", more || undefined]], why);
    a.p.run("for (const k in SENT) delete SENT[k]"); await a.read(walk(2), READY); // the hub handled it, and the same round waits again
    assert.deepEqual([a.field("N1"), a.kept("N1")], ["", [T.old, HTML, T.put]], why);
  }
  const d = { decisions: [dec("K1")] }, b = await page(d, {});
  b.type("K1", WORDS); await b.read({ decisions: [dec("K1", { text: "Another one?" })] }, {});
  b.pick("K1", 2); await b.send("K1");
  assert.equal(b.posts()[0].explain, true);
  b.p.run("for (const k in SENT) delete SENT[k]"); await b.read({ decisions: [dec("K1", { text: "Another one?" })] }, {});
  assert.deepEqual(b.kept("K1"), [T.old, HTML, T.put], "a decision they are not sure about");
  // A reply in their own words alone, with no row chosen, settles nothing on the other kinds either.
  for (const [id, was, is] of [["K1", ask("Ten?"), ask("Twenty?")], ["CODE-N4", code(1), code(2)], ["N3", stuck("No key"), stuck("No disk")]]) {
    const e = await page(was, {});
    e.type(id, WORDS); await e.read(is, {}); e.type(id, "In my words"); await e.send(id);
    assert.deepEqual(e.posts().map(b => [b.ref, b.text, b.option]), [[id === "K1" || id === "N3" ? id : "CODE-N4", "In my words", undefined]]);
    e.p.run("for (const k in SENT) delete SENT[k]"); await e.read(is, {});
    assert.deepEqual([e.field(id), e.kept(id)], ["", [T.old, HTML, T.put]], id);
  }
  // The to-do changes while such an answer is out: only the words that went with it are over.
  const c = await page(walk(1), READY); let take; c.reply = () => new Promise(r => { take = r; });
  c.type("N1", "One"); await c.read(walk(2), READY); c.type("N1", "Two"); c.pick("N1", 1); await c.send("N1");
  await c.read(walk(3), READY); take(TAKEN); await c.p.settle(); await c.read(walk(3), READY);
  assert.deepEqual(c.kept("N1"), [T.old, "One", T.put]);
});

each("old words that do not fit into the answer stay beside it, and the ticket says why", async (T, page) => {
  const long = "x".repeat(1995), at = async (...texts) => { const a = await page(walk(1), READY); for (const [k, t] of texts.entries()) { a.type("N1", t); await a.read(walk(k + 2), READY); } return a; };
  for (const [texts, now] of [[[long], "Good now"], [["y".repeat(1500), "z".repeat(1500)], ""]]) {
    const a = await at(...texts);
    if (now) a.type("N1", now);
    assert.equal(a.put("N1"), now);
    assert.deepEqual(a.said, ["over the old words", T.long], "at once, and where a redraw puts it");
    await a.read(walk(texts.length + 1), READY);
    assert.deepEqual([a.reasons("N1"), a.field("N1"), a.kept("N1")], [[T.long], now, [T.old, texts.join("\n"), T.put]]);
    a.pick("N1", 0); await a.send("N1");
    assert.deepEqual(a.posts().map(b => b.text), [now || undefined]);
  }
  const a = await at(long); a.type("N1", "Good now"); a.put("N1"); a.type("N1", "Good");
  assert.equal(a.put("N1"), `Good\n${long}`, "2,000 fit");
  await a.read(walk(2), READY);
  assert.deepEqual([a.reasons("N1"), a.kept("N1")], [[], []], "what it said is over");
  a.pick("N1", 0); await a.send("N1");
  assert.deepEqual(a.posts().map(b => b.text), [`Good\n${long}`]);
});

each("the talk's button of the same name puts in no more than an answer holds, and the ticket says why", async (T, page) => {
  const long = "x".repeat(1995), a = await page(walk(1), READY);
  for (const [typed, says, said, over] of [["Good now", "Keep ten.", null, false], [long, "Keep ten.", ["under them", T.long], true], ["Short", "Keep ten.", null, false]]) {
    a.type("N1", typed);
    assert.equal(a.put("N1", says), over ? typed : `${typed}\n${says}`);
    assert.deepEqual([a.said && a.said[1] ? a.said : null, a.done !== ""], [said, !over], "the button says that it is in only when it is");
    await a.read(walk(1), READY);
    assert.deepEqual([a.reasons("N1"), a.field("N1")], [over ? [T.long] : [], over ? typed : `${typed}\n${says}`]);
  }
  a.pick("N1", 0); await a.send("N1");
  assert.deepEqual(a.posts().map(b => b.text), ["Short\nKeep ten."]);
});

each("words nobody sent are kept through two changes, and those begun while an answer is out are not lost with it", async (T, page) => {
  const a = await page(walk(1), READY);
  a.type("N1", "One"); await a.read(walk(2), READY); a.type("N1", "Two"); await a.read(walk(3), READY);
  assert.deepEqual([a.field("N1"), a.kept("N1")[1]], ["", "One\nTwo"]);
  let take; a.reply = () => new Promise(r => { take = r; });
  a.type("N1", "Three"); a.pick("N1", 0); await a.send("N1");
  await a.read(walk(3), { walkReady: [] });
  assert.deepEqual(a.kept("N1"), [], "an answer that is out is not called undelivered");
  await a.read(walk(4), READY); take(TAKEN); await a.p.settle();
  await a.read(walk(4), READY);
  assert.deepEqual(a.kept("N1"), [], "sent, with the old ones in sight");
  a.type("N1", "Four"); a.pick("N1", 0); await a.send("N1"); a.type("N1", "Five"); // out, and they type on
  await a.read(walk(5), READY); take(TAKEN); await a.p.settle(); await a.read(walk(6), READY);
  assert.deepEqual(a.kept("N1"), [T.old, "Five", T.put]);
});

each("words the sync did store are not called undelivered, and words beside another tab's answer are", async (T, page) => {
  for (const [text, kept] of [[WORDS, []], ["Other words", [T.apart, HTML, undefined]]]) {
    const a = await page(walk(1), READY);
    a.reply = () => Promise.reject(new Error("timeout"));
    a.type("N1", WORDS); a.pick("N1", 0); await a.send("N1");
    await a.read(walk(1), { ...READY, answers: [{ id: "x", at: Date.parse("2026-12-31T09:00:00Z"), kind: "walk", ref: "N1", round: "N1-w1", text }] });
    assert.deepEqual([a.reasons("N1"), a.kept("N1")], [[], kept], text);
    if (!kept.length) { await a.read({}, {}); assert.equal(a.row("N1"), "", "it arrived, so it leaves no row"); }
    await a.read(walk(2), READY);
    assert.deepEqual([a.field("N1"), a.kept("N1").length], ["", kept.length], text);
  }
});

each("words under an answer that was sent are said to be not in it, and never that they did not reach the hub", async (T, page) => {
  const sent = a => (a.row("N1").match(/role="status"[^>]*>([^<]*)/) || [])[1];
  for (const [why, k, now] of [["not yet", 1, ""], ["not sure", 2, ""], ["a question", null, "Why so?"]]) {
    const a = await page(walk(1), READY, { calm: true });
    a.type("N1", WORDS); await a.read(walk(2), READY);
    if (now) a.type("N1", now); else a.pick("N1", k);
    await a.send("N1");
    assert.ok(sent(a), why);
    assert.deepEqual(a.kept("N1"), [T.apart, HTML, undefined], why);
  }
  const b = await page(walk(1), READY, { calm: true }); let take; b.reply = () => new Promise(r => { take = r; });
  b.type("N1", "One"); b.pick("N1", 0); await b.send("N1"); b.type("N1", "One and more"); take(TAKEN); await b.p.settle();
  assert.deepEqual([!!sent(b), b.kept("N1")], [true, [T.apart, "One and more", undefined]], "typed on while it was out");
  const c = await page(walk(1), READY);
  c.type("N1", WORDS); await c.read(walk(1), { walkAsked: { N1: { round: "N1-w1" } } });
  assert.deepEqual(c.kept("N1"), [T.apart, HTML, undefined], "approved on the walkthrough's own page");
  await c.read(walk(1), { walkReady: [] });
  assert.deepEqual(c.kept("N1"), [T.kept, HTML, undefined], "no answer was sent");
});

const both = n => ({ lanes: lanes(...walk(n).lanes[0].items, ...stuck("No " + n).lanes[0].items) });
each("the box with kept words has the sentence over it as its name", async (T, page) => {
  const a = await page(both(1), READY);
  for (const id of ["N1", "N3"]) a.type(id, WORDS);
  await a.read(both(2), READY);
  const names = () => [...a.p.html().matchAll(/<div class="kept-t"([^>]*)>/g)].map(m => [/role="group"/.test(m[1]), (m[1].match(/aria-label="([^"]*)"/) || [])[1]]);
  assert.deepEqual(names(), [[true, T.old], [true, T.old]]);
  await a.read(both(2), { walkReady: [] });
  assert.deepEqual(names(), [[true, T.kept], [true, T.old]], "without its controls");
});

each("the box with kept words keeps the keyboard over a redraw, each on its own row", async (T, page) => {
  const a = await page(both(1), READY), doc = a.p.ctx.document, rows = ["walk:N1", "blocked:N3"];
  for (const at of [0, 1]) {
    const make = () => rows.map(row => ({ row, dataset: {}, textContent: WORDS, scrollTop: 0, matches: q => q.split(", ").includes(".kept-t"), closest: q => /\bli\b/.test(q) ? { dataset: { row }, querySelector: () => null } : null, focus() { doc.activeElement = this; } }));
    const old = make(), drawn = make();
    a.p.app.contains = e => old.includes(e); a.p.app.querySelectorAll = q => q.split(", ").includes(".kept-t") ? drawn : [];
    doc.activeElement = old[at]; a.p.run("lastInput = 5"); a.p.run("render()");
    assert.deepEqual([drawn.indexOf(doc.activeElement), a.p.run("lastInput")], [at, 5], rows[at]);
  }
});

each("a redraw leaves long words at the place they were read to", async (T, page) => {
  const a = await page(walk(1), READY), text = "Line\n".repeat(400).trim(), box = () => ({ textContent: text, scrollTop: 0 });
  a.type("N1", text); await a.read(walk(2), READY);
  let now = box(), html = a.p.html(); now.scrollTop = 90;
  a.p.app.querySelectorAll = q => { if (q !== ".kept-t") return []; if (a.p.html() !== html) { html = a.p.html(); now = box(); } return [now]; };
  const was = now;
  await a.read({ ...walk(2), title: "Other" }, READY);
  assert.deepEqual([now === was, now.scrollTop], [false, 90]);
});

each("every other to-do with a field follows the same rule, and a task of their own, which does not change, keeps its words", async (T, page) => {
  for (const [id, was, is, old] of [["N2", merge("abc1234"), merge("def5678"), 1], ["N3", stuck("No key"), stuck("No disk"), 1], ["K1", ask("Ten?"), ask("Twenty?"), 1], ["01", task("A"), task("B"), 0]]) {
    const a = await page(was, {});
    a.type(id, WORDS); await a.read(was, {});
    assert.deepEqual([a.field(id), a.kept(id)], [WORDS, []], `${id}: the same to-do`);
    await a.read(is, {});
    assert.deepEqual([a.field(id), a.kept(id)], old ? ["", [T.old, HTML, T.put]] : [WORDS, []], id);
  }
});

each("all suggestions at once leave out a ticket with old words, and send none of them where they chose its row themselves", async (T, page) => {
  for (const now of ["", "New words"]) {
  const asks = text => ({ decisions: [dec("K1", { text }), dec("K2"), dec("K3")] }), a = await page(asks("Ten?"), {}), band = act => a.p.press({ "[data-bk]": { dataset: { bk: act } } });
  a.type("K1", WORDS); await a.read(asks("Twenty?"), {});
  if (now) a.type("K1", now);
  assert.match(a.p.html(), /class="bk-lead"><span>[^<]*2/, "two of the three");
  band("apply"); await a.read(asks("Twenty?"), {});
  assert.deepEqual(["K1", "K2", "K3"].map(id => /aria-pressed="true"/.test(a.row(id))), [false, true, true]);
  a.pick("K1", 0); band("send");
  for (let k = 0; k < 4; k++) await a.p.settle();
  assert.deepEqual(a.posts().map(b => [b.ref, b.option, b.text]), [["K1", "This", now || undefined], ["K2", "That", undefined], ["K3", "That", undefined]], now || "nothing typed since");
  }
});

each("a to-do that leaves the list with an answer that did not arrive leaves a row with the reason and the words, and no to-do", async (T, page) => {
  const gone = { lanes: lanes(item("N1", "active", 2), item("N2", "active", 6), item("N3", "active", 2), item("N4", "active", 3)) };
  for (const [id, was, is, live = {}] of [["N1", walk(1), walk(2), READY], ["N2", merge("abc1234"), merge("def5678")], ["N3", stuck("No key"), stuck("No disk")], ["K1", ask("Ten?"), ask("Twenty?")], ["CODE-N4", code(1), code(2)]])
    for (const [says, reply] of [[T.gone, () => no("gone")], [T.fail, () => Promise.reject(new TypeError("Failed to fetch"))]]) {
      const a = await page(was, live), title = a.title(id);
      a.reply = reply; a.type(id, WORDS); if (id !== "N3") a.pick(id, 0); await a.send(id);
      assert.deepEqual([a.reasons(id), a.field(id)], [[says], WORDS], id);
      for (const [ms, reasons] of [[0, [says]], [40000, [says]], [15000, []], [30000, []]]) {
        if (ms === 30000) await a.p.tick(600000); // ten minutes at once, then every 5 s again
        await a.read(gone, live, ms);
        assert.deepEqual([a.reasons(id), a.kept(id), a.title(id), a.count()], [reasons, [T.kept, HTML, T.drop], title, "0"], `${id}, ${says}, ${ms} ms on`);
        assert.doesNotMatch(a.row(id), /data-ans|<textarea|data-put/, "nothing there answers");
      }
      assert.deepEqual([a.none(), /class="next"|class="todo" href/.test(a.p.html()), a.p.ctx.document.title.includes("1")], [T.none, false, false], "the page asks for nothing, and does not say that nothing is there");
      await a.read(is, live);
      assert.deepEqual([a.reasons(id), a.field(id), a.kept(id), a.count()], [[], "", [T.old, HTML, T.put], "1"], `${id}: the next one takes the words, and not the reason`);
      await a.read(gone, live);
      assert.equal(a.row(id), "", "and with it the row is over");
    }
});

each("words of a refused answer stay on the page when its to-do first changed in its place and then left the list", async (T, page) => {
  const gone = { lanes: lanes(item("N1", "active", 2)) };
  for (const [why, reply, wait, says] of [["refused, and changed at once", () => no("gone"), 0, [T.gone]], ["no network, and changed after the reason was read", () => Promise.reject(new TypeError("Failed to fetch")), 65000, []]]) {
    const a = await page(walk(1), READY);
    a.reply = reply; a.type("N1", WORDS); a.pick("N1", 0); await a.send("N1");
    if (wait) await a.read(walk(1), READY, wait);
    await a.read(walk(2), READY);
    assert.deepEqual([a.reasons("N1"), a.kept("N1")], [says, [T.old, HTML, T.put]], why);
    await a.read(gone, READY);
    assert.deepEqual([a.reasons("N1"), a.kept("N1"), a.count()], [says, [T.kept, HTML, T.drop], "0"], why);
    await a.read(gone, READY, 65000);
    assert.deepEqual([a.reasons("N1"), a.kept("N1")], [[], [T.kept, HTML, T.drop]], `${why}: they outlast the reason`);
    a.drop("walk:N1");
    assert.equal(a.row("N1"), "", why);
  }
  const b = await page(walk(1), READY); b.reply = () => no("gone");
  b.type("N1", WORDS); b.pick("N1", 0); await b.send("N1"); await b.read(walk(2), READY);
  b.pick("N1", 0); await b.send("N1"); await b.read(gone, READY, 65000);
  assert.deepEqual([b.posts().map(x => x.text), b.kept("N1")], [[WORDS, undefined], [T.kept, HTML, T.drop]], "the next round's answer, refused as well, held none of them");
});

each("two such rows stand where their to-dos stood, uncounted, until they are put away; without words one goes with its reason", async (T, page) => {
  const both = { ...walk(1), decisions: [dec("K1"), dec("K2"), dec("K3")] }, left = { decisions: [dec("K2")] }, order = a => [...a.p.html().matchAll(/<span class="stub"><b>([^<]*)</g)].map(m => m[1]), a = await page(both, READY);
  a.reply = () => no("gone");
  a.type("N1", WORDS); await a.send("N1"); a.pick("K1", 0); await a.send("K1"); a.type("K1", "Typed after it"); a.type("K3", "Never sent");
  await a.read(left, READY);
  assert.deepEqual([order(a), a.count(), a.reasons("K1"), a.kept("K1"), a.reasons("K2")], [["K1", "K2", "N1"], "1", [T.gone], [], []]); a.drop("walk:N1", 2);
  assert.deepEqual(a.kept("N1"), [T.kept, HTML, T.drop], "not by the second click of a double click");
  a.drop("walk:N1");
  assert.deepEqual([a.reasons("N1"), a.kept("N1")], [[T.gone], []], "the reason has its minute");
  await a.read(left, READY, 65000);
  assert.deepEqual([order(a), a.count()], [["K2"], "1"]);
  await a.read(both, READY);
  assert.deepEqual([a.field("N1"), a.kept("N1"), a.field("K1"), a.field("K3")], ["", [], "Typed after it", "Never sent"], "put away for good, and what was never sent stays");
});

each("the reason of a failed answer does not stand on a to-do that changed in its place, and the one that says so does", async (T, page) => {
  for (const [reply, says] of [[() => Promise.reject(new Error("timeout")), []], [() => no("gone"), [T.gone]]]) {
    const a = await page(walk(1), READY);
    a.reply = reply; a.pick("N1", 0); await a.send("N1"); await a.read(walk(2), READY);
    assert.deepEqual(a.reasons("N1"), says);
  }
});

each("a walkthrough's ticket calls its pull request open only while GitHub does not say that it is closed or merged", async (T, page) => {
  const pr = { pr: 41, prUrl: "https://github.com/acme/app/pull/41" }, at = state => ({ prs: { N1: { pr: 41, state } } });
  for (const live of [{ walkReady: [] }, READY]) {
    for (const now of [{}, at("OPEN")]) { const a = await page(walk(1, pr), { ...live, ...now }); assert.ok(a.row("N1").includes(T.isOpen) && !/nothing left|승인할 것이/.test(a.row("N1"))); }
    for (const [state, says] of [["CLOSED", T.closed], ["MERGED", T.merged]]) {
      const a = await page(walk(1, pr), { ...live, ...at(state) });
      assert.ok(!a.row("N1").includes(T.isOpen) && T.left.test(a.row("N1").split(`<div class="how">${says}. `)[1]), `${state}: ${a.row("N1")}`);
    }
  }
  const b = await page(walk(1, { ...pr, pr: 42 }), at("CLOSED"));
  assert.ok(b.row("N1").includes(T.isOpen), "what GitHub said of the pull request before this one");
});

for (const lang of ["ko", "en"]) test(`Canary, ${lang}: a folded to-do section says that an answer did not arrive`, async () => {
  const a = await open(DASHBOARDS[1], lang, walk(1), READY);
  a.reply = () => no("gone"); a.type("N1", WORDS); await a.send("N1"); await a.read({}, {});
  assert.ok(a.p.run("LINES.ask").includes(SAYS[lang].line));
});

// The rows of the list as the page measures them: 100 px each, one under the other. Gives the names the page knows them by.
function stand(p, moves) {
  const drawn = {}, rows = () => drawn[p.html()] ??= [...p.html().matchAll(/<li class="(?:tn-|lost)[^]*?<\/li>/g)].map(([html], k) => ({ dataset: {}, style: {}, classList: { add() {} }, closest: () => null, getBoundingClientRect: () => ({ left: 0, top: 100 * k }),
    querySelector: s => s === ".stub b" ? { textContent: html.match(/<b>([^<]*)/)[1] } : s === ".sent" && html.includes('class="sent') ? { classList: { add: () => moves.push("in") } } : null, animate: f => moves.push(f[0].transform) }));
  p.app.querySelectorAll = q => q === "ol.todo > li" ? rows() : [];
  return () => rows().map(e => e.dataset.row);
}

each("the row of an answer keeps its own place beside another to-do of the same item, and speaks of the answer alone", async (T, page) => {
  const moves = [];
  const next = { lanes: lanes(item("N1", "ready", 7, { pr: 7, head: "abc1234", walkthrough: "N1-w1", walkApproved: "N1-w1" })) }, needs = { needs: ["Add the secret", "Pay the bill"] }, prompt = { workers: { N1: { state: "waiting", tool: "Bash", terminal: "term_1", wait: { source: "hook" } } } };
  for (const [was, ids, is, live] of [[walk(1), ["N1"], next, {}], [walk(1), ["N1"], { lanes: lanes(item("N1", "active", 3)) }, prompt], [needs, ["01", "02"], {}, {}]]) {
    const a = await page(was, READY); a.reply = () => no("gone");
    for (const id of ids) { a.type(id, WORDS); await a.send(id); }
    await a.read(is, live); stand(a.p, moves); a.p.run("render()");
    const lost = [...a.p.html().matchAll(/<li class="lost">[^]*?<div class="how">([^<]*)</g)].map(m => m[1]);
    assert.deepEqual(lost, ids.map(() => T.how));
    assert.equal(a.p.html().split(/<li class="(?:tn-|lost)/).length - 1, 2, "two rows of one name");
    await a.read(is, live, 35000); moves.length = 0; await a.read(is, live, 65000);
    assert.deepEqual(moves.splice(0), [], "a redraw moves none of them");
    const spot = said => a.p.ctx.spotOf({ dataset: { drop: "walk:N1" }, matches: () => false, textContent: T.drop, closest: () => ({ id: "requests", querySelector: () => ({ textContent: "N1", childNodes: [{ textContent: said }] }) }) });
    assert.equal(spot(T.gone), spot(""), "the keyboard stays on the button when the reason over it goes");
  }
});

each("every row the list can hold has a name of its own, which a prompt keeps when its details arrive, and none moves at a redraw", async (T, page) => {
  const wait = (terminal, ready) => ({ terminal, wait: { since: 1 }, ...(ready && { prompts: [{ terminal: terminal || "", key: String(terminal || 0).slice(-1).repeat(32), permission: true, actions: ["allow", "deny"] }] }) }), at = (ready, ...terms) => ({ state: "waiting", waits: terms.map(t => wait(t, ready)) });
  const two = ready => ({ workers: { N5: at(ready, "term_5"), N6: at(ready, "term_6") } }), one = ready => ({ workers: { N5: at(ready, "term_5", "term_6") } }), bare = ready => ({ workers: { N5: at(ready, null, null) } });
  const hub = (state, cause) => ({ hubSession: { state, cause, since: "2026-12-31T08:50:00Z", wakes: { count: 0, at: null } } }), prompted = hub("waiting", "prompt"), stalled = hub("stalled"), old = { at: "2026-12-31T08:00:00Z" }, item5 = { lanes: lanes(item("N5", "active", 2), item("N6", "active", 2)) };
  const all = { ...ASKS.state, needs: ["Add the secret", "Add the secret"] }, a = await page({}, {}), moves = [], names = stand(a.p, moves);
  for (const [is, n, before, live = before] of [[item5, 2, two(), two(true)], [item5, 2, one(), one(true)], [item5, 2, bare(), bare(true)], [item5, 2, { ...prompted, workers: { N5: at(true, "term_5") } }], [{ ask: "Approve N3 first" }, 2, prompted], [{ ask: "Approve N3 first" }, 2, stalled], [{ ask: "Approve N3 first" }, 2, old], [null, 2, {}],
    [all, 10, { ...ASKS.live, ...stalled }], [all, 10, { ...ASKS.live, ...prompted }]]) { // null: no state.js to read
    const read = async live => { a.p.set({ state: is, live }); for (let k = 0; k < 7; k++) await a.p.tick(); };
    await read(before); const was = names();
    await read(live); moves.length = 0; await read(live);
    const now = names();
    assert.deepEqual([now.length, new Set(now).size, now.filter(x => !x || /undefined|null/.test(x)), now, moves], [n, n, [], was, []]);
  }
  for (const terms of [["term_5", "term_6"], ["term_6"]]) { await a.read(item5, { workers: { N5: at(true, ...terms) } }); assert.deepEqual(names(), terms.map(t => `wait:N5:${t}`), "the second keeps its name once the first is answered"); }
});
