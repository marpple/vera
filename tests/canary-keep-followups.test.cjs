"use strict";
// keep-followups, a part of Stable and of the preview: a review finding that did not block is a follow-up. The hub sends none to the
// worker unless the developer asked for it, and the walkthrough page shows it as kept for later, not as open work.
// The page's own script runs here in a stand-in window, as in walkthrough.test.cjs. What a hub does with the rule is
// shown by a run of a real hub, not here.
// The page of these cases is Stable's, with the words of walk-focus: a finding that did not block is "set aside", and the first
// section names the first of them in a row its heading does not count. canary-walk-focus.test.cjs holds that row's own cases.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { unchannel, asPreview } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const read = (...f) => fs.readFileSync(path.join(ROOT, ...f), "utf8");
const PAGE = read("skills/hub/templates/walkthrough.html");
const RULES = read("canary/skills/hub/references/review.md");

// One numbered step of "After the verdict", with its bullets.
function step(text, n) {
  const lines = text.slice(text.indexOf("\n## After the verdict")).split("\n"), from = lines.findIndex(l => l.startsWith(`${n}. `));
  assert.ok(from > 0, `step ${n} of "After the verdict"`);
  const to = lines.findIndex((l, k) => k > from && /^(\d+\. |## )/.test(l));
  return lines.slice(from, to < 0 ? undefined : to).join("\n");
}

test("the preview's hub sends the worker no finding that did not block: not after a PASS, not with a CHANGES, not with FIX-DOC", () => {
  const pass = step(RULES, 3), changes = step(RULES, 4), page = step(RULES, 7);
  assert.match(pass, /^3\. \*\*PASS\*\*/);
  assert.ok(pass.includes("The non-blocking findings stay in the saved verdict"), "the final report reads them there");
  for (const said of ["the non-blocking findings are follow-ups, at every level", "Send the worker none of them, and hold no `APPROVED` back for one",
    "a fix after a PASS moves the head and opens another round", "Leave the `fix` of each empty: the page shows a finding without one as kept for later",
    // The one way in, and where the hub finds it.
    "Only the developer's own request puts one into this pull request (\"Something needs a fix\" in the walkthrough conversation, or a change request: [walkthrough.md](walkthrough.md), \"The answer\")",
    "do it then, and write in that finding's `fix` what was done"])
    assert.ok(pass.includes(said), `step 3: ${said}`);
  assert.match(changes, /^4\. \*\*CHANGES\*\*/);
  assert.ok(changes.includes("Of the findings, the message carries only the blocking ones. Add no non-blocking finding to it and send none after it"), "step 4");
  assert.ok(changes.includes("A held rebase goes out in the same message"), "step 4 still sends a held rebase with it: the rule is about findings");
  assert.match(page, /^7\. \*\*Only the walkthrough\.\*\*/);
  assert.ok(page.includes("Of the findings, `FIX-DOC` carries only the page's blocking ones (step 3)"), "step 7");
  assert.ok(page.includes("the `FIX-DOC` names its SHA"), "step 7 still names a held rebase");
  // The step ends with "write each finding's `fix`": said of a kept finding too, the page would show it as handled.
  assert.ok(page.includes("Once the page is right, the `fix` you write is that of each blocking finding: what you checked. A non-blocking finding of the same round keeps its `fix` empty (step 3)"), "step 7: whose fix the hub writes");
  // Each is a bullet of its own, so no long line of the steps grows by it.
  for (const first of ["   - Either way the non-blocking findings are follow-ups", "   - Of the findings, the message carries only the blocking ones", "   - Of the findings, `FIX-DOC` carries only the page's blocking ones",
    "   - Once the page is right, the `fix` you write is that of each blocking finding"]) {
    const line = RULES.split("\n").find(l => l.startsWith(first));
    assert.ok(line && line.length < 900, `a bullet of its own: ${first}`);
  }
});

test("Stable has the same review rule, page and sentence that describes it, and the worker protocol says nothing of it", () => {
  // One text for both, but for what an experiment of the profile adds to the preview's (asPreview).
  for (const file of ["references/review.md", "references/walkthrough.md"]) assert.ok(asPreview(file) === read("canary/skills/hub", file), `${file}: one text for both`);
  assert.ok(read("skills/hub/references/review.md").includes("the non-blocking findings are follow-ups, at every level"));
  assert.ok(unchannel(read("canary/skills/hub/templates/walkthrough.html")) === unchannel(asPreview("templates/walkthrough.html")), "the two pages differ by the channel's strip and the preview's experiments alone");
  const told = read("skills/hub/references/walkthrough.md");
  assert.ok(told.includes("Section 1 gathers what is open: findings that still block (the `non-blocking` ones it counts in one line, as kept for later), what is not verified, promises without a test."), "what the hub is told the first section holds");
  // protocolhash.cjs hashes, of walkthrough.md, the first js block of "What the worker hands you": the rule is the hub's, and that block does not name it.
  const block = told.slice(told.indexOf("\n## What the worker hands you")).match(/^```js\n([\s\S]*?)^```$/m)[1];
  assert.doesNotMatch(block, /non-blocking|kept for later/);
});

// The page's own script with a document that only holds what it writes.
async function render(walk, lang) {
  const parts = {}, app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  const part = k => parts[k] ||= { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], scrollIntoView() {} };
  const state = { lang, title: "F", repo: "o/r", lanes: [{ name: "l", items: [{ id: "S9", title: "Sum", status: "walk", walkthrough: "S9-w1" }] }] };
  const ctx = { console: { ...console, error() {} }, queueMicrotask, URLSearchParams, setInterval() {}, addEventListener() {}, CSS: { escape: x => x },
    navigator: { platform: "", clipboard: { writeText: async () => {} } }, location: { search: "?w=S9-w1", pathname: "/hub/walkthrough.html", hash: "" } };
  ctx.window = ctx;
  ctx.document = {
    title: "", documentElement: { style: {} }, addEventListener() {}, createElement: () => ({ remove() {} }), querySelector: () => null,
    getElementById: k => k === "app" ? app : /^(s|b|ch)\d+$/.test(k) ? part(k) : null,
    head: { appendChild(el) {
      const file = el.src.split("?")[0], [name, v] = file.endsWith(".diff.js") ? ["HUB_DIFF", DIFF] : file.startsWith("walkthroughs/") ? ["HUB_WALK", walk] : file === "state.js" ? ["HUB_STATE", state] : [];
      queueMicrotask(() => { if (!v) return el.onerror?.(); ctx[name] = JSON.parse(JSON.stringify(v)); el.onload(); });
    } },
  };
  vm.createContext(ctx);
  vm.runInContext(PAGE.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
  return require("./page.cjs").unwrapped(app.innerHTML);
}
const sectionOf = (html, n) => html.slice(html.indexOf(`id="b${n}"`), n < 6 ? html.indexOf(`id="b${n + 1}"`) : undefined);
// The head of a section, where the page writes how much of it is open.
const leadOf = (html, n) => (sectionOf(html, n).match(/<div class="lead">.*?<\/div>/s) || [""])[0];
const count = (html, text) => html.split(text).length - 1;
const DIFF = { head: "abc1234", base: "main", files: [{ path: "app.js", lines: ["@@ -1,2 +1,2 @@", "-const a = 1;", "+const a = 2;", " module.exports = a;"] }],
  code: [{ file: "app.js", from: 1, lines: ["const a = 2;", "module.exports = a;"] }] };
const walk = review => ({ item: "S9", round: 1, head: "abc1234", title: "Adds one", owner: "Dev", worker: "Worker S9", date: "2026-12-25", base: "main", branch: "b", kind: "behaviour",
  purpose: { why: "It was one short.", after: "a", spec: [{ id: "C1", title: "One is added", text: "The sum is one more" }] },
  map: { layers: ["code"], nodes: [{ id: "app", label: "the sum", layer: "code", file: "app.js", state: "changed" }], links: [] },
  flow: [{ title: "adds one", file: "app.js", line: 1, code: "const a = 2;", node: "app" }],
  guide: [{ title: "How it adds", text: "One place adds.", parts: [{ file: "app.js", from: 1, to: 2, notes: [{ line: 1, text: "The new value." }] }] }],
  tests: [{ spec: "C1", test: "adds", file: "app.js", line: 1, asserts: "two", red: "1 !== 2" }], files: [{ path: "app.js", added: 1, removed: 1, role: "the sum" }], review });
// A round that asked for changes and one that passed.
const PASSED = [
  { round: 1, verdict: "CHANGES", head: "aaa1111", findings: [{ level: "blocking", file: "app.js", line: 1, what: "One short", fix: "Adds one now" }, { level: "non-blocking", file: "app.js", line: 2, what: "Name the export" }] },
  { round: 2, verdict: "PASS", head: "abc1234", findings: [{ level: "non-blocking", file: "app.js", line: 1, what: "Name the constant" }, { level: "non-blocking", file: "app.js", line: 2, what: "Drop the comment" }] }];
const SAYS = {
  en: { kept: "3 review notes did not block. They are not fixed in this PR: the hub lists them in the final report as follow-ups. To have one fixed now, ask the hub for the change.", see: "See them under Review", label: "Set aside", round: "2 findings · 0 handled · 2 set aside", old: "2 findings · 1 handled · 1 set aside" },
  ko: { kept: "병합을 막지 않는 리뷰 지적 3건은 이 PR에서 고치지 않습니다. 허브가 최종 보고서에 후속 작업으로 모읍니다. 지금 고치려면 허브에 수정을 요청하세요.", see: "‘리뷰와 위험’에서 보기", label: "미룬 지적", round: "지적 2건 · 처리 0건 · 미룬 지적 2건", old: "지적 2건 · 처리 1건 · 미룬 지적 1건" } };

for (const lang of ["en", "ko"]) test(`${lang}: after a PASS the page's first section holds one line for the findings that did not block, and its review section lists them as kept`, async () => {
  const html = await render(walk(PASSED), lang), first = sectionOf(html, 1), review = sectionOf(html, 5), S = SAYS[lang];
  assert.ok(first.includes(`${S.kept} <a href="#s5">${S.see}</a>`), "one line, which leads to the review section");
  assert.equal(count(first, "<li class="), 1, "one row and no other");
  assert.match(first, new RegExp(`<ul class="rows"><li class=""><span class="stub">→<small>${S.label}</small></span>`), "the row is quiet: neither hot nor open");
  for (const what of ["Name the export", "Name the constant", "Drop the comment"]) {
    assert.ok(first.includes(`<li>${what}</li>`), `named in that row, without a way to the code: ${what}`);
    assert.ok(review.includes(what), `listed with the review: ${what}`);
  }
  assert.doesNotMatch(leadOf(html, 1), /<small>/, "nothing to check is counted for them");
  assert.doesNotMatch(leadOf(html, 5), /<small>/, "and none is open in the review");
  assert.equal(count(review, `<li class=""><span class="stub">→<small>${S.label}</small></span>`), 3, "each is marked as kept, not as open");
  assert.equal(count(review, `<li class="yes"><span class="stub">✓`), 1, "the one that blocked and was fixed is handled");
  assert.ok(review.includes(`<small>${S.round}</small>`), "the last round says how many it keeps");
  assert.ok(review.includes(S.old), "and so does the round before it");
  assert.doesNotMatch(sectionOf(html, 4), /class="pill watch">[^<]*\d<\/span>/, "no file is marked as having open notes");
});

test("a finding that blocks and has no fix is still what the page opens with, beside the line for the others", async () => {
  const html = await render(walk([{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "app.js", line: 1, what: "One short" }, { level: "non-blocking", file: "app.js", line: 2, what: "Name the export" }] }]), "en");
  const first = sectionOf(html, 1), review = sectionOf(html, 5);
  assert.match(leadOf(html, 1), /<small>1 to check<\/small>/);
  assert.match(first, /<li class="hot"><span class="stub">1<small>Open notes<\/small><\/span>.*<span class="pill bad">Must fix<\/span> One short <a [^>]*href="#4:0:1"/s);
  assert.ok(first.includes("1 review note did not block. It is not fixed in this PR: the hub lists it in the final report as a follow-up. To have it fixed now, ask the hub for the change."), "the singular");
  assert.ok(first.includes('<ul class="pl few"><li>Name the export</li></ul>') && !/class="(hot|no)">(?:(?!<\/li><li class="">).)*Name the export/s.test(first), "named in the quiet row, not in the open one");
  assert.match(leadOf(html, 5), /<small>1 open<\/small>/);
  assert.equal(count(review, `<li class="hot"><span class="stub">!<small>Must fix</small></span>`), 1);
  assert.ok(review.includes("<small>2 findings · 0 handled · 1 set aside</small>"));
  assert.equal(count(sectionOf(html, 4), `<span class="pill watch">Open notes 1</span>`), 1, "the file's count is of the one that blocks");
});

test("a finding that did not block and was fixed at the developer's request is handled, not kept", async () => {
  const html = await render(walk([{ round: 1, verdict: "PASS", head: "abc1234", findings: [{ level: "non-blocking", file: "app.js", line: 2, what: "Name the export", fix: "Named it" }] }]), "en");
  assert.ok(!sectionOf(html, 1).includes("did not block"), "no line for it in the first section");
  assert.ok(sectionOf(html, 5).includes("<small>1 finding · 1 handled</small>"), "and the round keeps none");
  assert.equal(count(sectionOf(html, 5), `<li class="yes"><span class="stub">✓<small>Handled</small></span>`), 1);
});

test("a finding whose level is missing or is no word of the form stays open", async () => {
  const html = await render(walk([{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "Blocking", file: "app.js", line: 1, what: "Wrong case" }, { file: "app.js", line: 2, what: "No level" }, { level: "non-blocking", file: "app.js", line: 2, what: "Name the export" }] }]), "en");
  const first = sectionOf(html, 1), review = sectionOf(html, 5);
  assert.match(leadOf(html, 1), /<small>2 to check<\/small>/);
  for (const what of ["Wrong case", "No level"]) assert.ok(first.includes(what), `open: ${what}`);
  assert.match(first, /<li class="no"><span class="stub">2<small>Open notes<\/small><\/span>/, "open, though none says that it blocks");
  assert.ok(first.includes("1 review note did not block."), "only the one the reviewer marked is kept");
  assert.equal(count(review, `<li class="no"><span class="stub">!<small>open</small></span>`), 2);
  assert.equal(count(review, `<li class=""><span class="stub">→<small>Set aside</small></span>`), 1);
  assert.ok(review.includes("<small>3 findings · 0 handled · 1 set aside</small>"));
});

test("the open notes a file's row counts are those of the commit the page shows, not of a round before it", async () => {
  // The last review round, at a commit before the one the page shows: its finding is open (a round after it would have checked it again).
  const html = await render(walk([{ round: 1, verdict: "CHANGES", head: "aaa1111", findings: [{ level: "blocking", file: "app.js", line: 1, what: "One short" }] }]), "en");
  assert.ok(sectionOf(html, 1).includes("One short"), "the first section still holds it: it is the last round's and has no fix");
  assert.ok(!sectionOf(html, 4).includes("Open notes"), "its line is of an older commit, so the file's row does not count it");
});
