"use strict";
// The hub's replies at high on the Claude app (skills/hub/references/claude-app.md, "Hub to worker"): the hub writes
// replies/<item>/<n>.md, and the worker's `sync.cjs --wait-reply <item>` exits with them, so no SendMessage prompt asks the
// developer. Each reply is printed once (replies/<item>/seen), one wait runs per item, and a reply no wait took comes back
// to the hub as an `unread` line of its own `--wait`.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const skillDir = path.join(__dirname, "..", "skills", "hub");
const within = (ms, p) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ago = min => new Date(Date.now() - min * 60000).toISOString(); // transcript times before now, whatever the clock says

function lab(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reply-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const hub = path.join(dir, "hub"), projects = path.join(dir, "projects"), worktree = "/w/app/.claude/worktrees/s1";
  fs.mkdirSync(hub);
  fs.copyFileSync(path.join(skillDir, "templates", "sync.cjs"), path.join(hub, "sync.cjs"));
  const state = more => fs.writeFileSync(path.join(hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({
    runtime: "claude-app", autonomy: "high", lastMsgAt: ago(60), workers: [{ item: "S1", path: worktree }],
    lanes: [{ items: [{ id: "S1", status: "active" }, { id: "S2", status: "active" }] }], ...extra, ...more
  })};`);
  state({});
  const tdir = path.join(projects, worktree.replace(/[^A-Za-z0-9]/g, "-"));
  fs.mkdirSync(tdir, { recursive: true });
  const file = path.join(tdir, "t.jsonl");
  const note = at => fs.appendFileSync(file, JSON.stringify({ type: "user", timestamp: at, origin: { kind: "task-notification" }, message: { content: "<task-notification>wait</task-notification>" } }) + "\n");
  const prompt = at => fs.appendFileSync(file, JSON.stringify({ type: "user", timestamp: at, message: { content: "go on" } }) + "\n");
  const add = (at, text, stop) => fs.appendFileSync(file, JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: stop, content: [{ type: "text", text }] } }) + "\n");
  // A reply as the hub writes it, aged past the one second a reply must rest before a wait takes it.
  const reply = (item, n, text, ageMs = 2000) => {
    const d = path.join(hub, "replies", item);
    fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, `${n}.md`);
    fs.writeFileSync(f, text);
    const at = new Date(Date.now() - ageMs);
    fs.utimesSync(f, at, at);
  };
  const env = more => ({ ...process.env, VERA_TRANSCRIPTS: projects, VERA_WAIT_MS: "100", ...more });
  const start = (args, more) => {
    const p = spawn(process.execPath, [path.join(hub, "sync.cjs"), ...args], { env: env(more) });
    let out = "";
    p.stdout.on("data", d => { out += d; });
    p.stderr.on("data", d => { out += d; });
    t.after(() => { try { p.kill("SIGKILL"); } catch {} });
    return { p, exited: new Promise(r => p.on("exit", code => r({ code, out }))) };
  };
  const once = (args, more) => spawnSync(process.execPath, [path.join(hub, "sync.cjs"), ...args], { env: env(more), encoding: "utf8", timeout: 20000 });
  // A background wait that finds a reply prints it and exits at once: the exit a worker's turn wakes for.
  const waited = async item => {
    const w = start(["--wait-reply", item]);
    const r = await within(5000, w.exited);
    assert.ok(r && r.code === 0 && /--- REPLY/.test(r.out), r && r.out);
  };
  const seen = item => { try { return fs.readFileSync(path.join(hub, "replies", item, "seen"), "utf8").trim(); } catch { return null; } };
  return { hub, add, note, prompt, reply, start, once, waited, seen, state };
}

test("--wait-reply exits once the hub writes a reply, prints it, and records it as seen", { timeout: 30000 }, async t => {
  const l = lab(t);
  const w = l.start(["--wait-reply", "S1"]);
  assert.strictEqual(await within(800, w.exited), null, "--wait-reply exited with no reply");
  l.reply("S1", 1, "REVIEW: rename the flag\nsecond line\n");
  const r = await within(5000, w.exited);
  assert.ok(r, "--wait-reply did not exit after the reply");
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /^--- REPLY S1 1 \d{4}-\d\d-\d\dT[\d:.]+Z\nREVIEW: rename the flag\nsecond line\n$/);
  assert.strictEqual(l.seen("S1"), "1 1");
  assert.ok(!fs.existsSync(path.join(l.hub, "replies", "S1", "wait.pid")), "the wait left its pid behind");
});

test("--wait-reply does not exit for a reply it printed already, and prints only the new one", { timeout: 30000 }, async t => {
  const l = lab(t);
  l.reply("S1", 1, "APPROVED");
  const first = l.once(["--wait-reply", "S1", "--now"]);
  assert.match(first.stdout, /^--- REPLY S1 1 .*\nAPPROVED\n$/);
  const w = l.start(["--wait-reply", "S1"]);
  assert.strictEqual(await within(800, w.exited), null, "--wait-reply exited for a reply it had printed");
  l.reply("S1", 2, "S0 merged: rebase onto main");
  const r = await within(5000, w.exited);
  assert.ok(r, "--wait-reply did not exit after the new reply");
  assert.doesNotMatch(r.out, /APPROVED/);
  assert.match(r.out, /^--- REPLY S1 2 .*\nS0 merged: rebase onto main\n$/);
  assert.strictEqual(l.seen("S1"), "2 2");
  // Nothing new: --now prints nothing; --from prints a read reply again, for a worker the hub woke by message.
  assert.strictEqual(l.once(["--wait-reply", "S1", "--now"]).stdout, "");
  assert.match(l.once(["--wait-reply", "S1", "--now", "--from", "2"]).stdout, /^--- REPLY S1 2 /);
});

test("--wait-reply waits for a reply the hub is still writing, and ignores other items and other files", { timeout: 30000 }, async t => {
  const l = lab(t);
  l.reply("S1", 1, "too fresh", 0);
  l.reply("S2", 1, "for S2");
  fs.writeFileSync(path.join(l.hub, "replies", "S1", "notes.md"), "not a reply");
  const now = l.once(["--wait-reply", "S1", "--now"]);
  assert.strictEqual(now.status, 0);
  assert.strictEqual(now.stdout, "", "a reply written under a second ago, or another item's, was printed");
  await sleep(1200);
  assert.match(l.once(["--wait-reply", "S1", "--now"]).stdout, /^--- REPLY S1 1 .*\ntoo fresh\n$/);
});

test("a new --wait-reply replaces the running one for the same item, which exits 3 and prints nothing", { timeout: 30000 }, async t => {
  const l = lab(t);
  const old = l.start(["--wait-reply", "S1"]);
  const other = l.start(["--wait-reply", "S2"]);
  await sleep(600);
  const next = l.start(["--wait-reply", "S1"]);
  const r = await within(5000, old.exited);
  assert.ok(r, "the old wait did not exit");
  assert.strictEqual(r.code, 3, r.out);
  assert.strictEqual(r.out, "");
  assert.strictEqual(await within(300, other.exited), null, "the wait of another item was replaced");
  l.reply("S1", 1, "QUESTION: why a map?");
  const n = await within(5000, next.exited);
  assert.ok(n, "the new wait did not exit after the reply");
  assert.strictEqual(n.code, 0);
  assert.match(n.out, /QUESTION: why a map\?/);
});

test("--wait-reply ends when the level is no longer high or the hub closes, and refuses an item state.js does not name", { timeout: 30000 }, async t => {
  const l = lab(t);
  const w = l.start(["--wait-reply", "S1"]);
  await sleep(400);
  l.state({ autonomy: "medium" });
  const r = await within(5000, w.exited);
  assert.ok(r, "--wait-reply kept waiting at medium");
  assert.deepStrictEqual([r.code, r.out], [0, "autonomy medium\n"]);
  l.state({ closed: true });
  l.reply("S1", 1, "last words");
  assert.match(l.once(["--wait-reply", "S1", "--now"]).stdout, /^--- REPLY S1 1 .*\nlast words\nclosed\n$/);
  l.state({});
  const bad = l.once(["--wait-reply", "X9", "--now"]);
  assert.strictEqual(bad.status, 2);
  assert.strictEqual(l.once(["--wait-reply", "../S1", "--now"]).status, 2);
});

test("the hub's --wait prints one unread line for a reply an idle worker never took, and none while it works", { timeout: 30000 }, async t => {
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  const fast = { VERA_REPLY_GRACE_MS: "1500" };
  l.reply("S1", 1, "REVIEW: add the missing test\nmore", 0);
  assert.strictEqual(l.once(["--wait", "--now"], fast).stdout, "", "a fresh reply counted as unread");
  await sleep(1700);
  const r = l.once(["--wait", "--now"], fast);
  const m = r.stdout.match(/^(\S+) unread S1 1: REVIEW: add the missing test$/m);
  assert.ok(m, r.stdout);
  // Handled: lastMsgAt moves to its time, and the same reply does not wake the hub again.
  l.state({ lastMsgAt: m[1] });
  assert.strictEqual(l.once(["--wait", "--now"], fast).stdout, "");
  // A worker at work reads its replies at its next checkpoint: not overdue.
  l.state({ lastMsgAt: asked });
  l.add(ago(9), "Running the tests.", "tool_use");
  assert.strictEqual(l.once(["--wait", "--now"], fast).stdout, "");
});

test("with no reply= (low and medium), a second ask after a task notification is a rewrite", () => {
  // At low and medium nothing changes: a background command's notification does not make the turn's second ask new.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reply-tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const file = path.join(dir, "t.jsonl");
    const line = o => fs.appendFileSync(file, JSON.stringify(o) + "\n");
    const text = (at, t) => line({ type: "assistant", timestamp: at, message: { stop_reason: "end_turn", content: [{ type: "text", text: t }] } });
    text(ago(10), "VERA ask S1: S1: ready for review: w1. Head abc.");
    line({ type: "user", timestamp: ago(9), origin: { kind: "task-notification" }, message: { content: "<task-notification>tests</task-notification>" } });
    text(ago(8), "VERA ask S1: S1: ready for review: w1. Head abc. Tests green.");
    const c = sync.readTranscript(file);
    assert.deepStrictEqual(c.vera.map(v => v.subject), ["ready for review: w1. Head abc."]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the hub's --wait counts a worker as stopped when the turn its reply started ends without a VERA message", { timeout: 30000 }, async t => {
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  l.reply("S1", 1, "APPROVED");
  // Waiting on the hub with its reply unread: nothing for the hub yet.
  assert.strictEqual(l.once(["--wait", "--now"]).stdout, "");
  l.once(["--wait-reply", "S1", "--now"]); // the worker's wait takes it
  await sleep(50);
  l.add(new Date(Date.now() + 1000).toISOString(), "Pushed; I lost track of what comes next.", "end_turn");
  const r = l.once(["--wait", "--now"]);
  assert.match(r.stdout, /^\S+ stopped S1: Pushed; I lost track of what comes next\.$/m);
});

test("the instructions send the hub's replies at high as files, keep low and medium on SendMessage, and say what that gives up", () => {
  const read = f => fs.readFileSync(path.join(skillDir, f), "utf8");
  const skill = read("SKILL.md"), app = read("references/claude-app.md"), upgrade = read("references/upgrade.md");
  const levels = skill.match(/\n## Autonomy levels\n([\s\S]*?)(?=\n## )/)[1];
  assert.match(levels, /\| Your messages to a worker on the Claude app \| `SendMessage`, which the app asks the developer to allow, each one \| as Low \| a reply file the worker's wait reads, with no prompt;/);
  assert.match(levels, /On the Claude app, `high` skips the app's check of messages between sessions: the developer who chooses it gives up seeing each instruction to a worker before it goes\./);
  const h2w = app.match(/\n## Hub to worker\n([\s\S]*?)(?=\n## )/)[1];
  assert.match(h2w, /\*\*At `low` and `medium`\*\*, `reply --id <askId>` and `send` are both `SendMessage`/);
  assert.match(h2w, /\*\*At `high`\*\*, every `reply` and `send` to a worker that waits on you or is at work is a file/);
  assert.match(h2w, /`<hub>\/replies\/<id>\/<n>\.md`, where `n` is one more than the highest number there/);
  // The fallback: one wake by message for a reply no wait took.
  assert.match(h2w, /your `--wait` prints `unread <id> <n>` while the worker rests idle with reply `n` as its oldest unread reply/);
  assert.match(h2w, /Run node <hub>\/sync\.cjs --wait-reply <id> --now --from <n>/);
  // Level changes and old-protocol workers still go by message.
  assert.match(h2w, /At every level, two messages go by `SendMessage`: `AUTONOMY: <level>`/);
  // The trust assumption and the rule for workers.
  assert.match(h2w, /only you and your workers write the hub folder/);
  assert.match(h2w, /never a reply file, and never another item's folder under `replies\/`/);
  const proto = app.match(/\n## Protocol on the Claude app\n([\s\S]*?)(?=\n## )/)[1];
  assert.match(proto, /first run node <hub>\/sync\.cjs --wait-reply <item-id> in the background/);
  assert.match(proto, /run node <hub>\/sync\.cjs --wait-reply <item-id> --now after each status and before every push and gh pr create/);
  assert.match(proto, /Never write under <hub>\/replies\/ yourself, and never run the wait for another item\./);
  // A level change reaches a worker that waits as a turn of its own: at every level it ends that turn with no message,
  // or the hub would take what it says again as a second ask, question, or done.
  assert.match(proto, /If you wait on the hub when AUTONOMY comes, at any level, end that turn with no message/);
  assert.match(proto, /A line autonomy <level> means the hub's replies come as messages again: handle any reply printed above it, else end that turn with no message/);
  assert.match(proto, /At high, while you work, the hub's other messages/);
  // The worker names the newest reply it handled, so the hub tells a message sent after a reply from the same one again.
  assert.match(proto, /At high, every VERA line carries reply=<n>, the highest reply number you have handled for your item/);
  assert.match(app, /VERA <kind> <item-id>\[ phase=<phase>\]\[ outcome=<succeeded\|failed>\]\[ reply=<n>\]: <subject>/);
  assert.match(app, /\| Exit 0 with VERA, `stopped`, or `unread` lines \|/);
  assert.match(upgrade, /\n## Reply files on the Claude app\n[\s\S]*That text goes by `SendMessage` at every level/);
});

test("the reply's turn may ask again with the same subject, it is a new message, and a fresh read decides the same", { timeout: 30000 }, async t => {
  // FIX-DOC: the worker fixes only the walkthrough and asks "ready for review" again at the same head.
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  // A wake with no reply read (a replaced wait's exit 3) that says the same again: still one message, before and after
  // a later reply is read.
  l.note(ago(9.5));
  l.add(ago(9), "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  assert.strictEqual(l.once(["--wait", "--now"]).stdout, "");
  l.reply("S1", 1, "FIX-DOC: step 3 names the wrong file", 5 * 60000);
  await l.waited("S1");
  assert.strictEqual(l.once(["--wait", "--now"]).stdout, "", "a later read of the reply turned a rewrite into a message");
  // The reply's turn, which starts after the wait printed it, asks again, word for word.
  l.note(new Date(Date.now() + 500).toISOString());
  const again = new Date(Date.now() + 1000).toISOString();
  l.add(again, "VERA ask S1 reply=1: S1: ready for review: w1. Head abc.", "end_turn");
  const r = l.once(["--wait", "--now"]).stdout;
  assert.match(r, new RegExp(`^${new Date(again).toISOString()} VERA ask S1 reply=1: ready for review: w1\\. Head abc\\.$`, "m"));
  assert.strictEqual(r.match(/VERA ask S1/g).length, 1, r);
});

test("a stop after a reply that is not the answer is printed, and the instructions say it needs nothing", { timeout: 30000 }, async t => {
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  l.reply("S1", 1, "S0 merged: rebase onto main", 5 * 60000); // after the ask: the sync cannot tell it from the answer
  l.once(["--wait-reply", "S1", "--now"]);
  // The turn the wait's exit starts comes after the wait wrote seen.
  l.note(new Date(Date.now() + 500).toISOString());
  l.add(new Date(Date.now() + 1000).toISOString(), "Rebased; waiting for the review again.", "end_turn");
  assert.match(l.once(["--wait", "--now"]).stdout, /^\S+ stopped S1: Rebased; waiting for the review again\.$/m);
  const app = fs.readFileSync(path.join(skillDir, "references", "claude-app.md"), "utf8");
  assert.match(app, /A `stopped` line at `high` from a worker whose ask, question, or done you have not answered yet, after its wait took a reply that was not that answer \(a rebase, `PARKED`, an environment quirk\), needs nothing/);
});

test("unread names the oldest reply a dead wait never printed, and the wake's --from prints it and every later one", { timeout: 30000 }, async t => {
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  const fast = { VERA_REPLY_GRACE_MS: "1500" };
  l.reply("S1", 1, "REVIEW: one", 4000);
  l.reply("S1", 2, "PARKED", 2000);
  l.reply("S1", 3, "REVIEW: three", 0);
  await sleep(1200);
  assert.match(l.once(["--wait", "--now"], fast).stdout, /^\S+ unread S1 1: REVIEW: one$/m);
  const woke = l.once(["--wait-reply", "S1", "--now", "--from", "1"]).stdout;
  assert.deepStrictEqual(woke.match(/^--- REPLY S1 \d/gm), ["--- REPLY S1 1", "--- REPLY S1 2", "--- REPLY S1 3"]);
  // A wait printed 2 and 3 and died before the worker's turn: unread names 2, the first of what it printed.
  fs.writeFileSync(path.join(l.hub, "replies", "S1", "seen"), "3 2\n");
  await sleep(1700);
  assert.match(l.once(["--wait", "--now"], fast).stdout, /^\S+ unread S1 2: PARKED$/m);
  // The hub wrote 4 before that turn came: unread still names 2, so the wake's --from prints what the dead wait printed too.
  l.reply("S1", 4, "APPROVED", 0);
  await sleep(1200);
  assert.match(l.once(["--wait", "--now"], fast).stdout, /^\S+ unread S1 2: PARKED$/m);
  assert.deepStrictEqual(l.once(["--wait-reply", "S1", "--now", "--from", "2"]).stdout.match(/^--- REPLY S1 \d/gm), ["--- REPLY S1 2", "--- REPLY S1 3", "--- REPLY S1 4"]);
});

test("a reply written before the worker's ask, read by the wait it started, does not end that ask's wait", { timeout: 30000 }, async t => {
  const l = lab(t);
  l.reply("S1", 1, "S0 merged: rebase onto main", 120000); // came while it worked
  const asked = ago(1);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  l.once(["--wait-reply", "S1", "--now"]); // the wait it started with the ask takes the rebase at once
  // It rebased, started its wait again, and ended that turn with no message: it still waits on the review.
  l.add(new Date(Date.now() + 1000).toISOString(), "Rebased; waiting for the review again.", "end_turn");
  assert.strictEqual(l.once(["--wait", "--now"]).stdout, "");
});

test("--wait-reply ended from outside exits 143 and leaves no wait.pid, and one that cannot read state.js exits 1", { timeout: 30000 }, async t => {
  const l = lab(t);
  const w = l.start(["--wait-reply", "S1"]);
  for (let i = 0; i < 100 && !fs.existsSync(path.join(l.hub, "replies", "S1", "wait.pid")); i++) await sleep(50); // its SIGTERM handler is set by then
  await sleep(100);
  w.p.kill("SIGTERM");
  const r = await within(5000, w.exited);
  assert.ok(r, "the wait did not exit");
  assert.strictEqual(r.code, 143, r.out);
  assert.ok(!fs.existsSync(path.join(l.hub, "replies", "S1", "wait.pid")), "wait.pid left behind");
  fs.writeFileSync(path.join(l.hub, "state.js"), "window.HUB_STATE = {");
  const bad = await within(5000, l.start(["--wait-reply", "S1"]).exited);
  assert.ok(bad, "the wait did not give up on an unreadable state.js");
  assert.strictEqual(bad.code, 1, bad.out);
});

test("unread comes once the worker rested idle three minutes, even when lastMsgAt moved past the reply's own deadline", { timeout: 30000 }, async t => {
  const l = lab(t);
  const fast = { VERA_REPLY_GRACE_MS: "1500" };
  l.reply("S1", 1, "S0 merged: rebase onto main", 8 * 60000); // written long before the ask, never taken
  const asked = new Date(Date.now() - 200).toISOString();
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked }); // another worker's message moved it past the reply's time + grace
  await sleep(1800);
  assert.match(l.once(["--wait", "--now"], fast).stdout, /^\S+ unread S1 1: S0 merged: rebase onto main$/m);
});

test("an ask said again before the reply between was read stays one message after the reply is read", { timeout: 30000 }, async t => {
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  l.reply("S1", 1, "REVIEW: rename the flag", 8 * 60000); // written after the ask, not read yet
  l.note(ago(6)); // an unrelated background command finished
  l.add(ago(5), "VERA ask S1 reply=0: S1: ready for review: w1. Head abc. Tests green.", "end_turn");
  assert.doesNotMatch(l.once(["--wait", "--now"]).stdout, /VERA ask/);
  await l.waited("S1"); // now the wait prints the reply
  assert.doesNotMatch(l.once(["--wait", "--now"]).stdout, /VERA ask/, "the rewrite became a second ask once the reply was read");
});

test("a reply printed right after the worker's done, by the wait it started before it, starts a turn whose done is new", { timeout: 30000 }, async t => {
  // A rebase written while the worker watched CI: the wait it starts before its done prints it at once.
  const l = lab(t);
  l.reply("S1", 1, "S0 merged: rebase onto main", 5 * 60000);
  l.prompt(ago(10)); // the turn that ends with the first done
  await l.waited("S1"); // printed now, before the done line below
  const done1 = new Date(Date.now() + 300).toISOString();
  l.add(done1, "VERA done S1 outcome=succeeded reply=0: S1: PR #9 green\nSUMMARY: it works", "end_turn");
  l.state({ lastMsgAt: done1 });
  // The wait's exit starts the rebase turn, which ends with the follow-up done.
  l.note(new Date(Date.now() + 600).toISOString());
  l.add(new Date(Date.now() + 900).toISOString(), "VERA done S1 outcome=succeeded reply=1: S1: PR #9 green\nSUMMARY: rebased", "end_turn");
  assert.match(l.once(["--wait", "--now"]).stdout, /VERA done S1 outcome=succeeded reply=1: PR #9 green/);
});


test("a reply the worker read with --now inside its turn does not make a done it writes again after another wake a second one", { timeout: 30000 }, async t => {
  // The worker checks for replies before its push, handles the rebase in the same turn, and ends with its done. A later
  // background command (gh pr checks --watch) wakes it, and it writes the same done again: still one message.
  const l = lab(t);
  l.reply("S1", 1, "S0 merged: rebase onto main", 5 * 60000);
  l.prompt(ago(10));
  l.once(["--wait-reply", "S1", "--now"]);
  const done1 = new Date(Date.now() + 300).toISOString();
  l.add(done1, "VERA done S1 outcome=succeeded reply=1: S1: PR #9 green\nSUMMARY: it works", "end_turn");
  l.state({ lastMsgAt: ago(11) });
  l.note(new Date(Date.now() + 600).toISOString());
  l.add(new Date(Date.now() + 900).toISOString(), "VERA done S1 outcome=succeeded reply=1: S1: PR #9 green\nSUMMARY: checks green", "end_turn");
  const r = l.once(["--wait", "--now"]).stdout;
  assert.strictEqual((r.match(/VERA done S1/g) || []).length, 1, r);
});

test("a wait that took a reply finishes printing it and exits 0 even when a new wait replaces it meanwhile", { timeout: 30000 }, async t => {
  // The reply is marked seen before it is printed, and the worker drops a replaced wait's output, so a wait replaced while
  // it prints must still exit 0 with all of it. A guard, not a reproduction: on macOS and Linux a pipe write blocks until
  // done and its callback runs before the signal's handler, so this passes without the guard too.
  const l = lab(t);
  const big = "x".repeat(400000);
  l.reply("S1", 1, `REVIEW: ${big}`);
  const p = spawn(process.execPath, [path.join(l.hub, "sync.cjs"), "--wait-reply", "S1"], { env: { ...process.env, VERA_WAIT_MS: "100" } });
  t.after(() => { try { p.kill("SIGKILL"); } catch {} });
  const exited = new Promise(r => p.on("exit", code => r(code)));
  p.stdout.pause();
  for (let i = 0; i < 50 && l.seen("S1") !== "1 1"; i++) await sleep(100);
  assert.strictEqual(l.seen("S1"), "1 1", "the wait did not take the reply");
  const next = l.start(["--wait-reply", "S1"]);
  await sleep(800);
  let out = "";
  p.stdout.on("data", d => { out += d; });
  p.stdout.resume();
  assert.strictEqual(await within(5000, exited), 0);
  assert.ok(out.includes(big), "the replaced wait lost the reply it took");
  assert.strictEqual(await within(300, next.exited), null, "the new wait ended");
});

test("a follow-up done after a rebase is new even when two task notifications start its turn", { timeout: 30000 }, async t => {
  // The wait started before the done prints a rebase at once; it and gh pr checks --watch finish together, so the turn
  // begins with two notifications. The follow-up done carries reply=1, the first reply=0: two messages.
  const l = lab(t);
  l.reply("S1", 1, "S0 merged: rebase onto main", 5 * 60000);
  l.prompt(ago(10));
  await l.waited("S1");
  const done1 = new Date(Date.now() + 300).toISOString();
  l.add(done1, "VERA done S1 outcome=succeeded reply=0: S1: PR #9 green\nSUMMARY: it works", "end_turn");
  l.state({ lastMsgAt: ago(11) });
  l.note(new Date(Date.now() + 600).toISOString());
  l.note(new Date(Date.now() + 603).toISOString());
  const done2 = new Date(Date.now() + 900).toISOString();
  l.add(done2, "VERA done S1 outcome=succeeded reply=1: S1: PR #9 green\nSUMMARY: rebased", "end_turn");
  const r = l.once(["--wait", "--now"]).stdout;
  assert.strictEqual((r.match(/VERA done S1/g) || []).length, 2, r);
  assert.match(r, new RegExp(`^${done2} VERA done S1 outcome=succeeded reply=1: PR #9 green$`, "m"));
});

test("reply= is read from the VERA line, and the same number again in a later turn is the same message", () => {
  const sync = require(path.join(skillDir, "templates", "sync.cjs"));
  assert.strictEqual(sync.parseVera("VERA ask S1 reply=3: S1: ready", "t").reply, 3);
  assert.strictEqual(sync.parseVera("VERA ask S1 phase=green: S1: ready", "t").reply, null);
  assert.strictEqual(sync.parseVera("VERA ask S1 reply=x: S1: ready", "t").reply, null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reply-tr-"));
  try {
    const file = path.join(dir, "t.jsonl");
    const line = o => fs.appendFileSync(file, JSON.stringify(o) + "\n");
    const text = (at, t) => line({ type: "assistant", timestamp: at, message: { stop_reason: "end_turn", content: [{ type: "text", text: t }] } });
    const note = at => line({ type: "user", timestamp: at, origin: { kind: "task-notification" }, message: { content: "<task-notification>x</task-notification>" } });
    text(ago(10), "VERA ask S1 reply=2: S1: ready for review: w1. Head abc.");
    note(ago(9));
    text(ago(8), "VERA ask S1 reply=2: S1: ready for review: w1. Head abc. Tests green.");
    note(ago(7));
    text(ago(6), "VERA ask S1 reply=3: S1: ready for review: w1. Head def.");
    const c = sync.readTranscript(file);
    assert.deepStrictEqual(c.vera.map(v => [v.reply, v.subject]), [[2, "ready for review: w1. Head abc."], [3, "ready for review: w1. Head def."]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("an ask sent after a reply's turn ran tests in the background is a new message, though another wake came between", { timeout: 30000 }, async t => {
  // REVIEW, a fix, tests in the background, then "ready for review" again at the new head: the commonest round at high.
  const l = lab(t), asked = ago(10);
  l.add(asked, "VERA ask S1 reply=0: S1: ready for review: w1. Head abc.", "end_turn");
  l.state({ lastMsgAt: asked });
  l.reply("S1", 1, "REVIEW: rename the flag", 5 * 60000);
  await l.waited("S1");
  l.note(new Date(Date.now() + 300).toISOString()); // the reply's turn
  l.add(new Date(Date.now() + 600).toISOString(), "Renamed; running the tests in the background.", "end_turn");
  l.note(new Date(Date.now() + 900).toISOString()); // the tests finished
  const again = new Date(Date.now() + 1200).toISOString();
  l.add(again, "VERA ask S1 reply=1: S1: ready for review: w1. Head def.", "end_turn");
  assert.match(l.once(["--wait", "--now"]).stdout, new RegExp(`^${again} VERA ask S1 reply=1: ready for review: w1\\. Head def\\.$`, "m"));
});

test("at high a line without reply= is a new message after a task notification once the item has a reply, and the same one within its turn", t => {
  // A worker that leaves reply= out may have handled a reply since: the hub may hear a message twice, never lose one.
  const l = lab(t);
  l.reply("S1", 1, "S0 merged: rebase onto main", 11 * 60000);
  l.add(ago(10), "VERA ask S1: S1: ready for review: w1. Head abc.", "end_turn");
  l.add(ago(9.5), "VERA ask S1: S1: ready for review: w1. Head abc. Tests green.", "end_turn"); // a Stop hook's rewrite, same turn
  l.note(ago(9));
  l.add(ago(8), "VERA ask S1: S1: ready for review: w1. Head def.", "end_turn");
  const r = l.once(["--wait", "--now"]).stdout;
  assert.deepStrictEqual(r.match(/VERA ask S1: .*/g), ["VERA ask S1: ready for review: w1. Head abc.", "VERA ask S1: ready for review: w1. Head def."], r);
  // The hub's text says so, and tells the hub when such a repeat needs nothing.
  const app = fs.readFileSync(path.join(skillDir, "references", "claude-app.md"), "utf8");
  assert.match(app, /and at `high`, once you have written that item a reply file, also when either line lacks `reply=` and a task notification woke the worker between them: a worker that leaves the number out may then send you one message twice, never lose one\./);
  assert.match(app, /is that message again, and needs nothing, only when you have sent that worker no reply, file or message, since you handled it; after a reply of yours it is a new message/);
  assert.match(app, /\| `VERA ask <id>\[ reply=<n>\]: <q>` \|/);
  assert.match(app, /phase=approval\[ reply=<n>\]: <the command it waits on>/);
  assert.match(app, /5\. Before you start a replacement worker for an item .*run `node <hub>\/sync\.cjs --wait-reply <id> --now` yourself and drop what it prints/);
});

test("a line without reply= written again after a task notification is one message while the item has no reply, also once the level is high", t => {
  // Written at low, where it is a rewrite: raising the level must not turn it into a second message, and no reply file
  // means no reply the worker could have handled.
  const l = lab(t, { autonomy: "low" }), asked = ago(10);
  l.add(asked, "VERA ask S1: S1: ready for review: w1. Head abc.", "end_turn");
  l.note(ago(9));
  l.add(ago(8), "VERA ask S1: S1: ready for review: w1. Head abc. Tests green.", "end_turn");
  l.state({ lastMsgAt: asked, autonomy: "low" });
  assert.strictEqual(l.once(["--wait", "--now"]).stdout, "");
  l.state({ lastMsgAt: asked, autonomy: "high" });
  assert.strictEqual(l.once(["--wait", "--now"]).stdout, "", "raising the level made the rewrite a second ask");
});

test("reply= next to the colon is read, and --wait-reply takes no option as its item", { timeout: 30000 }, async t => {
  const sync = require(path.join(skillDir, "templates", "sync.cjs"));
  assert.strictEqual(sync.parseVera("VERA done S1 outcome=succeeded reply=1: S1: PR #9 green", "t").reply, 1);
  const bare = sync.parseVera("VERA done S1 reply=2:", "t");
  assert.deepStrictEqual([bare.reply, bare.subject], [2, ""]);
  assert.strictEqual(lab(t).once(["--wait-reply", "--now", "S1"]).status, 2);
});
