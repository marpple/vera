"use strict";
// The Canary experiment sent-ticket: the to-do card of an answer that is out looks like a ticket that was punched. Its
// stub takes the tone of the hub at work and a mark for what the answer is, the question steps back, and the answer
// stands over a tear line. The dashboard's own script runs here in a stand-in window, over a state.js and a live.js of
// the test; the look itself was checked in a browser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const page = hub => fs.readFileSync(path.join(ROOT, hub, "templates/dashboard.html"), "utf8");
const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
const decision = (id, o = {}) => ({ id, status: "open", text: `Which limit for ${id}?`, options: ["Ten", "Twenty"], recommend: "Ten", ...o });
const state = (decisions, top = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: [] }], workers: [], decisions, needs: [], log: [], ...top });
const out = (ref, o = {}) => ({ id: "a-" + ref, at: Date.now() - 1000, kind: "decision", ref, ...o });

// The rows the page draws from that state, with these answers out in live.js.
async function draw(s, answers, hub = "canary/skills/hub") {
  const el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const now = new Date().toISOString(), files = { "state.js": ["HUB_STATE", s], "live.js": ["HUB_LIVE", { at: now, stateAt: now, workers: {}, prs: {}, walk: { port: 4321, token: "ab".repeat(16) }, answers }] };
  const ctx = { console, performance, setTimeout() {}, clearTimeout() {}, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: true }) };
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener() {},
    head: { appendChild: e => queueMicrotask(() => { const [name, value] = files[e.src.split("?")[0]] || []; if (!name) return e.onerror(); ctx[name] = structuredClone(value); e.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page(hub).match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const rows = app.innerHTML.split(/<li(?: class="tn-[a-z]+")?>/).slice(1).map(r => r.split("</li>")[0]);
  return id => rows.find(r => r.startsWith(`<span class="stub"><b>${id}</b>`)) || "";
}

test("the row of an answer that is out says what it is: sent, a question to explain it, or saved but not told yet", async () => {
  const row = await draw(state([decision("K1"), decision("K2"), decision("K3"), decision("K4")]), [out("K1", { option: "Twenty" }), out("K2", { explain: true }), out("K3", { option: "Ten", late: true })]);
  assert.match(row("K1"), /<div class="opts"><div class="sent" role="status">Sent to the hub: Twenty · [^<]+<\/div><\/div><div class="how">The hub is handling this answer\./, "sent: no mark of its own, the check is the default");
  assert.match(row("K2"), /<div class="sent" role="status" data-as="ask">Sent to the hub: Not sure\. Explain it more simply · [^<]+<\/div>/);
  assert.match(row("K3"), /<div class="sent" role="status" data-as="late">Saved: Ten · [^<]+<\/div><\/div><div class="how">Saved, but the hub could not be told yet\./);
  assert.match(row("K4"), /<button type="button" class="opt rec" data-ans="0" data-opt="0"[ >]/, "a row with no answer out has its buttons, numbered as before");
  assert.doesNotMatch(row("K4"), /class="sent"/);
});

test("in Korean the marks are the same", async () => {
  const row = await draw(state([decision("K1"), decision("K2")], { lang: "ko" }), [out("K1", { explain: true }), out("K2", { text: "스무 개로 합니다", late: true })]);
  assert.match(row("K1"), /role="status" data-as="ask">허브에 보냄: 잘 모르겠음\. 더 자세히 쉽게 설명해줘 · /);
  assert.match(row("K2"), /role="status" data-as="late">저장함: 스무 개로 합니다 · /);
});

test("an answer in their own words that quotes the button's words is not taken for the button", async () => {
  const row = await draw(state([decision("K1")]), [out("K1", { text: "Not sure. Explain it more simply, please" })]);
  assert.match(row("K1"), /<div class="sent" role="status">Sent to the hub: Not sure\. Explain it more simply, please · /);
  const plain = await draw(state([decision("K1")]), [out("K1", { text: "Twenty, I am not sure" })]);
  assert.match(plain("K1"), /<div class="sent" role="status">Sent to the hub: Twenty, I am not sure · /);
});

test("the stub takes the tone and the mark of the answer, with a notch, and the question steps back over a tear line", () => {
  const css = page("canary/skills/hub").split("<script>")[0];
  assert.match(css, /ol\.todo li:has\(\.sent:not\(\.fail\)\) \{ --mark: var\(--on-solid\); --mark-bg: var\(--clay\); --glyph: url\("data:image\/svg\+xml,/);
  assert.match(css, /ol\.todo li:has\(\.sent\[data-as=late\]\) \{ --mark: var\(--on-amber\); --mark-bg: var\(--amber\);/);
  assert.match(css, /ol\.todo li:has\(\.sent\[data-as=ask\]\) \{ --mark: var\(--on-solid\); --mark-bg: var\(--check\);/);
  assert.match(css, /ol\.todo li:has\(\.sent:not\(\.fail\)\) \.stub \{ position: relative; background: var\(--mark-bg\); color: var\(--mark\); \}/);
  assert.match(css, /\.stub::before \{ content: ""; position: absolute; left: -7px;[^}]*border-radius: 50%; background: var\(--bg\); \}/, "the notch");
  assert.match(css, /\.stub::after \{[^}]*background: currentColor;[^}]*mask: var\(--glyph\) center \/ contain no-repeat; \}/, "the mark");
  assert.match(css, /ol\.todo li:has\(\.sent:not\(\.fail\)\) \.q \{[^}]*-webkit-line-clamp: 2;[^}]*color: var\(--mute\); \}/);
  assert.match(css, /ol\.todo li:has\(\.sent:not\(\.fail\)\) \.how \{[^}]*border-top: 1px dashed var\(--edge\); \}/);
  // An answer that was refused keeps its buttons and its own line: none of this is for it.
  assert.doesNotMatch(css, /li:has\(\.sent\) /);
  // The stub turns over once, when the answer appears, and only for a reader who did not ask for less motion.
  const [still, moving] = css.split("@media (prefers-reduced-motion: no-preference)");
  assert.doesNotMatch(still, /m-flip|m-punch|m-mark/);
  assert.match(moving, /ol\.todo li:has\(\.sent\.in\) \.stub \{ animation: m-flip 380ms var\(--ease\); \}/);
});

test("Stable's row is as it was", async () => {
  const row = await draw(state([decision("K1")]), [out("K1", { option: "Ten", late: true })], "skills/hub");
  assert.match(row("K1"), /<div class="sent" role="status">Saved: Ten · /);
  assert.doesNotMatch(page("skills/hub"), /data-as|--glyph|m-flip/);
});

// Each set is applied for real, one patch after the other: `git apply --check a b` compares each with the clean root alone.
test("the experiment applies to the clean root alone, and before and after the others in the profile's order", t => {
  const NAME = "sent-ticket", { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== NAME);
  assert.ok(others.length < features.length, "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), NAME + "-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
  };
  apply([NAME]);
  // The first other one, the first two, and so on: a later one may need those before it.
  others.forEach((_, k) => { const some = others.slice(0, k + 1); for (const names of [some, [NAME, ...some], [...some, NAME]]) apply(names); });
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", NAME], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});
