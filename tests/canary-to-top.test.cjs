"use strict";
// The Canary experiment to-top: on a dashboard or walkthrough that is scrolled by a screen, a button at the bottom right leads
// back to the top, and its edge fills as far as the page was scrolled. Each page's own scripts run here in a stand-in window
// that keeps the rules a browser has: a redraw changes the page's height with no scroll event, and a window its own with only
// a resize. What that window cannot show (the layout, the keys, the motion) is checked in a real browser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(ROOT, "canary/skills/hub/templates", file), "utf8");
const NAME = { ko: "맨 위로", en: "Back to top" }, SCREEN = 1000, LONG = 5000; // a window 1000 px high, and a page that scrolls by 4000
const WALK = { item: "N1", round: 1, title: "Adds one", files: [], qa: [], review: [] };
const each = (name, fn) => { for (const file of ["dashboard.html", "walkthrough.html"]) test(`${file}: ${name}`, () => fn(file)); };
const cssOf = file => read(file).match(/<style>([\s\S]*?)<\/style>/)[1];
// What the rule for exactly this selector declares, the last one when there are several.
const rule = (css, selector) => { const at = css.split("\n").flatMap(l => l.split("}")).filter(r => r.split("{")[0].trim() === selector); assert.ok(at.length, `no rule for ${selector}`); return at.pop().split("{")[1]; };

async function open(file, { height = LONG, lang = "en" } = {}) {
  const html = read(file), tag = (html.match(/<button id="toTop"[^>]*>/) || [])[0], scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(tag, "the page has a button that leads to the top");
  assert.ok(html.indexOf(tag) > html.indexOf('<main id="app"></main>'), "it stands outside the part that is redrawn");
  const heard = {}, polls = [], sizes = [], draws = [], scrolls = [], focused = [], settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
  const listen = (type, fn) => (heard[type] ||= []).push(fn), fire = type => (heard[type] || []).forEach(fn => fn({ type, target: document }));
  const el = more => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {}, ...more });
  let drawn = "";
  const app = el({ focus(o) { if (app.tabIndex === -1) { document.activeElement = app; focused.push(o); } } });
  Object.defineProperty(app, "innerHTML", { get: () => drawn, set: v => { drawn = v; for (const fn of draws) queueMicrotask(fn); } });
  const ring = { dash: "", setAttribute: (k, v) => { if (k === "stroke-dasharray") ring.dash = v; } }, clicks = [];
  const attrs = new Map([...tag.matchAll(/ ([\w-]+)(?:="([^"]*)")?/g)].slice(1).map(m => [m[1], m[2] || ""]));
  const button = { setAttribute: (k, v) => attrs.set(k, String(v)), toggleAttribute: (k, on) => { if (on) attrs.set(k, ""); else attrs.delete(k); }, set title(v) { attrs.set("title", v); },
    querySelector: q => { assert.strictEqual(q, ".edge path + path"); return ring; }, addEventListener: (type, fn) => { assert.strictEqual(type, "click"); clicks.push(fn); } };
  const body = {}, documentElement = { clientHeight: SCREEN, scrollHeight: height };
  const document = { title: "", body, documentElement, scrollingElement: documentElement, activeElement: body, addEventListener() {}, createElement: () => ({ remove() {} }),
    getElementById: k => k === "app" ? app : k === "toTop" ? button : k === "reviewDock" || k === "composer" ? el() : null,
    head: { appendChild(s) {
      const [name, v] = { "state.js": ["HUB_STATE", { title: "F", lang, lanes: [], workers: [], decisions: [], log: [] }], "walkthroughs/N1-w1.js": ["HUB_WALK", WALK] }[s.src.split("?")[0]] || [];
      queueMicrotask(() => { if (!v) return s.onerror(); ctx[name] = structuredClone(v); s.onload(); });
    } } };
  const watcher = (target, seen) => class { constructor(fn) { this.fn = fn; } observe(e) { if (e === target) { seen.push(this.fn); queueMicrotask(this.fn); } } };
  const ctx = { console, queueMicrotask, URLSearchParams, performance, setTimeout() {}, clearTimeout() {}, matchMedia: () => ({ matches: true }), navigator: { platform: "" }, location: { search: "?w=N1-w1", hash: "" }, document,
    addEventListener: listen, setInterval: (fn, ms) => { if (ms === 5000) polls.push(fn); }, innerHeight: SCREEN, scrollY: 0, ResizeObserver: watcher(body, sizes), MutationObserver: watcher(app, draws),
    scrollTo: o => { scrolls.push({ ...o }); to(o.top); } };
  const far = () => Math.max(0, documentElement.scrollHeight - ctx.innerHeight), to = y => { ctx.scrollY = Math.min(y, far()); fire("scroll"); };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts.filter((s, k) => k === 0 || s.includes('getElementById("toTop")'))) vm.runInContext(s, ctx);
  await settle();
  return { attrs, app, document, scrolls, focused, to, far, button,
    shown: () => !attrs.has("inert"), fill: () => { const [on, off] = ring.dash.split(" ").map(Number); assert.strictEqual(off, 100, ring.dash); return on; },
    click: () => clicks.forEach(fn => fn({})),
    grow: h => { documentElement.scrollHeight = h; sizes.forEach(fn => fn()); }, // a redraw or an unfolding: the page has another height, and no scroll event says so
    resize: h => { ctx.innerHeight = documentElement.clientHeight = h; fire("resize"); },
    redraw: async l => { lang = l; polls.forEach(fn => fn()); await settle(); } };
}

each("the button is hidden at the top and on a short page, shows from 0.8 of a screen on, and a click leads back to the top", async file => {
  const page = await open(file);
  assert.strictEqual(page.shown(), false, "at the top");
  page.to(799);
  assert.strictEqual(page.shown(), false, "just before the limit");
  page.to(800);
  assert.strictEqual(page.shown(), true, "at the limit");
  page.click();
  assert.deepStrictEqual(page.scrolls, [{ top: 0 }], "the page's own rule says whether it moves smoothly");
  assert.strictEqual(page.shown(), false, "gone at the top");
  const short = await open(file, { height: 1790 });
  short.to(short.far());
  assert.strictEqual(short.shown(), false, "a page too short for the limit");
});

each("the hidden button takes no focus and no click, and a hidden one does not keep the focus", async file => {
  assert.match(read(file), /<button id="toTop" type="button"[^>]* inert>/, "hidden before the script ran");
  assert.match(rule(cssOf(file), "#toTop[inert]"), /visibility: hidden/, "also where the browser does not know inert");
  const page = await open(file);
  page.to(2000);
  page.document.activeElement = page.button;
  page.to(1500);
  await page.redraw("ko");
  assert.strictEqual(page.document.activeElement, page.button, "it keeps the focus while it shows, over a redraw too");
  page.click();
  assert.strictEqual(page.document.activeElement, page.app, "the start of the page has it");
  assert.deepStrictEqual(page.focused.map(o => ({ ...o })), [{ preventScroll: true }]);
  page.to(2000);
  page.document.activeElement = page.document.body;
  page.to(0);
  assert.strictEqual(page.focused.length, 1, "it takes the focus from nothing else");
});

each("the edge fills as far as the page was scrolled, also after a redraw and a resize", async file => {
  const page = await open(file);
  assert.strictEqual(page.fill(), 0);
  page.to(2000);
  assert.strictEqual(page.fill(), 50);
  page.to(page.far());
  assert.strictEqual(page.fill(), 100);
  page.grow(9000); // the reader stays at 4000, now the middle
  assert.strictEqual(page.fill(), 50, "after a redraw that made the page longer");
  page.resize(4000);
  assert.strictEqual(page.fill(), 80, "after a window that changed its height");
  assert.strictEqual(page.shown(), true);
  page.resize(5001);
  assert.strictEqual(page.shown(), false, "less than 0.8 of the higher window");
});

each("the button has its name in both locales, also when a redraw changes the language", async file => {
  for (const [lang, other] of [["ko", "en"], ["en", "ko"]]) {
    const page = await open(file, { lang }), names = () => [page.attrs.get("title"), page.attrs.get("aria-label")];
    page.to(2000);
    assert.deepStrictEqual(names(), [NAME[lang], NAME[lang]]);
    await page.redraw(other);
    assert.deepStrictEqual(names(), [NAME[other], NAME[other]], "no scroll came since");
  }
});

each("the button stands in the free margin or at the corner, under what floats, over nothing at the end of the page, and still for who asked for less motion", file => {
  const css = cssOf(file), own = rule(css, "#toTop"), px = (body, prop) => Number(body.match(new RegExp(`(?:^|[ ;])${prop}: (\\d+)`))[1]);
  assert.match(own, /position: fixed;/);
  assert.match(own, /right: max\(16px, calc\(50% - 668px\)\);/, "beside the 1200 px of the content: 600, a gap of 20, and its own 48");
  assert.deepStrictEqual([px(own, "width"), px(own, "height")], [48, 48]);
  const room = css.lastIndexOf("main { padding-bottom:");
  assert.ok(room > css.lastIndexOf("main { padding: "), "no later rule takes the room away");
  assert.ok(px(css.slice(room).match(/\{([^}]*)\}/)[1], "padding-bottom") >= px(own, "bottom") + 48, "the page ends above the button");
  for (const over of [".mini", ".sb", ...(file === "walkthrough.html" ? ["#tip"] : [])]) assert.ok(px(own, "z-index") < px(rule(css, over), "z-index"), over);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ #toTop, #toTop \* \{ transform: none !important; transition: none !important; \} \}/);
});

// Each set is applied for real, one patch after the other: `git apply --check a b` compares each with the clean root alone.
test("the experiment applies to the clean root alone, and before and after the others in the profile's order", t => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8")), others = features.filter(n => n !== "to-top");
  assert.ok(others.length < features.length, "the profile lists it");
  const apply = names => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "to-top-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(ROOT, "skills/hub"), path.join(dir, "skills/hub"), { recursive: true });
    for (const n of names) assert.doesNotThrow(() => execFileSync("git", ["apply", "--no-index", "--whitespace=error", path.join(ROOT, "tools/canary", n + ".patch")], { cwd: dir, stdio: "pipe" }), `${n} of ${names.join(", ")}`);
  };
  apply(["to-top"]);
  // The first other one, the first two, and so on: a later one may need those before it.
  others.forEach((_, k) => { const some = others.slice(0, k + 1); for (const names of [some, ["to-top", ...some], [...some, "to-top"]]) apply(names); });
  assert.match(execFileSync(process.execPath, ["tools/package-canary.cjs", "--promotion", "to-top"], { cwd: ROOT, stdio: "pipe", encoding: "utf8" }), /^diff --git a\/skills\/hub\/templates\/dashboard\.html /);
});
