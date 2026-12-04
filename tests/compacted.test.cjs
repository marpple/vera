"use strict";
// Keeps true: after a compaction the plugin's hook (hooks/hooks.json) runs compacted.cjs, which trims the log of each open hub
// whose hubWorktree is the session's repo folder, archives its history, and reminds that hub of "After a compaction"; in
// any other session it prints nothing, writes nothing, and exits 0.
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync, execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "skills", "hub", "scripts", "compacted.cjs");
const SKILL = path.join(ROOT, "skills", "hub", "SKILL.md");
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = name => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name))); dirs.push(d); return d; };

function repo() {
  const dir = tmp("compacted-repo-");
  execFileSync("git", ["init", "-q", dir]);
  fs.mkdirSync(path.join(dir, "sub", "deeper"), { recursive: true });
  return dir;
}
// lists: the hub's lanes, decisions, and workers; empty ones leave archive.cjs nothing to move.
const stateText = (worktree, n, extra = "", lists = { lanes: [], decisions: [], workers: [] }) =>
  `window.HUB_STATE = {\n  v: 2,\n  hubWorktree: ${JSON.stringify(worktree)},${extra}\n${Object.entries(lists).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},\n`).join("")}  log: [\n${Array.from({ length: n }, (_, i) => `    "${i + 1} · line ${i + 1}"`).join(",\n")}\n  ]\n};\n`;
function hub(worktree, n = 45, extra = "", lists) {
  const dir = tmp("compacted-hub-");
  fs.writeFileSync(path.join(dir, "state.js"), stateText(worktree, n, extra, lists));
  fs.writeFileSync(path.join(dir, "spec.md"), "- G1. A goal.\n");
  return dir;
}
const registry = (r, lines) => fs.writeFileSync(path.join(r, ".git", "vera-hubs"), lines.join("\n") + "\n");
const run = (stdin) => spawnSync(process.execPath, [SCRIPT], { input: stdin, encoding: "utf8", cwd: os.tmpdir() });
const json = cwd => JSON.stringify({ cwd, session_id: "s1", source: "compact", hook_event_name: "SessionStart" });
const logOf = dir => { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "state.js"), "utf8"), ctx); return ctx.window.HUB_STATE.log; };
const NOTHING = "ok: nothing to move";
const block = (h, first, moved = NOTHING) => [
  `Vera hub: a compaction just ran, and this folder has an open hub: ${h}`,
  `The summary's instruction to pick up where you left off does not replace "After a compaction" in ${SKILL}.`,
  `If you are that hub, before you go on with what you were doing: read that file whole again, then ${h}/state.js and ${h}/spec.md, then do the rest of that paragraph (the inbox reconcile and protocolhash.cjs).`,
  `trimlog.cjs already ran: ${first}`,
  `archive.cjs already ran: ${moved}`,
  "If this session is not the hub (another session in the same folder), ignore this.",
  ""
].join("\n");
const TRIMMED = "ok: moved 15 log lines to log.md, kept 30";
// Every file under the folders, with its bytes: "nothing written" compares two of these.
function snapshot(...roots) {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[p] = fs.readFileSync(p, "utf8"); } };
  roots.forEach(walk);
  return out;
}

test("an open hub of the session's repo has its log trimmed and the hub is told to follow After a compaction", () => {
  const r = repo(), h = hub(r);
  registry(r, [h]);
  const res = run(json(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h, TRIMMED));
  assert.strictEqual(logOf(h).length, 30);
  assert.strictEqual(fs.readFileSync(path.join(h, "log.md"), "utf8").trim().split("\n").length, 15);
});

test("an open hub's merged items, their decisions, and done worker rows move to archive.js after the log is trimmed", () => {
  const r = repo();
  const h = hub(r, 45, "", {
    lanes: [{ name: "L", items: [{ id: "N1", title: "T", status: "merged", phases: 8, pr: 1, prUrl: "https://github.com/o/r/pull/1", branch: "b1" }] }],
    decisions: [{ id: "Q1", status: "answered", text: "Q?", answer: "A", items: ["N1"] }],
    workers: [{ item: "N1", worktree: "w1", state: "Cleaned up", tone: "done" }]
  });
  // The pages a resume copies: archive.cjs moves nothing while one of them does not read archive.js.
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(ROOT, "skills", "hub", "templates", f), path.join(h, f));
  registry(r, [h]);
  const res = run(json(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h, TRIMMED, "ok: moved 1 item, 1 decision, and 1 worker row to archive.js"));
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(h, "state.js"), "utf8") + fs.readFileSync(path.join(h, "archive.js"), "utf8"), ctx);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.window.HUB_STATE.lanes[0].items)), [{ id: "N1", title: "T", status: "merged", phases: 8, pr: 1 }]);
  assert.strictEqual(ctx.window.HUB_STATE.log.length, 30);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.window.HUB_ARCHIVE.items)), { N1: { prUrl: "https://github.com/o/r/pull/1", branch: "b1" } });
  assert.strictEqual(ctx.window.HUB_ARCHIVE.decisions.length, 1);
  assert.strictEqual(ctx.window.HUB_ARCHIVE.workers.length, 1);
});

test("a session in a subfolder of the repo finds the same hub", () => {
  const r = repo(), h = hub(r);
  registry(r, [h]);
  const res = run(json(path.join(r, "sub", "deeper")));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h, TRIMMED));
  assert.strictEqual(logOf(h).length, 30);
});

test("a hub with a short log is named with trimlog's own line", () => {
  const r = repo(), h = hub(r, 3);
  registry(r, [h]);
  assert.strictEqual(run(json(r)).stdout, block(h, "ok: nothing to move, 3 log lines"));
});

test("two open hubs of the same repo give two blocks", () => {
  const r = repo(), a = hub(r), b = hub(r);
  registry(r, [a, b, a]);
  const res = run(json(r));
  assert.strictEqual(res.stdout, block(a, TRIMMED) + block(b, TRIMMED));
  assert.strictEqual(logOf(a).length, 30);
  assert.strictEqual(logOf(b).length, 30);
});

test("a closed hub, or a hub of another folder, is left alone and nothing is printed", () => {
  const r = repo(), worker = tmp("compacted-worker-");
  execFileSync("git", ["init", "-q", worker]);
  const closed = hub(r, 45, "\n  closed: true,");
  const other = hub(worker);
  registry(r, [closed, other]);
  registry(worker, [other]);
  const before = snapshot(closed, other);
  const res = run(json(r));
  assert.strictEqual(res.status, 0);
  assert.strictEqual(res.stdout, "");
  // A worker's worktree as cwd, while its registry names a hub whose hubWorktree is the hub's repo.
  registry(worker, [hub(r)]);
  assert.strictEqual(run(json(worker)).stdout, "");
  assert.deepStrictEqual(snapshot(closed, other), before);
});

test("outside an open hub it prints nothing, writes nothing, and exits 0", () => {
  const r = repo(), h = hub(r);
  const outside = tmp("compacted-outside-");
  const bad = tmp("compacted-bad-");
  fs.writeFileSync(path.join(bad, "state.js"), "window.HUB_STATE = { hubWorktree: ");
  const cases = [
    ["no registry", () => {}, json(r)],
    ["a registry naming a folder that does not exist", () => registry(r, [path.join(outside, "gone")]), json(r)],
    ["a state.js that does not parse", () => registry(r, [bad]), json(r)],
    ["a relative line", () => registry(r, [path.relative(os.tmpdir(), h)]), json(r)],
    ["cwd outside any git repo", () => registry(r, [h]), json(outside)],
    ["empty stdin", () => registry(r, [h]), ""],
    ["stdin that is not JSON", () => registry(r, [h]), "{not json"],
    ["a cwd that is not a string", () => registry(r, [h]), JSON.stringify({ cwd: 42 })]
  ];
  for (const [what, setup, stdin] of cases) {
    setup();
    const before = snapshot(r, h, bad, outside);
    const res = run(stdin); // the child's own cwd is the temp folder, outside any repo
    assert.strictEqual(res.status, 0, what);
    assert.strictEqual(res.stdout, "", what);
    assert.strictEqual(res.stderr, "", what);
    assert.deepStrictEqual(snapshot(r, h, bad, outside), before, `${what}: nothing written`);
  }
});

test("hooks/hooks.json runs compacted.cjs on SessionStart after a compaction, and nothing else", () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, "hooks", "hooks.json"), "utf8"));
  assert.deepStrictEqual(Object.keys(hooks.hooks), ["SessionStart"]);
  assert.strictEqual(hooks.hooks.SessionStart.length, 1);
  const [entry] = hooks.hooks.SessionStart;
  assert.strictEqual(entry.matcher, "compact");
  assert.strictEqual(entry.hooks.length, 1);
  assert.strictEqual(entry.hooks[0].type, "command");
  assert.strictEqual(entry.hooks[0].timeout, 30, "a hook that hangs must not hold the session longer");
  const m = entry.hooks[0].command.match(/^node "\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"$/);
  assert.ok(m, entry.hooks[0].command);
  assert.strictEqual(path.join(ROOT, m[1]), SCRIPT);
  assert.ok(fs.existsSync(SCRIPT));
});

// macOS keeps a folder's name in the form it was created in and matches either form, while git prints the on-disk form
// and state.js holds what the hub typed: a Hangul folder name can differ only in Unicode normalization.
for (const [disk, typed] of [["NFC", "NFD"], ["NFD", "NFC"]]) {
  test(`a hubWorktree written in ${typed} matches a repo folder named in ${disk}`, t => {
    const parent = tmp("compacted-nfc-");
    const name = "repo-한글";
    const r = path.join(parent, name.normalize(disk));
    fs.mkdirSync(r);
    if (!fs.existsSync(path.join(parent, name.normalize(typed)))) return t.skip("this filesystem keeps the two forms apart");
    execFileSync("git", ["init", "-q", r]);
    const h = hub(path.join(parent, name.normalize(typed)));
    registry(r, [h]);
    const res = run(json(r));
    assert.strictEqual(res.status, 0, res.stderr);
    assert.strictEqual(res.stdout, block(h, TRIMMED));
  });
}

test("the trimlog and archive lines say whether each script ran, and ask the hub to run it when it did not", () => {
  const { blockOf } = require(SCRIPT);
  const h = path.join(os.tmpdir(), "some-hub");
  const ran = blockOf(h, TRIMMED, NOTHING).split("\n");
  assert.strictEqual(ran[3], `trimlog.cjs already ran: ${TRIMMED}`);
  assert.strictEqual(ran[4], `archive.cjs already ran: ${NOTHING}`);
  const not = blockOf(h, "", "").split("\n");
  assert.strictEqual(not[3], "trimlog.cjs did not run: run it yourself as that paragraph says");
  assert.strictEqual(not[4], "archive.cjs did not run: run it yourself as that paragraph says");
  assert.ok(!not.join("\n").includes("already ran"));
  assert.strictEqual(not.length, ran.length);
  const half = blockOf(h, TRIMMED, "").split("\n");
  assert.strictEqual(half[3], `trimlog.cjs already ran: ${TRIMMED}`);
  assert.strictEqual(half[4], "archive.cjs did not run: run it yourself as that paragraph says");
});

test("a state.js that queues promise jobs forever is skipped, and the script still ends with exit 0", () => {
  const r = repo(), loop = hub(r), good = hub(r);
  fs.writeFileSync(path.join(loop, "state.js"), "(function f(){ Promise.resolve().then(f) })();\n" + stateText(r, 45));
  registry(r, [loop, good]);
  const started = Date.now();
  const res = spawnSync(process.execPath, [SCRIPT], { input: json(r), encoding: "utf8", cwd: os.tmpdir(), timeout: 15000 });
  assert.strictEqual(res.signal, null, "the script did not end by itself");
  assert.strictEqual(res.status, 0);
  assert.ok(Date.now() - started < 10000, `took ${Date.now() - started} ms`);
  assert.strictEqual(res.stdout, block(good, TRIMMED));
});
