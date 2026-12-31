"use strict";
// Keeps true: findings.cjs writes down what became of each non-blocking finding of an item, for the final report. It says "left" only of a
// finding near which nothing changed since its round, with the line it stands on now, "fixed" only where the hub said so, and lists
// everything else for the hub to look at; what the hub said stays; and it writes one file.
require("./git-env.cjs");
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { gitLab, GIT_SETTINGS } = require("./helpers.cjs");

const HUB = path.join(__dirname, "..", "skills", "hub"), SCRIPT = path.join(HUB, "scripts", "findings.cjs");
const TWENTY = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
const text = lines => lines.join("\n") + "\n";
const without = (lines, from, n, ...put) => [...lines.slice(0, from - 1), ...put, ...lines.slice(from - 1 + n)];

// An item N1 whose rounds the test adds: round(findings) saves the verdict for the head the worktree stands at, and writes the round into
// the walkthrough as the hub does. change(files) commits.
function item(t) {
  const lab = gitLab(t), reviews = path.join(lab.hub, "reviews"), walks = path.join(lab.hub, "walkthroughs"), review = [];
  for (const d of [reviews, walks]) fs.mkdirSync(d);
  const head = () => lab.sh("git rev-parse HEAD").out.trim();
  const change = files => { lab.write(files); assert.strictEqual(lab.sh("git add -A && git commit -qm change").code, 0); };
  const saveWalk = (rounds = review, k = 1) => fs.writeFileSync(path.join(walks, `N1-w${k}.js`), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: k, review: rounds }, null, 1)};\n`);
  const round = (...lines) => {
    const n = review.length + 1, found = lines.map(l => /^\[(blocking|non-blocking)[^\]]*\] (.+?):(\d+)/.exec(l));
    fs.writeFileSync(path.join(reviews, `N1-r${n}.md`), [`VERDICT: ${found.some(m => m[1] === "blocking") ? "CHANGES" : "PASS"}`, ...lines].join("\n") + "\n");
    // The hub writes the page's sentences in the developer's language: they are not the verdict's words.
    review.push({ round: n, verdict: "PASS", head: head(), findings: found.map(m => ({ level: m[1], file: m[2], line: Number(m[3]), what: "다른 언어로 쓴 문장", fix: "" })) });
    saveWalk();
    return n;
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, HOME: lab.root, GIT_CONFIG_GLOBAL: path.join(lab.root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" } });
    assert.strictEqual(r.stderr, "");
    return { status: r.status, out: r.stdout.trimEnd(), lines: r.stdout.trimEnd().split("\n") };
  };
  const note = () => run("note", lab.hub, "N1", "--worktree", lab.wt), set = (...args) => run("set", lab.hub, "N1", ...args);
  const record = () => JSON.parse(fs.readFileSync(path.join(reviews, "N1.findings.json"), "utf8"));
  const of = id => record().findings.find(f => f.id === id);
  return { ...lab, reviews, walks, review, head, change, saveWalk, round, run, note, set, record, of };
}
const finding = (line, what = "the name says nothing", { file = "src/a.js", kind = "structure" } = {}) => `[non-blocking:${kind}] ${file}:${line} — ${what} — the next reader has to trace it — call it \`pending\``;
const BLOCKING = "[blocking] src/a.js:1 — it never stops — a request hangs — stop it";

test("a finding of the round that passed is left where it stands, with its kind and the reviewer's words", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(finding("12"), finding("14-16", "two of one kind", { kind: "tests" }), "[non-blocking] src/a.js:3 — no kind — remove it");
  assert.strictEqual(it.note().out, "ok: 3 non-blocking findings: 3 left, 0 fixed, 0 the same as another, 0 to look at");
  assert.deepStrictEqual(it.of("r1.1"), { id: "r1.1", round: 1, kind: "structure", file: "src/a.js", line: 12, to: 12, what: "the name says nothing", why: "the next reader has to trace it",
    suggests: "call it `pending`", outcome: "left", by: "script", now: { line: 12, to: 12 }, how: "" });
  assert.deepStrictEqual([it.of("r1.2").kind, it.of("r1.2").now, it.of("r1.3").kind, it.of("r1.3").why], ["tests", { line: 14, to: 16 }, "", ""]);
  assert.deepStrictEqual([it.record().item, it.record().head, it.record().rounds, it.record().unread], ["N1", it.head(), 1, []]);
});

test("a finding of an earlier round stays left while nothing near it changed, on the line it has now", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY), "src/b.js": text(TWENTY) });
  it.round(BLOCKING, finding("12"), finding("12", "in a file nobody touched", { file: "src/b.js" }));
  // Two lines more above it, one line less, and a change below it, all of them farther than three lines away.
  it.change({ "src/a.js": text([...without(without(TWENTY, 5, 1), 1, 0, "new 1", "new 2"), "a last line"]) });
  it.round(finding("20", "another place"));
  assert.strictEqual(it.note().lines[0], "ok: 3 non-blocking findings: 3 left, 0 fixed, 0 the same as another, 0 to look at");
  assert.deepStrictEqual([it.of("r1.1").now, it.of("r1.2").now], [{ line: 13, to: 13 }, { line: 12, to: 12 }]);
  assert.strictEqual(text(fs.readFileSync(path.join(it.wt, "src/a.js"), "utf8").split("\n")).split("\n")[12], "line 12", "the line named now is the one the reviewer read");
});

test("a finding near which the code changed is the hub's to look at, never left or fixed by the script", t => {
  // One file for each way, all changed between the same two rounds.
  const ways = { "its-line": without(TWENTY, 12, 1, "changed"), "taken-out": without(TWENTY, 12, 1), "put-before": without(TWENTY, 12, 0, "if (x) return;"), "put-after": without(TWENTY, 13, 0, "new"),
    "third-above": without(TWENTY, 9, 1, "changed"), "third-below": without(TWENTY, 15, 1, "changed"), "fourth-each-side": without(without(TWENTY, 16, 1, "changed"), 8, 1, "changed") };
  const it = item(t), names = Object.keys(ways), files = make => Object.fromEntries(names.map(n => [`${n}.js`, text(make(n))]));
  it.change(files(() => TWENTY));
  it.round(BLOCKING, ...names.map(n => finding("12", "x".repeat(70), { file: `${n}.js` })));
  it.change(files(n => ways[n]));
  it.round();
  assert.deepStrictEqual(it.note().lines, ["ok: 7 non-blocking findings: 1 left, 0 fixed, 0 the same as another, 6 to look at",
    ...names.slice(0, 6).map((n, i) => `look: r1.${i + 1} ${n}.js:12 — ${"x".repeat(60)}… (the code there changed since round 1)`)]);
  assert.deepStrictEqual([it.of("r1.1").outcome, it.of("r1.1").now, it.of("r1.7").outcome, it.of("r1.7").now], ["look", null, "left", { line: 12, to: 12 }]);
});

test("a `fix` in the walkthrough says that the hub had it handled, whatever the language of its words", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(finding("12", "the first of two on one line"), finding("12", "the second"), finding("18"));
  it.review[0].findings[1].fix = "이름을 바꿨습니다 (04528bf).";
  it.saveWalk();
  assert.strictEqual(it.note().out, "ok: 3 non-blocking findings: 2 left, 1 fixed, 0 the same as another, 0 to look at");
  assert.deepStrictEqual([it.of("r1.1").outcome, it.of("r1.2").outcome, it.of("r1.2").how, it.of("r1.2").by], ["left", "fixed", "이름을 바꿨습니다 (04528bf).", "hub"]);
  // A later walkthrough round is the one that counts, and a round only an earlier file holds is still found.
  it.review[0].findings[2].fix = "done";
  it.saveWalk(it.review, 2);
  assert.match(it.note().out, /1 left, 2 fixed/);
  it.saveWalk([], 10);
  assert.match(it.note().out, /1 left, 2 fixed/);
  // Also of a finding the hub first called the same as another: what was done to it is the newer word.
  it.set("r1.1", "same", "r1.2");
  it.review[0].findings[0].fix = "done as well";
  it.saveWalk(it.review, 11);
  assert.match(it.note().out, /0 left, 3 fixed, 0 the same/);
  assert.deepStrictEqual([it.of("r1.1").how, it.of("r1.1").of], ["done as well", undefined]);
});

test("what git cannot show is the hub's to look at, with the reason", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY), "src/gone.js": text(TWENTY) });
  it.round(BLOCKING, finding("4", "in a file that goes", { file: "src/gone.js" }), finding("7", "a sentence of the page", { file: path.join(it.hub, "walkthroughs", "N1-w1.js") }), finding("12", "by its full path", { file: path.join(it.wt, "src/a.js") }), finding("1", "of a file that came later", { file: "src/new.js" }), finding("1", "of a file no commit holds", { file: "src/never.js" }));
  it.sh("git rm -q src/gone.js && echo new > src/new.js && git add -A && git commit -qm gone");
  it.round("[non-blocking] src/a.js:20 — far away — leave it");
  const r = it.note();
  assert.match(r.lines[0], /^ok: 6 non-blocking findings: 2 left, 0 fixed, 0 the same as another, 4 to look at$/, "a file named by its full path in the worktree is a file of the repository");
  assert.match(r.lines[1], /^look: r1\.1 src\/gone\.js:4 — .* \(its file is gone\)$/);
  assert.match(r.lines[2], /^look: r1\.2 .*N1-w1\.js:7 — .* \(it names no file of the repository\)$/);
  assert.match(r.lines[3], /^look: r1\.4 src\/new\.js:1 — .* \(it names no file of the repository\)$/);
  assert.match(r.lines[4], /^look: r1\.5 src\/never\.js:1 — .* \(it names no file of the repository\)$/);
  it.review[0].head = "f".repeat(40);
  it.saveWalk();
  assert.match(it.note().out, /look: r1\.3 .* \(git has no commit f{40} any more\)/);
  delete it.review[0].head;
  it.saveWalk();
  assert.match(it.note().out, /look: r1\.3 .* \(the walkthrough does not say which head round 1 read\)/);
  // A file git takes for a binary one, which it would only say differs, is compared by its lines all the same.
  const data = ["\0", ...TWENTY.slice(1)];
  it.change({ "data.txt": text(data) });
  it.round(BLOCKING, finding("12", "in data", { file: "data.txt" }));
  it.change({ "data.txt": text(without(data, 12, 1, "changed")) });
  assert.match(it.note().out, /look: r3\.1 data\.txt:12 — in data \(the code there changed since round 3\)/);
  // Of the round that passed there is nothing to compare, also of a document no commit holds.
  it.round(finding("7", "a sentence of the page", { file: path.join(it.hub, "walkthroughs", "N1-w1.js") }));
  it.note();
  assert.strictEqual(it.of("r4.1").outcome, "left");
});

test("a later round that names the same place is the hub's to judge, and `same` keeps one of the two", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(BLOCKING, finding("12"), finding("18"));
  it.change({ "src/a.js": text(without(TWENTY, 1, 0, "new 1", "new 2")) });
  it.round(BLOCKING, finding("15", "said again in other words"));
  it.round(finding("14", "and once more"));
  const r = it.note();
  assert.deepStrictEqual(r.lines.slice(1), ["look: r1.1 src/a.js:12 — the name says nothing (r2.1 names the same place)", "look: r2.1 src/a.js:15 — said again in other words (r3.1 names the same place)"],
    "not r1.2: its line 18 stands on 20 now, five lines away");
  it.set("r2.1", "same", "r3.1");
  assert.match(it.note().out, /1 to look at\nlook: r1\.1 .* \(r3\.1 names the same place\)$/, "it names one that `same` takes");
  it.set("r2.1", "left", "15");
  assert.strictEqual(it.set("r1.1", "same", "r2.1").out, "ok: r1.1 same; 0 to look at");
  assert.strictEqual(it.set("r2.1", "same", "r3.1").out, "ok: r2.1 same; 0 to look at");
  assert.deepStrictEqual([it.of("r1.1").of, it.of("r2.1").of], ["r3.1", "r3.1"], "what stood for another hands its place on");
  assert.strictEqual(it.note().out, "ok: 4 non-blocking findings: 2 left, 0 fixed, 2 the same as another, 0 to look at", "and it stays so");
  // Two things on one line are two follow-ups.
  assert.strictEqual(it.set("r1.1", "left", "14").status, 0);
  assert.strictEqual(it.note().out, "ok: 4 non-blocking findings: 3 left, 0 fixed, 1 the same as another, 0 to look at", "the hub saw those rounds when it said left");
  it.round(finding("14", "a fourth reader"));
  assert.match(it.note().out, /look: r1\.1 .* \(r4\.1 names the same place\)/, "a round it did not see asks again");
});

test("what the hub said stays, and its `left` is looked at again only once the lines change again", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(BLOCKING, finding("6"), finding("15"));
  it.change({ "src/a.js": text(without(without(TWENTY, 15, 1, "changed"), 6, 1, "changed")) });
  it.round("[non-blocking] src/a.js:20 — far away — leave it");
  assert.match(it.note().lines[0], /1 left, 0 fixed, 0 the same as another, 2 to look at$/);
  assert.strictEqual(it.set("r1.1", "fixed", "The name says it now.").out, "ok: r1.1 fixed; 1 to look at");
  assert.strictEqual(it.set("r1.2", "left", "16").out, "ok: r1.2 left; 0 to look at");
  const before = fs.readFileSync(path.join(it.reviews, "N1.findings.json"), "utf8");
  assert.strictEqual(it.note().out, "ok: 3 non-blocking findings: 2 left, 1 fixed, 0 the same as another, 0 to look at");
  assert.strictEqual(it.note().status, 0);
  assert.deepStrictEqual(JSON.parse(before).findings.map(f => [f.id, f.outcome, f.how]), it.record().findings.map(f => [f.id, f.outcome, f.how]));
  // A line above moves it, a line beside it asks again; the one that is fixed is not asked about any more.
  const now = fs.readFileSync(path.join(it.wt, "src/a.js"), "utf8").split("\n").slice(0, -1);
  it.change({ "src/a.js": text(["top", ...now]) });
  assert.match(it.note().lines[0], /2 left, 1 fixed/);
  assert.deepStrictEqual([it.of("r1.2").now, it.of("r1.2").by], [{ line: 17, to: 17 }, "hub"]);
  it.note();
  assert.deepStrictEqual(it.of("r1.2").now, { line: 17, to: 17 }, "and once only");
  it.change({ "src/a.js": text(without(["top", ...now], 17, 1, "changed again")).replace("changed\n", "changed too\n") });
  const again = it.note();
  assert.match(again.out, /1 fixed, 0 the same as another, 1 to look at\nlook: r1\.2 /);
  assert.strictEqual(it.of("r1.1").how, "The name says it now.");
});

test("a round whose verdict is not in the form is named, and the others are recorded", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(finding("12"));
  fs.writeFileSync(path.join(it.reviews, "N1-r2.md"), "It looks fine to me.\n");
  // Files of other items and other kinds are none of its rounds.
  for (const name of ["N1-r3.refused", "N11-r1.md", "N1-r1-r1.md", "N1-r0.md"]) fs.writeFileSync(path.join(it.reviews, name), "VERDICT: PASS\n" + finding("1") + "\n");
  assert.deepStrictEqual(it.note().lines, ["ok: 1 non-blocking finding: 1 left, 0 fixed, 0 the same as another, 0 to look at", "unread: round 2: N1-r2.md is not in the verdict form"]);
  assert.deepStrictEqual(it.record().unread, [{ round: 2, why: "N1-r2.md is not in the verdict form" }]);
});

test("a review with nothing for later leaves a record that says so", t => {
  const it = item(t);
  it.round();
  assert.strictEqual(it.note().out, "ok: 0 non-blocking findings: 0 left, 0 fixed, 0 the same as another, 0 to look at");
  assert.deepStrictEqual(it.record().findings, []);
});

test("it writes its record and nothing else: the verdicts, the walkthrough and the worktree stay as they are", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(finding("12"));
  const all = dir => fs.readdirSync(dir, { recursive: true }).map(String).filter(f => fs.statSync(path.join(dir, f)).isFile()).sort().map(f => [f, fs.readFileSync(path.join(dir, f), "utf8")]);
  const hub = all(it.hub), wt = it.tree();
  it.note(); it.set("r1.1", "fixed", "done");
  assert.deepStrictEqual(all(it.hub).filter(([f]) => f !== path.join("reviews", "N1.findings.json")), hub);
  assert.strictEqual(it.tree(), wt);
  assert.strictEqual(it.sh("git status --porcelain").out, "");
});

test("no setting of the developer's git changes what it reads", t => {
  const it = item(t);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(BLOCKING, finding("12"), finding("4"));
  it.change({ "src/a.js": text(without(TWENTY, 12, 1, "line  12")) });
  it.round("[non-blocking] src/a.js:20 — far away — leave it");
  const plain = it.note().out;
  assert.match(plain, /2 left, 0 fixed, 0 the same as another, 1 to look at/);
  for (const name of Object.keys(GIT_SETTINGS)) { it.use(name); assert.strictEqual(it.note().out, plain, name); }
  t.after(() => delete process.env.GIT_DIFF_OPTS);
  process.env.GIT_DIFF_OPTS = "-u9";
  assert.strictEqual(it.note().out, plain, "GIT_DIFF_OPTS");
});

test("it refuses, with the reason, and leaves the record as it was", t => {
  const it = item(t);
  const no = (r, why) => { assert.deepStrictEqual([r.status, r.lines.length], [2, 1], r.out); assert.match(r.out, why); };
  no(it.note(), /^cannot record: .*reviews holds no verdict of N1$/);
  no(it.set("r1.1", "left", "3"), /does not exist; run note first$/);
  it.change({ "src/a.js": text(TWENTY) });
  it.round(finding("12"), finding("3"));
  no(it.run("note", it.hub, "N1", "--worktree", it.root), /is not a worktree with a commit$/);
  no(it.run("note", path.join(it.root, "nothing"), "N1", "--worktree", it.wt), /holds no reviews folder$/);
  it.note();
  const file = path.join(it.reviews, "N1.findings.json"), before = fs.readFileSync(file, "utf8");
  no(it.set("r9.1", "left", "3"), /N1 has no finding r9\.1$/);
  no(it.set("r1.1", "left", "here"), /left needs the line/);
  no(it.set("r1.1", "fixed", " "), /fixed needs one line/);
  no(it.set("r1.1", "fixed", "one\ntwo"), /fixed needs one line/);
  no(it.set("r1.1", "same", "r1.1"), /cannot stand for itself$/);
  no(it.set("r1.1", "same", "r7.7"), /N1 has no finding r7\.7$/);
  for (const args of [[], ["note"], ["note", it.hub, "N1"], ["note", it.hub, "../N1", "--worktree", it.wt], ["set", it.hub, "N1", "r1.1", "gone", "x"], ["set", it.hub, "N1", "r1.1", "left"]]) no(it.run(...args), /^cannot record: usage:/);
  assert.strictEqual(fs.readFileSync(file, "utf8"), before);
  it.set("r1.1", "same", "r1.2");
  no(it.set("r1.2", "same", "r1.1"), /r1\.1 is the same as r1\.2: name that one$/);
  fs.writeFileSync(file, "{}");
  no(it.note(), /is not a record of this script/);
  assert.strictEqual(fs.readFileSync(file, "utf8"), "{}");
});

test("the hub runs it at every PASS, and answers what it is asked to look at", () => {
  const rules = fs.readFileSync(path.join(HUB, "references", "review.md"), "utf8"), after = rules.slice(rules.indexOf("\n## After the verdict"));
  const pass = after.slice(after.indexOf("\n3. **PASS**"), after.indexOf("\n4. **CHANGES**"));
  for (const said of ["at every PASS, while the worktree stands at the head that passed: `node <this skill's folder>/scripts/findings.cjs note <hub> <id> --worktree <path>`",
    "`node <this skill's folder>/scripts/findings.cjs set <hub> <id> <finding>`", "`left <line>`", "`fixed \"<what was done>\"`", "`same <finding>`", "Say `fixed` only of what you read in the code",
    "A `cannot record:` line goes into `log`, and the item goes on"]) assert.ok(pass.includes(said), said);
});
