"use strict";
// The walkthrough: what walkcheck asks of the worker's code guide and words, what the page draws from them, and that the
// page still draws a round written before they existed. These cases run on Stable here, and on the packaged Canary from
// walkthrough-canary.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawnSync } = require("node:child_process");

const HUB = path.join(__dirname, "..", process.env.VERA_TEST_HUB || "skills/hub");
const read = f => fs.readFileSync(path.join(HUB, f), "utf8");

// ---- walkcheck
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" });

// One repo with one feature commit, shared by every case: walkcheck never changes the worktree.
let made;
function fixture() {
  if (made) return made;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vera-walk-")), wt = path.join(root, "wt"), walks = path.join(root, "hub", "walkthroughs");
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

for (const [name, change, says, lines = 1] of [
  ["a behaviour round without a guide", d => { delete d.guide; }, /^missing field: guide \(.*parts: \[\{ file, from, to, notes/m],
  ["a guide that is no list", d => { d.guide = { title: "t" }; }, /^guide: not a list\nmissing field: guide/m, 2],
  ["line numbers in quotes", d => { d.guide[0].parts[0].from = "1"; }, /^guide\[0\]: app\.js — from and to must be numbers, without quotes$/m],
  ["a note's line number in quotes", d => { d.guide[0].parts[0].notes[0].line = "2"; }, /^guide\[0\]: a note in app\.js — line must be a number, without quotes$/m],
  ["notes that are no list", d => { d.guide[0].parts[0].notes = { line: 2 }; }, /^guide\[0\]\.parts\.notes: not a list$/m],
  ["a flow step in a part the map lacks", d => { d.flow[0].node = "ap"; }, /^flow\[0\]: node "ap" is not a node id of the map$/m],
  ["an edge case that leaves from no step", d => { d.edges = [{ name: "n", steps: [], step: 2 }]; }, /^edges\[0\]: step 2 — the flow has steps 1 to 1/m],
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
  ["two codes with a slash between them", d => { d.title = "D4/D5 hold"; }, /^terms: D5 \(in title\) is not explained/m],
  ["a code inside the meaning of another", d => { d.terms.D4.means = "As D6 says."; }, /^terms: D6 \(in terms\) is not explained/m],
  ["a test whose spec is neither an id nor a list of ids", d => { d.tests = [{ spec: { id: "C1" }, test: "adds", file: "app.js", line: 2 }, { spec: ["C1", null], test: "adds", file: "app.js", line: 2 }]; }, /^tests\[0\]: spec \{"id":"C1"\} — write one spec id \("C3"\) or a list of ids \(\["C3", "P1"\]\), and leave spec out when the test proves no spec line\ntests\[1\]: spec \["C1",null\] — write one spec id/m, 2],
  ["a flow step written twice", d => { d.flow.push({ ...d.flow[0] }); }, /^flow\[1\]: the same title at the same line as flow\[0\] \(app\.js:2\)/m],
  ["a code that terms do not explain, named once with every place", d => { d.terms = {}; d.risks = [{ area: "money", guard: "D4 holds, and D4 again" }]; }, /^terms: D4 \(in guide, risks\) is not explained: add terms\["D4"\]/m],
]) test(`walkcheck refuses ${name}`, () => { const r = check(change); assert.equal(r.code, 1, r.out); assert.match(r.out, says); assert.equal(r.out.trim().split("\n").length, lines, r.out); });

test("walkcheck leaves alone the words the page explains by itself, and code in backticks", () => {
  const r = check(d => { d.unverified = ["C1 on S9 waits for N2", "`X1` and v2.X3 and src/A1/B2.js, A1/B2.js, A1.js and a UTF-8 file, ES2024"]; d.qa = [{ q: "Why Z9?", a: "Z9" }]; });
  assert.equal(r.out, "ok\n");
});

test("walkcheck takes a test that proves one spec line, several, or none, and two flow steps at one line with two names", () => {
  const r = check(d => { d.tests = [{ spec: "C1", test: "a", file: "app.js", line: 2 }, { spec: ["C1", "P1"], test: "b", file: "app.js", line: 2 }, { test: "c", file: "app.js", line: 2 }, { spec: "", test: "d", file: "app.js", line: 2 }, { spec: [], test: "e", file: "app.js", line: 2 }]; d.flow.push({ ...d.flow[0], title: "returns it" }); });
  assert.equal(r.out, "ok\n");
});

// The page ties an injection to a test by the test's name, whole or cut before a space. walkcheck asks for a name the page can tie.
test("walkcheck names each red of an injection that is no test, and takes one that is a test's name or its start up to a space", () => {
  const tests = ["adds one", "adds two numbers (C1)"].map(test => ({ spec: "C1", test, file: "app.js", line: 2 })), red = (...injections) => check(d => { d.tests = tests; d.injections = injections; });
  assert.equal(red({ broke: "a", red: ["adds one", "adds two numbers"] }, { broke: "b", red: [] }, { broke: "c" }).out, "ok\n");
  const r = red({ broke: "a", red: ["adds one", "adds two n…", "Stable: adds one"] }, { broke: "b", red: ["adds t", " "] }, { broke: "c", red: "adds one" });
  assert.equal(r.code, 1, r.out); assert.doesNotMatch(r.out, /^ok$/m);
  assert.deepEqual(r.out.trim().split("\n").map(l => l.split(" is no test")[0]), ['injections[0]: red "adds two n…"', 'injections[0]: red "Stable: adds one"', 'injections[1]: red "adds t"', 'injections[1]: red " "', "injections[2].red: not a list"]);
});

// A text over its number takes more than about 2 lines of the page. The writer cannot count lines, so the template gives widths and walkcheck measures them.
// Every text with a number, where walkcheck names it, and how a round holds it.
const WIDTHS = [
  ["title", 80, (d, t) => { d.title = t; }],
  ["purpose.why", 140, (d, t) => { d.purpose.why = t; }],
  ["purpose.after", 140, (d, t) => { d.purpose.after = t; }],
  ["purpose.spec C1: title", 50, (d, t) => { d.purpose.spec[0].title = t; }],
  ["purpose.spec C1: check", 140, (d, t) => { d.purpose.spec[0].check = t; }],
  ["purpose.notHere[0].what", 140, (d, t) => { d.purpose.notHere = [{ item: "N2", what: t }]; }],
  ["changes[0].what", 140, (d, t) => { d.changes = [{ what: t, why: "w", file: "app.js", line: 1 }]; }],
  ["changes[0].why", 140, (d, t) => { d.changes = [{ what: "w", why: t, file: "app.js", line: 1 }]; }],
  ["terms D4: name", 50, (d, t) => { d.terms.D4.name = t; }],
  ["terms D4: means", 140, (d, t) => { d.terms.D4.means = t; }],
  ["map.nodes[0].label", 50, (d, t) => { d.map.nodes[0].label = t; }],
  ["map.links[0].label", 50, (d, t) => { d.map.nodes.push({ id: "lib", label: "lib", layer: "code", file: "long.js", state: "existing" }); d.map.links = [{ from: "app", to: "lib", label: t }]; }],
  ["flow[0].title", 140, (d, t) => { d.flow[0].title = t; }],
  ["flow[0].note", 140, (d, t) => { d.flow[0].note = t; }],
  ["edges[0].name", 50, (d, t) => { d.edges = [{ name: t, steps: [{ title: "s", file: "app.js", line: 1 }] }]; }],
  ["edges[0].steps[0].title", 140, (d, t) => { d.edges = [{ name: "e", steps: [{ title: t, file: "app.js", line: 1 }] }]; }],
  ["guide[0].title", 140, (d, t) => { d.guide[0].title = t; }],
  ["guide[0].text", 210, (d, t) => { d.guide[0].text = t; }],
  ["guide[0]: the note at app.js:2", 140, (d, t) => { d.guide[0].parts[0].notes[0].text = t; }],
  ["design[0].decision", 140, (d, t) => { d.design = [{ decision: t, why: "w" }]; }],
  ["design[0].why", 140, (d, t) => { d.design = [{ decision: "d", why: t }]; }],
  ["design[0].rejected", 140, (d, t) => { d.design = [{ decision: "d", why: "w", rejected: t }]; }],
  ["data[0].stores", 140, (d, t) => { d.data = [{ stores: t, safe: "s" }]; }],
  ["data[0].safe", 140, (d, t) => { d.data = [{ stores: "s", safe: t }]; }],
  ["tests[0].asserts", 140, (d, t) => { d.tests = [{ spec: "C1", test: "adds", file: "app.js", line: 1, asserts: t }]; }],
  ["injections[0].broke", 140, (d, t) => { d.tests = [{ spec: "C1", test: "adds", file: "app.js", line: 1, asserts: "two" }]; d.injections = [{ broke: t, red: ["adds"] }]; }],
  ["verify.summary", 140, (d, t) => { d.verify = { command: "c", at: d.head, summary: t }; }],
  ["risks[0].guard", 140, (d, t) => { d.risks = [{ area: "money", guard: t }]; }],
  ["unverified[0]", 140, (d, t) => { d.unverified = [t]; }],
  ["unverified[0].what", 140, (d, t) => { d.unverified = [{ what: t }]; }],
  ["unverified[0].risk", 140, (d, t) => { d.unverified = [{ what: "w", risk: t }]; }],
  ["unverified[0].check", 140, (d, t) => { d.unverified = [{ what: "w", check: t }]; }],
  ["followups[0]", 140, (d, t) => { d.followups = [t]; }],
  ["files[0].role", 50, (d, t) => { d.files[0].role = t; }],
];
test("walkcheck takes each text at its number and names the field, its width and the number of one over it", () => {
  // Words of one letter, so that no text holds a code that "terms" would have to explain.
  const text = n => "a ".repeat(n).slice(0, n);
  for (const [where, max, set] of WIDTHS) {
    assert.equal(check(d => set(d, text(max))).out, "ok\n", where);
    assert.equal(check(d => set(d, text(max + 1))).out, `${where}: ${max + 1} wide, at most ${max} (a Hangul, kana or Han character counts 2, any other 1, a name or path in backticks none): say less, not the same in clipped words\n`);
  }
  // The template's sentence gives the same four numbers, and no field has another.
  const template = fs.readFileSync(path.join(HUB, "references", "walkthrough.md"), "utf8").replace(/\s+/g, " ");
  assert.ok(template.includes("a label at most 50 (a spec line's title, a role, a map or link label, a term's or an edge case's name), the title 80, a chapter's text 210, every other sentence 140."));
  assert.deepEqual([...new Set(WIDTHS.map(w => w[1]))].sort((a, b) => a - b), [50, 80, 140, 210]);
  // Two texts over their numbers are two lines.
  assert.equal(check(d => { d.title = text(81); d.files[0].role = text(51); }).out.trim().split("\n").length, 2);
});

test("walkcheck names a Korean sentence that ends in the plain form in a note under ok, and passes the file", () => {
  const NOTE = (n, where) => `ok\nnote: ${n} a Korean sentence that ends in the plain form ("-da"), where the template asks for the formal polite one ("-mnida"): ${where}. Write each again in the polite form, unless it ends in words it quotes.\n`;
  // A walkthrough in Korean with every sentence in the formal polite style.
  const ko = change => check(d => {
    Object.assign(d, { title: "합계에 1을 더합니다" }); Object.assign(d.purpose, { why: "합계가 하나 모자랐습니다.", after: "합계가 맞습니다." });
    d.terms.D4 = { name: "반올림 규칙", means: "합계를 반올림하지 않습니다." }; d.flow[0].title = "1을 더합니다";
    Object.assign(d.guide[0], { title: "합계를 봅니다", text: "D4를 따릅니다." }); d.guide[0].parts[0].notes[0].text = "1을 더합니다."; change?.(d);
  });
  assert.equal(ko().out, "ok\n", "the polite form has no note");
  const diff = path.join(fixture().walks, "S9-w1.diff.js"); fs.rmSync(diff, { force: true });
  const one = ko(d => { d.title = "합계에 1을 더한다"; });
  assert.deepEqual([one.code, one.out, fs.existsSync(diff)], [0, NOTE("1 text holds", "title"), true], "a note is no problem: exit 0, and the diff file is written");
  assert.equal(ko(d => { d.title = "합계에 1을 더한다"; d.flow[0].title = "1을 더했다."; }).out, NOTE("2 texts hold", "title; flow[0].title"));
  // Where a sentence ends: before what closes it, and inside a text too.
  for (const t of ["먼저 1을 더한다. 그 뒤 저장합니다.", "1을 더한다)", "문구는 \"저장했다\"", "1을 더한다…", "1을 더한다\n저장합니다", "1을 더한다".normalize("NFD"),
    "저장하는 방식이 아니다.", "\"저장한다.\" 그 뒤 끝냅니다.", "(저장한다.) 그 뒤 끝냅니다.", "값을 더한다(D4).", "값을 더한다 [D4]"])
    assert.equal(ko(d => { d.purpose.why = t; }).out, NOTE("1 text holds", "purpose.why"), JSON.stringify(t));
  for (const t of ["1을 더합니다.)", "1을 더합니까?", "1을 더하십시오.", "문구는 `저장했다`", "기록 `1을 더한다. 끝`을 남깁니다.", "It adds one to the sum.", "1을 더함", "합계마다 1을 더합니다", "저장하는 방식이 아닙니다.", "값을 더합니다(D4).", "\"저장합니다.\" 그 뒤 끝냅니다."])
    assert.equal(ko(d => { d.purpose.why = t; }).out, "ok\n", JSON.stringify(t));
  // A label, a name and a role are no sentences.
  assert.equal(ko(d => { d.purpose.spec[0].title = "하나를 더한다"; d.terms.D4.name = "람다"; d.map.nodes[0].label = "더한다"; d.files[0].role = "합계를 더한다"; d.edges = [{ name: "넘친다", steps: [{ title: "오류를 냅니다", file: "app.js", line: 2 }] }]; }).out, "ok\n");
  // Every other text the width is measured of is read, and a long list is cut after eight.
  const many = ko(d => { d.followups = Array.from({ length: 11 }, (x, i) => `${i}번을 나중에 고친다`); d.risks = [{ area: "money", guard: "상한이 막는다" }]; }).out;
  assert.equal(many, NOTE("12 texts hold", "risks[0].guard; " + Array.from({ length: 7 }, (x, i) => `followups[${i}]`).join("; ") + "; and 4 more"));
  // With a problem in the file the output is the problems, as before.
  const bad = ko(d => { d.title = "합계에 1을 더한다"; delete d.files; });
  assert.equal(bad.code, 1); assert.ok(!bad.out.includes("note:") && !bad.out.includes("ok"), bad.out);
  // The worker and the hub are told what the line is.
  assert.match(read("references/worker-spec.md"), /until it prints `ok`\. A line starting `note:` under `ok` names sentences to write again as it says: do so, and run it again\./);
  assert.match(read("references/walkthrough.md"), /\n- Under `ok`, walkcheck may print lines starting `note:`\. One names texts with a Korean sentence[^\n]*it is no problem of the file: send the texts it names as `FIX-DOC`, unless each ends in words it quotes\.\n/);
  assert.match(read("references/walkthrough.md"), /\n- A line `note: tests\[<i>\]: \.\.\.` names a listed test[^\n]*Look for the name in that file yourself, and send `FIX-DOC` only when the test is not there/);
});

test("a code that terms explains counts with its name, as the page draws it, and the line says how much of the width the names are", () => {
  // D4 is "the rounding rule", 17 wide: the page writes it before the code.
  const role = (text, change) => check(d => { change?.(d); d.files[0].role = text; }).out, a = n => "a".repeat(n);
  const over = (w, named) => `files[0].role: ${w} wide, at most 50 (a Hangul, kana or Han character counts 2, any other 1, a name or path in backticks none, and the page writes a term's name before its code: ${named} of the ${w}): say less, not the same in clipped words\n`;
  assert.equal(role("D4 " + a(30)), "ok\n", "3 and 30 and the 17 of the name are 50");
  assert.equal(role("D4 " + a(31)), over(51, 17));
  assert.equal(role("D4, D4 " + a(10)), over(51, 34), "each time the code stands");
  assert.equal(role("`D4` " + a(49)), "ok\n", "a code in backticks is code: the page writes no name there");
  const two = d => { d.terms.D5 = { name: "bb", means: "m" }; };
  assert.equal(role("D4/D5 " + a(25), two), "ok\n", "two codes with a slash between them are two names");
  assert.equal(role("D4/D5 " + a(26), two), over(51, 19));
  assert.equal(role("D4 " + a(30), d => { d.terms.D4.name = "the rounding rule (D4)"; }), "ok\n", "the page leaves out the code a name repeats at its end");
  // A name counts as the page draws it: a wide letter as 2, backticks too, and a name that is nothing but its code as it stands.
  assert.equal(role("D4 " + a(36), d => { d.terms.D4.name = "반올림 규칙"; }), "ok\n");
  assert.equal(role("D4 " + a(37), d => { d.terms.D4.name = "반올림 규칙"; }), over(51, 11));
  assert.equal(role("D4 " + a(31), d => { d.terms.D4.name = "the `a/b.js` file"; }), over(51, 17), "the page draws a name's backticks, so they count");
  assert.equal(role("D4 " + a(44), d => { d.terms.D4.name = "(D4)"; }), over(51, 4));
  // Each kind of text the page writes a name into, at its own number.
  for (const [where, max, put] of [["title", 80, (d, t) => { d.title = t; }], ["purpose.why", 140, (d, t) => { d.purpose.why = t; }], ["guide[0].text", 210, (d, t) => { d.guide[0].text = t; }]]) {
    assert.equal(check(d => put(d, "D4 " + a(max - 20))).out, "ok\n", where);
    assert.match(check(d => put(d, "D4 " + a(max - 19))).out, new RegExp(`^${where.replace(/[[\].]/g, "\\$&")}: ${max + 1} wide, at most ${max} .* before its code: 17 of the ${max + 1}\\)`), where);
  }
  // What the page draws without a name: a spec line's id, a term's name, its meaning (in a tooltip), and the result's first sentence.
  assert.equal(role("C1 " + a(47), d => { d.terms.C1 = { name: a(40), means: "m" }; }), "ok\n");
  assert.equal(check(d => { d.terms.D5 = { name: "D4 " + a(47), means: "m" }; }).out, "ok\n");
  for (const put of [(d, t) => { d.terms.D5 = { name: "bb", means: t }; }, (d, t) => { d.verify = { at: d.head, summary: t }; }]) {
    assert.equal(check(d => put(d, "D4 " + a(137))).out, "ok\n");
    assert.match(check(d => put(d, "D4 " + a(138))).out, /: 141 wide, at most 140 \(a Hangul, kana or Han character counts 2, any other 1, a name or path in backticks none\): say less/, "its own letters alone");
  }
  // The page finds a code and reaches its name as the check does.
  const page = fs.readFileSync(path.join(HUB, "templates", "walkthrough.html"), "utf8"), own = fs.readFileSync(path.join(HUB, "templates", "walkcheck.cjs"), "utf8");
  const named = own.match(/const NAMED = (\/.+\/g);/)[1], strip = own.match(/n\.replace\((\/.+?\$\/), \(m, c\) => c === w \? "" : m\)/)[1];
  assert.ok(page.includes(`apart(t).replace(${named}, w => { const name = w !== self && !spec.has(w) && inlineTerm(w);`), "say()");
  assert.ok(page.includes(`t.name.replace(${strip}, (m, c) => c === w ? "" : m)`), "term()");
});

test("a Hangul, kana or Han character is 2 wide however it is written, any other is 1, and a name or a path in backticks is none", () => {
  const ga = "\uac00"; // one Hangul syllable
  const titled = t => check(d => { d.title = t; }).out;
  assert.equal(titled(ga.repeat(40)), "ok\n", "40 Hangul characters are 80 wide");
  assert.match(titled(ga.repeat(41)), /^title: 82 wide, at most 80/);
  assert.equal(titled(ga.normalize("NFD").repeat(40)), "ok\n", "written as its parts, a syllable is still one character");
  assert.match(titled("\u3042".repeat(41)), /^title: 82 wide/, "a kana");
  assert.match(titled("\u4e00".repeat(41)), /^title: 82 wide/, "a Han character");
  assert.match(titled("\u{20000}".repeat(41)), /^title: 82 wide/, "a Han character beyond the first plane");
  assert.equal(titled("\uff76".repeat(80)), "ok\n", "a half-width kana is 1");
  assert.equal(titled("\u00e9\u2014".repeat(40)), "ok\n", "a letter with an accent and a dash are 1 each");
  // A path or a name in backticks cannot be said shorter. A span with a space in it is a command or a phrase, and that can.
  assert.equal(check(d => { d.files[0].role = "the sum in `" + "src/a/long/path/".repeat(5) + "app.js`"; }).out, "ok\n");
  assert.match(check(d => { d.files[0].role = "the sum in " + "src/a/long/path/".repeat(5) + "app.js"; }).out, /^files\[0\]\.role: \d+ wide, at most 50/);
  assert.match(titled("`" + "a ".repeat(45) + "`"), /^title: 92 wide, at most 80/, "prose in backticks is measured as it stands");
  assert.match(titled("`" + "a".repeat(90)), /^title: 91 wide/, "a backtick that nothing closes opens no code");
  // The page measures the result of the full check with the same rule.
  const rule = src => [src.match(/const WIDE = (.+);/)[1], src.match(/const wide = (.+);/)[1]];
  assert.deepEqual(rule(page), rule(fs.readFileSync(path.join(HUB, "templates", "walkcheck.cjs"), "utf8")));
});

test("what is quoted or run, and what the hub writes, has no number", () => {
  const long = "a ".repeat(200);
  assert.equal(check(d => { d.purpose.spec[0].text = "C1: " + long; d.verify = { command: long, at: d.head, summary: "ok" }; d.tests = [{ spec: "C1", test: long, file: "app.js", line: 1, asserts: "two", red: long }];
    d.qa = [{ q: long, a: long }]; d.review = [{ round: 1, verdict: "PASS", head: d.head, findings: [{ level: "non-blocking", file: "app.js", line: 1, what: long, fix: long }] }]; }).out, "ok\n");
});

test("walkcheck takes what is not verified as a sentence or as what, risk and check, and a spec line's check as a sentence", () => {
  assert.equal(check(d => { d.unverified = ["Speed with many rows", { what: "Speed with many rows", risk: "A slow list", check: "The owner, on staging" }, { what: "Only what" }]; }).out, "ok\n");
  assert.equal(check(d => { d.unverified = []; d.purpose.spec[0].check = "Recorded in the status file."; }).out, "ok\n");
  const says = (change, line) => { const r = check(change); assert.equal(r.code, 1, line); assert.ok(r.out.includes(line), r.out); };
  says(d => { d.unverified = [{ risk: "A slow list" }]; }, "unverified[0]: write { what, risk, check }");
  says(d => { d.unverified = ["", 3]; }, "unverified[0]: write { what, risk, check }");
  says(d => { d.unverified = [{ what: "w", check: 3 }]; }, "unverified[0].check: not a sentence");
  says(d => { d.unverified = "none"; }, "unverified: not a list");
  says(d => { d.purpose.spec[0].check = " "; }, "purpose.spec C1: check is not a sentence");
  // A code in the new texts is explained like one in any other.
  says(d => { d.unverified = [{ what: "w", risk: "Breaks Q7" }]; }, "terms: Q7 (in unverified)");
  says(d => { d.purpose.spec[0].check = "Kept by Q8."; }, "terms: Q8 (in purpose)");
});

test("walkcheck asks no guide of a mechanical or a docs round", () => {
  for (const kind of ["mechanical", "docs"]) assert.equal(check(d => { d.kind = kind; delete d.guide; if (kind === "docs") delete d.purpose.spec; }).out, "ok\n", kind);
});

// ---- the page
const page = read("templates/walkthrough.html");
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// The page's own script with a document that only holds what it writes, as in walkthrough-lang.test.cjs. `click` presses a
// button with that data, `follow` a link; each returns what section 4 then shows. rounds: the files of other rounds, by id.
async function open(walk, { diff, state, archive, live, rounds = {}, library, id = "S9-w1", hash = "" } = {}) {
  const given = { state, live }, polls = [], parts = {}, heard = {}, scrolled = [], copied = [], app = { drawn: 0, now: "", get innerHTML() { return this.now; }, set innerHTML(v) { this.now = v; this.drawn++; }, querySelector: () => null, querySelectorAll: () => [] };
  const part = k => parts[k] ||= { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], scrollIntoView: () => scrolled.push(k) };
  const ctx = { console: { ...console, error() {} }, queueMicrotask, URLSearchParams, setInterval: f => { polls.push(f); }, addEventListener: (k, f) => { heard[k] = f; }, CSS: { escape: x => x },
    navigator: { platform: "", clipboard: { writeText: async t => { copied.push(t); } } }, location: { search: `?w=${id}`, pathname: "/hub/walkthrough.html", hash } };
  ctx.window = ctx;
  ctx.document = {
    title: "", documentElement: {}, addEventListener: (k, f) => { heard[k] = f; }, createElement: () => ({ remove() {} }),
    getElementById: k => k === "app" ? app : /^(s|b|ch)\d+$/.test(k) ? part(k) : null,
    head: { appendChild(el) {
      const file = el.src.split("?")[0], [name, v] = file.endsWith(".diff.js") ? ["HUB_DIFF", diff] : file.startsWith("walkthroughs/") ? ["HUB_WALK", file === `walkthroughs/${id}.js` ? walk : rounds[file.slice(13, -3)]] : file === "state.js" ? ["HUB_STATE", given.state] : file === "archive.js" ? ["HUB_ARCHIVE", archive] : file === "live.js" ? ["HUB_LIVE", given.live] : [];
      queueMicrotask(() => { if (!v) return el.onerror?.(); ctx[name] = JSON.parse(JSON.stringify(v)); el.onload(); });
    } },
  };
  vm.createContext(ctx);
  if (library) vm.runInContext(library, ctx);
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  await settle();
  const press = target => { scrolled.length = 0; heard.click({ target }); };
  // next: the page's next reading, with other files beside it
  const next = async o => { Object.assign(given, o); for (const f of polls) f(); await settle(); return app.innerHTML; };
  return { html: app.innerHTML, next, draws: () => app.drawn, scrolled, copied, go: to => { scrolled.length = 0; ctx.location.hash = to; heard.hashchange(); }, code: () => part("b4").innerHTML,
    click: (data, near = {}) => press({ closest: q => q === "button" ? { dataset: data, closest: x => near[x] ?? null } : null }),
    follow: href => press({ closest: q => q.startsWith("a[") ? { getAttribute: () => href } : null }) };
}
const render = async (...a) => (await open(...a)).html;
const sectionOf = (html, n) => html.slice(html.indexOf(`id="b${n}"`), n < 6 ? html.indexOf(`id="b${n + 1}"`) : undefined);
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

test("codes with a slash between them are two words, and code in backticks stays as written", async () => {
  const html = await render(walk(d => { d.purpose.why = "D4/D4 and `D4/D5`"; }), { diff: DIFF, state: EN });
  assert.match(html, /<small>D4<\/small><\/span> \/ <span class="tm tip"/); assert.ok(html.includes('<code class="q">D4/<wbr>D5</code>'));
});

test("a code is shown by the name its term gives, and a spec line by its title", async () => {
  const html = await render(walk(), { diff: DIFF, state: EN });
  assert.match(html, /It keeps <span class="tm tip"[^>]*data-tip="D4 · Sums are never rounded\."[^>]*>the rounding rule<small>D4<\/small><\/span>\./);
  assert.match(html, /<summary class="tt">One is added <span class="id">C1<\/span><\/summary><p>The sum is one more<\/p>/);
});

// A policy line stands beside the criterion that covers it, and one test proves both: only a line no test names is "without a test".
test("a test that names several spec lines counts for each, and a line no test names is still listed", async () => {
  const lines = d => { d.purpose.spec.push({ id: "P1", title: "Never rounded", text: "Sums are not rounded" }, { id: "P2", title: "Logged once", text: "Each sum is logged" }, { id: "T1/T2", title: "Two cases", text: "Both hold" }); };
  const bare = html => (sectionOf(html, 2).split("Promises without a test")[1] || "").match(/<span class="id">[^<]+<\/span>/g) || [];
  const old = await render(walk(lines), { diff: DIFF, state: EN });
  assert.deepEqual(bare(old), ['<span class="id">P1</span>', '<span class="id">P2</span>', '<span class="id">T1/T2</span>'], "a round written with one id per test draws as before");
  assert.ok(sectionOf(old, 1).includes("3 promises have no linked test."));
  for (const spec of [["C1", "P1", "T2"], "C1, P1 T2"]) {
    const html = await render(walk(d => { lines(d); d.tests[0].spec = spec; }), { diff: DIFF, state: EN });
    assert.deepEqual(bare(html), ['<span class="id">P2</span>'], JSON.stringify(spec));
    assert.ok(sectionOf(html, 1).includes("1 promise has no linked test."), "the first section counts the same lines");
    assert.match(sectionOf(html, 2), /<b>3<i>\/4<\/i><\/b><span>Promises with a test<\/span>/);
  }
});

// A test that names "AC 1" proves that line and not "AC 2", though both hold the word AC.
test("a test counts for the line whose whole id it names, not for a line that shares a word with it", async () => {
  for (const [a, b] of [["AC 1", "AC 2"], ["S9/C1", "S9/C2"], ["C3:1", "C3:2"]]) {
    const html = await render(walk(d => { d.purpose.spec = [{ id: a, title: "First", text: "one" }, { id: b, title: "Second", text: "two" }]; d.tests[0].spec = a; }), { diff: DIFF, state: EN });
    assert.match(sectionOf(html, 2), /<b>1<i>\/2<\/i><\/b><span>Promises with a test<\/span>/, a);
    assert.ok(sectionOf(html, 2).split("Promises without a test")[1].includes("Second"), a);
  }
});

// A real round named each test by the start of its long name, and the page said that no test failed when broken.
test("an injection counts for the test it names in full or by the start of its name", async () => {
  const tile = html => sectionOf(html, 2).match(/<b>(\d)<i>\/2<\/i><\/b><span>Tests that failed when broken/)?.[1];
  const two = red => walk(d => { d.tests.push({ ...d.tests[0], test: "adds two numbers (C1)" }); d.injections = [{ broke: "returned zero", red }]; });
  assert.equal(tile(await render(two(["adds", "adds two numbers (C1)"]), { diff: DIFF, state: EN })), "2");
  assert.equal(tile(await render(two(["adds two numbers"]), { diff: DIFF, state: EN })), "1", "the start of a name, up to a space");
  assert.equal(tile(await render(two(["adds t", "dds"]), { diff: DIFF, state: EN })), "0", "half a word names no test");
});

// The names in `red` of 27 real rounds, by the ways they differ from the names in `tests`: 89 of their 222 injections were drawn nowhere.
const TESTS = ["a click names the head it saw, and goes stale when the head moves", "a git older than 2.38 is refused", "the preview matches the shared files", "adds"];
const REDS = [["a click names the head it saw…"], ["a git older than 2.38 is refused (2.9.5 passed)"], ["a replacement cut off after … (all three places)", "live.js keeps … (Stable, Canary)"],
  ["Stable: the preview matches the shared files"], ["all 23 case tests of Stable"], ["the preview matches the shared files and the experiments"], ["one click … \"down\", then \"ok\""], [], ["adds"], ["a git older than 2.38"]];
const broken = d => { d.tests = TESTS.map(test => ({ ...d.tests[0], test })); d.injections = REDS.map((red, k) => ({ broke: `break number ${k} of ten`, red })); };
const NOBODY = { en: "Nobody broke the code on purpose", ko: "코드를 일부러 망가뜨려 보지 않았습니다" }, NEVER = { en: "never broken", ko: "망가뜨려 보지 않음" };
const count = (html, text) => html.split(text).length - 1;
const plain = html => html.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"');

test("an injection whose red names no test is drawn with what was broken and its red names as written", async () => {
  for (const [lang, heading] of [["en", "Breaks tied to no test above"], ["ko", "위 테스트와 연결되지 않은 망가뜨리기"]]) {
    const html = sectionOf(await render(walk(d => { d.injections = [{ broke: "returned zero", red: ["adds"] }, { broke: "dropped the <cap>", red: ["Stable: adds D4", "all 23 case tests"] }, { broke: "a name and no list", red: "adds" }]; }), { diff: DIFF, state: { ...EN, lang } }), 2);
    const [tied, rest] = html.split(heading);
    assert.ok(rest, `${lang}: a heading of its own`);
    assert.ok(tied.includes("returned zero") && !rest.includes("returned zero"), `${lang}: one tied to a test stays under it`);
    for (const x of ["dropped the &lt;cap&gt;", "Stable: adds D4", "all 23 case tests", "a name and no list"]) assert.ok(rest.includes(x), `${lang}: ${x}`);
  }
  const all = sectionOf(await render(walk(d => { d.injections = [{ broke: "returned zero", red: ["adds"] }]; }), { diff: DIFF, state: EN }), 2);
  assert.ok(!all.includes("Breaks tied to no test above"), "no heading over nothing");
});

test("an injection tied to a test shows its other red names, those of no test, beside what was broken", async () => {
  for (const [lang, label] of [["en", "Also went red, no test of this round"], ["ko", "함께 실패했지만 이 회차에 없는 테스트"]]) {
    const draw = async red => sectionOf(await render(walk(d => { d.injections = [{ broke: "returned zero", red }]; }), { diff: DIFF, state: { ...EN, lang } }), 2);
    assert.ok((await draw(["adds", "Stable: <adds> D4", "all 23 case tests"])).includes(`<dd>returned zero<span class="d">${label}: Stable: &lt;adds&gt; D4 · all 23 case tests</span></dd>`), lang);
    assert.ok((await draw(["adds"])).includes("<dd>returned zero</dd>"), `${lang}: nothing beside it when every name is a test's`);
  }
});

test("every injection is drawn, however its red names differ from the names of the tests", async () => {
  for (const lang of ["en", "ko"]) {
    const text = plain(await render(walk(broken), { diff: DIFF, state: { ...EN, lang } }));
    assert.deepEqual(REDS.map((_, k) => `break number ${k} of ten`).filter(x => !text.includes(x)), [], lang);
    assert.deepEqual(REDS.slice(0, 7).flat().filter(x => !text.includes(x)), [], `${lang}: the names as written`);
  }
});

test("a test says that nobody broke the code only in a round that holds no injection", async () => {
  for (const lang of ["en", "ko"]) {
    const none = await render(walk(), { diff: DIFF, state: { ...EN, lang } }), some = await render(walk(broken), { diff: DIFF, state: { ...EN, lang } });
    assert.deepEqual([count(none, NOBODY[lang]), count(none, NEVER[lang])], [1, 1], `${lang}: no injection`);
    assert.deepEqual([count(some, NOBODY[lang]), count(some, NEVER[lang])], [0, 0], `${lang}: a round with injections`);
    assert.equal(count(some, { en: "no injection names this test", ko: "이 테스트가 실패했다는 기록이 없습니다" }[lang]), 2, `${lang}: the two tests that none names`);
  }
});

test("a decision shows the rule it follows, with a link where the rule is a file of the repo", async () => {
  const rule = async (value, state = EN, baseSha) => /<dt>(?:Rule|따른 규칙)<\/dt><dd>(.*?)<\/dd>/.exec(sectionOf(await render(walk(d => { d.baseSha = baseSha; d.design = [{ decision: "Two", why: "One is few", rule: value }]; }), { diff: DIFF, state }), 4))?.[1].replaceAll("<wbr>", "");
  const there = '<a class="mono" href="https://github.com/o/r/blob/main/docs/rules.md" target="_blank" rel="noopener">docs/rules.md</a>';
  assert.equal(await rule("docs/rules.md"), there);
  assert.equal(await rule("docs/rules.md", { ...EN, lang: "ko" }), there);
  assert.equal(await rule("docs/rules.md", EN, "3f9c2e1"), there.replace("/main/", "/3f9c2e1/"), "as it stood under the change");
  assert.equal(await rule("app.js"), '<a class="mono" href="#4:0:0">app.js</a>', "a file this pull request changed opens on the page");
  for (const dotted of [".github/AGENTS.md", ".claude/rules/api.md"]) assert.equal(await rule(dotted), there.replaceAll("docs/rules.md", dotted), "a folder that starts with a dot");
  assert.equal(await rule("docs/rules.md", { ...EN, repo: "" }), "docs/rules.md", "no address without a repo");
  assert.equal(await rule("sums, as in docs/rules.md"), "sums, as in docs/rules.md");
  assert.equal(await rule("../../x/y.md"), "../../x/y.md");
  assert.equal(await rule(undefined), undefined);
});

test("each step of an edge case shows its own place, on its card in the flow and in its row below", async () => {
  const steps = [["Asks the cap", "src/cap.js", 3], ["Refuses", "src/sum.js", 14], ["Answers 409", "src/api/route.js", 40]].map(([title, file, line]) => ({ title, file, line }));
  const html = sectionOf(await render(walk(d => { d.edges = [{ name: "On its step", steps, step: 1 }, { name: "Of no step", steps: [...steps, { title: "No place" }] }]; }), { diff: DIFF, state: EN }), 3);
  const [card, row] = html.split("Other cases it handles");
  for (const [name, part] of [["card", card], ["row", row]]) for (const s of steps)
    assert.ok(part.includes(`${s.title} <span class="mono dim" title="${s.file}">${path.basename(s.file)}:${s.line}</span>`), `${name}: ${s.title}`);
  assert.equal(count(row, "cap.js:3"), 1, "the first place once");
});

test("a name that ends with its own code in brackets shows the code once", async () => {
  const tip = await render(walk(d => { d.terms.D4.name = "the rounding rule (D4)"; d.terms.D5 = { name: "the cap", means: "It follows D4." }; d.purpose.why = "It keeps D5."; }), { diff: DIFF, state: EN });
  assert.ok(tip.includes('data-tip="D5 · It follows the rounding rule (D4)."'), "in a tooltip the code is written once too");
  const attached = await render(walk(d => { d.terms.D4.name = "items[D4]"; }), { diff: DIFF, state: EN });
  assert.match(attached, />items\[D4\]<small>D4<\/small>/, "square brackets are code, not a remark");
  for (const name of ["the rounding rule (D4)", "the rounding rule（D4）", "the rounding rule(D4)"]) {
    const html = await render(walk(d => { d.terms.D4.name = name; }), { diff: DIFF, state: EN });
    assert.match(html, /It keeps <span class="tm tip"[^>]*>the rounding rule<small>D4<\/small><\/span>\./, name);
  }
  const other = await render(walk(d => { d.terms.D4.name = "the rule (v2)"; }), { diff: DIFF, state: EN });
  assert.match(other, />the rule \(v2\)<small>D4<\/small>/, "another word in brackets is part of the name");
  const only = await render(walk(d => { d.terms.D4.name = "(D4)"; }), { diff: DIFF, state: EN });
  assert.match(only, />\(D4\)<small>D4<\/small>/, "a name that is nothing else stays");
});

// Korean writes a particle onto the word before it, a Latin word or a number included: "PR의 CI가", never "PR 의 CI 가".
test("no Korean label sets a particle apart from the word before it", () => {
  const ko = page.slice(page.indexOf("  ko: {"), page.indexOf("  en: {"));
  assert.ok(ko.length > 1000 && HANGUL.test(ko));
  assert.deepEqual(ko.match(/[A-Za-z0-9)>}"`;] (?:의|가|이|은|는|을|를|에서|에|로|으로|와|과|도|만|라고)(?=[ .,"`<):!?])/g) || [], []);
});

test("the guide draws its lines with the change marked, the note under its line, and lines the diff does not hold", async () => {
  const html = await render(walk(), { diff: DIFF, state: EN }), chapter = html.slice(html.indexOf('id="ch0"'), html.indexOf('class="fi"'));
  assert.match(chapter, /class="r del/); assert.match(chapter, /class="r add/);
  assert.match(chapter, /<div class="cm"><b class="pn">1<\/b><span>The new value\.<\/span><\/div>/);
  assert.ok(chapter.includes("last &lt;line&gt;"), "line 4 is outside the diff and comes from the guide's own code");
});

test("each section says what is its own", async () => {
  const html = await render(walk(d => {
    d.unverified = ["Not tried on Windows"]; d.injections = [{ broke: "returned zero", red: ["adds"] }];
    d.edges = [{ name: "Nothing to add", steps: [{ title: "Returns early", file: "app.js", line: 1 }], step: 1 }, { name: "Elsewhere", steps: [{ title: "Refuses", file: "other.js", line: 9 }] }]; d.edges[0].steps[0].file = "far.js";
    d.risks = [{ area: "money", guard: "A cap holds it" }]; d.review = [{ round: 1, verdict: "PASS", head: "abc1234", findings: [{ level: "note", file: "app.js", line: 1, what: "Name it better" }, { level: "blocking", what: "Off by one", fix: "Fixed it" }] }];
    d.qa = [{ q: "Why two?", a: "Because.", refs: ["app.js:1", "gone.js:4"] }];
  }), { diff: DIFF, state: EN }), has = (n, ...xs) => xs.forEach(x => assert.ok(sectionOf(html, n).includes(x), `section ${n}: ${x}`));
  has(1, "Name it better", 'href="#4:0:1"', "Not tried on Windows"); assert.ok(!sectionOf(html, 1).includes("Off by one"), "a handled finding is not open");
  has(2, "One is added", "1 !== 2", "returned zero");
  has(3, "adds one", "Nothing to add", "Returns early", "Other cases it handles", "Elsewhere");
  assert.match(sectionOf(html, 3), /<div class="lhd"[^>]*><div><b>the sum<\/b>/, "the column is the part the step names");
  assert.match(sectionOf(html, 3), /adds one[\s\S]*class="ifc"[\s\S]*Nothing to add[\s\S]*Other cases it handles[\s\S]*Elsewhere/, "a case stands under its step, the other below");
  has(4, "How it adds", "app.js");
  has(5, "Off by one", "Fixed it", "A cap holds it");
  has(6, "Why two?", "Because.", '<a class="mono" href="#4:0:1">app.js:1</a>', '<span class="mono dim" title="gone.js:4">');
});

// The reviewer checks each earlier blocking finding again in the next round (reviewer.md, "A later round"), so the last round holds what is open.
test("only the last review round's findings are open, and an earlier one says which round checked it again", async () => {
  const html = await render(walk(d => { d.review = [
    { round: 1, verdict: "CHANGES", head: "aaa1111", findings: [{ level: "blocking", file: "app.js", line: 1, what: "Off by one" }, { level: "blocking", what: "Wrong name", fix: "Renamed" }] },
    { round: 2, verdict: "PASS", head: "abc1234", findings: [{ what: "No level given" }] }]; }), { diff: DIFF, state: EN });
  assert.ok(!sectionOf(html, 1).includes("Off by one"), "round 2 checked it again");
  assert.ok(sectionOf(html, 1).includes("No level given") && sectionOf(html, 1).includes("<small>1 to check</small>"), "the last round's own stays open");
  assert.ok(sectionOf(html, 5).includes("<small>1 open</small>"));
  assert.ok(sectionOf(html, 5).includes("Round 1 changes requested · 2 findings · 1 handled · 1 checked in the next round"));
  assert.match(sectionOf(html, 5), /<li class=""><span class="stub">→<small>seen in 2<\/small><\/span>[\s\S]*?Off by one[\s\S]*?Review round 2 checked this finding again/);
  assert.doesNotMatch(html, /<li class="hot">/, "nothing is red once the next round took the finding up");
  const still = await render(walk(d => { d.review = [{ round: 1, verdict: "CHANGES", head: "abc1234", findings: [{ level: "blocking", file: "app.js", line: 1, what: "Off by one" }] }]; }), { diff: DIFF, state: EN });
  assert.match(sectionOf(still, 1), /<li class="hot">[\s\S]*?Must fix[\s\S]*?Off by one/, "the last round's blocking finding is red");
});

test("the last round is the one with the highest number, and a finding no later round is told of stays open", async () => {
  // A round written back by hand stands after the later one until `verdict.cjs record` sorts the list: the page reads them by number.
  const lost = { level: "blocking", file: "app.js", line: 1, what: "Loses data" };
  const html = await render(walk(d => { d.review = [{ round: 2, verdict: "CHANGES", head: "abc1234", findings: [lost] }, { round: 1, verdict: "PASS", head: "aaa1111", findings: [] }]; }), { diff: DIFF, state: EN });
  assert.match(sectionOf(html, 1), /<li class="hot">[\s\S]*?Must fix[\s\S]*?Loses data/, "round 2 is the last, wherever it stands in the list");
  assert.ok(html.includes("<span>Review<b>Fixing</b></span>") && sectionOf(html, 5).includes("Round 2 changes requested<small>"), "the header and section 5 name the same round");
  // The brief of a later round lists the blocking findings only (review.md, "Brief"), so nobody checked one of another level again.
  const odd = await render(walk(d => { d.review = [{ round: 1, verdict: "CHANGES", head: "aaa1111", findings: [{ what: "No level given" }, { level: "note", what: "Name it better" }] }, { round: 2, verdict: "PASS", head: "abc1234", findings: [] }]; }), { diff: DIFF, state: EN });
  assert.ok(sectionOf(odd, 1).includes("No level given") && sectionOf(odd, 1).includes("Name it better") && sectionOf(odd, 1).includes("<small>2 to check</small>"));
  assert.ok(!sectionOf(odd, 5).includes("checked this finding again"));
  // Two rounds without a number of their own: the sentence names no round.
  const bare = await render(walk(d => { d.review = [{ verdict: "CHANGES", head: "aaa1111", findings: [lost] }, { verdict: "PASS", head: "abc1234", findings: [] }]; }), { diff: DIFF, state: EN });
  assert.ok(sectionOf(bare, 5).includes("<small>seen again</small>") && sectionOf(bare, 5).includes("The next review round checked this finding again"));
});

test("beside a line of code, a finding the next round checked is no red note, and a note raised twice stands once", async () => {
  const at = (level, what) => ({ level, file: "app.js", line: 1, what });
  const html = await render(walk(d => { d.review = [
    { round: 1, verdict: "CHANGES", head: "abc1234", findings: [at("blocking", "Off by one"), at("non-blocking", "Name it better")] },
    { round: 2, verdict: "PASS", head: "abc1234", findings: [at("non-blocking", "Name it better")] }]; }), { diff: DIFF, state: EN });
  assert.match(sectionOf(html, 4), /<div class="nt1"><span class="pill ">seen in 2<\/span>[\s\S]*?Off by one/);
  assert.equal(sectionOf(html, 4).split("Name it better").length - 1, 1, "the round that raised it again shows it");
});

test("a file of the repo that is named like another item's walkthrough is code, not the page", async () => {
  const note = (what, file) => ({ level: "non-blocking", file, line: 1, what });
  const html = await render(walk(d => { d.review = [
    { round: 1, verdict: "PASS", head: "aaa1111", findings: [note("Rename the fixture", "T1-w1.js"), note("Say it once", "S9-w1.js")] },
    { round: 2, verdict: "PASS", head: "abc1234", findings: [] }]; }), { diff: DIFF, state: EN });
  // A kept note on the page is of its round alone; one on the code stays until the last round.
  assert.ok(sectionOf(html, 5).includes("Rename the fixture"));
  assert.match(sectionOf(html, 1), /1 review note did not block/, "the one on the code counts, the one on the page of an earlier round does not");
});

test("a kept note counts once: one on the walkthrough file in the last round only, and one a later round raises again in that round", async () => {
  // A reviewer names the walkthrough file with its folder or by its name alone (round 1 here): both are the page's own file.
  const note = (what, file = "app.js") => ({ level: "non-blocking", file, line: 1, what });
  const html = await render(walk(d => { d.review = [
    { round: 1, verdict: "PASS", head: "aaa1111", findings: [note("The note stands one line early", "S9-w1.js"), note("Name it better — it reads as a count"), note("Only once")] },
    { round: 2, verdict: "PASS", head: "abc1234", findings: [note("The title says too much", "/tmp/hub/walkthroughs/S9-w1.js"), note("Name it better — said again")] }]; }), { diff: DIFF, state: EN });
  // The preview's experiment walk-focus tells the kept note on the walkthrough file apart from the two on the code, and calls those
  // set aside: this case runs on both pages (walkthrough-canary.test.cjs), and counts as the page under test does.
  const apart = page.includes("docNoteH"), [first, last, before] = apart ? ["2 review notes did not block", "1 set aside · 1 about this page", "1 set aside"] : ["3 review notes did not block", "2 kept for later", "1 kept for later"];
  assert.ok(sectionOf(html, 1).includes(first), "one of round 1 and the two of round 2");
  if (apart) assert.ok(sectionOf(html, 1).includes("The reviewer found 1 place where this walkthrough's own text is not exact."), "the one on the walkthrough file, in a line of its own");
  assert.ok(sectionOf(html, 5).includes(`Round 2 passed<small>2 findings · 0 handled · ${last}</small>`));
  assert.ok(sectionOf(html, 5).includes(`Round 1 passed · 3 findings · 0 handled · ${before} · 2 left out of the count`), "each finding is in one part of the count");
  assert.match(sectionOf(html, 5), /old page<\/small>[\s\S]*?A note on the walkthrough of an earlier round[\s\S]*?raised again<\/small>[\s\S]*?A later round raises the same note/);
  // Whatever became of the note in the later round, it is that round's: handled there, or raised to one that blocks.
  const later = async second => sectionOf(await render(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "aaa1111", findings: [note("Name it better")] }, { round: 2, verdict: second.fix ? "PASS" : "CHANGES", head: "abc1234", findings: [second] }]; }), { diff: DIFF, state: EN }), 1);
  assert.ok(!(await later({ ...note("Name it better"), fix: "Renamed" })).includes("did not block"), "a note the next round shows as handled is not kept");
  const raised = await later({ ...note("Name it better"), level: "blocking" });
  assert.ok(raised.includes("Must fix") && !raised.includes("did not block"), "a note raised to one that blocks counts there alone");
  const empty = await later({ level: "non-blocking" });
  assert.ok(empty.includes("2 review notes did not block"), "two notes without words are not the same note");
});

test("the tests that failed before the code are counted, and one that names no failure is no gap", async () => {
  const more = d => { d.tests.push({ spec: "C1", test: "keeps the rest", file: "app.js", line: 1, asserts: "the rest stays" }); d.injections = [{ broke: "returned zero", red: ["adds"] }]; };
  const html = await render(walk(more), { diff: DIFF, state: EN });
  assert.ok(sectionOf(html, 2).includes('<div class=""><b>1</b><span>Tests that failed before<small>1 with none recorded</small></span></div>'), "no share, and not in amber");
  assert.ok(sectionOf(html, 2).includes("<dt>Before</dt><dd>No failure before the code is recorded."));
  assert.ok(sectionOf(await render(walk(), { diff: DIFF, state: EN }), 2).includes("<b>1</b><span>Tests that failed before</span>"), "nothing beside the count when each test names its failure");
  // None at all is never green: each behaviour needs one (worker-spec.md, rule 4), and a mechanical round proves itself by the suite as it was.
  const none = async kind => sectionOf(await render(walk(d => { d.kind = kind; delete d.tests[0].red; }), { diff: DIFF, state: EN }), 2);
  assert.ok((await none("behaviour")).includes('<div class="part"><b>0</b><span>Tests that failed before<small>1 with none recorded</small>'));
  assert.ok((await none("mechanical")).includes('<div class="none"><b>0</b><span>Tests that failed before'));
  assert.match(page, /\.stats \.none b \{ color: var\(--text-2\); \}/);
  assert.ok(sectionOf(await render(walk(more), { diff: DIFF, state: { ...EN, lang: "ko" } }), 2).includes("잡아내는지 미확인"), "the Korean label of a test no injection names says what is not known");
});

test("a docs round without a test draws no warning about tests, and the ticket names the kind of the round", async () => {
  const docs = d => { d.kind = "docs"; delete d.tests; delete d.guide; d.flow = []; d.purpose.spec.push({ id: "C2", title: "Second", text: "Two" }); };
  const html = await render(walk(docs), { diff: DIFF, state: EN });
  assert.ok(html.includes("<span>Kind<b>Docs</b></span>"));
  // The ticket's own class for the extra row is no class the code colours use (.k is a keyword's pink, and it would colour the whole stub).
  const stub = html.match(/<div class="figs ([^"]+)">/)[1], coloured = [...page.matchAll(/(?:^|[ }])\.([a-z]{1,2}) \{ color:/gm)].map(m => m[1]);
  assert.ok(coloured.includes("k") && !stub.split(" ").some(c => coloured.includes(c)), `the stub's class ${stub} is one of ${coloured}`);
  assert.ok(sectionOf(html, 1).includes("No open notes and nothing unverified."), "its spec lines are nothing to check");
  for (const no of ["Promises without a test", 'class="stats"', "no linked test", " to check<", "every spec line has a test"]) assert.ok(!html.includes(no), no);
  for (const yes of ["A docs round holds no test. These are the lines it promises.", "One is added", "Second"]) assert.ok(sectionOf(html, 2).includes(yes), yes);
  assert.ok(!sectionOf(await render(walk(d => { docs(d); d.purpose.spec = []; }), { diff: DIFF, state: EN }), 2).includes("These are the lines"), "no lines, so the lead names none");
  assert.ok((await render(walk(), { diff: DIFF, state: EN })).includes("<span>Kind<b>Behaviour</b></span>"));
  assert.ok(!(await render(walk(d => { d.kind = "constructor"; }), { diff: DIFF, state: EN })).includes("<span>Kind"), "a word that is no kind is not drawn");
  assert.ok(sectionOf(await render(walk(d => { docs(d); d.tests = [{ spec: "C1", test: "adds", file: "app.js", line: 1, asserts: "two" }]; }), { diff: DIFF, state: EN }), 2).includes("Promises without a test"), "a docs round that has a test is read as every other");
});

test("a round without a flow has no lead about the picture, and the lead of a flow is true at every width", async () => {
  const none = sectionOf(await render(walk(d => { d.kind = "mechanical"; d.flow = []; delete d.guide; }), { diff: DIFF, state: EN }), 3);
  assert.ok(none.includes("No change in behaviour") && !none.includes("yellow line"));
  const lead = sectionOf(await render(walk(), { diff: DIFF, state: EN }), 3).split('class="ln-s"')[0];
  assert.ok(lead.includes("The yellow line runs from top to bottom") && !/column/i.test(lead), "one column at 640 px and below has no columns to speak of");
});

test("what is not verified says what can go wrong and who can check it, and a sentence of an earlier round stands as it was", async () => {
  const html = sectionOf(await render(walk(d => { d.unverified = ["An old sentence", { what: "Speed with many rows", risk: "A slow list for D4", check: "The owner, on staging" }, { what: "Only what" }]; }), { diff: DIFF, state: EN }), 1);
  assert.ok(html.includes("<li>An old sentence</li>"));
  assert.match(html, /<li>Speed with many rows<span class="d">Risk: A slow list for [\s\S]*?the rounding rule[\s\S]*?<\/span><span class="d">Check: The owner, on staging<\/span><\/li>/, "with the name of a term in it");
  assert.ok(html.includes("<li>Only what</li>") && html.includes("<small>3 to check</small>"));
  const marked = sectionOf(await render(walk(d => { d.unverified = [{ what: "<img src=w>", risk: "<img src=r>", check: "<img src=c>" }]; d.purpose.spec.push({ id: "P2", title: "t", text: "P2: x", check: "<img src=k>" }); }), { diff: DIFF, state: EN }), 1);
  assert.ok(!marked.includes("<img") && marked.includes("&lt;img src=r&gt;"), "what a worker wrote is text, never markup");
});

test("a spec line kept without a test is no gap: it says how it was kept, and nothing asks for its test", async () => {
  const kept = d => { d.purpose.spec.push({ id: "P2", title: "Only the owner runs it", text: "P2: only the owner runs the device", check: "The run is in the status file." }); };
  const html = await render(walk(kept), { diff: DIFF, state: EN });
  assert.ok(sectionOf(html, 1).includes("No open notes"), "nothing to check");
  const s2 = sectionOf(html, 2);
  assert.ok(s2.includes('<div class=""><b>1<i>/1</i></b><span>Promises with a test<small>1 kept without a test</small></span></div>'), "the share is of the lines a test can prove");
  assert.match(s2, /<li class=""><span class="stub">–<\/span>[\s\S]*?Only the owner runs it[\s\S]*?<p>Kept without a test: The run is in the status file\.<\/p>/);
  assert.ok(!s2.includes("Promises without a test"));
  // Beside a line that only lacks its test, the kept one stays out of the warning.
  const both = await render(walk(d => { kept(d); d.purpose.spec.push({ id: "C3", title: "Third", text: "Three" }); }), { diff: DIFF, state: EN });
  assert.ok(sectionOf(both, 1).includes("<small>1 to check</small>") && sectionOf(both, 2).includes("<b>1<i>/2</i></b>"));
  assert.match(sectionOf(both, 2), /Promises without a test<small>1 ·[\s\S]*?Third/);
  assert.ok(!sectionOf(both, 2).split("Promises without a test")[1].includes("Only the owner runs it"));
  assert.ok(!sectionOf(await render(walk(d => { d.purpose.spec.push({ id: "P2", title: "t", text: "P2: x", check: "<img src=k>" }); }), { diff: DIFF, state: EN }), 2).includes("<img"));
  // A round whose every line is kept without a test shows no share of nothing.
  const all = sectionOf(await render(walk(d => { d.purpose.spec = [{ id: "P2", title: "Only the owner runs it", text: "P2: x", check: "In the status file." }]; d.tests = [{ spec: [], test: "adds", file: "app.js", line: 1, asserts: "two" }]; }), { diff: DIFF, state: EN }), 2);
  assert.ok(all.includes('<div class="none"><b>0</b><span>Promises with a test<small>1 kept without a test</small></span></div>'), all.slice(0, 400));
  const bare = sectionOf(await render(walk(d => { d.purpose.spec = [{ id: "P2", title: "Only the owner runs it", text: "P2: x", check: "In the status file." }]; d.tests = []; d.injections = []; }), { diff: DIFF, state: EN }), 2);
  assert.ok(bare.includes('class="stats"') && !bare.includes("<i>/0</i>"), "and no tile of a round without tests says 0/0");
  // A docs round has no tests at all: a line there still says how it was kept.
  const docs = sectionOf(await render(walk(d => { d.kind = "docs"; d.tests = []; d.injections = []; kept(d); }), { diff: DIFF, state: EN }), 2);
  assert.ok(docs.includes("Kept without a test: The run is in the status file.") && !docs.includes('class="stats"'));
  // A check beside a test says nothing: the test proves the line.
  assert.ok(!sectionOf(await render(walk(d => { d.purpose.spec[0].check = "By hand."; }), { diff: DIFF, state: EN }), 2).includes("Kept without a test"));
});

test("the result of the full check is one sentence, and a paragraph of an earlier round is folded after its first", async () => {
  const s2 = async verify => sectionOf(await render(walk(d => { d.verify = verify; }), { diff: DIFF, state: EN }), 2);
  const short = await s2({ command: "npm test", summary: "12 tests pass." });
  assert.ok(short.includes('<p class="tt">12 tests pass.</p><details><summary>Show the commands</summary><p class="mono"'));
  const para = "12 tests pass. " + "The second sentence goes on and on. ".repeat(5).trim();
  const long = await s2({ command: "npm test", summary: para });
  assert.ok(long.includes(`<p class="tt">12 tests pass.</p><details><summary>Show the rest and the commands</summary><p>${para.slice(15)}</p><p class="mono"`), long.slice(long.indexOf("12 tests"), long.indexOf("12 tests") + 300));
  assert.ok((await s2({ summary: para })).includes("<summary>Show the rest</summary>"), "no command");
  const one = "a".repeat(150);
  assert.ok((await s2({ summary: one })).includes(`<p class="tt">${one}</p></div>`), "one long sentence has no rest");
  // Where the first sentence ends: a result seldom ends in a letter and a full stop. It is drawn as written, so its backticks stand.
  const more = " " + "The second sentence goes on and on. ".repeat(5).trim(), shown = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  for (const head of ["npm test: 142 passed, 0 failed, exit code 0.", "All 142 tests pass (9 new).", "Tests pass in `npm test`.", "All tests pass!", "Did all 142 pass?",
    "\ud14c\uc2a4\ud2b8 142\uac74\uc774 \ud1b5\uacfc\ud588\uc2b5\ub2c8\ub2e4(9).", "All tests pass, e.g. the unit suite, and lint is clean.", "It takes 1.5 s vs. 3.0 s before, i.e. half.", 'He said "all pass."',
    "1. All tests pass.", "... All pass.", "Tests pass, approx. 3 s slower than before.", "Run `npm test. all` now.", "No. 5 of the suite passes too.", "v1.2.3 of a.js is fine.", "Fewer than <b>3</b> fail."]) {
    const html = await s2({ summary: head + more });
    assert.ok(html.includes(`<p class="tt">${shown(head)}</p><details><summary>Show the rest</summary><p>${more.trim()}</p>`), head + " | " + html.slice(html.lastIndexOf('class="tt"'), html.lastIndexOf('class="tt"') + 160));
  }
  // A CJK stop ends a sentence with no space after it.
  const zh = "\u5168\u90e8\u901a\u8fc7\u3002", cjk = await s2({ summary: zh + "\u4e0b\u4e00\u53e5".repeat(30) + "\u3002" });
  assert.ok(cjk.includes(`<p class="tt">${zh}</p><details><summary>Show the rest</summary>`));
  // Space or a line break before the result is not its first line.
  assert.ok((await s2({ summary: "\n  All pass." + more })).includes('<p class="tt">All pass.</p><details>'));
  // A command in backticks is drawn, so it counts here: the result is folded after it.
  const cmd = "Ran `" + "x".repeat(150) + "`.";
  assert.ok((await s2({ summary: cmd + " All pass." })).includes(`<p class="tt">${cmd}</p><details><summary>Show the rest</summary><p>All pass.</p>`));
  const lines = await s2({ summary: "142 tests pass\n" + "lint: clean\n".repeat(14) });
  assert.ok(lines.includes('<p class="tt">142 tests pass</p><details><summary>Show the rest</summary>'), "a line break ends the first line");
});

test("a round written before the guide, the terms and the titles still draws, with a chapter per flow step", async () => {
  const html = await render(walk(d => { delete d.guide; delete d.terms; delete d.purpose.spec[0].title; }), { diff: { ...DIFF, code: undefined }, state: EN });
  assert.match(html, /id="ch0"[\s\S]*?adds one/);
  assert.ok(html.includes("The sum is one more") && html.includes("It keeps D4."));
  assert.doesNotMatch(html, /undefined|NaN/);
});

test("what the worker wrote cannot become markup", async () => {
  const x = '"><img src=x onerror=alert(1)>', html = await render(walk(d => {
    d.title = x; d.purpose.why = x; d.guide[0].title = x; d.guide[0].text = x; d.guide[0].parts[0].notes[0].text = x; d.terms.D4 = { name: x, means: `"${x}` }; d.purpose.after = "D4"; d.purpose.spec[0].title = x; d.map.nodes[0].label = x; d.files[0].role = x; d.qa = [{ q: x, a: x, refs: [x] }];
    d.review = [{ round: x, verdict: x, head: "abc1234", findings: [{ level: x, file: "app.js", line: x, what: x, fix: "" }] }];
  }), { diff: DIFF, state: EN });
  assert.ok(!html.includes("<img"));
});

test("a link leads to its lines, and the step numbers the dashboard links to lead to the sections that hold them now", async () => {
  const at = async hash => { const p = await open(walk(), { diff: DIFF, state: EN, hash }); return p.scrolled.at(-1); };
  assert.deepEqual([await at("#5"), await at("#6"), await at("#7"), await at("#s1"), await at("#s6")], ["s2", "s5", "s6", "s1", "s6"]);
  assert.deepEqual((await open(walk(), { diff: DIFF, state: EN, hash: "#1" })).scrolled, [], "#1, the link that opens the page, leaves it at its top, where the ticket says its purpose");
  assert.match(read("templates/dashboard.html"), /k === REVIEW \? walkHref\(i, 6\)/, "the dashboard's review box links to step 6");
  for (const hash of ["#4:0:4", "#3:0:1"]) assert.match((await open(walk(), { diff: DIFF, state: EN, hash })).html, new RegExp(`class="r [^"]*pick[^"]*lit"[\\s\\S]{0,60}data-line="${hash.at(-1)}"`), hash);
  const p = await open(walk(), { diff: DIFF, state: EN, hash: "#s2" });
  p.go("#s4"); assert.deepEqual(p.scrolled, ["s4"], "a link to another section");
  p.go("#s2"); p.follow("#s2"); assert.deepEqual(p.scrolled, ["s2"], "the same link works again after the reader scrolled away");
});

test("a click opens a chapter, marks it read, shows the lines of a flow step, and picks a line", async () => {
  const two = d => { d.guide.push({ title: "Second", text: "More.", parts: [{ file: "app.js", from: 2, to: 2 }] }); }, p = await open(walk(two), { diff: DIFF, state: EN });
  p.click({ read: "0" }); assert.match(p.code(), /class="ch done" id="ch0"[\s\S]*class="ch open" id="ch1"/);
  p.click({ k: "0" }); assert.match(p.code(), /class="ch open done" id="ch0"[\s\S]* lit"/);
  p.click({ line: "2", path: "app.js" }); assert.match(p.code(), /class="nb bare"[\s\S]*app\.js:2/);
  p.click({ f: "app.js" }); assert.match(p.code(), /class="fi open"/);
});

test("the copy button says so beside itself", async () => {
  const status = {}, p = await open(walk(), { diff: DIFF, state: EN });
  p.click({ review: "copy", t: JSON.stringify({ label: "app.js:1" }) }, { ".nb": { querySelector: () => status } });
  await new Promise(r => setImmediate(r));
  assert.deepEqual([p.copied, status.textContent], [["app.js:1"], "Copied."]);
});

test("the diff of another commit is not shown as this one's", async () => {
  const html = await render(walk(), { diff: { ...DIFF, head: "fff9999" }, state: EN });
  assert.match(sectionOf(html, 4), /The diff does not hold the code at this place/);
  assert.doesNotMatch((await open(walk(), { diff: { ...DIFF, head: "fff9999" }, state: EN, hash: "#4:0:1" })).html, /class="r (?:add|del)/);
});

test("an entry the page cannot read costs its section, not the page", async () => {
  const html = await render(walk(d => { d.risks = [null]; d.qa = [null, { q: "Still here?", a: "Yes." }]; d.review = [null, { round: 1, verdict: "PASS", findings: [null] }]; }), { diff: DIFF, state: EN });
  assert.match(sectionOf(html, 5), /Something under &?"?Review and risks/);
  assert.ok(sectionOf(html, 6).includes("Still here?") && sectionOf(html, 1).includes("has no linked test") === false);
});

test("a note a later round raises again in other words counts once, where it stands at the same line and three quarters of it are the same", async () => {
  const note = (what, line = 1, file = "app.js") => ({ level: "non-blocking", file, line, what });
  // How many notes the first section says did not block, for a note of round 1 and one of round 2.
  const kept = async (first, second) => Number(sectionOf(await render(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "aaa1111", findings: [first] }, { round: 2, verdict: "PASS", head: "abc1234", findings: [second] }]; }), { diff: DIFF, state: EN }), 1).match(/(\d+) review notes? did not block/)[1]);
  const OLD = "The test only checks that the value is empty and never that the cookie is cleared";
  assert.equal(await kept(note(OLD), note("As noted in round 1, the test only checks that the value is empty and never that the cookie is cleared")), 1, "said again with a word before it");
  assert.equal(await kept(note(OLD), note("The test still only checks that the value is empty and never that the cookie is cleared — it may stay")), 1, "said again with a word in it, and another reason");
  // Under three quarters both count: a note counted twice costs less than one that is gone.
  assert.equal(await kept(note(OLD), note("The test still only checks that the value is empty")), 2, "said again in far fewer words");
  assert.equal(await kept(note("No test covers the empty title"), note("No test covers the missing date")), 2, "two notes in one frame of sentence");
  assert.equal(await kept(note("The error message does not name the file"), note("The error message does not say what to do")), 2);
  assert.equal(await kept(note(OLD), note("The name of the helper hides that it also reads the clock")), 2, "another note at the same line");
  // At another line, in another file and without a line, only the same words are the same note.
  assert.equal(await kept(note(OLD, 3), note(OLD.replace("never", "not"), 4)), 2, "nearly the same words one line on");
  assert.equal(await kept(note(OLD, 3), note(OLD, 40)), 1, "the same words, wherever the line went");
  assert.equal(await kept(note(OLD), note("As noted in round 1, " + OLD, 1, "other.js")), 2, "a note of another file is another note");
  for (const line of [undefined, null, "", "1"]) assert.equal(await kept({ ...note(OLD), line }, { ...note("As noted in round 1, " + OLD), line }), 2, `a line of ${JSON.stringify(line)} is no place to go by`);
  const WHY = " — the digest job calls it with the clock of the server, so a user in another time zone is told at night, and the log never says which clock it read";
  assert.equal(await kept(note("The helper reads the clock twice" + WHY), note("A name hides the weekday check" + WHY)), 2, "what is wrong is compared, not the reason after it");
  // The note of the earlier round says why it is not counted.
  const html = await render(walk(d => { d.review = [{ round: 1, verdict: "PASS", head: "aaa1111", findings: [note(OLD)] }, { round: 2, verdict: "PASS", head: "abc1234", findings: [note("As noted in round 1, " + OLD)] }]; }), { diff: DIFF, state: EN });
  assert.match(sectionOf(html, 5), /Round 1 passed · 1 finding · 0 handled · 1 left out of the count[\s\S]*?raised again<\/small>[\s\S]*?A later round raises the same note again/);
});

test("a risk area that is none of the six is shown as it is written, also one named like a property every object has", async () => {
  const stub = async (area, lang) => sectionOf(await render(walk(d => { d.risks = [{ area, guard: "A cap holds it" }]; }), { diff: DIFF, state: { ...EN, lang } }), 5).match(/<span class="stub word">(.*?)<\/span>/s)?.[1];
  for (const lang of ["en", "ko"]) {
    for (const area of ["public contract", "constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) assert.equal(await stub(area, lang), area, `${lang}: ${area}`);
    assert.equal(await stub("<b>", lang), "&lt;b&gt;", "as text");
  }
  assert.equal(await stub("money", "ko"), "비용", "one of the six has its name of the table");
});

test("a name from the data that every object has as a property is read from none of the page's tables: a status, a language, a file's ending, a file's path", async () => {
  // An item of the state file with such a status reads as one not started, as every status the page does not know.
  const other = status => ({ ...EN, lanes: [{ name: "l", items: [EN.lanes[0].items[0], { id: "N2", title: "Next", status }] }] });
  const [odd, unknown] = [await render(walk(), { diff: DIFF, state: other("constructor") }), await render(walk(), { diff: DIFF, state: other("no such status") })];
  assert.ok(!odd.includes("native code") && odd.includes("<b>N2</b> Next"), "no function in the list of the items");
  assert.equal(odd, unknown);
  // A language the page has no table for is the default one, as before.
  assert.equal(await render(walk(), { diff: DIFF, state: { ...EN, lang: "constructor" } }), await render(walk(), { diff: DIFF, state: { ...EN, lang: "xx" } }));
  // A file whose ending or whose whole path is such a name: its code is coloured as plain text and its diff is drawn.
  const lib = read("templates/highlight.min.js");
  for (const file of ["a.constructor", "constructor", "toString", "__proto__"]) {
    const w = walk(d => { d.flow[0].file = file; d.guide[0].parts[0].file = file; d.files[0].path = file; d.map.nodes[0].file = file; d.tests[0].file = file; });
    const p = await open(w, { diff: { ...DIFF, files: [{ ...DIFF.files[0], path: file }], code: [{ ...DIFF.code[0], file }] }, state: EN, library: lib });
    p.click({ f: file });
    assert.ok(!/Something under/.test(p.html + p.code()), `${file}: every section is drawn`);
    assert.match(p.code(), /class="r add/, `${file}: the lines of its diff`);
  }
});

// state.js does not say who approved a round: at medium and high the hub does, at every other level the developer.
const stateAt = (autonomy, lang, o) => ({ ...EN, lang, autonomy, lanes: [{ name: "l", items: [{ ...EN.lanes[0].items[0], status: "pr", ...o }] }] });
const saysOf = html => html.match(/<div class="say[^"]*">([\s\S]*?)<\/div>/)[1];
test("the page calls a round the developer's approval only at a level where the developer approves it", async () => {
  const own = { en: "You approved this round.", ko: "이 회차를 승인했습니다." }, open = { en: "This round was approved.", ko: "이 회차는 승인되었습니다." };
  for (const lang of ["en", "ko"]) for (const [level, says, not] of [["medium", open, own], ["high", open, own], ["low", own, open], ["very-low", own, open], [undefined, own, open]]) for (const status of ["pr", "merged"]) {
    const html = await render(walk(), { diff: DIFF, state: stateAt(level, lang, { status, walkApproved: "S9-w1" }) });
    assert.ok(saysOf(html).startsWith(says[lang]), `${level}, ${lang}, ${status}: ${saysOf(html)}`);
    assert.ok(!html.includes(not[lang]), `${level}, ${lang}, ${status}`);
  }
});

test("a round written after the approval does not say who approved the one before, and asks for the merge approval only where there is one", async () => {
  const after = { en: "The code changed after the walkthrough was approved.", ko: "워크스루가 승인된 뒤 코드가 바뀌었습니다." }, merge = { en: "when you approve the merge", ko: "병합 승인 때" };
  for (const lang of ["en", "ko"]) for (const level of ["low", "medium", "high"]) {
    const says = saysOf(await render(walk(d => { d.afterApproval = true; }), { diff: DIFF, state: stateAt(level, lang, { walkApproved: "S9-w0" }) }));
    assert.ok(says.includes(after[lang]), `${level}, ${lang}: ${says}`);
    assert.deepEqual([says.includes(merge[lang]), says.includes("<b>Dev</b>")], level === "high" ? [false, false] : [true, true], `${level}, ${lang}: ${says}`);
  }
});

// The worker writes the next round's file, and the hub records it as the item's `walkthrough` only once its review passed: until then the page of that round is newer than the recorded one.
test("a round newer than the recorded one is no earlier round, links to no older one as the latest, and waits for its review", async () => {
  const older = { en: "This is an earlier round.", ko: "이전 회차입니다." }, latest = { en: "See the latest round", ko: "최신 회차 보기" }, changed = { en: "The code changed after the walkthrough was approved.", ko: "워크스루가 승인된 뒤 코드가 바뀌었습니다." };
  const review = { low: { en: "Once the independent review passes, the hub explains this page and asks you to approve opening the PR.", ko: "독립 리뷰를 통과하면 허브가 이 문서로 설명하고 PR 생성 승인을 요청합니다." },
    high: { en: "After independent review passes, the hub proceeds with PR creation. No approval is needed at this step.", ko: "독립 리뷰를 통과하면 허브가 PR 생성을 진행합니다. 이 단계에서는 별도 승인이 필요하지 않습니다." } };
  const link = (n, lang) => ` <a href="walkthrough.html?w=S9-w${n}">${latest[lang]}</a>`;
  for (const lang of ["en", "ko"]) for (const level of ["low", "high"]) {
    const says = async (round, recorded, o = {}, change = {}) => saysOf(await render(walk(d => { d.round = round; Object.assign(d, change); }), { id: `S9-w${round}`, diff: DIFF, state: stateAt(level, lang, { status: "active", pr: undefined, walkthrough: `S9-w${recorded}`, ...o }) })).trim();
    // After a change the developer asked for. The item can still be at `walk`, which is about the recorded round: nobody can approve this one yet.
    for (const status of ["active", "review", "walk"]) for (const [round, recorded] of [[3, 2], [10, 9]]) assert.equal(await says(round, recorded, { status }), review[level][lang], `${level}, ${lang}, ${status}: round ${round} after ${recorded}`);
    // With the PR open already, it is not merged before that approval, at the level where the developer gives it.
    if (level === "low") assert.ok((await says(3, 2, { status: "walk", pr: 7 })).startsWith({ en: "Once the independent review passes, the hub explains the walkthrough and asks for your approval.", ko: "독립 리뷰를 통과하면 허브가 워크스루로 설명하고 승인을 요청합니다." }[lang]), `${lang}: the PR is open`);
    // After a change to the approved code.
    assert.ok((await says(3, 2, { status: "pr", walkApproved: "S9-w2", pr: 7 }, { afterApproval: true })).includes(changed[lang]), `${level}, ${lang}: a round after the approval`);
    // A round before the recorded one is an earlier round, also by its number and not by its text.
    for (const [round, recorded] of [[1, 2], [9, 10]]) assert.equal(await says(round, recorded), `${older[lang]}${link(recorded, lang)}`, `${level}, ${lang}: round ${round} before ${recorded}`);
    assert.ok((await says(2, 3, { status: "pr", walkApproved: "S9-w2" })).endsWith(link(3, lang)), `${level}, ${lang}: the approved round links to the one after it`);
    // An item whose id holds "-w" itself: the round is what stands after the last one.
    const other = async (round, recorded) => saysOf(await render(walk(d => { d.item = "X-w9"; d.round = round; }), { id: `X-w9-w${round}`, diff: DIFF, state: { ...EN, lang, autonomy: level, lanes: [{ name: "l", items: [{ id: "X-w9", title: "Sum", status: "active", walkthrough: `X-w9-w${recorded}` }] }] } })).trim();
    assert.equal(await other(3, 2), review[level][lang], `${level}, ${lang}: an id with -w in it`);
    assert.ok((await other(1, 2)).startsWith(older[lang]), `${level}, ${lang}: an id with -w in it, an earlier round`);
    // The recorded round waits for the developer where they approve it.
    assert.equal((await says(2, 2, { status: "walk" })).startsWith("<b>Dev</b>"), level === "low", `${level}, ${lang}: the recorded round`);
  }
});

// state.js says that an item has a PR, and live.js what that PR is on GitHub: a dropped item keeps its `pr`, and one can be merged there before the hub recorded it.
test("the line under the title says of a PR that is closed or merged on GitHub what it is, and of a parked item that it is on hold", async () => {
  const link = "PR #7", closed = { en: `${link} Closed without a merge.`, ko: `${link} 병합 없이 닫힘.` }, merged = { en: `${link} Merged.`, ko: `${link} 병합됨.` };
  const parked = { en: `This item is on hold. ${link} stays as it is until the item goes on.`, ko: `보류 중인 항목입니다. ${link}도 항목을 다시 시작할 때까지 그대로 둡니다.` }, opened = { en: `${link} is already open and is not merged before you approve.`, ko: `이미 열려 있는 ${link}도 승인 전에는 병합하지 않습니다.` };
  const on = (state, pr = 7) => ({ prs: { S9: { pr, state } } }), text = html => saysOf(html).replace(/<\/?a\b[^>]*>/g, "").trim();
  for (const lang of ["en", "ko"]) for (const level of ["very-low", "low", "medium", "high"]) {
    const says = async (live, o, change = {}) => text(await render(walk(d => { Object.assign(d, change); }), { diff: DIFF, live, state: stateAt(level, lang, { status: "review", ...o }) })), at = `${level}, ${lang}`;
    for (const status of ["todo", "active", "review", "walk"]) {
      // A dropped item is over. Any other goes on without that PR, so what is said of an item without one follows, a request to approve included.
      const none = await says(undefined, { status, pr: undefined }), [, owner, rest] = none.match(/^(<b>Dev<\/b>(?::|님:) |)(.*)$/s), shut = await render(walk(), { diff: DIFF, live: on("CLOSED"), state: stateAt(level, lang, { status }) });
      assert.equal(text(shut), status === "todo" ? closed[lang] : `${owner}${closed[lang]} ${rest}`, `${at}, ${status}: closed`);
      assert.equal(shut.includes('class="say stop"'), status === "walk" && level.endsWith("low"), `${at}, ${status}: whether it asks the developer`);
      assert.equal(await says(on("MERGED"), { status }), merged[lang], `${at}, ${status}: merged`);
      if (level.endsWith("low")) assert.equal((await says(on("OPEN"), { status })).endsWith(opened[lang]), status !== "todo", `${at}, ${status}: open`);
    }
    for (const live of [undefined, on("OPEN"), {}]) assert.equal(await says(live, { status: "todo" }), parked[lang], `${at}: parked, ${JSON.stringify(live)}`);
    // An entry about another PR of the item, as after a new one took its place, says nothing of this one.
    assert.equal(await says(on("CLOSED", 6), {}), await says(undefined, {}), `${at}: another PR`);
    // The approved round stays approved, and no approval of a merge is asked for one that cannot be merged.
    assert.ok((await says(on("CLOSED"), { status: "todo", walkApproved: "S9-w1" })).includes(` ${closed[lang]}`), `${at}: the approved round`);
    assert.equal(await says(on("CLOSED"), { status: "pr", walkApproved: "S9-w0" }, { afterApproval: true }), closed[lang], `${at}: a round after the approval`);
    // What the hub recorded holds, whatever an old reading says.
    assert.equal(await says(on("CLOSED"), { status: "merged" }), merged[lang], `${at}: recorded as merged`);
  }
});

test("the line follows GitHub on an open page, and keeps what it said when live.js cannot be read once", async () => {
  const live = state => ({ prs: { S9: { pr: 7, state } } }), page = await open(walk(), { diff: DIFF, live: {}, state: stateAt("low", "en", { status: "review" }) }), text = html => saysOf(html).replace(/<\/?a\b[^>]*>/g, "");
  assert.ok(text(page.html).endsWith("PR #7 is already open and is not merged before you approve."));
  // The first reading of an open PR changes nothing on the page, so it draws nothing: what the developer selected there stays.
  const drawn = page.draws();
  assert.ok(text(await page.next({ live: live("OPEN") })).endsWith("PR #7 is already open and is not merged before you approve."));
  assert.equal(page.draws(), drawn, "it drew again for nothing");
  const closed = await page.next({ live: live("CLOSED") });
  assert.ok(text(closed).startsWith("PR #7 Closed without a merge. ") && page.draws() > drawn, text(closed));
  assert.equal(await page.next({ live: undefined }), closed);
  assert.equal(text(await page.next({ live: live("MERGED") })), "PR #7 Merged.");
});

// The top of the page: the review figure, the pull request (its link, or what stands in its place) and the line under the title.
const STOPPED = { en: "The work of this round was stopped. When the item starts again, a new worker begins from scratch.", ko: "이 회차의 작업은 중단되었습니다. 항목을 다시 시작하면 새 작업자가 처음부터 다시 만듭니다." };
const LEVELS = ["very-low", "low", "medium", "high"], PR7 = { pr: 7, prUrl: "https://example.com/pull/7" }, WAITS = { en: "Waiting", ko: "대기" }, PASSED = { en: "Passed", ko: "통과" };
const verdict = (round, head, v = "PASS") => ({ round, verdict: v, head, findings: [] });
const reviewOf = html => html.match(/<span>(?:Review|리뷰)<b>(.*?)<\/b><\/span>/)[1];
const prsOf = html => [...html.matchAll(/<(?:a|span) class="pr(?: none)?".*?<\/svg>(.*?)<\/(?:a|span)>/g)].map(m => m[1]);
const topOf = (o, change, more = {}) => render(walk(d => { Object.assign(d, change); }), { diff: DIFF, id: `S9-w${change.round || 1}`, ...more, state: { ...stateAt(more.level, more.lang, o), workers: more.workers || [] } });
// What scripts/archive.cjs leaves of a merged item in state.js, and what it moves.
const archived = ({ status, pr, ...rest }) => [{ status, pr, prUrl: undefined, walkthrough: undefined }, { archive: { items: { S9: rest }, decisions: [], workers: [] } }];

test("the header says that a review passed only of a round whose own review did, in every status of its item", async () => {
  const first = walk(d => { d.head = "aaa1111"; d.review = [verdict(1, "aaa1111aaa1111", "CHANGES"), verdict(2, "aaa1111aaa1111")]; }), rounds = { "S9-w1": first };
  for (const lang of ["en", "ko"]) for (const level of LEVELS) for (const [name, o, more] of [["under way", { status: "active", pr: undefined }], ["in review", { status: "review" }], ["on hold", { status: "pr", hold: "later" }], ["parked", { status: "todo" }], ["its PR open", { status: "pr", walkApproved: "S9-w1" }], ["merged", { status: "merged" }], ["archived", ...archived({ status: "merged", ...PR7, walkthrough: "S9-w2" })]]) {
    const figure = async (change, files = rounds) => reviewOf(await topOf(o, change, { level, lang, rounds: files, ...more })), at = `${level}, ${lang}, ${name}`;
    // The second round's file holds the reviews of the first one: its history, and none of its own.
    for (const afterApproval of [false, true]) assert.equal(await figure({ round: 2, afterApproval, review: first.review }), WAITS[lang], `${at}: only the round before was reviewed`);
    assert.equal(await figure({ round: 2, review: [] }), WAITS[lang], `${at}: no review`);
    // Its own verdict counts beside them, by its commit, and after a rebase that moved the round's commit too.
    for (const head of ["abc1234abc1234", "bbb2222bbb2222"]) {
      assert.equal(await figure({ round: 2, review: [...first.review, verdict(3, head)] }), PASSED[lang], `${at}: its own review passed at ${head}`);
      assert.equal(await figure({ round: 2, review: [...first.review, verdict(3, head, "CHANGES")] }), { en: "Fixing", ko: "수정 중" }[lang], `${at}: its own review asked for changes at ${head}`);
      assert.equal(await figure({ review: [verdict(1, head)] }), PASSED[lang], `${at}: a first round passed at ${head}`);
    }
    // Without the file of the round before, a verdict on another commit cannot be told from an old one.
    assert.deepEqual([await figure({ round: 2, review: [verdict(3, "abc1234abc1234")] }, {}), await figure({ round: 2, review: first.review }, {})], [PASSED[lang], WAITS[lang]], `${at}: the round before is gone`);
  }
  // It counts as soon as that file can be read.
  const files = {}, page = await open(walk(d => { d.round = 2; d.review = [verdict(3, "bbb2222bbb2222")]; }), { id: "S9-w2", diff: DIFF, state: EN, rounds: files });
  assert.equal(reviewOf(page.html), WAITS.en);
  Object.assign(files, rounds);
  assert.equal(reviewOf(await page.next({})), PASSED.en, "the round before can be read now");
});

// A new worker does an item afresh (worker-model.md, "A replacement worker"): the hub takes the round and its PR out of the item, sets it to todo, and names the new branch once the new worker starts.
test("the page of a round whose work was given up promises no review, no approval and no pull request", async () => {
  const gone = { status: "todo", pr: undefined, walkthrough: undefined, branch: "old" }, workers = [{ item: "S9", tone: "done" }];
  const replaced = { en: "This round belongs to a worker that was replaced. A new worker started the item again on another branch.", ko: "교체된 작업자의 회차입니다. 새 작업자가 다른 브랜치에서 항목을 처음부터 다시 시작했습니다." };
  for (const lang of ["en", "ko"]) for (const level of LEVELS) for (const afterApproval of [false, true]) {
    const top = async (o, change) => { const html = await topOf({ ...gone, ...o }, { afterApproval, ...change }, { level, lang, workers }); return [saysOf(html), ...prsOf(html)]; }, at = `${level}, ${lang}, ${afterApproval}`;
    assert.deepEqual(await top({}, { branch: "old" }), [STOPPED[lang]], `${at}: before the new worker starts`);
    for (const status of ["active", "review", "walk", "blocked"]) assert.deepEqual(await top({ status, branch: "new" }, { branch: "old" }), [replaced[lang]], `${at}, ${status}: the new worker has started`);
    // The new worker's first round waits for its first review: the item has no round yet either, and what the page says of it stays.
    const own = await top({ status: "review", branch: "new" }, { round: 2, branch: "new" });
    assert.ok(own.length === 2 && ![STOPPED[lang], replaced[lang]].includes(own[0]), `${at}: the new worker's own round: ${own}`);
    assert.deepEqual(await top({ status: "review", branch: undefined }, { round: 2, branch: "new" }), own, `${at}: an item that names no branch`);
  }
  // An open page follows the item once it names the new worker's branch, whatever else stays.
  const at = o => stateAt("high", "en", { ...gone, status: "active", ...o }), page = await open(walk(d => { d.branch = "old"; }), { diff: DIFF, state: at({}) });
  assert.equal(saysOf(await page.next({ state: at({ branch: "new" }) })), replaced.en);
});

test("a round links the pull request it belongs to, or none", async () => {
  for (const lang of ["en", "ko"]) for (const level of LEVELS) for (const [name, o, more] of [["open", { status: "pr" }], ["merged", { status: "merged" }], ["archived", ...archived({ status: "merged", ...PR7, walkthrough: "S9-w3", walkApproved: "S9-w2", branch: "new" })]]) {
    const item = { ...PR7, walkthrough: "S9-w3", walkApproved: "S9-w2", branch: "new", ...o }, at = `${level}, ${lang}, ${name}`;
    const html = (round, branch, p = {}) => topOf(more ? o : { ...item, ...p }, { round, branch }, { level, lang, ...more });
    const old = await html(1, "old");
    assert.ok(!old.includes("PR #7") && !old.includes("pull/7") && !prsOf(old).length, `${at}: the replaced worker's round`);
    assert.ok(!(await topOf(more ? o : item, { branch: "old", map: undefined }, { level, lang, ...more, diff: undefined, hash: "#4:0:0" })).includes({ en: "See it on the PR page.", ko: "PR 화면에서 보세요." }[lang]), `${at}: a diff the page does not hold`);
    assert.ok(saysOf(old).startsWith({ en: "This is an earlier round.", ko: "이전 회차입니다." }[lang]), `${at}: ${saysOf(old)}`);
    // Every round of the worker that opened it does, the approved one and an earlier one too, in the header and in the bar at the top.
    for (const round of [1, 2, 3]) assert.deepEqual(prsOf(await html(round, "new")), ["PR #7 ↗", "PR #7 ↗"], `${at}: round ${round} of the same worker`);
    // The round the item itself names is its own, whatever the branch is called there; an item without a branch tells nothing apart.
    if (!more) for (const [round, p] of [[3, {}], [2, {}], [1, { branch: undefined }]]) assert.equal(prsOf(await html(round, "renamed", p)).length, 2, `${at}: round ${round}, a branch that cannot be compared`);
  }
});

test("the first section of a round speaks of an approval to come only at a level where the developer gives one", async () => {
  const before = { en: "Only what you must judge yourself before you approve.", ko: "승인하기 전에 직접 판단해야 하는 내용만 모았습니다." }, done = { en: "What to keep in mind about this PR.", ko: "이 PR을 읽을 때 주의할 내용입니다." };
  const leadOf = async (level, lang, afterApproval, o) => (await render(walk(d => { d.afterApproval = afterApproval; }), { diff: DIFF, state: stateAt(level, lang, o) })).match(/<div class="lead"><b>.*?<\/b><span>(.*?)<\/span>/)[1];
  // At medium the developer reads the walkthrough with the merge approval; at high they approve neither the walkthrough nor the merge.
  for (const lang of ["en", "ko"]) for (const [level, says] of [["high", done], ["medium", before], ["low", before], ["very-low", before], [undefined, before]]) {
    assert.equal(await leadOf(level, lang, true, { walkApproved: "S9-w0" }), says[lang], `a round after the approval at ${level}, ${lang}`);
    assert.equal(await leadOf(level, lang, false, { status: "walk" }), says[lang], `a round before the approval at ${level}, ${lang}`);
  }
  // No approval follows a round whose work ended: one that was stopped, one on hold beside its open PR, and one of a replaced worker.
  for (const lang of ["en", "ko"]) for (const [how, o] of [["stopped", { status: "todo" }], ["on hold", { status: "todo", pr: 7 }], ["replaced", { status: "walk", walkthrough: "S9-w0", branch: "another" }]])
    assert.equal(await leadOf("low", lang, false, o), done[lang], `${how}, ${lang}`);
});

test("a round not approved yet asks for an approval of the PR only at a level where the developer gives it", async () => {
  const ask = { en: "Once the independent review passes, the hub explains this page and asks you to approve opening the PR.", ko: "독립 리뷰를 통과하면 허브가 이 문서로 설명하고 PR 생성 승인을 요청합니다." };
  const opens = { en: "After independent review passes, the hub proceeds with PR creation. No approval is needed at this step.", ko: "독립 리뷰를 통과하면 허브가 PR 생성을 진행합니다. 이 단계에서는 별도 승인이 필요하지 않습니다." };
  const isOpen = { en: "After independent review passes, the hub approves this round itself. No approval is needed at this step.", ko: "독립 리뷰를 통과하면 허브가 이 회차를 직접 승인합니다. 이 단계에서는 별도 승인이 필요하지 않습니다." };
  const merged = { en: "Merged.", ko: "병합됨." }, PR = '<a href="https://example.com/pull/7" target="_blank" rel="noopener">PR #7</a>';
  // A PR that is open before the round is approved: one the worker pushed early, or of a hub that an older version left (walkthrough.md, "An open PR without an approved walkthrough").
  // It names no round: after a change the developer asked for, the hub asks about the round after this page's.
  const askOpen = { en: `Once the independent review passes, the hub explains the walkthrough and asks for your approval. ${PR} is already open and is not merged before you approve.`, ko: `독립 리뷰를 통과하면 허브가 워크스루로 설명하고 승인을 요청합니다. 이미 열려 있는 ${PR}도 승인 전에는 병합하지 않습니다.` };
  // An item at todo with a PR is one the developer parked or dropped (cleanup.md): its review and its approval wait too. Without one, the round goes no further, and nothing is promised of it.
  const onHold = { en: `This item is on hold. ${PR} stays as it is until the item goes on.`, ko: `보류 중인 항목입니다. ${PR}도 항목을 다시 시작할 때까지 그대로 둡니다.` };
  const chip = { own: { en: "PR opens once approved", ko: "PR은 승인 후 생성" }, hub: { en: "PR opens once the review passes", ko: "PR은 리뷰 통과 후 생성" } };
  const wrong = [];
  for (const lang of ["en", "ko"]) for (const level of ["high", "medium", "low", "very-low", undefined]) for (const status of ["todo", "ready", "active", "review", "walk", "blocked", "pr", "merged"]) for (const pr of status === "pr" || status === "merged" ? [7] : [undefined, 7]) {
    const hub = level === "high" || level === "medium", html = await render(walk(), { diff: DIFF, state: stateAt(level, lang, { status, pr, prUrl: pr && "https://example.com/pull/7" }) });
    const says = saysOf(html).trim(), at = `${level}, ${lang}, ${status}, ${pr ? "PR open" : "no PR"}`;
    const want = status === "merged" ? `${PR} ${merged[lang]}` : status === "todo" ? (pr ? onHold : STOPPED)[lang] : hub ? pr ? `${isOpen[lang]} ${PR}` : opens[lang] : pr ? askOpen[lang] : ask[lang];
    // At the levels where the developer approves, an item that waits for them asks them by name.
    if (!hub && status === "walk") assert.ok(says.startsWith("<b>Dev</b>") && says.includes(pr ? { en: "is not merged before you approve", ko: "승인 전에는 병합하지 않습니다" }[lang] : { en: "The PR is not created before you approve.", ko: "승인 전에는 PR이 만들어지지 않습니다." }[lang]), `${at}: ${says}`);
    else if (says !== want) wrong.push(`${at}: ${says}`);
    const none = html.match(/<span class="pr none">.*?<\/svg>(.*?)<\/span>/)?.[1], label = pr || status === "todo" ? undefined : chip[hub ? "hub" : "own"][lang];
    if (none !== label) wrong.push(`${at}: ${none}`);
  }
  assert.deepEqual(wrong, []);
});

// What the page says in place of the lines of a file: `diff` is the file's entry in the diff file, undefined where there is no diff file.
async function noLines(entry, { lang = "en", pr, old } = {}) {
  const p = await open(walk(d => { if (old) delete d.map; }), { diff: entry && { ...DIFF, files: [{ path: "app.js", ...entry }] }, state: stateAt("low", lang, { pr }) });
  p.click({ f: "app.js" });
  return p.code().match(/data-file="app\.js"[\s\S]*?<p class="nodiff">([^<]*)<\/p>/)[1];
}
test("an empty file that was added or deleted is shown as that, and a note the page does not know as a change of the mode", async () => {
  const mode = { en: "The content is the same; only the file mode changed.", ko: "내용은 그대로이고 파일 속성만 바뀌었습니다." };
  for (const [note, says] of [["added", { en: "An empty file was added.", ko: "빈 파일이 추가되었습니다." }], ["deleted", { en: "An empty file was deleted.", ko: "빈 파일이 삭제되었습니다." }],
    ["mode", mode], ["constructor", mode], [undefined, mode], ["binary", { en: "This is not a text file, so its content cannot be shown.", ko: "글자가 아닌 파일이라 내용을 보여 줄 수 없습니다." }]])
    for (const lang of ["en", "ko"]) assert.equal(await noLines({ note }, { lang }), says[lang], `${note}, ${lang}`);
});

// A round whose files change from what `was` puts in the worktree to what `is` puts there, open on the page with walkcheck's own diff file.
async function roundOf(t, was, is, files, lang = "en") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vera-walk-")), wt = path.join(root, "wt"), walks = path.join(root, "hub", "walkthroughs"), file = path.join(walks, "S9-w1.js");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(wt); fs.mkdirSync(walks, { recursive: true });
  fs.writeFileSync(path.join(root, "hub", "state.js"), 'window.HUB_STATE = { lanes: [{ items: [{ id: "S9" }] }] };\n');
  git(wt, "init", "-q", "-b", "main");
  const put = all => { for (const [f, v] of Object.entries(all)) { const at = path.join(wt, f); fs.rmSync(at, { force: true }); if (v === null) continue; if (v.target) fs.symlinkSync(v.target, at); else fs.writeFileSync(at, v); } git(wt, "add", "."); };
  put(was); git(wt, "commit", "-qm", "base"); git(wt, "branch", "base");
  put(is); git(wt, "commit", "-qm", "change");
  const data = { ...good(), head: git(wt, "rev-parse", "--short", "HEAD").trim(), kind: "docs", map: {}, flow: [], guide: [], files };
  fs.writeFileSync(file, "window.HUB_WALK = " + JSON.stringify(data) + ";\n");
  const r = spawnSync(process.execPath, [path.join(HUB, "templates", "walkcheck.cjs"), file, wt, "base"], { env, encoding: "utf8" });
  assert.equal(r.stdout + r.stderr, "ok\n");
  const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(walks, "S9-w1.diff.js"), "utf8"), ctx);
  const p = await open(data, { diff: ctx.window.HUB_DIFF, state: { ...EN, lang } });
  return { root, data, item: f => { p.click({ f }); return p.code().split(`data-file="${f}"`)[1].split('<li class="fi')[0]; } };
}
// git writes such a change as two patches with one path, the file removed and the link added.
test("a file that became a link shows the lines of the link, after those of the file, and the sync takes a request on them", async t => {
  const link = { target: "target" }, { root, data, item: itemOf } = await roundOf(t, { empty: "", full: "old\n" }, { empty: link, full: link }, [{ path: "empty", added: 1, removed: 0, role: "r" }, { path: "full", added: 1, removed: 1, role: "r" }]);
  const source = read("templates/sync.cjs").match(/\nfunction shownLine\(id, d, file, line\) \{\n[\s\S]*?\n\}\n/)[0];
  const shownLine = new Function("fs", "path", "HUB", "arr", source + "; return shownLine;")(fs, path, path.join(root, "hub"), x => Array.isArray(x) ? x : []);
  for (const [f, before] of [["empty", ["The file before this change was empty."]], ["full", ["old"]]]) {
    const item = itemOf(f);
    assert.equal(item.split('class="nodiff"').length - 1, f === "empty" ? 1 : 0, f); // the empty file has no line to show: one sentence says that it was there
    const at = [...before, "target"].map(x => item.indexOf(x));
    assert.ok(at.every((x, k) => x > 0 && (!k || x > at[k - 1])), `${f}: ${item}`);
    assert.equal(shownLine("S9-w1", data, f, 1), "target", f);
  }
});

test("a binary file that became a link, or a link that became one, is named beside the link's line, on its side of it", async t => {
  const link = { target: "target" }, bin = Buffer.from([0, 1, 2]);
  const was = { en: "The file before this change is not a text file, so its content cannot be shown.", ko: "바뀌기 전 파일은 글자가 아닌 파일이라 내용을 보여 줄 수 없습니다." };
  const now = { en: "The file after this change is not a text file, so its content cannot be shown.", ko: "바뀐 뒤 파일은 글자가 아닌 파일이라 내용을 보여 줄 수 없습니다." };
  const files = [{ path: "from", added: 0, removed: 0, role: "r" }, { path: "text", added: 1, removed: 1, role: "r" }, { path: "to", added: 0, removed: 0, role: "r" }];
  for (const lang of ["en", "ko"]) {
    const { item } = await roundOf(t, { from: bin, text: link, to: link }, { from: link, text: "new\n", to: bin }, files, lang);
    for (const [f, parts] of [["from", [was[lang], "target"]], ["text", ["target", "new"]], ["to", ["target", now[lang]]]]) {
      const html = item(f), at = parts.map(x => html.indexOf(x));
      assert.ok(at[0] > 0 && at[1] > at[0], `${f}, ${lang}: ${html}`);
      assert.equal(html.split('class="nodiff"').length - 1, f === "text" ? 0 : 1, `${f}, ${lang}`);
    }
  }
});

// Without the sentence such a change is drawn as a link that was added, or one that was deleted: the link's one line, and nothing of the file.
test("an empty file that became a link, or a link that became one, is named beside the link's line, on its side of it", async t => {
  const link = { target: "target" };
  const was = { en: "The file before this change was empty.", ko: "바뀌기 전 파일은 빈 파일이었습니다." }, now = { en: "The file after this change is empty.", ko: "바뀐 뒤 파일은 빈 파일입니다." };
  const files = [{ path: "from", added: 1, removed: 0, role: "r" }, { path: "new", added: 1, removed: 0, role: "r" }, { path: "to", added: 0, removed: 1, role: "r" }];
  for (const lang of ["en", "ko"]) {
    const { item } = await roundOf(t, { from: "", to: link, keep: "x\n" }, { from: link, new: link, to: "", keep: "x\n" }, files, lang);
    for (const [f, parts] of [["from", [was[lang], "target"]], ["to", ["target", now[lang]]]]) {
      const html = item(f), at = parts.map(x => html.indexOf(x));
      assert.ok(at[0] > 0 && at[1] > at[0], `${f}, ${lang}: ${html}`);
      assert.equal(html.split('class="nodiff"').length - 1, 1, `${f}, ${lang}`);
    }
    assert.doesNotMatch(item("new"), /class="nodiff"/, `a link that was added, ${lang}`);
  }
});

// Its lines alone are those of a file that was deleted, or of one that was added.
test("a file that was emptied says that it is empty now, and one that was empty that it was, on that side of its lines", async t => {
  const was = { en: "The file before this change was empty.", ko: "바뀌기 전 파일은 빈 파일이었습니다." }, now = { en: "The file after this change is empty.", ko: "바뀐 뒤 파일은 빈 파일입니다." };
  const files = [{ path: "emptied", added: 0, removed: 1, role: "r" }, { path: "filled", added: 1, removed: 0, role: "r" }, { path: "gone", added: 0, removed: 1, role: "r" }, { path: "new", added: 1, removed: 0, role: "r" }];
  for (const lang of ["en", "ko"]) {
    const { item } = await roundOf(t, { emptied: "line\n", filled: "", gone: "line\n", keep: "x\n" }, { emptied: "", filled: "line\n", gone: null, new: "line\n", keep: "x\n" }, files, lang);
    for (const [f, parts] of [["emptied", ["line", now[lang]]], ["filled", [was[lang], "line"]]]) {
      const html = item(f), at = parts.map(x => html.indexOf(x));
      assert.ok(at[0] > 0 && at[1] > at[0], `${f}, ${lang}: ${html}`);
      assert.equal(html.split('class="nodiff"').length - 1, 1, `${f}, ${lang}`);
    }
    for (const f of ["gone", "new"]) assert.doesNotMatch(item(f), /class="nodiff"/, `${f}, ${lang}`);
  }
});

test("the note of a file left out, or of a round without a diff, names the PR page only when there is a PR", async () => {
  const at = { en: " See it on the PR page.", ko: " PR 화면에서 보세요." };
  for (const [entry, old, says] of [[{ omitted: 900 }, false, { en: "The diff has 900 lines, so it is left out here.", ko: "변경이 900줄이라 여기서는 생략합니다." }],
    [undefined, true, { en: "This round uses an older format and has no diff.", ko: "이전 형식의 회차라 변경 내용이 없습니다." }]])
    for (const lang of ["en", "ko"]) {
      assert.equal(await noLines(entry, { lang, old }), says[lang], `no PR, ${lang}`);
      assert.equal(await noLines(entry, { lang, old, pr: 7 }), says[lang] + at[lang], `PR 7, ${lang}`);
    }
});

test("the colour library is the one the page loads, runs by itself, and ships with its licence", async () => {
  const lib = read("templates/highlight.min.js"), ctx = {};
  assert.ok(page.includes('<script src="highlight.min.js"></script>'));
  vm.createContext(ctx); vm.runInContext(lib, ctx);
  assert.match(vm.runInContext('hljs.highlight("const a = 1", { language: "javascript" }).value', ctx), /<span class="hljs-keyword">const<\/span>/);
  assert.match(read("licenses/highlight.js.txt"), /BSD 3-Clause License[\s\S]*Ivan Sagalaev/);
});

// ---- the copy lists of the channel under test; template-copies.test.cjs says more of Stable's
test("every place that copies the templates copies all of them", () => {
  const names = fs.readdirSync(path.join(HUB, "templates")).filter(n => !n.startsWith(".") && n !== "state.js").sort(), found = [];
  for (const file of ["SKILL.md", "references/start.md", "references/upgrade.md"]) for (const m of read(file).matchAll(/(?:^\| |[Cc]opy )((?:`[^`]+`(?:, and |, | and )?){3,})(?: from (?:this skill's )?`templates\/`| \| copied from this skill's `templates\/`)/gm)) {
    found.push(file);
    assert.deepEqual([...m[1].matchAll(/`([^`]+)`/g)].map(x => x[1]).filter(n => n !== "state.js").sort(), names, file);
  }
  assert.deepEqual(found, ["SKILL.md", "SKILL.md", "references/start.md", "references/upgrade.md"]);
});
