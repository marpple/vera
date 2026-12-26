"use strict";
// The Canary experiment explain-option: a decision's row on the dashboard ends with one more button, which chooses nothing
// and asks the hub to explain the question again. The sync saves that as an answer with `explain` and no option, and the
// hub reads it with --feedback. The dashboard's own script runs here in a stand-in window, over a hub folder whose sync runs.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd, wholeFetch, shownNow } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), CANARY = path.join(ROOT, "canary/skills/hub"), STABLE = path.join(ROOT, "skills/hub");
const read = (hub, ...p) => fs.readFileSync(path.join(hub, ...p), "utf8");
const EN = "Not sure. Explain it more simply", KO = "잘 모르겠음. 더 자세히 쉽게 설명해줘";
const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "todo", phases: 0, base: "main", ...o });
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: o.items || [] }], workers: [], decisions: o.decisions || [], needs: [], log: [], ...o.top });
const decision = (o = {}) => ({ id: "K1", status: "open", text: "Which limit?", options: ["Ten", "Twenty"], recommend: "Ten", ...o });

// A hub folder with the preview's sync.cjs in loop mode, and an `orca` and a `gh` on PATH that only record what they were asked.
async function hub(t, s) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-explain-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "calls");
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
  fs.copyFileSync(path.join(CANARY, "templates/sync.cjs"), path.join(dir, "sync.cjs"));
  const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
  write(s);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0" };
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true });
  });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  const { port, token } = live().walk;
  const post = body => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST" }, res => { let text = ""; res.on("data", d => { text += d; }); res.on("end", () => resolve({ status: res.statusCode, why: (text ? JSON.parse(text) : {}).why })); });
    req.on("error", reject);
    req.end(JSON.stringify({ token, shownHash: shownNow(dir, body), ...body }));
  });
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
  return { dir, write, live, post, run, feedback: () => JSON.parse(run("--feedback")), calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
}

// The dashboard's script over the files of that folder, or with `files` over a state alone: its to-do rows, a click on a
// button of one, and its next cycle.
async function open(h, { files, page = read(CANARY, "templates/dashboard.html") } = {}) {
  let busy = 0;
  const track = p => { const done = () => { busy--; }; busy++; p.then(done, done); return p; }, settle = async () => { for (let calm = 0; calm < 3; calm = busy ? 0 : calm + 1) await sleep(20); };
  const on = {}, ticks = [], el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const ctx = { console, performance, setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout, fetch: (...a) => track(wholeFetch(...a)), AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true }) };
  const source = name => files ? files[name] : fs.readFileSync(path.join(h.dir, name), "utf8");
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild: s => track(sleep(0)).then(() => { try { const text = source(s.src.split("?")[0]); if (text == null) throw 0; vm.runInContext(text, ctx); } catch { return s.onerror(); } s.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const row = id => app.innerHTML.split(/<li(?: class="tn-[a-z]+")?>/).find(x => x.startsWith(`<span class="stub"><b>${id}</b>`)) || "";
  const buttons = id => [...row(id).matchAll(/<button type="button" class="opt ([a-z]*)" data-ans="(\d+)" data-opt="(\d+)"[^>]*><span>([^<]*)<\/span>/g)].map(m => ({ cls: m[1], ans: m[2], opt: m[3], text: m[4] }));
  return { row, buttons, html: () => app.innerHTML, cycle: () => { for (const fn of ticks) fn(); return settle(); },
    click: (id, k) => { const b = buttons(id)[k]; for (const fn of on.click) fn({ type: "click", preventDefault() {}, target: { closest: q => q === "button[data-ans][data-opt]" ? { dataset: { ans: b.ans, opt: b.opt }, classList: { add() {} }, closest: () => null } : null } }); for (const fn of on.submit) fn({ type: "submit", preventDefault() {}, target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans: b.ans }, elements: { t: { value: "" } }, classList: { add() {} }, closest: () => null } : null } }); return settle(); } }; // chosen, then sent: canary-todo-send.test.cjs
}

test("a decision's row ends with a button that chooses nothing, in both locales", async t => {
  for (const [lang, text] of [["en", EN], ["ko", KO]]) {
    const h = await hub(t, state({ items: [item("N2")], decisions: [decision({ items: ["N2"] })], top: { lang } })), page = await open(h);
    assert.deepStrictEqual(page.buttons("K1").map(b => [b.cls, b.opt, b.text]), [["rec", "0", "Ten"], ["", "1", "Twenty"], ["unsure", "2", text]], lang);
    assert.match(page.row("K1"), /<\/button><\/div><form class="say"/, "the field for their own words comes after it");
  }
});

test("a click on it reaches the hub as an answer with explain and no option, and the row says what was sent until the hub marks it", { timeout: 120000 }, async t => {
  const h = await hub(t, state({ decisions: [decision()] })), page = await open(h);
  await page.click("K1", 2);
  const [a, ...rest] = await until("the answer", () => { const f = h.feedback(); return f.length && f; });
  assert.deepStrictEqual([rest.length, a.action, a.kind, a.ref, a.explain, a.option, a.text, a.level], [0, "answer", "decision", "K1", true, undefined, undefined, "low"]);
  await until("the wake", () => h.calls().includes("K1: page answer"));
  await until("live.js to list it", () => h.live().answers.length);
  assert.deepStrictEqual(h.live().answers.map(x => [x.kind, x.ref, x.explain, "option" in x]), [["decision", "K1", true, false]]);
  await page.cycle();
  assert.match(page.row("K1"), new RegExp(`<div class="sent" role="status"[^>]*>Sent to the hub: ${EN}`), "what the button said, not an option");
  assert.deepStrictEqual(page.buttons("K1"), [], "one answer at a time");
  // The hub explained it in the chat and marked the answer: the decision is open as before, and the row takes a choice.
  h.run("--answered", a.id);
  await until("live.js to drop it", () => !h.live().answers.length);
  // A page opened now: the one that sent it goes on showing its own record for a while, as after every answer.
  assert.deepStrictEqual((await open(h)).buttons("K1").map(b => b.text), ["Ten", "Twenty", EN]);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Twenty" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(x => [x.option, x.explain]), [["Twenty", undefined]]);
});

test("the sync takes explain only as true, once per to-do, and never as a choice", async t => {
  const h = await hub(t, state({ decisions: [decision(), decision({ id: "K2", chat: true }), decision({ id: "K3", status: "done" })] }));
  for (const explain of ["true", 1, {}, false]) assert.strictEqual((await h.post({ kind: "decision", ref: "K1", explain })).status, 400, JSON.stringify(explain));
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K2", explain: true }).then(r => [r.status, r.why]), [409, "gone"], "a decision only the chat answers");
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K3", explain: true }).then(r => [r.status, r.why]), [409, "gone"], "a closed one");
  // With an option beside it, it is still a request to explain: the option is not saved, so the hub cannot read a choice in it. Their words are (todo-send).
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", explain: true, option: "Ten", text: "ten" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.explain, a.option, a.text]), [["K1", true, undefined, "ten"]]);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K1", explain: true }).then(r => [r.status, r.why]), [409, "sent"]);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K1", option: "Ten" }).then(r => [r.status, r.why]), [409, "sent"], "nor a choice, until the hub marked it");
});

// These two rows approve with their first button. The last one must not: the answer holds no option to take as Approved.
test("the plan's row and the row of a change that waits for its commit have it too, and it approves neither", { timeout: 120000 }, async t => {
  const plan = decision({ id: "PLAN", text: "Start with this plan?", options: ["Start with this plan", "Change the plan"], recommend: "Start with this plan", items: ["N1", "N2"] });
  const code = decision({ id: "CODE-N2", text: "N2: adds the rule.", options: ["Approve", "Ask for changes"], recommend: undefined, items: ["N2"], unit: 3 });
  const h = await hub(t, state({ items: [item("N1"), item("N2", { status: "active" })], decisions: [plan, code], top: { autonomy: "very-low" } })), page = await open(h);
  assert.deepStrictEqual(page.buttons("PLAN").map(b => b.text), ["Start with this plan", EN]);
  assert.deepStrictEqual(page.buttons("CODE-N2").map(b => b.text), ["Approve", EN]);
  await page.click("PLAN", 1);
  await until("the plan's answer", () => h.feedback().length === 1);
  await page.click("CODE-N2", 1);
  const got = await until("both answers", () => { const f = h.feedback(); return f.length === 2 && f; });
  assert.deepStrictEqual(got.map(a => [a.ref, a.explain, a.option, a.stale, a.unit]), [["PLAN", true, undefined, undefined, undefined], ["CODE-N2", true, undefined, undefined, 3]]);
  assert.ok(got[0].plan, "the plan the page showed, as with every answer to that row");
  // Without the number of the change, or the plan, the page that sent it is an old one: refused as any answer of these rows is.
  for (const a of got) h.run("--answered", a.id);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "CODE-N2", explain: true }).then(r => [r.status, r.why]), [400, "old"]);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "PLAN", explain: true, plan: "0" }).then(r => [r.status, r.why]), [409, "changed"]);
});

test("a row without buttons has none for this either: no sync, or a decision only the chat answers", async t => {
  const s = state({ decisions: [decision()] }), alone = await open(null, { files: { "state.js": `window.HUB_STATE = ${JSON.stringify(s)};` } });
  assert.match(alone.row("K1"), /<span class="opt chat">Ten · hub suggests<\/span><span class="opt chat">Twenty<\/span>/);
  assert.doesNotMatch(alone.html(), /Not sure/);
  const h = await hub(t, state({ decisions: [decision({ chat: true })] })), page = await open(h);
  assert.match(page.row("K1"), /<span class="opt chat">Ten/);
  assert.doesNotMatch(page.html(), /Not sure|class="opt unsure"/);
});

test("the button is set apart: a mark in place of a letter, and a tone of its own", () => {
  const css = read(CANARY, "templates/dashboard.html").split("<script>")[0];
  assert.match(css, /ol\.todo \.opts > button\.opt\.unsure \{[^}]*background: color-mix\(in srgb, var\(--check\) 20%, transparent\);/);
  assert.match(css, /ol\.todo \.opts > button\.opt\.unsure::before \{ content: "\?";[^}]*background: var\(--ask\);/);
  assert.match(css, /button\.opt\.unsure:hover, ol\.todo \.opts > button\.opt\.unsure:focus-visible \{/);
});

test("the hub is told what to do with it: explain in order, approve nothing, leave the decision open", () => {
  const walk = read(CANARY, "references/walkthrough.md"), line = walk.split("\n").find(l => l.startsWith("| `decision` with `explain`"));
  assert.ok(line, "a row of its own under Answers from the pages");
  for (const part of ["what is asked and why it comes up now", "what each option does and what it costs them", "which one you recommend and why", "what waits for the answer", "Approve nothing and change nothing, on a `PLAN` and a `CODE-<item-id>` row too", "leave the decision open, mark the answer"]) assert.ok(line.includes(part), part);
  assert.match(walk, /a button per option of an open decision and after them \*\*Not sure\. Explain it more simply\*\*/);
  assert.ok(walk.indexOf("| `decision` with the `ref` `PLAN`") < walk.indexOf(line), "after the plan's row, which it overrides");
  // With the plan also open in Plannotator, a click on the row counts as an approval there: this one does not.
  const both = walk.split("\n").find(l => l.startsWith("- **An approval that is also open in Plannotator**"));
  assert.ok(both.includes("counts there as a chat answer that approves, or for a text as a chat message; an answer with `explain` is neither, so explain as its row above says and leave the page open:"), both);
});

test("Stable has no such button, and its sync saves no explain", () => {
  assert.doesNotMatch(read(STABLE, "templates/dashboard.html"), /ansExplain|unsure/);
  assert.doesNotMatch(read(STABLE, "templates/sync.cjs"), /explain/);
  assert.doesNotMatch(read(STABLE, "references/walkthrough.md"), /Explain it more simply|with `explain`/);
});

// Each set is applied for real, one patch after the other: `git apply --check a b` compares each with the clean root alone.
test("the experiment applies to the clean root alone, and before and after the others in the profile's order", t => {
  const NAME = "explain-option", { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== NAME);
  assert.ok(others.length < features.length, "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(STABLE, path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
  };
  apply([NAME]);
  // The first other one, the first two, and so on: a later one may need those before it.
  others.forEach((_, k) => { const some = others.slice(0, k + 1); for (const names of [some, [NAME, ...some], [...some, NAME]]) apply(names); });
  const diff = execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" });
  for (const file of ["references/walkthrough.md", "templates/dashboard.html", "templates/sync.cjs"]) assert.ok(diff.includes(`diff --git a/skills/hub/${file} `), file);
});
