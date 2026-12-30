"use strict";
// The signs of the dashboard's states, in Stable and in the preview: each state the page names has one sign, drawn from the set at the top of
// the page, with the words it stands for as its name. The dashboard's own script runs here in a stand-in window; the look and the motion were
// checked in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { unchannel, asPreview } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), page = dir => fs.readFileSync(path.join(ROOT, dir, "skills/hub/templates/dashboard.html"), "utf8"), PAGES = { Stable: page("."), Canary: page("canary") };
const STATUSES = ["todo", "active", "review", "walkthrough", "pr", "ready", "merged", "blocked"];

// The page over one item in each status, a worker for each, a question and a need. `ask` evaluates an expression in the page's own script.
async function open(html, { lang = "en", workers = {}, prs = {} } = {}) {
  const settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  const el = () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), now = new Date().toISOString();
  const items = STATUSES.map((status, k) => ({ id: `N${k + 1}`, title: `Item ${k + 1}`, status, phases: 2, base: "main", ...(status === "pr" || status === "ready" || status === "merged" ? { pr: 10 + k } : {}), ...(status === "blocked" ? { blocker: "No reply" } : {}) }));
  const files = { "state.js": ["HUB_STATE", { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang, title: "T", owner: "D", updatedAt: "2026-12-26 10:00", log: [], needs: [{ id: "02", text: "Ask for access" }],
    workers: items.filter(i => !["todo", "merged"].includes(i.status)).map(i => ({ item: i.id, tone: "active", state: "At it", path: `/w/${i.id}` })),
    decisions: [{ id: "K1", status: "open", text: "Which limit?", options: ["Ten", "Twenty"] }], lanes: [{ name: "Lane", countsAsPr: true, items }] }],
    "live.js": ["HUB_LIVE", { at: now, stateAt: now, prs, focus: { port: 4321, token: "ab".repeat(16) }, walk: { port: 4321, token: "ab".repeat(16) }, answers: [], workers, hubSession: { state: "working", at: now, since: now } }] };
  const ctx = { console, performance, setTimeout: () => 0, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: true, status: 204 }) };
  ctx.document = { title: "", activeElement: null, hidden: false, visibilityState: "visible", documentElement: { style: {}, lang: "" }, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { const [name, value] = files[e.src.split("?")[0]] || []; if (!name) return e.onerror(); ctx[name] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  return { html: app.innerHTML, ask: code => vm.runInContext(code, ctx) };
}
const signs = html => [...html.matchAll(/<svg class="si si-[^"]*" viewBox="0 0 256 256" (?:role="img"><title>([^<]*)<\/title>|aria-hidden="true">)(?:<use href="#ph-([a-z]+)"[^>]*\/>)+<\/svg>/g)].map(m => ({ name: m[1] || "", key: m[2], all: m[0] }));

for (const [channel, html] of Object.entries(PAGES)) {
  test(`${channel}: the set at the top of the page holds one drawing for each sign the script names, and names where they come from`, async () => {
    const drawn = [...html.matchAll(/<path id="ph-([a-z]+)" d="([^"]+)"\/>/g)], set = html.match(/<svg id="si-set"[^>]*>/)[0];
    const p = await open(html), named = JSON.parse(p.ask("JSON.stringify(Object.keys(ST_MOVE))"));
    assert.deepStrictEqual(drawn.map(m => m[1]).sort(), [...named].sort(), "a sign without a drawing draws nothing, and a drawing without a sign is dead weight");
    assert.strictEqual(new Set(drawn.map(m => m[2])).size, drawn.length, "no two signs are the same drawing");
    assert.match(set, /aria-hidden="true"/, "the set itself is nothing to read");
    assert.match(set, /width="0" height="0"/, "and takes no room");
    assert.match(html, /Phosphor Icons[^\n]*MIT License\. Copyright \(c\) 2023 Phosphor Icons/, "the licence's notice travels with the drawings");
    for (const [key, [motion, cut]] of Object.entries(JSON.parse(p.ask("JSON.stringify(ST_MOVE)")))) {
      assert.ok(motion === "" || html.includes(`.si-${motion} `), `${key}: its motion ${motion} has a rule`);
      assert.ok(cut === null || cut === "circle" || (cut.length === 4 && cut.every(n => n >= 0 && n <= 256) && cut[0] < cut[2] && cut[1] < cut[3]), `${key}: the part that moves is a box inside the drawing`);
    }
  });

  test(`${channel}: a sign has its words as its name where it stands for them, and is hidden from a reader where words stand beside it`, async () => {
    const p = await open(html);
    const named = p.ask('stIcon("merge", "Merge <now> & \\"go\\"")'), bare = p.ask('stIcon("merge")'), still = p.ask('stIcon("run", "", true)');
    assert.match(named, /^<svg class="si si-nudge" viewBox="0 0 256 256" role="img"><title>Merge &lt;now&gt; &amp; &quot;go&quot;<\/title><use href="#ph-merge"/, "the name is escaped, and is the first thing in the sign");
    assert.ok(!named.includes("aria-hidden"), "a sign that stands for words is not hidden");
    assert.match(bare, /^<svg class="si si-nudge" viewBox="0 0 256 256" aria-hidden="true"><use href="#ph-merge"/);
    assert.ok(!bare.includes("<title>"), "a sign beside its words repeats nothing");
    assert.match(still, /class="si si-slash still"/, "a sign can stand still, for a stage nothing is in");
    assert.match(p.ask('stIcon("ready", "Ready")'), /class="si si-still"/, "what is done does not move");
    assert.strictEqual(p.ask('stIcon("no-such-sign", "A <word>")'), "A &lt;word&gt;", "a state without a sign keeps its words, escaped");
    for (const key of JSON.parse(p.ask("JSON.stringify(Object.keys(ST_MOVE))"))) {
      const s = p.ask(`stIcon(${JSON.stringify(key)})`), uses = [...s.matchAll(/<use href="#ph-([a-z]+)"/g)];
      assert.ok(uses.length >= 1 && uses.length <= 3 && uses.every(u => u[1] === key), `${key}: drawn from its own drawing, once for each part`);
      assert.ok(s.includes('class="m"'), `${key}: one part is the one that moves`);
    }
  });

  test(`${channel}: every state a card's badge, a worker's activity and a to-do's kind can name has a sign, in both locales`, async () => {
    for (const lang of ["en", "ko"]) {
      const p = await open(html, { lang }), keys = new Set(JSON.parse(p.ask("JSON.stringify(Object.keys(ST_MOVE))")));
      const badge = JSON.parse(p.ask("JSON.stringify(Object.entries(T.badge).map(([k, label]) => [k, label, stKey(label)]))"));
      assert.strictEqual(badge.length, 15, "fifteen states of a card");
      for (const [k, label, key] of badge) assert.ok(keys.has(key), `${lang}: the badge ${k} (${label}) has the sign ${key}`);
      for (const [k, label, key] of JSON.parse(p.ask("JSON.stringify(Object.entries(T.activity).map(([k, label]) => [k, label, stKey(label)]))"))) assert.ok(keys.has(key), `${lang}: the activity ${k} (${label}) has the sign ${key}`);
      const kinds = JSON.parse(p.ask("JSON.stringify([T.kWait, WAIT[T.lang].permission, T.kNeed, T.kDec, T.kWalk, T.walkAsked, T.kMerge, T.kBlocked, T.hubCard.check].map(k => [k, kindKey(k)]))"));
      for (const [kind, key] of kinds) assert.ok(keys.has(key), `${lang}: the kind ${kind} has the sign ${key}`);
      assert.deepStrictEqual(kinds.map(k => k[1]), ["input", "permit", "mine", "decide", "approve", "sent", "merge", "blocked", "lost"], `${lang}: each kind its own sign`);
      assert.strictEqual(p.ask('kindIcon("<button>Open</button>")'), "<button>Open</button>", "a kind that is no plain word stays what it is");
      for (const v of JSON.parse(p.ask("JSON.stringify([...Object.values(ST_OF.badge), ...Object.values(ST_OF.activity), ...Object.values(ST_OF.stage)])"))) assert.ok(keys.has(v), `the table names the sign ${v}, which exists`);
    }
  });

  test(`${channel}: the page draws a sign on each to-do's stub, each card's badge, each stage, each worker's row and the HUB's state`, async () => {
    const now = new Date().toISOString();
    for (const lang of ["en", "ko"]) {
      const p = await open(html, { lang, workers: { N2: { state: "working", at: now, tool: "Edit" }, N3: { state: "waiting", at: now, tool: "Bash", terminal: "term_1", wait: { source: "hook" } } } }), h = p.html, T = k => p.ask(k);
      const stubs = [...h.matchAll(/<small>(<svg class="si [\s\S]*?<\/svg>)<\/small>/g)].map(m => signs(m[1])[0]);
      assert.ok(stubs.length >= 3 && stubs.every(s => s && s.name), `${lang}: a stub's sign is named after its kind: ${stubs.map(s => s && s.key)}`);
      assert.ok(stubs.some(s => s.key === "decide" && s.name === T("T.kDec")) && stubs.some(s => s.key === "mine" && s.name === T("T.kNeed")) && stubs.some(s => s.key === "input" && s.name === T("T.kWait")), `${lang}: a question, a need and a waiting worker each have theirs`);
      const badges = [...h.matchAll(/<div class="st"><span class="sk">([\s\S]*?)<\/span><\/div>/g)].map(m => signs(m[1])[0]);
      assert.strictEqual(badges.length, STATUSES.length, `${lang}: one badge for each card`);
      assert.ok(badges.every(s => s && s.name), `${lang}: each badge is a sign named after its state`);
      const labels = new Set(JSON.parse(T("JSON.stringify(Object.values(T.badge))")));
      assert.ok(badges.every(s => labels.has(s.name)), `${lang}: and the name is the badge's own label`);
      const stages = [...h.matchAll(/<span class="lbl">([\s\S]*?)<\/span>/g)].map(m => [signs(m[1])[0], m[1].replace(/<svg[\s\S]*?<\/svg>/, "")]);
      assert.strictEqual(stages.length, 8, `${lang}: eight stages`);
      assert.deepStrictEqual(stages.map(s => s[0].key), ["todo", "run", "review", "approve", "ci", "ready", "merged", "blocked"], `${lang}: each stage its sign`);
      assert.ok(stages.every(([s, name]) => !s.name && name.trim()), `${lang}: a stage keeps its name beside the sign, so the sign names nothing`);
      const dots = [...h.matchAll(/<span class="wn-dot[^"]*" role="img" aria-label="([^"]+)" title="([^"]+)">([\s\S]*?<\/svg>)<\/span>/g)];
      assert.ok(dots.length >= 6, `${lang}: a dot for each worker's row`);
      assert.ok(dots.every(d => d[1] === d[2] && signs(d[3])[0] && !signs(d[3])[0].name), `${lang}: the dot says the state, and its sign repeats nothing`);
      assert.ok(dots.some(d => signs(d[3])[0].key === "run") && dots.some(d => signs(d[3])[0].key === "input"), `${lang}: a worker at work and one that waits in its terminal look different`);
      const counts = [...h.matchAll(/<span class="cnt">([\s\S]*?<\/svg>)<b aria-hidden="true">(\d+)<\/b><\/span>/g)].map(m => [signs(m[1])[0], Number(m[2])]);
      assert.ok(counts.length >= 1 && counts[0][0].key === "run" && counts.every(([s, n]) => s.name.includes(String(n))), `${lang}: each count is a sign whose name says the count in words`);
      assert.match(h, /<div class="hb-state"><svg class="si si-wave" viewBox="0 0 256 256" aria-hidden="true">/, `${lang}: the HUB's state starts with its sign`);
      const next = (h.match(/<a class="next"[^>]*>(?:(?!<\/a>).)*<\/a>/) || [""])[0];
      assert.ok(next.includes(" ↘</span>") && !next.includes("<svg"), `${lang}: the header's line to the first request keeps its words, as the stub below it has the sign: ${next}`);
      assert.strictEqual(signs(h).length, (h.match(/<svg class="si /g) || []).length, `${lang}: every sign on the page is whole`);
    }
  });

  test(`${channel}: a sign moves only for a reader who did not ask for less motion, and nothing in it moves where it stands still`, () => {
    // Each sign's own rule (".si-rot .m") weighs more than ".si *", so under that selector every sign kept moving. The class
    // twice weighs as much as a sign's rule and stands after it.
    assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{ \.si\.si \* \{ animation: none; \} \}/);
    const own = html.slice(0, html.indexOf("@media (prefers-reduced-motion: reduce) { .si.si *")).match(/\.si-[\w-]+ [^{]*\{ animation: si-/g);
    assert.ok(own.length >= 15 && own.every(rule => !/[#>+~]|\.[\w-]+\.[\w-]+|\S \S+ \S/.test(rule.replace(/:is\([^)]*\)/, ".m").split(" {")[0])), "no sign's rule weighs more than two classes");
    assert.match(html, /\.si\.still \* \{ animation: none; \}/);
    for (const name of new Set([...html.matchAll(/animation: (si-[a-z]+) /g)].map(m => m[1]))) assert.ok(html.includes(`@keyframes ${name} {`), `${name} is defined`);
    for (const name of [...html.matchAll(/@keyframes (si-[a-z]+) \{/g)].map(m => m[1])) assert.ok(html.includes(`animation: ${name} `), `${name} is used`);
  });
}

test("the preview's signs are Stable's", () => {
  assert.ok(unchannel(PAGES.Canary) === unchannel(asPreview("templates/dashboard.html")), "the two pages differ by the channel's names and the preview's experiments alone");
});
