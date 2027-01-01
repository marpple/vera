"use strict";
// Keeps true: codereview.cjs, which a hub at very-low runs for each change a worker wants to commit (references/
// code-review.md). It shows the worktree's uncommitted change, new files included, and records exactly what it showed as
// a git tree; only an approval of that tree, in Plannotator's page or in the chat, gives a `commit: <tree>`; a change
// made after it was shown is not approved, and neither is a page closed without a decision; `check` names every commit
// the developer did not approve, and a rebase without a conflict keeps the approvals; on Orca a decision wakes the hub,
// and a page the hub ended itself does not; without Plannotator the same record is kept for a review in the chat; the
// worker's index, branch, and files are never touched; two commands for one item take turns, so two starts at the same
// moment give one page and one unit, and a lock is taken over only when its holder is gone or it is too old to be held.
// A fake `plannotator` stands in for the real one: it serves a page on 127.0.0.1, takes a decision from decide.json next
// to its log, or from POST /api/exit, and prints one JSON line, as `plannotator review --gate --json` does; it ends by
// itself when that folder is gone, or after five minutes. A fake `orca` records what it is asked to send.
require("./git-env.cjs");
require("./real-git.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { sleep, until, publishDecision, fakeOrca } = require("./helpers.cjs");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "codereview.cjs");

const FAKE = `#!/usr/bin/env node
"use strict";
const fs = require("fs"), http = require("http"), path = require("path");
const args = process.argv.slice(2);
const log = d => fs.appendFileSync(process.env.FAKE_RECORD, JSON.stringify(d) + "\\n");
log({ pn: args, browser: process.env.PLANNOTATOR_BROWSER, pid: process.pid });
if (process.env.FAKE_PN_MODE === "fail") { console.error("no such folder"); process.exit(1); }
const session = "s" + process.pid;
let settled = false;
const settle = d => { if (settled) return; settled = true; setTimeout(() => { console.log("a line that is not JSON"); console.log(JSON.stringify(d)); process.exit(0); }, Number(process.env.FAKE_PN_DELAY || 100)); };
const srv = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/exit") { res.end('{"ok":true}'); settle({ decision: "dismissed", message: "Review session closed without feedback." }); }
  else if (req.url === "/api/diff") res.end(JSON.stringify({ rawPatch: "x".repeat(200000), serverSession: session }));
  else { res.statusCode = 404; res.end(); }
});
srv.listen(0, "127.0.0.1", () => fs.writeFileSync(process.env.PLANNOTATOR_READY_FILE, JSON.stringify({ url: "http://localhost:" + srv.address().port }) + "\\n"));
const decide = path.join(path.dirname(process.env.PLANNOTATOR_READY_FILE), "decide.json");
setTimeout(() => process.exit(0), 300000); // a run cut short, with no test.after, leaves no fake behind for long
setInterval(() => {
  if (!fs.existsSync(path.dirname(decide))) process.exit(0); // its test is over
  if (!fs.existsSync(decide)) return;
  const d = JSON.parse(fs.readFileSync(decide, "utf8"));
  fs.unlinkSync(decide);
  if (d.crash) process.exit(3);
  settle(d);
}, 30);
`;
const FAKE_ORCA = `#!/usr/bin/env node
require("fs").appendFileSync(process.env.FAKE_RECORD, JSON.stringify({ orca: process.argv.slice(2) }) + "\\n");
// FAKE_ORCA_HOLD names a file: the answer waits until the test writes it.
for (const hold = process.env.FAKE_ORCA_HOLD; hold && !require("fs").existsSync(hold);) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
if (process.env.FAKE_ORCA_FAILS) process.exit(1);
`;

const dirs = [], pids = [];
const tmp = name => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name))); dirs.push(d); return d; };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
// Each fake by its own pid: it leads no process group, since the detached page process started it, and that process
// ends by itself once the fake's output closes.
test.after(() => {
  for (const p of new Set(pids)) { try { process.kill(p, "SIGKILL"); } catch { /* ended */ } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

const git = (wt, ...a) => execFileSync("git", ["-C", wt, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (ctx, f, text) => { fs.mkdirSync(path.dirname(path.join(ctx.wt, f)), { recursive: true }); fs.writeFileSync(path.join(ctx.wt, f), text); };

// A repo with one commit on main, a branch checked out, and a hub folder beside it.
function setup({ plannotator = true, withPs = true } = {}) {
  const wt = tmp("codereview-wt-"), hub = tmp("codereview-hub-"), bin = tmp("codereview-bin-");
  execFileSync("git", ["init", "-q", "-b", "main", wt]);
  fs.writeFileSync(path.join(wt, "a.txt"), Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\n") + "\n");
  fs.writeFileSync(path.join(wt, ".gitignore"), "ignored.log\n");
  git(wt, "add", "-A"); git(wt, "commit", "-qm", "first");
  git(wt, "switch", "-qc", "feat/x");
  if (plannotator) fs.writeFileSync(path.join(bin, "plannotator"), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "orca"), FAKE_ORCA, { mode: 0o755 });
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  const gitBin = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  fs.symlinkSync(gitBin, path.join(bin, "git"));
  const record = path.join(bin, "record");
  fs.writeFileSync(record, "");
  return { wt, hub, bin, record, PATH: withPs ? `${bin}:/usr/bin:/bin` : bin };
}
// read waits up to VERA_CODE_REVIEW_GRACE_MS for a decision on its way and returns as soon as it is there, so the tests give
// it long enough for a slow machine. A read that must answer pending passes PENDING, or it would wait all of that.
const PENDING = { VERA_CODE_REVIEW_GRACE_MS: "300" };
const run = (ctx, args, env = {}) => new Promise(resolve => {
  execFile(process.execPath, [ctx.script || SCRIPT, ...args], {
    env: { PATH: ctx.PATH, HOME: ctx.hub, FAKE_RECORD: ctx.record, VERA_CODE_REVIEW_GRACE_MS: "15000", ...env }, encoding: "utf8", timeout: 30000,
  }, (err, stdout) => resolve({ code: err ? err.code : 0, out: stdout.trim() }));
});
const records = ctx => fs.readFileSync(ctx.record, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
const decide = (ctx, d, item = "N1") => publishDecision(path.join(ctx.hub, "code-review", item, "decide.json"), d);
// The fake removes decide.json when it takes the decision; the page writes u<n>.json once the fake has printed it.
const taken = (ctx, item = "N1") => !fs.existsSync(path.join(ctx.hub, "code-review", item, "decide.json"));
const onDisk = (ctx, n, item = "N1") => fs.existsSync(path.join(ctx.hub, "code-review", item, `u${n}.json`));
const start = async (ctx, extra = [], env = {}, item = "N1") => {
  const r = await run(ctx, ["start", ctx.hub, item, ctx.wt, ...extra], env);
  for (const p of records(ctx).filter(x => x.pn)) pids.push(p.pid);
  return r;
};
const treeOf = out => (out.match(/^commit: ([0-9a-f]{40})$/m) || [])[1];
// Commits everything in the worktree, as the worker does after `commit:`.
const commit = (ctx, msg) => { git(ctx.wt, "add", "-A"); git(ctx.wt, "commit", "-qm", msg); return git(ctx.wt, "rev-parse", "HEAD^{tree}"); };
const unit = async (ctx, f, text) => {
  write(ctx, f, text);
  await start(ctx);
  decide(ctx, { decision: "approved", message: "ok" });
  const r = await run(ctx, ["read", ctx.hub, "N1"]);
  assert.strictEqual(commit(ctx, `change ${f}`), treeOf(r.out), r.out);
};

test("a wrong call is refused with exit 2", async () => {
  const ctx = setup();
  for (const args of [[], ["start"], ["start", ctx.hub, "N1"], ["start", ctx.hub, "../x", ctx.wt], ["start", ctx.hub, "N1", ctx.wt, "--title"],
    ["start", ctx.hub, "N1", ctx.hub], ["read", ctx.hub], ["check", ctx.hub, "N1", ctx.wt], ["approve", ctx.hub, "N1", "x"]]) {
    const r = await run(ctx, args);
    assert.strictEqual(r.code, 2, JSON.stringify(args));
    assert.match(r.out, /^refused: /);
  }
});

test("tool says whether Plannotator is installed, in ~/.local/bin too", async () => {
  const ctx = setup();
  assert.deepStrictEqual(await run(ctx, ["tool"]), { code: 0, out: `ok: ${path.join(ctx.bin, "plannotator")}` });
  const local = path.join(ctx.hub, ".local", "bin");
  fs.mkdirSync(local, { recursive: true });
  fs.renameSync(path.join(ctx.bin, "plannotator"), path.join(local, "plannotator"));
  assert.strictEqual((await run(ctx, ["tool"])).out, `ok: ${path.join(local, "plannotator")}`);
  fs.unlinkSync(path.join(local, "plannotator"));
  assert.match((await run(ctx, ["tool"])).out, /^missing: plannotator is not installed/);
});

test("start opens the worktree's uncommitted change, gated, with no browser of its own, and lists its files", async () => {
  const ctx = setup();
  write(ctx, "a.txt", "changed\n"); write(ctx, "src/new.js", "1\n2\n"); write(ctx, "ignored.log", "noise\n");
  const before = [git(ctx.wt, "status", "--porcelain"), git(ctx.wt, "rev-parse", "HEAD")];
  const r = await start(ctx, ["--title", "N1: tags"]);
  assert.match(r.out, /^open: http:\/\/localhost:\d+ \(unit 1\)\n/);
  assert.match(r.out, /\nfiles:\na\.txt \+1 -20\nsrc\/new\.js \+2 -0$/);
  const [p] = records(ctx);
  assert.deepStrictEqual(p.pn, ["review", "--git", "--diff-type", "uncommitted", "--no-git-remote-check", "--gate", "--json", "--title", "N1: tags", ctx.wt]);
  assert.strictEqual(p.browser, "none");
  assert.deepStrictEqual([git(ctx.wt, "status", "--porcelain"), git(ctx.wt, "rev-parse", "HEAD")], before, "the index and the branch are as they were");
  assert.strictEqual((await start(ctx)).out, r.out, "the same page while the change is the same");
  assert.strictEqual(records(ctx).filter(x => x.pn).length, 1);
  assert.strictEqual((await run(ctx, ["stop", ctx.hub, "N1"])).out, "stopped: N1 unit 1");
  await until("the page to end", () => !alive(p.pid));
});

test("start with nothing uncommitted says nothing: and opens no page", async () => {
  const ctx = setup();
  assert.match((await start(ctx)).out, /^nothing: /);
  assert.deepStrictEqual(records(ctx), []);
});

test("an approval gives the tree that was shown, and the commit of it passes check", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "approved", message: "Looks right." });
  const r = await run(ctx, ["read", ctx.hub, "N1"]);
  assert.match(r.out, /^approved: unit 1\ncommit: [0-9a-f]{40}\nmessage:\nLooks right\.$/);
  assert.strictEqual((await run(ctx, ["read", ctx.hub, "N1"])).out, r.out, "a second read, after a compaction, says the same");
  assert.strictEqual((await start(ctx)).out, r.out, "so does start, while the change is still that one");
  assert.strictEqual(commit(ctx, "b"), treeOf(r.out));
  assert.deepStrictEqual(await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"]), { code: 0, out: "ok: 1 commit, each approved" });
});

test("notes give annotated: with the message and no tree, and the next start is the next unit", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "annotated", message: "b.txt: rename it." });
  const r = await run(ctx, ["read", ctx.hub, "N1"]);
  assert.strictEqual(r.out, "annotated: unit 1\nmessage:\nb.txt: rename it.");
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^refused: unit 1 was annotated/);
  // The worker answered the notes without a change: the same change is shown again, and can then be approved.
  assert.match((await start(ctx)).out, /^open: \S+ \(unit 2\)/);
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^approved: unit 2\ncommit: /);
});

test("notes written while the worktree was changing are given before the newer change is shown", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  write(ctx, "b.txt", "newer\n");
  decide(ctx, { decision: "annotated", message: "b.txt: no." });
  await until("u1.json", () => onDisk(ctx, 1));
  assert.strictEqual((await start(ctx)).out, "annotated: unit 1\nmessage:\nb.txt: no.");
  assert.match((await start(ctx)).out, /^open: \S+ \(unit 2\)/);
  await run(ctx, ["stop", ctx.hub, "N1"]);
});

test("a change made after it was shown is not approved, in the page or in the chat", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  write(ctx, "b.txt", "something else\n");
  decide(ctx, { decision: "approved", message: "ok" });
  let r = await run(ctx, ["read", ctx.hub, "N1"]);
  assert.match(r.out, /^changed: /);
  assert.strictEqual(treeOf(r.out), undefined);
  assert.match((await start(ctx)).out, /^open: \S+ \(unit 2\)/);
  write(ctx, "c.txt", "c\n");
  r = await run(ctx, ["approve", ctx.hub, "N1"]);
  assert.match(r.out, /^changed: /);
  commit(ctx, "sneaked in");
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).code, 1);
});

test("a page closed without a decision, or that ended by itself, is not an approval; the chat can still approve", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  assert.strictEqual((await run(ctx, ["read", ctx.hub, "N1"], PENDING)).out, "pending: unit 1, the page is still open with no decision yet");
  decide(ctx, { decision: "dismissed", message: "Review session closed without feedback." });
  let r = await run(ctx, ["read", ctx.hub, "N1"]);
  assert.match(r.out, /^closed: unit 1\b/);
  assert.strictEqual(treeOf(r.out), undefined);
  assert.match((await start(ctx)).out, /^open: \S+ \(unit 2\)/);
  decide(ctx, { crash: true });
  await until("the page to take decide.json", () => taken(ctx));
  assert.match((await run(ctx, ["read", ctx.hub, "N1"])).out, /^closed: unit 2\b/);
  r = await run(ctx, ["approve", ctx.hub, "N1"]);
  assert.strictEqual(commit(ctx, "b"), treeOf(r.out));
});

test("approve from the chat ends an open page, but a decision already made in the page comes first", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  const pid = records(ctx)[0].pid;
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^approved: unit 1\ncommit: [0-9a-f]{40}$/);
  await until("the page to end", () => !alive(pid));
  commit(ctx, "b");
  write(ctx, "c.txt", "c\n");
  await start(ctx, [], { FAKE_PN_DELAY: "700" });
  decide(ctx, { decision: "annotated", message: "no" });
  await until("the page to take the decision", () => taken(ctx));
  assert.strictEqual((await run(ctx, ["approve", ctx.hub, "N1"])).out, "annotated: unit 2\nmessage:\nno");
});

test("check names every commit without an approval, and a rebase without a conflict keeps the approvals", async () => {
  const ctx = setup();
  await unit(ctx, "b.txt", "b\n");
  await unit(ctx, "a.txt", fs.readFileSync(path.join(ctx.wt, "a.txt"), "utf8").replace("line 18", "line eighteen"));
  git(ctx.wt, "switch", "-q", "main");
  write(ctx, "a.txt", "line 0\n" + fs.readFileSync(path.join(ctx.wt, "a.txt"), "utf8"));
  commit(ctx, "main moved");
  git(ctx.wt, "switch", "-q", "feat/x");
  git(ctx.wt, "rebase", "-q", "main");
  assert.deepStrictEqual(await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"]), { code: 0, out: "ok: 2 commits, each approved" });
  write(ctx, "c.txt", "c\n");
  commit(ctx, "Nobody saw this");
  const r = await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"]);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.out, `unapproved: ${git(ctx.wt, "rev-parse", "HEAD")} Nobody saw this`);
  const bad = await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "origin/none"]);
  assert.strictEqual(bad.code, 2);
  assert.match(bad.out, /^cannot check: /);
});

test("a conflict resolved in a rebase is shown before the rebase goes on", async () => {
  const ctx = setup();
  await unit(ctx, "a.txt", "mine\n");
  await unit(ctx, "later.txt", "a later commit, which the rebase replays without a conflict\n");
  git(ctx.wt, "switch", "-q", "main"); write(ctx, "a.txt", "theirs\n"); commit(ctx, "theirs");
  git(ctx.wt, "switch", "-q", "feat/x");
  assert.throws(() => git(ctx.wt, "rebase", "main"));
  write(ctx, "a.txt", "both\n");
  await start(ctx);
  decide(ctx, { decision: "approved", message: "ok" });
  const tree = treeOf((await run(ctx, ["read", ctx.hub, "N1"])).out);
  // as protocol rule 14 has the worker do it: commit at the stop, compare, then let the rebase replay the rest
  git(ctx.wt, "add", "-A");
  assert.strictEqual(git(ctx.wt, "write-tree"), tree);
  git(ctx.wt, "commit", "-q", "--no-edit");
  assert.strictEqual(git(ctx.wt, "rev-parse", "HEAD^{tree}"), tree);
  git(ctx.wt, "-c", "core.editor=true", "rebase", "--continue");
  assert.notStrictEqual(git(ctx.wt, "rev-parse", "HEAD^{tree}"), tree, "a later commit was replayed on top");
  assert.deepStrictEqual(await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"]), { code: 0, out: "ok: 2 commits, each approved" });
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main", "HEAD~1"])).out, "ok: 1 commit, each approved", "check reads the head it is given");
});

// The resolved file is the branch's own again, so the commit's tree is one the developer approved, on another parent:
// main's change to that line is gone, and nobody was asked.
test("a conflict resolved without an ask by taking the branch's side is unapproved", async () => {
  const ctx = setup();
  const lines = n => Array.from({ length: 20 }, (_, i) => (i === 4 ? n : `line ${i + 1}`)).join("\n") + "\n";
  await unit(ctx, "a.txt", lines("mine"));
  git(ctx.wt, "switch", "-q", "main"); write(ctx, "a.txt", lines("a fix on main")); commit(ctx, "theirs");
  git(ctx.wt, "switch", "-q", "feat/x");
  assert.throws(() => git(ctx.wt, "rebase", "main"));
  git(ctx.wt, "checkout", "--theirs", "a.txt"); git(ctx.wt, "add", "-A");
  git(ctx.wt, "-c", "core.editor=true", "rebase", "--continue");
  const r = await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"]);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /^unapproved: [0-9a-f]{40} change a\.txt$/);
});

test("accept records the commits made at another level, and only those", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n"); commit(ctx, "at low");
  assert.strictEqual((await run(ctx, ["accept", ctx.hub, "N1", ctx.wt, "main"])).out, "ok: 1 commit accepted as it is");
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).code, 0);
  write(ctx, "c.txt", "c\n"); commit(ctx, "at very-low");
  assert.match((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, /^unapproved: [0-9a-f]{40} at very-low$/);
  // A second run would accept the commit nobody read.
  const again = await run(ctx, ["accept", ctx.hub, "N1", ctx.wt, "main"]);
  assert.strictEqual(again.code, 2);
  assert.match(again.out, /^refused: N1 already has a record/);
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).code, 1);
});

test("on Orca a decision wakes the hub; a page the hub ended does not", async () => {
  const ctx = setup();
  const sent = () => records(ctx).filter(x => x.orca).map(x => x.orca);
  write(ctx, "b.txt", "b\n");
  await start(ctx, ["--run", "run_1"]);
  await run(ctx, ["stop", ctx.hub, "N1"]);
  await sleep(400);
  assert.deepStrictEqual(sent(), []);
  await start(ctx, ["--run", "run_1"]);
  decide(ctx, { decision: "approved", message: "ok" });
  await until("the page to ask orca", () => sent().length);
  const [m] = sent();
  assert.strictEqual(sent().length, 1);
  const opt = k => m[m.indexOf(k) + 1];
  assert.deepStrictEqual(m.slice(0, 2), ["orchestration", "send"]);
  assert.strictEqual(opt("--to"), "run:run_1");
  assert.strictEqual(opt("--type"), "question", "a status wakes no one");
  assert.strictEqual(opt("--subject"), "N1: code review decided");
  assert.match(opt("--body"), /codereview\.cjs read/);
  assert.match((await run(ctx, ["read", ctx.hub, "N1"])).out, /^approved: unit 2\n/);
});

test("a wake Orca refuses is not tried again once the hub has read the decision", async () => {
  const ctx = setup(), sent = () => records(ctx).filter(x => x.orca).length, hold = path.join(ctx.bin, "answer-now");
  write(ctx, "b.txt", "b\n");
  // Orca keeps its refusal back until the hub has read: on a busy machine the read took longer than any wait between two tries.
  await start(ctx, ["--run", "run_1"], { FAKE_ORCA_FAILS: "1", FAKE_ORCA_HOLD: hold, VERA_WAKE_RETRY_MS: "20" });
  decide(ctx, { decision: "approved", message: "ok" });
  await until("the first try", sent);
  assert.match((await run(ctx, ["read", ctx.hub, "N1"])).out, /^approved: unit 1\n/);
  fs.writeFileSync(hold, "");
  await sleep(1200);
  assert.strictEqual(sent(), 1);
});

// approval.test.cjs holds the table of what else Orca can answer.
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]])
  test(`${channel}: a decision whose notice Orca stored without an answer is not told again`, async () => {
    const at = f => path.join(__dirname, "..", folder, "hub", f), ctx = { ...setup(), script: at("scripts/codereview.cjs") }, orca = fakeOrca(ctx.bin);
    orca.mode("lost");
    write(ctx, "b.txt", "b\n");
    await start(ctx, ["--run", "run_1"], { VERA_WAKE_RETRY_MS: "20" });
    decide(ctx, { decision: "approved", message: "ok" });
    await until("the fifth try", () => orca.tries().length === 5);
    assert.strictEqual(orca.stored().length, 1);
    const inbox = { result: { messages: [{ ...orca.stored()[0], type: "question", sequence: 1, from_handle: "term_hub" }] } };
    assert.strictEqual(require(at("templates/sync.cjs")).pending({}, inbox, null, null, new Set(["N1"]), {}).count, 0);
  });

test("with --chat no page opens although Plannotator is installed, and the chat's approval is recorded", async () => {
  const ctx = setup();
  fs.writeFileSync(path.join(ctx.wt, "b.txt"), "new\n");
  assert.strictEqual((await start(ctx, ["--chat", "--title", "N1: b"])).out, "chat: (unit 1) the developer approves in the chat: show the change in the chat\nfiles:\nb.txt +1 -0");
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^approved: unit 1\ncommit: [0-9a-f]{40}$/);
});

test("without Plannotator, or when its page does not open, start says chat: and the chat's approval is recorded the same way", async () => {
  const ctx = setup({ plannotator: false });
  write(ctx, "b.txt", "b\n");
  const r = await start(ctx);
  assert.strictEqual(r.out, "chat: (unit 1) Plannotator is not installed: show the change in the chat\nfiles:\nb.txt +1 -0");
  assert.strictEqual(r.code, 0);
  assert.strictEqual((await run(ctx, ["read", ctx.hub, "N1"])).out, "pending: unit 1, shown in the chat with no answer recorded yet");
  const ok = await run(ctx, ["approve", ctx.hub, "N1"]);
  assert.strictEqual(commit(ctx, "b"), treeOf(ok.out));
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).code, 0);

  const broken = setup();
  write(broken, "b.txt", "b\n");
  assert.match((await start(broken, ["--run", "run_1"], { FAKE_PN_MODE: "fail" })).out, /^chat: \(unit 1\) the page did not open: .*no such folder/);
  await sleep(400);
  assert.deepStrictEqual(records(broken).filter(x => x.orca), [], "a page that never opened wakes no one");
  assert.match((await run(broken, ["approve", broken.hub, "N1"])).out, /^approved: unit 1\n/);
});

test("without ps the page is still recognised and ended, and stop without an item ends every page", async () => {
  const ctx = setup({ withPs: false });
  write(ctx, "b.txt", "b\n");
  const a = await start(ctx);
  assert.match(a.out, /^open: /);
  assert.strictEqual((await start(ctx)).out, a.out);
  await start(ctx, [], {}, "N2");
  assert.deepStrictEqual((await run(ctx, ["stop", ctx.hub])).out.split("\n").sort(), ["stopped: N1 unit 1", "stopped: N2 unit 1"]);
  for (const p of records(ctx).filter(x => x.pn)) await until(`page ${p.pid} to end`, () => !alive(p.pid));
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "nothing open: no code review page is open");
});

test("a hook that changes what is committed is found by check", async () => {
  const ctx = setup();
  fs.writeFileSync(path.join(ctx.wt, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho formatted >> b.txt\ngit add b.txt\n", { mode: 0o755 });
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "approved", message: "ok" });
  const tree = treeOf((await run(ctx, ["read", ctx.hub, "N1"])).out);
  assert.notStrictEqual(commit(ctx, "b"), tree);
  assert.match((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, /^unapproved: /);
});

// macOS ps escapes the bytes of a non-ASCII path when no UTF-8 locale is set, so the page is recognised by a token of
// plain letters, and the worktree may be a linked one whose path holds such characters.
test("a hub folder and a linked worktree with non-ASCII names and a space work, with no locale set", async () => {
  const ctx = setup();
  const hub = path.join(ctx.hub, "허브 h"), wt = path.join(ctx.hub, "워크 트리");
  fs.mkdirSync(hub);
  git(ctx.wt, "worktree", "add", "-q", "-b", "feat/y", wt, "main");
  const c = { ...ctx, hub, wt };
  write(c, "b.txt", "b\n"); write(c, "ignored.log", "x\n");
  const env = { LANG: "", LC_ALL: "C", HOME: ctx.hub };
  const r = await start(c, [], env);
  assert.match(r.out, /^open: \S+ \(unit 1\)\nfiles:\nb\.txt \+1 -0$/);
  assert.strictEqual((await run(c, ["read", hub, "N1"], { ...env, ...PENDING })).out, "pending: unit 1, the page is still open with no decision yet");
  assert.strictEqual((await start(c, [], env)).out, r.out);
  decide(c, { decision: "approved", message: "" });
  const ok = await run(c, ["read", hub, "N1"], env);
  assert.strictEqual(commit(c, "b"), treeOf(ok.out));
  assert.strictEqual((await run(c, ["check", hub, "N1", wt, "main"], env)).out, "ok: 1 commit, each approved");
  // macOS finds a folder by either form of its name, and git answers with the one on disk: the same worktree, not another.
  if (process.platform === "darwin") assert.strictEqual((await run(c, ["check", hub, "N1", wt.normalize("NFD"), "main"], env)).out, "ok: 1 commit, each approved");
});

// git trusts an index entry only when it is older than the index file. A copy of the index is newer than every entry, so
// an edit that keeps a file's size within the same second would go unseen.
test("an edit right after a commit that keeps the file's size is still seen", async () => {
  const ctx = setup();
  await sleep(1000 - (Date.now() % 1000) + 20); // the commit and the edit below fall in one second
  write(ctx, "b.txt", "aaaa\n"); commit(ctx, "b");
  write(ctx, "b.txt", "bbbb\n");
  await sleep(1100); // a copy of the index made now is newer than the edit: with its own time it would hide it
  assert.match((await start(ctx)).out, /^open: \S+ \(unit 1\)\nfiles:\nb\.txt \+1 -1$/);
  await run(ctx, ["stop", ctx.hub, "N1"]);
});

// A Codex hub's sandbox lets nothing write into the repository's .git, and a hub has no business there anyway: the
// objects of what it shows go into the hub folder, with the repository's own objects read beside them.
test("showing and approving a change writes nothing into the repository's .git", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n"); write(ctx, "a.txt", "changed\n");
  const listing = () => execFileSync("find", [path.join(ctx.wt, ".git"), "-type", "f"], { encoding: "utf8" }).split("\n").sort().join("\n");
  const before = listing();
  assert.match((await start(ctx)).out, /^open: \S+ \(unit 1\)\nfiles:\na\.txt \+1 -20\nb\.txt \+1 -0$/);
  decide(ctx, { decision: "approved", message: "" });
  const ok = await run(ctx, ["read", ctx.hub, "N1"]);
  assert.match(ok.out, /^approved: unit 1\ncommit: [0-9a-f]{40}$/);
  assert.strictEqual(listing(), before);
  assert.strictEqual(commit(ctx, "b"), treeOf(ok.out));
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, "ok: 1 commit, each approved");
});

// The files of a real repository were committed long ago, so git does not hash them again and their blobs are only in
// the repository. One run that takes two snapshots (start, finding an approval nobody read yet) must still read them.
test("start after an approval nobody read answers approved, in a repository whose files are old", async () => {
  const ctx = setup();
  execFileSync("touch", ["-t", "202001010000", path.join(ctx.wt, "a.txt"), path.join(ctx.wt, ".gitignore")]);
  await sleep(1100);
  git(ctx.wt, "update-index", "--refresh");
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "approved", message: "" });
  await until("u1.json", () => onDisk(ctx, 1));
  const again = await start(ctx);
  assert.match(again.out, /^approved: unit 1\ncommit: [0-9a-f]{40}$/);
  assert.strictEqual(commit(ctx, "b"), treeOf(again.out));
});

test("a repository whose path holds a colon works", async () => {
  const ctx = setup();
  const wt = path.join(ctx.hub, "re:po");
  execFileSync("git", ["clone", "-q", ctx.wt, wt]);
  execFileSync("touch", ["-t", "202001010000", path.join(wt, "a.txt"), path.join(wt, ".gitignore")]);
  await sleep(1100);
  git(wt, "update-index", "--refresh");
  const c = { ...ctx, wt };
  write(c, "b.txt", "b\n");
  assert.match((await start(c)).out, /^open: \S+ \(unit 1\)\nfiles:\nb\.txt \+1 -0$/);
  await run(c, ["stop", ctx.hub, "N1"]);
});

// GitHub's "Update branch" puts a merge of the base on the PR's head. Nobody wrote it, so it is approved when its tree is
// what git makes of its two parents, and not when someone changed a line in it.
test("check accepts a merge of the base that git made by itself, and not one with a change of its own", async () => {
  const ctx = setup();
  await unit(ctx, "b.txt", "b\n");
  git(ctx.wt, "switch", "-q", "main"); write(ctx, "c.txt", "theirs\n"); commit(ctx, "theirs");
  git(ctx.wt, "switch", "-q", "feat/x");
  git(ctx.wt, "merge", "-q", "--no-ff", "-m", "Merge branch 'main' into feat/x", "main");
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, "ok: 2 commits, each approved");
  git(ctx.wt, "switch", "-q", "main"); write(ctx, "d.txt", "theirs\n"); commit(ctx, "more");
  git(ctx.wt, "switch", "-q", "feat/x");
  git(ctx.wt, "merge", "-q", "--no-ff", "--no-commit", "main");
  write(ctx, "b.txt", "slipped in\n");
  commit(ctx, "Merge with a change");
  const bad = await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"]);
  assert.strictEqual(bad.code, 1);
  assert.match(bad.out, /^unapproved: [0-9a-f]{40} Merge with a change$/);
});

test("leave marks where very-low ended, and accept then takes only the commits made since", async () => {
  const ctx = setup();
  await unit(ctx, "b.txt", "b\n");
  // A commit nobody read does not leave very-low with the rest: amended at the other level, it would pass for a new one.
  write(ctx, "sneaked.txt", "x\n"); commit(ctx, "sneaked in at very-low");
  const no = await run(ctx, ["leave", ctx.hub, "N1", ctx.wt, "main"]);
  assert.strictEqual(no.code, 1);
  assert.match(no.out, /^unapproved: [0-9a-f]{40} sneaked in at very-low$/);
  // The refusal is remembered: an accept now would not be the first one, which takes the whole branch as it is.
  assert.strictEqual((await run(ctx, ["accept", ctx.hub, "N1", ctx.wt, "main"])).code, 2);
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).code, 1);
  git(ctx.wt, "reset", "-q", "--hard", "HEAD~1");
  assert.match((await run(ctx, ["leave", ctx.hub, "N1", ctx.wt, "main"])).out, /^ok: N1 left very-low at [0-9a-f]{40}$/);
  // The base moves and the worker rebases at low: every commit gets a new name, and the unread one is still unread.
  git(ctx.wt, "switch", "-q", "main"); write(ctx, "base.txt", "theirs\n"); commit(ctx, "theirs");
  git(ctx.wt, "switch", "-q", "feat/x"); git(ctx.wt, "rebase", "-q", "main");
  write(ctx, "c.txt", "c\n"); commit(ctx, "made at low");
  // a second leave by mistake does not move the mark past the commit made at low
  await run(ctx, ["leave", ctx.hub, "N1", ctx.wt, "main"]);
  assert.strictEqual((await run(ctx, ["accept", ctx.hub, "N1", ctx.wt, "main"])).out, "ok: 1 commit accepted as it is");
  assert.strictEqual((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, "ok: 2 commits, each approved");
  assert.strictEqual((await run(ctx, ["accept", ctx.hub, "N1", ctx.wt, "main"])).code, 2, "no second accept without a leave");
});

// A page this script could not see (closed) may still give its decision later: read and approve both take it.
test("a decision that arrives from a page taken for closed is taken, by read and by approve", async () => {
  for (const cmd of ["read", "approve"]) {
    const ctx = setup();
    write(ctx, "b.txt", "b\n");
    await start(ctx);
    const file = path.join(ctx.hub, "code-review", "N1", "record.json");
    const rec = JSON.parse(fs.readFileSync(file, "utf8"));
    rec.units[0].state = "closed";
    fs.writeFileSync(file, JSON.stringify(rec));
    decide(ctx, { decision: "annotated", message: "b.txt: no." });
    await until("u1.json", () => onDisk(ctx, 1));
    assert.strictEqual((await run(ctx, [cmd, ctx.hub, "N1"])).out, "annotated: unit 1\nmessage:\nb.txt: no.", cmd);
  }
});

// read could not see the page (a sandbox refuses ps), wrote it down as closed, and the hub then slept through the Approve.
test("an approval in a page that read took for closed still wakes the hub, and its Close does not", async () => {
  for (const [decision, messages] of [["approved", 1], ["dismissed", 0]]) {
    const ctx = setup();
    write(ctx, "b.txt", "b\n");
    await start(ctx, ["--run", "run_1"]);
    const file = path.join(ctx.hub, "code-review", "N1", "record.json"), rec = JSON.parse(fs.readFileSync(file, "utf8"));
    rec.units[0].state = "closed";
    fs.writeFileSync(file, JSON.stringify(rec));
    decide(ctx, { decision });
    await until("u1.json", () => onDisk(ctx, 1));
    if (messages) await until("the hub to be told", () => records(ctx).some(x => x.orca)); else await sleep(600);
    assert.strictEqual(records(ctx).filter(x => x.orca).length, messages, decision);
  }
});

// "Wait with that commit" after an Approve: read, start, and check still gave the approval.
test("void takes an approval back, for read and check, until the chat approves or the change is shown again", async () => {
  const ctx = setup(), held = "held: unit 1, the developer took it back or asked to wait in the chat, so nothing is approved";
  assert.strictEqual((await run(ctx, ["void", ctx.hub, "N1"])).code, 2, "nothing was shown yet");
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "approved" });
  assert.match((await run(ctx, ["read", ctx.hub, "N1"])).out, /^approved: unit 1\n/);
  assert.match((await start(ctx)).out, /^approved: unit 1\n/, "without void the same change is not asked about again");
  assert.strictEqual((await run(ctx, ["void", ctx.hub, "N1"])).out, held);
  assert.strictEqual((await run(ctx, ["read", ctx.hub, "N1"])).out, held);
  assert.match((await start(ctx)).out, /^open: .* \(unit 2\)/, "the same change is asked about again");
  assert.match((await run(ctx, ["void", ctx.hub, "N1"])).out, /^held: unit 2/, "a page that is still open ends");
  commit(ctx, "too early");
  assert.match((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, /^unapproved: [0-9a-f]{40} too early$/);
  git(ctx.wt, "reset", "-q", "HEAD~1");
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^approved: unit 2\n/, "their later yes in the chat counts");
});

test("void keeps what the developer wrote in the page, whatever read saw of it before", async () => {
  for (const seen of ["shown", "closed"]) {
    const ctx = setup();
    write(ctx, "b.txt", "b\n");
    await start(ctx);
    const file = path.join(ctx.hub, "code-review", "N1", "record.json"), rec = JSON.parse(fs.readFileSync(file, "utf8"));
    rec.units[0].state = seen;
    fs.writeFileSync(file, JSON.stringify(rec));
    decide(ctx, { decision: "annotated", message: "b.txt: no." });
    await until("u1.json", () => onDisk(ctx, 1));
    assert.strictEqual((await run(ctx, ["void", ctx.hub, "N1"])).out, "annotated: unit 1\nmessage:\nb.txt: no.", seen);
  }
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "approved", message: "Rename it later." });
  await until("u1.json", () => onDisk(ctx, 1));
  assert.match((await run(ctx, ["void", ctx.hub, "N1"])).out, /^held: unit 1.*\nmessage:\nRename it later\.$/);
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^approved: unit 1\ncommit: [0-9a-f]{40}\nmessage:\nRename it later\.$/);
});

test("a held change that the worker changed since is new, and a committed one cannot be taken back", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  await run(ctx, ["void", ctx.hub, "N1"]);
  write(ctx, "b.txt", "c\n");
  assert.match((await run(ctx, ["read", ctx.hub, "N1"])).out, /^changed: unit 1/);
  assert.match((await start(ctx)).out, /\(unit 2\)/);
  assert.match((await run(ctx, ["approve", ctx.hub, "N1"])).out, /^approved: unit 2\n/);
  commit(ctx, "b");
  const r = await run(ctx, ["void", ctx.hub, "N1"]);
  assert.deepStrictEqual([r.code, r.out.split(",")[0]], [2, "refused: unit 2 is committed already"]);
  assert.match((await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"])).out, /^ok: 1 commit/);
  // A rebase gives the commit another tree with the same changed lines.
  git(ctx.wt, "switch", "-q", "main"); write(ctx, "other.txt", "o\n"); git(ctx.wt, "add", "-A"); git(ctx.wt, "commit", "-qm", "base moved");
  git(ctx.wt, "switch", "-q", "feat/x"); git(ctx.wt, "rebase", "-q", "main");
  assert.match((await run(ctx, ["void", ctx.hub, "N1"])).out, /^refused: unit 2 is committed already/);
});

// In a sandbox neither ps nor the page answers: the page may be open, and its decision still counts.
test("a page this command cannot reach is not taken for closed", async () => {
  const again = /this command cannot reach it: run it again outside the sandbox$/;
  const hidden = async () => {
    const ctx = setup(), refused = path.join(ctx.hub, "refused");
    fs.mkdirSync(refused);
    fs.writeFileSync(path.join(refused, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    write(ctx, "b.txt", "b\n");
    await start(ctx);
    const file = path.join(ctx.hub, "code-review", "N1", "record.json"), was = fs.readFileSync(file, "utf8"), away = JSON.parse(was);
    away.units[0].url = "http://localhost:1";
    fs.writeFileSync(file, JSON.stringify(away));
    return { ctx, blind: { PATH: `${refused}:${ctx.PATH}`, ...PENDING }, found: () => fs.writeFileSync(file, was) };
  };
  const a = await hidden(), hub = a.ctx.hub;
  for (const [args, first] of [[["read", hub, "N1"], /^pending: unit 1/], [["approve", hub, "N1"], /^refused: unit 1/], [["start", hub, "N1", a.ctx.wt], /^refused: unit 1/], [["stop", hub, "N1"], /^still open: N1 unit 1/]]) {
    const { out } = await run(a.ctx, args, a.blind);
    assert.match(out, first); assert.match(out, again);
  }
  // Without any ps the same silence counts as gone, or a page that is gone would stay for good.
  assert.match((await run(a.ctx, ["read", hub, "N1"], { PATH: path.join(hub, "none"), ...PENDING })).out, /^closed: unit 1/);
  a.found();
  decide(a.ctx, { decision: "approved" });
  assert.match((await run(a.ctx, ["read", hub, "N1"])).out, /^approved: unit 1\n/);
  // void says that the tab is still there, and notes they still leave in it are read with the hold.
  const b = await hidden();
  assert.match((await run(b.ctx, ["void", b.ctx.hub, "N1"], b.blind)).out, /^held: unit 1.*\nits page did not end: ask the developer to close that tab/);
  decide(b.ctx, { decision: "annotated", message: "b.txt: no." });
  await until("u1.json", () => onDisk(b.ctx, 1));
  assert.match((await run(b.ctx, ["read", b.ctx.hub, "N1"])).out, /^held: unit 1.*\nmessage:\nb\.txt: no\.$/);
});

test("the hold rules: a change they ask for goes to the worker, and only a wait waits", () => {
  const md = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "references", "code-review.md"), "utf8");
  assert.match(md, /\| `held:` \|[^\n]*They asked for a change: reply `CODE-CHANGES: <their words>`[^\n]*They asked to wait: open nothing and reply nothing until they lift it/);
  assert.match(md, /\*\*Taken back in the chat\.\*\* When `read` printed `approved:`, you have not replied `COMMIT` yet/);
});

test("start --chat ends the page that shows the change", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  const page = records(ctx).find(x => x.pn).pid;
  assert.match((await start(ctx, ["--chat"])).out, /^chat: \(unit 2\) the developer approves in the chat/);
  await until("the page to end", () => !alive(page));
});

// The developer closed the page without deciding and then said yes in the chat: that approval is recorded.
test("after a page closed without a decision, the chat's approval is recorded", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  decide(ctx, { decision: "dismissed", message: "" });
  await until("u1.json", () => onDisk(ctx, 1));
  assert.match((await run(ctx, ["read", ctx.hub, "N1"])).out, /^closed: unit 1/);
  const ok = await run(ctx, ["approve", ctx.hub, "N1"]);
  assert.match(ok.out, /^approved: unit 1\ncommit: [0-9a-f]{40}$/);
  assert.strictEqual(commit(ctx, "b"), treeOf(ok.out));
});

// Every command but check rewrites record.json, so the commands of one item take turns: <item>/lock holds the pid of the
// one that runs. What a command may leave in the item's folder besides the record: nothing of these.
const itemDir = (ctx, item = "N1") => path.join(ctx.hub, "code-review", item);
const lockOf = (ctx, item) => path.join(itemDir(ctx, item), "lock");
const leftover = (ctx, item) => fs.readdirSync(itemDir(ctx, item)).filter(f => f.startsWith("lock") || f.endsWith(".tmp"));
const CHAT = "chat: (unit 1) Plannotator is not installed: show the change in the chat";

// The hub runs start again while the first one still waits for the page's address.
test("two starts for one item at the same moment give the same page and one unit", async () => {
  for (let round = 1; round <= 4; round++) {
    const ctx = setup();
    write(ctx, "b.txt", "b\n");
    const [a, b] = await Promise.all([start(ctx), start(ctx)]);
    assert.deepStrictEqual([a.code, b.code], [0, 0], `round ${round}: ${a.out} / ${b.out}`);
    assert.match(a.out, /^open: http:\/\/localhost:\d+ \(unit 1\)\nfiles:\nb\.txt \+1 -0$/);
    assert.strictEqual(b.out, a.out, `round ${round}: both name the same page`);
    const pages = records(ctx).filter(x => x.pn);
    assert.strictEqual(pages.length, 1, `round ${round}: one page was started`);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(itemDir(ctx), "record.json"), "utf8")).units.length, 1, `round ${round}`);
    assert.deepStrictEqual(leftover(ctx), [], `round ${round}: no lock and no temp file is left`);
    await run(ctx, ["stop", ctx.hub, "N1"]);
    await until("the page to end", () => !alive(pages[0].pid));
  }
});

test("a lock left by a process that is gone is taken over", async () => {
  const ctx = setup({ plannotator: false });
  write(ctx, "b.txt", "b\n");
  fs.mkdirSync(itemDir(ctx), { recursive: true });
  fs.writeFileSync(lockOf(ctx), `${spawnSync(process.execPath, ["-e", ""]).pid}\n`);
  const from = Date.now();
  const r = await start(ctx);
  const took = Date.now() - from;
  assert.deepStrictEqual([r.code, r.out.split("\n")[0]], [0, CHAT]);
  // A budget, not a state: a lock whose holder is gone is taken over at the first look, and a lock that is waited for is
  // waited for 30 s or more. 10 s is far from both: this start takes under 2 s on a machine that runs other tests too.
  assert.ok(took < 10000, `start answered after ${took} ms: it does not wait for a lock nobody holds (budget 10000 ms)`);
  assert.deepStrictEqual(leftover(ctx), [], "the lock it took over is released");
});

// A lock is made and then filled with its holder's pid: in between it is empty, and its holder is alive. One that cannot
// be read says as little. Either is its holder's until it is older than any command holds a lock.
test("a lock with no pid to read is held, and taken over only when it is older than any command holds one", async () => {
  const ctx = setup({ plannotator: false });
  write(ctx, "b.txt", "b\n");
  const waits = [["N1", 0o644], ["N2", 0o000]].map(([item, mode]) => {
    fs.mkdirSync(itemDir(ctx, item), { recursive: true });
    fs.writeFileSync(lockOf(ctx, item), "", { mode });
    const w = { item, done: false };
    w.answer = start(ctx, [], {}, item).then(r => { w.done = true; return r; });
    return w;
  });
  await sleep(1000); // asserts that nothing happened: a start that took the lock over has answered long before this
  for (const w of waits) {
    assert.strictEqual(w.done, false, `${w.item}: start waits for the lock`);
    assert.strictEqual(fs.statSync(lockOf(ctx, w.item)).size, 0, `${w.item}: and leaves it as it is`);
    fs.rmSync(lockOf(ctx, w.item)); // its holder is done
    const r = await w.answer;
    assert.deepStrictEqual([r.code, r.out.split("\n")[0]], [0, CHAT], w.item);
    assert.deepStrictEqual(leftover(ctx, w.item), [], w.item);
  }
  const old = new Date(Date.now() - 3600 * 1000);
  fs.writeFileSync(lockOf(ctx), "");
  fs.utimesSync(lockOf(ctx), old, old);
  assert.strictEqual((await run(ctx, ["read", ctx.hub, "N1"])).out, "pending: unit 1, shown in the chat with no answer recorded yet");
  assert.deepStrictEqual(leftover(ctx), [], "the old lock is gone");
});

// A command that runs longer than a lock may be held loses the lock to the next command. When it ends, the lock in the
// folder is that command's, not its own.
test("a command whose lock was taken over leaves the next holder's lock where it is", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  const reading = run(ctx, ["read", ctx.hub, "N1"]); // holds the lock while it waits for a decision
  const pidIn = () => { try { return Number(fs.readFileSync(lockOf(ctx), "utf8")); } catch { return 0; } };
  await until("read to hold the lock", () => pidIn() > 0);
  fs.writeFileSync(lockOf(ctx), `${process.pid}\n`); // another command took it over
  decide(ctx, { decision: "approved", message: "" });
  assert.match((await reading).out, /^approved: unit 1\n/);
  assert.strictEqual(pidIn(), process.pid, "the lock of the command that took over is still there");
  fs.rmSync(lockOf(ctx));
});

// read holds the lock for as long as it waits for a decision on its way, and the environment may make that longer than
// start waits for a page: a lock is its holder's for the longer of the two, and a margin.
test("a lock is held for as long as read may wait for a decision, not only as long as start waits for a page", async () => {
  const ctx = setup({ plannotator: false });
  write(ctx, "b.txt", "b\n");
  fs.mkdirSync(itemDir(ctx), { recursive: true });
  fs.writeFileSync(lockOf(ctx), `${process.pid}\n`); // its holder is alive
  const made = new Date(Date.now() - 45000); // older than start's 10 s and the margin, younger than read's 60 s and the margin
  fs.utimesSync(lockOf(ctx), made, made);
  let done = false;
  const answer = start(ctx, [], { VERA_CODE_REVIEW_GRACE_MS: "60000" }).then(r => { done = true; return r; });
  await sleep(1000); // asserts that nothing happened: a start that took the lock over has answered long before this
  assert.strictEqual(done, false, "start waits for the lock");
  assert.strictEqual(Number(fs.readFileSync(lockOf(ctx), "utf8")), process.pid, "and leaves it to its holder");
  fs.rmSync(lockOf(ctx)); // its holder is done
  const r = await answer;
  assert.deepStrictEqual([r.code, r.out.split("\n")[0]], [0, CHAT]);
  assert.deepStrictEqual(leftover(ctx), []);
});

// start and read are shown to take the lock above. An old empty lock is nobody's: a command that takes the lock takes
// it over and leaves none, and a command that does not would leave it where it was.
test("approve, leave, accept, and stop take the item's lock too", async () => {
  const ctx = setup({ plannotator: false });
  write(ctx, "b.txt", "b\n");
  await start(ctx);
  const old = new Date(Date.now() - 3600 * 1000);
  for (const [cmd, says] of [["approve", /^approved: unit 1\n/], ["leave", /^ok: N1 left very-low at /], ["accept", /^ok: 0 commits accepted/], ["stop", /^nothing open: /]]) {
    fs.writeFileSync(lockOf(ctx), "");
    fs.utimesSync(lockOf(ctx), old, old);
    const r = await run(ctx, [cmd, ctx.hub, "N1", ...(["leave", "accept"].includes(cmd) ? [ctx.wt, "main"] : [])]);
    assert.match(r.out, says, cmd);
    assert.deepStrictEqual(leftover(ctx), [], `${cmd} took the old lock over and released it`);
  }
});

// The user's git configuration changes what git prints, never what this script answers. The settings come from a global
// config file of the test's own, as a user's would.
const settings = pairs => {
  const file = path.join(tmp("codereview-config-"), "config");
  for (const [key, value] of pairs) execFileSync("git", ["config", "--file", file, key, value]);
  return { GIT_CONFIG_GLOBAL: file };
};
// Stands in for ssh-keygen, which a machine may lack: it signs, and calls every signature good.
const SIGNER = `#!/bin/sh
case " $* " in
*" sign "*) for f; do :; done; printf '%s\\n' '-----BEGIN SSH SIGNATURE-----' 'ZmFrZQ==' '-----END SSH SIGNATURE-----' > "$f.sig" ;;
*" find-principals "*) echo t@example.com ;;
*" verify "*) echo 'Good "git" signature for t@example.com with ED25519 key SHA256:fake' ;;
esac
`;
// What git prints above a signed commit with log.showSignature: the signer it knows, or that it cannot tell.
function signing() {
  const dir = tmp("codereview-signer-"), signer = path.join(dir, "signer"), allowed = path.join(dir, "allowed");
  fs.writeFileSync(signer, SIGNER, { mode: 0o755 });
  fs.writeFileSync(allowed, "");
  const show = [["log.showSignature", "true"], ["gpg.ssh.program", signer]];
  return {
    sign: ctx => git(ctx.wt, "-c", "gpg.format=ssh", "-c", `gpg.ssh.program=${signer}`, "-c", "user.signingKey=key::ssh-ed25519 AAAA", "commit", "-q", "--amend", "--no-edit", "-S"),
    shown: [[/^Good "git" signature/, settings([...show, ["gpg.ssh.allowedSignersFile", allowed]])], [/^No signature/, settings(show)]],
  };
}
const logOf = (ctx, conf) => execFileSync("git", ["-C", ctx.wt, "log", "--format=%H", "-1"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, ...conf } });

test("check, leave, and accept answer the same with log.showSignature on a branch with a signed commit", async () => {
  const ctx = setup(), { sign, shown } = signing();
  // Each answer comes from a copy of the hub folder, so that no command sees what another one recorded.
  const answers = async conf => {
    const out = {};
    for (const [cmd, item] of [["check", "N1"], ["leave", "N1"], ["accept", "NEW"]]) {
      const hub = path.join(tmp("codereview-copy-"), "hub");
      fs.cpSync(ctx.hub, hub, { recursive: true });
      out[cmd] = await run(ctx, [cmd, hub, item, ctx.wt, "main"], conf);
    }
    return out;
  };
  await unit(ctx, "b.txt", "b\n");
  sign(ctx);
  const approved = await answers({}), head = git(ctx.wt, "rev-parse", "HEAD");
  assert.deepStrictEqual(approved, { check: { code: 0, out: "ok: 1 commit, each approved" }, leave: { code: 0, out: `ok: N1 left very-low at ${head}` }, accept: { code: 0, out: "ok: 1 commit accepted as it is" } });
  for (const [line, conf] of shown) {
    assert.match(logOf(ctx, conf), line, "the fixture: git prints a line above the commit");
    assert.deepStrictEqual(await answers(conf), approved);
  }
  write(ctx, "c.txt", "c\n"); commit(ctx, "Nobody saw this"); sign(ctx);
  const bad = { code: 1, out: `unapproved: ${git(ctx.wt, "rev-parse", "HEAD")} Nobody saw this` };
  for (const conf of [{}, ...shown.map(([, c]) => c)])
    assert.deepStrictEqual(await answers(conf), { check: bad, leave: bad, accept: { code: 0, out: "ok: 2 commits accepted as they are" } });
});

test("void still finds the signed commit of an approved change with log.showSignature", async () => {
  const ctx = setup(), { sign, shown } = signing();
  await unit(ctx, "b.txt", "b\n");
  sign(ctx);
  for (const conf of [{}, ...shown.map(([, c]) => c)]) {
    const r = await run(ctx, ["void", ctx.hub, "N1"], conf);
    assert.deepStrictEqual([r.code, r.out.split(",")[0]], [2, "refused: unit 1 is committed already"]);
  }
});

test("check names a commit in UTF-8 whatever i18n.logOutputEncoding says", async () => {
  const ctx = setup();
  write(ctx, "b.txt", "b\n"); commit(ctx, "Prüfung");
  const r = await run(ctx, ["check", ctx.hub, "N1", ctx.wt, "main"], settings([["i18n.logOutputEncoding", "ISO-8859-1"]]));
  assert.deepStrictEqual(r, { code: 1, out: `unapproved: ${git(ctx.wt, "rev-parse", "HEAD")} Prüfung` });
});

// The list under `files:` is what the developer reads next to the change, and all they get of it in the chat.
test("start lists the same files whatever git setting changes a diff", async t => {
  const ctx = setup(), dir = tmp("codereview-lib-"), lib = path.join(dir, "lib"), mod = path.join(ctx.wt, "mod");
  execFileSync("git", ["init", "-q", "-b", "main", lib]);
  for (const n of ["one", "two"]) { fs.writeFileSync(path.join(lib, "f"), n); git(lib, "add", "."); git(lib, "commit", "-qm", n); }
  git(ctx.wt, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", lib, "mod");
  git(mod, "checkout", "-q", "HEAD~1");
  write(ctx, "order.txt", "a\nb\nc\na\nb\nb\na\n"); commit(ctx, "a submodule");
  git(mod, "checkout", "-q", "main");
  write(ctx, "order.txt", "c\nb\na\nb\na\nc\n");
  const order = path.join(dir, "order"), attributes = path.join(dir, "attributes");
  fs.writeFileSync(order, "order.txt\nmod\n"); fs.writeFileSync(attributes, "*.txt -diff\n");
  write(ctx, "z.txt", "z\n"); write(ctx, "b.txt", "b\n");
  const list = async conf => { const hub = tmp("codereview-hub-"); return (await run(ctx, ["start", hub, "N1", ctx.wt, "--chat"], conf)).out.split("\n").slice(1); };
  const plain = ["files:", "b.txt +1 -0", "mod +1 -1", "order.txt +2 -3", "z.txt +1 -0"];
  assert.deepStrictEqual(await list({}), plain);
  for (const [key, value] of [["diff.ignoreSubmodules", "all"], ["submodule.mod.ignore", "all"], ["diff.orderFile", order], ["diff.algorithm", "histogram"], ["core.attributesFile", attributes], ["core.bigFileThreshold", "1"]])
    await t.test(key, async () => assert.deepStrictEqual(await list(settings([[key, value]])), plain));
});

// GitHub made the merge without the user's settings, so making it again must not use them either. The other way round, a
// merge that only the user's settings make by itself is one that git by default would have asked about.
const long = (name, ...changed) => Array.from({ length: 20 }, (_, i) => (changed.includes(i) ? "changed" : `${name} ${i}`)).join("\n") + "\n";
const all = files => ctx => { for (const [f, text] of Object.entries(files)) write(ctx, f, text); };
// A branch and a main that each changed the files of `base`, and a merge of the two: git's own with `conf`, or `by`'s files.
async function merged(base, ours, theirs, conf = [], by = null) {
  const ctx = setup();
  git(ctx.wt, "config", "core.autocrlf", "false"); // whatever this machine's own config says
  git(ctx.wt, "switch", "-q", "main"); base(ctx); commit(ctx, "base");
  git(ctx.wt, "switch", "-q", "feat/x"); git(ctx.wt, "merge", "-q", "--ff-only", "main");
  ours(ctx); commit(ctx, "ours");
  assert.strictEqual((await run(ctx, ["accept", ctx.hub, "N1", ctx.wt, "main"])).code, 0);
  git(ctx.wt, "switch", "-q", "main"); theirs(ctx); commit(ctx, "theirs");
  git(ctx.wt, "switch", "-q", "feat/x");
  const merge = () => git(ctx.wt, ...conf.flatMap(c => ["-c", c]), "merge", "-q", "--no-ff", "-m", "Merge main", "main");
  if (by) { assert.throws(merge); by(ctx); commit(ctx, "Merge main"); } else merge();
  return { ctx, check: (conf = {}, wt = ctx.wt) => run(ctx, ["check", ctx.hub, "N1", wt, wt === ctx.wt ? "main" : "origin/main"], conf) };
}
// One line for each letter: the base, two sides, and what `git merge-file` makes of them, where `git merge` finds a conflict.
const REPEATED = ["aaacaacbc", "aaacaac", "daacbacbc", "daacbac"];
const APPROVED = { code: 0, out: "ok: 2 commits, each approved" };
const renames = () => merged(all({ "one.txt": long("one"), "two.txt": long("two") }), all({ "one.txt": long("one", 3), "two.txt": long("two", 3) }),
  c => { for (const n of ["one", "two"]) { git(c.wt, "mv", `${n}.txt`, `${n}.md`); write(c, `${n}.md`, long(n, 15)); } });

test("check makes a merge of the base again without the user's merge settings", async t => {
  const renamed = await renames();
  assert.deepStrictEqual(await renamed.check(), APPROVED);
  for (const [key, value] of [["merge.renames", "false"], ["diff.renames", "false"], ["merge.renameLimit", "1"], ["diff.renameLimit", "1"]])
    await t.test(key, async () => assert.deepStrictEqual(await renamed.check(settings([[key, value]])), APPROVED));
  const file = settings([["merge.renames", "false"]]).GIT_CONFIG_GLOBAL;
  for (const env of [{ GIT_CONFIG_SYSTEM: file }, { GIT_CONFIG_PARAMETERS: "'merge.renames=false'" }, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "merge.renames", GIT_CONFIG_VALUE_0: "false" }])
    await t.test(`merge.renames in ${Object.keys(env)[0]}`, async () => assert.deepStrictEqual(await renamed.check(env), APPROVED));
  const attributes = path.join(tmp("codereview-attributes-"), "attributes"), ours = { ".gitattributes": "*.lock merge=ours\n" };
  fs.writeFileSync(attributes, "*.lock merge=union\n");
  const line = n => ({ "x.lock": `1\n${n}\n3\n` });
  // Merges that the setting alone makes without a conflict.
  for (const [key, value, base, mine, main] of [["merge.directoryRenames", "true", { "old/a.txt": long("a"), "old/b.txt": long("b") }, { "old/new.txt": "new\n" }, c => git(c.wt, "mv", "old", "lib")],
    ["core.attributesFile", attributes, line(2), line("ours"), all(line("theirs"))], ["merge.default", "union", line(2), line("ours"), all(line("theirs"))],
    ["merge.ours.driver", "true", { ...line(2), ...ours }, line("ours"), all(line("theirs"))],
    ["merge.renormalize", "true", { "a.txt": "1\r\n2\r\n3\r\n" }, { ".gitattributes": "*.txt text=auto\n", "a.txt": "1\n2\n3\n" }, all({ "a.txt": "1\r\nmain\r\n3\r\n" })]])
    await t.test(key, async () => {
      const { ctx, check } = await merged(all(base), all(mine), main, [`${key}=${value}`]);
      const plain = await check();
      assert.match(plain.out, /^unapproved: [0-9a-f]{40} Merge main$/);
      assert.deepStrictEqual(await check(settings([[key, value]])), plain);
      git(ctx.wt, "config", key, value);
      assert.deepStrictEqual(await check(), plain, "the same in the repo's own config");
    });
  await t.test("merge.ours.driver, on a merge git makes without it", async () => {
    const { check } = await merged(all({ "x.lock": long("n"), ...ours }), all({ "x.lock": long("n", 3) }), all({ "x.lock": long("n", 15) }));
    assert.deepStrictEqual(await check(settings([["merge.ours.driver", "true"]])), APPROVED);
  });
  await t.test("the repo's own .gitattributes still holds", async () => {
    const { check } = await merged(all({ ...line(2), ".gitattributes": "*.lock merge=union\n" }), all(line("ours")), all(line("theirs")));
    assert.deepStrictEqual(await check(), APPROVED);
  });
  // git asks about this merge, and `git merge-file` would not: it takes other lines of the file for the ones that stayed.
  await t.test("merge.ours.driver, on a merge that another diff algorithm makes", async () => {
    const [base, mine, main, other] = REPEATED.map(text => ({ "x.lock": text.split("").join("\n") + "\n" }));
    const { check } = await merged(all({ ...base, ...ours }), all(mine), all(main), [], all(other));
    for (const conf of [{}, settings([["merge.ours.driver", "true"]])]) assert.match((await check(conf)).out, /^unapproved: [0-9a-f]{40} Merge main$/);
  });
  // Read without any setting: the attributes file in the home folder.
  await t.test("the attributes file of the home folder", async () => {
    const { ctx, check } = await merged(all(line(2)), all(line("ours")), all(line("theirs")), ["merge.default=union"]);
    write({ wt: ctx.hub }, ".config/git/attributes", "*.lock merge=union\n");
    assert.match((await check()).out, /^unapproved: /);
  });
});

test("check makes a merge again in a linked worktree, a shallow clone, and a clone without its blobs, and leaves no folder", async t => {
  const { ctx, check } = await renames(), dir = tmp("codereview-clones-");
  git(ctx.wt, "config", "uploadpack.allowFilter", "true"); git(ctx.wt, "config", "uploadpack.allowAnySHA1InWant", "true");
  const clone = (...how) => ["clone", "-q", "--single-branch", "-b", "feat/x", ...how, `file://${ctx.wt}`];
  // The shallow one ends at the commit the two sides share.
  for (const [name, args] of [["linked tree", ["worktree", "add", "-q", "--detach"]], ["shallow", clone("--depth", "3")], ["partial", clone("--filter=blob:none")]])
    await t.test(name, async () => {
      const wt = path.join(dir, name);
      git(ctx.wt, ...args, wt); git(wt, "update-ref", "refs/remotes/origin/main", git(ctx.wt, "rev-parse", "main"));
      assert.deepStrictEqual(await check(settings([["merge.renames", "false"]]), wt), APPROVED);
    });
  assert.deepStrictEqual(fs.readdirSync(path.join(ctx.hub, "code-review", "N1")).sort(), ["objects", "record.json"]);
});
