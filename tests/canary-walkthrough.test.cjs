"use strict";
// The Canary walkthrough: what walkcheck asks of the worker's code guide and words, what the page draws from them, and
// that the page still draws a round written before they existed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawnSync } = require("node:child_process");

const HUB = path.join(__dirname, "..", "canary", "skills", "hub");
const read = f => fs.readFileSync(path.join(HUB, f), "utf8");

// ---- walkcheck
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" });

// One repo with one feature commit, shared by every case: walkcheck never changes the worktree.
let made;
function fixture() {
  if (made) return made;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "canary-walk-")), wt = path.join(root, "wt"), walks = path.join(root, "hub", "walkthroughs");
  fs.mkdirSync(wt); fs.mkdirSync(walks, { recursive: true });
  git(wt, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(wt, "app.js"), "const a = 1;\nmodule.exports = a;\n");
  fs.writeFileSync(path.join(wt, "long.js"), "x;\n".repeat(300));
  git(wt, "add", "."); git(wt, "commit", "-qm", "base"); git(wt, "branch", "base");
  fs.writeFileSync(path.join(wt, "app.js"), "const a = 2;\nconst b = a + 1;\nmodule.exports = b;\n");
  git(wt, "add", "."); git(wt, "commit", "-qm", "feature");
  fs.writeFileSync(path.join(root, "hub", "state.js"), 'window.HUB_STATE = { lanes: [{ items: [{ id: "S9" }, { id: "N2" }] }] };\n');
  return made = { root, wt, walks, head: git(wt, "rev-parse", "--short", "HEAD").trim() };
}
test.after(() => { if (made) fs.rmSync(made.root, { recursive: true, force: true }); });

const good = () => ({
  item: "S9", round: 1, title: "Adds one", head: fixture().head, base: "base", kind: "behaviour",
  purpose: { why: "w", after: "a", spec: [{ id: "C1", title: "One is added", text: "C1: the sum is one more" }] },
  terms: { D4: { name: "the rounding rule", means: "Sums are never rounded." } },
  map: { layers: ["code"], nodes: [{ id: "app", label: "app", layer: "code", file: "app.js", state: "changed" }], links: [] },
  flow: [{ title: "adds one", file: "app.js", line: 2, code: "const b = a + 1;", node: "app" }],
  guide: [{ title: "The sum", text: "It follows D4.", parts: [{ file: "app.js", from: 1, to: 3, notes: [{ line: 2, text: "Adds one." }] }] }],
  files: [{ path: "app.js", added: 3, removed: 2, role: "the sum" }],
});
function check(change) {
  const f = fixture(), data = good(); change?.(data);
  const file = path.join(f.walks, "S9-w1.js");
  fs.writeFileSync(file, "window.HUB_WALK = " + JSON.stringify(data) + ";\n");
  const r = spawnSync(process.execPath, [path.join(HUB, "templates", "walkcheck.cjs"), file, f.wt, "base"], { env, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr, diff: path.join(f.walks, "S9-w1.diff.js") };
}

test("walkcheck passes a guide over real lines and hands its code to the page", () => {
  const r = check();
  assert.equal(r.out, "ok\n");
  const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(r.diff, "utf8"), ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.window.HUB_DIFF.code)), [{ file: "app.js", from: 1, lines: ["const a = 2;", "const b = a + 1;", "module.exports = b;"] }]);
});

for (const [name, change, says] of [
  ["a behaviour round without a guide", d => { delete d.guide; }, /^missing field: guide \(.*parts: \[\{ file, from, to, notes/m],
  ["a chapter without text", d => { d.guide[0].text = " "; }, /^guide\[0\]: missing text$/m],
  ["a chapter without code", d => { d.guide[0].parts = []; }, /^guide\[0\]: missing parts/m],
  ["a file that is not there", d => { d.guide[0].parts[0].file = "gone.js"; }, /^guide\[0\]: gone\.js does not exist at the head$/m],
  ["lines past the end of the file", d => { d.guide[0].parts[0].to = 4; }, /^guide\[0\]: app\.js lines 1 to 4 — the file has 3 lines$/m],
  ["a part longer than the page draws", d => { d.guide.push({ title: "t", text: "t", parts: [{ file: "long.js", from: 1, to: 201 }] }); }, /^guide\[1\]: long\.js lines 1 to 201 — a part holds at most 200 lines/m],
  ["a note outside its part", d => { d.guide[0].parts[0].from = 2; d.guide[0].parts[0].notes[0].line = 1; }, /^guide\[0\]: the note at app\.js:1 is outside its part \(2 to 3\)$/m],
  ["a flow step no chapter explains", d => { d.guide[0].parts[0].from = 3; d.guide[0].parts[0].notes = []; }, /^flow\[0\]: app\.js:2 is in no part of the guide/m],
  ["a spec line without a title", d => { delete d.purpose.spec[0].title; }, /^purpose\.spec C1: missing title/m],
  ["a term without its meaning", d => { delete d.terms.D4.means; }, /^terms D4: missing means$/m],
  ["a code in a part's name", d => { d.map.nodes[0].label = "L7 screen"; }, /^terms: L7 \(in map\) is not explained/m],
  ["a code that terms do not explain, named once with every place", d => { d.terms = {}; d.risks = [{ area: "money", guard: "D4 holds, and D4 again" }]; }, /^terms: D4 \(in guide, risks\) is not explained: add terms\["D4"\]/m],
]) test(`walkcheck refuses ${name}`, () => { const r = check(change); assert.equal(r.code, 1, r.out); assert.match(r.out, says); assert.equal(r.out.trim().split("\n").length, 1, r.out); });

test("walkcheck leaves alone the words the page explains by itself, and code in backticks", () => {
  const r = check(d => { d.unverified = ["C1 on S9 waits for N2", "`X1` and v2.X3 and a UTF-8 file, ES2024"]; d.qa = [{ q: "Why Z9?", a: "Z9" }]; });
  assert.equal(r.out, "ok\n");
});

test("walkcheck asks no guide of a mechanical or a docs round", () => {
  for (const kind of ["mechanical", "docs"]) assert.equal(check(d => { d.kind = kind; delete d.guide; if (kind === "docs") delete d.purpose.spec; }).out, "ok\n", kind);
});

// ---- the page
const page = read("templates/walkthrough.html");
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// The page's own script with a document that only holds what it writes, as in walkthrough-lang.test.cjs.
async function render(walk, { diff, state, library, id = "S9-w1" } = {}) {
  const app = { innerHTML: "", querySelectorAll: () => [] };
  const ctx = { console, queueMicrotask, URLSearchParams, setInterval() {}, addEventListener() {}, navigator: { platform: "" }, location: { search: `?w=${id}`, hash: "" } };
  ctx.window = ctx;
  ctx.document = {
    title: "", documentElement: {}, addEventListener() {}, getElementById: k => k === "app" ? app : null, createElement: () => ({ remove() {} }),
    head: { appendChild(el) {
      const file = el.src.split("?")[0], [name, v] = file.endsWith(".diff.js") ? ["HUB_DIFF", diff] : file.startsWith("walkthroughs/") ? ["HUB_WALK", walk] : file === "state.js" ? ["HUB_STATE", state] : [];
      queueMicrotask(() => { if (!v) return el.onerror?.(); ctx[name] = JSON.parse(JSON.stringify(v)); el.onload(); });
    } },
  };
  vm.createContext(ctx);
  if (library) vm.runInContext(library, ctx);
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
  return app.innerHTML;
}
const EN = { lang: "en", title: "F", repo: "o/r", lanes: [{ name: "l", items: [{ id: "S9", title: "Sum", status: "walk", pr: 7, walkthrough: "S9-w1" }] }] };
const DIFF = { head: "abc1234", base: "main", files: [{ path: "app.js", lines: ["@@ -1,2 +1,2 @@", "-const a = 1;", "+const a = 2;", " module.exports = a;"] }],
  code: [{ file: "app.js", from: 1, lines: ["const a = 2;", "module.exports = a;", "", "last <line>"] }] };
const walk = change => { const d = { ...JSON.parse(JSON.stringify(GOOD)), head: "abc1234" }; change?.(d); return d; };
const GOOD = { item: "S9", round: 1, title: "Adds one", owner: "Dev", worker: "Worker S9", date: "2026-11-13", base: "main", branch: "b", kind: "behaviour",
  purpose: { why: "It keeps D4.", after: "a", spec: [{ id: "C1", title: "One is added", text: "The sum is one more" }] },
  terms: { D4: { name: "the rounding rule", means: "Sums are never rounded." } },
  map: { layers: ["code"], nodes: [{ id: "app", label: "the sum", layer: "code", file: "app.js", state: "changed" }], links: [] },
  flow: [{ title: "adds one", file: "app.js", line: 1, code: "const a = 2;", node: "app" }],
  guide: [{ title: "How it adds", text: "One place adds.", parts: [{ file: "app.js", from: 1, to: 4, notes: [{ line: 1, text: "The new value." }] }] }],
  tests: [{ spec: "C1", test: "adds", file: "app.js", line: 1, asserts: "two", red: "1 !== 2" }], files: [{ path: "app.js", added: 1, removed: 1, role: "the sum" }] };

test("the page has six sections in both languages, and English holds no Hangul", async () => {
  for (const lang of ["en", "ko"]) {
    const html = await render(walk(), { diff: DIFF, state: { ...EN, lang } });
    assert.deepEqual([...html.matchAll(/<section class="sec" id="s(\d)"/g)].map(m => m[1]), ["1", "2", "3", "4", "5", "6"]);
    assert.equal(HANGUL.test(html), lang === "ko");
    assert.ok(html.includes('href="https://github.com/o/r/pull/7"'), "the way to the pull request");
  }
});

test("a code is shown by the name its term gives, and a spec line by its title", async () => {
  const html = await render(walk(), { diff: DIFF, state: EN });
  assert.match(html, /It keeps <span class="tm tip"[^>]*data-tip="D4 · Sums are never rounded\."[^>]*>the rounding rule<small>D4<\/small><\/span>\./);
  assert.match(html, /<summary class="tt">One is added <span class="id">C1<\/span><\/summary><p>The sum is one more<\/p>/);
});

test("the guide draws its lines with the change marked, the note under its line, and lines the diff does not hold", async () => {
  const html = await render(walk(), { diff: DIFF, state: EN }), chapter = html.slice(html.indexOf('id="ch0"'), html.indexOf('class="fi"'));
  assert.match(chapter, /class="r del/); assert.match(chapter, /class="r add/);
  assert.match(chapter, /<div class="cm"><b class="pn">1<\/b><span>The new value\.<\/span><\/div>/);
  assert.ok(chapter.includes("last &lt;line&gt;"), "line 4 is outside the diff and comes from the guide's own code");
});

test("a round written before the guide, the terms and the titles still draws, with a chapter per flow step", async () => {
  const html = await render(walk(d => { delete d.guide; delete d.terms; delete d.purpose.spec[0].title; }), { diff: { ...DIFF, code: undefined }, state: EN });
  assert.match(html, /id="ch0"[\s\S]*?adds one/);
  assert.ok(html.includes("The sum is one more") && html.includes("It keeps D4."));
  assert.doesNotMatch(html, /undefined|NaN/);
});

test("what the worker wrote cannot become markup", async () => {
  const x = "<img src=x onerror=alert(1)>", html = await render(walk(d => {
    d.title = x; d.purpose.why = x; d.guide[0].title = x; d.guide[0].text = x; d.guide[0].parts[0].notes[0].text = x; d.terms.D4 = { name: x, means: `"${x}` }; d.purpose.after = "D4"; d.purpose.spec[0].title = x;
  }), { diff: DIFF, state: EN });
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes('data-tip="D4 · "<'), "the tip's quote is escaped");
});

test("the colour library is the one the page loads, runs by itself, and ships with its licence", async () => {
  const lib = read("templates/highlight.min.js"), ctx = {};
  assert.ok(page.includes('<script src="highlight.min.js"></script>'));
  vm.createContext(ctx); vm.runInContext(lib, ctx);
  assert.match(vm.runInContext('hljs.highlight("const a = 1", { language: "javascript" }).value', ctx), /<span class="hljs-keyword">const<\/span>/);
  assert.match(read("licenses/highlight.js.txt"), /BSD 3-Clause License[\s\S]*Ivan Sagalaev/);
});

// ---- the preview's own copy lists: template-copies.test.cjs reads the stable ones
test("every place that copies the preview's templates copies all of them", () => {
  const names = fs.readdirSync(path.join(HUB, "templates")).filter(n => !n.startsWith(".") && n !== "state.js").sort(), found = [];
  for (const file of ["SKILL.md", "references/start.md", "references/upgrade.md"]) for (const m of read(file).matchAll(/(?:^\| |[Cc]opy )((?:`[^`]+`(?:, and |, | and )?){3,})(?: from (?:this skill's )?`templates\/`| \| copied from this skill's `templates\/`)/gm)) {
    found.push(file);
    assert.deepEqual([...m[1].matchAll(/`([^`]+)`/g)].map(x => x[1]).filter(n => n !== "state.js").sort(), names, file);
  }
  assert.deepEqual(found, ["SKILL.md", "SKILL.md", "references/start.md", "references/upgrade.md"]);
});
