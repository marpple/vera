"use strict";
// Keeps true: after a compaction the plugin's hook (hooks/hooks.json) runs compacted.cjs, which reminds each open hub
// whose hubWorktree is the session's repo folder of "After a compaction". It writes nothing anywhere: the session that
// compacts may not be the hub (since #69 the session that prepared the hub stays open in its workspace), and only the hub
// writes its state.js. It runs no state.js it found through the list: it reads closed and hubWorktree from the text. In a
// session whose folder has no open hub it prints nothing. It always exits 0.
require("./git-env.cjs");
const { test, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { sleep } = require("./helpers.cjs");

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
const block = h => [
  `Vera hub: a compaction just ran, and this folder has an open hub: ${h}`,
  `The summary's instruction to pick up where you left off does not replace "After a compaction" in ${SKILL}.`,
  `If you are that hub, before you go on with what you were doing: read that file whole again, check "Are you still the hub?", then do "After a compaction": run trimlog.cjs, archive.cjs and statecheck.cjs yourself (this hook runs none of them), read ${h}/state.js and ${h}/spec.md, then start the sync (node "${h}/sync.cjs" --start, which changes nothing while one runs), then the inbox reconcile and protocolhash.cjs.`,
  "If this session is not the hub (another session in the same folder), ignore this.",
  ""
].join("\n");
// Every file under the folders, with its bytes: "nothing written" compares two of these.
function snapshot(...roots) {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[p] = fs.readFileSync(p, "utf8"); } };
  roots.forEach(walk);
  return out;
}

test("an open hub of the session's repo is named, and the hub is told to follow After a compaction", () => {
  const r = repo(), h = hub(r);
  registry(r, [h]);
  const res = run(json(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h));
});

// The session that compacts may not be the hub: the hub can be editing state.js at that moment, and trimlog.cjs and
// archive.cjs replace the file with a rename after their last compare, so an edit between the two is lost. The hub runs
// both itself after a compaction, once it has checked that it is the hub.
test("the hook writes nothing in the hub folder, even with a long log and merged history to move", () => {
  const r = repo();
  const h = hub(r, 45, "", {
    lanes: [{ name: "L", items: [{ id: "N1", title: "T", status: "merged", phases: 8, pr: 1, prUrl: "https://github.com/o/r/pull/1", branch: "b1" }] }],
    decisions: [{ id: "Q1", status: "answered", text: "Q?", answer: "A", items: ["N1"] }],
    workers: [{ item: "N1", worktree: "w1", state: "Cleaned up", tone: "done" }]
  });
  for (const f of ["dashboard.html", "walkthrough.html", "sync.cjs"]) fs.copyFileSync(path.join(ROOT, "skills", "hub", "templates", f), path.join(h, f));
  registry(r, [h]);
  const before = snapshot(h);
  const res = run(json(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h));
  assert.deepStrictEqual(snapshot(h), before, "the hook changed the hub folder");
  assert.strictEqual(logOf(h).length, 45);
});

test("a session in a subfolder of the repo finds the same hub", () => {
  const r = repo(), h = hub(r);
  registry(r, [h]);
  const res = run(json(path.join(r, "sub", "deeper")));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h));
});

test("two open hubs of the same repo give two blocks", () => {
  const r = repo(), a = hub(r), b = hub(r);
  registry(r, [a, b, a]);
  const res = run(json(r));
  assert.strictEqual(res.stdout, block(a) + block(b));
});

// What a client can do with the hook's input but write it whole at once (#915). feed writes each part 300 ms after the one
// before and closes the pipe unless `open`; a script still there after 25 s is killed: hooks.json gives it 30.
async function feed(script, cwd, parts, open, env = process.env) {
  const child = spawn(process.execPath, [script], { cwd, env, stdio: ["pipe", "pipe", "inherit"], timeout: 25000, killSignal: "SIGKILL" });
  let out = "";
  child.stdout.on("data", d => { out += d; });
  child.stdin.on("error", () => {}); // it may end before it reads
  const ended = new Promise(done => child.on("close", status => done({ out, status, at: Date.now() })));
  for (const part of parts) { await sleep(300); child.stdin.write(part); }
  if (!open) child.stdin.end();
  return ended;
}
const slow = []; // of each channel: the two wait at the same time
for (const [channel, prefix, list] of [["Stable", "", "vera-hubs"], ["Canary", "canary", "vera-canary-hubs"]]) {
  const script = path.join(ROOT, prefix, "skills", "hub", "scripts", "compacted.cjs");
  const setup = () => { const r = repo(), h = hub(r); fs.writeFileSync(path.join(r, ".git", list), h + "\n"); return [r, h]; };
  const names = (res, said, h) => assert.ok(res.status === 0 && res.out.includes(`${said}, and this folder has an open hub: ${h}\n`), `${channel}: the hub is not named: ${JSON.stringify(res)}`);

  test(`${channel}: input that comes late, or in two parts, is read whole, after a compaction and after a session was opened again`, async () => {
    const [r, h] = setup(), sub = path.join(r, "한글");
    fs.mkdirSync(sub);
    await Promise.all([["compact", "a compaction just ran"], ["resume", "this session was opened again"]].flatMap(([source, said]) => {
      const text = Buffer.from(JSON.stringify({ cwd: sub, source })), cut = text.indexOf("한") + 1; // inside a letter
      return [[text], [text.subarray(0, cut), text.subarray(cut)]].map(async parts => names(await feed(script, os.tmpdir(), parts), said, h));
    }));
  });

  // The sync of a hub whose session is gone ends by itself (#980), and only a full resume started it again.
  test(`${channel}: after a compaction and in a session that was opened again the hub is told to start its sync`, async () => {
    const [r, h] = setup();
    for (const source of ["compact", "resume", "fork"]) assert.ok((await feed(script, os.tmpdir(), [JSON.stringify({ cwd: r, source })])).out.includes(`start the sync (node "${h}/sync.cjs" --start, which changes nothing while one runs), then the inbox reconcile`), source);
  });

  test(`${channel}: a pipe the client never closes does not hold the script: whole input is answered at once, and with none it ends by itself`, async () => {
    const [r, h] = setup(), input = JSON.stringify({ cwd: r, source: "resume" });
    const [written, silent, outside] = await Promise.all([feed(script, os.tmpdir(), [input], true), feed(script, r, [], true), feed(script, os.tmpdir(), [], true)]);
    names(written, "this session was opened again", h);
    names(silent, "a compaction just ran", h); // as with empty input: the script's own folder
    assert.ok(silent.at - written.at > 1000, "whole input waited for the pipe to close");
    assert.deepStrictEqual([outside.out, outside.status], ["", 0]);
  });

  // A busy computer (#1079): `git` is a stand-in, first in PATH. feed kills a script that is still there near the end of hooks.json's time.
  slow.push(async () => {
    const [r, h] = setup(), pid = path.join(r, "pid"), real = path.join(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "git");
    const [late, never] = await Promise.all([`sleep 6; exec "${real}" "$@"`, `echo $$ > "${pid}"; exec sleep 300`].map(lines => {
      const bin = tmp("compacted-bin-");
      fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\n${lines}\n`, { mode: 0o755 });
      return feed(script, os.tmpdir(), [JSON.stringify({ cwd: r, source: "compact" })], false, { ...process.env, PATH: bin + path.delimiter + process.env.PATH });
    }));
    names(late, "a compaction just ran", h);
    assert.deepStrictEqual([never.out, never.status], ["", 0], channel);
    assert.doesNotMatch(spawnSync("ps", ["-o", "command=", "-p", fs.readFileSync(pid, "utf8").trim()], { encoding: "utf8" }).stdout, /sleep 300/, channel);
  });

  test(`${channel}: what the script waits for, taken together, ends at least 5 s before the time hooks.json gives it`, () => {
    const { input, git } = require(script).LIMITS || {}, hooks = JSON.parse(fs.readFileSync(path.join(ROOT, prefix, "hooks", "hooks.json"), "utf8")).hooks.SessionStart;
    for (const { matcher, hooks: [{ timeout }] } of hooks) assert.ok(input + git + 5000 <= timeout * 1000, `${matcher}: ${input} + ${git} ms of ${timeout} s`);
  });
}
test("in both channels a git that answers after six seconds still gives the reminder, and with one that never answers the script ends by itself, prints nothing and leaves no process", () => Promise.all(slow.map(run => run())));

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
  const bad = tmp("compacted-bad-"), expr = tmp("compacted-expr-");
  fs.writeFileSync(path.join(bad, "state.js"), "window.HUB_STATE = { hubWorktree: ");
  // The hook runs nothing, so a hubWorktree that only running the file would give is not read.
  fs.writeFileSync(path.join(expr, "state.js"), stateText(r, 3).replace(JSON.stringify(r), m => `${m} + ""`));
  const cases = [
    ["no registry", () => {}, json(r)],
    ["a registry naming a folder that does not exist", () => registry(r, [path.join(outside, "gone")]), json(r)],
    ["a state.js cut off before the value of hubWorktree", () => registry(r, [bad]), json(r)],
    ["a hubWorktree written as an expression", () => registry(r, [expr]), json(r)],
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

// A session that Orca opened again (after a usage limit, under another account) starts with the source "resume", or "fork" when
// it is a branch of the conversation, as a sandbox hub showed, and with no compaction, in a terminal the hub's Run does not
// name (#533): the same script reminds the hub of that.
test("hooks/hooks.json runs compacted.cjs on SessionStart after a compaction and after a session was opened again, and on no other event", () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, "hooks", "hooks.json"), "utf8"));
  assert.deepStrictEqual(Object.keys(hooks.hooks).filter(event => JSON.stringify(hooks.hooks[event]).includes("compacted.cjs")), ["SessionStart"]);
  assert.deepStrictEqual(hooks.hooks.SessionStart.map(e => e.matcher), ["compact", "resume", "fork"], "one entry for each source, each a plain name");
  for (const entry of hooks.hooks.SessionStart) {
    assert.strictEqual(entry.hooks.length, 1);
    assert.strictEqual(entry.hooks[0].type, "command");
    assert.strictEqual(entry.hooks[0].timeout, 30, "a hook that hangs must not hold the session longer");
    const m = entry.hooks[0].command.match(/^node "\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"$/);
    assert.ok(m, entry.hooks[0].command);
    assert.strictEqual(path.join(ROOT, m[1]), SCRIPT);
  }
  assert.ok(fs.existsSync(SCRIPT));
});

test("after a session that was opened again the hub is told to bind its Run to this terminal, and nothing is said outside a hub", () => {
  const r = repo(), h = hub(r), resumed = (cwd, source = "resume") => JSON.stringify({ cwd, session_id: "s1", source, hook_event_name: "SessionStart" });
  assert.strictEqual(run(resumed(r)).stdout, "", "no hub is listed yet");
  registry(r, [h]);
  const res = run(resumed(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, [
    `Vera hub: this session was opened again, and this folder has an open hub: ${h}`,
    `If you are that hub, your terminal can be another one than its Run names. Before you handle the next event, check "Are you still the hub?" in ${SKILL}, then follow "A new terminal" in ${path.join(path.dirname(SKILL), "references", "handover.md")}: bind the Run to this terminal, start the sync (node "${h}/sync.cjs" --start, which changes nothing while one runs), then the inbox reconcile.`,
    "If this session is not the hub (another session in the same folder), or you were just asked to resume the hub with the skill, which does the same, ignore this.",
    ""
  ].join("\n"));
  assert.ok(res.stdout.indexOf('"Are you still the hub?"') < res.stdout.indexOf("bind the Run"), "only the hub binds the Run");
  assert.strictEqual(run(resumed(r, "fork")).stdout, res.stdout, "a branch of the conversation is told the same");
  assert.strictEqual(run(json(r)).stdout, block(h), "a compaction keeps its own words");
  assert.strictEqual(run(resumed(r, "startup")).stdout, block(h), "any other source is taken for a compaction, as before");
  assert.strictEqual(run(resumed(os.tmpdir())).stdout, "", "outside a repo");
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
    assert.strictEqual(res.stdout, block(h));
  });
}

// The hook used to say "trimlog.cjs already ran", which stood for the hub's own runs; now the hub runs both itself.
test("the message tells the hub to run trimlog.cjs and archive.cjs itself, and says nothing ran", () => {
  const { blockOf } = require(SCRIPT);
  const text = blockOf(path.join(os.tmpdir(), "some-hub"));
  assert.match(text, /run trimlog\.cjs, archive\.cjs and statecheck\.cjs yourself \(this hook runs none of them\)/);
  assert.ok(text.indexOf('"Are you still the hub?"') < text.indexOf("trimlog.cjs"), "the hub checks that it is the hub before it writes state.js");
  assert.ok(!text.includes("already ran"));
});

// What a listed state.js could do while the hook ran it: reach the hook's own process through `window`, and write a file.
test("a state.js that would write a file when run writes none, and its hub is still named", () => {
  const r = repo(), h = hub(r), marker = path.join(tmp("compacted-marker-"), "ran");
  fs.appendFileSync(path.join(h, "state.js"), `const p = window.constructor.constructor("return process")();
(p.getBuiltinModule ? p.getBuiltinModule("fs") : p.mainModule.require("fs")).writeFileSync(${JSON.stringify(marker)}, "ran");\n`);
  registry(r, [h]);
  const res = run(json(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h));
  assert.ok(!fs.existsSync(marker), "the hook ran the listed state.js");
});

// A file cut off in the middle of an edit does not parse, and the hook that ran it skipped it. Read as data, the lines
// before the cut still say whose hub it is.
test("a state.js that does not parse but holds an intact hubWorktree line names its hub", () => {
  const r = repo(), h = hub(r), file = path.join(h, "state.js");
  const whole = fs.readFileSync(file, "utf8"), cut = whole.slice(0, whole.indexOf("log: [") + 20);
  assert.throws(() => new vm.Script(cut), SyntaxError);
  fs.writeFileSync(file, cut);
  registry(r, [h]);
  const res = run(json(r));
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, block(h));
});

// The reader is another file of the skill. An install that lost it must not make every compaction of every session fail.
test("a copy of the hook with no statefile.cjs beside it prints nothing and exits 0", () => {
  const r = repo(), h = hub(r), alone = path.join(tmp("compacted-alone-"), "compacted.cjs");
  fs.copyFileSync(SCRIPT, alone);
  registry(r, [h]);
  const res = spawnSync(process.execPath, [alone], { input: json(r), encoding: "utf8", cwd: os.tmpdir() });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, "");
  assert.strictEqual(res.stderr, "");
});

// The hook used to run each listed state.js, and skipped this one when its jobs ran past the timeout. Read as data, the
// file queues nothing, so its hub is named like any other. The reader takes only a file that starts with the assignment
// (statefile.test.cjs), so the same code before it leaves a file whose hub is not named: at once, with nothing run.
test("a state.js that queues promise jobs forever is read as data: its hub is named, and the script still ends with exit 0", () => {
  const r = repo(), loop = hub(r), before = hub(r), good = hub(r);
  const jobs = "(function f(){ Promise.resolve().then(f) })();\n";
  fs.writeFileSync(path.join(loop, "state.js"), stateText(r, 45) + jobs);
  fs.writeFileSync(path.join(before, "state.js"), jobs + stateText(r, 45));
  registry(r, [loop, before, good]);
  const started = Date.now();
  const res = spawnSync(process.execPath, [SCRIPT], { input: json(r), encoding: "utf8", cwd: os.tmpdir(), timeout: 15000 });
  assert.strictEqual(res.signal, null, "the script did not end by itself");
  assert.strictEqual(res.status, 0);
  assert.ok(Date.now() - started < 10000, `took ${Date.now() - started} ms`);
  assert.strictEqual(res.stdout, block(loop) + block(good));
});
