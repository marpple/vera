"use strict";
// flow-map: the plan as a diagram at the top of the dashboard's work flow, drawn with page.cjs in both languages: that every item stands in it once, that each
// line is true and none is missing or said twice, held against an order worked out here from the state by another way than the page's, the columns and the rows,
// the thick chain, the head, the sign and the colour of each state beside those of its card, the names with `short` and without, the order of the keyboard, what is
// drawn anew and what moves. Some hundred plans from a fixed row of numbers hold the lines and the grid in the three forms. A stand-in window has no layout: it is told the room the
// diagram has, and the boxes, the lines over them and each frame were checked in a browser, from 1900 down to 360px.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, DASHBOARD, cssRules } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "flow-map", read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const item = (id, status = "todo", o = {}) => ({ id, title: `Title ${id}`, short: `Short ${id}`, status, phases: status === "merged" ? 8 : 0, base: "main", ...o });
const lane = (name, ...items) => ({ name, countsAsPr: true, items });
const workers = (...ids) => ids.map(item => ({ item, tone: "active", state: "", path: `/w/${item}` })), now = new Date().toISOString();
const working = (...ids) => Object.fromEntries(ids.map(id => [id, { state: "working", at: now }]));
// Series, parallel work, a branch (D and E after C) and a join (G waits for two lanes), with a line that another way says already (A to C) and a merged item.
const PLAN = [lane("One", item("M", "merged", { pr: 3 }), item("A", "active", { phases: 1 }), item("B"), item("C", "todo", { after: ["A"] }), item("D")), lane("Two", item("E", "todo", { after: ["C"] })),
  lane("Three", item("F", "review", { phases: 3 }), item("G", "todo", { after: ["E", "M"] })), lane("Four", item("H", "active", { phases: 2 }))];
const LIVE = { workers: working("A", "H") };
const text = html => html.replace(/<\/b>(?=[이가] )/g, "").replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ ,/g, ",").trim();
const attr = (tag, name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

// What the page drew of it. cards: in the order of the page. said: each line that is drawn, each that stands in words, and in a list each item after the one over it.
function map(html) {
  const at = html.indexOf('<div class="fm">'), all = at < 0 ? "" : html.slice(at, html.indexOf('<div class="lane', html.indexOf('<div class="fm-b', at)));
  const cards = [...all.matchAll(/<(a|div) class="fm-i ([^"]*)"([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, tag, cls, rest, body]) => ({ tag, cls: cls.split(" "), id: attr(rest, "data-k"), href: attr(rest, "href"), title: attr(rest, "title"), style: attr(rest, "style"), body, text: text(body), waits: attr(body, "data-w")?.split(" ") || [] }));
  const lines = [...new Map([...all.matchAll(/<i class="fm-l([^"]*)" data-l="([^"]*)"/g)].map(m => [m[2], { edge: m[2].replace("&gt;", ">"), main: / main/.test(m[1]) }])).values()];
  const lists = [...all.matchAll(/<div class="fm-g"[^>]*>([\s\S]*?)<\/div>/g)].map(m => [...m[1].matchAll(/data-k="([^"]*)"/g)].map(x => x[1]));
  const said = [...lines.map(l => l.edge), ...cards.flatMap(c => c.waits.map(w => `${w}>${c.id}`)), ...lists.flatMap(ids => ids.slice(1).flatMap((id, k) => cards.find(c => c.id === id).waits.length ? [] : [`${ids[k]}>${id}`]))];
  return { all, cards, lines, lists, said, ids: cards.map(c => c.id), card: id => { const c = cards.find(c => c.id === id); assert.ok(c, `no card of ${id}`); return c; }, head: text(all.match(/<div class="fm-h">([\s\S]*?)<\/div>/)?.[1] || ""), names: [...all.matchAll(/<h4[^>]*>([\s\S]*?)<\/h4>/g)].map(m => text(m[1])) };
}
// The order by another way: a table of who leads to whom, filled over every item in between. What is merged, and what has not begun before one that runs, holds nothing up.
function order(lanes, NOW) {
  const all = lanes.flatMap(l => l.items), ids = all.map(i => i.id), done = new Set(all.filter(i => i.status === "merged").map(i => i.id)), on = new Set(all.filter(i => NOW.includes(i.status)).map(i => i.id)), reach = {};
  const pairs = [...lanes.flatMap(l => l.items.slice(1).map((i, k) => [l.items[k].id, i.id])), ...all.flatMap(i => [].concat(i.after || []).map(a => [a, i.id]))].filter(([a, b]) => ids.includes(a) && ![a, b].some(x => done.has(x)) && !(on.has(b) && !on.has(a)));
  for (const a of ids) for (const b of ids) reach[a + b] = pairs.some(p => p[0] === a && p[1] === b);
  for (const k of ids) for (const a of ids) for (const b of ids) reach[a + b] ||= reach[a + k] && reach[k + b];
  const edges = ids.flatMap(a => ids.filter(b => reach[a + b] && !ids.some(k => reach[a + k] && reach[k + b])).map(b => `${a}>${b}`));
  return { ids, edges: edges.sort() };
}
const NOW = ["active", "review", "walk", "pr", "ready", "blocked"];
// A plan of many items whose lines come from a fixed row of numbers: no circle, since each waits for earlier ones alone.
function many(n, lanes = 7) {
  let s = 7; const next = m => (s = (s * 1103515245 + 12345) % 2147483648) % m, out = Array.from({ length: lanes }, (_, k) => lane(`Lane ${k}`));
  for (let k = 0; k < n; k++) out[k % lanes].items.push(item(`P${k}`, k < 6 ? "merged" : k < 11 ? "active" : "todo", k > 8 && next(3) ? { after: [`P${next(k)}`, `P${next(k)}`] } : {}));
  return out;
}

// Plans of every shape from a fixed row of numbers: items in every state, and each waits for earlier ones alone, so that there is no circle.
function* plans(n) {
  let s = 11; const next = m => (s = (s * 48271) % 2147483647) % m;
  for (let k = 0; k < n; k++) {
    const lanes = Array.from({ length: 1 + next(6) }, (_, l) => lane(`Lane ${l}`)), ids = [], size = 4 + next(k % 4 ? 12 : 30);
    for (let i = 0; i < size; i++) { const id = `N${i}`, after = ids.length ? Array.from({ length: next(4) }, () => ids[next(ids.length)]) : []; lanes[next(lanes.length)].items.push(item(id, ["todo", "todo", "todo", "todo", "active", "review", "blocked", "merged"][next(8)], { after, ...(k % 5 ? {} : { short: undefined }) })); ids.push(id); }
    yield lanes;
  }
}
// The grid of each part: a card has its cells alone, and a line starts at the one it comes from, ends at the one it leads to, hangs together, runs over no card, and shares a stretch only with a
// line of the same card. A place is [from, to] along the stages and across them.
function holds(m, room, say) {
  const wide = room >= 58.75, mid = ([a, b]) => (a + b) / 2, over = ([a, b], [c, d]) => a < d && b > c;
  const box = s => { const [r, c, r2, c2] = s.match(/grid-area:(-?\d+)\/(-?\d+)\/(-?\d+)\/(-?\d+)/).slice(1).map(Number), at = wide ? [[c, c2], [r, r2]] : [[r, r2], [c, c2]]; assert.ok(Math.min(...at.flat()) > 0 && at.every(([a, b]) => a < b), `${say}: no such place: ${s}`); return at; };
  for (const part of m.all.split('<div class="fm-c"').slice(1)) {
    const [first, second] = part.match(/grid-template:([^"]*)"/)[1].split("/"), sizes = (wide ? second : first).trim().split(" "); // the gap in front of each stage, and the stage
    const [, side, tracks] = part.match(/\/([\d.]+)rem repeat\((\d+),/) || []; if (!wide && tracks > 1) assert.ok((room - side) / tracks >= 3.65, `${say}: ${tracks} cards side by side have no room for a name`);
    const cards = new Map(m.cards.filter(c => c.style && part.includes(`data-k="${c.id}"`)).map(c => [c.id, box(c.style)])), cells = new Map(), held = new Map(), lines = new Map();
    for (const [id, [[p, q], [a, b]]] of cards) for (let s = p; s < q; s++) for (let t = a; t < b; t++) { assert.ok(!cells.has(s + ":" + t), `${say}: ${id} over ${cells.get(s + ":" + t)}`); cells.set(s + ":" + t, id); }
    for (const [, cls, key, style] of part.matchAll(/<i class="fm-l([^"]*)" data-l="([^"]*)" style="([^"]*)"/g)) {
      const [along, across] = box(style), x = / x/.test(cls), off = style.match(/--a:([\d.]+)/)[1], [u, v] = key.split("&gt;");
      for (const [id, [s, w]] of cards) assert.ok(!over(along, s) || (!x && !(mid(across) > w[0] && mid(across) < w[1])), `${say}: ${key} over ${id}`);
      if (x) assert.ok(Number(off) + .5 <= parseFloat(sizes[along[0] - 1]), `${say}: ${key} at ${off}rem has room for its arrow in a gap of ${sizes[along[0] - 1]}`);
      if (x) for (let t = across[0]; t < across[1]; t++) { const spot = `${along[0]}:${off}:${t}`; for (const [u2, v2] of held.get(spot) || []) assert.ok(u === u2 || v === v2, `${say}: ${key} on ${u2}>${v2}`); held.set(spot, [...(held.get(spot) || []), [u, v]]); }
      if (!lines.has(key)) lines.set(key, { u: cards.get(u), v: cards.get(v), runs: [], turns: [] });
      lines.get(key)[x ? "turns" : "runs"].push({ along, across, tip: / tip/.test(cls) });
    }
    for (const [key, { u, v, runs, turns }] of lines) {
      const end = runs.filter(r => r.tip), from = runs.filter(r => !r.tip), within = (r, [, w]) => mid(r.across) > w[0] && mid(r.across) < w[1];
      assert.ok(u && v && end.length === 1 && end[0].along[1] === v[0][0] && within(end[0], v), `${say}: ${key} ends at its card`);
      const first = from[0] || end[0]; assert.ok(within(first, u) && (u[0][0] === v[0][0] ? first.along[1] === u[0][0] : first.along[0] === u[0][1]), `${say}: ${key} starts at its card`);
      assert.deepEqual(turns.map(r => r.across), from.length ? [[mid(first.across), mid(end[0].across)].sort((a, b) => a - b)] : [], `${say}: ${key} hangs together`);
    }
  }
}

test("Stable's page and its reference have none of it before a promotion", () => {
  assert.equal(read(DASHBOARD).includes('class="fm-'), stableHas(NAME));
  assert.equal(/item `short`|`short`:/.test(read("skills/hub/references/dashboard.md")), stableHas(NAME));
});
whileExperiment(NAME, "the patch changes the dashboard's page and the section on its fields, and no other file", () => {
  const patch = read(`tools/canary/${NAME}.patch`);
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map(m => m[1]), ["skills/hub/references/dashboard.md", DASHBOARD]);
  assert.match(read("canary/README.md"), /^`flow-map` /m);
  const says = read("canary/skills/hub/references/dashboard.md"), part = says.slice(says.indexOf("\n## What the page shows"), says.indexOf("\n## Worker permission prompts"));
  assert.match(part, /`short`: a noun phrase of at most about 14 letters, in the developer's language/);
});

for (const { name, root } of copies(NAME)) for (const lang of ["en", "ko"]) {
  const ko = lang === "ko", t = (what, fn) => test(`${name}, ${lang}: ${what}`, fn);
  const open = async (lanes = PLAN, { room = 72, state = {}, live = LIVE, ...more } = {}) => {
    const p = await draw(root + DASHBOARD, { state: { lang, lanes, workers: workers(...lanes.flatMap(l => l.items).filter(i => i.status === "active").map(i => i.id)), ...state }, live, ...more });
    const at = to => { p.run(`MAP.room = ${to}; render()`); return map(p.html()); };
    return { ...p, at, m: at(room), map: () => map(p.html()) };
  };
  const ROOMS = [72, 59, 37, 20, 11];
  const sized = async (px, lanes = PLAN) => {
    const p = await open(lanes, { early: () => "globalThis.WATCHED = []; globalThis.ResizeObserver = class { constructor(fn) { this.fn = fn; } observe(e) { WATCHED.push({ e, fn: this.fn }); } disconnect() {} }; globalThis.getComputedStyle = () => ({ fontSize: '16px', getPropertyValue: () => '' });" });
    const r = { ...p, px, page: 0, inner: [] }; let html = p.html();
    const box = { dataset: {}, get clientWidth() { return r.px; }, set innerHTML(v) { r.inner.push(v); html = html.replace(/<div class="fm">[\s\S]*?(?=\n  <div class="lane)/, () => `<div class="fm">${v}</div>`); }, contains: () => false, querySelector: () => null, querySelectorAll: () => [] };
    Object.defineProperty(p.app, "innerHTML", { configurable: true, get: () => html, set: v => { html = v; r.page++; if (r.onPage) r.onPage(); } });
    p.app.querySelector = q => q === ".fm" ? box : null;
    return Object.assign(r, { box, form: () => html.match(/<div class="fm-b (\w+)/)?.[1], watched: () => p.ctx.WATCHED.filter(w => w.e === box) });
  };

  t("every item stands in it once, and every line is true, none missing and none said twice, in each width", async () => {
    for (const lanes of [PLAN, many(40), many(27, 3), many(12, 12)]) { const { at } = await open(lanes), is = order(lanes, NOW); for (const room of ROOMS) {
      const m = at(room);
      assert.deepEqual([...m.ids].sort(), [...is.ids].sort(), `${room}: once each`);
      assert.deepEqual([...m.said].sort(), is.edges, `${room}: the lines`);
    } }
    const { m } = await open();
    assert.ok(m.said.includes("E>G") && m.said.includes("F>G") && !m.said.includes("A>C") && !m.said.includes("M>A") && !m.said.includes("M>G"));
  });

  t("some hundred plans in the three forms: each item once, each relation once as a line or in words, and each line from its card to its card", async () => {
    const p = await open(); let k = 0;
    for (const lanes of plans(ko ? 120 : 240)) {
      p.set({ state: { lang, lanes, workers: [] } }); p.run(`MAP.room = 68`); await p.tick();
      const is = order(lanes, NOW); k++;
      for (const room of [68, 41, 20]) {
        const m = p.at(room), say = `plan ${k} at ${room}`;
        assert.deepEqual([...m.ids].sort(), [...is.ids].sort(), `${say}: once each`);
        assert.deepEqual([...m.said].sort(), is.edges, `${say}: each relation once`);
        holds(m, room, say);
      }
    }
  });

  t("the three groups, the columns after what each waits for, and the order of the keyboard", async () => {
    const { m, at } = await open([...PLAN, lane("Held", item("X")), { name: "Check", countsAsPr: false, items: [item("Y", "active")] }], { live: { workers: working("A"), discovered: {} } });
    const words = ko ? ["병합됨 1", "지금 4", "다음 2", "그다음 1", "세 단계 뒤 2", "네 단계 뒤 1"] : ["Merged 1", "Now 4", "Next 2", "After that 1", "In 3 steps 2", "In 4 steps 1"];
    assert.deepEqual(m.names, words);
    assert.deepEqual(m.ids, ["M", "A", "F", "H", "Y", "B", "X", "C", "E", "D", "G"], "done, now, then column by column, each from top to bottom");
    assert.match(m.card("X").text, ko ? /따로 대기/ : /Waits for no other/);
    assert.deepEqual(at(20).ids, ko ? ["M", "A", "F", "H", "B", "X", "C", "E", "D", "G", "Y"] : ["M", "A", "F", "B", "C", "E", "D", "G", "H", "Y", "X"], "in a narrow one band by band, as the picture is read, and in a band now and then stage by stage");
    const fresh = await open([lane("One", item("A"), item("B"))], { live: { discovered: { A: { at: now } }, workers: working("A") } });
    assert.ok(fresh.m.card("A").cls.includes("is-now"), "a worker already runs on it");
  });

  t("the longest chain that is left is the thick one, and the head names what holds up the most", async () => {
    const { m } = await open();
    assert.deepEqual(m.lines.filter(l => l.main).map(l => l.edge).sort(), ["A>B", "B>C", "C>E", "E>G"]);
    assert.match(m.head, ko ? /^지금 3건을 함께 진행하고 있습니다 A가 끝나야 5건이 이어집니다 9건 중 1건 병합$/ : /^3 items are under way 5 items follow once A is done 1 of 9 merged$/);
    assert.equal((m.all.match(/<i class="c-\w+/g) || []).length, 9, "a box for each pull request");
    const check = await open([...PLAN, { name: "Check", countsAsPr: false, items: [item("Y", "active")] }]);
    assert.match(check.m.head, ko ? /지금 4건.*9건 중 1건 병합/ : /4 items.*1 of 9 merged/, "a check by another session runs, and is no pull request");
  });

  t("the hub's sentence stays as one line under the head, and without one nothing stands there", async () => {
    const { m } = await open(PLAN, { state: { flowSummary: "First → Then" } });
    assert.match(m.all, /<\/div><div class="lane-h"><span>First<\/span> <span><i>→<\/i>Then<\/span><\/div><div class="fm-b/);
    assert.equal((m.all.match(/lane-h/g) || []).length, 1);
    assert.doesNotMatch((await open()).m.all, /lane-h/);
    // Quiet in every view: of all rules for that line the diagram's own is the strongest, and it starts where the head does.
    const rules = [...read(root + DASHBOARD).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(s => cssRules(s[1])), weight = s => (s.match(/[.[]/g) || []).length * 10 + (s.match(/(?:^|[\s>])[a-z]/g) || []).length, line = rules.filter(r => /\.lane-h$/.test(r.selector)).sort((x, y) => weight(y.selector) - weight(x.selector));
    assert.ok(weight(line[0].selector) > weight(line[1].selector) && /\.fm\b/.test(line[0].selector), `${line[0].selector} over ${line[1].selector}`); assert.match(line[0].body, /font-size: \.875rem/);
    const left = s => rules.find(r => r.selector === s).body.match(/(?:^|\s)padding: (?:\S+ ){3}([^;]+)/)?.[1]; assert.equal(left(line[0].selector), left(".fm-h"));
  });

  t("each state has the sign and the colour of its own card", async () => {
    const states = [item("S0", "merged", { pr: 1 }), item("S1", "active", { phases: 2 }), item("S2", "review", { phases: 3 }), item("S3", "walk", { phases: 4, walkthrough: "S3-w1" }), item("S4", "pr", { pr: 4, phases: 6 }), item("S5", "ready", { pr: 5, phases: 7, head: "abc1234" }), item("S6", "blocked"), item("S7"), item("S8", "active", { hold: "until Friday" }), item("S9", "todo", { hold: "later" }), item("S10", "active"), item("S11", "active"), item("S12")], GROUP = { S0: "is-done", S7: "is-next", S9: "is-next" };
    for (const autonomy of ["low", "high"]) for (const closed of [false, true]) {
      const p = await open(states.map(i => lane(i.id, i)), { state: { autonomy, closed }, live: { workers: { ...working("S1"), S10: { state: "waiting", at: now, wait: { since: 1 } }, S11: { state: "done", at: now }, S12: { state: "waiting", at: now, wait: { since: 1 } } } } });
      for (const { id } of states) {
        const card = p.html().match(new RegExp(`<div class="node (k-\\w+)" id="i-${id}"><div class="st"><span class="sk"><svg class="si[^>]*>(?:<title>[^<]*</title>)?<use href="(#ph-\\w+)"`)), own = p.m.card(id);
        assert.deepEqual([own.cls.find(c => c.startsWith("k-")), own.body.match(/<use href="(#ph-\w+)"/)[1]], [card[1], card[2]], `${id} at ${autonomy}`);
        assert.ok(own.cls.includes(GROUP[id] || "is-now"), `${id} stands with the others of its group`);
      }
      assert.deepEqual(p.m.cards.filter(c => c.cls.includes("on") && !c.cls.includes("k-you")).map(c => c.id), closed ? [] : ["S1", "S2"], "somebody works on it now");
      assert.deepEqual(p.m.cards.filter(c => /class="si(?! [^"]*still)/.test(c.body)).map(c => c.id), [], "no sign in it moves: it costs nothing at rest");
    }
    const css = read(root + DASHBOARD).match(/<style>\n\/\* The plan as a diagram[\s\S]*?<\/style>/)[0], rules = cssRules(css.replace(/<\/?style>/g, ""));
    assert.deepEqual(rules.filter(r => /(?:^|\s|;)--s:/.test(r.body)), [], "the colour of a state is the page's own");
    assert.deepEqual(rules.filter(r => /infinite|--ever/.test(r.body)), [], "nothing in it moves without an end");
  });

  t("one that runs says its step and its eight checkpoints", async () => {
    const { m } = await open();
    for (const [id, n, step] of [["A", 1, ko ? "구현 중" : "Writing the code"], ["H", 2, ko ? "전체 검증 중" : "Full check"], ["F", 3, ko ? "리뷰중" : "In review"]]) {
      assert.equal((m.card(id).body.match(/<i class="on">/g) || []).length, n); assert.ok(m.card(id).text.includes(step), m.card(id).text);
    }
  });

  t("a circle, an unknown id and an item that names itself are left out and named in one sentence", async () => {
    const { m, at } = await open([lane("One", item("A", "active"), item("B", "todo", { after: ["D"] })), lane("Two", item("C", "todo", { after: ["B", "NOPE"] }), item("D", "todo", { after: "D" }))]);
    assert.deepEqual(m.ids.length, 4);
    assert.ok(m.head.endsWith(ko ? "계획에 없는 작업(C → NOPE)과 서로를 기다리는 작업(C ↔ B, D ↔ D)의 선은 그리지 않았습니다." : "Not drawn: lines to items that are not in the plan (C → NOPE) and between items that wait for each other (C ↔ B, D ↔ D)."), m.head);
    assert.deepEqual([...m.said].sort(), ["A>B", "C>D", "D>B"]);
    assert.deepEqual([...at(20).said].sort(), ["A>B", "C>D", "D>B"]);
    const one = await open([lane("One", item("A", "active"), item("B", "todo", { after: ["GONE"] }))]);
    assert.ok(one.m.head.endsWith(ko ? "계획에 없는 작업(B → GONE)의 선은 그리지 않았습니다." : "Not drawn: lines to items that are not in the plan (B → GONE)."), one.m.head);
    assert.doesNotMatch((await open()).m.head, ko ? /않았습니다/ : /Not drawn/);
  });

  t("a hub with one item, without `after`, with everything merged, parked or archived", async () => {
    for (const room of ROOMS) {
      const one = (await open([lane("One", item("A", "active"))], { room })).m;
      assert.deepEqual([one.ids, one.said], [["A"], []]); assert.match(one.head, ko ? /^지금 한 건을 진행하고 있습니다 1건 중 0건 병합$/ : /^One item is under way 0 of 1 merged$/);
      const flat = (await open([1, 2, 3].map(k => lane(`L${k}`, item(`A${k}`))), { room })).m;
      assert.deepEqual([flat.ids, flat.said], [["A1", "A2", "A3"], []]); assert.match(flat.head, ko ? /^지금 진행 중인 PR이 없습니다/ : /^No pull request is under way now/);
      const all = (await open([lane("One", ...Array.from({ length: 12 }, (_, k) => item(`A${k}`, "merged", { pr: k + 1 })))], { room })).m;
      assert.deepEqual([all.ids.length, all.said, all.lines.length], [12, [], 0]); assert.match(all.head, ko ? /^PR이 모두 병합되었습니다 12건 중 12건 병합$/ : /^Every pull request is merged 12 of 12 merged$/);
      assert.equal(all.ids[0], "A11", "the newest pull request first"); assert.match(all.all, /<details class="fm-more"><summary>/);
    }
    const parked = (await open([lane("One", item("A", "active")), { name: "On hold", countsAsPr: false, items: [item("Z")] }])).m;
    assert.ok(parked.card("Z").cls.includes("is-next"));
    const archived = await open([lane("One", { id: "A", title: "Title A", status: "merged", phases: 8, pr: 2 }, item("B", "active"))], { more: { "archive.js": ["HUB_ARCHIVE", { items: { A: { short: "Kept name", done: "Done" } }, decisions: [], workers: [] }] } });
    assert.match(archived.m.card("A").text, /Kept name/);
    assert.match((await open(PLAN, { state: { closed: true } })).m.head, ko ? /^이 허브는 닫혔습니다/ : /^This hub is closed/);
    assert.equal(map((await open([])).html()).all, "", "no lane, no diagram");
  });

  t("the short name stands on the card, and without it the title, cut at a word, both as text and never as HTML", async () => {
    const long = `<b>Bold</b> & ${ko ? "작업이 끝나면 그 자리에 무엇이 시작되는지 바로 보여 주는 화면을 만듭니다" : "show on the page what starts in that place once the work before it is finished"}`;
    const { m, at } = await open([lane("One", item("A", "active", { title: long, short: "<i>Name</i>" }), item("B", "todo", { title: long, short: undefined }), item("C", "todo", { title: long, short: " " }))]);
    for (const x of [m, at(37), at(20)]) {
      assert.match(x.card("A").body, /&lt;i&gt;Name&lt;\/i&gt;/); assert.doesNotMatch(x.all, /<b>Bold|<i>Name/);
      assert.ok(x.card("A").title.includes("&lt;b&gt;Bold&lt;/b&gt;"), "the whole title under the pointer");
      for (const id of ["B", "C"]) {
        const drawn = x.card(id).body.match(/<span class="fm-n">([^<]*)<\/span>/)[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
        assert.ok(drawn.endsWith("…") && drawn.length < long.length, drawn); assert.ok(long.startsWith(drawn.slice(0, -1) + " "), `cut at a word: ${drawn}`);
      }
    }
  });

  t("a press leads to the card, also where its lane is summarized, and each card says its name, its state and what it waits for", async () => {
    const { m, press, run, ctx } = await open();
    for (const c of m.cards) assert.deepEqual([c.tag, c.href], ["a", `#i-${c.id}`]);
    assert.match(m.card("G").text, ko ? /^G Short G, 대기, 먼저 끝나야 하는 작업: F, E$/ : /^G Short G, Waiting, after F, E$/);
    assert.match(m.card("M").text, ko ? /병합됨/ : /Merged/);
    assert.deepEqual([...m.all.matchAll(/<i class="fm-l[^>]*>/g)].filter(x => !x[0].includes('aria-hidden="true"')), [], "a screen reader hears no line");
    ctx.history = { replaceState() {} }; run('SUM["Three"] = true; render()');
    const link = { getAttribute: () => "#i-G" };
    assert.deepEqual(press({ 'a[href^="#i-"]': link, 'a[href^="#"]': link }), ["prevented"]);
    assert.equal(run('SUM["Three"]'), false, "the lane unfolds");
    const odd = (await open([lane("One", item("A b", "active"))])).m.card("A b");
    assert.deepEqual([odd.tag, odd.href], ["div", undefined], "an id the page gives no card");
  });

  t("in columns: at most five after now, and what lies deeper as a list", async () => {
    const chain = [lane("One", item("M", "merged"), item("A", "active"), ...Array.from({ length: 8 }, (_, k) => item(`B${k}`))), lane("Two", item("F", "active"), item("G", "todo", { after: ["B6"] }))], { m, at } = await open(chain);
    assert.deepEqual([m.lists, m.names.length, m.names.at(-1)], [[["B4", "B5", "B6", "B7", "G"]], 7, ko ? "그 뒤 5" : "Later 5"]);
    assert.deepEqual([m.card("B4").waits, m.card("B5").waits, m.card("G").waits], [["B3"], [], ["F", "B6"]], "in words where it is not the line over it");
    const small = at(58.75); assert.deepEqual([small.names.length, small.lists[0].length], [6, 6], "fewer columns in less room");
    assert.deepEqual(at(37).lists, [], "a narrow one shows every stage");
  });

  t("no line runs through a card, in each width", async () => {
    for (const lanes of [PLAN, many(40), many(27, 3)]) { const { at } = await open(lanes); for (const room of ROOMS) { const m = at(room); assert.ok(m.cards.length && m.lines.length, `${room}: cards and lines to hold against each other`); holds(m, room, `room ${room}`); } }
  });

  t("a chain stays on its row with the longest tail, and what holds up the most is named though another chain is longer", async () => {
    const { m } = await open([lane("One", item("A", "active")), lane("Short", item("S", "todo", { after: ["A"] })), lane("Long", item("L1", "todo", { after: ["A"] }), item("L2"))]), row = id => m.card(id).style.match(/grid-area:(\d+)/)[1];
    assert.deepEqual([row("L1") === row("A"), row("L2") === row("A"), row("S") === row("A")], [true, true, false]);
    const fan = await open([lane("Long", item("Y", "active"), item("Y1"), item("Y2")), lane("Fan", item("X", "active")), ...[1, 2, 3, 4].map(k => lane(`F${k}`, item(`X${k}`, "todo", { after: ["X"] })))]);
    assert.deepEqual(fan.m.lines.filter(l => l.main).map(l => l.edge).sort(), ["Y1>Y2", "Y>Y1"]);
    assert.match(fan.m.head, ko ? /X가 끝나야 4건이 이어집니다/ : /4 items follow once X is done/);
  });

  t("an id is text and never HTML: on its card, in the words, in the head and in the sentence on what is left out", async () => {
    const { m, at } = await open([lane("One", item("<u>A</u>", "active"), ...Array.from({ length: 9 }, (_, k) => item(k === 6 ? "<u>6</u>" : `B${k}`))), lane("Two", item("G", "todo", { after: ["<u>6</u>", "<u>gone</u>"] }))]);
    assert.ok(m.card("G").waits.includes("&lt;u&gt;6&lt;/u&gt;"), "in words"); assert.match(m.head, /&lt;u&gt;A&lt;\/u&gt;/); assert.match(m.head, /G → &lt;u&gt;gone&lt;\/u&gt;/);
    for (const x of [m, at(37), at(20)]) assert.doesNotMatch(x.all, /<u>/);
  });

  t("the form follows the room the diagram has: columns from 940 px, rows below it, and with the browser's text at 200% from twice as much", async () => {
    const r = await sized(940); r.run("render()"); assert.equal(r.form(), "wide");
    r.px = 939; r.run("render()"); assert.equal(r.form(), "tall");
    r.ctx.getComputedStyle = () => ({ fontSize: "32px", getPropertyValue: () => "" }); r.px = 1879; r.run("render()"); assert.equal(r.form(), "tall");
    r.px = 1880; r.run("render()"); assert.equal(r.form(), "wide");
  });

  t("where a line holds some twenty letters the head stands under the button and not beside it, and the id of a merged item is never broken", async () => {
    const rules = [...read(root + DASHBOARD).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(s => cssRules(s[1]));
    assert.ok(rules.some(r => r.at.join() === "@media (max-width: 22em)" && r.selector === ".fm-h" && /clear: both;/.test(r.body)), "the button floats, and would leave the head the width of a few letters");
    assert.ok(rules.some(r => !r.at.length && r.selector === ".tall .fm-o .fm-t" && /flex: none;/.test(r.body)));
  });

  t("one that was drawn while its section was folded is drawn for its room once the section unfolds", async () => {
    for (const way of ["the page measures again", "its size changes"]) {
      const r = await sized(0); r.run("render()"); assert.deepEqual([r.form(), r.inner.length], ["wide", 0], "nothing to measure yet");
      r.px = 320; if (way === "its size changes") { assert.ok(r.watched().length, "watched though it has no size yet"); const { fn } = r.watched().at(-1); fn([{ target: r.box }]); } else r.run("fitIds()");
      assert.deepEqual([r.form(), r.inner.length], ["tall", 1], way);
    }
  });

  t("the focus stays on its card when the room changes and the other form is drawn", async () => {
    const r = await sized(1200), got = []; r.run("render()"); r.ctx.document.activeElement = { dataset: { k: "B" } };
    r.box.contains = e => e === r.ctx.document.activeElement; r.box.querySelectorAll = q => q === "[data-k]" ? map(r.html()).cards.map(c => ({ dataset: { k: c.id }, focus: () => got.push(c.id) })) : [];
    r.px = 320; r.watched().at(-1).fn([{ target: r.box }]);
    assert.deepEqual([r.form(), got], ["tall", ["B"]]);
  });

  t("at a glance it is measured once its section has its column, and a change is drawn once", async () => {
    const r = await sized(544); r.onPage = () => { r.px = 544; }; r.ctx.WIDEN = () => { r.px = 724; };
    r.run("{ const was = columns; columns = () => { was(); WIDEN(); }; } render()"); assert.equal(r.run("MAP.room"), 45.25);
    r.inner.length = 0; r.run("render()"); assert.deepEqual([r.inner.length, r.run("MAP.room")], [0, 45.25], "nothing is put in place of the cards that are about to move");
  });

  t("a reading after the first one in a room of another size draws nothing anew", async () => {
    const r = await sized(320); r.run("render()"); assert.deepEqual([r.page, r.inner.length, r.form()], [1, 1, "tall"]);
    await r.tick(); await r.tick(); assert.deepEqual([r.page, r.inner.length], [1, 1]);
  });

  t("a card has a name of its own for the keyboard's focus, which a redraw gives back to the same one", async () => {
    const { ctx, run } = await open(), link = (cls, k) => ({ dataset: k ? { k } : {}, matches: q => q.split(", ").some(x => x === "a[href]" || x === "." + cls), closest: q => q === "section" ? { id: "flow" } : null, getAttribute: () => "#i-S4", textContent: "S4" }), spot = e => { ctx.E = e; return run("spotOf(E)"); };
    assert.notEqual(spot(link("fm-i", "S4")), spot(link("sr-t")), "not that of the row of a summarized lane, which leads to the same card");
    assert.equal(spot(link("fm-i", "S4")), spot(link("fm-i", "S4"))); assert.notEqual(spot(link("fm-i", "S4")), spot(link("fm-i", "S5")));
  });

  t("a reading without a change draws nothing anew, and a change draws it again", async () => {
    const p = await open(), sets = []; let html = p.html();
    Object.defineProperty(p.app, "innerHTML", { get: () => html, set: v => { html = v; sets.push(v); } });
    p.run("globalThis.made = 0; { const plan = mapPlan, html = mapHtml; mapPlan = (...a) => { made++; return plan(...a); }; mapHtml = (...a) => { made += 10; return html(...a); }; }");
    await p.tick(); await p.tick();
    assert.deepEqual([sets.length, p.run("made")], [0, 0]);
    p.run("render()");
    assert.deepEqual([sets.length, p.run("made")], [1, 0], "drawn for another reason, neither the plan nor its picture is worked out again");
    const next = structuredClone(PLAN); Object.assign(next[0].items[1], { status: "merged", phases: 8, pr: 9 }); next[0].items[2].status = "active";
    p.set({ state: { lang, lanes: next, workers: workers("B", "H") }, live: { workers: working("B", "H") } });
    await p.tick();
    assert.deepEqual([sets.length, p.run("made")], [2, 11]);
    assert.ok(p.map().card("A").cls.includes("is-done") && p.map().card("B").cls.includes("is-now"));
    const named = structuredClone(next); named[0].items[3].short = "Another name";
    p.set({ state: { lang, lanes: named, workers: workers("B", "H") } }); await p.tick();
    assert.equal(sets.length, 3, "a new short name alone, which stands nowhere else on the page"); assert.match(p.map().card("C").text, /Another name/);
  });

  t("an item whose state changed moves once to its new place and is marked once, and nothing moves for less motion or another redraw", async () => {
    const run = async ({ motion = "high", calm = false } = {}) => {
      const p = await open(PLAN, { calm }), moves = [], marks = [];
      p.ctx.document.documentElement.dataset = { motion };
      // Each card at a place of its own by its order, and each line, read from what the page drew.
      const made = new Map(), all = q => {
        const html = p.html(); if (made.get(q)?.html === html) return made.get(q).els;
        const els = q === ".fm-b [data-k]" ? map(html).cards.map((c, k) => ({ dataset: { k: c.id }, className: c.cls.join(" "), classList: { add: x => marks.push(`${c.id} ${x}`) }, getBoundingClientRect: () => ({ x: 0, y: k * 50, width: 10 }), animate: (f, o) => moves.push([c.id, JSON.stringify(f[0]), o.duration]) }))
          : q === ".fm-b [data-l]" ? map(html).lines.map(l => ({ dataset: { l: l.edge }, animate: (f, o) => moves.push([l.edge, JSON.stringify(f[0]), o.duration]) })) : [];
        made.set(q, { html, els }); return els;
      };
      p.app.querySelectorAll = all; p.app.querySelector = q => q === ".fm-b" ? { getBoundingClientRect: () => ({ x: 0, y: 0 }) } : null;
      p.run("booted = true; render()");
      assert.deepEqual([moves, marks], [[], []], "drawn again with nothing changed");
      const next = structuredClone(PLAN); Object.assign(next[0].items[1], { status: "merged", phases: 8, pr: 9 }); next[0].items[2].status = "active"; next[3].items.push(item("I"));
      p.set({ state: { lang, lanes: next, workers: workers("B", "H") }, live: { workers: working("B", "H") } });
      await p.tick(); const first = [[...moves], [...marks]];
      p.run("render()"); await p.tick();
      assert.deepEqual([moves, marks], first, "once");
      return { moves, marks };
    };
    const { moves, marks } = await run();
    assert.deepEqual(marks.sort(), ["A chg", "B chg"]);
    assert.deepEqual(moves.filter(([id]) => id.includes(">")), [["H>I", '{"opacity":0}', 900]], "the one new line comes in");
    const cards = moves.filter(([id]) => !id.includes(">")); assert.ok(cards.length && cards.every(([, f, ms]) => /^\{"transform":"translate\(/.test(f) && ms === 600), JSON.stringify(moves));
    assert.equal(new Set(moves.map(x => x[0])).size, moves.length);
    for (const o of [{ motion: "off" }, { motion: "mid" }, { calm: true }]) assert.deepEqual(await run(o), { moves: [], marks: [] }, JSON.stringify(o));
  });
}
