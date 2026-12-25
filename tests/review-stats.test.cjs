"use strict";
// tools/review-stats.cjs: it counts the review rounds of hub folders from the verdicts saved under reviews/, in the form
// skills/hub/references/reviewer.md gives a reviewer, and leaves out an item it cannot count whole.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "review-stats.cjs");
const { parse, readHub, count } = require(script);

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

const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

test("it reads the form reviewer.md gives, and nothing else", () => {
  const example = /```text\n(VERDICT: [\s\S]*?)```/.exec(fs.readFileSync(path.join(root, "skills", "hub", "references", "reviewer.md"), "utf8"));
  assert.ok(example, "reviewer.md shows an example answer");
  assert.deepStrictEqual(parse(example[1]), { verdict: "CHANGES", code: 1, page: 0, nonBlocking: 1 });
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
