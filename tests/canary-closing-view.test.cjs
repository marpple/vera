"use strict";
// closing-page: what the closing page shows of report.json. Each case has a copy's own scripts make the data and the page in a temp folder, as a hub does at its
// close, and draws the built page with `page.cjs`, without a browser. How it looks and moves is seen in one; how it is put together is in canary-closing-page.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { draw, cssRules } = require("./page.cjs");
const { copies } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), js = (name, value) => `window.${name} = ${JSON.stringify(value)};\n`;
const OWN = [{ name: "Delete it later", text: "opt1", does: "work" }, { name: "Leave it", text: "opt2", does: "later" }];
// Every text the hub writes ends in a word of its own, so that the page is searched for each.
const left = (k, group, mark, undo = false, more = {}) => ({ of: [], group, mark, undo, title: `title${k}`, text: `text${k}`, when: `when${k}`, leave: `leave${k}`, size: `size${k}`, evidence: `evidence${k}`, why: `why${k}`, recommend: "Leave it", options: OWN, ...more });
const WORDS = { lead: "It merged. lead1", noCi: ["N2"], care: [{ of: ["N1 unverified.1"], title: "care1", text: "care2" }, { of: [], title: "care3", text: "care4" }],
  followUps: [left("A", "", "seen", false, { of: ["N1 r1.3"] }), left("B", "bug", "none"), left("C", "bug", "calc"), left("D", "old", "seen", true), left("E", "more", "calc", false, { issue: "https://example.com/issues/9" }), left("F", "put", "fact")],
  settled: [{ of: ["N1 r1.1"], why: "settled1" }], alone: [{ id: "D1", text: "alone1", answer: "alone2", why: "alone3" }], specChanges: ["spec1"], offBaseline: ["model1"], kept: ["kept1"], deleted: ["deleted1"], next: "next1",
  checks: [{ title: "check1", text: "check2", ok: true }, { title: "check3", text: "check4", ok: false }], stalls: [{ item: "N1", title: "stall1", text: "stall2", minutes: 110 }, { item: "", title: "stall3", text: "stall4", minutes: 25 }], span: { began: "2026-11-08 08:08", merged: "2026-11-08 14:20" } };
const EMPTY = { followUps: [], care: [], alone: [], checks: [], stalls: [], settled: [], specChanges: [], offBaseline: [], kept: [], deleted: [], next: null, other: [], noCi: [], notes: { raised: 0, done: 0 } };

// The page of a closed hub. change() has the finished report.json before the page is built. html: what the page drew; md: its report.md; built: the file.
async function closing(t, root, { lang = "ko", project = "", change = () => {}, ...o } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "closing-view-"))), at = name => path.join(dir, name), item = (id, more) => ({ id, title: `Title ${id}`, status: "merged", pr: 41, prUrl: "https://github.com/acme/app/pull/41", mergeSha: "abcdef1234567", ...more });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ["reviews", "walkthroughs"]) fs.mkdirSync(at(name));
  fs.writeFileSync(at("dashboard.html"), ""); // a hub that closes has one, and a tab leads only to a page that is there
  fs.writeFileSync(at("state.js"), js("HUB_STATE", { title: "feature1", repo: "acme/app", lang, project, decisions: [{ id: "D1", by: "hub", status: "answered", text: "alone1", answer: "alone2" }],
    lanes: [{ items: [item("N1", { done: "done1", reviewRound: 1, walkthrough: "N1-w1", overruled: ["aside1 — aside2"], sinceWalk: ["after1"] }), item("N2", { pr: 42, prUrl: "" }), item("N3", { status: "todo", pr: null, title: "other1", ext: "other2" })] }] }));
  fs.writeFileSync(at("walkthroughs/N1-w1.js"), js("HUB_WALK", { verify: { summary: "checked1" }, unverified: ["Nobody tried it."] }));
  fs.writeFileSync(at("reviews/N1.findings.json"), JSON.stringify({ item: "N1", rounds: 1, findings: [["r1.1", "tests", "settled2"], ["r1.2", "late", "aside1"], ["r1.3", "unconfirmed", "x"]].map(([id, kind, what]) => ({ id, kind, what, file: "src/a.js", line: 12, why: "", suggests: "", outcome: "left" })) }));
  fs.writeFileSync(at("report.json"), JSON.stringify({ ...WORDS, alone: [...WORDS.alone, { id: "N1 overruled.1", text: "aside1", answer: "", why: "aside2" }] }));
  const run = (script, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", script), dir, ...args], { encoding: "utf8", timeout: 20000 }); assert.deepEqual([r.status, r.stderr], [0, ""], r.stdout); };
  run("report.cjs");
  const report = JSON.parse(fs.readFileSync(at("report.json"), "utf8"));
  change(report);
  fs.writeFileSync(at("report.json"), JSON.stringify(report));
  run("pages.cjs", "closing");
  const built = fs.readFileSync(at("closing.html"), "utf8"), data = (built.match(/<script type="application\/json" id="report">([\s\S]*?)<\/script>/) || ["", "null"])[1], tabs = { innerHTML: "" };
  const p = !built.includes("<script>") ? { html: () => "" } : await draw(path.relative(ROOT, at("closing.html")), { parts: { report: { textContent: data }, tabs }, early: html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1], ...o });
  const exit = (script, data, ...args) => { fs.writeFileSync(at("report.json"), JSON.stringify(data)); return spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", script), dir, ...args], { timeout: 20000 }).status; };
  return { p, built, exit, report, data: JSON.parse(data), tabs: () => tabs.innerHTML, html: p.html(), md: fs.readFileSync(at("report.md"), "utf8") };
}
const text = html => html.replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const parts = html => Object.fromEntries(html.split(/(?=<section )/).slice(1).map(s => [s.match(/id="(\w+)"/)[1], s]));
// The tickets of a page, read as the developer does: the band they stand under, and what each holds.
const tickets = html => (parts(html).dec || "").split('<div class="lane-t').slice(1).flatMap(g => g.split(/(?=<li class="tn-ask)/).slice(1).map(li => { const all = re => [...li.matchAll(re)].map(m => text(m[1])); return { band: text(g.match(/<b>(.*?)<small>/)[1]), n: all(/class="stub"><b>(.*?)<\/b>/g)[0], kind: all(/class="kd">(.*?)<\/small>/g)[0], open: /^<li class="[^"]*\bopen\b/.test(li),
  question: all(/<button[^>]*class="ask-q"[^>]*>(.*?)<\/button>/g)[0], cells: all(/<dt>(.*?)<\/dt>/g), said: all(/<dd>(.*?)<\/dd>/g), why: all(/<div class="why">(.*?)<\/div>/g)[0], ways: all(/<div class="way" role="listitem">(.*?)<\/div>/g), li }; }));

const SAID = {
  ko: { names: ["결정", "주의", "결과", "허브의 결정", "멈춘 일"], groups: ["직접 판단하실 것", "추천대로 해도 되는 것"], kinds: { A: "버그", B: "버그 의심", C: "버그 의심", D: "기존 문제", E: "보강할 것", F: "미뤄 둔 일" }, cells: ["언제 문제가 되나", "그대로 두면", "고치는 크기", "근거"], marks: { seen: "재현함", calc: "계산한 값", none: "확인 못 함", fact: "확인한 사실" }, tag: "허브 권장", why: "추천 이유", chat: "채팅에서", bugs: ["버그", "버그 의심"],
    run: ["마지막 병합 14:20 · 6시간 12분 진행", "마지막 병합 14:20"], empty: ["남은 일이 없습니다.", "따로 알아 두실 것은 없습니다.", "마지막에 따로 확인한 것은 없습니다.", "허브가 혼자 정한 것은 없습니다.", "멈춘 일은 없습니다."], tabs: ["시작", "개발", "마무리"], all: "모두 병합", ci: ["병합", "CI 없음", "노랑은 CI 없이 병합한 PR입니다"], loose: "병합했지만", count: /지적이 (\d+)건 나왔고, 그중 (\d+)건은 더 할 일이 없습니다. 진행 중에 끝난 (\d+)건은 아래에 없습니다/ },
  en: { names: ["Decisions", "To know", "Results", "The hub's decisions", "Stalls"], groups: ["Yours to judge", "Fine as recommended"], kinds: { A: "Bug", B: "Suspected bug", C: "Suspected bug", D: "Older problem", E: "To improve", F: "Put off" }, cells: ["When it is a problem", "If it is left", "Size of the fix", "Evidence"], marks: { seen: "Reproduced", calc: "Calculated", none: "Not confirmed", fact: "Fact" }, tag: "Recommended", why: "Why", chat: "in the chat", bugs: ["Bugs", "Suspected bugs, not confirmed"],
    run: ["Last merge 14:20 · ran 6 h 12 min", "Last merge 14:20"], empty: ["Nothing is left to do.", "There is nothing else to know.", "Nothing more was checked at the end.", "The hub decided nothing alone.", "Nothing stood still."], tabs: ["Start", "Development", "Close"], all: "All merged", ci: ["Merged", "No CI", "Yellow is a pull request merged without CI"], loose: "Some of what merged", count: /left (\d+) notes that did not block, and (\d+) of them need nothing more. (\d+) settled during the run are not listed/ },
};

for (const { name, root } of copies(NAME)) for (const lang of ["ko", "en"]) {
  const S = SAID[lang], it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn);

  it("every word the hub wrote in report.json stands on the page, with what the script took from its records", async t => {
    const { html, report, tabs } = await closing(t, root, { lang }), words = [...new Set(JSON.stringify({ ...report, records: 0 }).match(/\b[a-z]{3,}(?:\d{1,2}|[A-F])\b/g))];
    assert.ok(words.length > 60, `the data holds a word for each field: ${words.length}`);
    assert.deepEqual(words.filter(w => !new RegExp(`\\b${w}\\b`).test(text(html))), [], "words that stand nowhere");
    for (const said of ["acme/app", "src/a.js:12", "settled2", "abcdef1", 'href="https://example.com/issues/9"', 'href="https://github.com/acme/app/pull/41"', 'href="walkthrough.html?w=N1-w1"', 'href="reviews/N1-r1.md"', 'href="report.md"', "2026-11-08 08:08"]) assert.ok(html.includes(said), said);
    assert.doesNotMatch(text(html + tabs()), /undefined|null|NaN|\[object/);
  });

  it("the five parts stand in their order, with what has no part of its own after them, and the three stages lead where they can", async t => {
    const { html, tabs } = await closing(t, root, { lang });
    assert.deepEqual([...html.matchAll(/<section class="sec" id="(\w+)" aria-label="([^"]*)"/g)].map(m => m[2]).slice(0, 5), S.names);
    const { dec, care, res, alone, stall, rest } = parts(html);
    for (const [part, words] of [[dec, "titleA titleF"], [care, "care1 care4"], [res, "done1 checked1 after1 other1 check1 check4"], [alone, "alone1 alone3 aside1 aside2"], [stall, "stall1 stall4"], [rest, "settled1 spec1 model1 kept1 deleted1 next1"]]) for (const w of words.split(" ")) assert.ok(text(part).includes(w), w);
    assert.deepEqual([...tabs().matchAll(/<li[^>]*><(\w+)(?: href="([^"]*)")?[^>]*>([^<]*)/g)].map(m => m.slice(1, 4)), [["span", undefined, S.tabs[0]], ["a", "dashboard.html", S.tabs[1]], ["span", undefined, S.tabs[2]]]);
    assert.match(tabs(), /<li class="on" aria-current="step">/);
  });

  it("a card is green once merged and yellow where no CI ran, and says no more of CI than the data does", async t => {
    for (const noCi of [["N2"], []]) {
      const { html } = await closing(t, root, { lang, change: r => { r.noCi = noCi; } });
      assert.deepEqual([...html.matchAll(/<div class="node (k-\w+)"><div class="st"><span class="sk">(.*?)<\/span>/g)].map(m => m.slice(1, 3)), [["k-done", S.ci[0]], noCi.length ? ["k-noci", S.ci[1]] : ["k-done", S.ci[0]]]);
      assert.equal(html.includes(S.ci[2]), noCi.length > 0, "the caption only where one is yellow");
    }
  });

  it("the words over what to know speak of merged work only where an entry stands for a check that a merged item lacks", async t => {
    for (const [change, there] of [[() => {}, true], [r => { r.care.shift(); }, false], [r => { r.items = []; }, false]]) assert.equal(parts((await closing(t, root, { lang, change })).html).care.includes(S.loose), there, String(change));
  });

  it("a decision stands in the group its `ask` says, by the number of the report, with its name, four cells, mark, reason and options", async t => {
    const { html, report } = await closing(t, root, { lang }), all = tickets(html);
    assert.deepEqual(all.map(d => [d.band, d.n]), [...report.followUps.filter(e => e.ask).map(e => [S.groups[0], String(e.n)]), ...report.followUps.filter(e => !e.ask).map(e => [S.groups[1], String(e.n)])]);
    for (const e of report.followUps) {
      const d = all.find(x => x.n === String(e.n)), k = e.title.slice(-1);
      assert.deepEqual([d.question, d.kind, d.cells], [e.title, S.kinds[k], [...S.cells.slice(0, 3), `${S.cells[3]} ${S.marks[e.mark]}`]]);
      assert.deepEqual(d.said.map((s, i) => s.startsWith(e[["when", "leave", "size", "evidence"][i]])), [true, true, true, true], "each cell its own words");
      assert.deepEqual([d.why, d.ways], [`${S.why} ${e.why}`, [`${OWN[0].name} ${OWN[0].text}`, `${OWN[1].name} ${S.tag} ${OWN[1].text}`]], "the badge right after the name");
    }
    assert.deepEqual(all.map(d => d.open), all.map((d, i) => !i), "the first is open and no other");
  });

  it("what the page calls a bug or a suspected one is what report.md calls so", async t => {
    const { html, md } = await closing(t, root, { lang }), under = h => (md.split(`**${h}**\n\n`)[1] || "").split("\n\n")[0].split("\n").map(l => l.split(".")[0]);
    assert.deepEqual([S.kinds.A, S.kinds.B].map(kind => tickets(html).filter(d => d.kind === kind).map(d => d.n)), S.bugs.map(under));
  });

  it("nothing on the page takes an answer or looks as if it did, and one line says where the hub asks", async t => {
    const { p, html, tabs } = await closing(t, root, { lang }), all = html + tabs();
    assert.ok(text(html).includes(S.chat), "where the answer goes");
    assert.doesNotMatch(all, /<(?:form|input|textarea|select|dialog|label)\b|data-(?:ans|opt|do)=|contenteditable|disabled/);
    assert.deepEqual([...all.matchAll(/<button [^>]*>/g)].filter(m => !/class="ask-q" aria-expanded="(?:true|false)"/.test(m[0])), [], "each button opens or closes a ticket");
    assert.equal((all.match(/<button /g) || []).length, 6);
    assert.deepEqual(p.posts, []);
  });

  it("the head says what merged and for how long the run went, and leaves out a time nobody knows", async t => {
    for (const [span, run] of [[WORDS.span, S.run[0]], [{ began: "", merged: "2026-11-08 14:20" }, S.run[1]], [{ began: "2026-11-08 15:00", merged: "2026-11-08 14:20" }, S.run[1]], [{ began: "2026-11-08 08:08", merged: null }, ""], [{ began: "2026-11-08 08:08", merged: "" }, ""], [{ began: "", merged: "" }, ""]]) {
      const { html } = await closing(t, root, { lang, change: r => { r.span = span; if (span.merged === null) for (const i of r.items) i.pr = null; } }), head = html.split("<section")[0];
      assert.equal(text((head.match(/<div class="pulse">(.*?)<\/div>/) || ["", ""])[1]), run, JSON.stringify(span));
      assert.ok(!head.includes('class="pulse"') === !run, "no empty line");
      assert.equal((html.match(/class="stall"/g) || []).length, run === S.run[0] ? 2 : 0, "a share only of a time that is known");
      assert.doesNotMatch(html, /<(span|small|div|p|b)(?: class="[^"]*")?><\/\1>/, "no empty place");
    }
    const { html } = await closing(t, root, { lang }), whole = await closing(t, root, { lang, change: r => { r.other = []; } });
    assert.match(text(html), /feature1/);
    assert.match(html.split("<section")[0], /<b>2<i>\/3<\/i><\/b>.*<b data-c="left">5<\/b>/, "two of three merged, and the one that became an issue is decided");
    assert.deepEqual([html, whole.html].map(h => h.includes(S.all)), [false, true], "the stamp only when all merged");
  });

  it("an empty section says so in one line, and a hub with nothing left asks for nothing", async t => {
    const { html } = await closing(t, root, { lang, change: r => Object.assign(r, EMPTY) }), all = parts(html);
    assert.deepEqual(Object.keys(all), ["dec", "care", "res", "alone", "stall"], "the five parts and no other");
    assert.deepEqual(Object.keys(all).map(k => [...all[k].matchAll(/<p class="none">(.*?)<\/p>/g)].map(m => m[1])), S.empty.map(s => [s]));
    assert.deepEqual([tickets(html).length, text(html).includes(S.chat), html.includes('class="next"')], [0, false, false]);
  });

  it("when the run began stands there also where nothing stood still, and no line for a run of which no time is known", async t => {
    for (const [span, said] of [[WORDS.span, ["2026-11-08 08:08", "2026-11-08 14:20"]], [{ began: "2026-11-08 08:08", merged: "" }, ["2026-11-08 08:08"]], [{ began: "", merged: "" }, []]]) {
      const { stall } = parts((await closing(t, root, { lang, change: r => Object.assign(r, { stalls: [], span }) })).html);
      assert.deepEqual([stall.match(/\d{4}-\d\d-\d\d \d\d:\d\d/g) || [], stall.includes("lane-t"), text(stall).includes(S.empty[4])], [said, said.length > 0, true], JSON.stringify(span));
    }
  });

  it("each finding nothing is left of has a row of its own, also where one entry joins several, and the count says which it leaves out", async t => {
    const { rest } = parts((await closing(t, root, { lang, change: r => { r.settled = [{ of: ["N1 r1.1", "N1 r1.3"], why: "settled1" }, { of: [], why: "settled9" }]; r.notes = { raised: 5, done: 2 }; } })).html), rows = rest.split('<div class="rw ').slice(1).map(text);
    assert.deepEqual(rows.map(r => [r.includes("settled2"), /\bx\b/.test(r), r.match(/settled[19]/)[0]]), [[true, false, "settled1"], [false, true, "settled1"], [false, false, "settled9"]]);
    assert.deepEqual([text(rest).match(S.count)?.slice(1), rest.match(/<h2>.*?<b[^>]*>(\d+)</)[1]], [["5", "4", "2"], "8"], "four of five: two rows of a review and two that have none, and the rail counts the rows");
  });

  it("57 follow-ups all stand there, one of them open", async t => {
    const { html } = await closing(t, root, { lang, change: r => { r.followUps = Array.from({ length: 57 }, (_, i) => ({ ...r.followUps[i % 6], n: i + 1 })); } }), all = tickets(html);
    assert.deepEqual([all.map(d => Number(d.n)).sort((a, b) => a - b), all.filter(d => d.open).length], [Array.from({ length: 57 }, (_, i) => i + 1), 1]);
  });
}

for (const { name, root } of copies(NAME)) {
  test(`${name}: data that holds markup is text on the page and runs nothing`, async t => {
    const bad = '</script><img src=x onerror=alert(1)><!--SHEETS--> "&amp;\u2028\' $& `<b>`', change = r => { for (const e of [...r.followUps, ...r.care, ...r.items, ...r.alone]) for (const k of ["title", "text", "done", "why"]) if (e[k]) e[k] = bad; r.lead = r.feature = r.next = bad; r.followUps[0].issue = r.items[0].prUrl = "javascript:alert(1)"; r.items[0].walkthrough = '"><i>'; };
    const c = await closing(t, root, { change }), plain = await closing(t, root);
    assert.deepEqual(c.data?.report, c.report, "the page reads what report.json holds");
    assert.equal(c.built.split("</script").length, plain.built.split("</script").length, "and it ends no script");
    assert.doesNotMatch(c.html + c.tabs(), /<img|<\/script|<b>`|href="(?!https:|#|[\w.\/-]+(?:\?w=[^"<>]*)?")|javascript:[^<]*"/);
    assert.ok(text(c.html).includes("</script><img src=x onerror=alert(1)><!--SHEETS-->"), "it is read as it was written");
  });

  test(`${name}: the page is built only from what report.cjs calls finished: it is refused for each thing that script still asks for`, async t => {
    const { report, exit } = await closing(t, root, { project: "p" }), asked = ["title", "text", "group", "when", "leave", "size", "evidence", "mark", "undo", "recommend", "why", "ok", "item", "minutes"], mine = key => Math.max(0, report[key].findIndex(e => !e.of?.length));
    const holes = [...["lead", "span", "next", "care", "followUps", "settled", "alone", "noCi", "specChanges", "offBaseline", "kept", "checks", "stalls"].map(k => [k]), ...["care", "followUps", "settled", "checks", "stalls"].flatMap(k => asked.filter(f => f in report[k][mine(k)]).map(f => [k, f])), ["alone", "why"], ["followUps", "recommend", "No such option"], ...[[OWN[0]], [OWN[0], OWN[0], OWN[1]], [OWN[0], { ...OWN[1], does: "none" }]].map(ways => ["followUps", "options", ways])];
    for (const [key, field, value] of holes) { const r = structuredClone(report), at = field ? r[key][mine(key)] : r; at[field || key] = value; assert.deepEqual([exit("pages.cjs", r, "closing"), exit("report.cjs", r)], [2, 1], `${key} ${field || ""} ${JSON.stringify(value)}`); }
    assert.deepEqual([exit("pages.cjs", report, "closing"), exit("report.cjs", report)], [0, 0]);
  });

  test(`${name}: one ticket is open at a time, and its question closes it again`, async t => {
    const { p, report } = await closing(t, root, { calm: true }), order = [...report.followUps.filter(e => e.ask), ...report.followUps.filter(e => !e.ask)].map(e => e.n), first = order[0], [a, b] = [order[1], order[2]];
    Object.assign(p.ctx, { scrollY: 0, scrollTo() {} });
    const press = (n, part) => { p.press({ ".dz": { dataset: { n: String(n) } }, [part]: {} }); return tickets(p.html()).filter(d => d.open).map(d => Number(d.n)); };
    assert.deepEqual([press(a, ".request-body"), (p.html().match(/aria-expanded="true"/g) || []).length], [[a], 1]);
    assert.deepEqual([press(a, ".request-body"), press(b, "a")], [[a], [a]], "a press on what is open leaves it, and so does one on a link");
    assert.deepEqual([press(a, ".ask-q"), press(first, ".ask-q")], [[], [first]]);
  });

  test(`${name}: the page follows a choice of view and motion made in another tab, and moves by the dashboard's curve and lengths`, async t => {
    const stored = {}, { p, built } = await closing(t, root, { stored }), own = built.split("<script>").pop(), seen = () => ({ ...p.ctx.document.documentElement.dataset });
    assert.ok(p.ctx, "the page has a script of its own");
    stored["vera-view"] = JSON.stringify({ motion: "off", view: "l" });
    p.tell("storage");
    assert.deepEqual([seen().motion, seen().view], ["off", "l"]);
    assert.ok(own.includes(built.match(/--ease: (cubic-bezier\([^)]*\))/)[1]), "the curve");
    const lengths = [...own.matchAll(/(?:duration|delay): (\d+)/g)].map(m => Number(m[1]));
    assert.ok(lengths.length >= 3 && lengths.every(ms => [120, 220, 260, 360].includes(ms)), lengths.join());
  });

  test(`${name}: green is the close, its rail is the paper of it, and yellow marks only what the hub recommends`, async t => {
    const { built } = await closing(t, root), rules = cssRules((built.match(/<style id="closing">([\s\S]*?)<\/style>/) || ["", ""])[1]), of = s => rules.filter(r => r.selector.includes(s)).map(r => r.body).join(" ");
    assert.match(of(":root"), /--ph: #85dfa1; --ph-rail: #d3e8d8/);
    assert.match(of(".rail-h"), /--rail-bg: var\(--ph-rail\)/);
    assert.match(of(".figs"), /background: var\(--ph\)/);
    assert.deepEqual([...new Set(rules.filter(r => /--clay|#ffdc00/.test(r.body)).map(r => r.selector.split(" ").at(-1)))].sort(), [".way-r", "b"]);
    assert.deepEqual([/border: 1\.5px solid/.test(rules.find(r => r.selector === ".rec-b").body), rules.filter(r => /\.rec-b/.test(r.selector) && /background: (?!none)/.test(r.body)).map(r => r.selector)], [true, [".rec-w .rec-b:hover"]], "a button that takes the recommendation is outlined, and filled only under the pointer");
    const beside = rules.filter(r => r.selector.endsWith(":has(> .rec-b)")).map(r => [r.at.join(), r.body.match(/grid-template-columns: ([^;]+)/)?.[1]]);
    assert.deepEqual(beside, [["", "minmax(0, 1fr) auto"], ["@media (max-width: 37.5em)", "minmax(0, 1fr)"]], "on a narrow page it stands under the line of the recommendation, which keeps the whole width: beside it a word broke inside");
    for (const link of ["main a", "#app .filed a"]) assert.match(rules.filter(r => r.selector.split(", ").includes(link)).map(r => r.body).join(), /color: var\(--ph\)/, `${link} takes the colour of the stage, over the dashboard's yellow for a link in a ticket`);
    assert.deepEqual(rules.filter(r => r.selector.startsWith('html[lang="en"]')).map(r => [r.selector.split(" ").at(-1), r.at.join(), /font-size: \.6875rem/.test(r.body)]), [["h2", "@media (width > 28.75em)", true], ["small.kd", "", true]], "an English label is small enough not to break inside a word, across the rail and in the stub of a ticket");
    const stub = rules.find(r => r.selector.endsWith("small.kd") && r.selector.startsWith('html[lang="en"]')).body, wide = rules.filter(r => r.selector.endsWith("ol.todo.todo.todo:lang(en)")).map(r => [r.at.join(), r.selector.split(" ")[0], r.body.trim()]);
    assert.deepEqual([/margin-inline: 2px/.test(stub), wide], [true, [["@media (max-width: 37.5em)", "ol.todo.todo.todo:lang(en)", "--col: 4rem;"], ["", 'html[data-view="s"]', "--col: 4rem;"]]], "4 px stay free on each side of it: 2 of its own and 2 of the stub, which is wide enough for the longest word where it was 56 or 60");
    assert.ok(rules.some(r => r.selector === ".dz.open > .request-body > .sug" && /display: none/.test(r.body)), "the copy that fades in an open ticket keeps its line");
  });
}
