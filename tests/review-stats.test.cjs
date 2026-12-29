"use strict";
// tools/review-stats.cjs: it counts the review rounds of hub folders from the verdicts saved under reviews/, in the form
// skills/hub/references/reviewer.md gives a reviewer, and leaves out an item it cannot count whole. With --repo it asks
// git in the repo's clone what moved the head before each later round, and how far the item's own patch moved.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "review-stats.cjs");
const verdictScript = path.join(root, "skills", "hub", "scripts", "verdict.cjs");
const { parse, readHub, count, patchLines, differing } = require(script);

const PASS = "VERDICT: PASS\n";
const NOTE = "[non-blocking] src/a.js:3 — the name hides the weekday check — a reader misses it — rename it\n";
const CODE = "[blocking] src/a.js:42 — night hours are compared in UTC — a user in Seoul is notified at 4 am — compare in the user's zone\n";
const PAGE = "[blocking] (hub)/walkthroughs/N1-w1.js:12-14 — the flow says the job retries — it does not — say that it gives up\n";
const changes = (...findings) => `VERDICT: CHANGES\n${findings.join("")}`;

function temp(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `review-stats-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Fills dir/reviews/ with <id>-r<n>.md for each [id, n, text], one minute apart in that order.
function hub(dir, verdicts) {
  fs.mkdirSync(path.join(dir, "reviews"), { recursive: true });
  verdicts.forEach(([id, n, text], i) => {
    const file = path.join(dir, "reviews", `${id}-r${n}.md`);
    fs.writeFileSync(file, text);
    const at = new Date(Date.UTC(2026, 11, 1, 0, i));
    fs.utimesSync(file, at, at);
  });
  return dir;
}

// Ignore the machine's git config (signing, hooks, default branch) so the run is the same locally and on CI.
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env });

// Checks out `branch`, made at `from` when it is new, writes the files, commits them, and returns the commit.
// The branch of a repo with no commit yet is the one `git init -b` named, and there is nothing to check out.
function commit(repo, branch, from, files, date) {
  if (from) git(repo, "checkout", "-q", "-b", branch, from);
  else if (spawnSync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { env }).status === 0) git(repo, "checkout", "-q", branch);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), text);
  }
  git(repo, "add", "-A");
  execFileSync("git", ["commit", "-q", "-m", `${branch}: ${Object.keys(files).join(", ")}`], { cwd: repo, env: date ? { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : env });
  return git(repo, "rev-parse", "HEAD");
}

// Records a saved verdict's round and head in walkthroughs/<id>-w<w>.js, as the hub does: with verdict.cjs record.
// `at` is the head and the base the walkthrough file itself names, when the item wrote it at that head.
function record(dir, id, n, head, w = 1, at = {}) {
  const file = path.join(dir, "walkthroughs", `${id}-w${w}.js`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, `window.HUB_WALK = ${JSON.stringify({ item: id, base: "main", ...at }, null, 1)};\n`);
  const r = spawnSync(process.execPath, [verdictScript, "record", path.join(dir, "reviews", `${id}-r${n}.md`), file, "--round", String(n), "--head", head], { encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
}

test("it reads the form reviewer.md gives, and nothing else", () => {
  const example = /```text\n(VERDICT: [\s\S]*?)```/.exec(fs.readFileSync(path.join(root, "skills", "hub", "references", "reviewer.md"), "utf8"));
  assert.ok(example, "reviewer.md shows an example answer");
  assert.deepStrictEqual(parse(example[1]), { verdict: "CHANGES", code: 1, page: 0, nonBlocking: 1 });
  assert.match(example[1], /^\[non-blocking:structure\] /m, "the example names a kind in its tag, and the finding counts with it");
  assert.deepStrictEqual(parse(PASS + NOTE.replace("[non-blocking] ", "[non-blocking:late] ") + NOTE), { verdict: "PASS", code: 0, page: 0, nonBlocking: 2 }, "a tag with a kind and one without count alike");
  assert.deepStrictEqual(parse(`\uFEFF${PASS}\r\n${NOTE}`), { verdict: "PASS", code: 0, page: 0, nonBlocking: 1 }, "a BOM, CRLF and blank lines are dropped, as verdict.cjs drops them");
  assert.deepStrictEqual(parse(changes(PAGE, "[blocking] /home/me/_hub/feature/walkthroughs/N1-w2.js:7 – a wrong sentence – why – fix\n")), { verdict: "CHANGES", code: 0, page: 2, nonBlocking: 0 }, "a walkthrough file by either name the reviewer may give it");
  assert.strictEqual(parse(changes("[blocking] docs/walkthroughs/intro.md:3 — a — b — c\n")).code, 1, "a file of the repo in a folder of that name is code");
  assert.deepStrictEqual(parse(changes("[blocking] (hub)/walkthroughs/N1-w1.js — no line number — why — fix\n", "[blocking] the fix is missing\n")), { verdict: "CHANGES", code: 2, page: 0, nonBlocking: 0 },
    "a finding needs only its tag, and one with no <file>:<line> is a finding in the code");
  for (const [text, why] of [["The change looks good.\n", "no verdict line"], ["VERDICT: PASS, 0 blocking\n", "counts on the verdict line"], [`${PASS}Summary: fine\n`, "a line that is no finding"],
    [`${PASS}[blocking]\n`, "a tag with nothing after it"], [PASS + CODE, "PASS with a blocking finding"], [changes(NOTE), "CHANGES with no blocking finding"]]) assert.strictEqual(parse(text), null, why);
});

test("it counts the rounds of each item, the ones after a PASS, and the ones the page alone blocked", (t) => {
  const dir = hub(temp(t, "counts"), [
    ["A1", 1, PASS + NOTE],                    // one round
    ["B-2", 1, changes(CODE, CODE, NOTE)],     // a fix, then a PASS
    ["B-2", 2, PASS],
    ["C3", 1, changes(PAGE)],                  // the page alone, and another round followed
    ["C3", 2, changes(CODE, PAGE)],
    ["C3", 3, PASS + NOTE + NOTE],             // three rounds, and no more
    ["D4", 1, changes(PAGE)],                  // the page alone, settled with no other round
    ["E.5", 1, PASS],                          // a change after the PASS opened round 2
    ["E.5", 2, PASS],
  ]);
  fs.writeFileSync(path.join(dir, "reviews", "D4-r2.refused"), "not a saved verdict");
  fs.mkdirSync(path.join(dir, "reviews", "F6-r1.md"));
  const { items, notCounted } = readHub(dir);
  assert.deepStrictEqual(items.map((i) => [i.id, i.rounds.map((r) => r.n)]), [["A1", [1]], ["B-2", [1, 2]], ["C3", [1, 2, 3]], ["D4", [1]], ["E.5", [1, 2]]], "a folder with a verdict's name is no verdict");
  assert.deepStrictEqual(notCounted, []);
  assert.deepStrictEqual(count(items), { items: 5, rounds: 9, oneRound: 2, twoRounds: 2, threeOrMore: 1, firstPassed: 2, afterPass: 1, pageAlone: 2, pageAloneThenRound: 1,
    blockingCodeFirst: 2, laterRounds: 4, blockingCodeLater: 1, blockingPage: 3, nonBlocking: 4, minutesBetween: 1 });

  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, [dir,
    "  items 5, rounds 9, 1.80 per item (1 round: 2, 2 rounds: 2, 3 or more: 1)",
    "  round 1 passed: 2 of 5",
    "  rounds after a PASS: 1 of 9",
    "  rounds the page alone blocked: 2, then another round: 1",
    "  blocking findings in the code: 0.40 per round 1, 0.25 per later round; about the page: 3",
    "  non-blocking findings: 4, 0.80 per item",
    "  between two verdicts: a median of 1 min, by the files' times", ""].join("\n"));
});

test("the time between two verdicts is the median gap, and a gap under a minute is none", () => {
  const item = (id, ...minutes) => ({ id, rounds: minutes.map((m, i) => ({ n: i + 1, at: m * 60000, verdict: "PASS", code: 0, page: 0, nonBlocking: 0 })) });
  assert.strictEqual(count([item("A", 0, 60, 61, 66)]).minutesBetween, 5, "gaps of 60, 1 and 5 minutes");
  assert.strictEqual(count([item("A", 0, 60, 61, 66), item("B", 0, 9)]).minutesBetween, 7, "gaps of 60, 1, 5 and 9 minutes: between the two in the middle");
  assert.strictEqual(count([item("A", 5, 5, 4, 4.5), item("B", 0)]).minutesBetween, null, "equal times, an earlier time, and half a minute");
});

test("an item it cannot count whole is left out of every count and named", (t) => {
  const dir = hub(temp(t, "left-out"), [["A1", 1, PASS],
    ["OLD", 1, changes(CODE)], ["OLD", 2, "Round 2: all three findings are fixed. Approved.\n"],  // a verdict outside the form
    ["LATE", 2, PASS],                                                                        // round 1 is not saved
    ["GAP", 1, changes(CODE)], ["GAP", 3, PASS],                                              // round 2 is not saved
    ...Array.from({ length: 10 }, (_, i) => ["TEN", i + 1, i < 9 ? changes(CODE) : PASS])]);  // ten rounds, in the order of their numbers
  const { items, notCounted } = readHub(dir);
  assert.deepStrictEqual(items.map((i) => [i.id, i.rounds.length]), [["A1", 1], ["TEN", 10]]);
  assert.strictEqual(items[1].rounds[9].verdict, "PASS");
  assert.deepStrictEqual(notCounted, ["GAP", "LATE", "OLD"]);
  const r = run(dir);
  assert.match(r.stdout, /^  items 2, rounds 11, /m);
  assert.match(r.stdout, /^  round 1 passed: 1 of 2$/m);
  assert.match(r.stdout, /^  not counted, a verdict outside the form or a round missing: GAP, LATE, OLD$/m);
});

test("a hub folder with no saved verdict prints zeros and no time", (t) => {
  const dir = hub(temp(t, "empty"), []);
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, [dir, "  items 0, rounds 0, 0.00 per item (1 round: 0, 2 rounds: 0, 3 or more: 0)", "  round 1 passed: 0 of 0", "  rounds after a PASS: 0 of 0",
    "  rounds the page alone blocked: 0, then another round: 0", "  blocking findings in the code: 0.00 per round 1, 0.00 per later round; about the page: 0", "  non-blocking findings: 0, 0.00 per item", ""].join("\n"));
});

test("a folder of hub folders gives each hub folder once and all of them together, and --json the same numbers", (t) => {
  const parent = hub(temp(t, "all"), [["A1", 1, PASS], ["OLD", 1, "Approved.\n"]]);   // a hub folder that holds hub folders too
  const first = hub(path.join(parent, "first"), [["A1", 1, PASS]]);
  const second = hub(path.join(parent, "second"), [["A1", 1, changes(CODE)], ["A1", 2, PASS]]);
  fs.mkdirSync(path.join(parent, "no-hub"));
  fs.mkdirSync(path.join(parent, "reviews-is-a-file"));
  fs.writeFileSync(path.join(parent, "reviews-is-a-file", "reviews"), "");
  const r = run(parent, first, `${second}${path.sep}`);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.stdout.split("\n").filter((l) => !l.startsWith("  ") && l), [parent, first, second, "all 3 hub folders"], "a folder named again is read once");
  assert.match(r.stdout, /all 3 hub folders\n  items 3, rounds 4, 1\.33 per item/);
  assert.match(r.stdout, /^  not counted: 1 item, named above$/m);

  const j = run("--json", first, second);
  assert.strictEqual(j.status, 0, j.stderr);
  const out = JSON.parse(j.stdout);
  assert.deepStrictEqual(out.hubs.map((h) => [h.folder, h.counts.rounds, h.items.length, h.notCounted]), [[first, 1, 1, []], [second, 2, 1, []]]);
  assert.deepStrictEqual([out.all.items, out.all.rounds, out.all.firstPassed, out.notCounted], [2, 3, 1, 0]);
  assert.deepStrictEqual(Object.keys(out.hubs[1].items[0].rounds[0]).sort(), ["at", "code", "n", "nonBlocking", "page", "verdict"]);
});

test("it exits 2 with no folder, and for a folder that holds no hub folder", (t) => {
  const none = run();
  assert.deepStrictEqual([none.status, none.stdout], [2, ""]);
  assert.match(none.stderr, /^usage: node tools\/review-stats\.cjs /);
  const good = hub(temp(t, "good"), [["A1", 1, PASS]]);
  const empty = temp(t, "none");
  fs.writeFileSync(path.join(empty, "reviews"), "a file of that name");
  for (const folder of [empty, path.join(empty, "missing")]) {
    const r = run(good, folder);
    assert.deepStrictEqual([r.status, r.stdout], [2, ""], "nothing is printed when one folder is wrong");
    assert.match(r.stderr, /holds no hub folder/);
  }
});

test("the lines of a patch are its added and removed lines, and two patches differ by the lines only one of them has", () => {
  const diff = ["diff --git a/db/1.sql b/db/1.sql", "index 1..2 100644", "--- a/db/1.sql", "+++ b/db/1.sql", "@@ -1,2 +1,2 @@", "--- a comment that goes", "+++ a line of three plus signs", " kept",
    "\\ No newline at end of file", "diff --git a/logo.bin b/logo.bin", "Binary files a/logo.bin and b/logo.bin differ", "diff --git a/b.js b/b.js", "--- a/b.js", "+++ b/b.js", "@@ -3 +3 @@", "-x", "+y", ""].join("\n");
  assert.deepStrictEqual(patchLines(diff), ["--- a comment that goes", "+++ a line of three plus signs", "-x", "+y"], "a file's headers come before its first hunk, and a line of the file may look like one");
  assert.strictEqual(differing(["+a", "+a", "-b"], ["+a", "-b", "+c"]), 2, "one of the two +a, and +c");
  assert.strictEqual(differing(["+a", "-b"], ["-b", "+a"]), 0, "the order and the file do not count");
  assert.strictEqual(differing(["+a"], ["+a", "+a", "+a"]), 2, "a line one patch has once pairs with one of the other's three");
  assert.strictEqual(differing([], ["+a"]), 1);
});

test("with --repo it says what moved the head before each later round, and how far the item's own patch moved", (t) => {
  const repo = temp(t, "repo");
  git(repo, "init", "-q", "-b", "main");
  const m0 = commit(repo, "main", null, { "src/app.js": "one\ntwo\nthree\n", "docs/log.md": "1. start\n", "db/0001_init.sql": "create table a (id int);\n" });
  const R1 = commit(repo, "r1", m0, { "src/app.js": "one\nTWO\nthree\n", "docs/log.md": "1. start\n2. item R\n" });
  const C1 = commit(repo, "c1", m0, { "src/c.js": "c1\nc2\n" });
  const F1 = commit(repo, "f", m0, { "src/f.js": "f1\nf2\nf3\n" });
  const F2 = commit(repo, "f", null, { "src/f.js": "f1\nF2\nf3\n" });
  const S1 = commit(repo, "s", m0, { "src/s.js": "s\n" });
  const N1 = commit(repo, "n1", m0, { "db/0002_n.sql": "-- n\ncreate table n (id int);\n" });
  const P1 = commit(repo, "p", m0, { "src/p.js": "p1\np2\np3\np4\n" });
  const K1 = commit(repo, "k1", P1, { "src/k.js": "k1\nk2\n" });                          // on its parent's reviewed head
  const Q1 = commit(repo, "q", m0, { "src/q.js": "q1\n" });
  const Q2 = commit(repo, "q", null, { "src/q.js": "q1\nq2\n" });                         // the parent moved on, and no round reviewed this
  const J1 = commit(repo, "j1", Q2, { "src/j.js": "j1\n" });
  const KM1 = commit(repo, "km", P1, { "src/km.js": "km1\n" });                             // on the same parent: it will merge main in
  const PX1 = commit(repo, "px", m0, { "src/px.js": "px1\npx2\npx3\n" });                   // a parent whose saved verdict is in no form
  const KX1 = commit(repo, "kx1", PX1, { "src/kx.js": "kx1\n" });
  // main moves: another item's log entry and migration, and the two parents, squashed.
  const m1 = commit(repo, "main", null, { "docs/log.md": "1. start\n2. other\n", "db/0002_other.sql": "create table o (id int);\n", "src/p.js": "p1\np2\np3\np4\n", "src/q.js": "q1\nq2\n", "src/px.js": "px1\npx2\npx3\n" });
  const R2 = commit(repo, "r2", m1, { "src/app.js": "one\nTWO\nthree\n", "docs/log.md": "1. start\n2. other\n3. item R\n" });   // the conflict gave its entry another number
  const C2 = commit(repo, "c2", m1, { "src/c.js": "c1\nc2\n" });                           // a rebase with no conflict
  const N2 = commit(repo, "n2", m1, { "db/0003_n.sql": "-- n\ncreate table n (id int);\n" });  // main took the number
  const K2 = commit(repo, "k2", m1, { "src/k.js": "k1\nk2\n" });
  const J2 = commit(repo, "j2", m1, { "src/j.js": "j1\n" });
  const KX2 = commit(repo, "kx2", m1, { "src/kx.js": "kx1\n" });
  git(repo, "checkout", "-q", "km");
  git(repo, "merge", "-q", "--no-edit", "main");                                            // not the rebase the protocol asks for
  const KM2 = git(repo, "rev-parse", "HEAD");
  const gone = "0123456789abcdef0123456789abcdef01234567";

  const dir = hub(temp(t, "moved"), [
    ["R", 1, PASS], ["R", 2, PASS], ["C", 1, PASS + NOTE], ["C", 2, PASS], ["N", 1, PASS], ["N", 2, PASS],
    ["P", 1, PASS], ["K", 1, PASS], ["K", 2, PASS], ["Q", 1, PASS], ["J", 1, PASS], ["J", 2, PASS],
    ["F", 1, changes(CODE)], ["F", 2, PASS], ["S", 1, changes(PAGE)], ["S", 2, PASS],
    ["U", 1, PASS], ["U", 2, PASS],                // no walkthrough names its heads
    ["V", 1, changes(CODE)], ["V", 2, PASS],       // a head the clone does not hold
    ["W", 1, PASS], ["W", 2, PASS],                // a head that is no commit's name
    ["KM", 1, PASS], ["KM", 2, PASS], ["PX", 1, "Looks good.\n"], ["KX", 1, PASS], ["KX", 2, PASS],
    ["L", 1, PASS], ["L", 2, PASS],                // an earlier walkthrough file names another head for round 1
    ["T", 1, PASS], ["T", 2, PASS],                // its walkthrough names a base that is not under its head, then one below the merge base
  ]);
  for (const [id, heads] of Object.entries({ R: [R1, R2], C: [C1, C2], N: [N1, N2], P: [P1], K: [K1, K2], Q: [Q1], F: [F1, F2], S: [S1, S1], V: [F1, gone] })) heads.forEach((head, i) => record(dir, id, i + 1, head));
  for (const [id, heads] of Object.entries({ KM: [KM1, KM2], KX: [KX1, KX2] })) heads.forEach((head, i) => record(dir, id, i + 1, head));
  fs.writeFileSync(path.join(dir, "walkthroughs", "PX-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "PX", review: [{ round: 1, head: PX1 }] })};\n`);
  record(dir, "L", 1, F1, 1);                                      // superseded: the next file is the hub's last word
  record(dir, "L", 1, C1, 2);
  record(dir, "L", 2, C2, 2);
  record(dir, "T", 1, R1, 1, { head: R1, baseSha: C1 });           // C1 is no ancestor of R1
  record(dir, "T", 1, R1, 2, { head: R2, baseSha: m0 });           // m0 is under R2, and further from it than the merge base m1
  record(dir, "T", 2, R2, 2);
  record(dir, "J", 1, J1, 1, { head: J1.slice(0, 7), baseSha: Q2.slice(0, 7) });
  record(dir, "J", 1, J1, 2, { head: J2, baseSha: m1 });   // the next walkthrough round repeats the earlier review round
  record(dir, "J", 2, J2, 2);
  fs.writeFileSync(path.join(dir, "walkthroughs", "W-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "W", review: [{ round: 1, head: R1 }, { round: 2, head: "main" }] })};\n`);
  fs.writeFileSync(path.join(dir, "walkthroughs", "W-w1.diff.js"), "window.HUB_DIFF = {};\n");
  fs.writeFileSync(path.join(dir, "walkthroughs", "X-w1.js"), "not a walkthrough\n");

  const j = run("--json", "--repo", repo, dir);
  assert.strictEqual(j.status, 0, j.stderr);
  const out = JSON.parse(j.stdout).hubs[0];
  const later = Object.fromEntries(out.items.filter((i) => i.rounds[1]).map((i) => [i.id, [i.rounds[1].moved, i.rounds[1].differs, i.rounds[1].patch]]));
  assert.deepStrictEqual(later, {
    R: ["rebase", 2, 3],      // "+2. item R" became "+3. item R"; the two lines of app.js are the same
    C: ["rebase", 0, 2],
    N: ["rebase", 0, 2],      // the same lines under another file name
    K: ["rebase", 0, 2],      // not its parent's four lines: the first head sat on the head P's round reviewed
    J: ["rebase", 0, 1],      // nor the line q2: the walkthrough written at the first head names what it sat on
    F: ["commits", 2, 3],
    S: ["same", 0, 1],
    U: [null, null, null], V: [null, null, null],
    W: [null, null, null],    // "main" names a commit for git, and a head is a hash
    KM: ["commits", 0, 1],    // the parent's head is reached through the merge, and main holds its lines: not its base
    KX: ["rebase", 0, 1],     // the parent is not counted, and its head is a parent's head all the same
    L: ["rebase", 0, 2],
    T: ["rebase", 2, 3],      // as R: neither base its walkthrough names is used
  });
  assert.deepStrictEqual(out.items.find((i) => i.id === "R").rounds.map((r) => r.head), [R1, R2], "each round carries the head it reviewed");
  assert.deepStrictEqual(out.items.find((i) => i.id === "V").rounds.map((r) => r.head), [F1, null]);
  assert.deepStrictEqual(out.counts.moves, {
    afterPass: { rounds: 11, rebase: 8, commits: 1, same: 0, unknown: 2, measured: 9, differs: 0, patch: 2 },
    afterChanges: { rounds: 3, rebase: 0, commits: 1, same: 1, unknown: 1, measured: 2, differs: 1, patch: 2 },
  });

  const r = run("--repo", repo, "--base", "main", dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.stdout.split("\n").slice(-4), [
    "  before the 11 rounds after a PASS: a rebase 8, new commits 1, the same head 0, unknown 2; lines of the item's own patch that differ: a median of 0, of a median of 2 in the patch, over 9 rounds",
    "  before the 3 rounds after a CHANGES: a rebase 0, new commits 1, the same head 1, unknown 1; lines of the item's own patch that differ: a median of 1, of a median of 2 in the patch, over 2 rounds",
    "  not counted, a verdict outside the form or a round missing: PX", ""]);

  assert.strictEqual(git(repo, "status", "--porcelain"), "", "the clone is only read");
});

test("without --repo nothing is said of the heads, and a round with no known head prints no median", (t) => {
  const dir = hub(temp(t, "no-repo"), [["A", 1, PASS], ["A", 2, PASS], ["B", 1, changes(CODE)]]);
  const plain = run("--json", dir);
  assert.ok(!("moves" in JSON.parse(plain.stdout).hubs[0].counts));
  const repo = temp(t, "bare");
  git(repo, "init", "-q", "-b", "main");
  commit(repo, "main", null, { "a.txt": "a\n" });
  const r = run("--repo", repo, dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.stdout.split("\n").slice(-3), ["  before the 1 round after a PASS: a rebase 0, new commits 0, the same head 0, unknown 1", "  before the 0 rounds after a CHANGES: a rebase 0, new commits 0, the same head 0, unknown 0", ""]);
  const item = (id, ...rounds) => ({ id, rounds: rounds.map(([verdict, moved, differs, patch], i) => ({ n: i + 1, at: 0, verdict, code: 0, page: 0, nonBlocking: 0, ...(i ? { moved, differs, patch } : {}) })) });
  const moves = count([item("A", ["PASS"], ["PASS", "rebase", 4, 100], ["PASS", "rebase", 20, 300]), item("B", ["PASS"], ["PASS", "commits", 8, 200]), item("C", ["CHANGES"], ["PASS", "rebase", null, null])]).moves;
  assert.deepStrictEqual(moves.afterPass, { rounds: 3, rebase: 2, commits: 1, same: 0, unknown: 0, measured: 3, differs: 8, patch: 200 });
  assert.deepStrictEqual(moves.afterChanges, { rounds: 1, rebase: 1, commits: 0, same: 0, unknown: 0, measured: 0, differs: null, patch: null }, "a move is known and its patch is not: counted, and out of the median");
});

test("it exits 2 when --repo names no clone or no base is found in it", (t) => {
  const dir = hub(temp(t, "options"), [["A", 1, PASS]]);
  const repo = temp(t, "clone");
  git(repo, "init", "-q", "-b", "trunk");
  commit(repo, "trunk", null, { "a.txt": "a\n" });
  for (const [args, message] of [[["--repo"], /^usage: /], [["--repo", "--json", dir], /^usage: /], [["--base", "trunk", dir], /^usage: /],
    [["--repo", dir, dir], /is no git repo$/m], [["--repo", path.join(dir, "missing"), dir], /is no git repo$/m],
    [["--repo", repo, dir], /has no origin\/HEAD, main or master: name the base branch with --base$/m], [["--repo", repo, "--base", "nowhere", dir], /nowhere is no commit in /]]) {
    const r = run(...args);
    assert.deepStrictEqual([r.status, r.stdout], [2, ""], args.join(" "));
    assert.match(r.stderr, message);
  }
  assert.strictEqual(run("--repo", repo, "--base", "trunk", dir).status, 0);
});

test("a head the base already holds is measured from where it left the base's own line, and the default base is the remote's", (t) => {
  const repo = temp(t, "merged");
  git(repo, "init", "-q", "-b", "main");
  const m0 = commit(repo, "main", null, { "a.txt": "a\n" });
  const A1 = commit(repo, "a", m0, { "src/a.js": "a1\na2\na3\n" });
  const A2 = commit(repo, "a", null, { "src/a.js": "a1\na2\na3\na4\n" });
  git(repo, "checkout", "-q", "main");
  git(repo, "merge", "-q", "--no-ff", "-m", "merge a", "a");                  // a merge commit: both heads are under main now
  const B1 = commit(repo, "b", "main", { "src/b.js": "b1\n" });
  const B2 = commit(repo, "b", null, { "src/b.js": "b1\nb2\n" });
  git(repo, "checkout", "-q", "main");
  git(repo, "merge", "-q", "--ff-only", "b");                                 // main moved up to the head: where b began is not told
  commit(repo, "main", null, { "a.txt": "a\nlater\n" });                      // and went on, with a commit of no item
  const dir = hub(temp(t, "merged-hub"), [["A", 1, changes(CODE)], ["A", 2, PASS], ["B", 1, changes(CODE)], ["B", 2, PASS], ["X", 1, PASS], ["X", 2, PASS]]);
  for (const [id, heads] of Object.entries({ A: [A1, A2], B: [B1, B2] })) heads.forEach((head, i) => record(dir, id, i + 1, head));
  const later = (out) => Object.fromEntries(out.hubs[0].items.map((i) => [i.id, [i.rounds[1].moved, i.rounds[1].differs, i.rounds[1].patch]]));
  const merged = JSON.parse(run("--json", "--repo", repo, dir).stdout);
  assert.deepStrictEqual(later(merged), { A: ["commits", 1, 4], B: ["commits", null, null], X: [null, null, null] });
  assert.deepStrictEqual(merged.hubs[0].counts.moves.afterChanges, { rounds: 2, rebase: 0, commits: 2, same: 0, unknown: 0, measured: 1, differs: 1, patch: 4 });
  assert.match(run("--repo", repo, dir).stdout, /^  before the 2 rounds after a CHANGES: .*, over 1 round$/m);

  // origin/main is ahead of a local main nobody pulled: the item that was rebased onto it holds its lines.
  const X1 = commit(repo, "x1", m0, { "src/x.js": "x1\n" });
  const tip = git(repo, "rev-parse", "main");
  const X2 = commit(repo, "x2", tip, { "src/x.js": "x1\n" });
  git(repo, "update-ref", "refs/remotes/origin/main", tip);
  git(repo, "branch", "-f", "main", m0);
  [X1, X2].forEach((head, i) => record(dir, "X", i + 1, head));
  assert.deepStrictEqual(later(JSON.parse(run("--json", "--repo", repo, dir).stdout)).X, ["rebase", 0, 1], "against the local main it would hold what main gained since");
});

test("a child that merged a later head of its parent in is measured from that head, whatever the commits' dates say", (t) => {
  const repo = temp(t, "stacked");
  git(repo, "init", "-q", "-b", "main");
  const m0 = commit(repo, "main", null, { "a.txt": "a\n" });
  const P1 = commit(repo, "p", m0, { "src/p.js": "p1\n" });
  const C1 = commit(repo, "c", P1, { "src/c.js": "c1\n" });
  const P2 = commit(repo, "p", null, { "src/p.js": "p1\np2\n" }, "2000-01-01T00:00:00Z");   // a clock that ran behind: older than P1 by its date
  git(repo, "checkout", "-q", "c");
  git(repo, "merge", "-q", "--no-edit", "p");                                                 // a merge where the protocol asks for a rebase
  const C2 = git(repo, "rev-parse", "HEAD");
  const dir = hub(temp(t, "stacked-hub"), [["P", 1, changes(CODE)], ["P", 2, PASS], ["C", 1, PASS], ["C", 2, PASS]]);
  for (const [id, heads] of Object.entries({ P: [P1, P2], C: [C1, C2] })) heads.forEach((head, i) => record(dir, id, i + 1, head));
  const out = JSON.parse(run("--json", "--repo", repo, dir).stdout).hubs[0];
  assert.deepStrictEqual(Object.fromEntries(out.items.map((i) => [i.id, [i.rounds[1].moved, i.rounds[1].differs, i.rounds[1].patch]])),
    { C: ["commits", 0, 1], P: ["commits", 1, 2] }, "C's own line and not the line P2 added, which the first-parent line and the dates both miss");
});
