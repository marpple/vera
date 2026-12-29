// dashboard.html renders its own labels in the language state.js names (lang: "ko" | "en", Korean by default).
// The page script runs in node:vm with a minimal document stub; no browser, no files written.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const vm = require("node:vm");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { ROLLUPS, livePrs, fakeGh } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const REL = "skills/hub/templates/dashboard.html";
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
const NOW = Date.parse("2026-11-13T12:00:00Z");
const ago = min => new Date(NOW - min * 60000).toISOString();

const current = () => fs.readFileSync(path.join(ROOT, REL), "utf8");
const scriptOf = html => html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Runs the page script. states: what state.js assigns on each tick (undefined = file missing).
// reads: in place of states and live, what each tick finds: { state, live, archive }, a missing key a file that does not load.
// fetch: what the page's fetch does; no server answers without it. The result's click(target) fires the page's click handlers.
async function render(html, { reads, states = reads.map(r => r.state), live, ticks = states.length, fetch = async () => { throw new TypeError("Failed to fetch"); } }) {
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] }, on = [];
  let tickFn = null, n = 0;
  const ctx = { console, queueMicrotask, setInterval: fn => { tickFn = fn; }, addEventListener() {}, fetch };
  ctx.window = ctx;
  ctx.document = {
    title: "", documentElement: { lang: "ko" }, getElementById: () => app, createElement: () => ({ remove() {} }), addEventListener: (type, fn) => { if (type === "click") on.push(fn); },
    head: { appendChild(el) {
      const file = el.src.split("?")[0];
      // No archive.js: these hubs never ran scripts/archive.cjs (tests/archive.test.cjs draws one that did).
      const v = file === "state.js" ? states[Math.min(n++, states.length - 1)] : reads ? reads[n - 1][file.slice(0, -3)] : file === "live.js" ? live : undefined;
      const g = file === "state.js" ? "HUB_STATE" : file === "live.js" ? "HUB_LIVE" : "HUB_ARCHIVE";
      queueMicrotask(() => { if (v === undefined) return el.onerror(); ctx[g] = structuredClone(v); el.onload(); });
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(`Date.now = () => ${NOW}; Math.random = () => 0;`, ctx); // 0: the first wording of the empty ticket
  vm.runInContext(scriptOf(html) + "\n;globalThis.__L10N = typeof L10N === 'undefined' ? undefined : L10N;", ctx);
  const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  for (let k = 1; k < ticks; k++) { tickFn(); await settle(); }
  return { html: app.innerHTML, title: ctx.document.title, lang: ctx.document.documentElement.lang, table: ctx.__L10N, click: target => on.forEach(fn => fn({ target })), settle };
}

// Sample hub data is ASCII, so any Hangul in an English render came from the template.
const item = (id, status, more = {}) => ({ id, title: `Title ${id}`, status, phases: 2, base: "feat/x", ...more });
const SAMPLE = {
  title: "Notify", owner: "Dev", updatedAt: "2026-11-13 11:50", baseSha: "a1b2c3d", workerCap: 2, flowSummary: "base then ui",
  ask: "Approve A6 first.", needs: [{ text: "Put the secret in A2's terminal." }, "Log in to the staging DB."],
  summary: ["One fact."], refs: [{ label: "Rules", href: "https://example.com/rules" }],
  workers: [{ lane: "base", item: "A2", worktree: "wt-a2", state: "coding", tone: "active" },
    { lane: "base", item: "A6", worktree: "wt-a6", state: "waiting", tone: "support" },
    { lane: "base", item: "A7", worktree: "wt-a7", state: "gone", tone: "done" }],
  lanes: [
    { name: "other", countsAsPr: false, items: [item("X1", "blocked", { ext: "their PR is red" })] },
    { name: "base", countsAsPr: true, items: [
      item("A1", "todo", { phases: 0 }), item("A2", "active", { done: "Did a thing.", risk: ["migration"], waiting: "Q1 answer" }),
      item("A3", "review", { reviewPending: false, walkthrough: "A3-w1" }), item("A4", "walk", { walkthrough: "A4-w1", phases: 4 }),
      item("A5", "pr", { pr: 5, prUrl: "https://github.com/o/r/pull/5", phases: 6 }),
      item("A6", "ready", { base: "main", pr: 6, prUrl: "https://github.com/o/r/pull/6", phases: 7, walkthrough: "A6-w2", walkApproved: "A6-w1" }),
      item("A7", "merged", { pr: 7, phases: 8, mergeSha: "abcdef1234" }), item("A8", "blocked", { ext: "needs a key" }),
      item("A9", "active", { walkPending: true, after: ["A1"] }), item("A10", "active", { reviewPending: true }),
      item("A11", "active"), item("A12", "review"), item("A13", "pr", { pr: 8 })
    ] }
  ],
  decisions: [{ id: "Q1", status: "open", text: "Default off?", options: ["off", "on"], recommend: "off", items: ["A2"] },
    { id: "Q2", status: "watching", text: "Checking." }, { id: "Q3", status: "answered", text: "Who merges?", answer: "hub" }],
  log: ["11:50 started"]
};
const LIVE = {
  at: ago(200), errors: ["gh failed"], discovered: { A1: { path: "/w/wt-a1" } },
  workers: {
    A1: { state: "idle", at: ago(1) }, A2: { state: "idle", at: ago(10), tool: "Bash: ls", say: "Looking." },
    A3: { state: "working", at: ago(45) }, A4: { state: "working", at: ago(2), wait: { source: "hook", since: NOW - 7 * 60000 }, tool: "Bash: rm x" },
    A5: { state: "working", at: ago(3), wait: "Allow push?" }, A6: { state: "idle", at: ago(0.5), wait: { source: "hook" } },
    A11: { state: "idle", at: ago(70) }, A12: { state: "working", at: ago(35) }
  },
  prs: { A5: { pr: 5, ci: "pending", pass: 1, fail: 0, pending: 2 }, A6: { pr: 6, ci: "pass" }, A13: { pr: 8, ci: "fail", fail: 2 } },
  hub: { count: 3, more: true, oldestAt: ago(20), items: { A9: { phase: "verified" }, A10: { last: { type: "worker_done" } }, A3: { last: { type: "escalation" } } },
    notes: { A2: { text: "Newer summary.", fresh: true } } }
};
const withLang = (s, lang) => lang === undefined ? s : { ...s, lang };
const VARIANTS = {
  full: { states: [SAMPLE], live: LIVE },
  closed: { states: [{ ...SAMPLE, closed: true, decisions: [] }], live: LIVE },
  calm: { states: [{ ...SAMPLE, ask: "", needs: [], decisions: [], lanes: [{ name: "b", countsAsPr: true, items: [item("C1", "todo")] }] }], live: { at: ago(0.2) } },
  allMerged: { states: [{ ...SAMPLE, ask: "", needs: [], decisions: [], lanes: [{ name: "b", countsAsPr: true, items: [item("M1", "merged", { pr: 1 })] }] }], live: undefined },
  broken: { states: [SAMPLE, null], live: { ...LIVE, at: ago(1) } }
};
const renderVariant = (html, v, lang) => render(html, { ...v, states: v.states.map(s => s && withLang(s, lang)) });
const visible = r => r.html + "\n" + r.title;

test("C5 English render has no Hangul in any variant", async () => {
  for (const [name, v] of Object.entries(VARIANTS)) {
    const r = await renderVariant(current(), v, "en");
    const hit = visible(r).match(new RegExp(`.{0,40}${HANGUL.source}.{0,40}`));
    assert.ok(!hit, `${name}: Korean in English render: ${hit && hit[0]}`);
    assert.strictEqual(r.lang, "en", `${name}: <html lang>`);
  }
});

// The sample's sync is stale (200 min), which holds back what the page works out from a worker's age: these need a live sync.
const FRESH = { ...VARIANTS.full, live: { ...LIVE, at: ago(1) } };
test("every label with a count or an age renders in the sample", async () => {
  const en = visible(await renderVariant(current(), FRESH, "en"));
  for (const s of ["CI failed: 2", "Same step for 35 min", "Worker stopped 70 min", "1 h 10 min ago"]) assert.ok(en.includes(s), s);
  const ko = visible(await renderVariant(current(), FRESH, undefined));
  for (const s of ["CI 실패 2건", "같은 단계 35분째", "작업자 멈춤 70분", "1시간 10분 전"]) assert.ok(ko.includes(s), s);
});

test("C5 the static <title> shown before the first render has no Korean", () => {
  const title = current().match(/<title>([^<]*)<\/title>/)[1];
  assert.ok(!HANGUL.test(title), `static title: ${title}`);
});

// The Korean render of every variant, frozen from the template at BASE_SHA ("as today"). To change it on purpose:
//   KO_FIXTURE_FROM=<git ref> node --test tests/dashboard-lang.test.cjs   (renders that ref's template and rewrites the file)
const FIXTURE = path.join(__dirname, "fixtures", "dashboard-ko.json");
test("P7 Korean render (lang absent or ko) equals the frozen render of the base template", async () => {
  if (process.env.KO_FIXTURE_FROM) {
    const base = execFileSync("git", ["show", `${process.env.KO_FIXTURE_FROM}:${REL}`], { cwd: ROOT, encoding: "utf8" });
    const out = {};
    for (const [name, v] of Object.entries(VARIANTS)) out[name] = visible(await renderVariant(base, v, undefined));
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, JSON.stringify(out, null, 1) + "\n");
  }
  assert.ok(fs.existsSync(FIXTURE), `missing ${FIXTURE}`);
  const frozen = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  assert.deepStrictEqual(Object.keys(frozen).sort(), Object.keys(VARIANTS).sort());
  for (const [name, v] of Object.entries(VARIANTS)) {
    const before = frozen[name];
    assert.strictEqual(visible(await renderVariant(current(), v, undefined)), before, `${name}: lang absent`);
    const ko = await renderVariant(current(), v, "ko");
    assert.strictEqual(visible(ko), before, `${name}: lang ko`);
    assert.strictEqual(ko.lang, "ko");
  }
});

test("Q2 an unknown lang renders in Korean", async () => {
  const ko = await renderVariant(current(), VARIANTS.full, "ko");
  const fr = await renderVariant(current(), VARIANTS.full, "fr");
  assert.strictEqual(visible(fr), visible(ko));
  assert.strictEqual(fr.lang, "ko");
});

test("N2 the ko and en tables have the same keys", async () => {
  const { table } = await renderVariant(current(), VARIANTS.full, "en");
  assert.ok(table && table.ko && table.en, "L10N = { ko, en } exists");
  const keys = o => Object.keys(o).sort();
  assert.deepStrictEqual(keys(table.en), keys(table.ko));
  for (const k of keys(table.ko)) {
    assert.strictEqual(typeof table.en[k], typeof table.ko[k], `type of ${k}`);
    if (typeof table.ko[k] === "object") assert.deepStrictEqual(keys(table.en[k]), keys(table.ko[k]), `keys of ${k}`);
  }
});

// A part of the page may keep its words in a table of its own ({ ko, en }), or add them to L10N.ko: a string, a table of
// strings, or a function that puts a number or a name into its words (todo-bulk, card-talk), which holds no semicolon.
test("C5 the page script has no Korean literal outside the ko tables", () => {
  const src = scriptOf(current()), tables = /\bko: \{[\s\S]*?\ben: \{|Object\.assign\(L10N\.ko, \{[\s\S]*?\n\}\);|L10N\.ko\.\w+ = (?:"[^"]*"|\{[^}]*\}|(?:\w+|\([\w, ]*\)) => [^;]*);/g;
  assert.ok(src.match(tables).some(x => x.includes("docTitle")), "ko table precedes en table");
  const rest = src.replace(tables, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/ .*$/gm, "");
  const hit = rest.match(new RegExp(`.{0,40}${HANGUL.source}.{0,40}`));
  assert.ok(!hit, `Korean literal outside the table: ${hit && hit[0]}`);
});

// P8 / C11: the to-do list follows state.js `autonomy` ("low" | "medium" | "high"; absent or unknown = "low").
const AUTO = {
  title: "Auto", owner: "Dev", updatedAt: "2026-11-13 11:50", baseSha: "a1b2c3d", workerCap: 2, ask: "", summary: ["One fact."],
  needs: ["Log in to the staging DB."], refs: [], log: [],
  workers: [{ lane: "b", item: "P1", worktree: "wt-p1", state: "coding", tone: "active" }],
  lanes: [{ name: "b", countsAsPr: true, items: [
    item("P1", "active"), item("W1", "walk", { walkthrough: "W1-w1", phases: 4 }),
    item("R1", "ready", { base: "main", pr: 9, prUrl: "https://github.com/o/r/pull/9", phases: 7, walkthrough: "R1-w1" }),
    item("B1", "blocked", { ext: "needs a key" }),
    // Guards: never merge to-dos at any level (stacked, walkthrough or review missing); shown exactly as at low.
    item("R2", "ready", { pr: 10, phases: 7 }), item("R3", "ready", { base: "main", pr: 11, phases: 7, walkPending: true }),
    item("R4", "ready", { base: "main", pr: 12, phases: 7, reviewPending: true })] },
    { name: "other", countsAsPr: false, items: [item("X1", "blocked", { ext: "their PR is red" })] }],
  decisions: [{ id: "Q1", status: "open", text: "Default off?", options: ["off", "on"], recommend: "off" },
    { id: "H1", status: "answered", by: "hub", text: "Label wording?", answer: "short" },
    { id: "D1", status: "answered", text: "Who merges?", answer: "dev" },
    { id: "Q2", status: "watching", text: "Checking it." }]
};
const AUTO_LIVE = { at: ago(0.2), workers: { P1: { state: "working", at: ago(1), wait: "Allow push?" } } };
const LEVELS = ["low", "medium", "high"];
const renderAuto = (autonomy, lang, s = AUTO) =>
  render(current(), { states: [{ ...s, lang, ...(autonomy === undefined ? {} : { autonomy }) }], live: AUTO_LIVE });
// The page's words where it says a state with a sign (stIcon): a named sign reads as its name, and one beside its words as nothing.
const words = html => html.replace(/<svg class="si [^"]*" viewBox="0 0 256 256" (?:role="img"><title>([^<]*)<\/title>|aria-hidden="true">).*?<\/svg>/g, (_, name = "") => name);
// Each to-do row as "<kind> <item id or ->".
const todoRows = html => [...((words(html).match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").matchAll(/<li(?: class="tn-[a-z]+")?><span class="stub"><b>[^<]*<\/b><small>([^<]*)<\/small>(?:<span class="links">.*?<\/span>)?<\/span><div class="request-body"><div class="q">([\s\S]*?)<\/div>/g)]
  .map(m => `${m[1]} ${(m[2].match(/#i-([\w-]+)/) || [])[1] || "-"}`);
// A card's kind and the label in its badge.
const card = (html, id) => { const m = words(html).match(new RegExp(`<div class="node k-(\\w+)" id="i-${id}"><div class="st"><span class="sk">([^<]*)</span>`)); return m && m.slice(1); };
const stageCls = (html, label) => (words(html).match(new RegExp(`<div class="stage t-\\w+ ?([^"]*)" role="listitem"[^>]*><i class="stn" aria-hidden="true"></i><b class="n">\\d+</b><div class="what"><span class="lbl">${label}<`)) || [])[1];

test("C11 the to-do list holds exactly what each level leaves to the developer", async () => {
  for (const lang of ["ko", "en"]) {
    const t = (await renderAuto("low", lang)).table[lang];
    const want = {
      low: [`${t.kWait} P1`, `${t.kNeed} -`, `${t.kDec} -`, `${t.kWalk} W1`, `${t.kMerge} R1`, `${t.kBlocked} B1`, `${t.kBlocked} X1`],
      medium: [`${t.kWait} P1`, `${t.kNeed} -`, `${t.kDec} -`, `${t.kMerge} R1`, `${t.kBlocked} B1`, `${t.kBlocked} X1`],
      high: [`${t.kWait} P1`, `${t.kNeed} -`, `${t.kDec} -`, `${t.kBlocked} B1`, `${t.kBlocked} X1`]
    };
    for (const level of LEVELS) {
      const r = await renderAuto(level, lang);
      assert.deepStrictEqual(todoRows(r.html), want[level], `${lang} ${level}: rows`);
      assert.ok(r.html.includes(`aria-label="${t.askHead("Dev")} · ${want[level].length}"`), `${lang} ${level}: the section's count`);
      if (lang === "en") assert.ok(!HANGUL.test(visible(r)), `${level}: Korean in English render`);
    }
  }
});

test("a merge the developer approved leaves the to-do list while the hub merges it, until the reviewed lines change", async () => {
  const diff = "a".repeat(40);
  const at = async (lang, x) => renderAuto("low", lang, { ...AUTO, lanes: [{ name: "b", countsAsPr: true, items: [item("R1", "ready", { base: "main", pr: 9, phases: 7, reviewedDiff: diff, ...x })] }] });
  for (const lang of ["ko", "en"]) {
    const given = await at(lang, { mergeApproved: diff }), t = given.table[lang];
    assert.ok(!todoRows(given.html).includes(`${t.kMerge} R1`), `${lang}: approved, so no to-do`);
    assert.deepStrictEqual(card(given.html, "R1"), ["work", t.badge.hub]);
    assert.ok(!/\byou\b/.test(stageCls(given.html, t.stage.ready)), `${lang}: its stage does not ask either`);
    for (const x of [{}, { mergeApproved: "" }, { mergeApproved: "b".repeat(40) }, { mergeApproved: undefined, reviewedDiff: undefined }])
      assert.ok(todoRows((await at(lang, x)).html).includes(`${t.kMerge} R1`), `${lang}: ${JSON.stringify(x)}`);
  }
});

// Only the developer lifts a hold, so the item stays on their list with their own words, at the levels that carry it on by themselves too.
test("an item on hold says so in place of its next step, at every level", async () => {
  const diff = "a".repeat(40), hold = "until <Friday>";
  for (const lang of ["ko", "en"]) for (const level of ["very-low", "low", "medium", "high"]) for (const [status, kind] of [["ready", "kMerge"], ["walk", "kWalk"]]) {
    const at = (x) => renderAuto(level, lang, { ...AUTO, needs: [], decisions: [], lanes: [{ name: "b", countsAsPr: true, items: [item("R1", status, { base: "main", pr: 9, phases: 7, reviewedDiff: diff, mergeApproved: diff, ...x })] }] });
    const r = await at({ hold }), t = r.table[lang], held = t.heldHow("until &lt;Friday&gt;");
    assert.deepStrictEqual(todoRows(r.html).filter(x => x.endsWith(" R1")), [`${t[kind]} R1`], `${lang} ${level} ${status}`);
    assert.strictEqual(card(r.html, "R1")[1], t.badge.hold, `${lang} ${level} ${status}`);
    assert.ok(r.html.includes(held), `${lang} ${level} ${status}: their words`);
    assert.ok(!(await at({})).html.includes(t.onHold), `${lang} ${level} ${status}: no hold`);
  }
});

test("a hold on an item that is not on the to-do list stands on its card, and a blocked item stays blocked", async () => {
  for (const lang of ["ko", "en"]) {
    const at = (status, x) => renderAuto("low", lang, { ...AUTO, needs: [], decisions: [], lanes: [{ name: "b", countsAsPr: true, items: [item("R1", status, { base: "main", pr: 9, phases: 5, ...x })] }] });
    for (const status of ["active", "review", "pr"]) {
      const r = await at(status, { hold: "Wait until Friday." }), t = r.table[lang];
      assert.strictEqual(card(r.html, "R1")[1], t.badge.hold, `${lang} ${status}`);
      assert.strictEqual(r.html.split(t.heldHow("Wait until Friday")).length - 1, 1, `${lang} ${status}: their words once, with one full stop`);
    }
    for (const status of ["walk", "ready"]) {
      const r = await at(status, { hold: "Wait until Friday." });
      assert.strictEqual(r.html.split(r.table[lang].heldHow("Wait until Friday")).length - 1, 1, `${lang} ${status}: on the to-do row alone`);
    }
    const r = await at("blocked", { hold: "Wait until Friday.", ext: "Needs a key." }), t = r.table[lang];
    assert.strictEqual(card(r.html, "R1")[1], t.badge.blocked, lang);
    assert.deepStrictEqual(todoRows(r.html).filter(x => x.endsWith(" R1")), [`${t.kBlocked} R1`], lang);
  }
});

// very-low changes what workers do before a commit, not which to-dos the page lists: the wait is an open decision.
test("very-low draws as low, with its level named in the header and the code review wait as a decision", async () => {
  for (const lang of ["ko", "en"]) {
    const low = await renderAuto("low", lang), t = low.table[lang];
    const s = { ...AUTO, decisions: [...AUTO.decisions, { id: "CODE-P1", status: "open", text: "P1: adds the tag filter.", options: ["Approve", "Ask for changes"], items: ["P1"] }] };
    const very = await renderAuto("very-low", lang, s);
    assert.ok(very.html.includes(`<b>${t.levelName["very-low"]}</b>`) && very.html.includes(`<span title="${t.levelTip["very-low"]}">`), `${lang}: no level in the header`);
    assert.ok(!low.html.includes(t.levelTip["very-low"]));
    assert.deepStrictEqual(todoRows(very.html), [`${t.kWait} P1`, `${t.kNeed} -`, `${t.kDec} -`, `${t.kDec} -`, `${t.kWalk} W1`, `${t.kMerge} R1`, `${t.kBlocked} B1`, `${t.kBlocked} X1`]);
    assert.deepStrictEqual(todoRows((await renderAuto("very-low", lang)).html), todoRows(low.html));
    assert.match(words(very.html), /<b>CODE-P1<\/b><small>[^<]*<\/small><\/span><div class="request-body"><div class="q"><span class="ask-q">P1: adds the tag filter\.</);
  }
});

test("P8 absent, low, and unknown autonomy render the same", async () => {
  for (const lang of ["ko", "en"]) {
    const base = visible(await renderAuto(undefined, lang));
    for (const a of ["low", "max", 3]) assert.strictEqual(visible(await renderAuto(a, lang)), base, `${lang} autonomy ${a}`);
    for (const [name, v] of Object.entries(VARIANTS))
      assert.strictEqual(visible(await renderVariant(current(), { ...v, states: v.states.map(s => s && { ...s, autonomy: "low" }) }, lang)),
        visible(await renderVariant(current(), v, lang)), `${lang} ${name}`);
  }
});

test("C11 a card the hub carries on does not ask the developer to act", async () => {
  for (const lang of ["ko", "en"]) {
    const low = (await renderAuto("low", lang)), t = low.table[lang];
    assert.ok(t.badge.hub, "the badge's label exists");
    assert.deepStrictEqual(card(low.html, "W1"), ["you", t.badge.walk]);
    assert.deepStrictEqual(card(low.html, "R1"), ["you", t.badge.merge]);
    // With a walkthrough or a review still missing the developer has nothing to do yet.
    assert.deepStrictEqual(card(low.html, "R3"), ["soon", t.badge.reread]);
    assert.deepStrictEqual(card(low.html, "R4"), ["soon", t.badge.rereview]);
    assert.deepStrictEqual(card(low.html, "X1"), ["stop", t.badge.blocked]);
    assert.strictEqual(stageCls(low.html, t.stage.walk), "you");
    const med = (await renderAuto("medium", lang)).html, high = (await renderAuto("high", lang)).html;
    assert.deepStrictEqual(card(med, "W1"), ["work", t.badge.hub], `${lang} medium walk`);
    assert.deepStrictEqual(card(med, "R1"), ["you", t.badge.merge], `${lang} medium ready`);
    assert.strictEqual(stageCls(med, t.stage.walk), "", `${lang} medium stage`);
    assert.deepStrictEqual(card(high, "W1"), ["work", t.badge.hub], `${lang} high walk`);
    assert.deepStrictEqual(card(high, "R1"), ["work", t.badge.hub], `${lang} high ready`);
    assert.strictEqual(stageCls(high, t.stage.ready), "", `${lang} high ready stage`);
    for (const id of ["R2", "R3", "R4", "X1"]) for (const html of [med, high]) assert.deepStrictEqual(card(html, id), card(low.html, id), `${lang} ${id} as at low`);
  }
});

test("C11 the header names the level, and says what it means above low", async () => {
  for (const lang of ["ko", "en"]) {
    const t = (await renderAuto("low", lang)).table[lang];
    assert.ok(t.levelName && t.levelTip, "level labels exist");
    for (const level of LEVELS) {
      const facts = (await renderAuto(level, lang)).html.match(/<div class="facts">[\s\S]*?<span class="runs">([\s\S]*?)<\/div>/)[1].replace(/<svg[\s\S]*?<\/svg>/g, "");
      assert.ok(facts.startsWith(`<span title="${t.levelTip[level] || t.levelL}">${t.levelL} <b>${t.levelName[level]}</b></span>`), `${lang} ${level}: ${facts}`);
    }
  }
});

test("C11 decisions the hub took alone are listed under their own heading", async () => {
  for (const lang of ["ko", "en"]) {
    const t = (await renderAuto("low", lang)).table[lang];
    assert.ok(t.hubDecH && t.hubDecLine, "hub decision labels exist");
    for (const level of LEVELS) {
      const html = (await renderAuto(level, lang)).html;
      const h = html.indexOf(`<h3>${t.hubDecH}<i>1</i></h3>`), hub = html.indexOf('<div class="dq">Label wording?</div><div class="da">short</div>'), dev = html.indexOf("Who merges?");
      assert.ok(h > 0 && h < hub && hub < dev, `${lang} ${level}: heading, hub decision, then the developer's`);
      assert.strictEqual(html.split("Label wording?").length, 2, `${lang} ${level}: listed once`);
      const line = `<a href="#decided">${t.hubDecLine(1)}</a>`;
      assert.strictEqual(html.includes(line), level === "high", `${lang} ${level}: count line`);
      if (level === "high") assert.ok(html.includes('<section class="sec" id="decided"'), `${lang}: the line's target`);
    }
    const none = { ...AUTO, decisions: AUTO.decisions.filter(d => d.by !== "hub") };
    const html = (await renderAuto("high", lang, none)).html;
    assert.ok(!html.includes(t.hubDecH), `${lang}: heading without hub decisions`);
    assert.ok(!html.includes('href="#decided"'), `${lang}: count line without hub decisions`);
    // Under the developer's heading only what they answered; a watching row makes no claim about who decided.
    const full = (await renderAuto("high", lang)).html, mine = full.indexOf(`<h3>${t.yourDecH("Dev")}<i>1</i></h3>`);
    const mineList = full.slice(mine, full.indexOf("</ul>", mine));
    assert.ok(mine > 0 && mineList.includes("Who merges?") && !mineList.includes("Checking it."), `${lang}: developer heading holds only their answers`);
    assert.ok(full.includes("Checking it."), `${lang}: the watching row still renders`);
    const hubOnly = (await renderAuto("high", lang, { ...AUTO, decisions: AUTO.decisions.filter(d => d.by === "hub" || d.status === "open") })).html;
    assert.ok(!hubOnly.includes(t.yourDecH("Dev")) && !hubOnly.includes(t.decidedNone), `${lang}: nothing under an empty developer heading`);
  }
});

// HIGH-TOLD records that the developer was told what High allows (SKILL.md). It has the form of a decision the hub took alone, and is none.
test("the record that the developer was told what High allows is no decision on the page, in no list and no count", async () => {
  const told = { id: "HIGH-TOLD", status: "answered", by: "hub", text: "Told the developer what High allows", answer: "Workers run without a prompt" };
  const own = AUTO.decisions.find(d => d.id === "H1"), section = html => html.slice(html.indexOf('<section class="sec" id="decided"')).split("</section>")[0];
  for (const lang of ["ko", "en"]) for (const level of LEVELS) {
    const both = await renderAuto(level, lang, { ...AUTO, decisions: [told, own] }), t = both.table[lang], at = `${lang} ${level}`;
    assert.ok(section(both.html).includes(`<h3>${t.hubDecH}<i>1</i></h3>`) && section(both.html).includes(own.text), `${at}: the hub's one decision is listed, and counted as one`);
    assert.strictEqual(both.html.includes(`<a href="#decided">${t.hubDecLine(1)}</a>`), level === "high", `${at}: the foot counts one`);
    const alone = (await renderAuto(level, lang, { ...AUTO, decisions: [told] })).html;
    assert.ok(!alone.includes('href="#decided"') && !alone.includes(t.hubDecH), `${at}: no foot and no list for the record alone`);
    assert.ok(alone.includes(`<li>${t.decidedNone}</li>`), `${at}: nothing decided yet`);
    for (const html of [both.html, alone]) assert.ok(!html.includes(told.id) && !html.includes(told.text) && !html.includes(told.answer), `${at}: the record is in no list`);
  }
});

test("C11 the template state.js starts at low and shows a decision the hub took alone", () => {
  const src = fs.readFileSync(path.join(ROOT, "skills/hub/templates/state.js"), "utf8");
  const ctx = {}; ctx.window = ctx;
  vm.runInNewContext(src, ctx);
  assert.strictEqual(ctx.HUB_STATE.autonomy, "low");
  assert.match(src, /\/\/.*by: "hub", status: "answered"/, "a commented example decision with by: \"hub\"");
});

// C12: one bar in the header: checkpoints reached over 8 per PR of the lanes with countsAsPr, floored; merged counts 8.
const PROG = { ...AUTO, needs: [], decisions: [], workers: [] };
const renderProg = (items, lang = "ko") =>
  render(current(), { states: [{ ...PROG, lang, lanes: [{ name: "b", countsAsPr: true, items }, { name: "o", countsAsPr: false, items: [item("O1", "merged", { phases: 8 })] }] }], live: undefined });
const prog = html => {
  const m = html.match(/<div class="prog" role="progressbar" aria-valuenow="(\d+)" aria-valuemin="0" aria-valuemax="100" aria-label="([^"]*)" aria-valuetext="([^"]*)" title="([^"]*)">[\s\S]*?class="prog-done" style="width:([\d.]+)%"[\s\S]*?class="prog-move" style="width:([\d.]+)%"/), figs = html.match(/<div class="figs"><b class="pct" aria-hidden="true">([^<]*)<\/b><div><div class="bot [^>]*>.*?<\/div>([\s\S]*?)<\/div>/);
  assert.ok(m && figs, "the progressbar markup is on the page, and its figures");
  return { now: +m[1], label: m[2], valuetext: m[3], title: m[4], green: +m[5], clay: +m[6], text: `${figs[1]} ${figs[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()}` };
};
const merged = n => Array.from({ length: n }, (_, k) => item(`M${k}`, "merged", { phases: k % 2 ? 8 : 3 }));

test("C12 the bar is in the header and counts checkpoints of the owner's PRs", async () => {
  // 0 + 3 + 6 + merged (8, whatever phases says) = 17 of 32 = 53.1 %; the countsAsPr: false lane is ignored.
  const mixed = [item("A", "todo", { phases: 0 }), item("B", "active", { phases: 3 }), item("C", "pr", { phases: 6 }), item("D", "merged", { phases: 2 })];
  for (const lang of ["ko", "en"]) {
    const r = await renderProg(mixed, lang), t = r.table[lang], p = prog(r.html);
    assert.ok(r.html.indexOf('<div class="prog"') < r.html.indexOf("</header>"), `${lang}: in the header`);
    assert.strictEqual(p.now, 53);
    assert.strictEqual(p.label, t.progLabel);
    assert.strictEqual(p.text, `53% ${t.stepsH} 17 /32 ${t.phases[7]} 1 /4`);
    assert.strictEqual(p.title, t.progMerged(1, 4));
    assert.ok(Math.abs(p.green - 25) < 0.01 && Math.abs(p.clay - 28.125) < 0.01, `${lang}: green merged share, clay the rest`);
  }
  const { table } = await renderProg(mixed);
  assert.deepStrictEqual([table.ko.progMerged(1, 4), table.en.progMerged(1, 4)], ["병합 1/4", "Merged 1/4"]);
});

test("C12 phases above 8 or below 0 are clamped", async () => {
  assert.strictEqual(prog((await renderProg([item("A", "active", { phases: 12 }), item("B", "todo", { phases: -3 })])).html).now, 50);
});

test("C12 the bar floors: 99.5 % shows 99, and 100 only when every PR is merged", async () => {
  assert.strictEqual(prog((await renderProg([...merged(24), item("Z", "ready", { phases: 7 })])).html).now, 99);
  for (const lang of ["ko", "en"]) {
    const r = await renderProg(merged(3), lang), t = r.table[lang], p = prog(r.html);
    assert.strictEqual(p.now, 100);
    assert.ok(Math.abs(p.green - 100) < 0.01 && p.clay < 0.01, `${lang}: all green`);
    // The headline already says every PR is merged, so the figures leave the count out and the bar keeps it in its title.
    assert.ok(r.html.includes(`<h1>${t.headAllMerged(PROG.title, 3).slice(PROG.title.length + 2).replace(/^./, c => c.toUpperCase())}</h1>`), `${lang}: headline carries the count`);
    assert.strictEqual(p.text, `100% ${t.stepsH} 24 /24`);
    assert.strictEqual(p.title, t.progMerged(3, 3));
  }
});

test("C12 no countable PR, no bar", async () => {
  for (const items of [[], undefined]) {
    const lanes = [{ name: "o", countsAsPr: false, items: [item("O1", "active", { phases: 4 })] }, ...(items ? [{ name: "b", countsAsPr: true, items }] : [])];
    const html = (await render(current(), { states: [{ ...PROG, lanes }], live: undefined })).html;
    assert.ok(!html.includes('role="progressbar"') && !html.includes("NaN"), "no bar");
  }
  assert.strictEqual(prog((await renderProg([item("A", "todo", { phases: 0 })])).html).now, 0, "one countable PR at 0 still has its bar");
});

test("C12 a missing or non-numeric phases counts as 0, never NaN", async () => {
  // 0 + 0 + 4 = 4 of 24 = 16.7 %.
  const html = (await renderProg([item("A", "active", { phases: undefined }), item("B", "active", { phases: "x" }), item("C", "active", { phases: 4 })])).html;
  const p = prog(html);
  assert.strictEqual(p.now, 16);
  assert.ok(!html.includes("NaN"), "no NaN anywhere");
  assert.ok(Math.abs(p.clay - 100 / 6) < 0.01 && p.green === 0, "widths are numbers");
});

test("C12 aria-valuetext says the percentage with the merged count", async () => {
  for (const lang of ["ko", "en"]) {
    const t = (await renderProg([item("A", "active", { phases: 4 }), item("B", "merged")], lang)).table[lang];
    const p = prog((await renderProg([item("A", "active", { phases: 4 }), item("B", "merged")], lang)).html);
    assert.strictEqual(p.valuetext, `75% · ${t.progMerged(1, 2)}`, `${lang}: partial`);
    const all = prog((await renderProg(merged(2), lang)).html);
    assert.strictEqual(all.valuetext, `100% · ${t.progMerged(2, 2)}`, `${lang}: all merged keeps the count for screen readers`);
  }
});

test("C11 watching decisions sit under their own heading, and an empty answer draws no answer line", async () => {
  for (const lang of ["ko", "en"]) {
    const s = { ...AUTO, decisions: [...AUTO.decisions, { id: "H2", status: "answered", by: "hub", text: "Blank?", answer: "" }] };
    const r = await renderAuto("high", lang, s), t = r.table[lang], html = r.html;
    assert.ok(t.watchDecH, "watching heading label exists");
    const h = html.indexOf(`<h3>${t.watchDecH}<i>1</i></h3>`);
    assert.ok(h > 0 && h < html.indexOf("Checking it."), `${lang}: heading above the watching row`);
    const li = html.slice(html.indexOf("Blank?"), html.indexOf("</li>", html.indexOf("Blank?")));
    assert.ok(!li.includes('class="da"'), `${lang}: no empty answer line: ${li}`);
    const noWatch = (await renderAuto("high", lang, { ...AUTO, decisions: AUTO.decisions.filter(d => d.status !== "watching") })).html;
    assert.ok(!noWatch.includes(t.watchDecH), `${lang}: no heading without watching rows`);
  }
});

// A stage hub (references/staging.md) names its stage and project in the header; every other hub's page is unchanged.
const identityOf = html => html.match(/<div class="identity">([\s\S]*?)<\/div>/)[1];
const STAGED = { project: "Search quality", stage: 2, stages: 3 };
const renderStaged = (extra, lang) => render(current(), { states: [withLang({ ...SAMPLE, ...extra }, lang)], live: LIVE });

test("a stage hub's header names the stage and the project, in both languages", async () => {
  assert.ok(identityOf((await renderStaged(STAGED, "en")).html).startsWith("<b>stage 2 of 3 · Search quality</b>"));
  assert.ok(identityOf((await renderStaged(STAGED, "ko")).html).startsWith("<b>Search quality · 스테이지 2/3</b>"));
});

test("the stage is left out unless project is text and stage and stages are whole numbers with 1 <= stage <= stages", async () => {
  // A project without a stage stands alone; anything else that is no project leaves the header as it is.
  const plain = (await renderStaged({}, "en")).html, project = (await renderStaged({ project: "Search quality" }, "en")).html;
  assert.ok(identityOf(project).startsWith("<b>Search quality</b>") && !plain.includes("Search quality"));
  const cases = [ { ...STAGED, stage: "2" }, { ...STAGED, stage: 0 },
    { ...STAGED, stage: 4 }, { project: "Search quality", stage: 2 }, { ...STAGED, project: "" }
  ];
  for (const c of cases) assert.strictEqual((await renderStaged(c, "en")).html, c.project ? project : plain, JSON.stringify(c));
});

test("the project name is escaped", async () => {
  const html = (await renderStaged({ ...STAGED, project: "<img src=x onerror=1>" }, "en")).html;
  assert.ok(html.includes("&lt;img") && !html.includes("<img src=x"));
});

// Worker activity: one line per agent, in a section of its own.
const nowList = html => (html.match(/<section class="sec" id="agents"[\s\S]*?<\/section>/) || [""])[0];
// A row is a div: its id opens the worker's session, or is plain text. open is the tag of that control, "" when the row has none.
const nowRows = html => [...nowList(html).matchAll(/<div class="wn-row t-(\w+)(?: on)?">(<(span|a|button) [^>]*>)<b>([^<]*)<\/b><\/\3><div class="wn-main"><div class="wn-text"><span class="wn-dot(?: (\w+))?" role="img" aria-label="([^"]*)" title="[^"]*"><svg class="si [^"]*" viewBox="0 0 256 256" aria-hidden="true"><use href="#ph-([\w-]+)".*?<\/svg><\/span>(?:<b class="wn-what">([^<]*)<\/b>)?<span class="wn-say">([^<]*)<\/span><\/div><span class="wn-age">([^<]*)<\/span><\/div><\/div>/g)]
  .map(m => ({ tone: m[1], live: m[5] === "run", open: m[2] === '<span class="wn-id">' ? "" : m[2], id: m[4], dot: m[6], sign: m[7], what: m[8], say: m[9], age: m[10] }));
// The counts at the head of that list: each a sign named by its words, with its number drawn beside it.
const nowHead = html => {
  const m = nowList(html).match(/<p class="wn-h">([^<]*)<span>(.*?)<\/span><\/p>/), cnt = /<span class="cnt"><svg class="si [^"]*" viewBox="0 0 256 256" role="img"><title>([^<]*)<\/title>.*?<\/svg><b aria-hidden="true">(\d+)<\/b><\/span>/g;
  const parts = [...m[2].matchAll(cnt)];
  assert.strictEqual(m[2].replace(cnt, ""), "", "the head holds its counts alone");
  for (const [, name, n] of parts) assert.ok(name.split(/\D+/).includes(n), `the number drawn is the one the sign says: ${n}, ${name}`);
  return [m[1], parts.map(x => x[1]).join(" · ")];
};

test("the working-now list holds every agent at work, prompt waits first, then what to watch", async () => {
  for (const lang of ["ko", "en"]) {
    const r = await renderVariant(current(), VARIANTS.full, lang), t = r.table[lang], rows = nowRows(r.html);
    // A6, A4, A5 wait at a prompt; A3 and A12 are in review; A1 was found started; A2 does item work.
    // A7's worker is done and has no live entry, and A11 has no worker row, so neither is listed.
    assert.deepStrictEqual(rows.map(x => x.tone + " " + x.id), ["bad A6", "bad A4", "bad A5", "watch A3", "watch A12", "clay A1", "clay A2"], lang);
    assert.deepStrictEqual(nowHead(r.html), [t.workersH(7), t.counts(0, 6, 0, 1)], lang + ": heading with the count");
    const by = Object.fromEntries(rows.map(x => [x.id, x]));
    assert.deepStrictEqual([by.A2.sign, by.A2.dot, by.A2.say, by.A2.age], ["wait", t.pace.wait, "Looking.", t.minAgo(10)], lang + ": the worker's last sentence and its age");
    assert.doesNotMatch(r.html, /Bash: ls|wn-tool/, lang + ": no row shows the tool a worker runs, whose input is a piece of a command");
    assert.strictEqual(by.A5.say, t.waitReason("Allow push?"), lang + ": a wait says what it waits for");
    assert.deepStrictEqual([by.A1.sign, by.A1.dot, by.A1.say], ["lost", t.activity.unknown, t.startedNew], lang + ": a worker the hub has not recorded yet");
    // The reviewer is not in live.js: a review line shows the status alone, never the item's own worker.
    assert.deepStrictEqual([by.A3.say, by.A3.age, by.A3.live, by.A12.age], [t.st.review, "", false, ""], lang + ": a review line");
    assert.ok(!by.A4.live && !by.A6.live, lang + ": a waiting worker's dot is still");
    assert.ok(rows.every(x => x.what === "Title " + x.id), lang + ": each line names its item");
    assert.ok(rows.every(x => x.open === ""), lang + ": no sync to ask and no worker path, so no line offers its session");
  }
});

test("the working-now dot runs only for a worker that is working, and one that rests stands last in the list", async () => {
  const s = { ...PROG, lang: "en", lanes: AUTO.lanes, workers: [{ lane: "b", item: "P1", worktree: "wt-p1", state: "Writing <the> code", tone: "active" }, { lane: "b", item: "R1", worktree: "wt-r1", state: "waiting", tone: "support" }] };
  const rows = live => render(current(), { states: [s], live }).then(r => nowRows(r.html).map(x => [x.id, x.live, x.say]));
  const mixed = await render(current(), { states: [s], live: { at: ago(0.2), workers: { P1: { state: "working", at: ago(1) } } } });
  assert.strictEqual(nowHead(mixed.html)[1], "1 working · 1 waiting");
  assert.deepStrictEqual(await rows({ at: ago(0.2), workers: { P1: { state: "working", at: ago(1), say: "Running tests" } } }), [["P1", true, "Running tests"], ["R1", false, "waiting"]]);
  // Without live.js the hub's own sentence for the worker shows, escaped, and its dot says that the activity is unknown.
  assert.deepStrictEqual((await render(current(), { states: [s], live: undefined }).then(r => nowRows(r.html))).filter(x => x.id === "P1").map(x => [x.sign, x.dot]), [["lost", "Activity unknown"]]);
  assert.deepStrictEqual(await rows(undefined), [["P1", false, "Writing &lt;the&gt; code"], ["R1", false, "waiting"]]);
  assert.deepStrictEqual((await render(current(), { states: [s], live: { at: ago(0.2), workers: { P1: { state: "working", at: ago(40) } } } }).then(r => nowRows(r.html)))
    .map(x => [x.id, x.tone, x.live, x.age]), [["P1", "watch", true, "Same step for 40 min"], ["R1", "idle", false, ""]], "a watch signal takes the age's place");
  // A support worker that runs again (a rebase, review fixes) is at work, and one that runs stands before one that does not.
  assert.deepStrictEqual(await rows({ at: ago(0.2), workers: { R1: { state: "working", at: ago(1) } } }), [["R1", true, "waiting"], ["P1", false, "Writing &lt;the&gt; code"]]);
});

test("no agent at work, or a closed run, draws no working-now list", async () => {
  const none = (await render(current(), { states: [PROG], live: undefined })).html;
  const closed = (await render(current(), { states: [{ ...SAMPLE, closed: true }], live: LIVE })).html;
  for (const [name, html] of [["no worker", none], ["closed", closed]]) assert.ok(!html.includes("wn-h") && !html.includes('class="wn"'), name);
});

test("the working-now list follows the worker row that is not done, whatever the id's type", async () => {
  const lanes = [{ name: "b", countsAsPr: true, items: [item("P1", "active"), item(7, "active"), item("D1", "pr", { pr: 3 }), item("M1", "merged", { pr: 4 })] }];
  const row = (id, tone, state) => ({ lane: "b", item: id, worktree: "wt", state, tone });
  // P1's first worker was cleaned up and a second one started; 7 is a numeric id; D1's and M1's workers are done but still in live.js.
  const s = { ...PROG, lang: "en", lanes, workers: [row("P1", "done", "gone"), row("P1", "active", "Second try"), row(7, "active", "Numeric"), row("D1", "done", "gone"), row("M1", "support", "x")] };
  const live = { at: ago(0.2), workers: { P1: { state: "working", at: ago(1), wait: "Allow?" }, D1: { state: "working", at: ago(1), wait: "Allow?" }, M1: { state: "working", at: ago(1) } } };
  const rows = nowRows((await render(current(), { states: [s], live })).html);
  assert.deepStrictEqual(rows.map(x => [x.id, x.tone, x.say]), [["P1", "bad", "Waiting for input: Allow?"], ["7", "clay", "Numeric"], ["M1", "idle", "x"]], "the worker of a merged item is listed as one that rests, until it is cleaned up");
});

test("a working-now line whose id cannot be a control is plain text, escaped", async () => {
  const bad = 'x"><b>';
  const s = { ...PROG, lang: "en", lanes: [{ name: "b", countsAsPr: true, items: [item(bad, "active")] }], workers: [{ lane: "b", item: bad, worktree: "wt", state: "coding", tone: "active" }] };
  const html = (await render(current(), { states: [s], live: { at: ago(0.2), discovered: { Z9: { path: "/w/z9" } }, workers: { Z9: { state: "idle", at: ago(20) } } } })).html;
  assert.ok(/<div class="wn-row t-clay"><span class="wn-id"><b>x&quot;&gt;&lt;b&gt;<\/b><\/span>/.test(html), "no control, escaped id");
  // A worker found running that state.js does not know yet: no title to show, and it is flagged when it stops.
  assert.deepStrictEqual(nowRows(html).filter(x => x.id === "Z9").map(x => [x.open, x.what, x.tone, x.age]), [["", undefined, "watch", "Worker stopped 20 min"]]);
});

// The id of a working-now row opens its worker's session. On Orca it is a button that asks the sync named in live.js focus;
// on the Claude app a claude:// link.
const TOKEN = "0123456789abcdef0123456789abcdef";
const FOCUS = { port: 4321, token: TOKEN };
const openState = (more = {}) => {
  const row = (id, tone, extra) => ({ lane: "b", item: id, worktree: "wt", state: "coding", tone, ...extra });
  const bad = 'x"><b>';
  return { ...PROG, lang: "en", lanes: [{ name: "b", countsAsPr: true, items: [item("P1", "active"), item("P2", "active"), item("P3", "active"), item("P4", "review"), item(bad, "active")] }],
    workers: [row("P1", "active", { path: "/w/p1", session: "local_p1-0a" }), row("P2", "active", { path: "relative/p2" }), row("P3", "done", { path: "/w/old", session: "local_old" }), row("P3", "active", { path: "/w/p3", session: 'local_x" onclick="x' }),
      row("P4", "support", { path: "/w/p4", session: "local_p4" }), row(bad, "active", { path: "/w/bad", session: "local_bad" })], ...more };
};
const opens = html => Object.fromEntries(nowRows(html).map(x => [x.id, x.open]));

for (const channel of [".", "canary"]) {
  const page = fs.readFileSync(path.join(ROOT, channel, REL), "utf8");
  test(`${channel}: the last live wait can clear before another task without resurrecting a copied prompt`, async () => {
    const ask = "Check the reviewer terminal for permission.";
    const state = openState({ ask, workers: openState().workers.slice(0, 1) });
    const draw = (wait, more) => render(page, { states: [{ ...state, ...more }], live: { at: ago(0), workers: { P1: { state: "working", wait } } } });
    const waiting = await draw({ source: "hook" }), t = waiting.table.en;
    assert.deepStrictEqual(todoRows(waiting.html), [`${t.kWait} P1`], "working alone cannot clear a hook wait");
    const other = await draw(null, { needs: ["Log in"], decisions: [AUTO.decisions[0]] });
    assert.deepStrictEqual(todoRows(other.html), [`${t.kNeed} -`, `${t.kDec} -`]);
    const { html } = await draw(null);
    for (const live of [undefined, { at: ago(0), workers: {}, errors: ["orca worktree ps: failed"] }, { at: ago(0), workers: {} },
      { at: ago(0), workers: { P2: { wait: null } } }, { at: ago(60), workers: { P1: { wait: null } } }]) {
      const unknown = await render(page, { states: [state], live });
      assert.ok(unknown.html.includes(ask), "missing observation does not clear a request");
    }
    // The empty ticket is a card that says the hub works on.
    const none = (h, words) => h.includes('<div class="rn">') && h.includes(words);
    assert.ok(none(html, t.todoNone[0]) && !html.includes('class="next"'), "zero after the need and decision clear");
    assert.ok(!html.match(/id="requests"[\s\S]*?<\/section>/)[0].includes(ask));
    const ko = await draw(null, { lang: "ko", ask: "검토자 터미널에서 권한 요청을 확인해 주세요." });
    assert.ok(none(ko.html, ko.table.ko.todoNone[0]));
    for (const other of ["Log in to staging.", "Choose the reviewer permission policy.", "Check the terminal logs.", "권한 설정 방식을 결정해 주세요.",
      "Check the terminal permission settings.", "Edit the terminal permission prompt.", "Check the terminal permission request logs.",
      "검토자 터미널에서 권한 요청 문구를 확인해 주세요.", "터미널에서 권한을 확인하고 로그인해 주세요.", ask + " Log in to staging."]) {
      const legacy = await draw(null, { ask: other });
      assert.ok(legacy.html.includes(other) && legacy.html.includes('class="next"'), other + " remains actionable");
    }
  });

  test(`${channel}: each live prompt on a shared worktree opens only its own terminal`, async () => {
    const prompts = ["term_reviewer", "term_impl"].map(terminal => ({ terminal, wait: { source: "hook", reason: "Check " + terminal } }));
    const calls = [];
    const draw = waits => render(page, { states: [openState()], live: { at: ago(0), focus: FOCUS, workers: { P1: { wait: waits[0].wait, waits } } },
      fetch: (url, init) => { calls.push([url, init.method]); return Promise.resolve({ ok: true }); } });
    const r = await draw(prompts);
    assert.deepStrictEqual(todoRows(r.html), prompts.map(() => `${r.table.en.kWait} P1`));
    for (const { terminal } of prompts) {
      assert.ok(r.html.includes(`data-focus="P1" data-terminal="${terminal}"`));
      r.click({ closest: sel => sel === "button[data-focus]" ? { dataset: { focus: "P1", terminal } } : null });
      await r.settle();
    }
    assert.deepStrictEqual(calls, prompts.map(p => [`http://127.0.0.1:4321/focus/P1?t=${TOKEN}&terminal=${p.terminal}`, "POST"]));
    const left = (await draw(prompts.slice(1))).html;
    assert.ok(!left.includes("term_reviewer") && left.includes("term_impl"));
  });
}

test("on Orca a working-now line offers its worker's session only when the sync can be asked and the worker has a path", async () => {
  for (const lang of ["ko", "en"]) {
    const r = await render(current(), { states: [openState({ lang })], live: { at: ago(0.2), focus: FOCUS } }), t = r.table[lang];
    const button = id => `<button type="button" class="wn-id opens" data-focus="${id}" title="${t.openTip.orca}" aria-label="${t.sessionOf(id)}">`;
    // P2's worker has no absolute path; P3 follows its second worker, not the cleaned-up one; P4 is in review and its worker's worktree is still there.
    assert.deepStrictEqual(opens(r.html), { P1: button("P1"), P2: "", P3: button("P3"), P4: button("P4"), "x&quot;&gt;&lt;b&gt;": "" }, lang);
    assert.ok(!r.html.includes("/w/p1") && !r.html.includes(TOKEN), lang + ": neither the path nor the token is in the markup");
  }
  const none = live => render(current(), { states: [openState()], live }).then(r => Object.values(opens(r.html)).join(""));
  assert.strictEqual(await none(undefined), "", "no live.js");
  assert.strictEqual(await none({ at: ago(0.2) }), "", "a sync that serves no focus");
  for (const focus of [{ port: 4321, token: "short" }, { port: "4321/x", token: TOKEN }, { port: 70000, token: TOKEN }, { port: 4321, token: TOKEN + '"' }, "x"])
    assert.strictEqual(await none({ at: ago(0.2), focus }), "", "a focus the page cannot trust: " + JSON.stringify(focus));
});

test("on the Claude app a working-now line links its worker's session, built only from a session id of the app's form", async () => {
  for (const lang of ["ko", "en"]) {
    const r = await render(current(), { states: [openState({ lang, runtime: "claude-app" })], live: { at: ago(0.2), focus: FOCUS } }), t = r.table[lang];
    const link = (id, sid) => `<a class="wn-id opens" href="claude://code/continue?session=${sid}" title="${t.openTip.app}" aria-label="${t.sessionOf(id)}">`;
    // P2 has no session, P3's is not an id the app takes, and focus in live.js means nothing here: no button.
    assert.deepStrictEqual(opens(r.html), { P1: link("P1", "local_p1-0a"), P2: "", P3: "", P4: link("P4", "local_p4"), "x&quot;&gt;&lt;b&gt;": "" }, lang);
    assert.ok(!r.html.includes("data-focus") && !r.html.includes("onclick"), lang);
  }
});

test("a click on a worker's id asks the sync with a POST, and a refusal shows beside the id, which stays", async () => {
  const calls = [];
  let answer = () => Promise.resolve({ ok: true, status: 204 });
  const r = await render(current(), { states: [openState()], live: { at: ago(0.2), focus: FOCUS }, fetch: (url, init) => { calls.push([url, init.method]); return answer(); } });
  const button = id => ({ dataset: { focus: id }, disabled: false, textContent: "P1", matches: () => false, setAttribute(k, v) { this[k] = v; } });
  const click = async b => { r.click({ closest: sel => sel === "button[data-focus]" ? b : null }); await r.settle(); return b; };
  const done = await click(button("P1"));
  assert.deepStrictEqual(calls, [[`http://127.0.0.1:4321/focus/P1?t=${TOKEN}`, "POST"]]);
  assert.deepStrictEqual([done.disabled, done.textContent, done.dataset.fail], [false, "P1", undefined]);
  for (const [name, a] of [["refused", () => Promise.resolve({ ok: false, status: 404 })], ["no sync", () => Promise.reject(new Error("down"))]]) {
    answer = a;
    const b = await click(button("P1")), fail = r.table.en.openFail;
    assert.deepStrictEqual([b.textContent, b.dataset.fail, b["aria-label"]], ["P1", fail, `P1, ${fail}`], name);
  }
  calls.length = 0;
  await click(null); // a click anywhere else on the page
  r.click({});
  await click(button("P1/../x")); // an id the page did not write
  assert.deepStrictEqual(calls, []);
});

// What GitHub says about a PR (live.js prs: state, merge, review) shows when it is out of the ordinary, and a merge
// approval that cannot go as asked says why in place of how to approve.
const cardOf = (html, id) => words(html).split('<div class="node ').find(c => c.includes(`id="i-${id}"`)) || "";
const todoLis = html => ((html.match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").split(/<li(?: class="tn-[a-z]+")?>/).slice(1);
const ready = (id, pr) => item(id, "ready", { base: "main", pr, phases: 7 });
const GH_STATE = { ...SAMPLE, ask: "", needs: [], decisions: [], workers: [], lanes: [{ name: "b", countsAsPr: true, items: [
  ready("G1", 1), ready("G2", 2), item("G3", "pr", { pr: 3 }), item("G4", "pr", { pr: 4 }), ready("G5", 5), ready("G6", 6), item("G7", "merged", { pr: 7 }), ready("G8", 8)] }] };
const GH_LIVE = { at: ago(0.2), prs: {
  G1: { pr: 1, state: "MERGED", ci: "pass" }, G2: { pr: 2, state: "OPEN", merge: "CLEAN", ci: "fail", fail: 2 }, G3: { pr: 3, state: "OPEN", merge: "BEHIND", review: "CHANGES_REQUESTED", ci: "pending", pass: 1, pending: 1 },
  G4: { pr: 4, state: "OPEN", merge: "UNKNOWN", review: "APPROVED", ci: "pass" }, G5: { pr: 5, state: "CLOSED", ci: "pass" }, G6: { pr: 6, state: "OPEN", merge: "DIRTY", ci: "pass" },
  G7: { pr: 7, state: "MERGED", ci: "pass" }, G8: { pr: 8, state: "OPEN", merge: "CLEAN", review: null, ci: "pass" } } };

test("a card shows what GitHub says about its PR only when it is out of the ordinary", async () => {
  for (const lang of ["ko", "en"]) {
    const r = await render(current(), { states: [{ ...GH_STATE, lang }], live: GH_LIVE }), t = r.table[lang];
    const facts = [t.ghMerged, t.ghClosed, t.ghBehind, t.ghConflict, t.ghChanges];
    const shown = id => facts.filter(f => cardOf(r.html, id).includes(f));
    assert.deepStrictEqual(shown("G1"), [t.ghMerged], lang + ": merged on GitHub while state.js says ready");
    assert.deepStrictEqual(shown("G3"), [t.ghBehind, t.ghChanges], lang);
    assert.deepStrictEqual(shown("G5"), [t.ghClosed], lang);
    assert.deepStrictEqual(shown("G6"), [t.ghConflict], lang);
    for (const id of ["G2", "G4", "G7", "G8"]) assert.deepStrictEqual(shown(id), [], `${lang} ${id}: a clean, unknown, or already recorded state shows nothing`);
    const none = await render(current(), { states: [{ ...GH_STATE, lang }], live: { at: ago(0.2) } });
    assert.ok(!facts.some(f => none.html.includes(f)), lang + ": nothing without the PR in live.js");
  }
});

test("a merge approval whose PR is merged, closed, in conflict, or red says so in place of how to approve", async () => {
  for (const lang of ["ko", "en"]) {
    const r = await render(current(), { states: [{ ...GH_STATE, lang }], live: GH_LIVE }), t = r.table[lang];
    const row = id => todoLis(r.html).find(x => x.includes(`href="#i-${id}"`)) || "";
    // Nothing is left to approve on a PR that is merged or closed; a conflict or a red check is looked at first.
    for (const [id, how] of [["G1", t.mergeGone(t.ghMerged)], ["G2", t.mergeHold(t.ciFail(2))], ["G5", t.mergeGone(t.ghClosed)], ["G6", t.mergeHold(t.ghConflict)]]) {
      assert.ok(row(id).includes(`<div class="how">${how}</div>`), `${lang} ${id}: ${row(id)}`);
      assert.ok(!row(id).includes(t.mergeHow(id)), `${lang} ${id}: no "reply merge"`);
    }
    assert.ok(row("G8").includes(`<div class="how">${t.mergeHow("G8")}</div>`), lang + ": a clean PR is approved as before");
    // An answer gh could not renew, and any answer of a stopped sync, says when it was read and loses its colour on the card.
    const kept = { G2: { ...GH_LIVE.prs.G2, stale: true, at: ago(4) }, G3: { ...GH_LIVE.prs.G3, stale: true, at: ago(4) } };
    for (const [name, live, age] of [["kept", { at: ago(0.2), prs: kept }, 4], ["stopped sync", { at: ago(30), prs: { G2: { ...GH_LIVE.prs.G2, at: ago(31) }, G3: { ...GH_LIVE.prs.G3, at: ago(31) } } }, 31]]) {
      const old = await render(current(), { states: [{ ...GH_STATE, lang }], live });
      const oldRow = todoLis(old.html).find(x => x.includes('href="#i-G2"')) || "";
      assert.ok(oldRow.includes(`<div class="how">${t.mergeHold(t.ciRead(t.ciFail(2), t.minAgo(age)))}</div>`), `${lang} ${name}: ${oldRow}`);
      const card = cardOf(old.html, "G3");
      for (const fact of [t.ghBehind, t.ghChanges]) assert.ok(card.includes(`<span class="pill idle">${fact}</span>`), `${lang} ${name}: ${fact} without its colour`);
    }
    const none = await render(current(), { states: [{ ...GH_STATE, lang }], live: undefined });
    assert.ok(todoLis(none.html).every(x => !x.includes(t.mergeHold(""))) && none.html.includes(t.mergeHow("G1")), lang + ": without live.js every row says how to approve");
  }
});

test("a check that failed or was cancelled and then passed on the same commit is no CI failure on the page", async () => {
  const cases = ["failed, then passed", "cancelled, then passed", "passed, then failed"], names = ["G1", "G2", "G3"];
  const prs = Object.fromEntries(livePrs(path.join(ROOT, "skills/hub/templates/sync.cjs"), cases.map(c => ROLLUPS[c].rollup)).map((p, i) => [names[i], { ...p, at: ago(0.2) }]));
  const s = { ...GH_STATE, lang: "en", lanes: [{ name: "b", countsAsPr: true, items: names.map((id, i) => ready(id, i + 1)) }] };
  const r = await render(current(), { states: [s], live: { at: ago(0.2), prs } }), t = r.table.en, row = id => todoLis(r.html).find(x => x.includes(`href="#i-${id}"`)) || "";
  for (const id of ["G1", "G2"]) assert.ok(cardOf(r.html, id).includes(t.ciPass) && row(id).includes(t.mergeHow(id)) && !(cardOf(r.html, id) + row(id)).includes(t.ciFail(1)), `${id}: ${row(id)}`);
  assert.ok(cardOf(r.html, "G3").includes(t.ciFail(1)) && row("G3").includes(t.mergeHold(t.ciFail(1))), row("G3"));
});

// Two repos, one number: each card and each merge row follows the item's own pull request, whichever gh answers last.
test("two pull requests with one number in two repos each show their own state", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "two-repos-")), gh = fakeGh(dir), ctx = { window: {} };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(ROOT, "skills/hub/templates/sync.cjs"), path.join(dir, "sync.cjs"));
  const s = { ...GH_STATE, lang: "en", runtime: "claude-app", repo: "acme/app", lanes: [{ name: "b", countsAsPr: true, items: [ready("G1", 7), { ...ready("G2", 7), repo: "acme/infra" }] }] };
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  for (const late of ["acme/app", "acme/infra"]) {
    gh("acme/app", 7, {}, late === "acme/app");
    gh("acme/infra", 7, { mergeStateStatus: "DIRTY" }, late === "acme/infra");
    execFileSync(process.execPath, [path.join(dir, "sync.cjs"), "--once"], { env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, VERA_TRANSCRIPTS: dir } });
    vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx);
    const r = await render(current(), { states: [s], live: { at: ago(0.2), prs: ctx.window.HUB_LIVE.prs } }), t = r.table.en, row = id => todoLis(r.html).find(x => x.includes(`href="#i-${id}"`)) || "";
    assert.deepStrictEqual(["G1", "G2"].map(id => [cardOf(r.html, id).includes(t.ghConflict), row(id).includes(t.mergeHow(id)), row(id).includes(t.mergeHold(t.ghConflict))]), [[false, true, false], [true, false, true]], `${late} answered last`);
  }
});

// A new worker opens a pull request of its own, and live.js follows a cycle or more later. In a page that is open while the
// hub folder gets new files, live.js can still be the old form, whose key was the number: it may look like an item's id.
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]])
  test(`the dashboard shows nothing of another pull request than the item's own (${channel})`, async () => {
    const html = fs.readFileSync(path.join(ROOT, folder, "hub/templates/dashboard.html"), "utf8"), s = { ...GH_STATE, lang: "en", lanes: [{ name: "b", countsAsPr: true, items: [ready("G1", 8), ready("7", 9)] }] };
    const bad = { state: "OPEN", merge: "DIRTY", review: "CHANGES_REQUESTED", ci: "fail", fail: 2, at: ago(0.2) }, seen = async prs => { const r = await render(html, { states: [s], live: { at: ago(0.2), prs } }), t = r.table.en; return [t.ghConflict, t.ghChanges, t.ciFail(2)].filter(x => r.html.includes(x)); };
    assert.strictEqual((await seen({ G1: { ...bad, pr: 8 } })).length, 3, "its own");
    assert.deepStrictEqual(await seen({ G1: { ...bad, pr: 7 } }), [], "the pull request G1 had before");
    assert.deepStrictEqual(await seen({ 7: bad }), [], "a live.js of the old form");
  });

// The header says how long ago the hub wrote state.js, from the file's own time in live.js (stateAt).
const QUIET = { ...SAMPLE, lang: "en", ask: "", needs: [], decisions: [], workers: [{ lane: "b", item: "C1", worktree: "wt-c1", state: "coding", tone: "active" }],
  lanes: [{ name: "b", countsAsPr: true, items: [item("C1", "active", { pr: 9 })] }] };
const working = at => ({ C1: { state: "working", at: ago(at), say: "Rerunning." } });
const headerOf = html => html.match(/<header class="top">([\s\S]*?)<\/header>/)[1];

test("the header shows when the hub last wrote its state, amber when it is old while a worker works and nothing waits on the developer", async () => {
  const meta = async (state, live) => { const r = await render(current(), { states: [state], live }); return [headerOf(r.html), r.table.en]; };
  const [quiet, t] = await meta(QUIET, { at: ago(0.2), stateAt: ago(40), workers: working(1) });
  assert.ok(quiet.includes(`<span class="pill watch" title="${t.hubQuiet}">${t.hubWrote(t.minAgo(40))}</span>`), quiet);
  assert.ok(!quiet.includes("2026-11-13 11:50"), "the typed time gives way to the file's");
  const plain = `<span>${t.hubWrote(t.minAgo(40))}</span>`;
  const [recent] = await meta(QUIET, { at: ago(0.2), stateAt: ago(29), workers: working(1) });
  assert.ok(recent.includes(`<span>${t.hubWrote(t.minAgo(29))}</span>`) && !recent.includes("pill watch"), "a write under 30 minutes old is plain");
  const [asked] = await meta({ ...QUIET, decisions: [{ id: "Q1", status: "open", text: "Which?" }] }, { at: ago(0.2), stateAt: ago(40), workers: working(1) });
  assert.ok(asked.includes(plain) && !asked.includes("pill watch"), "a hub that waits on the developer is quiet by design");
  const [idle] = await meta(QUIET, { at: ago(0.2), stateAt: ago(40), workers: { C1: { state: "idle", at: ago(1) } } });
  assert.ok(idle.includes(plain) && !idle.includes("pill watch"), "no worker works");
  for (const [name, live] of [["no stateAt", { at: ago(0.2), workers: working(1) }], ["a stopped sync", { at: ago(10), stateAt: ago(20), workers: working(12) }], ["no live.js", undefined]]) {
    const [typed] = await meta(QUIET, live);
    assert.ok(typed.includes(t.updated("2026-11-13 11:50")) && !typed.includes(t.hubWrote(t.minAgo(20))), name + ": the typed updatedAt");
  }
  const [closed] = await meta({ ...QUIET, closed: true }, { at: ago(0.2), stateAt: ago(20), workers: working(1) });
  assert.ok(closed.includes(t.updated("2026-11-13 11:50")), "a closed run shows the typed time");
});

test("a stopped sync gets a banner, and no warning worked out from the age of what it last wrote", async () => {
  for (const lang of ["ko", "en"]) {
    const s = { ...QUIET, lang };
    const r = await render(current(), { states: [s], live: { at: ago(35), workers: working(37), prs: { C1: { pr: 9, ci: "pass", at: ago(36) } } } }), t = r.table[lang];
    assert.ok(r.html.includes(`<div class="ask warnbar">${t.syncStaleBar(35)}</div>`), lang + ": the banner");
    assert.ok(!r.html.includes(t.sameStep(37)) && !r.html.includes(t.stopped(37)), lang + ": the worker worked two minutes before the sync stopped");
    assert.deepStrictEqual(nowRows(r.html).map(x => [x.id, x.tone, x.live, x.age]), [["C1", "clay", false, t.minAgo(37)]], lang + ": its age stays, its dot is still");
    assert.ok(words(r.html).includes(`<span class="pill idle">${t.ciRead(t.ciPass, t.minAgo(36))}</span>`) && !words(r.html).includes(`<span class="pill good">${t.ciPass}`), lang + ": CI as it was, not in green");
    // A prompt wait is a fact the sync read, not an age: it stays a to-do.
    const wait = await render(current(), { states: [s], live: { at: ago(35), workers: { C1: { state: "working", at: ago(37), wait: "Allow push?" } } } });
    assert.ok(wait.html.includes(t.waitReason("Allow push?")), lang + ": a prompt wait still shows");
    const live = await render(current(), { states: [s], live: { at: ago(0.2), workers: working(37) } });
    assert.ok(live.html.includes(t.sameStep(37)) && !live.html.includes(t.syncStaleBar(0)), lang + ": with a live sync the same worker is flagged, and there is no banner");
    const closed = await render(current(), { states: [{ ...s, closed: true }], live: { at: ago(35), workers: working(37) } });
    assert.ok(!closed.html.includes("warnbar"), lang + ": a closed run's sync ended on purpose");
  }
});

// A sync that stopped, on the pages of both channels. On the Claude app the sync serves the page: once it is gone, no file loads.
// P1 waits at a prompt in a terminal, P2 works, two messages of P2 wait for the hub, and archive.js holds M1's pull request.
const HELD = lang => ({ ...openState({ lang }), lanes: [{ name: "b", countsAsPr: true, items: [item("P1", "active"), item("P2", "active"), item("M1", "merged", { phases: 8 })] }],
  workers: ["P1", "P2"].map(id => ({ lane: "b", item: id, worktree: "wt", state: "coding", tone: "active", path: "/w/" + id })) });
const HELD_LIVE = { at: ago(0.2), focus: FOCUS, prs: {}, hub: { count: 2, oldestAt: ago(20), items: { P2: { last: { type: "status" } } } },
  workers: { P1: { state: "working", at: ago(1), wait: "Allow push?", terminal: "term_p1" }, P2: { state: "working", at: ago(1), say: "Writing" } } };
const HELD_ARCHIVE = { items: { M1: { pr: 41, prUrl: "https://github.com/o/r/pull/41" } }, decisions: [], workers: [] };
const LINK = '<a href="https://github.com/o/r/pull/41"', bars = html => [...html.matchAll(/<div class="ask warnbar">([^<]*)<\/div>/g)].map(m => m[1]);
// The page as each reading of live.js leaves it: a hub stops its own sync with --stop and starts it again while the page is open.
const redraw = (page, state, ...lives) => render(page, { reads: lives.map(live => ({ state, live })) });
const BOTH = [["Stable", "skills"], ["Canary", "canary/skills"]].map(([channel, folder]) => [channel, fs.readFileSync(path.join(ROOT, folder, "hub/templates/dashboard.html"), "utf8")]);
for (const [channel, page] of BOTH) {
  test(`${channel}: a Claude app page whose sync is gone keeps its to-do and its links, and says that the sync stopped and how to get it back`, async () => {
    for (const [lang, stopped, ask] of [["en", /sync has stopped/, /Ask the hub to start the sync again/], ["ko", /동기화가 멈춰/, /허브에게 동기화를 다시 시작해 달라고/]]) {
      const all = { state: { ...HELD(lang), runtime: "claude-app" }, live: HELD_LIVE, archive: HELD_ARCHIVE }, draw = (...reads) => render(page, { reads });
      const before = await draw(all), t = before.table[lang], wait = [`${t.kWait} P1`], late = t.hubLag(2, undefined, t.minAgo(20));
      assert.deepStrictEqual([todoRows(before.html), before.html.includes(LINK)], [wait, true], lang + ": while the sync runs");
      const { html } = await draw(all, {});
      assert.deepStrictEqual([todoRows(html), html.includes(LINK)], [wait, true], lang + ": the rows and the links it had");
      const [bar, ...more] = bars(html);
      assert.ok(stopped.test(bar) && ask.test(bar) && !more.length, `${lang}: one notice of its own: ${[bar, ...more].join(" | ")}`);
      assert.deepStrictEqual(nowRows(html).filter(x => x.live).map(x => x.id), [], lang + ": no worker counts as running from the last reading");
      // A sync that ends between two files of one reading leaves the page as one that ended before it.
      for (const half of [{ state: all.state }, { state: all.state, archive: all.archive }])
        assert.strictEqual((await draw(all, half, {})).html, html, `${lang}: gone after ${Object.keys(half).join(" and ")}`);
      // A state.js that does not load, or holds half a file, while the others load is a file being edited; and a closed run's sync ended on purpose.
      for (const state of [undefined, null]) assert.deepStrictEqual(bars((await draw(all, { ...all, state })).html), [late, t.stateBroken], lang + ": the hub edits state.js");
      // While state.js cannot be read the sync serves no file, but it still answers: that is the last good screen, and no stopped sync.
      const kept = await render(page, { reads: [all, {}], fetch: async () => ({ ok: false, status: 404 }) });
      assert.deepStrictEqual([bars(kept.html), todoRows(kept.html), kept.html.includes(LINK)], [[late, t.stateBroken], wait, true], lang + ": a sync that answers 404");
      assert.deepStrictEqual(nowRows(kept.html).filter(x => x.live).map(x => x.id), ["P2"], lang + ": what it had, as it was");
      const closed = { ...all, state: { ...all.state, closed: true } };
      assert.ok(!stopped.test(bars((await draw(closed, {})).html).join()), lang + ": closed");
      // An Orca hub's page is a file: a folder that is gone is no stopped sync.
      assert.deepStrictEqual(bars((await draw({ ...all, state: HELD(lang) }, {})).html), [t.stateBroken], lang + ": Orca");
    }
  });

  test(`${channel}: a Claude app page whose sync is gone says in the header how old its last reading is, where it had one`, async () => {
    for (const lang of ["en", "ko"]) {
      const state = { ...HELD(lang), runtime: "claude-app" }, said = html => [...html.matchAll(/<svg class="radar (\w*)"[^>]*aria-label="([^"]*)".*?<\/svg><b class="(\w*)">([^<]*)<\/b>/g)].map(m => m.slice(1));
      const gone = async (...reads) => { const { html, table } = await render(page, { reads: [...reads, {}] }), t = table[lang]; assert.deepStrictEqual(bars(html), [t.syncGone], lang + ": the notice"); return [said(html), t]; };
      // The header and the line that stays on top hold the same signal.
      const twice = word => [["lost", word, "lost", word], ["lost", word, "lost", word]];
      for (const m of [1, 12]) { const [is, t] = await gone({ state, live: { ...HELD_LIVE, at: ago(m) } }); assert.deepStrictEqual(is, twice(t.syncLost(m)), `${lang}: last read ${m} min ago`); }
      for (const [why, live] of [["no reading at all", undefined], ["a reading without its time", { ...HELD_LIVE, at: "" }]]) { const [is, t] = await gone({ state, live }); assert.deepStrictEqual(is, twice(t.syncOff), `${lang}: ${why}`); }
    }
  });

  test(`${channel}: a Claude app page that read closed: true and then loses its server says that the hub closed, and keeps what it shows`, async () => {
    for (const [lang, closes, wrong] of [["en", /^This hub is closed/, /sync has stopped|start the sync|editing the file/], ["ko", /^이 허브는 닫혔습니다/, /동기화가 멈춰|동기화를 다시|고치는 중/]]) {
      const all = { state: { ...HELD(lang), runtime: "claude-app", closed: true }, live: HELD_LIVE, archive: HELD_ARCHIVE }, draw = (...reads) => render(page, { reads });
      const served = await draw(all);
      assert.deepStrictEqual(bars(served.html), [], lang + ": while the closed hub's sync still serves the page");
      const { html } = await draw(all, {}), [bar, ...more] = bars(html);
      assert.ok(closes.test(bar) && !wrong.test(bar) && !more.length, `${lang}: ${[bar, ...more].join(" | ")}`);
      assert.deepStrictEqual([html.includes(LINK), todoRows(html)], [true, todoRows(served.html)], lang + ": the links and rows it had");
      // The server can end between two files of one reading.
      assert.deepStrictEqual(bars((await draw(all, { state: all.state })).html), [bar], lang + ": gone after state.js");
      // The hub closed while the page was open: the last reading before the server ended is the one that counts.
      assert.deepStrictEqual(bars((await draw({ ...all, state: { ...all.state, closed: false } }, all, {})).html), [bar], lang + ": closed while the page was open");
    }
  });

  test(`${channel}: with a stopped sync no button opens a session, and a to-do still names its terminal`, async () => {
    const at = async live => (await render(page, { states: [HELD("en")], live: { ...HELD_LIVE, ...live } })).html, ids = html => [...html.matchAll(/<button [^>]*data-focus="(\w+)"[^>]*>/g)].map(m => [m[1], (/class="([\w-]+)/.exec(m[0]) || [])[1]].join(" ")).sort();
    assert.deepStrictEqual(ids(await at()), ["P1 send", "P1 sess", "P1 sess", "P1 wn-id", "P2 sess", "P2 sess", "P2 wn-id"], "a fresh one: the to-do, each card's id and title, each agent");
    const html = await at({ at: ago(10) });
    assert.deepStrictEqual(ids(html), []);
    assert.ok(html.includes("<code>term_p1</code>") && cardOf(html, "P1").includes("<b>P1</b>") && cardOf(html, "P1").includes("Title P1"), "the terminal, the id and the title stay as text");
    const again = await redraw(page, HELD("en"), HELD_LIVE, { ...HELD_LIVE, at: ago(10) }, HELD_LIVE);
    assert.strictEqual(ids(again.html).length, 7, "they come back with the first reading of a sync that runs again");
  });

  test(`${channel}: with a stopped sync no warning says that the hub has not handled a worker's message`, async () => {
    for (const lang of ["ko", "en"]) {
      const s = HELD(lang), draw = async (...lives) => { const r = await redraw(page, s, ...lives); return r.html.includes(r.table[lang].hubLag(2, undefined, r.table[lang].minAgo(20))); };
      assert.strictEqual(await draw(HELD_LIVE), true, lang + ": a live sync and a late hub");
      for (const [why, live] of [["stopped", { ...HELD_LIVE, at: ago(12) }], ["stopped while the hub worked", { ...HELD_LIVE, at: ago(12), hubSession: { state: "working", since: ago(15), say: "Reading" } }], ["missing", undefined]])
        assert.deepStrictEqual([await draw(live), await draw(HELD_LIVE, live), await draw(HELD_LIVE, live, HELD_LIVE)], [false, false, true], `${lang}: ${why}, and back once the sync runs again`);
      const app = { state: { ...s, runtime: "claude-app" }, live: HELD_LIVE }, gone = await render(page, { reads: [app, {}] });
      assert.ok(!gone.html.includes(gone.table[lang].hubLag(2, undefined, gone.table[lang].minAgo(20))), lang + ": gone with the Claude app's page");
    }
  });

  // No page test measures a width: these rules let the header's line break where a long error stands in it, and the error itself.
  test(`${channel}: a long sync error wraps in the header, so that a narrow window does not scroll sideways`, () => {
    for (const rule of [/\n\.pulse \{ display: flex; flex-wrap: wrap;/, /\n\.sync \{ display: inline-flex; flex-wrap: wrap;/, /\nmain \.pill \{[^}]* white-space: normal; \}/, /\nbody \{[^}]* overflow-wrap: anywhere;/])
      assert.match(page, rule);
  });
}

test("a PR that gh could not read keeps its CI pill, muted, with the time it was read", async () => {
  const pills = async prs => { const r = await render(current(), { states: [QUIET], live: { at: ago(0.2), workers: working(1), prs } }); return [cardOf(r.html, "C1"), r.table.en]; };
  const [kept, t] = await pills({ C1: { pr: 9, ci: "fail", fail: 1, stale: true, at: ago(3) } });
  assert.ok(kept.includes(`<span class="pill idle">${t.ciRead(t.ciFail(1), t.minAgo(3))}</span>`), kept);
  const [noTime] = await pills({ C1: { pr: 9, ci: "pass", stale: true } });
  assert.ok(noTime.includes(`<span class="pill idle">${t.ciPass}</span>`), "an entry without its time is still muted");
  const [fresh] = await pills({ C1: { pr: 9, ci: "pass", at: ago(1) } });
  assert.ok(fresh.includes(`<span class="pill good">${t.ciPass}</span>`), "a fresh answer is in its colour, without an age");
});

test("the header counts the sync's errors and holds all of them in its tooltip", async () => {
  const meta = async errors => { const r = await render(current(), { states: [QUIET], live: { at: ago(0.2), errors } }); return [headerOf(r.html), r.table.en]; };
  const [three, t] = await meta(["gh pr view 9: HTTP 502", "orca <ps>: down", "third"]);
  assert.ok(three.includes(`<span class="pill watch" title="gh pr view 9: HTTP 502\norca &lt;ps&gt;: down\nthird">${t.syncErrN(3, "gh pr view 9: HTTP 502")}</span>`), three);
  const [one] = await meta(["only"]);
  assert.ok(one.includes(`title="only">${t.syncErr("only")}</span>`), one);
  const [none] = await meta([]);
  assert.ok(!none.includes(t.syncErr("")), "no error, no pill");
});

// Each worker's live line stands once in Worker activity and once on its card. canary.test.cjs says which workers are listed.
test("a worker's sentence is in its line and on its card alone, and the log has a section of its own", async () => {
  for (const lang of ["ko", "en"]) {
    const r = await renderVariant(current(), FRESH, lang), t = r.table[lang];
    const log = html => html.slice(html.indexOf(`<section class="sec" aria-label="${t.logH}">`));
    assert.ok(log(r.html).length > 1 && log(r.html).includes("started"), lang + ": the log, last on the page");
    assert.strictEqual(nowRows(r.html).filter(x => x.id === "A7").length, 0, lang + ": a cleaned-up worker is gone");
    assert.strictEqual(r.html.split("Looking.").length - 1, 2, lang + ": a worker's sentence is in its working-now line and on its card, nowhere else");
    const empty = await render(current(), { states: [{ ...SAMPLE, lang, workers: [], log: [] }], live: undefined });
    assert.ok(log(empty.html).includes(`<li>${t.noneYet}</li>`), lang + ": an empty log says so");
  }
});

// A held item in another owner's lane has no to-do row, and its card, which went by the status, left the words out (#245).
test("the words of a hold show once: in the to-do row that has them, on the card of any other item", async () => {
  const own = (id, status, more) => item(id, status, { base: "main", hold: `until ${id}-day`, ...more });
  const lanes = [{ name: "mine", countsAsPr: true, items: [own("A1", "active"), own("A2", "walk", { walkthrough: "A2-w1" }), own("A3", "ready", { pr: 3 }), own("A4", "ready", { pr: 4, base: "feat/x" }), own("A5", "blocked"), own("A6", "active"), own("A7", "merged", { pr: 7 })] },
    { name: "theirs", countsAsPr: false, items: [own("X1", "walk", { walkthrough: "X1-w1" }), own("X2", "ready", { pr: 9 })] }];
  const decisions = [{ id: "CODE-A6", status: "open", text: "A6: a change.", options: ["Approve", "Ask for changes"], items: ["A6"] }];
  for (const autonomy of ["very-low", "medium", "high"]) {
    const { html } = await render(current(), { states: [{ ...SAMPLE, lang: "en", autonomy, ask: "", needs: [], workers: [], lanes, decisions }], live: { at: ago(0.2) } });
    const n = Object.fromEntries(lanes.flatMap(l => l.items).map(i => [i.id, html.split(i.hold).length - 1]));
    assert.deepStrictEqual(n, { A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 0, X1: 1, X2: 1 }, autonomy);
  }
});

// After the developer's own click the card said "Worker question · hub not updated", and a banner counted a worker's message.
const OWN = [["K1: page answer", "Run sync.cjs --feedback for this hub. This is a local inbox notice, not a worker question. No reply needed."],
  ["A2-w1: walkthrough feedback", "Run sync.cjs --feedback for this hub. This is a local inbox notice, not a worker question. No reply needed."],
  ["A2: page answer", "Run sync.cjs --feedback for this hub. This is a local inbox notice, not a worker question. No reply needed."],
  ["A2: approval decided (WALK-A2-w1)", "The developer decided in the page, or closed it. The hub's own script sent this, not a worker: it needs no reply."],
  ["A2: code review decided", "The developer decided in the page, or it closed. The hub's own script sent this, not a worker: it needs no reply."],
  ["A2: review done", "The hub's own reviewer sent this, not a worker: it needs no reply. Its answer follows."]];
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]])
  test(`${channel}: the developer's own click or decision is no worker's question, and a real one beside it still shows`, async () => {
    const { pending } = require(path.join(ROOT, folder, "hub/templates/sync.cjs")), html = fs.readFileSync(path.join(ROOT, folder, "hub/templates/dashboard.html"), "utf8");
    const msg = (subject, body, o = {}) => ({ type: "question", from_handle: "term_hub", subject, body, payload: null, created_at: ago(5), ...o });
    const workers = { result: { workers: [{ dispatchId: "ctx_1", terminal: "term_worker" }] } };
    const hub = (...messages) => pending({ ...SAMPLE, lastMsgId: "" }, { result: { messages: messages.map((m, k) => ({ id: `m${k}`, sequence: k + 1, ...m })) } }, workers, null, new Set(["A2"]), {});
    const own = OWN.map(m => msg(...m)), asked = msg("Question", "Which limit?", { from_handle: "dispatch:ctx_1", payload: JSON.stringify({ dispatchId: "ctx_1" }) });
    assert.deepStrictEqual([hub(...own).count, hub(...own).items, hub(...own).oldestAt], [0, {}, null]);
    // The words alone make no notice: not in a worker's subject, and not in a whole copy that its terminal or its dispatch sent.
    for (const m of [asked, msg("A2: page answer", "The page shows no answer. What now?"), msg("A2: page answer is empty", OWN[2][1]), msg(...OWN[2], { from_handle: "term_worker" }), msg(...OWN[2], { from_handle: "dispatch:ctx_1" })])
      assert.strictEqual(hub(...own, m).count, 1, m.subject);
    const S = { ...SAMPLE, workers: [{ ...SAMPLE.workers[0], dispatch: "ctx_1" }] };
    const real = pending(S, { result: { messages: [...own, asked].map((m, k) => ({ id: `m${k}`, sequence: k + 1, ...m })) } }, workers, null, new Set(["A2"]), {});
    for (const [lang, question, banner] of [["en", "Worker question", /not yet in the hub \(oldest/], ["ko", "작업자 질문", /허브가 아직 반영하지 않은/]]) {
      const draw = async h => (await render(html, { states: [{ ...S, lang }], live: { ...LIVE, at: ago(0.1), hub: h } })).html;
      const quiet = await draw(hub(...own)), loud = await draw(real);
      assert.ok(!quiet.includes(question) && !banner.test(quiet), `${lang}: ${question}`);
      assert.ok(loud.includes(question) && banner.test(loud), `${lang}: a real question`);
    }
  });

// Text the developer had selected was gone within half a minute: each redraw replaces the elements it stands in. A page whose text nodes
// are the words between the tags, with the parts of a document a selection needs; `at` moves the page's clock.
// The texts of a page, each with the elements it stands in, as far as the page's selectors need them: tags, classes, the start of an
// attribute, and steps down.
function textsOf(html) {
  const one = (e, q) => q.match(/\[[^\]]*\]|[.#]?[\w-]+/g).every(x => x[0] === "." ? e.cls.includes(x.slice(1)) : x[0] === "#" ? e.id === x.slice(1) : x[0] === "[" ? (([, name, start = ""]) => (e.getAttribute(name) ?? "\0").startsWith(start))(x.match(/^\[([\w-]+)(?:\^="(.*)")?\]$/)) : e.tag === x);
  const fits = (e, steps) => { const q = steps.at(-1), rest = steps.slice(0, -1); if (!one(e, q)) return false; if (!rest.length) return true;
    if (rest.at(-1) === ">") return !!e.up && fits(e.up, rest.slice(0, -1)); for (let u = e.up; u; u = u.up) if (fits(u, rest)) return true; return false; };
  const out = [], element = (tag, attrs, up) => ({ tag, id: (attrs.match(/ id="([^"]*)"/) || [])[1] || "", cls: ((attrs.match(/ class="([^"]*)"/) || [])[1] || "").split(" "), up, texts: [], all: [],
    getAttribute: name => (attrs.match(new RegExp(` ${name}="([^"]*)"`)) || [])[1] ?? null, get textContent() { return this.texts.join(""); }, matches(q) { return q.split(", ").some(x => fits(this, x.split(" "))); },
    closest(q) { for (let e = this; e; e = e.up) if (e.matches(q)) return e; return null; }, querySelector(q) { return this.all.find(e => e.matches(q)) || null; } });
  let at = null;
  for (const [, close, tag, attrs, data] of html.matchAll(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|[^">])*)>|([^<]+)/gi)) {
    if (data) { out.push({ data, parentElement: at }); for (let e = at; e; e = e.up) e.texts.push(data); }
    else if (close) { let e = at; while (e && e.tag !== tag) e = e.up; if (e) at = e.up; }
    else { const e = element(tag, attrs, at); for (let x = at; x; x = x.up) x.all.push(e); if (!attrs.endsWith("/") && !/^(input|br|img|hr)$/.test(tag)) at = e; }
  }
  return out;
}
async function selectable(html, state, live) {
  // after: an element behind #app, as the page's scroll bars are. A redraw takes the end of a selection that stands in #app, and leaves the other one.
  const after = {}, all = () => app.textContent.length, before = (n, o) => n === after ? all() : n === app ? (o ? all() : 0) : app.nodes.slice(0, app.nodes.indexOf(n)).reduce((sum, x) => sum + x.data.length, 0) + o;
  const app = { nodes: [], draws: 0, html: "", get innerHTML() { return this.html; }, querySelector: () => null, querySelectorAll: () => [], contains: n => n === app || app.nodes.includes(n),
    get childNodes() { return this.nodes; }, get textContent() { return this.nodes.map(n => n.data).join(""); },
    set innerHTML(v) { this.html = v; this.draws++; if (sel.range && app.contains(sel.range.startContainer)) { sel.range.setStart(app, 0); if (app.contains(sel.range.endContainer)) sel.range = null; } this.nodes = textsOf(v); } };
  const newRange = () => ({ setStart(n, o) { this.startContainer = n; this.startOffset = o; }, setEnd(n, o) { this.endContainer = n; this.endOffset = o; }, selectNodeContents(n) { this.setStart(n, 0); this.setEnd(n, 1); },
    get commonAncestorContainer() { return this.startContainer === this.endContainer ? this.startContainer : this.endContainer === after ? {} : app; }, get collapsed() { return !this.toString(); },
    cloneRange() { const r = newRange(); r.setStart(this.startContainer, this.startOffset); r.setEnd(this.endContainer, this.endOffset); return r; }, toString() { return app.textContent.slice(before(this.startContainer, this.startOffset), before(this.endContainer, this.endOffset)); } });
  const sel = { range: null, get rangeCount() { return this.range ? 1 : 0; }, get isCollapsed() { return !this.range; }, getRangeAt() { return this.range; }, removeAllRanges() { this.range = null; }, addRange(r) { this.range = r; }, toString() { return this.range ? this.range.toString() : ""; } };
  const every = [], page = { app, after, sel, live, state, every, clock: 0, run: code => vm.runInContext(code, ctx) };
  const ctx = { console, queueMicrotask, setInterval: (fn, ms) => every.push({ fn, ms }), setTimeout() {}, addEventListener() {}, getSelection: () => sel, performance: { now: () => page.clock }, fetch: async () => { throw new TypeError("Failed to fetch"); } };
  ctx.window = ctx;
  ctx.document = { title: "", visibilityState: "visible", documentElement: { style: {} }, getElementById: k => k === "app" ? app : null, createElement: () => ({ remove() {} }), addEventListener() {}, createRange: newRange,
    createTreeWalker: () => { let k = 0; return { nextNode: () => app.nodes[k++] || null }; },
    head: { appendChild(el) { const f = el.src.split("?")[0], v = f === "state.js" ? page.state : f === "live.js" ? page.live : undefined;
      queueMicrotask(() => { if (v === undefined) return el.onerror(); ctx[f === "state.js" ? "HUB_STATE" : "HUB_LIVE"] = structuredClone(v); el.onload(); }); } } };
  vm.createContext(ctx);
  ctx.now = () => NOW + page.clock;
  vm.runInContext("Date.now = () => now(); Math.random = () => 0;", ctx);
  const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  vm.runInContext(scriptOf(html), ctx);
  await settle();
  // The nth text that holds the words, selected as a drag over them would.
  page.select = (words, nth = 0) => { const n = app.nodes.filter(x => x.data.includes(words))[nth], r = newRange(), o = n.data.indexOf(words); r.setStart(n, o); r.setEnd(n, o + words.length); sel.range = r; return n; };
  page.read = async sec => { page.clock = sec * 1000; every.find(x => x.ms === 5000).fn(); await settle(); };
  return page;
}
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]]) {
  const html = () => fs.readFileSync(path.join(ROOT, folder, "hub/templates/dashboard.html"), "utf8");
  const EN = { ...SAMPLE, lang: "en", summary: ["The night hours are one function now.", "A second fact."] }, open = () => selectable(html(), EN, { at: ago(0) });

  test(`${channel}: a redraw waits while text is selected, and what changed meanwhile is drawn once the selection ends`, async () => {
    const p = await open();
    await p.read(35);
    assert.strictEqual(p.app.draws, 2, "nothing selected: the ages are drawn again");
    p.select("night hours");
    await p.read(40); await p.read(75);
    assert.strictEqual(p.app.draws, 2, "nothing changed: nothing is written");
    assert.strictEqual(p.sel.toString(), "night hours");
    p.state = { ...EN, summary: ["News.", ...EN.summary] };
    await p.read(80);
    assert.strictEqual(p.app.draws, 2, "a change waits too");
    p.sel.removeAllRanges();
    await p.read(85);
    assert.strictEqual(p.app.draws, 3);
    assert.ok(p.app.innerHTML.includes("News."), "the change is not lost");
  });

  test(`${channel}: a selection left on the page holds the redraws for two minutes, and each one after that keeps it`, async () => {
    const p = await open(), old = p.select("night hours");
    await p.read(5);
    p.state = { ...EN, summary: ["News.", ...EN.summary] };
    await p.read(120);
    assert.ok(!p.app.innerHTML.includes("News."), "not yet");
    await p.read(126);
    assert.ok(p.app.innerHTML.includes("News."), "drawn with the text still selected");
    assert.strictEqual(p.sel.toString(), "night hours");
    assert.ok(p.sel.range.startContainer !== old && p.app.contains(p.sel.range.startContainer), "in the new element");
    const draws = p.app.draws;
    await p.read(160);
    assert.strictEqual(p.app.draws, draws + 1, "the same selection holds no second time");
    assert.strictEqual(p.sel.toString(), "night hours");
    // A short text that stands in many places comes back where it was, and not on another when its own is gone.
    p.state = { ...EN, summary: ["Rows: A2.", "Ends."] };
    await p.read(165);
    p.sel.removeAllRanges(); await p.read(170);
    const row = p.select("A2", p.app.nodes.filter(n => n.data.includes("A2")).findIndex(n => n.data === "Rows: A2."));
    assert.strictEqual(row.data, "Rows: A2.");
    await p.read(175);
    p.state = { ...EN, summary: ["Before.", "Rows: A2.", "Ends."] };
    await p.read(300);
    assert.deepStrictEqual([p.sel.toString(), p.sel.range.startContainer.data], ["A2", "Rows: A2."]);
    p.state = { ...EN, summary: ["Ends."] };
    await p.read(305);
    assert.strictEqual(p.sel.toString(), "", "its own text is gone, and no other is selected in its place");
  });

  // Three clicks on the last row of the page: Chrome ends the selection at the start of the element behind #app, and a redraw stretched it to the whole page.
  test(`${channel}: a selection that ends behind the last row waits and is kept as any other`, async () => {
    const p = await open(), last = p.app.nodes.at(-1).data;
    p.select(last, p.app.nodes.filter(n => n.data.includes(last)).length - 1);
    p.sel.range.setEnd(p.after, 0);
    await p.read(35);
    assert.deepStrictEqual([p.app.draws, p.sel.toString()], [1, last], "nothing changed: nothing is written");
    p.state = { ...EN, summary: ["News.", ...EN.summary] };
    await p.read(160);
    assert.deepStrictEqual([p.app.innerHTML.includes("News."), p.sel.toString()], [true, last], "drawn, with the same text selected");
  });

  test(`${channel}: a selection whose text is gone after the redraw leaves nothing selected, and all of the page stays all of it`, async () => {
    const p = await open(), last = p.app.nodes.at(-1).data;
    p.select(last, p.app.nodes.filter(n => n.data.includes(last)).length - 1);
    p.sel.range.setEnd(p.after, 0);
    await p.read(5);
    p.state = { ...EN, log: ["12:00 another"] };
    await p.read(130);
    assert.ok(p.app.innerHTML.includes("12:00 another"));
    assert.strictEqual(p.sel.toString(), "", "not the whole page in its place");
    await p.read(135);
    p.select(p.app.nodes[0].data);
    p.sel.range.setEnd(p.after, 0);
    await p.read(140);
    for (const [sec, fact] of [[270, "Newer."], [275, "Newest of all."]]) {
      p.state = { ...EN, summary: [fact] };
      await p.read(sec);
      assert.ok(p.app.innerHTML.includes(fact));
      assert.strictEqual(p.sel.toString(), p.app.textContent, fact);
    }
  });

  // The value is the page's own and goes on; the selection was dropped with the old one.
  test(`${channel}: a selection with an age or a number in it is kept with the new value, and never moves to another row`, async () => {
    const row = (id, more) => ({ lane: "base", item: id, worktree: `wt-${id.toLowerCase()}`, state: "coding", tone: "active", ...more });
    const state = text => ({ ...EN, decisions: [{ id: "Q3", status: "answered", text, answer: "hub" }], workers: [row("A2"), row("A9")] });
    const live = (sec, a2, a9) => ({ at: ago(-sec / 60), workers: { A2: { state: "working", say: "Reading the rules", at: ago(a2) }, A9: { state: "working", say: "Reading the rules", at: ago(a9) } } });
    const p = await selectable(html(), state("Of the night hours 5 tests pass today."), live(0, 4, 2));
    const nodes = () => p.app.nodes, ages = () => nodes().filter(n => /^\d+ min ago$/.test(n.data));
    const a2 = ages().findIndex(n => n.data === "4 min ago"), count = ages().length;
    // The other worker's age is now what this one's was: the row decides, not the value.
    p.select("4 min ago");
    await p.read(5);
    p.live = live(126, 4, 2);
    await p.read(126);
    assert.strictEqual(ages().length, count);
    assert.strictEqual(p.sel.toString(), "6 min ago");
    assert.strictEqual(ages().indexOf(p.sel.range.startContainer), a2, "in the same row");
    p.sel.removeAllRanges(); await p.read(130);
    p.select("hours 5 tests");
    await p.read(135);
    p.state = state("Of the night hours 12 tests pass today.");
    p.live = live(260, 4, 2);
    await p.read(260);
    assert.strictEqual(p.sel.toString(), "hours 12 tests");
    // Several texts, with ages between the ends.
    const from = nodes().find(n => n.data === "6 min ago" || n.data === "8 min ago"), to = nodes().findLast(n => n.data.includes("11:50 started") || n.data === "started");
    p.sel.range.setStart(from, 0); p.sel.range.setEnd(to, to.data.length);
    const was = p.sel.toString();
    await p.read(265);
    p.live = live(400, 4, 2);
    await p.read(400);
    assert.notStrictEqual(p.sel.toString(), was, "the ages went on");
    assert.strictEqual(p.sel.toString().replace(/\d+ min ago/g, "AGE"), was.replace(/\d+ min ago/g, "AGE"));
    // The digits of an id name another thing.
    p.sel.removeAllRanges(); p.state = state("Of the night hours see A2 for the rest."); await p.read(405);
    p.select("see A2 for");
    await p.read(410);
    p.state = state("Of the night hours see A3 for the rest.");
    await p.read(540);
    assert.ok(p.app.innerHTML.includes("see A3 for"));
    assert.strictEqual(p.sel.toString(), "");
  });

  // Every row shows an age, and they share most of their words: with its own row gone the selection went to a count or to another worker's age.
  test(`${channel}: a selected age never leaves its row, also when the row is gone or only a part of the age is selected`, async () => {
    const worker = id => ({ lane: "base", item: id, worktree: `wt-${id.toLowerCase()}`, path: `/w/wt-${id.toLowerCase()}`, state: "coding", tone: "active" });
    const lanes = status => [{ name: "base", countsAsPr: true, items: [item("A2", status, { phases: status === "merged" ? 8 : 2 }), item("A9", "active")] }];
    const state = (status, ...ids) => ({ ...EN, ask: "", needs: [], decisions: [], lanes: lanes(status), workers: ids.map(worker) });
    const live = (sec, ages) => ({ at: ago(-sec / 60), workers: Object.fromEntries(Object.entries(ages).map(([id, m]) => [id, { state: "working", say: "Reading the rules of the repo", at: ago(m) }])) });
    const ids = n => { const row = n.parentElement.closest("li, .node, .wn-row"); return row && row.querySelector(".stub b, .id b, .wn-id").textContent; };
    const count = (await selectable(html(), state("active", "A2", "A9"), live(0, { A2: 4, A9: 10 }))).app.nodes.filter(n => n.data === "4 min ago").length;
    assert.ok(count >= 2, "in the list of workers and on the card");
    for (let nth = 0; nth < count; nth++) for (const [name, words, ages, next, end] of [
      ["the worker is gone", "4 min ago", { A2: 4, A9: 10 }, state("active", "A9"), { A9: 10 }],
      ["the item merged", "4 min ago", { A2: 4, A9: 10 }, state("merged", "A9"), { A9: 10 }],
      ["a part of the age", "4 min", { A2: 4, A9: 2 }, null, { A2: 4, A9: 2 }]]) {
      const p = await selectable(html(), state("active", "A2", "A9"), live(0, ages)), n = p.select(words, nth);
      assert.strictEqual(ids(n), "A2");
      await p.read(5);
      if (next) p.state = next;
      p.live = live(130, end);
      await p.read(130);
      assert.ok(p.app.nodes.some(x => x.data === (next ? "12 min ago" : "4 min ago")), "drawn");
      assert.strictEqual(p.sel.toString(), "", `${name}, place ${nth}`);
    }
  });

  // Each place shows a value beside another row that is drawn in the same words. What was selected is gone after the redraw, and the other row
  // stays: the selection went there. `on` finds the text the selection starts in.
  const W = (id, say, m) => ({ [id]: { state: "working", say, at: ago(m) } }), base = { ...EN, ask: "", needs: [], decisions: [], log: [], summary: [] };
  const two = (status, a = "A2", b = "A9") => [{ name: "base", countsAsPr: true, items: [item(a, status, { phases: status === "merged" ? 8 : 2 }), item(b, "active")] }];
  const wk = id => ({ lane: "base", item: id, worktree: `wt-${id}`, path: `/w/${id}`, state: "coding", tone: "active" });
  const pair = (say2, say9) => ({ workers: { ...(say2 && W("A2", say2, 4)), ...W("A9", say9, 10) } });
  const waits = (...ms) => ({ workers: { A2: { state: "waiting", at: ago(1), waits: ms.map(([terminal, m]) => ({ terminal, wait: { since: NOW - m * 60000 } })) } } });
  const sent = (...of) => ({ walk: { port: 4567, token: "a".repeat(32) }, answers: of.map(([k, m]) => ({ kind: "note", ref: `need:${k}`, option: "no", at: ago(m) })) });
  const active = { ...base, lanes: two("active"), workers: [wk("A2"), wk("A9")] }, merged = { ...base, lanes: two("merged"), workers: [wk("A9")] };
  const dec = (id, text) => ({ id, status: "answered", text, answer: "hub" });
  for (const [name, words, on, s0, l0, s1, l1, there] of [
    ["a part of a prompt's wait, and the prompt is answered", "4 min", "Waiting for input 4 min", active, waits(["t1", 4], ["t2", 10]), null, waits(["t2", 10]), "Waiting for input 12 min"],
    ["the number of a prompt's wait", "4", "Waiting for input 4 min", active, waits(["t1", 4], ["t2", 10]), null, waits(["t2", 10]), "Waiting for input 12 min"],
    ["all of a prompt's wait", "Waiting for input 4 min", "Waiting for input 4 min", active, waits(["t1", 4], ["t2", 10]), null, waits(["t2", 10]), "Waiting for input 12 min"],
    ["the age of an answer, and the next to-do takes the number of the first", "4 min ago", " · 4 min ago", { ...base, needs: ["Log in to the first server.", "Log in to the other server."] }, "first", { ...base, needs: ["Log in to the other server."] }, "other", " · 12 min ago"],
    ["a number a worker says, and the item merges", "3", "Running the tests, 3 of 8", active, pair("Running the tests, 3 of 8 files done", "Running the tests, 5 of 8 files done"), merged, pair("", "Running the tests, 5 of 8 files done"), "Running the tests, 5 of 8"],
    ["a number a worker says, and only its sentence changes", "3", "Running the tests, 3 of 8", active, pair("Running the tests, 3 of 8 files done", "Running the tests, 5 of 8 files done"), null, pair("Opening the change", "Running the tests, 5 of 8 files done"), "Running the tests, 5 of 8"],
    ["an id that is a number", "646", "646", { ...base, lanes: two("active", "646", "647") }, {}, { ...base, lanes: [{ name: "base", countsAsPr: true, items: [item("647", "active")] }] }, {}, "647"],
    ["a number in a log entry", "Round 2", "Round 2", { ...base, log: ["10:15 · Round 2 of the review", "10:15 · Round 3 of the review"] }, {}, { ...base, log: ["10:15 · Round 3 of the review"] }, {}, "Round 3"],
    ["a number in a decision", "80 rows", "80 rows", { ...base, decisions: [dec("D2", "The page shows 80 rows at most."), dec("D1", "The page shows 50 rows at most.")] }, {}, { ...base, decisions: [dec("D1", "The page shows 50 rows at most.")] }, {}, "50 rows"],
    ["a plain word beside a number", "unit", "12 unit tests", active, pair("Running the 12 unit tests of the repo", "Running the 7 unit tests of the repo"), merged, pair("", "Running the 7 unit tests of the repo"), "7 unit tests"],
    ["a plain word between numbers", "tests,", "Ran 12 tests,", active, pair("Ran 12 tests, 3 failed, 2 to go", "Ran 7 tests, 1 failed, 4 to go"), merged, pair("", "Ran 7 tests, 1 failed, 4 to go"), "Ran 7 tests,"]])
    test(`${channel}: a selection does not go to another row: ${name}`, async () => {
      const liveOf = (l, sec) => ({ ...(typeof l === "string" ? sent([l === "first" ? s0.needs[0] : s0.needs[1], l === "first" ? 4 : 10], ...(l === "first" ? [[s0.needs[1], 10]] : [])) : l), at: ago(-sec / 60) });
      const start = async () => selectable(html(), s0, liveOf(l0, 0)), places = (await start()).app.nodes.filter(n => n.data.includes(on)).length;
      assert.ok(places, "on the page");
      for (let nth = 0; nth < places; nth++) {
        const p = await start(), n = p.app.nodes.filter(x => x.data.includes(on))[nth], o = n.data.indexOf(words, n.data.indexOf(on));
        p.select(words); p.sel.range.setStart(n, o); p.sel.range.setEnd(n, o + words.length);
        assert.strictEqual(p.sel.toString(), words);
        await p.read(5);
        if (s1) p.state = s1;
        p.live = liveOf(l1, 130);
        await p.read(130);
        assert.ok(p.app.nodes.some(x => x.data.includes(there)), "the other row is drawn");
        assert.strictEqual(p.sel.toString(), "", `place ${nth} of ${places}`);
      }
    });

  // A new entry changes what stands around the older ones; the entry itself is the same.
  test(`${channel}: a long text with a number in it stays selected when only what stands around it changed`, async () => {
    const said = "10:15 · All 12 tests of the night hours pass now", p = await selectable(html(), { ...EN, log: [said, "10:00 · Started"] }, { at: ago(0) });
    p.select("All 12 tests of the night hours pass now");
    await p.read(5);
    p.state = { ...EN, log: ["10:40 · A2 is in review", said, "10:00 · Started"] };
    await p.read(130);
    assert.ok(p.app.innerHTML.includes("A2 is in review"));
    assert.strictEqual(p.sel.toString(), "All 12 tests of the night hours pass now");
    // Also a short one, with a like entry above it.
    p.sel.removeAllRanges(); p.state = { ...EN, log: ["10:15 · Round 2 of the review"] }; await p.read(135);
    const old = p.select("Round 2 of the review"); await p.read(140);
    p.state = { ...EN, log: ["10:40 · Round 2 of the review", "10:15 · Round 2 of the review"] }; await p.read(270);
    assert.strictEqual(p.sel.toString(), old.data);
    assert.strictEqual(p.sel.range.startContainer, p.app.nodes.filter(n => n.data === old.data)[1], "the older entry");
  });

  // A drag from the end of the last row into the space below it: Chrome ends that selection behind #app too.
  test(`${channel}: a selection without a character at the end of the page does not grow to the whole page`, async () => {
    for (const inside of [n => [n, n.data.length], (_, app) => [app, app.childNodes.length]]) {
      const p = await open(), last = p.app.nodes.at(-1);
      p.select(last.data);
      p.sel.range.setStart(...inside(last, p.app)); p.sel.range.setEnd(p.after, 0);
      assert.strictEqual(p.sel.toString(), "");
      await p.read(5);
      p.state = { ...EN, summary: ["News.", ...EN.summary] };
      await p.read(130);
      assert.ok(p.app.innerHTML.includes("News."));
      assert.strictEqual(p.sel.toString(), "");
    }
  });

  // An answer refused because its row changed asks for a draw in any case: until then its buttons are those of the earlier change.
  test(`${channel}: a draw the page itself asked for does not wait for a selection`, async () => {
    const p = await open();
    p.select("night hours");
    p.state = { ...EN, summary: ["News.", ...EN.summary] };
    p.run('lastKey = ""');
    await p.read(5);
    assert.ok(p.app.innerHTML.includes("News."), "drawn at once");
    assert.strictEqual(p.sel.toString(), "night hours");
  });

  test(`${channel}: the lists and titles that show in turn stand still while text is selected`, async () => {
    const p = await open(), panel = on => ({ dataset: { list: on ? "a" : "b" }, out: false, classList: { contains: () => on, add() { this.out = true; } } }), ps = [panel(true), panel(false)], title = { ...panel(true), matches: () => false };
    p.app.querySelector = q => q === ".rn-w" ? { querySelectorAll: () => ps, parentNode: { matches: () => false } } : q === ".nw-p" ? title : null;
    p.run("readShown = true");
    const turn = p.every.find(x => x.ms === 6000).fn;
    p.select("night hours"); turn();
    assert.deepStrictEqual([ps[0].classList.out, title.classList.out], [undefined, undefined], "what holds the selection stays");
    p.sel.removeAllRanges(); turn();
    assert.deepStrictEqual([ps[0].classList.out, title.classList.out], [true, true], "without one the next ones come");
  });
}
