"use strict";
// tools/stage-stats.cjs: it counts, from hub folders, the items that passed through each hub and the ones it planned, by
// the definitions of the stage review, and gives the same counts before and after skills/hub/scripts/archive.cjs moved
// a hub's history; it reads state.js and archive.js as data, the way skills/hub/scripts/statefile.cjs does; it finds a
// stage hub's row in the project file by the cell with its folder's name, and reads the row's estimate only where it
// can be sure of it. It writes nothing, and prints of a hub folder only its name, numbers and level.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "stage-stats.cjs");
const archiveScript = path.join(root, "skills", "hub", "scripts", "archive.cjs");
const { tally, reviews, rowsOf, estimateIn, estimateOf } = require(script);

function temp(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `stage-stats-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const assign = (global, value) => `window.${global} = ${JSON.stringify(value, null, 1)};\n`;
const lane = (name, countsAsPr, ...items) => ({ name, countsAsPr, items: items.map(([id, status, more]) => ({ id, title: `Item ${id}`, status, ...more })) });
const BASE = { title: "Night notifications for Alex", owner: "Alex Kim", v: 2, autonomy: "low", closed: false, workers: [], decisions: [] };

// A hub folder parent/name: state.js from `state` over BASE (a string is the file's text as it is), archive.js when
// `archive` is given, and each of `files` by its name.
function hub(parent, name, state, archive, files = {}) {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "state.js"), typeof state === "string" ? state : assign("HUB_STATE", { ...BASE, ...state }));
  if (archive) fs.writeFileSync(path.join(dir, "archive.js"), typeof archive === "string" ? archive : assign("HUB_ARCHIVE", { items: {}, decisions: [], workers: [], ...archive }));
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  return dir;
}

const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
const lineOf = (stdout, name) => stdout.split("\n").find((l) => l.startsWith(`${name}: `));
// Every file under dir with its bytes and the time it was written.
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((name) => {
  const s = fs.statSync(path.join(dir, name));
  return [name, s.mtimeMs, s.isFile() ? fs.readFileSync(path.join(dir, name), "base64") : null];
});

// What the counting cases share: an own lane with every kind of status, a second own lane, and a lane of another owner.
const LANES = [
  lane("Earlier (another owner)", false, ["P30", "merged"], ["X1", "active"], ["X2", "merged"], ["X3", "todo"]),
  lane("Base", true, ["N1", "merged"], ["N2", "merged", { done: "Not archived yet." }], ["N3", "active"], ["N4", "review"], ["N5", "todo"], ["N6", "todo"], ["N7", "blocked"]),
  lane("UI", true, ["U1", "todo"]),
];
const WORKERS = [{ item: "X1", tone: "active" }, { item: "N3", tone: "active" }];
const ARCHIVE = { items: { N1: { done: "The table." }, G1: { done: "Its stub left the lane." }, P30: { done: "Another owner's." }, X2: { done: "This hub's, in their lane." } },
  workers: [{ item: "X2", tone: "done" }, { item: "N1", tone: "done" }] };

test("passed through, planned and merged follow the stage review's definitions, each id once", () => {
  const t = tally({ lanes: LANES, workers: WORKERS }, ARCHIVE);
  assert.deepStrictEqual([...t.passed].sort(), ["G1", "N1", "N2", "N3", "N4", "N7", "X1", "X2"],
    "own items past todo, an archived id with no stub, and another lane's items a worker row names in either file; not P30, whose stub is in a lane that is not own, nor X3");
  assert.deepStrictEqual([...t.planned].sort(), ["G1", "N1", "N2", "N3", "N4", "N5", "N6", "N7", "U1", "X1", "X2"], "and the todo items of the own lanes");
  assert.deepStrictEqual([...t.merged].sort(), ["G1", "N1", "N2", "X2"], "an archived id with no stub was merged: archive.cjs moves nothing else");

  assert.deepStrictEqual(tally({ lanes: [lane("Base", true, ["N1", "todo"]), lane("Other", false, ["N1", "merged"], ["N2", "merged"])] }, { items: { N1: {}, N2: {} } }),
    { planned: ["N1"], passed: ["N1"], merged: [] }, "an id in two lanes stands in the own one, and its archived fields say that it passed");
  assert.deepStrictEqual(tally({ lanes: [lane("Base", true, [7, "pr"]), { name: "No items", countsAsPr: true }, null, lane("Flag is a word", "true", ["Z1", "merged"])], workers: "none" }, null),
    { planned: ["7"], passed: ["7"], merged: [] }, "a state.js in another shape is counted as far as it goes, and only countsAsPr: true makes a lane own");
  assert.deepStrictEqual(tally(undefined, undefined), { planned: [], passed: [], merged: [] });
});

test("a job without a pull request is in no count, in any lane, before and after archive.js holds its fields", () => {
  const job = { pr: false }, state = { lanes: [lane("Base", true, ["N1", "merged", { pr: 11 }], ["N2", "active"], ["R1", "merged", job], ["R2", "todo", job], ["R3", "active", job]), lane("Other", false, ["R4", "merged", job])], workers: [{ item: "R1" }, { item: "R4" }] };
  for (const archive of [null, { items: { N1: {}, R1: {}, R4: {} } }]) assert.deepStrictEqual(tally(state, archive), { planned: ["N1", "N2"], passed: ["N1", "N2"], merged: ["N1"] });
});

test("one line for each hub folder, with the limit, the level and whether it is closed, then the summary", (t) => {
  const dir = temp(t, "lines");
  hub(dir, "notify", { lanes: LANES, workers: WORKERS, autonomy: "high" }, ARCHIVE);
  hub(dir, "limited", { lanes: [lane("Base", true, ["A1", "merged"], ["A2", "todo"])], planLimit: 15, closed: true, autonomy: "everything" });
  hub(dir, "small", { lanes: [lane("Base", true, ...Array.from({ length: 13 }, (_, i) => [`S${i + 1}`, "merged"]))], planLimit: "15", autonomy: "very-low" });
  fs.mkdirSync(path.join(dir, "no-hub"));
  fs.writeFileSync(path.join(dir, "state.js.txt"), "no hub folder");
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, [
    "limited: planned 2, passed 1, merged 1, todo 1; limit 15; stage none; autonomy low; closed yes; reviews keep 0 move 0 insert 0 (by hub 0); row estimate none",
    "notify: planned 11, passed 8, merged 4, todo 3; limit none; stage none; autonomy high; closed no; reviews keep 0 move 0 insert 0 (by hub 0); row estimate none",
    "small: planned 13, passed 13, merged 13, todo 0; limit none; stage none; autonomy very-low; closed no; reviews keep 0 move 0 insert 0 (by hub 0); row estimate none",
    "",
    "summary: hubs 3, unreadable 0",
    "  passed through: min 1, median 8, max 13",
    "  hubs that passed more than 12: 1; more than 15: 0; more than 20: 0; more than 30: 0",
    "  planned / row estimate: none; stage hubs with an estimate: 0", ""].join("\n"), "a level state.js does not know is low, and a limit that is no number is none");
  assert.strictEqual(r.stderr, "");

  const two = run(path.join(dir, "notify"), path.join(dir, "limited"), dir, `${path.join(dir, "notify")}${path.sep}`);
  assert.deepStrictEqual(two.stdout.split("\n").filter((l) => /^\w+: planned /.test(l)).map((l) => l.split(":")[0]), ["notify", "limited", "small"], "a hub folder named again is read once");
  assert.match(two.stdout, /^ {2}passed through: min 1, median 8, max 13$/m);
  assert.match(run(path.join(dir, "notify"), path.join(dir, "limited")).stdout, /^ {2}passed through: min 1, median 4\.5, max 8$/m, "the median of two counts lies between them");
});

test("the records of a stage review are counted by their verdict, from state.js and archive.js", (t) => {
  const cut = (id, verdict, more) => ({ id, status: "answered", verdict, text: `Review ${id}`, ...more });
  const decisions = [cut("CUT-1", "keep", { by: "hub" }), cut("CUT-2", "move"), cut("CUT-3", "insert", { status: "open" }), cut("CUT-4", "base", { by: "hub" }),
    cut("Q1", "keep"), cut("CUT-x", "move"), cut("RECUT-7", "move"), cut("CUT-8", "split", { by: "hub" }), cut(9, "keep"), "CUT-10"];
  const archived = [cut("CUT-5", "insert", { by: "hub" }), cut("CUT-6", "insert"), cut("CUT-1", "move"), cut("P2", "keep", { by: "hub" })];
  assert.deepStrictEqual(reviews({ decisions }, { decisions: archived }), { keep: 1, move: 1, insert: 2, byHub: 2 },
    "an open record, the verdict base, another verdict and another id are not counted, and a record in both files is the one of state.js");
  assert.deepStrictEqual(reviews({}, {}), { keep: 0, move: 0, insert: 0, byHub: 0 });

  const dir = temp(t, "reviews");
  hub(dir, "cut", { lanes: [lane("Base", true, ["A1", "merged"])], decisions }, { decisions: archived });
  assert.match(lineOf(run(dir).stdout, "cut"), /; reviews keep 1 move 1 insert 2 \(by hub 2\); /);
});

// A project file as a hub writes it for a developer who speaks Korean: the headings and the headers are in Korean.
const PROJECT = ["Status: open", "", "## 스펙", "", "- C1 사용자가 결제를 마친다 (약 40건)", "", "## 단계", "",
  "| # | 결과 | 필요 | PR | 기준 | 배포 대기와 PR 이 아닌 단계 | 허브 폴더 |",
  "|---|---|---|---|---|---|---|",
  "| 1 | 기본 흐름 | 없음 | A1: 표 추가, A2: 규칙 (약 6건) | C1 | 없음 | `shop-s1-base` |",
  "| 2 | 결제 | 1단계 | B1: 결제 API, B2: 결제 화면 v2, B3: 영수증 \\| 환불 (about 15) | C4, C5 | B3 병합 뒤 배포 | `shop-s2-pay` |",
  "| 3 | 정산 | 2단계, B1 병합 | D1: 정산 표, D2: 정산 화면; 12-15 PRs | C11 | 없음 | shop-s3-settle |",
  "| 4 | 통계 | 3단계 | E1: 통계 표, E2: 상위 20 | C12 | 없음 | `_hub/shop-s4-stats/` |",
  "| 5 | 알림 | 4단계 | 알림 3종 (약 4건) | C13 | 없음 | `shop-s5-notify` |",
  "", "## 이월", ""].join("\n");

test("a stage hub's row is the one with its folder's name as a cell, whatever the headers say, and its estimate is read from the cell that names its items", (t) => {
  const dir = temp(t, "stages");
  fs.writeFileSync(path.join(dir, "shop.project.md"), `\uFEFF${PROJECT.replace(/\n/g, "\r\n")}`);
  fs.writeFileSync(path.join(dir, "other.project.md"), "Status: closed\n\n## Stages\n\n| # | Outcome | Hub folder |\n|---|---|---|\n| 1 | Another project | `other-s1-first` |\n");
  fs.mkdirSync(path.join(dir, "folder.project.md"));
  const stage = (n) => ({ project: "Shop", stage: n, stages: 5 });
  hub(dir, "shop-s1-base", { ...stage(1), lanes: [lane("Base", true, ["A1", "merged"], ["A2", "merged"], ["A3", "merged"])], closed: true });
  hub(dir, "shop-s2-pay", { ...stage(2), autonomy: "high", lanes: [lane("Pay", true, ...Array.from({ length: 36 }, (_, i) => [`B${i + 1}`, i < 31 ? "merged" : "todo"]))] });
  // A state.js that does not hold the stage: the first line of the hub's spec.md names it.
  hub(dir, "shop-s3-settle", { lanes: [lane("Settle", true, ["D1", "active"], ["D2", "todo"], ["D3", "todo"])] }, null, { "spec.md": "Project: shop.project.md · stage 3 of 5\n\n# 정산\n" });
  hub(dir, "shop-s4-stats", { ...stage(4), stages: "five", lanes: [lane("Stats", true, ["E1", "todo"], ["E2", "todo"])] });
  hub(dir, "shop-s5-notify", { ...stage(5), lanes: [lane("Notify", true, ["F1", "todo"])] });
  hub(dir, "shop-s6-late", { ...stage(6), lanes: [lane("Late", true, ["G1", "todo"])] });
  hub(dir, "alone", { lanes: [lane("Base", true, ["A1", "merged"])] }, null, { "spec.md": "# A feature of one hub\n\nProject: shop.project.md · stage 9 of 9\n" });

  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  const tail = (name) => lineOf(r.stdout, name).replace(/^.*; limit none; /, "").replace(/; reviews .*\); /, "; ");
  assert.strictEqual(lineOf(r.stdout, "shop-s2-pay"), "shop-s2-pay: planned 36, passed 31, merged 31, todo 5; limit none; stage 2 of 5; autonomy high; closed no; reviews keep 0 move 0 insert 0 (by hub 0); row estimate 15");
  assert.strictEqual(tail("shop-s1-base"), "stage 1 of 5; autonomy low; closed yes; row estimate 6");
  assert.strictEqual(tail("shop-s3-settle"), "stage 3 of 5; autonomy low; closed no; row estimate 15", "the upper end of a range, and a folder cell with no code marks");
  assert.strictEqual(tail("shop-s4-stats"), "stage 4 of ?; autonomy low; closed no; row estimate ?", "the number that ends a title is no estimate, and a folder cell may give a path");
  assert.strictEqual(tail("shop-s5-notify"), "stage 5 of 5; autonomy low; closed no; row estimate ?", "no cell of the row names an item of the hub, so none is taken for the cell of pull requests");
  assert.strictEqual(tail("shop-s6-late"), "stage 6 of 5; autonomy low; closed no; row estimate ?", "no row holds the folder");
  assert.strictEqual(tail("alone"), "stage none; autonomy low; closed no; row estimate none", "only the first line of spec.md names a stage");
  assert.deepStrictEqual(r.stdout.split("\n").slice(-5), ["summary: hubs 7, unreadable 0", "  passed through: min 0, median 1, max 31",
    "  hubs that passed more than 12: 1; more than 15: 1; more than 20: 1; more than 30: 1",
    "  planned / row estimate: min 0.20, median 0.50, max 2.40; stage hubs with an estimate: 3", ""]);

  const one = run(path.join(dir, "shop-s2-pay"));
  assert.match(one.stdout, /^shop-s2-pay: .*; row estimate 15$/m, "a hub folder named by itself has its project file beside it");
  assert.match(one.stdout, /^ {2}planned \/ row estimate: min 2\.40, median 2\.40, max 2\.40; stage hubs with an estimate: 1$/m);

  fs.writeFileSync(path.join(dir, "copy.project.md"), "| 2 | Pay | B1, B2 (about 9) | `shop-s2-pay` |\n");
  assert.match(lineOf(run(dir).stdout, "shop-s2-pay"), /; row estimate \?$/, "two rows hold the folder: it does not choose");
});

test("an estimate is a number an estimate's word names, a count of PRs, or a number alone at the end, and never a guess", () => {
  const ids = ["N1", "N2", "B1", "B2", "B3", "B4"];
  for (const [cell, n] of [
    ["N1: Add the table, N2: Add the rules (about 15)", 15], ["N1 table, N2 rules; 12-15 PRs", 15], ["N1 table (13–15)", 15], ["N1 table, estimate: 8 to 10", 10],
    ["~9: N1, N2", 9], ["N1 table. **Estimated 7**", 7], ["N1 table<br>N2 rules<br>8", 8], ["6", 6], ["N1 N2 `6`", 6], ["N1 table [est. 4]", 4], ["about 15PRs", 15],
    ["N1 table, N2 rules · 5 pull requests", 5], ["N1 table (about 15 PRs)", 15], ["B1 결제 API, B2-B4 화면 (약 15건)", 15], ["N1: 단락 기호 개수를 출력한다 (예상 1개)", 1], ["N1 표, N2 규칙 (3개)", 3],
    ["N1 Raise the limit to 20", null], ["N1 Support Node 20, 22", null], ["N1 table (about 6), N2 rules (about 9)", null], ["N1 table, N2 rules", null], ["N1 table (0)", null],
    ["A1–12 and B1~B4, v2 of N1-3", null], ["(N1~3)", null], ["N1 after #41 and 1.5", null], ["N1 예약 3건을 취소한다", null], ["", null],
  ]) assert.strictEqual(estimateIn(cell, ids), n, cell);
  assert.strictEqual(estimateIn("N1 table (about 12)", ["N1", "12"]), null, "an item's id may be a number, and then no number of the cell is sure to be the estimate");
  assert.strictEqual(estimateIn("N1 table (about 12)", ["N1", "N-2", "FIX_DOC"]), 12);

  const [row] = rowsOf("| 2 | Pay | after B1 | B1 API, B2 page (about 6) | deploy after B2, B1 | `pay` |", "pay");
  assert.deepStrictEqual([row.cells.length, row.at], [6, 5]);
  assert.strictEqual(estimateOf(row, ["B1", "B2", "B3"]), null, "two cells name as many of the items: it does not choose");
  assert.strictEqual(estimateOf(row, ["B1", "B2", "B3", "API"]), 6);
  assert.strictEqual(estimateOf(row, ["B10", "B20"]), null, "B1 is not named by B10");
  assert.deepStrictEqual(rowsOf("pay\n| the `pay` page | pay-2 | x/pay/y |\n", "pay"), [], "a cell that only holds the name in a sentence, a longer name or a path through it is not the folder's cell");
});

test("a state.js or an archive.js that cannot be read as data is one line, and the other hub folders are still read", (t) => {
  const dir = temp(t, "unreadable");
  const flag = path.join(dir, "written-by-state.txt");
  hub(dir, "good", { lanes: [lane("Base", true, ["A1", "merged"], ["A2", "active"])] });
  hub(dir, "broken", "window.HUB_STATE = { owner: Alex, lanes: [] };\n");
  hub(dir, "code", `require("node:fs").writeFileSync(${JSON.stringify(flag)}, "x");\nwindow.HUB_STATE = { lanes: [] };\n`);
  hub(dir, "endless", "window.HUB_STATE = { lanes: [] };\nfor (;;) {}\n");
  hub(dir, "empty", "var HUB_STATE = { lanes: [] };\n");
  hub(dir, "text", 'window.HUB_STATE = "Alex Kim";\n');
  hub(dir, "old-archive", { lanes: [lane("Base", true, ["A1", "merged"])] }, "window.HUB_ARCHIVE = { items: Alex };\n");
  fs.mkdirSync(path.join(dir, "folder", "state.js"), { recursive: true });
  const before = snapshot(dir);
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, [
    "broken: unreadable: state.js does not run",
    "code: unreadable: state.js does not run",
    "empty: unreadable: state.js sets no HUB_STATE object",
    "endless: unreadable: state.js does not run",
    "folder: unreadable: state.js is not a file",
    "good: planned 2, passed 2, merged 1, todo 0; limit none; stage none; autonomy low; closed no; reviews keep 0 move 0 insert 0 (by hub 0); row estimate none",
    "old-archive: unreadable: archive.js does not run",
    "text: unreadable: state.js sets no HUB_STATE object",
    "",
    "summary: hubs 1, unreadable 7",
    "  passed through: min 2, median 2, max 2",
    "  hubs that passed more than 12: 0; more than 15: 0; more than 20: 0; more than 30: 0",
    "  planned / row estimate: none; stage hubs with an estimate: 0", ""].join("\n"));
  assert.ok(!fs.existsSync(flag), "state.js is never run as code of the tool's process");
  assert.deepStrictEqual(snapshot(dir), before, "nothing is written");

  fs.rmSync(path.join(dir, "good"), { recursive: true });
  const none = run(dir);
  assert.strictEqual(none.status, 2, "no hub folder was read");
  assert.match(none.stdout, /^summary: hubs 0, unreadable 7\n {2}passed through: none$/m);
  assert.strictEqual(none.stderr, "stage-stats: no hub folder could be read\n");
});

test("--json prints the same as one object", (t) => {
  const dir = temp(t, "json");
  fs.writeFileSync(path.join(dir, "shop.project.md"), PROJECT);
  hub(dir, "shop-s1-base", { project: "Shop", stage: 1, stages: 5, planLimit: 20, lanes: [lane("Base", true, ["A1", "merged"], ["A2", "active"], ["A3", "todo"])],
    decisions: [{ id: "CUT-1", status: "answered", verdict: "keep", by: "hub" }] });
  hub(dir, "notify", { lanes: LANES, workers: WORKERS }, ARCHIVE);
  hub(dir, "broken", "window.HUB_STATE = {");
  for (const args of [["--json", dir], [dir, "--json"]]) {
    const r = run(...args);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout), {
      hubs: [{ folder: "broken", unreadable: "state.js does not run" },
        { folder: "notify", planned: 11, passed: 8, merged: 4, todo: 3, limit: null, stage: null, stages: null, autonomy: "low", closed: false, reviews: { keep: 0, move: 0, insert: 0, byHub: 0 }, rowEstimate: null },
        { folder: "shop-s1-base", planned: 3, passed: 2, merged: 1, todo: 1, limit: 20, stage: 1, stages: 5, autonomy: "low", closed: false, reviews: { keep: 1, move: 0, insert: 0, byHub: 1 }, rowEstimate: 6 }],
      summary: { hubs: 2, unreadable: 1, passed: { min: 2, median: 5, max: 8 }, passedOver: { 12: 0, 15: 0, 20: 0, 30: 0 }, plannedPerEstimate: { hubs: 1, min: 0.5, median: 0.5, max: 0.5 } },
    });
  }
  assert.deepStrictEqual(JSON.parse(run("--json", path.join(dir, "notify")).stdout).summary.plannedPerEstimate, { hubs: 0, min: null, median: null, max: null });
});

test("the counts are the same after archive.cjs moved the merged items, their records and their worker rows", (t) => {
  const dir = temp(t, "archived");
  const more = { done: "What the pull request delivered.", branch: "feat/x" };
  const state = { lanes: [
    lane("Earlier (another owner)", false, ["P30", "merged", more], ["X2", "merged", more]),
    lane("Base", true, ["N1", "merged", more], ["N2", "active", more], ["N3", "todo"])],
  workers: [{ item: "X2", tone: "done" }, { item: "N1", tone: "done" }, { item: "N2", tone: "active" }],
  decisions: [{ id: "CUT-1", status: "answered", verdict: "keep", by: "hub", items: ["N1"] }, { id: "CUT-2", status: "answered", verdict: "move", items: ["N2"] }] };
  // archive.cjs moves nothing while the hub folder's pages do not read archive.js.
  const pages = Object.fromEntries(["dashboard.html", "walkthrough.html", "sync.cjs"].map((name) => [name, "// reads archive.js\n"]));
  const folder = hub(dir, "moved", state, null, pages);
  const before = run(dir);
  assert.strictEqual(lineOf(before.stdout, "moved"), "moved: planned 4, passed 3, merged 2, todo 1; limit none; stage none; autonomy low; closed no; reviews keep 1 move 1 insert 0 (by hub 1); row estimate none");
  const moved = spawnSync(process.execPath, [archiveScript, folder], { encoding: "utf8" });
  assert.strictEqual(moved.stdout, "ok: moved 3 items, 1 decision, and 2 worker rows to archive.js\n", moved.stderr);
  assert.strictEqual(run(dir).stdout, before.stdout, "X2 passed through this hub by its worker row, which is in archive.js now, and P30 did not");
});

test("it prints the folder's name and numbers, and nothing a hub wrote", (t) => {
  const dir = temp(t, "private");
  fs.writeFileSync(path.join(dir, "shop.project.md"), PROJECT);
  hub(dir, "shop-s1-base", { project: "Shop for Alex", stage: 1, stages: 5, autonomy: "alex@example.com", planLimit: "Alex", lanes: [lane("Alex's lane", true, ["A1", "merged"])],
    decisions: [{ id: "CUT-1", status: "answered", verdict: "keep", by: "hub", text: "Alex asked to keep it" }] }, null, { "spec.md": "Project: shop.project.md · stage 1 of 5\n\nG1 Alex wants night notifications.\n" });
  hub(dir, "broken", "window.HUB_STATE = { owner: Alex };\n");
  hub(dir, "thrown", 'throw new Error("Alex Kim <alex@example.com>");\n');
  for (const r of [run(dir), run("--json", dir)]) {
    assert.strictEqual(r.status, 0, r.stderr);
    for (const word of ["alex", "night", "결제", "example.com", dir.toLowerCase(), os.tmpdir().toLowerCase()]) assert.ok(!(r.stdout + r.stderr).toLowerCase().includes(word), `the output holds ${word}`);
  }
  hub(dir, "line\nbreak: planned 99", { lanes: [] });
  assert.match(run(dir).stdout, /^line\\u000abreak: planned 99: planned 0, /m, "a folder's name cannot forge a line");
});

test("it exits 2 with the usage for no folder, an option it does not know, and folders that hold no hub folder", (t) => {
  const dir = temp(t, "usage");
  const good = hub(dir, "good", { lanes: [lane("Base", true, ["A1", "merged"])] });
  const empty = path.join(dir, "empty");
  fs.mkdirSync(empty);
  fs.writeFileSync(path.join(empty, "notes.project.md"), PROJECT);
  for (const args of [[], ["--json"], ["--jsno", good], [good, "-h"], [empty], [path.join(dir, "missing"), empty], [path.join(good, "state.js")]]) {
    const r = run(...args);
    assert.deepStrictEqual([r.status, r.stdout], [2, ""], args.join(" "));
    assert.match(r.stderr, /^usage: node tools\/stage-stats\.cjs \[--json\] </m);
  }
  const r = run(empty, good);
  assert.strictEqual(r.status, 0, "a folder with no hub folder beside one that holds one is named, and the run goes on");
  assert.strictEqual(r.stderr, "stage-stats: empty holds no hub folder (a folder with state.js in it)\n");
  assert.match(r.stdout, /^good: planned 1, passed 1, merged 1, todo 0; /);
});
