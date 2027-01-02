// Keeps true: archive.cjs moves exactly a merged item's fields (its stub stays in its lane), the answered decisions about
// merged items, and their done worker rows out of state.js into archive.js, and nothing while a page in the hub folder
// does not read archive.js; a second run changes nothing; a field set on a
// stub wins; a run cut short adds no second copy; it refuses without touching either file when it cannot be sure; and
// dashboard.html draws the same page from the two files as it drew from state.js alone.
require("./git-env.cjs");
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const HUB = path.join(ROOT, "skills", "hub");
const SCRIPT = path.join(HUB, "scripts", "archive.cjs");
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const KEEP = ["id", "title", "status", "phases", "pr", "repo", "after"];
const PAGES = ["dashboard.html", "walkthrough.html", "sync.cjs"];
const pick = (o, keys) => Object.fromEntries(Object.keys(o).filter(k => keys.includes(k)).map(k => [k, o[k]]));
const omit = (o, keys) => Object.fromEntries(Object.keys(o).filter(k => !keys.includes(k)).map(k => [k, o[k]]));

// A merged item with every kind of field a real one carries, in the order a hub writes them.
const mergedItem = (id, more = {}) => ({
  id, title: `Title ${id}`, status: "merged", phases: 8, done: `What ${id} delivered.`, base: "main", risk: ["migration"],
  branch: `feat/${id.toLowerCase()}`, pr: Number(id.replace(/\D/g, "")) || 1, prUrl: `https://github.com/o/r/pull/${id}`, head: "d4e5f6a",
  reviewRound: 2, reviewedDiff: "0f1e2d3c", walkDiff: "0f1e2d3c", ext: "Merged after the stage check", walkthrough: `${id}-w2`, walkApproved: `${id}-w2`,
  overruled: ["a finding — why"], mergeSha: "abcdef1234567", ...more
});
const row = (item, tone, more = {}) => ({ lane: "Base", item, worktree: `wt-${item.toLowerCase()}`, state: tone === "done" ? "Cleaned up" : "Working", tone,
  dispatch: `ctx_${item.toLowerCase()}`, path: `/w/wt-${item.toLowerCase()}`, ...more });

// M1, M3, M5: merged with no live worker. M2: merged, its worker still live. M4: merged with nothing but stub fields.
function sample() {
  return {
    title: "Notify", owner: "Dev", updatedAt: "2026-11-13 11:50", baseSha: "a1b2c3d", workerCap: 2, repo: "o/r", v: 2, lang: "en", closed: false,
    ask: "", needs: [], summary: ["One fact."], refs: [{ label: "Rules", href: "https://example.com/rules" }],
    workers: [row("M1", "done", { model: "m", effort: "high" }), row("M3", "done"), row("P1", "done"), row("A1", "active"), row("M2", "support")],
    lanes: [
      { name: "Earlier (another owner)", countsAsPr: false, items: [{ id: "M4", title: "Title M4", status: "merged", phases: 8, pr: 30 }] },
      { name: "Base lane", countsAsPr: true, items: [
        mergedItem("M1"), mergedItem("M2", { status: "merged" }), mergedItem("M3", { repo: "o/other", after: ["M4"] }),
        { id: "A1", title: "Title A1", status: "active", phases: 2, done: "Half way.", base: "feat/m3", branch: "feat/a1", after: ["M1"] }
      ] },
      { name: "On hold", countsAsPr: false, items: [{ id: "P1", title: "Title P1", status: "todo", phases: 1, ext: "On hold. The branches are kept." }] },
      { name: "UI lane", countsAsPr: true, items: [mergedItem("M5"), { id: "U1", title: "Title U1", status: "todo", phases: 0, after: ["M5"] }] }
    ],
    decisions: [
      { id: "K1", status: "answered", text: "Stage check before merging M1 at M1-w2", answer: "checked", items: ["M1"] },
      { id: "K2", status: "answered", text: "Stage check for M3 and M4", answer: "checked", items: ["M3", "M4"] },
      { id: "H1", by: "hub", status: "answered", text: "Short text?", answer: "short", items: ["M5"] },
      { id: "Q1", status: "open", text: "Default off?", options: ["off", "on"], recommend: "off", items: ["M1"] },
      { id: "Q2", status: "watching", text: "Checking.", items: ["M1"] },
      { id: "Q3", status: "answered", text: "Who merges?", answer: "hub" },
      { id: "Q4", status: "answered", text: "Both?", answer: "yes", items: ["M1", "M2"] },
      { id: "Q5", status: "answered", text: "Empty?", answer: "yes", items: [] },
      { id: "Q6", status: "answered", text: "A string?", answer: "yes", items: "M1" },
      { id: "Q7", status: "answered", text: "Gone?", answer: "yes", items: ["GONE"] },
      { id: "Q8", status: "answered", text: "Parked with P1", answer: "later", items: ["P1"] },
      // The record that the developer was told what High allows names no item, so it never moves: a resume reads it.
      { id: "HIGH-TOLD", status: "answered", by: "hub", text: "Told the developer what High allows", answer: "workers run without prompts" }
    ],
    log: ["11:50 · M5 merged", "11:40 · started"]
  };
}
// P1 is on hold, not merged: its done row stays, since a replacement worker is chosen from an item's rows.
const MOVED_ITEMS = ["M1", "M3", "M5"], MOVED_DECISIONS = ["K1", "K2", "H1"];
const movedRow = w => w.tone === "done" && ["M1", "M3"].includes(w.item);

const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "archive-")); dirs.push(d); return d; };
const text = (S, head = "") => `${head}window.HUB_STATE = ${JSON.stringify(S, null, 2)};\n`;
function hub(stateJs, archiveJs) {
  const dir = tmp();
  if (stateJs !== null) fs.writeFileSync(path.join(dir, "state.js"), stateJs);
  if (archiveJs !== undefined) fs.writeFileSync(path.join(dir, "archive.js"), archiveJs);
  for (const f of PAGES) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f)); // what a resume copies
  return dir;
}
// The folder's files other than the pages hub() copies.
function own(dir) {
  return fs.readdirSync(dir).filter(f => !PAGES.includes(f)).sort();
}
const run = dir => {
  const r = spawnSync(process.execPath, [SCRIPT, dir], { encoding: "utf8", timeout: 20000 });
  return { status: r.status, stdout: r.stdout };
};
const file = (dir, f) => path.join(dir, f);
const bytes = (dir, f) => fs.existsSync(file(dir, f)) ? fs.readFileSync(file(dir, f)) : null;
function load(dir, f, global) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file(dir, f), "utf8"), ctx, { timeout: 1000 });
  return JSON.parse(JSON.stringify(ctx.window[global]));
}
const state = dir => load(dir, "state.js", "HUB_STATE");
const archive = dir => load(dir, "archive.js", "HUB_ARCHIVE");
const nodeCheck = f => spawnSync(process.execPath, ["--check", f], { encoding: "utf8" }).status;

test("moves exactly the merged items' fields, the answered decisions about them, and their done worker rows", () => {
  const S = sample();
  const dir = hub(text(S));
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.strictEqual(r.stdout, "ok: moved 3 items, 3 decisions, and 2 worker rows to archive.js\n");
  const now = state(dir), A = archive(dir);
  const items = S.lanes.flatMap(l => l.items);
  const expected = { ...S,
    lanes: S.lanes.map(l => ({ ...l, items: l.items.map(i => MOVED_ITEMS.includes(i.id) ? pick(i, KEEP) : i) })),
    decisions: S.decisions.filter(d => !MOVED_DECISIONS.includes(d.id)),
    workers: S.workers.filter(w => !movedRow(w)) };
  assert.deepStrictEqual(now, expected);
  assert.deepStrictEqual(Object.keys(now), Object.keys(S), "the top keys keep their order");
  // A stub keeps the kept fields it had, in their order, and gains none.
  assert.deepStrictEqual(Object.keys(now.lanes[1].items[2]), ["id", "title", "status", "phases", "pr", "repo", "after"]);
  assert.deepStrictEqual(Object.keys(now.lanes[1].items[0]), ["id", "title", "status", "phases", "pr"]);
  assert.deepStrictEqual(A, {
    items: Object.fromEntries(MOVED_ITEMS.map(id => [id, omit(items.find(i => i.id === id), KEEP)])),
    decisions: S.decisions.filter(d => MOVED_DECISIONS.includes(d.id)),
    workers: S.workers.filter(movedRow)
  });
  assert.strictEqual(nodeCheck(file(dir, "state.js")), 0);
  assert.strictEqual(nodeCheck(file(dir, "archive.js")), 0);
  assert.match(fs.readFileSync(file(dir, "archive.js"), "utf8"), /^\/\* Hub archive: [^]*Only archive\.cjs writes this file[^]*\*\/\nwindow\.HUB_ARCHIVE = \{\n/);
  assert.deepStrictEqual(own(dir), ["archive.js", "state.js"]);
});

test("a merged item whose worker is still live, and every decision that names something else, stay", () => {
  const dir = hub(text(sample()));
  assert.strictEqual(run(dir).status, 0);
  const now = state(dir), A = archive(dir);
  assert.deepStrictEqual(now.lanes[1].items[1], sample().lanes[1].items[1], "M2 keeps every field while its support worker lives");
  assert.ok(!("M2" in A.items));
  assert.deepStrictEqual(now.decisions.map(d => d.id), ["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "HIGH-TOLD"]);
  assert.deepStrictEqual(now.workers.map(w => w.item), ["P1", "A1", "M2"], "P1 is not merged: its done row stays with it");
});

test("state.js is written with its leading comment, one record per line, and its own line ends", () => {
  const S = sample();
  const head = "/* Hub dashboard state. 한글 주석도 그대로 남습니다. */\n";
  const dir = hub(text({ ...S, title: "알림 설정" }, head).replace(/\n/g, "\r\n"));
  assert.strictEqual(run(dir).status, 0);
  const out = fs.readFileSync(file(dir, "state.js"), "utf8");
  assert.ok(out.startsWith("/* Hub dashboard state. 한글 주석도 그대로 남습니다. */\r\nwindow.HUB_STATE = {\r\n"), out.slice(0, 120));
  assert.ok(!/[^\r]\n/.test(out), "every line ends in CRLF");
  assert.ok(out.includes('  "title": "알림 설정",'), "non-ASCII text stays as it is");
  const lines = out.split("\r\n");
  // Each worker, each decision, each lane's item, and each log line is one line.
  assert.ok(lines.includes(`    ${JSON.stringify(S.workers.find(w => w.item === "A1"))},`));
  assert.ok(lines.includes(`    ${JSON.stringify(S.decisions.find(d => d.id === "Q1"))},`));
  assert.ok(lines.includes(`      ${JSON.stringify(S.lanes[1].items[3])}`));
  assert.ok(lines.includes('    {"name":"Base lane","countsAsPr":true,"items":['));
  assert.ok(lines.includes(`    ${JSON.stringify(S.log[0])},`));
  assert.ok(lines.includes('  "needs": [],'));
  assert.ok(fs.readFileSync(file(dir, "archive.js"), "utf8").includes("\r\n"));
});

test("the template's state.js keeps its header comment and loses only what moved", () => {
  const tpl = fs.readFileSync(path.join(HUB, "templates", "state.js"), "utf8");
  const dir = hub(tpl);
  const before = state(dir);
  const r = run(dir);
  assert.strictEqual(r.stdout, "ok: moved 1 item, 0 decisions, and 0 worker rows to archive.js\n");
  const out = fs.readFileSync(file(dir, "state.js"), "utf8");
  assert.ok(out.startsWith(tpl.slice(0, tpl.indexOf("*/") + 2) + "\nwindow.HUB_STATE = {\n"));
  assert.strictEqual((out.match(/\/\*|\/\//g) || []).length - (out.match(/https:\/\//g) || []).length, 1, "only the header comment is left");
  const P30 = before.lanes[0].items[0];
  assert.deepStrictEqual(state(dir), { ...before, lanes: [{ ...before.lanes[0], items: [omit(P30, ["prUrl"])] }, ...before.lanes.slice(1)] });
  assert.deepStrictEqual(archive(dir), { items: { P30: { prUrl: P30.prUrl } }, decisions: [], workers: [] });
});

test("a second run changes no byte of either file", () => {
  const dir = hub(text(sample()));
  assert.strictEqual(run(dir).status, 0);
  const s = bytes(dir, "state.js"), a = bytes(dir, "archive.js");
  const r = run(dir);
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.stdout, "ok: nothing to move\n");
  assert.ok(bytes(dir, "state.js").equals(s));
  assert.ok(bytes(dir, "archive.js").equals(a));
});

test("with nothing to move, neither file changes and no archive.js appears", () => {
  const S = sample();
  const none = { ...S, workers: S.workers.filter(w => w.tone !== "done"), decisions: S.decisions.filter(d => !MOVED_DECISIONS.includes(d.id)),
    lanes: S.lanes.map(l => ({ ...l, items: l.items.filter(i => !MOVED_ITEMS.includes(i.id)) })) };
  // Template-style text with comments, which a rewrite would lose.
  const src = "/* head */\nwindow.HUB_STATE = " + JSON.stringify(none, null, 1).replace("{\n", "{\n // a note inside\n") + ";\n";
  for (const archiveJs of [undefined, "window.HUB_ARCHIVE = { items: {}, decisions: [], workers: [] };\n"]) {
    const dir = hub(src, archiveJs);
    const r = run(dir);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.stdout, "ok: nothing to move\n");
    assert.strictEqual(fs.readFileSync(file(dir, "state.js"), "utf8"), src);
    if (archiveJs === undefined) assert.deepStrictEqual(own(dir), ["state.js"]);
    else assert.strictEqual(fs.readFileSync(file(dir, "archive.js"), "utf8"), archiveJs);
  }
});

test("state wins: a field set on a stub replaces the archived value on the next run, and shows on the page until then", async () => {
  const dir = hub(text(sample()));
  assert.strictEqual(run(dir).status, 0);
  const shown = await draw(dir);
  const S = state(dir);
  const M1 = S.lanes[1].items[0];
  Object.assign(M1, { mergeSha: "1234567fedcba", ext: "Reverted and merged again" });
  fs.writeFileSync(file(dir, "state.js"), text(S));
  const page = await draw(dir);
  const times = (s, x) => s.split(x).length - 1;
  assert.ok(page.includes("1234567") && times(page, "abcdef1") === times(shown, "abcdef1") - 1, "M1's card shows the stub's mergeSha");
  assert.ok(page.includes("Reverted and merged again"));
  assert.strictEqual(times(page, "Merged after the stage check"), times(shown, "Merged after the stage check") - 1, "and the stub's ext");
  const r = run(dir);
  assert.strictEqual(r.stdout, "ok: moved 1 item, 0 decisions, and 0 worker rows to archive.js\n");
  const A = archive(dir);
  assert.strictEqual(A.items.M1.mergeSha, "1234567fedcba");
  assert.strictEqual(A.items.M1.ext, "Reverted and merged again");
  assert.deepStrictEqual(Object.keys(A.items.M1), Object.keys(omit(mergedItem("M1"), KEEP)), "a replaced field keeps its place");
  assert.deepStrictEqual(state(dir).lanes[1].items[0], pick(mergedItem("M1"), KEEP));
  assert.strictEqual(await draw(dir), page);
});

test("a run cut short after archive.js was written adds no second copy on the next run", () => {
  const src = text(sample());
  const done = hub(src);
  assert.strictEqual(run(done).status, 0);
  // archive.js renamed into place, state.js not: the moved entries are in both files.
  const dir = hub(src, fs.readFileSync(file(done, "archive.js"), "utf8"));
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stdout);
  assert.strictEqual(r.stdout, "ok: moved 3 items, 3 decisions, and 2 worker rows to archive.js\n");
  assert.ok(bytes(dir, "archive.js").equals(bytes(done, "archive.js")));
  assert.ok(bytes(dir, "state.js").equals(bytes(done, "state.js")));
});

test("a later run adds the newly moved entries after the archived ones", () => {
  const dir = hub(text(sample()));
  assert.strictEqual(run(dir).status, 0);
  const S = state(dir);
  S.workers.find(w => w.item === "M2").tone = "done";
  S.workers.push(row("N9", "done"));
  fs.writeFileSync(file(dir, "state.js"), text(S));
  const r = run(dir);
  // N9 is in no lane, so it is not a merged item: its done row stays.
  assert.strictEqual(r.stdout, "ok: moved 1 item, 1 decision, and 1 worker row to archive.js\n");
  const A = archive(dir);
  assert.deepStrictEqual(Object.keys(A.items), ["M1", "M3", "M5", "M2"]);
  assert.deepStrictEqual(A.decisions.map(d => d.id), ["K1", "K2", "H1", "Q4"]);
  assert.deepStrictEqual(A.workers.map(w => w.item), ["M1", "M3", "M2"]);
  assert.deepStrictEqual(state(dir).workers.map(w => w.item), ["P1", "A1", "N9"]);
});

test("it moves nothing while a page in the hub folder does not read archive.js, and every template reads it", () => {
  // A skill update that the hub has not resumed under leaves the old pages, which would drop what moved.
  for (const f of PAGES) assert.ok(fs.readFileSync(path.join(HUB, "templates", f), "utf8").includes("archive.js"), `templates/${f} reads archive.js`);
  const src = text(sample());
  const cases = [
    [d => fs.writeFileSync(file(d, "dashboard.html"), "<!doctype html><script src=\"state.js\"></script>\n"), "dashboard.html in the hub folder does not"],
    [d => fs.rmSync(file(d, "walkthrough.html")), "walkthrough.html in the hub folder does not"],
    [d => { fs.writeFileSync(file(d, "walkthrough.html"), "<!doctype html>\n"); fs.writeFileSync(file(d, "sync.cjs"), "// reads state.js\n"); }, "walkthrough.html, sync.cjs in the hub folder do not"]
  ];
  for (const [change, says] of cases) {
    const dir = hub(src);
    change(dir);
    const r = run(dir);
    assert.strictEqual(r.status, 0, r.stdout);
    assert.strictEqual(r.stdout, `ok: nothing moved: ${says} read archive.js yet (a resume copies the templates)\n`);
    assert.strictEqual(fs.readFileSync(file(dir, "state.js"), "utf8"), src);
    assert.ok(!fs.existsSync(file(dir, "archive.js")));
  }
});

// Preloaded into archive.cjs: FAIL_RENAME=<n> makes its nth fs.renameSync throw (a crash between the two renames when
// n is 2), and EDIT_STATE=<state.js> appends a line to that file once both temp files are written (the hub writing
// state.js while the script runs).
const SHIM = `const fs = require("fs");
const renameSync = fs.renameSync, fsyncSync = fs.fsyncSync;
let renames = 0, syncs = 0;
fs.renameSync = function () {
  if (++renames === Number(process.env.FAIL_RENAME)) { const e = new Error("injected"); e.code = "EIO"; throw e; }
  return renameSync.apply(this, arguments);
};
fs.fsyncSync = function () {
  const r = fsyncSync.apply(this, arguments);
  if (++syncs === 2 && process.env.EDIT_STATE) fs.appendFileSync(process.env.EDIT_STATE, "// the hub wrote this\\n");
  return r;
};
`;

test("a run cut short between the renames, or a state.js written while it runs, loses nothing and leaves no temp file", () => {
  const shim = path.join(tmp(), "shim.cjs");
  fs.writeFileSync(shim, SHIM);
  const go = (dir, env) => spawnSync(process.execPath, ["--require", shim, SCRIPT, dir], { encoding: "utf8", timeout: 20000, env: { ...process.env, ...env } });
  const temps = dir => fs.readdirSync(dir).filter(f => f.endsWith(".tmp"));
  const src = text(sample());
  const clean = hub(src);
  assert.strictEqual(run(clean).status, 0);

  // archive.js is replaced first: when state.js's rename fails, state.js is as it was and archive.js holds what moved.
  const second = hub(src);
  const r2 = go(second, { FAIL_RENAME: "2" });
  assert.strictEqual(r2.status, 2, r2.stdout + r2.stderr);
  assert.strictEqual(r2.stdout, "refused: state.js cannot be written (EIO)\n");
  assert.strictEqual(fs.readFileSync(file(second, "state.js"), "utf8"), src, "state.js is not replaced before archive.js");
  assert.deepStrictEqual(Object.keys(archive(second).items), MOVED_ITEMS);
  assert.deepStrictEqual(temps(second), []);
  assert.strictEqual(run(second).status, 0);
  for (const f of ["state.js", "archive.js"]) assert.ok(bytes(second, f).equals(bytes(clean, f)), `${f} after the next run`);

  // When archive.js's rename fails, neither file changes.
  const first = hub(src);
  const r1 = go(first, { FAIL_RENAME: "1" });
  assert.strictEqual(r1.stdout, "refused: archive.js cannot be written (EIO)\n");
  assert.strictEqual(fs.readFileSync(file(first, "state.js"), "utf8"), src);
  assert.ok(!fs.existsSync(file(first, "archive.js")));
  assert.deepStrictEqual(temps(first), []);

  // The hub wrote state.js after the script read it: the script refuses, and the hub's write stays.
  const edited = hub(src);
  const r3 = go(edited, { EDIT_STATE: file(edited, "state.js") });
  assert.strictEqual(r3.stdout, "refused: state.js or archive.js changed while the script ran\n");
  assert.strictEqual(fs.readFileSync(file(edited, "state.js"), "utf8"), src + "// the hub wrote this\n");
  assert.ok(!fs.existsSync(file(edited, "archive.js")));
  assert.deepStrictEqual(temps(edited), []);
});

test("it refuses and leaves both files when it cannot be sure", () => {
  const S = sample();
  const good = text(S);
  const ARCHIVE_OK = "window.HUB_ARCHIVE = { items: {}, decisions: [], workers: [] };\n";
  const lanes = S.lanes;
  const cases = [
    { name: "no state.js", state: null, why: /^state\.js cannot be read \(ENOENT\)$/ },
    { name: "a syntax error", state: good.slice(0, 200), why: /^state\.js does not run / },
    { name: "no HUB_STATE", state: good.replace("HUB_STATE", "OTHER"), why: /^state\.js sets no HUB_STATE$/ },
    { name: "HUB_STATE is null", state: "window.HUB_STATE = null;\n", why: /^HUB_STATE is not an object$/ },
    { name: "HUB_STATE is an array", state: "window.HUB_STATE = [];\n", why: /^HUB_STATE is not an object$/ },
    { name: "no v: 2", state: text({ ...S, v: 1 }), why: /^state\.js has no v: 2, so it is upgraded first \(references\/upgrade\.md\)$/ },
    { name: "no lanes array", state: text({ ...S, lanes: undefined }), why: /^HUB_STATE has no lanes array$/ },
    { name: "no decisions array", state: text({ ...S, decisions: {} }), why: /^HUB_STATE has no decisions array$/ },
    { name: "no workers array", state: text({ ...S, workers: undefined }), why: /^HUB_STATE has no workers array$/ },
    { name: "a lane without items", state: text({ ...S, lanes: [...lanes, { name: "x" }] }), why: /^lane 5 has no items array$/ },
    { name: "an item without an id", state: text({ ...S, lanes: [...lanes, { name: "x", items: [{ title: "no id", status: "merged" }] }] }), why: /^an item in lane 5 has no usable id$/ },
    { name: "an item named __proto__", state: text({ ...S, lanes: [...lanes, { name: "x", items: [{ id: "__proto__", status: "merged", done: "x" }] }] }), why: /^an item in lane 5 has no usable id$/ },
    { name: "two items with one id in two lanes", state: text({ ...S, lanes: [...lanes, { name: "x", items: [{ id: "M1", title: "again", status: "todo" }] }] }), why: /^two items have the id M1$/ },
    { name: "a decision that is not an object", state: text({ ...S, decisions: [...S.decisions, null] }), why: /^a decision is not an object$/ },
    { name: "a worker row that is not an object", state: text({ ...S, workers: [...S.workers, "M1"] }), why: /^a worker row is not an object$/ },
    { name: "code after the assignment", state: good + "window.HUB_STATE.extra = 1;\n", why: /^state\.js holds code beside its window\.HUB_STATE = \{\.\.\.\} assignment$/ },
    { name: "an expression after the object", state: good.replace(/;\n$/, ".valueOf();\n"), why: /^state\.js holds code beside/ },
    { name: "a state built by a variable", state: "var S = " + JSON.stringify(S) + ";\nwindow.HUB_STATE = S;\n", why: /^state\.js is not one window\.HUB_STATE = \{\.\.\.\} assignment$/ },
    { name: "a value JSON drops", state: good.replace('"owner": "Dev"', '"owner": undefined'), why: /^state\.js holds a value that JSON does not keep as it is$/ },
    { name: "a value JSON changes", state: good.replace('"workerCap": 2', '"workerCap": NaN'), why: /^state\.js holds a value that JSON does not keep/ },
    { name: "a date", state: good.replace('"updatedAt": "2026-11-13 11:50"', '"updatedAt": new Date(0)'), why: /^state\.js holds a value that JSON does not keep/ },
    { name: "a circular value", state: good + "window.HUB_STATE.self = window.HUB_STATE;\n", why: /^HUB_STATE cannot be copied as JSON \(Converting circular structure to JSON/ },
    // Every check above passes, but written back as "__proto__": the key would set the prototype: only running the new text shows it.
    { name: "an own __proto__ key", state: good.replace('"owner": "Dev",', '"owner": "Dev", ["__proto__"]: { "x": 1 },'), why: /^the result did not match$/ },
    { name: "archive.js does not run", archive: "window.HUB_ARCHIVE = {", why: /^archive\.js does not run / },
    { name: "archive.js sets no HUB_ARCHIVE", archive: "window.OTHER = {};\n", why: /^archive\.js sets no HUB_ARCHIVE$/ },
    { name: "archive.js items is an array", archive: "window.HUB_ARCHIVE = { items: [], decisions: [], workers: [] };\n", why: /^archive\.js has no items object$/ },
    { name: "archive.js items holds a string", archive: 'window.HUB_ARCHIVE = { items: { M1: "x" }, decisions: [], workers: [] };\n', why: /^archive\.js has no items object$/ },
    { name: "archive.js has no decisions", archive: "window.HUB_ARCHIVE = { items: {}, workers: [] };\n", why: /^archive\.js has no decisions array$/ },
    { name: "archive.js workers holds null", archive: "window.HUB_ARCHIVE = { items: {}, decisions: [], workers: [null] };\n", why: /^archive\.js has no workers array$/ },
    { name: "archive.js is a folder", archive: "dir", why: /^archive\.js cannot be read \(EISDIR\)$/ }
  ];
  for (const c of cases) {
    const stateJs = c.state === undefined ? good : c.state;
    const dir = hub(stateJs, c.archive === "dir" ? undefined : c.archive);
    if (c.archive === "dir") fs.mkdirSync(file(dir, "archive.js"));
    const r = run(dir);
    assert.strictEqual(r.status, 2, `${c.name}: ${r.stdout}`);
    assert.ok(r.stdout.startsWith("refused: "), `${c.name}: ${r.stdout}`);
    assert.match(r.stdout.slice("refused: ".length).replace(/\n$/, ""), c.why, c.name);
    assert.strictEqual(r.stdout.split("\n").length, 2, `${c.name}: one line`);
    if (stateJs === null) assert.ok(!fs.existsSync(file(dir, "state.js")), c.name);
    else assert.strictEqual(fs.readFileSync(file(dir, "state.js"), "utf8"), stateJs, c.name);
    if (c.archive === "dir") assert.ok(fs.statSync(file(dir, "archive.js")).isDirectory(), c.name);
    else if (c.archive) assert.strictEqual(fs.readFileSync(file(dir, "archive.js"), "utf8"), c.archive, c.name);
    else assert.ok(!fs.existsSync(file(dir, "archive.js")), c.name);
    assert.deepStrictEqual(fs.readdirSync(dir).filter(f => f.endsWith(".tmp")), [], c.name);
  }
  // An archive.js that is fine on its own still takes the moved entries.
  const dir = hub(good, ARCHIVE_OK);
  assert.strictEqual(run(dir).status, 0);
});

test("it refuses a state.js that is not valid UTF-8 instead of rewriting it", () => {
  const good = Buffer.from(text(sample()));
  const at = good.indexOf("Notify");
  const bad = Buffer.concat([good.subarray(0, at), Buffer.from([0xea, 0xb0]), good.subarray(at)]);
  const dir = hub(null);
  fs.writeFileSync(file(dir, "state.js"), bad);
  const r = run(dir);
  assert.strictEqual(r.status, 2, r.stdout);
  assert.strictEqual(r.stdout, "refused: state.js is not valid UTF-8\n");
  assert.ok(bytes(dir, "state.js").equals(bad));
  assert.deepStrictEqual(own(dir), ["state.js"]);
});

// dashboard.html, or walkthrough.html?w=<walk>#1, with its script run in node:vm. Each <script> the page adds runs the file
// of that name in the hub folder as it is on disk at that moment; a missing file fires onerror, as in a browser.
// between(k) runs before tick k + 1, and the result holds the page after each tick.
const NOW = Date.parse("2026-11-13T12:00:00Z");
const scriptOf = page => fs.readFileSync(path.join(HUB, "templates", page), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1];
const PAGE = scriptOf("dashboard.html"), WALK_PAGE = scriptOf("walkthrough.html");
async function pages(dir, ticks, between = () => {}, walk = null) {
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  let tick = null;
  const ctx = { console, queueMicrotask, URLSearchParams, structuredClone, setInterval: (fn, ms) => { if (ms === 5000) tick = fn; }, addEventListener() {}, fetch() {}, navigator: { platform: "" } };
  ctx.window = ctx;
  ctx.location = { search: walk ? `?w=${walk}` : "", hash: "#1" };
  ctx.document = {
    title: "", documentElement: { lang: "ko" }, getElementById: k => k === "app" ? app : k === "prev" || k === "next" ? {} : null,
    createElement: () => ({ remove() {} }), addEventListener() {},
    head: { appendChild(el) {
      const f = file(dir, el.src.split("?")[0]);
      queueMicrotask(() => {
        if (!fs.existsSync(f)) return el.onerror();
        try { vm.runInContext(fs.readFileSync(f, "utf8"), ctx); } catch {} // a script that throws still loads, as in a browser
        el.onload();
      });
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(`Date.now = () => ${NOW};`, ctx);
  vm.runInContext(walk ? WALK_PAGE : PAGE, ctx);
  const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r)); };
  const out = [];
  await settle();
  out.push(app.innerHTML + "\n" + ctx.document.title);
  for (let k = 1; k < ticks; k++) { between(k); tick(); await settle(); out.push(app.innerHTML + "\n" + ctx.document.title); }
  return out;
}
const draw = async (dir, walk) => (await pages(dir, 1, undefined, walk))[0];
const LIVE = `window.HUB_LIVE = ${JSON.stringify({ at: new Date(NOW - 60000).toISOString(), workers: { A1: { state: "working", at: new Date(NOW - 60000).toISOString(), say: "Coding." } } })};\n`;

test("the dashboard draws the same page before and after archive.cjs", async () => {
  for (const lang of ["en", "ko"]) {
    const dir = hub(text({ ...sample(), lang }));
    fs.writeFileSync(file(dir, "live.js"), LIVE);
    const before = await draw(dir);
    assert.strictEqual(run(dir).status, 0);
    assert.ok(fs.existsSync(file(dir, "archive.js")));
    assert.strictEqual(await draw(dir), before, lang);
    // What moved is on the page: a merged card's sentence, links, and merge SHA, and the decisions.
    for (const s of ["What M1 delivered.", "https://github.com/o/r/pull/M1", "abcdef1", "Stage check before merging M1 at M1-w2", "Short text?", "specs/M3.md"]) {
      assert.ok(before.includes(s), `${lang}: the sample draws ${s}`);
    }
  }
});

// The walkthrough page reads an item's walkthrough, walkApproved, and prUrl from state.js for its banner and for the chips
// of the feature: on a merged item those are archived fields.
test("the walkthrough page of a merged item draws the same before and after archive.cjs", async () => {
  const dir = hub(text(sample()));
  fs.mkdirSync(file(dir, "walkthroughs"));
  fs.writeFileSync(file(dir, "walkthroughs/M1-w2.js"), `window.HUB_WALK = ${JSON.stringify({ item: "M1", round: 2, title: "Title M1", owner: "Dev",
    worker: "W", date: "2026-11-13", head: "abc1234", base: "main", baseSha: "a1b2c3d", branch: "feat/m1", map: {}, flow: [], files: [], purpose: {}, verify: {} })};\n`);
  const before = await draw(dir, "M1-w2");
  assert.ok(before.includes("https://github.com/o/r/pull/M1") && before.includes("walkthrough.html?w=M3-w2"), "the sample draws the archived fields");
  assert.strictEqual(run(dir).status, 0);
  assert.strictEqual(await draw(dir, "M1-w2"), before);
});

// The page lists archive.js's decisions before state.js's. Rows that stayed from between rows that moved
// come after them: the same rows, in another order, the newest five in view and the rest folded.
test("rows that stayed between rows that moved are drawn after them, and nothing else changes", async () => {
  const S = sample();
  const at = (list, ids, key) => [...ids.map(id => list.find(x => x[key] === id))];
  const mixed = { ...S,
    workers: at(S.workers, ["M1", "A1", "M3", "M2", "P1"], "item"),
    decisions: at(S.decisions, ["K1", "Q1", "Q2", "Q3", "H1", "Q4", "Q5", "K2", "Q6", "Q7", "Q8"], "id") };
  const dir = hub(text(mixed));
  const before = await draw(dir);
  assert.strictEqual(run(dir).status, 0);
  const after = await draw(dir);
  assert.notStrictEqual(after, before);
  const row = /<li class="dec">[\s\S]*?<\/li>/g, rows = html => [html.replace(row, ""), html.match(row).sort()];
  assert.strictEqual(before.match(row).length, S.decisions.filter(d => d.status === "answered").length);
  assert.deepStrictEqual(rows(after), rows(before));
});

test("the page redraws when only archive.js changes, keeps the last good archive.js, and draws state.js alone without one", async () => {
  const dir = hub(text(sample()));
  const alone = await draw(dir);
  assert.strictEqual(run(dir).status, 0);
  const good = fs.readFileSync(file(dir, "archive.js"), "utf8");
  const seen = await pages(dir, 4, k => {
    if (k === 1) fs.writeFileSync(file(dir, "archive.js"), good.replace("What M1 delivered.", "What M1 delivered, said again."));
    if (k === 2) fs.writeFileSync(file(dir, "archive.js"), "window.HUB_ARCHIVE = {");
    if (k === 3) fs.rmSync(file(dir, "archive.js"));
  });
  assert.strictEqual(seen[0], alone);
  assert.ok(seen[1].includes("What M1 delivered, said again."), "a change in archive.js alone redraws the page");
  assert.strictEqual(seen[2], seen[1], "an archive.js that does not run keeps the last good read");
  assert.ok(!seen[3].includes("What M1 delivered"), "with archive.js gone, the stubs draw alone");
  assert.ok(seen[3].includes("Title M1"));
});

// sync.cjs reads the done worker rows archive.js holds with state.js's own: on the Claude app a cleaned-up worker's
// transcript is still read, so its messages count as they did before the move.
test("sync.cjs --wait --now reads a done worker row from archive.js as it read it from state.js", () => {
  const dir = tmp();
  const projects = path.join(dir, "projects"), worktree = "/w/app/.claude/worktrees/m1";
  const tdir = path.join(projects, worktree.replace(/[^A-Za-z0-9]/g, "-"));
  fs.mkdirSync(tdir, { recursive: true });
  fs.writeFileSync(path.join(tdir, "t.jsonl"), JSON.stringify({ type: "assistant", timestamp: "2026-11-17T05:02:00Z",
    message: { stop_reason: "end_turn", content: [{ type: "text", text: "VERA question M1: Keep the old table?" }] } }) + "\n");
  const done = { item: "M1", path: worktree, tone: "done", state: "Cleaned up" };
  const base = { runtime: "claude-app", v: 2, lastMsgAt: "2026-11-17T05:00:00Z", lanes: [{ items: [{ id: "M1", status: "merged", phases: 8 }] }], decisions: [] };
  const wait = h => {
    fs.copyFileSync(path.join(HUB, "templates", "sync.cjs"), file(h, "sync.cjs"));
    return spawnSync(process.execPath, [file(h, "sync.cjs"), "--wait", "--now"], { env: { ...process.env, VERA_TRANSCRIPTS: projects }, encoding: "utf8", timeout: 20000 });
  };
  const inState = hub(`window.HUB_STATE = ${JSON.stringify({ ...base, workers: [done] })};\n`);
  const inArchive = hub(`window.HUB_STATE = ${JSON.stringify({ ...base, workers: [] })};\n`, `window.HUB_ARCHIVE = ${JSON.stringify({ items: {}, decisions: [], workers: [done] })};\n`);
  const a = wait(inState), b = wait(inArchive);
  assert.strictEqual(a.status, 0, a.stderr);
  assert.strictEqual(a.stdout, "2026-11-17T05:02:00Z VERA question M1: Keep the old table?\n");
  assert.strictEqual(b.stdout, a.stdout);
  // Without archive.js the row is not known at all.
  const neither = hub(`window.HUB_STATE = ${JSON.stringify({ ...base, workers: [] })};\n`);
  assert.strictEqual(wait(neither).stdout, "");
});

// The instruction text: where the hub runs the script, what it may not do, and what the close reads.
const read = f => fs.readFileSync(path.join(HUB, f), "utf8");

test("the hub runs archive.cjs after trimlog.cjs and before it reads state.js, on a resume and after a compaction", () => {
  const skill = read("SKILL.md");
  const bullet = skill.split("\n").find(l => l.startsWith("   - Run `node <this skill's folder>/scripts/trimlog.cjs <hub>`"));
  const at = s => bullet.indexOf(s);
  assert.ok(at("Then run `node <this skill's folder>/scripts/archive.cjs <hub>`") > at("trimlog.cjs <hub>"));
  assert.ok(at("A `refused:` line leaves `state.js` as it was") > at("archive.cjs <hub>"));
  assert.ok(at("Read `state.js` and `spec.md`") > at("archive.cjs <hub>"));
  const para = skill.match(/\*\*After a compaction\.\*\*[^\n]*/)[0];
  assert.ok(para.includes("run `trimlog.cjs` and `archive.cjs` as the first Resume bullet of step 1 does, then read `state.js`"));
  assert.match(skill, /^\| `archive\.js` \| `archive\.cjs`: the history it moved out of `state\.js` [^\n]*never edited by you[^\n]*at the close \|$/m);
});

test("dashboard.md says what archive.js holds, that the hub never edits it, and how to change an archived field", () => {
  const md = read("references/dashboard.md");
  const section = md.match(/\n## archive\.js\n([\s\S]*?)\n## /)[1];
  assert.match(section, /every field of a merged item with no live worker except `id`, `title`, `status`, `phases`, `pr`, `repo`, and `after`/);
  assert.match(section, /Never edit `archive\.js`: only the script writes it\./);
  assert.match(section, /To change an archived field, set it on the stub in `state\.js`\. The page shows the stub's value, and the next run moves it over the archived one\./);
  assert.match(section, /A stub is complete: do not write its `done`, `prUrl`, `walkthrough`, `ext`, `mergeSha`, `branch`, or any other moved field again\./);
  assert.match(section, /the `done` worker rows of those items \(the rows of an item still in work stay: a replacement worker is chosen from them/);
  assert.match(section, /It moves nothing while `dashboard\.html`, `walkthrough\.html`, or `sync\.cjs` in the hub folder is a copy from before `archive\.js`/);
  const tpl = read("templates/state.js");
  assert.match(tpl.slice(0, tpl.indexOf("*/")), /Never edit archive\.js: set a field on the stub here to change it/, "the header comment, which a rewrite keeps, says so");
  assert.doesNotMatch(tpl, /keep the row, the final sweep reads its path\)/);
});

test("the close reads archive.js for the worker sweep, the remote branches, and the final report", () => {
  const md = read("references/cleanup.md");
  const close = md.slice(md.indexOf("## Closing the hub"));
  assert.match(close, /do the steps below\. They read `<hub>\/archive\.js` together with `state\.js` when the file exists: it holds the done worker rows of merged items, the merged items' fields \(`branch`, `mergeSha`, `prUrl`, `walkthrough`, `overruled`\), and the answered decisions about them/);
  assert.match(close, /1\. For every `workers` row in either file, clean it up again/);
  assert.match(close, /2\. Delete the remote branch of every merged item \(its `branch` is in `archive\.js` once it moved\)/);
  assert.match(md, /Touch only worktrees recorded in `workers`, in `state\.js` or, once `scripts\/archive\.cjs` moved a done row, in `<hub>\/archive\.js`/);
  assert.match(read("references/staging.md"), /the answered decisions in `state\.js`, `archive\.js`, and `log\.md`/);
});
