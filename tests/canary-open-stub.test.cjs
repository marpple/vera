"use strict";
// Part of todo-send, in Stable and in the preview: "Open session" of a worker that waits in its terminal stands on the edge of the ticket, as
// Send does. The dashboard's own script runs here in a stand-in window; the look was checked in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { unchannel, asPreview } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), page = dir => fs.readFileSync(path.join(ROOT, dir, "skills/hub/templates/dashboard.html"), "utf8"), CANARY = page("canary");
const TOKEN = "ab".repeat(16), TERM = "term_10887cad-b023";

// The page over one worker that waits. `press` clicks a button as the page made it, and gives what it shows then.
async function open({ lang = "en", focus = { port: 4321, token: TOKEN }, ok = true, path: at = "/w/N1" } = {}) {
  const on = {}, calls = [], settle = async () => { for (let k = 0; k < 40; k++) await new Promise(r => setImmediate(r)); };
  const el = () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el(), now = new Date().toISOString();
  const files = { "state.js": ["HUB_STATE", { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang, title: "T", owner: "D", updatedAt: "2026-12-26 10:00", log: [], needs: [], workers: [{ item: "N1", tone: "active", state: "At it", path: at }],
    decisions: [{ id: "K1", status: "open", text: "Which limit?", options: ["Ten", "Twenty"], recommend: "Ten" }], lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Rows", status: "active", phases: 2, base: "main" }] }] }],
    "live.js": ["HUB_LIVE", { at: now, stateAt: now, prs: {}, focus, walk: { port: 4321, token: TOKEN }, answers: [], workers: { N1: { state: "waiting", at: now, tool: "Bash", terminal: TERM, wait: { source: "hook" } } } }] };
  const ctx = { console, performance, setTimeout: () => 0, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: false }),
    fetch: async (url, o) => { calls.push([url, o.method]); return { ok, status: ok ? 204 : 404 }; } };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild: e => queueMicrotask(() => { const [name, value] = files[e.src.split("?")[0]] || []; if (!name) return e.onerror(); ctx[name] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CANARY.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const row = app.innerHTML.match(/<ol class="todo">[\s\S]*?<\/ol>/)[0].split("<li").find(x => x.includes("<b>N1</b>"));
  return { row, calls, async press() {
    const word = { textContent: "Session" }, b = { dataset: { focus: "N1", terminal: TERM }, textContent: "Session", matches: q => q === ".open", querySelector: () => word, setAttribute(k, v) { this[k] = v; } };
    for (const fn of on.click) fn({ type: "click", preventDefault() {}, target: { closest: q => q === "button[data-focus]" ? b : null } });
    const during = b.disabled;
    await settle();
    return { b, during, word: word.textContent };
  } };
}

test("a worker that waits in its terminal has one word and an icon on the edge of its ticket, in both locales", async () => {
  for (const [lang, word, tip, name] of [["en", "Session", "Open session", "open session"], ["ko", "세션", "세션 열기", "세션 열기"]]) {
    const { row } = await open({ lang });
    assert.ok(row.includes(`<button type="button" class="send open" data-focus="N1" data-terminal="${TERM}" aria-label="${TERM}, ${name}" title="${tip}"><span class="face"><span>${word}</span><svg aria-hidden="true"`), lang);
    assert.strictEqual(row.split("<button").length - 1, 1, "one way in, and none in the text");
    assert.doesNotMatch(row, /class="plane"/, "its own icon and not Send's");
  }
});

test("without a sync to ask or a path to open the card has no button", async () => {
  for (const o of [{ focus: null }, { path: "" }]) {
    const { row } = await open(o);
    assert.doesNotMatch(row, /<button/);
    assert.ok(row.includes(TERM), "it still names the terminal");
  }
});

test("a press asks for that terminal once, and the button can be pressed again after it", async () => {
  const page = await open(), { b, during, word } = await page.press();
  assert.deepStrictEqual(page.calls, [[`http://127.0.0.1:4321/focus/N1?t=${TOKEN}&terminal=${TERM}`, "POST"]]);
  assert.deepStrictEqual([during, b.disabled, word], [true, false, "Session"]);
});

test("a terminal that could not be opened is said on the stub", async () => {
  const { b, word } = await (await open({ ok: false })).press();
  assert.deepStrictEqual([b.dataset.fail, b.title, word, b["aria-label"], b.disabled], ["Could not open", "Could not open", "Failed", "Session, Could not open", true]);
});

test("the stub has no motion of its own, and Send's lock leaves it alone", () => {
  assert.doesNotMatch(CANARY, /s-fly|openShown|\.open\.(ok|out)/);
  assert.ok(CANARY.includes('["button.opt", "form.say button.send"]'));
});

test("Stable's button stands on the edge too", () => {
  assert.match(page("."), /const openStub = [^\n]*class="send open"/);
  // The packager adds one strip under the preview's body tag, in place of the root dashboard's own lines there.
  assert.ok(unchannel(CANARY) === unchannel(asPreview("templates/dashboard.html")), "the two pages differ by the channel's strip and the preview's experiments alone");
});
