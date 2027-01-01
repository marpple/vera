"use strict";
// stagecheck.cjs, of stage-review, a part of Stable and of the preview: the check of a project file's stage table. A move, a
// new stage and a close each rewrite a few lines of that table by hand, and a line that is left behind is seen only when a
// later stage starts from it. The case behind it: C11 moved from stage 2 to a new stage 6, and the Needs of stage 3 still
// said "stage 2, C11".
// Each test writes the smallest project file that shows one line of the script, in a folder of its own, with the hub
// folders whose state it reads. The last tests read staging.md in the preview's copy: each place where a hub changes or reads the
// table names the script.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), HUB = path.join(ROOT, "canary", "skills", "hub"), STABLE = path.join(ROOT, "skills", "hub");
const SCRIPT = path.join(HUB, "scripts", "stagecheck.cjs");
const USAGE = "usage: node stagecheck.cjs <project file> [--close <n>]";

// The exit code of the script, then each line it printed. The limit ends a run that never comes back.
function run(args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", timeout: 30000, killSignal: "SIGKILL" });
  return { code: r.status, out: r.stdout.split("\n").filter(Boolean), err: r.stderr };
}
const check = (file, ...args) => { const r = run([file, ...args]); return [r.code, ...r.out]; };
// The same of a run that is not waited for: a test with many inputs runs them side by side.
const later = args => new Promise(done => execFile(process.execPath, [SCRIPT, ...args], { encoding: "utf8", timeout: 60000, killSignal: "SIGKILL" },
  (e, out, err) => done({ code: e ? e.code : 0, out: out.split("\n").filter(Boolean), err })));

// A folder that holds one project file and the hub folders of its stages, removed after the test.
function folder(t, text, name = "shop.project.md") {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-stagecheck-")));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const file = path.join(top, name);
  if (text !== undefined) fs.writeFileSync(file, text);
  return { top, file,
    write: next => fs.writeFileSync(file, next),
    // hub("shop-s1-a", "closed" | "running" | "empty" | <the text of its state.js>)
    hub(dir, state) {
      fs.mkdirSync(path.join(top, dir), { recursive: true });
      const src = state === "closed" ? 'window.HUB_STATE = {\n  v: 2,\n  closed: true,\n  lanes: [],\n};\n' : state === "running" ? "window.HUB_STATE = { v: 2, lanes: [] };\n" : state;
      if (state !== "empty") fs.writeFileSync(path.join(top, dir, "state.js"), src);
      else fs.rmSync(path.join(top, dir, "state.js"), { force: true });
    } };
}

const HEAD = ["| # | Outcome | Needs | PRs | Criteria | Deploy waits and non-PR steps | Hub folder |", "|---|---|---|---|---|---|---|"];
const SLUGS = ["catalog", "orders", "pay", "ship", "admin", "returns"];
const dir = n => `shop-s${n}-${SLUGS[n - 1] || `part${n}`}`;
// A row as "The project file" gives it. Needs and Criteria are the cells the script reads beside the number and the folder.
const row = (n, needs = "", criteria = `C${n}`, name = dir(n)) => `| ${n} | Outcome ${n} | ${needs} | about 8 | ${criteria} | | \`${name}\` |`;
// A project file: `order` is the text behind `Order:` (null for a file of an older version), `carried` the lines under
// "Carried forward".
const project = ({ order, rows, carried = [], head = HEAD, status = "open" }) => [`Status: ${status}`, "", "## Spec", "", "G1: a shop that takes orders.", "", "## Stages", "",
  ...(order === null ? [] : [`Order: ${order}`, ""]), ...head, ...rows, "", "## Carried forward", "", ...carried, ""].join("\n");
const refused = (...problems) => [1, `refused: ${problems.length} problem${problems.length === 1 ? "" : "s"} in shop.project.md`, ...problems];
const NO_ORDER = "warn: Order: shop.project.md has no `Order:` line, as a file of an older version: its stages run in the order of their numbers. Write the line right above the table when you next change the table";
// Three stages, each after the one before it.
const three = (more = {}) => project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stage 2")], ...more });

test("a table that is right passes: the stages in their order, each with its state, and what can start now", t => {
  const { file, hub } = folder(t, project({ order: "1 → 4 → 2 → 3", rows: [row(1), row(2, "stage 4"), row(3, "stages 1 and 2"), row(4, "stage 1")] }));
  assert.deepStrictEqual(check(file), [0, "ok: 4 stages in the order 1 → 4 → 2 → 3: 1 not started, 4 not started, 2 not started, 3 not started; next: 1"]);
  hub(dir(1), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 4 stages in the order 1 → 4 → 2 → 3: 1 closed, 4 not started, 2 not started, 3 not started; next: 4"]);
  hub(dir(4), "running");
  assert.deepStrictEqual(check(file), [0, "ok: 4 stages in the order 1 → 4 → 2 → 3: 1 closed, 4 running, 2 not started, 3 not started; next: none while stage 4 runs"]);
  hub(dir(4), "closed");
  hub(dir(2), "closed");
  hub(dir(3), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 4 stages in the order 1 → 4 → 2 → 3: 1 closed, 4 closed, 2 closed, 3 closed; next: none: no stage is left to start"]);
});

test("next: names every stage whose needs are closed, and says what the others wait for", t => {
  // 2 and 3 both follow 1 alone.
  const { file, hub, write } = folder(t, project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stage 1")] }));
  hub(dir(1), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 not started, 3 not started; next: 2, 3"]);
  hub(dir(2), "running");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 running, 3 not started; next: none while stage 2 runs (3 after that, or beside it only if the developer asks for both)"]);
  // A project that is dropped starts no stage.
  write(project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stage 1")], status: "dropped" }));
  hub(dir(2), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 closed, 3 not started; next: none: the project is dropped"]);
});

test("a stage's state is read from its folder: closed, running, a start that was cut short, and one it cannot read", t => {
  const { top, file, hub } = folder(t, three());
  // A folder with no state.js is a start that was cut short: the stage has not started, and it can start.
  hub(dir(1), "empty");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 not started, 2 not started, 3 not started; next: 1"]);
  // closed is read from the text, as findhub.cjs reads it: the file is never run.
  hub(dir(1), "window.HUB_STATE = { closed: true };\nwhile (true) {}\n");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 not started, 3 not started; next: 2"]);
  hub(dir(1), 'window.HUB_STATE = { closed: "true" };\n');
  assert.deepStrictEqual(check(file)[1], "ok: 3 stages in the order 1 → 2 → 3: 1 running, 2 not started, 3 not started; next: none while stage 1 runs", "only a plain true closes");
  // A state.js that is no state.js: the stage is neither closed nor startable, and nothing is refused for it.
  hub(dir(1), "throw new Error('no');\n");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 not known, 2 not started, 3 not started; next: none (2 waits for 1; 3 waits for 2)",
    "warn: stage 1: its state cannot be read: shop-s1-catalog: its state.js does not start with `window.HUB_STATE = {`. It counts as neither closed nor startable"]);
  fs.rmSync(path.join(top, dir(1), "state.js"));
  fs.mkdirSync(path.join(top, dir(1), "state.js"));
  assert.deepStrictEqual(check(file).slice(2), ["warn: stage 1: its state cannot be read: shop-s1-catalog: its state.js is not a file. It counts as neither closed nor startable"]);
  fs.rmSync(path.join(top, dir(1)), { recursive: true });
  fs.writeFileSync(path.join(top, dir(1)), "a file where the folder would be\n");
  assert.deepStrictEqual(check(file).slice(2), ["warn: stage 1: its state cannot be read: shop-s1-catalog: it is not a folder. It counts as neither closed nor startable"]);
});

test("a row with no hub folder is a stage whose state cannot be read", t => {
  const { file } = folder(t, project({ order: "1 → 2", rows: [row(1), "| 2 | Outcome 2 | stage 1 | about 8 | C2 | | |"] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not known; next: 1",
    "warn: stage 2: its state cannot be read: its row names no hub folder. It counts as neither closed nor startable"]);
});

test("more than one stage running is a warning: the developer may have asked for both", t => {
  const { file, hub } = folder(t, project({ order: "1 → 2 → 3", rows: [row(1), row(2), row(3, "stages 1, 2")] }));
  hub(dir(1), "running");
  hub(dir(2), "running");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 running, 2 running, 3 not started; next: none while stage 1 and 2 run",
    "warn: stages: 1 and 2 are running: one stage of a project runs at a time, unless the developer asked for both"]);
});

test("problem: two rows with one number, and a folder whose s<n> is not the row's number", t => {
  const { file, write } = folder(t, project({ order: "1 → 2", rows: [row(1), row(2, "stage 1"), row(2, "stage 1", "C3", "shop-s2-again")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: 2 rows have this number (shop-s2-orders, shop-s2-again): a stage's number is its name, so give the row that came later the highest number in the table plus one"));
  write(project({ order: "1 → 2", rows: [row(1), row(2, "stage 1", "C2", "shop-s3-orders")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its hub folder is shop-s3-orders, whose s3 is not its number: a stage's folder is named <project-slug>-s2-<stage-slug>, so write the number or the folder that is right"));
});

test("a folder name is held against its number only by the s<n> behind the project's slug", t => {
  // The project aws-s3 has an s3 in every folder's name, and the hub that became stage 1 of a project kept its own name.
  const rows = ["| 1 | Outcome 1 | | about 8 | C1 | | `aws-s3-s1-buckets` |", "| 2 | Outcome 2 | stage 1 | about 8 | C2 | | `aws-s3-s2-upload` |"];
  const { file } = folder(t, project({ order: "1 → 2", rows }), "aws-s3.project.md");
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; next: 1"]);
  const own = folder(t, project({ order: "1 → 2", rows: ["| 1 | Outcome 1 | | about 8 | C1 | | `notify` |", "| 2 | Outcome 2 | stage 1 | about 8 | C2 | | `notify-s2-rest` |"] }), "notify.project.md");
  own.hub("notify", "running");
  assert.deepStrictEqual(check(own.file), [0, "ok: 2 stages in the order 1 → 2: 1 running, 2 not started; next: none while stage 1 runs"]);
});

test("problem: no row at all, and a row with a hub folder and no number", t => {
  const { file, write } = folder(t, project({ order: "1 → 2", rows: [] }));
  assert.deepStrictEqual(check(file), refused("problem: the table: no row holds a stage: write one row for each stage, with its number and its hub folder, <project-slug>-s<n>-<stage-slug>"));
  write(project({ order: "1 → 2", rows: [row(1), "| two | Outcome 2 | stage 1 | about 8 | C2 | | `shop-s2-orders` |"] }));
  assert.deepStrictEqual(check(file), refused("problem: shop-s2-orders: its row has no whole number in the column of the stages' numbers: write the stage's number there",
    "problem: Order: it holds 2, and no row has that number: take it out, or write the row of that stage"));
  write(project({ order: "1", rows: ["| one | Outcome 1 | | about 8 | C1 | | `shop-s1-catalog` |"] }));
  assert.deepStrictEqual(check(file), refused("problem: shop-s1-catalog: its row has no whole number in the column of the stages' numbers: write the stage's number there"));
});

test("cannot check: a file with no table, a file that is not there, and a folder", t => {
  const { top, file } = folder(t, "Status: open\n\n## Spec\n\nG1: a shop.\n\n## Stages\n\nOrder: 1 → 2\n");
  assert.deepStrictEqual(check(file), [2, 'cannot check: shop.project.md: it holds no table: the stages stand in a table, one row for each (references/staging.md, "The project file")']);
  assert.deepStrictEqual(check(path.join(top, "other.project.md")), [2, "cannot check: other.project.md cannot be read (ENOENT)"]);
  assert.deepStrictEqual(check(top), [2, `cannot check: ${path.basename(top)} is not a file`]);
  fs.writeFileSync(file, "");
  assert.deepStrictEqual(check(file)[0], 2, "an empty file");
});

test("the usage, on stderr and with exit 2", t => {
  const { file } = folder(t, three());
  for (const args of [[], [file, file], ["--close", "2"], [file, "--close"], [file, "--close", "0"], [file, "--close", "two"], [file, "--close", "-1"], [file, "--resume"], ["--help"], [""]]) {
    const r = run(args);
    assert.deepStrictEqual([r.code, r.out, r.err], [2, [], `${USAGE}\n`], JSON.stringify(args.map(a => path.basename(a))));
  }
  assert.deepStrictEqual(check("--close", "2", file), check(file, "--close", "2"), "--close may stand before the file");
  assert.strictEqual(check("--close", "2", file)[0], 1);
});

test("problem: an Order: line with a number no row has, a number twice, a stage that is missing and one that is dropped", t => {
  const { file, write } = folder(t, three({ order: "1 → 2 → 3 → 7" }));
  assert.deepStrictEqual(check(file), refused("problem: Order: it holds 7, and no row has that number: take it out, or write the row of that stage"));
  write(three({ order: "1 → 2 → 2 → 3 → 2" }));
  assert.deepStrictEqual(check(file), refused("problem: Order: it holds 2 more than once: write each stage once, where it runs"));
  write(three({ order: "1 → 2" }));
  assert.deepStrictEqual(check(file), refused('problem: stage 3: it is not in `Order:`: write its number where it runs, or "Dropped: <reason>" under its subheading in "Carried forward" when it is dropped'));
  // Dropped: the line under the stage's subheading, which names the stage by its number or by its folder.
  const droppedThree = ["### Stage 2", "", "- D4 stays as it is.", "", "### Stage 3", "", "Dropped: the developer cut payments."];
  write(three({ carried: droppedThree }));
  assert.deepStrictEqual(check(file), refused("problem: stage 3: it is dropped and still in `Order:`: take its number out of that line"));
  write(three({ order: "1 → 2", carried: droppedThree }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; dropped: 3; next: 1"]);
  write(three({ order: "1 → 2", carried: ["### shop-s3-pay", "", "- Dropped: taken back"] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; dropped: 3; next: 1"], "the subheading names the folder: its s3 is no stage 3 by itself");
  // A Dropped: under another stage's subheading drops nothing here.
  write(three({ order: "1 → 2", carried: ["### Stage 2", "", "Dropped: one item of it, N4."] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: it is dropped and still in `Order:`: take its number out of that line",
    'problem: stage 3: it is not in `Order:`: write its number where it runs, or "Dropped: <reason>" under its subheading in "Carried forward" when it is dropped',
    "problem: stage 3: its Needs names stage 2, which is dropped: write what it needs now, since a stage that needs a dropped stage cannot start"));
});

test("the subheading of a stage is the one that names its folder, before the one whose first number is its number", t => {
  // The project shop2: the first number of "### shop2-s3-pay" is 2, and the subheading is stage 3's.
  const rows = [1, 2, 3].map(n => `| ${n} | Outcome ${n} | ${n > 1 ? `stage ${n - 1}` : ""} | about 8 | C${n} | | \`shop2-s${n}-${SLUGS[n - 1]}\` |`);
  const { file } = folder(t, project({ order: "1 → 2", rows, carried: ["### shop2-s3-pay", "", "Dropped: the developer cut payments."] }), "shop2.project.md");
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; dropped: 3; next: 1"]);
});

test("problem: a Needs that names a stage no row has, a dropped stage, itself, or a stage that runs after it", t => {
  const { file, write } = folder(t, project({ order: "1 → 2", rows: [row(1), row(2, "stage 1 and stage 5")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its Needs names stage 5, and no row has that number: write the stage it needs"));
  write(project({ order: "1 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stages 1, 2")], carried: ["### Stage 2", "", "Dropped: not needed."] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 3: its Needs names stage 2, which is dropped: write what it needs now, since a stage that needs a dropped stage cannot start"));
  write(project({ order: "1 → 2", rows: [row(1), row(2, "stage 1, stage 2")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its Needs names the stage itself: write the stages it follows"));
  // A wrong order, and a cycle: one of two stages that need each other always runs first.
  write(project({ order: "1 → 3 → 2", rows: [row(1), row(2, "stage 1"), row(3, "stage 2")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 3: its Needs names stage 2, which runs after it in `Order:`: a stage runs after every stage it needs, so change its Needs or `Order:`"));
  write(project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 3"), row(3, "stage 2")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its Needs names stage 3, which runs after it in `Order:`: a stage runs after every stage it needs, so change its Needs or `Order:`"));
  // What a stage waits for outside is no stage, and neither is a number that follows another word.
  write(project({ order: "1 → 2", rows: [row(1, "the deploy of v3, 2 days after the audit"), row(2, "Stage 1; PR 412 of the API repo")] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; next: 1"]);
});

test("Needs and Criteria are the columns whose cells start with a stage and with a criterion, whatever another cell mentions", t => {
  // The Outcome says why its boundary is where it is, and the PRs where an item came from: both name stages and criteria.
  const full = (n, outcome, needs, prs, criteria) => `| ${n} | ${outcome} | ${needs} | ${prs} | ${criteria} | | \`${dir(n)}\` |`;
  const rows = [full(1, "The catalog is searchable; the cut is here because stage 3 waits for its deploy, and C9 is not part of it", "", "N1 Search (for C1, as stage 2 asked)", "C1"),
    full(2, "Orders are taken, which stage 3 and stage 9 build on", "stage 1", "N2 Orders, moved from stage 3 with C1", "C2"),
    full(3, "Payment works: stage 3 ends the thin path of C1", "stage 2", "N3 Pay, see stage 7", "C3")];
  const { file, write } = folder(t, project({ order: "1 → 2 → 3", rows }));
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 not started, 2 not started, 3 not started; next: 1"]);
  // A table whose Criteria cells start with no id has no column of criteria: a criterion in Needs is held against nothing.
  write(project({ order: "1 → 2", rows: [row(1, "", "search works"), row(2, "stage 1, C7", "an order is taken")] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; next: 1"]);
  // And one with no cell that starts with a stage has no column of needs.
  write(project({ order: "2 → 1", rows: [row(1, "after stage 2"), row(2, "the deploy; then stage 1")] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 2 → 1: 2 not started, 1 not started; next: 2, 1"]);
});

test("problem: a Needs that names a criterion which no stage it needs finishes", t => {
  // Stage 3 waits for C2 of stage 2. Then C2 moves to a new stage 4, right behind 2, and the Needs is left behind.
  const before = [row(1), row(2, "stage 1"), row(3, "stage 2, C2")];
  const { file, write } = folder(t, project({ order: "1 → 2 → 3", rows: before }));
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 not started, 2 not started, 3 not started; next: 1"]);
  const moved = [row(1), row(2, "stage 1", "C5"), row(3, "stage 2, C2"), row(4, "stage 2", "C2")];
  write(project({ order: "1 → 2 → 4 → 3", rows: moved }));
  assert.deepStrictEqual(check(file), refused("problem: stage 3: its Needs names C2, which stands in the Criteria of stage 4 now, and its Needs does not lead to that stage: write stage 4 in its Needs"));
  // Either way of writing it passes: the new stage alone, or the new stage with the criterion.
  for (const needs of ["stage 4", "stage 4, C2"]) {
    write(project({ order: "1 → 2 → 4 → 3", rows: [...moved.slice(0, 2), row(3, needs), moved[3]] }));
    assert.strictEqual(check(file)[0], 0, needs);
  }
  // A criterion of a stage that the named stage needs in turn is finished before it too.
  write(project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stage 2, C1")] }));
  assert.strictEqual(check(file)[0], 0);
  // A criterion that no row holds, and one that only the stage itself holds.
  write(project({ order: "1 → 2", rows: [row(1), row(2, "stage 1, C9")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its Needs names C9, and the Criteria of no stage hold it: write the stage that finishes what it waits for"));
  write(project({ order: "1 → 2", rows: [row(1), row(2, "stage 1, C2")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its Needs names C2, and the Criteria of no other stage hold it: write the stage that finishes what it waits for"));
  // A Needs that names no stage in words the script reads: the criterion is held against the stages before it in the order.
  write(project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 1"), row(3, "C2 of the second part")] }));
  assert.strictEqual(check(file)[0], 0);
  write(project({ order: "1 → 3 → 2", rows: [row(1), row(2, "stage 1"), row(3, "C2 of the second part")] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 3: its Needs names C2, which stands in the Criteria of stage 2 now, and its Needs does not lead to that stage: write stage 2 in its Needs"));
  // The criterion of a dropped stage is finished by nobody.
  write(project({ order: "1 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stage 1, C2")], carried: ["### Stage 2", "", "Dropped: not needed."] }));
  assert.deepStrictEqual(check(file), refused("problem: stage 3: its Needs names C2, and the Criteria of no stage hold it: write the stage that finishes what it waits for"));
});

test("problem: a criterion that the Criteria of two stages hold, a range included; a dropped stage holds none", t => {
  const { file, write } = folder(t, project({ order: "1 → 2 → 3", rows: [row(1, "", "C1, C2"), row(2, "stage 1", "C2 (the rest of it), C3"), row(3, "stage 2", "C4")] }));
  assert.deepStrictEqual(check(file), refused("problem: C2: the Criteria of stages 1 and 2 hold it: a criterion stands in one row, the stage's where its last item merges"));
  write(project({ order: "1 → 2 → 3", rows: [row(1, "", "C1-C3"), row(2, "stage 1", "C3–C5"), row(3, "stage 2", "C6")] }));
  assert.deepStrictEqual(check(file), refused("problem: C3: the Criteria of stages 1 and 2 hold it: a criterion stands in one row, the stage's where its last item merges"));
  // A move that was taken back: the row of the new stage stays, with the criterion, and the stage is dropped.
  write(project({ order: "1 → 2", rows: [row(1), row(2, "stage 1", "C2, C3"), row(3, "stage 2", "C3")], carried: ["### Stage 3", "", "Dropped: taken back"] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 not started, 2 not started; dropped: 3; next: 1"]);
  // C1 is no part of C11.
  write(project({ order: "1 → 2", rows: [row(1, "", "C1"), row(2, "stage 1", "C11")] }));
  assert.strictEqual(check(file)[0], 0);
});

test("problem: a stage that is running or closed while a stage it needs is not closed", t => {
  const { file, hub } = folder(t, three());
  hub(dir(2), "running");
  assert.deepStrictEqual(check(file), refused("problem: stage 2: it is running, and stage 1, which its Needs names, is not started: a stage starts once every stage it needs is closed, so write what it needs in fact, as the developer says"));
  hub(dir(1), "running");
  hub(dir(2), "closed");
  assert.deepStrictEqual(check(file), refused("problem: stage 2: it is closed, and stage 1, which its Needs names, is running: a stage starts once every stage it needs is closed, so write what it needs in fact, as the developer says"));
  hub(dir(1), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 closed, 3 not started; next: 3"]);
  // A needed stage whose state cannot be read is not known to be open: the warning stands, and nothing is refused.
  hub(dir(1), "not a state\n");
  assert.deepStrictEqual(check(file).slice(0, 2), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 not known, 2 closed, 3 not started; next: 3"]);
});

test("a file of an older version has no Order: line: it passes with the warning, and its stages run by number", t => {
  const { file, hub, write } = folder(t, project({ order: null, rows: [row(3, "stage 2"), row(1), row(2, "stage 1")] }));
  hub(dir(1), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order of their numbers 1 → 2 → 3: 1 closed, 2 not started, 3 not started; next: 2", NO_ORDER]);
  write(project({ order: null, rows: [row(1), row(2, "stage 3"), row(3, "stage 1")] }));
  assert.deepStrictEqual(check(file), [...refused("problem: stage 2: its Needs names stage 3, which runs after it by its number: a stage runs after every stage it needs, so change its Needs, or write a line `Order:` above the table"), NO_ORDER]);
  // A line Order: that is not above the table is not the table's.
  write(project({ order: null, rows: [row(1), row(2, "stage 1")], carried: ["Order: 2 → 1"] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order of their numbers 1 → 2: 1 closed, 2 not started; next: 2", NO_ORDER]);
});

test("--close asks for a verdict for each criterion of the row, under the stage's subheading", t => {
  const rows = [row(1), row(2, "stage 1", "C2, C3, C4"), row(3, "stage 2", "C5")];
  const { file, hub, write } = folder(t, project({ order: "1 → 2 → 3", rows, carried: ["### Stage 2", "", "- N7 was parked."] }));
  hub(dir(1), "closed");
  hub(dir(2), "running");
  const none = c => `problem: stage 2: --close: ${c} has no verdict under the stage's subheading in "Carried forward": write a bullet "- ${c}: met" or "- ${c}: left out: <the developer's words>", or move ${c} to the Criteria of the stage that finishes it`;
  assert.deepStrictEqual(check(file, "--close", "2"), refused(none("C2"), none("C3"), none("C4")));
  assert.strictEqual(check(file)[0], 0, "without --close the table is right");
  // The bullets, in the forms a hub writes them. One under another stage's subheading, or that is no bullet, is none.
  const lines = ["### Stage 1", "", "- C4: met", "", "### Stage 2", "", "- C2: met", "- **C3**: left out: \"not in this release\"", "C4: met", "- C4 is not met yet"];
  write(project({ order: "1 → 2 → 3", rows, carried: lines }));
  assert.deepStrictEqual(check(file, "--close", "2"), refused(none("C4")));
  write(project({ order: "1 → 2 → 3", rows, carried: [...lines, "* `C4` — Met, with N9"] }));
  assert.deepStrictEqual(check(file, "--close", "2"), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 running, 3 not started; stage 2 can close: each of its 3 criteria has a verdict; next: 3, once stage 2 is closed"]);
  // "not met" is no verdict: the developer leaves a criterion out, or it moves.
  write(project({ order: "1 → 2 → 3", rows, carried: ["### Stage 2", "", "- C2: met", "- C3: met", "- C4: not met"] }));
  assert.deepStrictEqual(check(file, "--close", "2"), refused(none("C4")));
  // A criterion that moved is in the row it moved to. While this row still holds it, the bullet is no verdict.
  write(project({ order: "1 → 2 → 3", rows, carried: ["### Stage 2", "", "- C2: met", "- C3: met", "- C4: moved to stage 3"] }));
  assert.deepStrictEqual(check(file, "--close", "2"), refused('problem: stage 2: --close: C4 is "moved to stage 3" under its subheading in "Carried forward", and its own row still holds C4: write C4 into the Criteria of the row it moved to and take it out of this row\'s'));
  write(project({ order: "1 → 2 → 3", rows: [rows[0], row(2, "stage 1", "C2, C3"), row(3, "stage 2", "C4, C5")], carried: ["### Stage 2", "", "- C2: met", "- C3: met", "- C4: moved to stage 3"] }));
  assert.deepStrictEqual(check(file, "--close", "2"), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 running, 3 not started; stage 2 can close: each of its 2 criteria has a verdict; next: 3, once stage 2 is closed"]);
  // A row that no stage has, a row with no criterion, and the last stage.
  assert.deepStrictEqual(check(file, "--close", "9"), refused("problem: stage 9: --close: no row has that number"));
  write(project({ order: "1 → 2", rows: [row(1), row(2, "stage 1", "")], carried: [] }));
  assert.deepStrictEqual(check(file, "--close", "2"), [0, "ok: 2 stages in the order 1 → 2: 1 closed, 2 running; stage 2 can close: its row holds no criterion; next: none: no stage is left to start, once stage 2 is closed"]);
  // A problem of the table stands beside the ones of the close.
  write(project({ order: "1 → 2 → 3", rows: [row(1), row(2, "stage 1"), row(3, "stage 2, C9")], carried: [] }));
  assert.deepStrictEqual(check(file, "--close", "2"), refused("problem: stage 3: its Needs names C9, and the Criteria of no stage hold it: write the stage that finishes what it waits for", none("C2")));
});

// The case behind the experiment (tests/canary-stage-review.test.cjs replays its counts): five stages, and stage 2 puts a new
// stage 6 right behind itself, which takes C11.
const replay = needs3 => project({ order: "1 → 2 → 6 → 3 → 4 → 5", carried: ["### Stage 2", "", "- CUT-1: N3 splits in eight; the tail is stage 6."],
  rows: [row(1, "", "C1, C2"), row(2, "stage 1", "C3-C10"), row(3, needs3, "C12, C13"), row(4, "stage 3", "C14"), row(5, "stage 4", "C15"), row(6, "stage 2", "C11")] });

test("the real case: stage 3 still needs \"stage 2, C11\" after C11 moved to the new stage 6, and is refused until it names stage 6", t => {
  const { file, hub } = folder(t, replay("stage 2, C11"));
  hub(dir(1), "closed");
  hub(dir(2), "running");
  assert.deepStrictEqual(check(file), refused("problem: stage 3: its Needs names C11, which stands in the Criteria of stage 6 now, and its Needs does not lead to that stage: write stage 6 in its Needs"));
  fs.writeFileSync(file, replay("stage 6"));
  assert.deepStrictEqual(check(file), [0, "ok: 6 stages in the order 1 → 2 → 6 → 3 → 4 → 5: 1 closed, 2 running, 6 not started, 3 not started, 4 not started, 5 not started; next: none while stage 2 runs"]);
  // Stage 2 closes: the new stage is the one that starts, not stage 3.
  const verdicts = Array.from({ length: 8 }, (_, k) => `- C${k + 3}: met`);
  fs.writeFileSync(file, replay("stage 6").replace("### Stage 2\n", `### Stage 2\n\n${verdicts.join("\n")}`));
  assert.deepStrictEqual(check(file, "--close", "2"), [0, "ok: 6 stages in the order 1 → 2 → 6 → 3 → 4 → 5: 1 closed, 2 running, 6 not started, 3 not started, 4 not started, 5 not started; stage 2 can close: each of its 8 criteria has a verdict; next: 6, once stage 2 is closed"]);
  hub(dir(2), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 6 stages in the order 1 → 2 → 6 → 3 → 4 → 5: 1 closed, 2 closed, 6 not started, 3 not started, 4 not started, 5 not started; next: 6"]);
  // The same file as a hub of an older version would leave it, with the Needs behind: stage 3 would start before stage 6.
  fs.writeFileSync(file, replay("stage 2, C11"));
  assert.deepStrictEqual(check(file)[0], 1);
});

test("the table is found by what its cells hold: headings in Korean, CRLF and a BOM, escaped pipes, two tables", t => {
  // The columns in another order too: the folder first, the number last.
  const head = ["| 허브 폴더 | 결과 | 선행 | PR | 완료 기준 | 번호 |", "|---|---|---|---|---|---|"];
  const ko = (n, needs, criteria) => `| \`${dir(n)}\` | 결과 ${n} | ${needs} | 약 8개 | ${criteria} | ${n} |`;
  const { file, hub, write } = folder(t, project({ order: "1 → 3 → 2", rows: [ko(1, "", "C1"), ko(2, "stage 3", "C2"), ko(3, "stage 1, C1", "C3")], head }));
  hub(dir(1), "closed");
  assert.deepStrictEqual(check(file), [0, "ok: 3 stages in the order 1 → 3 → 2: 1 closed, 3 not started, 2 not started; next: 3"]);
  write(project({ order: "1 → 3 → 2", rows: [ko(1, "", "C1"), ko(2, "stage 3, C9", "C2"), ko(3, "stage 1", "C3")], head }));
  assert.deepStrictEqual(check(file), refused("problem: stage 2: its Needs names C9, and the Criteria of no stage hold it: write the stage that finishes what it waits for"));
  // A Needs that names its stages in Korean is not read, and nothing is refused for it.
  write(project({ order: "1 → 2", rows: [ko(1, "", "C1"), ko(2, "1단계", "C2")], head }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 closed, 2 not started; next: 2"]);

  // CRLF and a BOM, as an editor on another system saves the file.
  const crlf = `\uFEFF${three({ carried: ["### Stage 1", "", "- C1: met"] }).replace(/\n/g, "\r\n")}`;
  write(crlf);
  assert.deepStrictEqual(check(file, "--close", "1"), [0, "ok: 3 stages in the order 1 → 2 → 3: 1 closed, 2 not started, 3 not started; stage 1 can close: its criterion has a verdict; next: 2"]);
  const bare = folder(t, `\uFEFFOrder: 2 → 1\r\n\r\n${[...HEAD, row(1, "stage 2"), row(2)].join("\r\n")}\r\n`);
  assert.deepStrictEqual(check(bare.file), [0, "ok: 2 stages in the order 2 → 1: 2 not started, 1 not started; next: 2"], "the BOM stands before Order: on the first line");

  // An escaped pipe is part of its cell.
  write(project({ order: "1 → 2", rows: ["| 1 | Search \\| filter | | N1 a \\| b | C1 | | `shop-s1-catalog` |", row(2, "stage 1")] }));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 closed, 2 not started; next: 2"]);

  // Two tables: the one of the spec, which names criteria and numbers too, and the stages'. And one more after it.
  const spec = ["| # | Criterion | Stage |", "|---|---|---|", "| 1 | C1 search works | stage 1 |", "| 2 | C2 an order is taken | stage 9 |", ""];
  const after = ["| Folder | Note |", "|---|---|", "| `shop-s7-old` | C1 and C2 came from here |"];
  write(["Status: open", "", "## Spec", "", ...spec, "## Stages", "", "Order: 1 → 2", "", ...HEAD, row(1), row(2, "stage 1"), "", "## Carried forward", "", ...after, ""].join("\n"));
  assert.deepStrictEqual(check(file), [0, "ok: 2 stages in the order 1 → 2: 1 closed, 2 not started; next: 2"]);
});

test("it reads only: nothing in the folder changes, and no file of a hub is run", t => {
  const { top, file, hub } = folder(t, three());
  const mark = path.join(top, "ran.txt");
  hub(dir(1), `require("node:fs").writeFileSync(${JSON.stringify(mark)}, "x");\nwindow.HUB_STATE = { closed: true };\n`);
  hub(dir(2), `window.HUB_STATE = { get closed() { require("node:fs").writeFileSync(${JSON.stringify(mark)}, "x"); return true; } };\n`);
  const list = () => fs.readdirSync(top, { recursive: true }).sort().map(f => { const s = fs.statSync(path.join(top, f)); return `${f} ${s.size} ${s.mtimeMs}`; });
  const before = list();
  for (const args of [[file], [file, "--close", "1"], [file, "--close", "2"]]) run(args);
  assert.deepStrictEqual(list(), before);
  assert.ok(!fs.existsSync(mark));
});

test("odd inputs never throw: each ends with one of the three first lines", async t => {
  const { top, file, write } = folder(t);
  const big = Array.from({ length: 400 }, (_, k) => row(k + 1, k ? `stage ${k}, C${k}` : "", `C${k + 1}`, `shop-s${k + 1}-p${k + 1}`));
  const odd = ["|", "||||", "| | |\n| | |", "|---|---|", "| 1 |", "| `shop-s1-a` |", "| 1 | `shop-s1-a` |\n| 1 | `shop-s1-a` |", "Order:\n\n| 1 | `shop-s1-a` |", "Order: → → →\n\n| 1 | C1 | `shop-s1-a` |",
    "Order: 99999999999999999999\n\n| 99999999999999999999 | stage 99999999999999999999 | C99999999999999999999 | `shop-s99999999999999999999-a` |",
    "| 0 | stage 0, C0 | C0-C999999999 | `shop-s0-a` |", "| 1 | stage 1 | C1-C1 | `shop-s1-a` |\n\n## Carried forward\n### \n- C1\n###\nDropped:",
    "| 1 | stages 1, 2 and 3 or 4 & 5 / 6 + 7 | `shop-s1-a` |", "| 1 | \\| | \\\\| | `shop-s1-a` |", "| 1 | `../../etc` |\n| 2 | `shop-s2-a` |", "| 1 | `shop-s1-a/../..` | C1 |\n| 2 | `shop-s2-a` | C2 |",
    "\u0000\u0001| 1 | \u0000 | `shop-s1-a` |", "| 1 | `shop-s1-a` |\r| 2 | `shop-s2-b` |", "## Carried forward\n## Carried forward\n| 1 | `shop-s1-a` |", "\uFEFF\uFEFF| 1 | `shop-s1-a` |",
    `| 1 | ${"C1, ".repeat(5000)} | \`shop-s1-a\` |`, `| 1 | ${"stage 1 ".repeat(5000)} | \`shop-s1-a\` |`, `| 1 | ${"|".repeat(5000)}\n| 2 | \`shop-s2-a\` |`, project({ order: Array.from({ length: 400 }, (_, k) => k + 1).join(" → "), rows: big }),
    project({ order: "1 → 2", rows: [row(1, "stage 2"), row(2, "stage 1")] }), "| ١ | `shop-s1-a` |", "| 1.5 | `shop-s1-a` |\n| -1 | `shop-s2-a` |\n| 1e3 | `shop-s3-a` |"];
  // Every input under the usual name, and three of them under names that are no project file's. Each in a folder of its
  // own, so that the runs go side by side.
  const runs = [];
  for (const name of ["shop.project.md", "x", ".project.md", "a b\u0007.project.md"]) for (const [k, text] of odd.entries()) {
    if (name !== "shop.project.md" && ![5, 6, 9].includes(k)) continue;
    const at = path.join(top, `${runs.length}`, name);
    fs.mkdirSync(path.dirname(at));
    fs.writeFileSync(at, text);
    for (const args of [[at], [at, "--close", "1"], [at, "--close", "999999999"]]) runs.push(later(args).then(r => {
      const where = `${JSON.stringify(name)}, input ${k}, ${args.slice(1).join(" ")}`;
      assert.ok([0, 1, 2].includes(r.code), `${where}: exit ${r.code}`);
      assert.strictEqual(r.err, "", where);
      assert.match(r.out[0] || "", r.code === 0 ? /^ok: / : r.code === 1 ? /^refused: \d+ problems? in / : /^cannot check: /, where);
      for (const l of r.out.slice(1)) assert.match(l, r.code === 1 ? /^(problem|warn): / : /^warn: /, where);
      assert.ok(r.code !== 1 || r.out.filter(l => l.startsWith("problem: ")).length === Number(/\d+/.exec(r.out[0])[0]), `${where}: the count of problems`);
      assert.ok(r.out.every(l => !/[\u0000-\u001f\u007f]/.test(l)), `${where}: a control character in a line`);
    }));
  }
  await Promise.all(runs);
  // No path of this machine in what it prints: a file is named by its own name.
  write(three());
  assert.ok(run([file]).out.every(l => !l.includes(top)));
});

test("stageplan.cjs reads the table for it: the columns by their cells, and the subheadings of Carried forward", () => {
  const plan = require(path.join(HUB, "scripts", "stageplan.cjs"));
  const T = plan.sheet(three());
  assert.deepStrictEqual(T.rows.map(r => [r.n, r.folder, r.num, r.col]), [[1, "shop-s1-catalog", 0, 6], [2, "shop-s2-orders", 0, 6], [3, "shop-s3-pay", 0, 6]]);
  assert.deepStrictEqual(plan.order(T.above), [1, 2, 3]);
  assert.deepStrictEqual(T.unnumbered, []);
  assert.deepStrictEqual(plan.sheet("No table here.\n"), { why: "it holds no table" });
  assert.deepStrictEqual(plan.sheet("| a | b |\n|---|---|\n| 1 | 2 |\n"), { above: [], rows: [], unnumbered: [] });
  const notes = plan.carried(three({ carried: ["before any subheading", "### Stage 2", "- one", "### shop-s3-pay and the rest", "Dropped: cut", "### Stage 2 again", "- two"] }), T.rows);
  assert.deepStrictEqual([...notes].map(([n, lines]) => [n, lines.filter(Boolean)]), [[2, ["- one", "- two"]], [3, ["Dropped: cut"]]]);
  assert.ok(plan.saysDropped(notes.get(3)) && !plan.saysDropped(notes.get(2)) && !plan.saysDropped(notes.get(1)));
});

test("the script is one text for both channels, and writes and runs nothing", () => {
  const src = fs.readFileSync(SCRIPT, "utf8");
  for (const f of ["stagecheck.cjs", "stageplan.cjs"]) assert.strictEqual(fs.readFileSync(path.join(STABLE, "scripts", f), "utf8"), fs.readFileSync(path.join(HUB, "scripts", f), "utf8"), f);
  assert.doesNotMatch(src, /writeFile|appendFile|mkdir|rmSync|unlink|rename|child_process|node:vm|\brun\(/);
  assert.match(src, /^const \{ topFields, skip \} = require\("\.\/statefile\.cjs"\);$/m);
  assert.match(src, /^const plan = require\("\.\/stageplan\.cjs"\);$/m);
});

// The text of staging.md, in the preview's copy, under one `## ` heading, and under one `### ` heading of "Stage review".
const staging = fs.readFileSync(path.join(HUB, "references", "staging.md"), "utf8");
const section = title => staging.split(`\n## ${title}\n`)[1].split("\n## ")[0];
const part = title => section("Stage review").split(`\n### ${title}\n`)[1].split("\n### ")[0];
const RUN = "`node <this skill's folder>/scripts/stagecheck.cjs <project file>`";

test("each place where a hub changes the table, starts from it or closes by it names the script", () => {
  // The project file: what the script checks, and the two forms it reads in Needs.
  assert.ok(section("The project file").split("\n").includes(`${RUN} checks the table's form and prints each stage's state: it reads a stage in Needs as \`stage <n>\`, a criterion as \`C<n>\`, and never a heading.`));
  // Starting a stage: before the folder, and only a stage the next: part names.
  const begin = section("Starting a stage").split("\n"), first = begin.indexOf(`Before you build a stage's folder, run ${RUN}, and start only a stage that its \`next:\` part names: on a \`problem:\`, fix the project file first, and never start from a refused one.`);
  assert.ok(first > 0 && begin[first - 1] === "" && begin[first + 1] === "", "a paragraph of its own");
  assert.ok(first < begin.findIndex(l => l.startsWith("1. ")), "before the steps that build the folder");
  // Moving the items: after the project file and before the items leave state.js.
  const move = part("Moving the items").split("\n"), then = move.indexOf(`   Then run ${RUN}: a \`problem:\` is a line the move left behind, so fix the project file, and never go on from a refused one.`);
  assert.ok(then > 0 && move[then - 1] === "" && move[then + 1].startsWith("3. **Remove the items from `state.js`**"), "between step 2 and step 3");
  assert.ok(move[then - 2].startsWith('   - "Carried forward", under this stage\'s subheading'), "behind the last line of step 2");
  // Taking a move back: after its step for the project file and before the mark goes.
  const back = part("Taking a move back").split("\n"), again = back.indexOf("   Then run `scripts/stagecheck.cjs <project file>` as step 2 of the move does, and fix each `problem:` before you remove the mark.");
  assert.ok(again > 0 && back[again - 1].startsWith("3. **The project file:**") && back[again + 1] === "4. Remove the mark.");
  // Closing a stage: the form of a verdict, and the check before closed: true.
  const close = section("Closing a stage").split("\n");
  assert.ok(close.includes("Write each verdict as a bullet of its own that starts with the criterion's id: `- C4: met`, `- C7: left out: <the developer's words>`, `- C9: moved to stage 4`."));
  assert.ok(close.includes("A criterion that moved stands in the Criteria of the row it moved to and no longer in this row's, so the check asks for no bullet of it."));
  assert.ok(close.includes(`${RUN.slice(0, -1)} --close <n>\` with this stage's number, and set \`closed: true\` only after its \`ok:\`, whose \`next:\` part names the stages that can start then: on a \`problem:\`, fix the project file and run it again.`.replace(/^/, "Then run ")));
  // The hand-over between two stages: what can start, and what is left, before the question of the close.
  const next = close.findIndex(l => l.startsWith("**Going on with the next stage.**") && l.includes("run `stagecheck.cjs <project file> --close <n>` before the question of the close"));
  assert.ok(next > 0 && next < close.findIndex(l => l.startsWith("Then run ")), "before the check of the close");
  // What it said is old by the time a session is launched or the document is written: each asks again.
  for (const [lead, again] of [["- **`next:` names stages.**", "Right before each launch, a retry included, run `stagecheck.cjs <project file> --close <n>` again"], ["- **With `close`**", "Before `handover.cjs` writes the document, run `stagecheck.cjs` again"]]) assert.ok(close.find(l => l.startsWith(lead))?.includes(again), again);
  assert.strictEqual(staging.split("stagecheck.cjs").length - 1, 8, "eight places, each once");
});

test("the forms the text gives are the ones the script reads", t => {
  // The bullets of "Closing a stage", as written there, and the Needs of "Moving the items": "stage 2, C11" becomes "stage 6".
  const rows = [row(1), row(2, "stage 1", "C4, C7"), row(3, "stage 2", "C9")];
  const { file, hub } = folder(t, project({ order: "1 → 2 → 3", rows, carried: ["### Stage 2", "", "- C4: met", "- C7: left out: <the developer's words>", "- C9: moved to stage 3"] }));
  hub(dir(1), "closed");
  hub(dir(2), "running");
  assert.strictEqual(check(file, "--close", "2")[0], 0);
  assert.match(part("Moving the items"), /"stage 2, C11" becomes "stage 6"/);
  // What the script prints names the text a hub reads for the form.
  assert.match(fs.readFileSync(SCRIPT, "utf8"), /references\/staging\.md, "The project file"/);
});
