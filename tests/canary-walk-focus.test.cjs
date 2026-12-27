"use strict";
// walk-focus, an experiment of the preview: the walkthrough page puts what the developer has to judge before what is proven.
// The first section opens with the areas of risk and names what its rows count, a review note that did not block is "set aside"
// and one about the walkthrough's own text is told apart, a long list of proofs and each design decision fold to one line, the
// files no chapter explains stand behind one line, an edge case of the flow is a side branch of one line, and the approval's
// dialog says what was not read. Stable's page has none of it.
// The page's own script runs here in a stand-in window, as in walkthrough.test.cjs. How the page looks is for a browser to show.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (...f) => fs.readFileSync(path.join(ROOT, ...f), "utf8");
const PAGE = read("canary/skills/hub/templates/walkthrough.html"), STABLE = read("skills/hub/templates/walkthrough.html");
const CSS = PAGE.match(/<style>([\s\S]*?)<\/style>/)[1];
// What the page's style sheet gives one selector, the rules inside a media query left out.
// A selector a case reads has one rule there: with a second one, what the case read would not be what holds.
const rule = selector => { const all = CSS.split("\n").filter(l => !l.startsWith("@media") && !l.startsWith("  ")).join("\n").split("}").map(r => r.split("{")).filter(([s]) => s.trim().split("/").pop().trim() === selector); assert.equal(all.length, 1, `one rule for ${selector}`); return all[0][1]; };

const DIFF = { head: "abc1234", base: "main",
  files: [{ path: "app.js", lines: ["@@ -1,2 +1,2 @@", "-const a = 1;", "+const a = 2;", " module.exports = a;"] }, ...["a", "b", "c", "d"].map(n => ({ path: `notes/${n}.md`, lines: ["@@ -0,0 +1 @@", `+${n}`] }))],
  code: [{ file: "app.js", from: 1, lines: ["const a = 2;", "module.exports = a;"] }, { file: "app.js", from: 2, lines: ["module.exports = a;"] }] };
// A round with two chapters, one promise and its test, and nothing open.
const walk = change => {
  const d = { item: "S9", round: 1, head: "abc1234", title: "Adds one", owner: "Dev", worker: "Worker S9", date: "2026-12-27", base: "main", branch: "b", kind: "behaviour",
    purpose: { why: "It was one short.", after: "The sum is right.", spec: [{ id: "C1", title: "One is added", text: "The sum is one more" }] },
    map: { layers: ["code"], nodes: [{ id: "app", label: "the sum", layer: "code", file: "app.js", state: "changed" }], links: [] },
    flow: [{ title: "adds one", file: "app.js", line: 1, code: "const a = 2;", node: "app" }],
    guide: [{ title: "How it adds", text: "One place adds.", parts: [{ file: "app.js", from: 1, to: 2, notes: [{ line: 1, text: "The new value." }] }] }, { title: "What it gives", text: "The sum goes out.", parts: [{ file: "app.js", from: 2, to: 2 }] }],
    tests: [{ spec: "C1", test: "adds", file: "app.js", line: 1, asserts: "two", red: "1 !== 2" }], files: [{ path: "app.js", added: 1, removed: 1, role: "the sum" }], review: [] };
  change?.(d);
  return d;
};
const note = (what, file = "app.js") => ({ level: "non-blocking", file, line: 1, what });
const ON_PAGE = "(hub)/walkthroughs/S9-w1.js";
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };

// The page in a window that holds what it writes: its sections, its dock and the form of an answer. chapters: the ones read before.
// level: the autonomy level the sync answers with, or null where no sync runs and the page has no dock. diff: the round's diff file.
async function open(data, { lang = "en", page = PAGE, chapters = [], level = "low", diff = DIFF } = {}) {
  const on = {}, win = {}, sent = [], scrolled = [], listen = (type, fn) => (on[type] ||= []).push(fn), kept = { "vera-read-/hub/walkthrough.html#S9-w1": JSON.stringify(chapters) };
  const has = (html, q) => {
    const m = /^(?:\[([\w-]+)(?:=(\w+))?\]|#(\w+)|\.(\w+)|(\w+))$/.exec(q);
    assert.ok(m, `a selector this stand-in knows: ${q}`);
    return m[1] ? html.includes(m[2] ? ` ${m[1]}="${m[2]}"` : ` ${m[1]}`) : m[3] ? html.includes(` id="${m[3]}"`) : m[4] ? new RegExp(`class="[^"]*\\b${m[4]}\\b`).test(html) : html.includes("<" + m[5]);
  };
  const part = () => ({ textContent: null, hidden: false, value: "", classList: { add() {}, remove() {} }, setAttribute() {}, focus() {}, reportValidity() {} });
  const box = () => { let html = "", parts = {}; const b = { open: false, className: "", classList: { add() {}, remove() {} }, append() {}, after() {}, contains: () => false, querySelectorAll: () => [], scrollIntoView() {},
    querySelector: q => has(html, q) ? parts[q] ||= part() : null, showModal() { b.open = true; }, close() { b.open = false; } };
    Object.defineProperty(b, "innerHTML", { get: () => html, set: v => { html = v; parts = {}; } }); return b; };
  const app = box(), dock = box(), composer = box(), secs = {};
  app.querySelector = () => null;
  const item = { id: "S9", title: "Sum", status: "walk", phases: 4, base: "main", walkthrough: "S9-w1", reviewedDiff: "aa", head: "abc1234", pr: 7 };
  const files = { "state.js": ["HUB_STATE", { v: 2, title: "F", repo: "o/r", lang, autonomy: "low", lanes: [{ name: "L", countsAsPr: true, items: [item] }], workers: [], decisions: [], log: [] }],
    "walkthroughs/S9-w1.js": ["HUB_WALK", data], "walkthroughs/S9-w1.diff.js": ["HUB_DIFF", diff], "live.js": ["HUB_LIVE", { ...(level ? { walk: { port: 1, token: "t" } } : {}), answers: [], prs: {} }] };
  const document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), addEventListener: listen,
    getElementById: k => ({ app, reviewDock: dock, composer })[k] || (/^((s|b|ch)\d+|risks)$/.test(k) ? secs[k] ||= { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], scrollIntoView() { scrolled.push(k); } } : null),
    head: { appendChild(s) { const [name, v] = files[s.src.split("?")[0]] || []; queueMicrotask(() => { if (!v) return s.onerror?.(); ctx[name] = structuredClone(v); s.onload(); }); } } };
  const fetch = async (url, o) => {
    const b = JSON.parse(o.body), what = b.action || b.kind;
    if (what !== "read") sent.push(b);
    return { ok: true, status: what !== "read" && url.endsWith("/answer") ? 201 : 200, json: async () => what === "read" ? { mail: [], ready: true, canOpen: true, level } : {} };
  };
  const ctx = { console: { ...console, error() {} }, performance, fetch, AbortSignal, URLSearchParams, queueMicrotask, CSS: { escape: x => x }, navigator: { platform: "" }, location: { search: "?w=S9-w1", pathname: "/hub/walkthrough.html", hash: "" },
    localStorage: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v); } }, addEventListener: (type, fn) => { win[type] = fn; }, setInterval() {}, setTimeout: () => 0, clearTimeout() {}, matchMedia: () => ({ matches: true }), document, close() {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const press = async dataset => { for (const fn of on.click || []) fn({ type: "click", preventDefault() {}, target: { closest: q => q === "button" ? { dataset, closest: () => null } : null } }); await settle(); };
  return { html: app.innerHTML, now: () => app.innerHTML, ctx, sent, composer, press, scrolled, section: n => secs["b" + n].innerHTML,
    go: async hash => { scrolled.length = 0; ctx.location.hash = hash; win.hashchange(); await settle(); },
    // One of the dock's buttons, and the form it opens.
    ask: async action => { await press({ review: action }); assert.strictEqual(composer.open, true, "the form opened"); return composer.innerHTML; },
    send: async text => { if (text) composer.querySelector("textarea").value = text; await composer.querySelector("form").onsubmit({ preventDefault() {} }); await settle(); } };
}
const sectionOf = (html, n) => html.slice(html.indexOf(`id="b${n}"`), n < 6 ? html.indexOf(`id="b${n + 1}"`) : undefined);
// The head of a section, where the page writes how much of it is open.
const leadOf = (html, n) => (sectionOf(html, n).match(/<div class="lead">.*?<\/div>/s) || [""])[0];
const count = (html, text) => html.split(text).length - 1;
const plain = text => text.replaceAll("\u00AD", "");

const AREAS = { en: { at: "Risk areas", money: "Money", personal: "Personal data" }, ko: { at: "위험 영역", money: "비용", personal: "개인정보" } };
for (const lang of ["en", "ko"]) test(`${lang}: the first section opens with the areas of risk the PR touches, each once and each a way to its guard`, async () => {
  const S = AREAS[lang], risks = [{ area: "money", guard: "A cap" }, { area: "personal data", guard: "Nothing is logged" }, { area: "money", guard: "A second cap" }, { area: "<queue>", guard: "One at a time" }, { area: 7, guard: "Seven" }];
  const page = await open(walk(d => { d.risks = risks; }), { lang }), html = page.html, first = plain(sectionOf(html, 1));
  const way = name => `<a class="pill watch" href="#risks">${name}</a>`;
  assert.ok(first.includes(`<p class="areas"><b>${S.at}</b>${way(S.money)}${way(S.personal)}${way("&lt;queue&gt;")}${way("7")}</p><div class="calm">`), "before what is open, and before the line that says nothing is");
  assert.equal(count(sectionOf(html, 5), '<p class="h" id="risks">'), 1, "the list of the guards is where the links lead");
  await page.go("#risks");
  assert.deepEqual(page.scrolled, ["risks"], "to the guards, not to the head of their section");
  assert.doesNotMatch(leadOf(html, 1), /<small>/, "an area is nothing to check by itself: the heading counts none");
  assert.equal(count(plain(sectionOf(html, 5)), `<span class="stub word">${S.personal}</span>`), 1, "the fifth section, where the link leads, names the area the same way");
  assert.ok(!sectionOf((await open(walk(), { lang })).html, 1).includes('class="areas"'), "no line without a risk");
  const odd = sectionOf((await open(walk(d => { d.risks = [null, { guard: "No area" }, { area: " " }, { area: {} }]; }), { lang })).html, 1);
  assert.ok(!odd.includes('class="areas"') && odd.includes('class="calm"'), "an entry without a name is no area, and costs the section nothing");
});

test("an area's English name breaks at a syllable in the narrow column, and never in the line of the first section", () => {
  const names = PAGE.match(/\n    areas: \{ money: "Money", (.*) \},\n/)[1];
  for (const name of ["Mi\\u00ADgra\\u00ADtion", "Per\\u00ADmis\\u00ADsions", "Per\\u00ADson\\u00ADal data", "Con\\u00ADcur\\u00ADrency", "Ir\\u00ADre\\u00ADvers\\u00ADible send"]) assert.ok(names.includes(`"${name}"`), name);
  assert.match(rule(".areas a"), /max-width: 100%; overflow-wrap: anywhere;/, "a name wider than the page breaks in the line, and no other does");
  assert.match(rule(".areas a.pill:hover"), /color: var\(--on-solid\)/, "under the pointer it keeps the colour that reads on its ground");
});

test("a row that counts promises without a test names the first three of them and says how many more there are", async () => {
  const more = n => Array.from({ length: n }, (_, k) => ({ id: `N${k + 1}`, title: `Promise ${k + 1}`, text: "t" }));
  const first = async (n, lang) => sectionOf((await open(walk(d => { d.purpose.spec.push(...more(n)); }), { lang })).html, 1);
  const five = await first(5, "en");
  assert.match(five, /<li class=""><span class="stub">5<small>No test<\/small><\/span><div class="in"><p>5 promises have no linked test\. <a href="#s2">[^<]+<\/a><\/p><ul class="pl few"><li>Promise 1<\/li><li>Promise 2<\/li><li>Promise 3<\/li><li class="dim">and 2 more<\/li><\/ul><\/div>/);
  assert.match(await first(3, "en"), /<ul class="pl few"><li>Promise 1<\/li><li>Promise 2<\/li><li>Promise 3<\/li><\/ul>/, "three are all named");
  assert.ok((await first(5, "ko")).includes('<li class="dim">외 2건</li>'));
});

const SET_ASIDE = {
  en: { kept: n => `${n} review notes did not block. They are not fixed in this PR: the hub lists them in the final report as follow-ups. To have one fixed now, ask the hub for the change.`, label: "Set aside", more: "and 1 more", round: "4 findings · 0 handled · 4 set aside" },
  ko: { kept: n => `병합을 막지 않는 리뷰 지적 ${n}건은 이 PR에서 고치지 않습니다. 허브가 최종 보고서에 후속 작업으로 모읍니다. 지금 고치려면 허브에 수정을 요청하세요.`, label: "미룬 지적", more: "외 1건", round: "지적 4건 · 처리 0건 · 미룬 지적 4건" } };
for (const lang of ["en", "ko"]) test(`${lang}: the notes that did not block stand in a row the heading does not count, which names them, says where they go and how to have one fixed now`, async () => {
  const S = SET_ASIDE[lang], whats = ["Name the export", "Name the constant", "Drop the comment", "Sort the keys"];
  // Without a sync the page has no dock, and the row stands as text. With one, each note has its button: the case after the next two.
  const html = (await open(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: whats.map(w => note(w)) }]; }), { lang, level: null })).html, first = sectionOf(html, 1), review = sectionOf(html, 5);
  assert.match(first, new RegExp(`<li class=""><span class="stub">→<small>${S.label}</small></span><div class="in"><p>${S.kept(4).replace(/[.]/g, "\\.")} <a href="#s5">[^<]+</a></p><ul class="pl few"><li>Name the export</li><li>Name the constant</li><li>Drop the comment</li><li class="dim">${S.more}</li></ul></div>`), "a sign in place of a number: the heading counts what is to check");
  assert.doesNotMatch(first, /Request changes|‘수정 요청’|class="fx"/, "it names no button where the page has none");
  assert.doesNotMatch(leadOf(html, 1), /<small>/, "nothing to check is counted for them");
  assert.doesNotMatch(first, /<li class="(hot|no)">/, "and none stands as open work");
  assert.equal(count(review, `<li class=""><span class="stub">→<small>${S.label}</small></span>`), 4, "the review lists each under the same word");
  assert.ok(review.includes(`<small>${S.round}</small>`), "and its round counts them");
  const guide = sectionOf(html, 4);
  assert.ok(!guide.includes(lang === "en" ? "Open notes" : "열린 지적"), "no file's row counts one of them as open");
  assert.equal(count(guide, `<div class="nt1"><span class="pill ">${S.label}</span>`), 4, "and beside its line of code each says the same word, on a quiet ground");
  // A note without words is not named: no empty line stands for it.
  const wordless = sectionOf((await open(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: [note("Name the export"), { level: "non-blocking", file: "app.js", line: 2 }] }]; }), { lang, level: null })).html, 1);
  assert.match(wordless, /<ul class="pl few"><li>Name the export<\/li><li class="dim">[^<]+<\/li><\/ul>/);
  // The worker's own list of what comes next keeps its word: the two are different things.
  const follow = sectionOf((await open(walk(d => { d.followups = ["Rename the file"]; }), { lang })).html, 5);
  assert.ok(follow.includes(`<span class="stub">1<small>${lang === "en" ? "later" : "후속"}</small></span>`) && !follow.includes(S.label));
});

test("one note that did not block is told in the singular, a note that blocks stays what the page opens with, and one fixed at the developer's request is handled", async () => {
  const open1 = await open(walk(d => { d.review = [{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "app.js", line: 1, what: "One short" }, note("Name the export")] }]; }), { level: null });
  const first = sectionOf(open1.html, 1);
  assert.match(leadOf(open1.html, 1), /<small>1 to check<\/small>/);
  assert.match(first, /<li class="hot"><span class="stub">1<small>Open notes<\/small><\/span>.*<span class="pill bad">Must fix<\/span> One short/s);
  assert.ok(first.includes("1 review note did not block. It is not fixed in this PR: the hub lists it in the final report as a follow-up. To have it fixed now, ask the hub for the change."));
  assert.ok(first.indexOf("One short") < first.indexOf("Name the export"), "the one that blocks first");
  assert.ok(sectionOf(open1.html, 5).includes("<small>2 findings · 0 handled · 1 set aside</small>"));
  const fixed = (await open(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: [{ ...note("Name the export"), fix: "Named it" }] }]; }))).html;
  assert.ok(!sectionOf(fixed, 1).includes("did not block") && sectionOf(fixed, 5).includes("<small>1 finding · 1 handled</small>"));
});

const ABOUT = {
  en: { label: "Page note", one: "The reviewer found 1 place where this walkthrough's own text is not exact. It is about a sentence of this page, not the code, and it is not corrected.", two: "The reviewer found 2 places where this walkthrough's own text is not exact. They are about sentences of this page, not the code, and they are not corrected.", kept: "2 review notes did not block.", round: "3 findings · 0 handled · 2 set aside · 1 about this page" },
  ko: { label: "문서 오류", one: "리뷰어가 이 워크스루의 설명에서 정확하지 않다고 본 곳이 1건 있습니다. 코드가 아니라 이 문서의 문장에 대한 지적이며, 고쳐지지 않았습니다.", two: "리뷰어가 이 워크스루의 설명에서 정확하지 않다고 본 곳이 2건 있습니다. 코드가 아니라 이 문서의 문장에 대한 지적이며, 고쳐지지 않았습니다.", kept: "병합을 막지 않는 리뷰 지적 2건은", round: "지적 3건 · 처리 0건 · 미룬 지적 2건 · 문서 오류 1건" } };
for (const lang of ["en", "ko"]) test(`${lang}: a note that did not block and is about the walkthrough's own text is a note about the page, not one set aside`, async () => {
  const S = ABOUT[lang], of = findings => open(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings }]; }), { lang, level: null });
  const html = (await of([note("Name the export"), note("The note stands one line early", ON_PAGE), note("Drop the comment")])).html, first = sectionOf(html, 1), review = sectionOf(html, 5);
  assert.match(first, new RegExp(`<li class=""><span class="stub">–<small>${S.label}</small></span><div class="in"><p>${S.one.replace(/[.]/g, "\\.")} <a href="#s5">[^<]+</a></p><ul class="pl few"><li>The note stands one line early</li></ul></div>`));
  assert.ok(first.includes(S.kept), "the two on the code are the ones set aside");
  assert.ok(first.indexOf(S.label) < first.indexOf(S.kept), "the page's own notes first: nobody takes them up after the merge");
  assert.ok(!first.slice(first.indexOf(S.kept)).includes("The note stands one line early"), "and it is not named with them");
  assert.doesNotMatch(leadOf(html, 1), /<small>/, "the heading counts neither");
  assert.equal(count(review, `<li class=""><span class="stub">–<small>${S.label}</small></span>`), 1, "the review marks it the same way");
  assert.ok(review.includes(`<small>${S.round}</small>`), "and its round counts it apart");
  assert.ok(sectionOf((await of([note("First", ON_PAGE), note("Second", "/tmp/hub/walkthroughs/S9-w1.js")])).html, 1).includes(S.two), "the plural");
  assert.ok(!sectionOf((await of([note("Name the export")])).html, 1).includes(S.label), "no row without one");
});

// The request a button holds, as the page hands it to the form.
const requests = html => [...html.matchAll(/<button class="fx" data-review="change" data-t="([^"]*)">/g)].map(m => JSON.parse(m[1].replace(/&(amp|lt|gt|quot);/g, (_, c) => ({ amp: "&", lt: "<", gt: ">", quot: '"' }[c]))));
const FIX = {
  en: { press: "To have one fixed now, press Request changes on it.", hub: "ask the hub for the change.", corrected: " To have it corrected, press Request changes on it.", label: "Request changes", note: "Fix this review note now: ", page: "Correct this in the walkthrough: " },
  ko: { press: "지금 고치려면 그 지적의 ‘수정 요청’을 누르세요.", hub: "허브에 수정을 요청하세요.", corrected: " 바로잡으려면 그 지적의 ‘수정 요청’을 누르세요.", label: "수정 요청", note: "리뷰어가 남긴 이 지적을 지금 고쳐 주세요: ", page: "워크스루의 이 설명을 바로잡아 주세요: " } };
for (const lang of ["en", "ko"]) test(`${lang}: where the dock takes a request, each note that did not block has the button for it, and the request opens with the note in it`, async () => {
  const S = FIX[lang], whats = ["Name the export", "Name the constant", "Drop the comment", "Sort the keys"], EARLY = "The note stands one line early";
  const round = d => { d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: [...whats.map(w => note(w)), note(EARLY, ON_PAGE), { level: "non-blocking", file: "app.js", line: 2 }] }]; };
  const page = await open(walk(round), { lang }), first = sectionOf(page.html, 1), review = sectionOf(page.html, 5);
  assert.ok(first.includes(S.press) && !first.includes(S.hub), "the sentence names the button the row has");
  assert.ok(first.includes(S.corrected), "and so does the row of the page's own notes");
  assert.deepEqual(requests(first).map(r => r.draft), [S.page + EARLY, ...whats.slice(0, 3).map(w => S.note + w)], "on each note the rows name");
  assert.equal(count(first, `</svg>${S.label}</button>`), 4, "under the dock's own word");
  assert.deepEqual(requests(review).map(r => r.draft), [...whats.map(w => S.note + w), S.page + EARLY, undefined], "the review has it on every one: the fourth, and the one without words, which opens an empty request");
  assert.equal(count(sectionOf(page.html, 4), 'class="fx"'), 0, "beside a line of code the tools of that line already ask");
  // The request goes where a request about that line goes, written out for the developer to send or to change.
  const [, about] = requests(first), { draft, ...target } = about, byLine = JSON.parse(sectionOf(page.html, 4).match(/<button data-review="change" data-t="([^"]*)">/)[1].replaceAll("&quot;", '"'));
  assert.deepEqual(target, byLine, "the same place as the button beside the line");
  await page.press({ review: "change", t: JSON.stringify(about) });
  assert.equal(page.composer.open, true);
  assert.equal(page.composer.querySelector("textarea").value, S.note + "Name the export");
  await page.send();
  assert.deepEqual(page.sent, [{ token: "t", action: "change", round: "S9-w1", head: "abc1234", diff: "aa", level: "low", ...target, text: S.note + "Name the export" }], "the words of the form, and no field the sync does not know");
  // A note on the walkthrough's own file has no line of the diff: its place goes in the text.
  const [onPage] = requests(first);
  assert.deepEqual(onPage, { label: ON_PAGE + ":1", about: ON_PAGE + ":1", draft: S.page + EARLY });
  await page.press({ review: "change", t: JSON.stringify(onPage) });
  await page.send();
  assert.deepEqual(page.sent[1], { token: "t", action: "change", round: "S9-w1", head: "abc1234", diff: "aa", level: "low", label: ON_PAGE + ":1", text: ON_PAGE + ":1\n" + S.page + EARLY });
  // So has a note of an earlier commit, whose line may have moved since.
  const old = await open(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "def5678", findings: [note("Name the export")] }, { round: 2, verdict: "PASS", head: "abc1234", findings: [] }]; }), { lang });
  assert.deepEqual(requests(sectionOf(old.html, 1)), [{ label: "app.js:1", about: "app.js:1", draft: S.note + "Name the export" }]);
  // Only a note that is set aside has it: one that blocks is open work the hub takes up anyway, and one that is fixed is done.
  assert.equal(requests((await open(walk(d => { d.review = [{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "app.js", line: 1, what: "One short" }, { ...note("Name the export"), fix: "Named it" }] }]; }), { lang })).html).length, 0);
  // The button is there where the dock's is: at medium too, and neither at high nor without a sync.
  assert.equal(requests((await open(walk(round), { lang, level: "medium" })).html).length, 10);
  for (const level of ["high", null]) {
    const quiet = (await open(walk(round), { lang, level })).html;
    assert.ok(!quiet.includes('class="fx"') && sectionOf(quiet, 1).includes(S.hub) && !sectionOf(quiet, 1).includes(S.corrected), String(level));
  }
});

test("the heading of the first section counts what the numbers on its rows add up to", async () => {
  const html = (await open(walk(d => {
    d.unverified = ["Load with many users", { what: "A full disk", risk: "The sum is lost" }];
    d.purpose.spec.push({ id: "C2", title: "Nothing is rounded", text: "t" });
    d.review = [{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "app.js", line: 1, what: "One short" }, note("Name the export"), note("The title says too much", ON_PAGE)] }];
  }))).html, first = sectionOf(html, 1);
  const numbers = [...first.matchAll(/<span class="stub">(\d+)<small>/g)].map(m => Number(m[1]));
  assert.deepEqual(numbers, [1, 2, 1], "open notes, what is not verified, promises without a test");
  assert.match(leadOf(html, 1), /<small>4 to check<\/small>/);
  assert.equal(count(first, '<span class="stub">–<small>') + count(first, '<span class="stub">→<small>'), 2, "the two rows it does not count carry a sign");
});

const PROOFS = { en: { some: "5 tests · 4 confirmed by a break", all: "5 tests · all confirmed by a break", none: "5 tests · never broken" }, ko: { some: "테스트 5건 · 4건 망가뜨려 확인", all: "테스트 5건 · 모두 망가뜨려 확인", none: "테스트 5건 · 망가뜨려 보지 않음" } };
for (const lang of ["en", "ko"]) test(`${lang}: a promise with more than three tests folds those a break confirmed under their count, and leaves the others in sight`, async () => {
  const S = PROOFS[lang], names = ["t1", "t2", "t3", "t4", "t5"], tests = n => names.slice(0, n).map(t => ({ spec: "C1", test: t, file: "app.js", line: 1, asserts: `checks ${t}`, red: "1 !== 2" }));
  const second = async (n, broke) => sectionOf((await open(walk(d => { d.tests = tests(n); if (broke) d.injections = [{ broke: "the sum", red: broke }]; }), { lang })).html, 2);
  const some = await second(5, names.slice(0, 4)), folded = some.match(/<details class="pfs"><summary>([^<]*)<\/summary><ul class="ok">(.*?)<\/ul><\/details>(<ul class="ok">(.*?)<\/ul>)?/s);
  assert.equal(folded[1], S.some);
  assert.deepEqual([count(folded[2], "<li"), count(folded[4], "<li")], [4, 1], "four behind the line, and the one no break confirmed after it");
  assert.ok(folded[4].includes("checks t5") && !folded[2].includes("checks t5"));
  const all = (await second(5, names)).match(/<details class="pfs"><summary>([^<]*)<\/summary><ul class="ok">(.*?)<\/ul><\/details>(<ul class="ok">)?/s);
  assert.deepEqual([all[1], count(all[2], "<li"), all[3]], [S.all, 5, undefined], "all confirmed: nothing is left in sight");
  const none = (await second(5)).match(/<details class="pfs un"><summary>([^<]*)<\/summary><ul class="ok">(.*?)<\/ul><\/details>(<ul class="ok">)?/s);
  assert.deepEqual([none[1], count(none[2], "<li"), none[3]], [S.none, 5, undefined], "a round that broke nothing has no test to single out, and its line says that nothing was broken");
  assert.match(rule(".pfs.un > summary"), /color: var\(--text-3\)/, "not in the colour of what is proven");
  assert.match(rule(".pfs > .ok"), /display: grid; gap: 4px;/, "the folded tests stand as the ones in sight do");
  assert.match(rule(".in > .pfs"), /max-width: none/, "over the whole width, so that their marks stand under the others'");
  assert.ok(!(await second(3, names)).includes('class="pfs"'), "up to three stand as they are");
});

test("each design decision is one line that opens to its reason, to what was not chosen and to the rule it follows", async () => {
  const html = (await open(walk(d => { d.design = [{ decision: "Add in one place", why: "One place to read", rejected: "A helper for it" }, { decision: "Keep the name", why: "Callers use it" }]; }))).html, guide = sectionOf(html, 4);
  assert.ok(guide.includes('<details class="src"><summary class="tt">Add in one place</summary><dl class="kv"><dt>'), "closed until it is asked for");
  assert.match(guide, /<summary class="tt">Add in one place<\/summary><dl class="kv">.*One place to read.*A helper for it.*<\/dl><\/details>/s);
  assert.equal(count(guide, '<details class="src"><summary class="tt">'), 2);
  assert.ok(guide.indexOf("Keep the name") < guide.indexOf('id="ch0"'), "the decisions still stand before the chapters");
});

test("the guide's code has one column of line numbers, and the whole diff of a file keeps its two", async () => {
  const page = await open(walk());
  assert.ok(sectionOf(page.html, 4).includes('<div class="cd ex">'), "the open chapter's lines, of which one replaces another");
  assert.ok(!STABLE.includes(" ex\""), "Stable draws them with both columns");
  await page.press({ f: "app.js" });
  assert.match(page.section(4), /<div class="cd">/, "the file's own diff");
  assert.match(rule(".cd.ex .r"), /grid-template-columns: 42px 16px minmax\(0, 1fr\)/);
  assert.match(rule(".cd.ex .r > .o"), /display: none/);
  assert.ok(!/\.cd\.ex [^{]*\.add/.test(CSS), "an added line keeps its colour there");
});

test("a note's button leads to its line only where the sync takes that line, and says the place in the words everywhere else", async () => {
  const at = (line, file = "app.js") => ({ level: "non-blocking", file, ...(line === undefined ? {} : { line }), what: `Note ${JSON.stringify(line)} of ${file}` });
  const round = d => { d.files.push({ path: "notes/a.md", added: 1, removed: 0, role: "a note" });
    d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: [at(1), at(2), at(7), at(40), at(undefined), at(null), at("2"), at(1, "notes/a.md"), at(3, "notes/a.md"), at(1, "gone.js")] }]; };
  // The diff file with one more excerpt of the guide, outside the lines of the diff.
  const diff = { ...DIFF, code: [...DIFF.code, { file: "app.js", from: 7, lines: ["// the end"] }] };
  const page = await open(walk(round), { diff }), place = ({ draft, ...t }) => t;
  assert.deepEqual(requests(sectionOf(page.html, 5)).map(place), [
    { flow: 0, line: 1, label: "app.js:1" }, // a line of a step of the flow
    { file: 0, line: 2, label: "app.js:2" }, // a line of the diff
    { file: 0, line: 7, label: "app.js:7" }, // a line of the guide's code
    { label: "app.js:40", about: "app.js:40" }, // a line of a changed file that the page does not show: the sync would refuse it
    { label: "app.js", about: "app.js" }, { label: "app.js", about: "app.js" }, { label: "app.js", about: "app.js" }, // no line, null, and a line that is no number
    { file: 1, line: 1, label: "notes/a.md:1" },
    { label: "notes/a.md:3", about: "notes/a.md:3" },
    { label: "gone.js:1", about: "gone.js:1" }]); // a file this round does not change
  // The sync's own reading of a line (sync.cjs, shownLine), run on this round's diff file: the page asks for a line only where it answers.
  const source = read("canary/skills/hub/templates/sync.cjs").match(/\nfunction shownLine\(id, d, file, line\) \{\n[\s\S]*?\n\}\n/)[0];
  const shownLine = new Function("fs", "path", "HUB", "arr", source + "; return shownLine;")({ readFileSync: () => "window.HUB_DIFF = " + JSON.stringify(diff) + ";\n" }, { join: (...a) => a.join("/") }, "/hub", x => Array.isArray(x) ? x : []);
  for (const file of ["app.js", "notes/a.md", "gone.js"]) for (let line = 0; line < 10; line++)
    assert.equal(vm.runInContext(`shows(${JSON.stringify(file)}, ${line})`, page.ctx), shownLine("S9-w1", { head: "abc1234" }, file, line) !== undefined, `${file}:${line}`);
  assert.equal(shownLine("S9-w1", { head: "abc1234" }, "app.js", 2), "module.exports = a;", "the stand-in reads the diff file as the sync does");
  // With the diff file of another commit the sync knows no line of a file, and the page asks for none; a step of the flow needs no diff.
  assert.deepEqual(requests(sectionOf((await open(walk(round), { diff: { ...diff, head: "fff9999" } })).html, 5)).map(place).slice(0, 3),
    [{ flow: 0, line: 1, label: "app.js:1" }, { label: "app.js:2", about: "app.js:2" }, { label: "app.js:7", about: "app.js:7" }]);
  // The place that goes before the words counts in the 2,000 characters the sync takes: the form leaves room for it.
  const long = await open(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: [{ ...at(40), what: "x".repeat(2100) }, { ...at(2), what: "y".repeat(2100) }] }]; }));
  const [far, near] = requests(sectionOf(long.html, 5));
  await long.press({ review: "change", t: JSON.stringify(far) });
  assert.ok(long.composer.innerHTML.includes(`maxlength="${2000 - "app.js:40\n".length}"`));
  await long.send();
  assert.deepEqual([long.sent[0].text.length, long.sent[0].text.startsWith("app.js:40\nFix this review note now: xxx")], [2000, true]);
  await long.press({ review: "change", t: JSON.stringify(near) });
  assert.ok(long.composer.innerHTML.includes('maxlength="2000"'), "a request for a line the sync knows has all of it");
});

test("more than three files that no chapter explains stand behind one line, which a link into it opens and which stays as the developer leaves it", async () => {
  const untold = n => ["a", "b", "c", "d"].slice(0, n).map(x => ({ path: `notes/${x}.md`, added: 1, removed: 0, role: "a note" }));
  const page = await open(walk(d => { d.files.push(...untold(4)); })), guide = sectionOf(page.html, 4);
  assert.match(guide, /<ul class="rows"><li class="fi[^>]*data-file="app\.js".*?<\/ul><details class="fold"><summary><span class="stub">\+4<\/span><span class="in">Show 4 more files the guide does not explain<\/span><\/summary><ul class="rows"><li class="fi[^>]*data-file="notes\/a\.md"/s, "the file a chapter explains first");
  // A link to a file in it opens it. A file the developer opens there, or closes it over, does not: the line is theirs.
  await page.go("#4:2:0");
  assert.ok(sectionOf(page.now(), 4).includes('<details class="fold" open data-hold><summary><span class="stub">+4</span>'), "the link's file is in sight");
  await page.press({ f: "notes/a.md" });
  assert.ok(page.section(4).includes('<details class="fold"><summary><span class="stub">+4</span>') && page.section(4).includes('data-f="notes/b.md" aria-expanded="true"'), "drawn again with two files open in it, it is as the developer has it");
  await page.go("#4:3:1");
  assert.ok(sectionOf(page.now(), 4).includes('<details class="fold" open data-hold>'), "and a link to a line of one opens it again");
  // A link to a file outside the line leaves it as it is, also while a file in it is open.
  await page.press({ f: "notes/a.md" });
  await page.go("#4:0:0");
  assert.ok(sectionOf(page.now(), 4).includes('<details class="fold"><summary>') && sectionOf(page.now(), 4).includes('data-f="notes/b.md" aria-expanded="true"'), "app.js stands before the line: nothing in it was asked for");
  // A step of the flow whose file no chapter explains leads into the line too, and that once.
  const stepped = await open(walk(d => { d.files.push(...untold(4)); d.flow.push({ title: "notes it", file: "notes/c.md", line: 1, code: "c", node: "app" }); }));
  await stepped.press({ k: "1" });
  assert.ok(stepped.section(4).includes('<details class="fold" open data-hold>'), "the step's file is in sight");
  await stepped.press({ f: "notes/a.md" });
  assert.ok(stepped.section(4).includes('<details class="fold"><summary>'), "at the next click the line is the developer's again");
  assert.ok(!sectionOf((await open(walk(d => { d.files.push(...untold(3)); }))).html, 4).includes('class="fold"'), "three are few enough to stand");
  assert.ok(!sectionOf((await open(walk(d => { d.files.push(...untold(4)); delete d.guide; delete d.flow[0].code; }))).html, 4).includes('class="fold"'), "with no chapter there is nothing to put first");
  assert.ok(sectionOf((await open(walk(d => { d.files.push(...untold(4)); }), { lang: "ko" })).html, 4).includes('<span class="in">해설에 나오지 않은 파일 4개 더 보기</span>'));
  // A file with an open note is not put away, whether a chapter explains it or not.
  const noted = sectionOf((await open(walk(d => { d.files.push(...untold(4), { path: "notes/e.md", added: 1, removed: 0, role: "a note" }); d.review = [{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "notes/e.md", line: 1, what: "A wrong date" }] }]; }))).html, 4);
  assert.match(noted, /data-file="notes\/e\.md".*?<span class="pill watch">Open notes 1<\/span>.*?<details class="fold"><summary><span class="stub">\+4<\/span><span class="in">Show 4 more files/s, "before the line, with its count; the line says more, since the heading counts five");
  const bare = sectionOf((await open(walk(d => { d.files.push(...untold(4), { path: "notes/e.md", added: 1, removed: 0, role: "a note" }); delete d.guide; delete d.flow[0].code; d.review = [{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "notes/e.md", line: 1, what: "A wrong date" }] }]; }))).html, 4);
  assert.ok(bare.includes("Open notes 1") && !bare.includes('class="fold"'), "a note makes no chapter: without one, every file stands");
  // Drawn again, a fold is as the developer left it, but the one a link has just led into is open.
  const fold = (open, hold) => ({ open, dataset: hold ? { hold: "" } : {}, closest: () => null, querySelector: () => ({ textContent: "Show the 4 files" }) });
  for (const [hold, shown] of [[true, true], [false, false]]) {
    const before = [fold(false)], after = [fold(true, hold)]; let now = before;
    page.ctx.draw({ querySelectorAll: () => now, set innerHTML(v) { now = after; } }, "");
    assert.equal(after[0].open, shown, hold ? "it holds what the link leads to" : "it was closed, and stays so");
  }
});

test("an edge case in the lanes is the card Stable draws, shown as one line beside the path until it is chosen", async () => {
  const data = walk(d => { d.edges = [{ name: "No number", step: 1, steps: [{ title: "It answers zero", file: "app.js", line: 2 }] }]; });
  const flow = sectionOf((await open(data)).html, 3);
  assert.equal(flow, sectionOf((await open(data, { page: STABLE })).html, 3), "the same card: a click on it still leads to its lines");
  assert.match(flow, /<button class="ifc" data-e="0"><small>[^<]+<\/small><b>No number<\/b><span>It answers zero/);
  assert.match(rule(".lrow .ifc"), /border: 0; background: none;/, "no box");
  assert.equal(rule(".lrow .ifc.on").trim(), "background: none;", "chosen, it loses the box's colour and keeps its place: a narrow page moves the card with a rule this one must not outweigh");
  assert.ok(CSS.includes("@media (max-width: 640px) { .lrow .ifc, .lanes.one .lrow .ifc { max-width: calc(100% - 42px); margin-left: 42px; } }"), "beside the one line of a narrow page");
  assert.ok(CSS.includes("@media (hover: none) { .lrow .ifc > span { max-height: none; } }"), "where no pointer can rest on a card, as on a touch screen, its steps are in sight");
  assert.match(rule(".lrow .ifc > span"), /max-height: 0; overflow: hidden;/, "its steps are closed, and still part of what the button says");
  assert.match(rule(".lrow .ifc:is(:focus-visible, .on) > span"), /max-height: none/, "open once it is chosen or has the focus");
  assert.match(rule(".lrow .ifc:hover:not(:focus-visible, .on) > span"), /transition: max-height \.15s \.3s/, "and under a pointer that stays: one that passes moves nothing");
  assert.match(rule(".lrow .ifc::after"), /border-top: 1px solid var\(--edge\)/, "a short line leaves the path");
  assert.ok(!/\.ifs[^{]*\.ifc[^{]*\{[^}]*max-height/.test(CSS), "a card outside the lanes keeps its box and its steps");
});

const SKIPPED = { en: { read: "You have read 1 of 2 chapters.", none: "You have read none of the 2 chapters.", first: '"Look first" holds 2 to check.' }, ko: { read: "해설 2장 중 1장을 읽었습니다.", none: "해설 2장을 아직 읽지 않았습니다.", first: "‘먼저 볼 것’에 확인할 것이 2건 있습니다." } };
for (const lang of ["en", "ko"]) test(`${lang}: the approval's dialog says what was not read and what is still to check, and sends what Stable sends`, async () => {
  const S = SKIPPED[lang], open2 = d => { d.unverified = ["Load with many users", "A full disk"]; };
  const page = await open(walk(open2), { lang, chapters: [0] }), form = await page.ask("proceed");
  assert.match(form, new RegExp(`<p>[^<]+</p><p class="skipped">${S.read} ${S.first}</p><div role="alert">`), "one line under the question, before the buttons");
  await page.send();
  const stable = await open(walk(open2), { lang, page: STABLE, chapters: [0] });
  assert.ok(!(await stable.ask("proceed")).includes("skipped"));
  await stable.send();
  assert.equal(page.sent.length, 1);
  assert.deepEqual(page.sent, stable.sent, "the line holds nothing back and adds nothing to the answer");
  assert.ok((await (await open(walk(open2), { lang, chapters: [0, 1] })).ask("proceed")).includes(`<p class="skipped">${S.first}</p>`), "every chapter read");
  assert.ok((await (await open(walk(), { lang, chapters: [0] })).ask("proceed")).includes(`<p class="skipped">${S.read}</p>`), "nothing to check");
  assert.ok((await (await open(walk(), { lang })).ask("proceed")).includes(`<p class="skipped">${S.none}</p>`), "no chapter read");
  if (lang === "en") assert.ok((await (await open(walk(d => { d.guide.pop(); }))).ask("proceed")).includes('<p class="skipped">You have not read the chapter.</p>'), "the only one");
  assert.ok(!(await (await open(walk(), { lang, chapters: [0, 1] })).ask("proceed")).includes("skipped"), "nothing skipped, nothing said");
  assert.ok((await (await open(walk(), { lang, chapters: [0, 7] })).ask("proceed")).includes(`<p class="skipped">${S.read}</p>`), "a chapter an earlier round had and this one has not is not one that was read");
  assert.ok((await (await open(walk(), { lang, chapters: ["0", null] })).ask("proceed")).includes(`<p class="skipped">${S.none}</p>`), "what is kept of the reading is counted as the guide counts it");
  for (const other of ["merge", "change", "ask"]) assert.ok(!(await (await open(walk(open2), { lang })).ask(other)).includes("skipped"), `not on ${other}`);
});

test("an entry of the walkthrough that the page cannot read costs the dialog its line, and never the approval", async () => {
  for (const broken of [d => { d.guide.push(null); }, d => { d.tests.push(null); }, d => { delete d.guide; d.flow.push(null); }]) {
    const page = await open(walk(d => { d.unverified = ["Load with many users"]; broken(d); })), stable = await open(walk(d => { d.unverified = ["Load with many users"]; broken(d); }), { page: STABLE });
    assert.ok(!(await page.ask("proceed")).includes("skipped"), "no line");
    await page.send();
    await stable.ask("proceed");
    await stable.send();
    assert.equal(page.sent.length, 1, "the approval goes out");
    assert.deepEqual(page.sent, stable.sent);
  }
});

test("the experiment is the preview's alone: one patch of the walkthrough page, which the profile names", () => {
  const patch = read("tools/canary/walk-focus.patch");
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map(m => m[1]), ["skills/hub/templates/walkthrough.html"]);
  assert.ok(JSON.parse(read("tools/canary/profile.json")).features.includes("walk-focus"));
  for (const part of ["walk-focus", "docNoteH", 'class="skipped"', 'class="areas"', 'class="pfs', "data-hold", 'id="risks"', 'class="fx"', "fixDraft", "(hover: none)"]) assert.ok(PAGE.includes(part) && !STABLE.includes(part), part);
  assert.ok(read("canary/README.md").includes("`walk-focus`"), "the preview's guide says what it tries");
});
