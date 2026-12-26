"use strict";
// todo-send, a part of Stable and of the preview: a press on a row of a to-do only chooses it, and the one Send of the card sends the row,
// the words in the field, or both as one answer. The dashboard's own script runs here in a stand-in window over files of the
// test, and the sync over a hub folder; the look and the motion were checked in a browser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until, atEnd, shownNow } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), CANARY = path.join(ROOT, "canary/skills/hub"), STABLE = path.join(ROOT, "skills/hub");
const read = (hub, ...p) => fs.readFileSync(path.join(hub, ...p), "utf8");
const DIFF = "a".repeat(40), HEAD = "d4e5f6a", NEED = "Log in: the staging database";
const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "todo", phases: 0, base: "main", ...o });
const decision = (id, o = {}) => ({ id, status: "open", text: `Which limit for ${id}?`, options: ["Ten", "Twenty"], recommend: "Ten", ...o });
// One to-do of each kind: a question, a plan, a walkthrough, a merge, a blocked item and a task of the developer's own.
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-26 10:00", workers: [], log: [], needs: [NEED],
  decisions: [decision("K1"), decision("PLAN", { options: ["Start with this plan", "Change the plan"] })],
  lanes: [{ name: "Lane", countsAsPr: true, items: [item("N2", { status: "walk", walkthrough: "N2-w1", reviewedDiff: DIFF }), item("N3", { status: "ready", pr: 7, head: HEAD, walkthrough: "N3-w1", walkApproved: "N3-w1" }), item("N4", { status: "blocked" })] }], ...o });
const ALL = ["01", "K1", "PLAN", "N2", "N3", "N4"];

// The page over that state. `sent` holds the bodies it posted, and `reply` is the status it gets back.
async function open(s, { hub = CANARY, answers = [] } = {}) {
  const on = {}, sent = [], ticks = [], settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), page = { sent, reply: 201, s, answers };
  const ctx = { console, performance, setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true }),
    fetch: async (url, o) => { const { token, ...body } = JSON.parse(o.body); sent.push(body); return { status: page.reply, json: async () => ({ why: page.why }) }; } };
  const files = () => { const at = new Date().toISOString(); return { "state.js": ["HUB_STATE", page.s], "live.js": ["HUB_LIVE", { at, stateAt: at, workers: {}, prs: {}, walkReady: ["N2"], walk: { port: 4321, token: "ab".repeat(16) }, answers: page.answers }] }; };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild: e => queueMicrotask(() => { const [name, value] = files()[e.src.split("?")[0]] || []; if (!name) return e.onerror(); ctx[name] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read(hub, "templates/dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const fire = (type, sel, target, more) => { for (const fn of on[type]) fn({ type, preventDefault() {}, ...more, target: { closest: q => q === sel ? target : null } }); return settle(); };
  const row = id => app.innerHTML.split(/<li(?: class="tn-[a-z]+")?>/).find(x => x.startsWith(`<span class="stub"><b>${id}</b>`)) || "", ans = id => row(id).match(/<form class="say" data-ans="(\d+)"/)[1];
  let field = {};
  return Object.assign(page, { row, keys: on.keydown, chosen: id => [...row(id).matchAll(/aria-pressed="(true|false)"/g)].findIndex(m => m[1] === "true"), shut: id => / disabled/.test(row(id).match(/<button class="send"[^>]*>/)[0]),
    // A redraw shows what the page holds: the page itself changes a row in place, which has no document here.
    draw: async () => { page.s = { ...page.s, summary: [String(Math.random())] }; for (const fn of ticks) fn(); await settle(); },
    press: (id, k, detail = 1) => fire("click", "button[data-ans][data-opt]", { dataset: { ans: ans(id), opt: String(k) } }, { detail }),
    type: (id, value) => { field[id] = value; return fire("input", "form.say[data-ans]", { dataset: { ans: ans(id) }, elements: { t: { value } } }); },
    send: id => { const value = field[id] || ""; delete field[id]; return fire("submit", "form.say[data-ans]", { dataset: { ans: ans(id) }, elements: { t: { value } } }); } });
}

test("each card has one Send, shut until a row is chosen or words are typed, in both locales", async () => {
  for (const [lang, word, why] of [["en", "Send", "Choose or write an answer to send"], ["ko", "보내기", "답을 고르거나 적으면 보낼 수 있습니다"]]) {
    const page = await open(state({ lang }));
    for (const id of ALL) {
      assert.strictEqual(page.row(id).split("<svg class=\"plane\"").length - 1, 1, `${lang} ${id}: one Send`);
      assert.strictEqual([...page.row(id).matchAll(/<button (?!type="button")/g)].length, 1, `${lang} ${id}: no other button submits`);
      assert.match(page.row(id), new RegExp(`</textarea><button class="send" disabled title="${why}"><span class="face"><span>${word}</span>`), `${lang} ${id}`);
    }
    await page.press("K1", 1);
    await page.type("N4", "Use the staging key");
    await page.draw();
    assert.deepStrictEqual(ALL.filter(id => !page.shut(id)), ["K1", "N4"]);
    await page.type("N4", "   ");
    await page.draw();
    assert.ok(page.shut("N4"), "spaces are no answer");
  }
});

test("a press on a row sends nothing: it chooses, moves the choice, and clears it, and a double click chooses", async () => {
  const page = await open(state()), now = async () => { await page.draw(); return [page.chosen("K1"), page.shut("K1")]; };
  await page.press("K1", 0);
  assert.deepStrictEqual(await now(), [0, false]);
  await page.press("K1", 1);
  assert.deepStrictEqual(await now(), [1, false], "one row at a time");
  await page.press("K1", 1);
  assert.deepStrictEqual(await now(), [-1, true]);
  await page.press("K1", 2);
  await page.press("K1", 2, 2);
  assert.deepStrictEqual(await now(), [2, false], "the second click of a double click");
  for (const id of ["PLAN", "N2", "N3", "01"]) await page.press(id, 0);
  assert.deepStrictEqual(page.sent, [], "no approval either");
});

test("Send sends the row, the words, or both as one answer, and nothing when there is neither", async () => {
  const cases = [["K1", 1, "", { kind: "decision", option: "Twenty" }], ["K1", -1, "Fifteen", { kind: "decision", text: "Fifteen" }], ["K1", 1, " On weekdays ", { kind: "decision", option: "Twenty", text: "On weekdays" }], ["K1", 2, "What is a limit?", { kind: "decision", explain: true, text: "What is a limit?" }],
    ["PLAN", 0, "A2 first if you can", { kind: "decision", option: "Start with this plan", text: "A2 first if you can" }],
    ["N2", 0, "", { kind: "walk", ref: "N2" }], ["N2", 0, "Good", { kind: "walk", ref: "N2", text: "Good" }], ["N2", -1, "Good", { kind: "note", ref: "walk:N2", text: "Good" }],
    ["N3", 0, "", { kind: "merge", ref: "N3", head: HEAD }], ["N3", 0, "Thanks", { kind: "merge", ref: "N3", head: HEAD, text: "Thanks" }], ["N3", 1, "QA first", { kind: "note", ref: "merge:N3", option: "no", text: "QA first" }],
    ["01", 0, "It took a while", { kind: "need", ref: NEED, text: "It took a while" }], ["N4", -1, "Use the staging key", { kind: "blocked", ref: "N4", text: "Use the staging key" }]];
  for (const [id, k, words, want] of cases) {
    const page = await open(state()), why = `${id} ${k} ${words}`;
    await page.send(id);
    assert.deepStrictEqual(page.sent, [], why + ": neither");
    if (k >= 0) await page.press(id, k);
    if (words) await page.type(id, words);
    await page.send(id);
    assert.strictEqual(page.sent.length, 1, why);
    const { ref, kind, option, explain, text, head } = page.sent[0], got = { ref, kind, option, explain, text, head };
    for (const name of ["kind", "option", "explain", "text", "head"]) assert.strictEqual(got[name], want[name], `${why}: ${name}`);
    if (want.ref) assert.strictEqual(ref, want.ref, why);
  }
});

test("the row says the choice and the words, from the page's own record and from the sync", async () => {
  const said = row => (row.match(/<div class="sent" role="status"[^>]*>([^<]*)/) || [])[1], out = (kind, ref, o) => [{ id: "a", at: Date.now(), kind, ref, ...o }];
  const page = await open(state());
  await page.press("N3", 0);
  await page.type("N3", "Thanks");
  await page.send("N3");
  assert.match(said(page.row("N3")), /^Sent to the hub: Merge N3 · Thanks · /);
  for (const [id, answers, want] of [["K1", out("decision", "K1", { option: "Twenty", text: "On weekdays" }), "Twenty · On weekdays"], ["K1", out("decision", "K1", { text: "Fifteen" }), "Fifteen"], ["K1", out("decision", "K1", { explain: true, text: "Why?" }), "Not sure. Explain it more simply · Why?"],
    ["N3", out("merge", "N3", { text: "Thanks" }), "Merge N3 · Thanks"], ["N3", out("merge", "N3"), "Merge N3"], ["N2", out("walk", "N2", { round: "N2-w1", text: "Good" }), "Approve · open the PR · Good"], ["N3", out("note", "merge:N3", { option: "no", text: "QA first" }), "Do not merge yet · QA first"]]) {
    const row = (await open(state(), { answers })).row(id);
    assert.ok(said(row).startsWith(`Sent to the hub: ${want} · `), `${said(row)} / ${want}`);
    assert.doesNotMatch(row, /class="send"/, "one answer at a time");
    assert.strictEqual(/data-as="ask"/.test(row), !!answers[0].explain, "the mark of a question");
  }
});

test("a choice stays through a redraw and a failed send, and goes when its row says something else", async () => {
  const page = await open(state());
  page.reply = 500;
  await page.press("K1", 1);
  await page.type("K1", "On weekdays");
  await page.send("K1");
  assert.match(page.row("K1"), /Could not send it/);
  assert.deepStrictEqual([page.chosen("K1"), page.shut("K1")], [1, false], "Send tries again with both");
  assert.match(page.row("K1"), />On weekdays<\/textarea>/);
  // The merge row they chose shows another head now: that merge is not the one they chose.
  await page.press("N3", 0);
  const next = structuredClone(page.s);
  next.lanes[0].items[1].head = "e5f6a7b";
  next.decisions[0].options = ["Ten", "Fifty"];
  page.s = next;
  await page.draw();
  assert.deepStrictEqual([page.chosen("N3"), page.shut("N3"), page.chosen("K1")], [-1, true, -1]);
  await page.send("N3");
  assert.strictEqual(page.sent.length, 1, "nothing goes out for it");
});

test("Cmd+Enter sends from the field, from a row and from Send, and not from another control, a composition or a held key", async () => {
  const page = await open(state()), tried = [];
  const key = async (sel, more) => {
    let sends = 0;
    const li = { querySelector: () => ({ requestSubmit: () => { sends++; } }) }, on = { closest: () => li };
    for (const fn of page.keys) fn({ type: "keydown", key: "Enter", metaKey: true, preventDefault() {}, ...more, target: { closest: q => q === sel ? on : null } });
    tried.push(sends);
  };
  const OURS = "form.say, .opts > button[data-opt]";
  for (const more of [{}, { metaKey: false, ctrlKey: true }, { metaKey: false }, { isComposing: true }, { keyCode: 229 }, { repeat: true }]) await key(OURS, more);
  await key(".terminal", {});
  assert.deepStrictEqual(tried, [1, 1, 0, 0, 0, 0, 0]);
});

// A hub folder with the preview's sync.cjs in loop mode, and an `orca` and a `gh` on PATH that answer nothing.
async function hub(t, s) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-send-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin");
  for (const d of [dir, bin, path.join(dir, "walkthroughs")]) fs.mkdirSync(d);
  for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  fs.copyFileSync(path.join(CANARY, "templates/sync.cjs"), path.join(dir, "sync.cjs"));
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  fs.writeFileSync(path.join(dir, "walkthroughs", "N2-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N2", round: 1, head: HEAD, review: [{ verdict: "PASS", head: HEAD }] })};\n`);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0" }, sync = path.join(dir, "sync.cjs"), kid = spawn(process.execPath, [sync], { env, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return ctx.window.HUB_LIVE; } catch { return null; } };
  await until("live.js to offer the round", () => live()?.walk && live().walkReady?.length);
  const { port, token } = live().walk;
  return { dir, feedback: () => JSON.parse(execFileSync(process.execPath, [sync, "--feedback"], { encoding: "utf8", env })),
    post: body => new Promise((resolve, reject) => { const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST" }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); }); req.on("error", reject); req.end(JSON.stringify({ token, shownHash: shownNow(dir, body), ...body })); }) };
}

test("the sync keeps the words beside a choice and beside an approval, and an approval without words has none", { timeout: 120000 }, async t => {
  const s = state(); s.lanes[0].items[0].reviewHead = HEAD;
  const h = await hub(t, s);
  const bodies = [[{ kind: "decision", ref: "K1", option: "Twenty", text: " On weekdays " }, "On weekdays"], [{ kind: "walk", ref: "N2", round: "N2-w1", diff: DIFF, text: "Good" }, "Good"], [{ kind: "merge", ref: "N3", head: HEAD, text: "QA must finish first" }, "QA must finish first"], [{ kind: "need", ref: NEED, text: "  " }, undefined]];
  for (const [body] of bodies) assert.strictEqual(await h.post(body), 201, body.kind);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.option, a.text]), bodies.map(([b, text]) => [b.kind, b.ref, b.option, text]));
  assert.strictEqual(await h.post({ kind: "decision", ref: "PLAN", option: "Start with this plan", text: "x".repeat(2001) }), 400);
});

test("the hub is told that words can keep an approval from counting", () => {
  const text = read(CANARY, "references/walkthrough.md"), part = text.slice(text.indexOf("## Answers from the pages"), text.indexOf("| `kind` | What they answered"));
  assert.match(part, /a press on a row only chooses it\. \*\*Send\*\*, one for each card, is the click that answers/);
  assert.match(part, /when the words object, ask for a change, ask to wait, or set a condition that is not met, the answer is no approval, on any row and whatever the table says\. Start nothing it would set off/);
  assert.match(part, /ask again\. In doubt it does not count\./);
  for (const row of ["`walk`", "`merge`", "`need`", "`PLAN`", "`CODE-<item-id>`"]) assert.ok(part.includes(row), row);
});

test("Send stands at the edge of the ticket, as wide as the window allows, and under the card in a narrow one", () => {
  const css = read(CANARY, "templates/dashboard.html").split("<script>")[0], narrow = css.slice(css.indexOf("@media (max-width: 460px) {", css.indexOf("--send:")));
  assert.match(css, /--send: clamp\(34px, 34px \+ \(100vw - 640px\) \* \.146, 72px\);/);
  assert.match(css, /button\.send \{ position: absolute; top: 0; right: 0; bottom: 0; width: var\(--send\);/);
  assert.match(narrow, /button\.send \{ top: auto; left: var\(--col\); width: auto; height: 44px;/);
  // Its fill alone sets it off from the card: no line between the two, in either layout.
  for (const [, body] of css.matchAll(/button\.send[^{}]*\{([^{}]*)\}/g)) assert.doesNotMatch(body, /border(-left|-top)?: [^0;]|dashed/);
  // What moves is only for who did not ask for less.
  for (const name of ["s-tear", "s-drop", "s-draw", "s-up"]) for (const m of css.matchAll(new RegExp(`@keyframes ${name} `, "g"))) assert.match(css.slice(css.lastIndexOf("\n@media", m.index), m.index), /prefers-reduced-motion: no-preference/, name);
});

test("the chosen row has the colour of its letter, and what is under the pointer changes its fill and moves nothing", () => {
  const css = read(CANARY, "templates/dashboard.html").split("<script>")[0], rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]), of = sel => rules.filter(([s]) => s.endsWith(sel)).map(r => r[1]).join(" ");
  assert.match(of('button.opt[aria-pressed=true]'), /--pk: var\(--clay\); background: color-mix\(in srgb, var\(--pk\) 20%, var\(--card\)\); box-shadow: inset 4px 0 0 var\(--pk\);/);
  assert.match(of('li:is(.tn-go, .tn-do, .tn-ok):nth-child(n) .opts > button.opt[aria-pressed=true]:first-child:not(.unsure)'), /--pk: var\(--good\)/, "it approves, or says done");
  assert.match(of('li:is(.tn-go, .tn-do):nth-child(n) .opts > button.opt[aria-pressed=true]:nth-child(2):not(.unsure)'), /--pk: var\(--bad\)/, "it says not yet");
  assert.match(of("button.send:enabled:hover"), /background: #/);
  assert.doesNotMatch(of("button.send:enabled:hover") + of("button.send:enabled:active"), /inset \d+px 0 0|border|width|clip/, "no edge in the ground's colour, which would look as if the button got narrower");
  for (const [sel, body] of rules) if (/button\.send.*(:hover|:active)(?!::after)/.test(sel)) assert.doesNotMatch(sel + body, /\.face|\.plane|svg|transform/, "the word and the icon keep still");
  // Two corners under the pointer, as on every stub that opens a session; they slide in only for who did not ask for less motion.
  assert.match(of("button.send::after"), /right top \/ 2px 9px; opacity: 0; transform: scale\(\.8\); pointer-events: none;/);
  assert.match(of("button.send:enabled:hover::after"), /opacity: 1; transform: none;/);
  assert.match(css.slice(css.lastIndexOf("\n@media", css.indexOf("button.send::after { transition:")), css.indexOf("button.send::after { transition:")), /prefers-reduced-motion: no-preference/);
  // The links of the stub, which todo-refs draws.
  assert.match(of(".stub .links a:is(:hover, :focus-visible)"), /background: var\(--on-solid\);[^}]*color: var\(--text\);/);
  assert.doesNotMatch(of(".stub .links a:is(:hover, :focus-visible)"), /underline/);
});

// A file of the preview without what the packager writes into it for its channel: what is left is Stable's.
const unmark = text => text.replace(/\n<style>#vc\{.*\n<div id="vc">.*/, "").replaceAll("vera-canary", "vera").replaceAll("VERA_CANARY", "VERA").replace("main/canary/", "main/").replace(/(const OWN_VERSION = )".*"/, '$1""');
test("Stable's to-do has the same one Send, and its sync keeps the words beside an option", async () => {
  const page = await open(state(), { hub: STABLE });
  await page.press("K1", 1);
  assert.deepStrictEqual(page.sent, [], "a press on a row sends nothing");
  await page.type("K1", "On weekdays");
  await page.send("K1");
  assert.deepStrictEqual(page.sent.map(a => [a.kind, a.option, a.text]), [["decision", "Twenty", "On weekdays"]]);
  for (const name of ["templates/dashboard.html", "templates/sync.cjs"]) assert.ok(unmark(read(CANARY, name)) === read(STABLE, name), `${name}: the two differ by the channel's names alone`);
});
