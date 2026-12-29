"use strict";
// close-on-approve, a part of Stable and of the preview: an approval sent from the walkthrough page ends in a count of three seconds, and
// then the page closes its own tab, as Plannotator's page does. The page's own script runs here in a stand-in window with a
// clock the test moves and a sync that answers what the test says. What that window cannot show (the ticket, the line that
// runs out, the tab that goes in Orca's browser) is checked in a real browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { unchannel, asPreview } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const PAGE = fs.readFileSync(path.join(ROOT, "canary/skills/hub/templates/walkthrough.html"), "utf8");
const SAYS = {
  en: { round: "You approved this round.", merge: "The merge approval was sent to the hub, which is handling it.", left: n => `This tab closes in ${n} second${n === 1 ? "" : "s"}.`, stay: "Keep it open", now: "Close now", self: "The browser did not close this tab. Close it yourself.", ok: "OK" },
  ko: { round: "이 회차를 승인했습니다.", merge: "병합 승인을 허브에 보냈습니다. 허브가 처리하고 있습니다.", left: n => `이 탭은 ${n}초 뒤에 닫힙니다.`, stay: "열어 두기", now: "지금 닫기", self: "브라우저가 이 탭을 닫지 못했습니다. 직접 닫아 주세요.", ok: "확인" }
};
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };

// refuse: the status the sync answers an approval with, in place of taking it. wait: what its answer waits for.
async function open({ lang = "en", refuse = 0, wait = null } = {}) {
  const on = {}, sent = [], timers = [], listen = (type, fn) => (on[type] ||= []).push(fn);
  let now = 0, ids = 0, closed = 0, focused = null;
  // The form: what the page wrote into it decides which parts it finds there, each one the same object until it is written anew.
  const has = (html, q) => {
    const m = /^(?:\[([\w-]+)(?:=(\w+))?\]|#(\w+)|\.(\w+)|(\w+))$/.exec(q);
    assert.ok(m, `a selector this stand-in knows: ${q}`);
    return m[1] ? html.includes(m[2] ? ` ${m[1]}="${m[2]}"` : ` ${m[1]}`) : m[3] ? html.includes(` id="${m[3]}"`) : m[4] ? new RegExp(`class="[^"]*\\b${m[4]}\\b`).test(html) : html.includes("<" + m[5]);
  };
  const part = () => { const p = { textContent: null, hidden: false, value: "", attrs: {}, classes: [], classList: { add: c => p.classes.push(c) }, setAttribute: (k, v) => { p.attrs[k] = v; }, focus: () => { focused = p; }, reportValidity() {} }; return p; };
  const box = () => { let html = "", parts = {}; const b = { open: false, className: "", classList: { add() {}, remove() {} }, append() {}, after() {}, contains: () => false, querySelectorAll: () => [],
    querySelector: q => has(html, q) ? parts[q] ||= part() : null, showModal() { b.open = true; }, show() { b.open = true; }, close() { b.open = false; } };
    Object.defineProperty(b, "innerHTML", { get: () => html, set: v => { html = v; parts = {}; } }); return b; };
  const app = box(), dock = box(), composer = box();
  app.querySelector = () => null;
  const item = { id: "N1", title: "Adds one", status: "walk", phases: 4, base: "main", walkthrough: "N1-w1", reviewedDiff: "aa", head: "d4e5f6a", pr: 7 };
  const files = { "state.js": ["HUB_STATE", { v: 2, title: "F", lang, autonomy: "low", lanes: [{ name: "L", countsAsPr: true, items: [item] }], workers: [], decisions: [], log: [] }],
    "walkthroughs/N1-w1.js": ["HUB_WALK", { item: "N1", round: 1, head: "d4e5f6a", title: "Adds one", files: [], qa: [], review: [] }], "live.js": ["HUB_LIVE", { walk: { port: 1, token: "t" }, answers: [], prs: {} }] };
  const document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), addEventListener: listen,
    getElementById: k => ({ app, reviewDock: dock, composer })[k] || null,
    head: { appendChild(s) { const [name, v] = files[s.src.split("?")[0]] || []; queueMicrotask(() => { if (!v) return s.onerror(); ctx[name] = structuredClone(v); s.onload(); }); } } };
  const fetch = async (url, o) => {
    const b = JSON.parse(o.body), what = b.action || b.kind;
    assert.strictEqual(b.token, "t");
    if (what !== "read") sent.push(what);
    if (what !== "read" && wait) await wait;
    const status = what === "read" ? 200 : refuse || (url.endsWith("/answer") ? 201 : 200);
    return { ok: status < 300, status, json: async () => what === "read" ? { mail: [], ready: true, canOpen: true, level: "low" } : {} };
  };
  const ctx = { console, performance, fetch, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "?w=N1-w1", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }), document,
    setTimeout: (fn, ms = 0) => { timers.push({ id: ++ids, fn, at: now + ms }); return ids; }, clearTimeout: id => { const k = timers.findIndex(t => t.id === id); if (k >= 0) timers.splice(k, 1); },
    close: () => { closed++; } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(PAGE.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const fire = (type, e) => { for (const fn of on[type] || []) fn({ type, preventDefault() {}, ...e }); };
  const find = q => composer.querySelector(q);
  return { composer, dock, sent, find, closed: () => closed, focused: () => focused, counting: () => timers.length,
    // The clock goes on by ms, and what falls due on the way runs in its order.
    pass: async ms => { for (const end = now + ms; ;) { const due = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) { now = end; break; } timers.splice(timers.indexOf(due), 1); now = due.at; due.fn(); await settle(); } },
    press: async key => { fire("keydown", { key, isComposing: false }); await settle(); },
    // A click on something that is no button, in the sheet or on the page behind it.
    click: async inSheet => { composer.contains = () => inSheet; fire("click", { target: { closest: () => null } }); await settle(); },
    // The wheel turned or a finger moved there, and a click on a link to the section the address already names.
    move: async (type, inSheet) => { composer.contains = () => inSheet; fire(type, { target: {} }); await settle(); },
    again: async () => { composer.contains = () => false; fire("click", { target: { closest: q => q.startsWith("a[") ? { getAttribute: () => "" } : null } }); await settle(); },
    // A click on one of the dock's buttons, and the form it opens sent.
    send: async (action, text) => {
      fire("click", { target: { closest: q => q === "button" ? { dataset: { review: action }, closest: () => null } : null } });
      assert.strictEqual(composer.open, true, "the form opened");
      if (text) find("textarea").value = text;
      await find("form").onsubmit({ preventDefault() {} });
      await settle();
    } };
}
const shows = page => [page.find("[data-n]")?.textContent, page.find("#byeLine")?.textContent];

for (const lang of ["en", "ko"]) test(`${lang}: an approved round counts three seconds down, and then the page closes its tab`, async () => {
  const page = await open({ lang }), t = SAYS[lang];
  await page.send("proceed");
  assert.deepStrictEqual(page.sent, ["proceed"], "the hub has the approval before the count starts");
  assert.strictEqual(page.composer.open, true, "the count stands where the form stood");
  assert.match(page.composer.innerHTML, new RegExp(`<div class="bye" style="--s:3s"><b aria-hidden="true"><span data-n>3</span></b><div><div><strong>${t.round}</strong><p id="byeLine">${t.left(3)}</p></div>`));
  assert.match(page.composer.innerHTML, new RegExp(`<button type="button" data-stay class="x" aria-describedby="byeLine">${t.stay}</button><button type="button" data-now class="go">${t.now}</button>`));
  assert.strictEqual(page.focused(), page.find("[data-stay]"), "the focus is on the button that keeps the tab: a second Enter closes nothing");
  assert.deepStrictEqual(shows(page), [3, t.left(3)]);
  await page.pass(1000);
  assert.deepStrictEqual(shows(page), [2, t.left(2)]);
  await page.pass(1000);
  assert.deepStrictEqual(shows(page), [1, t.left(1)]);
  await page.pass(999);
  assert.strictEqual(page.closed(), 0, "not before the third second is over");
  await page.pass(1);
  assert.strictEqual(page.closed(), 1);
});

test("a merge approval counts down the same way, under its own sentence", async () => {
  const page = await open();
  await page.send("merge");
  assert.deepStrictEqual(page.sent, ["merge"]);
  assert.match(page.composer.innerHTML, new RegExp(`<strong>${SAYS.en.merge}</strong>`));
  await page.pass(3000);
  assert.strictEqual(page.closed(), 1);
});

for (const [name, leave] of [["Keep it open", page => page.find("[data-stay]").onclick()], ["Escape", page => page.press("Escape")]])
  test(`${name} keeps the tab, and takes no approval back`, async () => {
    const page = await open();
    await page.send("proceed");
    await page.pass(1500);
    await leave(page);
    assert.strictEqual(page.composer.open, false, "the count is gone");
    await page.pass(10000);
    assert.strictEqual(page.closed(), 0);
    assert.strictEqual(page.counting(), 0, "nothing still waits to close it");
    assert.deepStrictEqual(page.sent, ["proceed"], "the page told the hub nothing more");
  });

// The preview counts in a sheet that leaves the page in reach (walk-focus): who goes on reading there keeps the tab.
test("a click on the page behind the count keeps the tab, and one in the sheet does not stop it", async () => {
  const page = await open();
  await page.send("proceed");
  await page.pass(1500);
  await page.click(true);
  assert.strictEqual(page.composer.open, true, "the count goes on");
  await page.click(false);
  assert.strictEqual(page.composer.open, false, "the count is gone");
  await page.pass(10000);
  assert.deepStrictEqual([page.closed(), page.counting(), page.sent], [0, 0, ["proceed"]], "the tab stays, and the page told the hub nothing more");
});

for (const [name, use] of [["the wheel", page => page.move("wheel", false)], ["a finger", page => page.move("touchmove", false)], ["a link to the section the address names", page => page.again()]])
  test(`${name} on the page behind the count keeps the tab as a click does`, async () => {
    const page = await open();
    await page.send("proceed");
    await page.pass(1500);
    await page.move("wheel", true);
    await page.move("touchmove", true);
    assert.strictEqual(page.composer.open, true, "in the sheet they stop nothing");
    await use(page);
    assert.strictEqual(page.composer.open, false, "the count is gone");
    await page.pass(10000);
    assert.deepStrictEqual([page.closed(), page.counting()], [0, 0]);
  });

// The sheet of the preview is not modal, and Escape leaves the page in use while the answer is on its way.
test("a form closed while its approval was on its way says on the bar that it failed", async () => {
  let answer;
  const page = await open({ refuse: 409, wait: new Promise(r => { answer = r; }) });
  const going = page.send("proceed");
  await settle();
  page.composer.close();
  answer();
  await going;
  assert.strictEqual(page.dock.querySelector("[role=status]").textContent, "Not completed. Check the connection and latest review round.");
  const shown = await open({ refuse: 409 });
  await shown.send("proceed");
  assert.strictEqual(shown.find("[role=alert]").textContent, "Not completed. Check the connection and latest review round.");
  assert.strictEqual(shown.dock.querySelector("[role=status]").textContent, null, "an open form says it in its own line alone: nothing was written on the bar");
});

test("Close now closes the tab at once, and no second time", async () => {
  const page = await open();
  await page.send("proceed");
  page.find("[data-now]").onclick();
  assert.strictEqual(page.closed(), 1);
  await page.pass(10000);
  assert.strictEqual(page.closed(), 1);
});

// A browser closes only a tab that a script or a command opened. The stand-in window never goes, as such a tab.
test("where the browser keeps the tab, the page says so and waits", async () => {
  const page = await open({ lang: "ko" }), t = SAYS.ko;
  await page.send("proceed");
  await page.pass(3000);
  assert.strictEqual(page.closed(), 1);
  assert.deepStrictEqual(page.find(".bye").classes, ["over"], "the stub and the line stand still");
  assert.deepStrictEqual(shows(page), [1, t.left(1)], "the tab gets a moment to go");
  await page.pass(400);
  assert.deepStrictEqual(shows(page), [0, t.self]);
  assert.strictEqual(page.find("#byeLine").attrs.role, "status", "said aloud, since it asks for a step");
  assert.deepStrictEqual([page.find("[data-now]").hidden, page.find("[data-stay]").textContent], [true, t.ok], "one button is left, and it closes the note");
  await page.pass(60000);
  assert.strictEqual(page.closed(), 1, "it does not try again");
  page.find("[data-stay]").onclick();
  assert.strictEqual(page.composer.open, false);
});

test("a question, a change request and an approval the sync refused start no count", async () => {
  for (const action of ["ask", "change"]) {
    const page = await open();
    await page.send(action, "Why this limit?");
    assert.deepStrictEqual(page.sent, [action]);
    assert.strictEqual(page.composer.open, false, "the form left as before");
    await page.pass(10000);
    assert.strictEqual(page.closed(), 0, action);
  }
  for (const action of ["proceed", "merge"]) {
    const page = await open({ refuse: 409 });
    await page.send(action);
    assert.strictEqual(page.find(".bye"), null, "the form stays, with its reason");
    assert.strictEqual(page.find("[role=alert]").textContent, "Not completed. Check the connection and latest review round.");
    await page.pass(10000);
    assert.strictEqual(page.closed(), 0, action);
  }
});

for (const action of ["proceed", "merge"]) test(`${action}: a form closed while its approval was on its way starts no count, and the tab stays`, async () => {
  let answer;
  const page = await open({ wait: new Promise(r => { answer = r; }) });
  const going = page.send(action);
  await settle();
  assert.deepStrictEqual(page.sent, [action], "the approval is on its way");
  // Escape closes a dialog by itself: the reader looks at the page again when the sync answers.
  page.composer.close();
  answer();
  await going;
  await page.pass(5000);
  assert.deepStrictEqual([page.closed(), page.counting(), page.composer.open], [0, 0, false], "no count, no closed tab");
  assert.deepStrictEqual(page.sent, [action], "and the approval went out once, as it would have");
});

test("the line runs out only for who did not ask for less motion, in the time of the count", () => {
  const css = PAGE.match(/<style>([\s\S]*?)<\/style>/)[1], motion = css.indexOf("@media (prefers-reduced-motion: no-preference) {");
  assert.match(css.slice(0, motion), /\.bye > i \{[^}]*transform: scaleX\(0\); transform-origin: left; \}/, "without motion there is no line, and the seconds still count");
  assert.doesNotMatch(css.slice(0, motion), /m-bye/);
  assert.match(css.slice(motion), /\.bye:not\(\.over\) > i \{ animation: m-bye var\(--s\) linear; \} @keyframes m-bye \{ from \{ transform: scaleX\(1\); \} \}/);
  assert.match(PAGE, /\nconst BYE = 3;\n/);
});

test("Stable's page closes its tab the same way", () => {
  const stable = fs.readFileSync(path.join(ROOT, "skills/hub/templates/walkthrough.html"), "utf8");
  for (const has of [/window\.close\(\)/, /function bye\(/, /\nconst BYE = 3;\n/]) assert.match(stable, has);
  assert.ok(unchannel(PAGE) === unchannel(asPreview("templates/walkthrough.html")), "the two pages differ by the channel's strip and the preview's experiments alone");
});
