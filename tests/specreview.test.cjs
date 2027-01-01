"use strict";
// Keeps true: specreview.cjs, run at start.md step 3, prints `skipped:` and starts nothing without Plannotator; with it,
// starts one detached `plannotator annotate <hub>/spec.md --gate --json --result-file <hub>/spec-review/r<n>.json` with
// no browser of its own, prints the page's address, and prints it again instead of starting a second page, until
// spec.md changes; `read` gives the developer's decision even when it is read in the moments before Plannotator writes
// it, and leaves a page with no decision open; an approval counts only for the text the page opened with, as the first
// `read` finds it; no decision is lost, to the next round or to an exit asked at the same moment; it never ends a process
// that is not this round's session, and knows its own in a hub folder whose name holds letters outside ASCII, with no
// locale set; and it works without `ps`, as in a sandbox that refuses it.
// A fake `plannotator` stands in for the real one. It records how it was started, writes PLANNOTATOR_READY_FILE (unless
// FAKE_PN_NOREADY, as an older Plannotator), serves a page on 127.0.0.1 while printing a localhost address (as
// Plannotator does) that names its file at GET /api/plan, takes a decision from `decide.json` in the result's folder or
// from POST /api/exit (a plain "dismissed", or the decision already made), prints it, and writes the result file
// FAKE_PN_DELAY ms later, just before it exits. In every mode it ends by itself when the result's folder is gone, or
// after five minutes.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { execFile, spawn } = require("node:child_process");
const { until, publishDecision, FAKE_PLANNOTATOR: FAKE } = require("./helpers.cjs");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "specreview.cjs");

const dirs = [], records = [];
function tmp(name) {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  dirs.push(d);
  return d;
}

// A hub folder with a spec.md, and a bin folder with the fake plannotator and node (so PATH can leave out everything else).
// With a name, the hub folder has that name, inside a temp folder, or inside top when two hubs share one.
function setup({ withPs = true, name = "", top = tmp("specreview-hub-") } = {}) {
  const hub = path.join(top, name);
  fs.mkdirSync(hub, { recursive: true });
  fs.writeFileSync(path.join(hub, "spec.md"), "# Spec\n\n- G1: tag notes.\n");
  const bin = tmp("specreview-bin-");
  fs.writeFileSync(path.join(bin, "plannotator"), FAKE, { mode: 0o755 });
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  const record = path.join(bin, "record");
  fs.writeFileSync(record, "");
  records.push(record);
  const PATH = withPs ? `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin` : bin;
  return { hub, bin, record, PATH };
}

// read waits up to VERA_SPEC_REVIEW_GRACE_MS for a decision on its way and returns as soon as it is there, so the tests give
// it long enough for a slow machine. A read that must answer pending passes PENDING, or it would wait all of that.
const PENDING = { VERA_SPEC_REVIEW_GRACE_MS: "300" };
function run(ctx, args, env = {}, preload = []) {
  return new Promise(resolve => {
    execFile(process.execPath, [...preload, SCRIPT, ...args], {
      env: { PATH: ctx.PATH, HOME: ctx.hub, FAKE_PN_RECORD: ctx.record, VERA_SPEC_REVIEW_GRACE_MS: "15000", ...env },
      encoding: "utf8", timeout: 30000,
    }, (err, stdout) => resolve({ code: err ? err.code : 0, out: stdout.trim() }));
  });
}

const starts = ctx => fs.readFileSync(ctx.record, "utf8").split("\n").filter(Boolean).map(JSON.parse).filter(r => r.args);
const sigterms = ctx => fs.readFileSync(ctx.record, "utf8").split("\n").filter(Boolean).map(JSON.parse).filter(r => r.sigterm);
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const decide = (ctx, d) => publishDecision(path.join(ctx.hub, "spec-review", "decide.json"), d);
// The fake removes decide.json when it takes the decision.
const taken = ctx => !fs.existsSync(path.join(ctx.hub, "spec-review", "decide.json"));
const result = (ctx, n) => fs.existsSync(path.join(ctx.hub, "spec-review", `r${n}.json`));
const sha1 = f => require("node:crypto").createHash("sha1").update(fs.readFileSync(f)).digest("hex");
// What read prints for an approval of a text that spec.md no longer holds.
const changed = (ctx, n) => `decision: changed (round ${n}): spec.md is not the text the page opened with (${path.join(ctx.hub, "spec-review", `r${n}.md`)}), so nothing is approved`;
// The address in a round's log. The page writes it after its ready file, so a start that has returned may be ahead of it.
const logged = (ctx, n) => until("the address in the log", () => (/session ready: (\S+)\n/.exec(fs.readFileSync(path.join(ctx.hub, "spec-review", `r${n}.log`), "utf8")) || [])[1]);
const openJson = ctx => JSON.parse(fs.readFileSync(path.join(ctx.hub, "spec-review", "open.json"), "utf8"));

// Every session a test starts is ended by the test, or here: each by its own pid, whether start printed its address or
// not, and every process a test spawns itself.
const leftover = [];
test.after(() => {
  const pages = records.flatMap(f => { try { return starts({ record: f }).map(s => s.pid); } catch { return []; } });
  for (const pid of new Set([...leftover, ...pages])) { try { process.kill(pid, "SIGKILL"); } catch { /* ended */ } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
async function opened(ctx, extra = [], env = {}) {
  const r = await run(ctx, ["start", ctx.hub, ...extra], env);
  const m = r.out.match(/^open: (http:\/\/localhost:\d+) \(round (\d+)\)$/);
  assert.ok(m, `start printed: ${r.out}`);
  assert.strictEqual(r.code, 0);
  leftover.push(openJson(ctx).pid);
  return { url: m[1], round: Number(m[2]), pid: openJson(ctx).pid };
}

test("without plannotator on PATH or in ~/.local/bin, start prints skipped: and starts nothing", async () => {
  const ctx = setup();
  fs.unlinkSync(path.join(ctx.bin, "plannotator"));
  const r = await run(ctx, ["start", ctx.hub, "--title", "Tags: spec"]);
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /^skipped: plannotator is not installed; confirm the spec in the chat$/);
  assert.ok(!fs.existsSync(path.join(ctx.hub, "spec-review")), "nothing is written to the hub folder");
});

test("a plannotator in ~/.local/bin is found when PATH lacks that folder", async () => {
  const ctx = setup();
  const local = path.join(ctx.hub, ".local", "bin");
  fs.mkdirSync(local, { recursive: true });
  fs.renameSync(path.join(ctx.bin, "plannotator"), path.join(local, "plannotator"));
  await opened(ctx);
  await run(ctx, ["stop", ctx.hub]);
});

test("a wrong call or a hub with no spec.md is refused with exit 2", async () => {
  const ctx = setup();
  for (const args of [[], ["start"], ["open", ctx.hub], ["read", ctx.hub, "extra"], ["start", ctx.hub, "--title"], ["start", ctx.hub, "--name", "x"]]) {
    const r = await run(ctx, args);
    assert.strictEqual(r.code, 2, `args ${JSON.stringify(args)}`);
    assert.match(r.out, /^refused: usage: /);
  }
  fs.unlinkSync(path.join(ctx.hub, "spec.md"));
  const r = await run(ctx, ["start", ctx.hub]);
  assert.strictEqual(r.code, 2);
  assert.match(r.out, /^refused: no spec\.md in /);
  assert.deepStrictEqual(starts(ctx), []);
});

test("start runs plannotator annotate on spec.md, gated, as JSON, into r1.json, with no browser, detached", async () => {
  const ctx = setup();
  const o = await opened(ctx, ["--title", "Tags: spec"]);
  assert.strictEqual(o.round, 1);
  const [s] = starts(ctx);
  const result = path.join(ctx.hub, "spec-review", "r1.json");
  assert.deepStrictEqual(s.args, ["annotate", path.join(ctx.hub, "spec.md"), "--gate", "--json", "--title", "Tags: spec", "--result-file", result]);
  assert.strictEqual(s.browser, "none", "the hub opens the page itself");
  assert.strictEqual(s.ready, path.join(ctx.hub, "spec-review", "r1.ready"));
  assert.strictEqual(await logged(ctx, 1), o.url, "the fake's log names the address of its ready file, as Plannotator's does: start may see either first");
  assert.ok(!fs.existsSync(s.ready), "the ready file is gone once read");
  assert.strictEqual(s.cwd, ctx.hub);
  assert.deepStrictEqual(openJson(ctx), { pid: s.pid, round: 1, url: o.url, spec: sha1(path.join(ctx.hub, "spec.md")) });
  assert.ok(alive(s.pid), "the page outlives the command that started it");
  // start again while the page is open: the same page, no second session
  const again = await run(ctx, ["start", ctx.hub, "--title", "Tags: spec"]);
  assert.strictEqual(again.out, `open: ${o.url} (round 1)`);
  assert.strictEqual(starts(ctx).length, 1);
  const st = await run(ctx, ["stop", ctx.hub]);
  assert.strictEqual(st.out, "stopped: round 1");
  await until("the stopped page to end", () => !alive(s.pid)); // stop returns once the page no longer answers; its process leaves a moment later
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "nothing open: no spec review page is open");
});

// Both are there before the look, so which one counts hangs on no moment.
test("the address in the ready file counts before the one in the log", async () => {
  const dir = tmp("specreview-ready-"), ready = path.join(dir, "r1.ready"), log = path.join(dir, "r1.log");
  fs.writeFileSync(ready, `${JSON.stringify({ url: "http://localhost:2" })}\n`);
  fs.writeFileSync(log, "\n  Plannotator session ready: http://localhost:1\n");
  const child = Object.assign(new EventEmitter(), { unref() {} });
  assert.deepStrictEqual(await require("../skills/hub/scripts/plannotator.cjs").opened(child, ready, log, 3000), { url: "http://localhost:2" });
});

test("read gives approved, annotated, and dismissed with the developer's words, and the next start is the next round", async () => {
  const ctx = setup();
  await opened(ctx);
  decide(ctx, { decision: "annotated", feedback: "P1: allow digits.\nG1: search by tag too." });
  let r = await run(ctx, ["read", ctx.hub]);
  assert.strictEqual(r.out, "decision: annotated (round 1)\nfeedback:\nP1: allow digits.\nG1: search by tag too.");
  assert.ok(!fs.existsSync(path.join(ctx.hub, "spec-review", "open.json")), "the round is over");

  assert.strictEqual((await opened(ctx)).round, 2);
  decide(ctx, { decision: "approved", feedback: "Fine; rename later." });
  r = await run(ctx, ["read", ctx.hub]);
  assert.strictEqual(r.out, "decision: approved (round 2)\nfeedback:\nFine; rename later.");

  assert.strictEqual((await opened(ctx)).round, 3);
  decide(ctx, { decision: "approved" });
  r = await run(ctx, ["read", ctx.hub]);
  assert.strictEqual(r.out, "decision: approved (round 3)");

  assert.strictEqual((await opened(ctx)).round, 4);
  decide(ctx, { decision: "dismissed", closedBy: "tab" });
  r = await run(ctx, ["read", ctx.hub]);
  assert.strictEqual(r.out, "decision: dismissed (round 4, the page was closed)");
  for (const n of [1, 2, 3, 4]) assert.ok(fs.existsSync(path.join(ctx.hub, "spec-review", `r${n}.json`)), `r${n}.json is kept`);
});

// Plannotator writes the result file 1.5 s after the developer decides, and just before it exits. A read in between
// once found no file, ended the page, and lost the decision.
test("a decision still on its way when read runs is waited for, not lost", async () => {
  const ctx = setup();
  const env = { FAKE_PN_DELAY: "900" };
  const o = await opened(ctx, [], env);
  decide(ctx, { decision: "annotated", feedback: "G1: wrong." });
  await until("the page to take the decision", () => taken(ctx));
  const r = await run(ctx, ["read", ctx.hub], env);
  assert.strictEqual(r.out, "decision: annotated (round 1)\nfeedback:\nG1: wrong.");
  assert.deepStrictEqual(sigterms(ctx), [], "the session ended by itself");
  await until("the session to end", () => !alive(o.pid));
});

test("start after a decision that was never read prints decided: and starts no new round", async () => {
  const ctx = setup();
  await opened(ctx);
  decide(ctx, { decision: "approved" });
  await until("r1.json", () => result(ctx, 1));
  const r = await run(ctx, ["start", ctx.hub]);
  assert.strictEqual(r.out, "decided: round 1 has a decision; run read");
  assert.strictEqual(starts(ctx).length, 1);
  assert.strictEqual((await run(ctx, ["read", ctx.hub])).out, "decision: approved (round 1)");
});

// The developer may still be writing notes in the page when they answer something in the chat.
test("read with the page still open and no decision says pending and leaves it open; stop ends it through its own exit", async () => {
  const ctx = setup();
  const o = await opened(ctx);
  const r = await run(ctx, ["read", ctx.hub], PENDING);
  assert.strictEqual(r.out, "decision: pending (round 1): the page is still open, with no decision yet");
  assert.ok(alive(o.pid), "the page is left open");
  assert.strictEqual((await run(ctx, ["start", ctx.hub])).out, `open: ${o.url} (round 1)`);
  decide(ctx, { decision: "approved" });
  assert.strictEqual((await run(ctx, ["read", ctx.hub])).out, "decision: approved (round 1)", "a later read gets the decision");
  await opened(ctx);
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "stopped: round 2");
  assert.deepStrictEqual(sigterms(ctx), [], "the page's own exit was enough");
  assert.strictEqual((await opened(ctx)).round, 3, "the next start is a new round");
  await run(ctx, ["stop", ctx.hub]);
});

test("start after spec.md changed ends the open page and opens the new text as the next round", async () => {
  const ctx = setup();
  const o = await opened(ctx);
  fs.appendFileSync(path.join(ctx.hub, "spec.md"), "- G2: search by tag.\n");
  const p = await opened(ctx);
  assert.strictEqual(p.round, 2);
  await until("round 1's page to end", () => !alive(o.pid));
  assert.deepStrictEqual(sigterms(ctx), [], "through its own exit");
  assert.strictEqual(starts(ctx).length, 2);
  await run(ctx, ["stop", ctx.hub]);
});

// The developer approves just as the hub ends the page: Plannotator answers the exit with the decision already made and
// writes it 1.5 s later. Neither stop nor a start on a changed spec.md may drop it.
test("a decision that arrives while stop or start ends the page is kept for read", async () => {
  const ctx = setup();
  const env = { FAKE_PN_DELAY: "900" };
  await opened(ctx, [], env);
  decide(ctx, { decision: "annotated", feedback: "G1: no." });
  await until("the page to take the decision", () => taken(ctx));
  assert.strictEqual((await run(ctx, ["stop", ctx.hub], env)).out, "decided: round 1 has a decision; run read");
  assert.strictEqual((await run(ctx, ["read", ctx.hub], env)).out, "decision: annotated (round 1)\nfeedback:\nG1: no.");

  await opened(ctx, [], env);
  decide(ctx, { decision: "approved" });
  await until("the page to take the decision", () => taken(ctx));
  fs.appendFileSync(path.join(ctx.hub, "spec.md"), "- G3.\n");
  assert.strictEqual((await run(ctx, ["start", ctx.hub], env)).out, "decided: round 2 has a decision; run read");
  assert.strictEqual((await run(ctx, ["read", ctx.hub], env)).out, changed(ctx, 2), "the decision is kept, and it is about the text before G3");
  assert.strictEqual(starts(ctx).length, 2);
});

test("an approval of a spec.md that changed since the page opened is no approval, and what the hub writes after the first read changes no answer", async () => {
  const ctx = setup(), spec = path.join(ctx.hub, "spec.md");
  const add = line => fs.appendFileSync(spec, `${line}\n`);
  const read = async () => (await run(ctx, ["read", ctx.hub])).out;
  const shown = fs.readFileSync(spec, "utf8");
  await opened(ctx);
  add("- G2: share notes.");
  decide(ctx, { decision: "approved", feedback: "Good." });
  assert.strictEqual(await read(), `${changed(ctx, 1)}\nfeedback:\nGood.`);
  assert.strictEqual(fs.readFileSync(path.join(ctx.hub, "spec-review", "r1.md"), "utf8"), shown, "the copy the line names is the text they approved");
  // Read again after a compaction: the same, also once spec.md holds the approved text again.
  assert.strictEqual(await read(), `${changed(ctx, 1)}\nfeedback:\nGood.`);
  fs.writeFileSync(spec, shown);
  assert.strictEqual(await read(), `${changed(ctx, 1)}\nfeedback:\nGood.`);

  // The hub records the answers of the same step in the spec they approved: that takes no approval back.
  assert.strictEqual((await opened(ctx)).round, 2);
  decide(ctx, { decision: "approved" });
  assert.strictEqual(await read(), "decision: approved (round 2)");
  add("- Q1: answered.");
  assert.strictEqual(await read(), "decision: approved (round 2)");

  // Notes and a closed page say what they say, whatever the file holds.
  assert.strictEqual((await opened(ctx)).round, 3);
  add("- G3: export notes.");
  decide(ctx, { decision: "annotated", feedback: "G1: no." });
  for (let i = 0; i < 2; i++) assert.strictEqual(await read(), "decision: annotated (round 3)\nfeedback:\nG1: no.");
  assert.strictEqual((await opened(ctx)).round, 4);
  add("- G4: print notes.");
  decide(ctx, { decision: "dismissed", closedBy: "tab" });
  assert.strictEqual(await read(), "decision: dismissed (round 4, the page was closed)");

  // A page that a version before the copies opened has none: its approval stands, as it did there.
  assert.strictEqual((await opened(ctx)).round, 5);
  fs.rmSync(path.join(ctx.hub, "spec-review", "r5.md"), { force: true });
  decide(ctx, { decision: "approved" });
  assert.strictEqual(await read(), "decision: approved (round 5)");
});

test("no page opens when the copy of its text cannot be kept", async () => {
  const ctx = setup(), copy = path.join(ctx.hub, "spec-review", "r1.md");
  fs.mkdirSync(copy, { recursive: true });
  const r = await run(ctx, ["start", ctx.hub]);
  assert.deepStrictEqual([r.code, r.out.startsWith("failed: "), starts(ctx).length, fs.existsSync(path.join(ctx.hub, "spec-review", "open.json"))], [1, true, 0, false], r.out);
  fs.rmdirSync(copy);
  assert.strictEqual((await opened(ctx)).round, 1);
});

test("a page that does not answer its exit is ended with a signal", async () => {
  const ctx = setup();
  const env = { FAKE_PN_MODE: "deaf" };
  const o = await opened(ctx, [], env);
  assert.strictEqual((await run(ctx, ["read", ctx.hub], { ...env, ...PENDING })).out, "decision: pending (round 1): the page is still open, with no decision yet");
  assert.strictEqual((await run(ctx, ["stop", ctx.hub], env)).out, "stopped: round 1");
  await until("the signalled page to end", () => !alive(o.pid)); // on a busy machine it is still leaving when stop returns
  assert.deepStrictEqual(sigterms(ctx).map(s => s.sigterm), [o.pid]);
});

test("a Plannotator with no ready file is found by the address line in its log", async () => {
  const ctx = setup();
  const o = await opened(ctx, [], { FAKE_PN_NOREADY: "1" });
  assert.strictEqual(o.url, await logged(ctx, 1));
  await run(ctx, ["stop", ctx.hub]);
  await until("the stopped page to end", () => !alive(o.pid));
});

test("read after a session that ended without a decision says none and quotes its log", async () => {
  const ctx = setup();
  const o = await opened(ctx);
  await logged(ctx, 1);
  process.kill(o.pid, "SIGKILL");
  await until("the killed session to end", () => !alive(o.pid));
  const r = await run(ctx, ["read", ctx.hub]);
  assert.match(r.out, /^decision: none \(round 1\): the session ended without a decision\. Its log ends: .*Plannotator session ready: http:\/\/localhost:\d+/);
  assert.match((await run(ctx, ["read", ctx.hub])).out, /^decision: none \(round 1\): the session ended without a decision/);
});

test("read before any start says no review was started", async () => {
  const ctx = setup();
  assert.match((await run(ctx, ["read", ctx.hub])).out, /^decision: none: no spec review was started in /);
});

async function checkSilentTimeout(ctx) {
  // The timeout can kill the child before it executes even one JS statement.
  // Observe the real PID in the launching process without changing the timeout.
  fs.writeFileSync(path.join(ctx.bin, "observe.cjs"), `
    const cp = require("node:child_process"), spawn = cp.spawn;
    cp.spawn = (...args) => {
      const child = spawn(...args);
      if (args[1][0] === "annotate") require("node:fs").writeFileSync(process.env.FAKE_PN_RECORD + ".pid", String(child.pid));
      return child;
    };
  `);
  const r = await run(ctx, ["start", ctx.hub], { FAKE_PN_MODE: "silent", VERA_SPEC_REVIEW_WAIT_MS: "3000" },
    ["--require", path.join(ctx.bin, "observe.cjs")]);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /^failed: plannotator gave no page address: no address within 3000 ms\. Its log ends: \(empty log\)$/);
  const pid = Number(fs.readFileSync(ctx.record + ".pid", "utf8"));
  assert.ok(Number.isSafeInteger(pid) && pid > 0, "start spawned the silent session");
  leftover.push(pid);
  await until("the silent session to be ended", () => !alive(pid));
}

test("a plannotator that exits at once, or prints no address, gives failed: with its log and exit 1, and leaves nothing running", async () => {
  let ctx = setup();
  let r = await run(ctx, ["start", ctx.hub], { FAKE_PN_MODE: "fail" });
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /^failed: plannotator gave no page address: it exited \(2\)\. Its log ends: File not found: spec\.md$/);
  assert.ok(!fs.existsSync(path.join(ctx.hub, "spec-review", "open.json")));

  ctx = setup();
  await checkSilentTimeout(ctx);
});

// The likeliest stranger is another hub's own Plannotator session: its command line names plannotator too, but not this
// round's result file.
test("a pid in open.json that is not this round's session is never ended, not even another Plannotator session", async () => {
  const ctx = setup();
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)", "plannotator", "annotate", "/elsewhere/spec.md",
    "--gate", "--json", "--result-file", "/elsewhere/spec-review/r1.json"], { stdio: "ignore" });
  leftover.push(other.pid);
  try {
    fs.mkdirSync(path.join(ctx.hub, "spec-review"));
    fs.writeFileSync(path.join(ctx.hub, "spec-review", "open.json"), JSON.stringify({ pid: other.pid, round: 1, url: "http://localhost:9" }));
    assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "nothing open: round 1 had already ended");
    assert.ok(alive(other.pid), "stop left the other process alone");
    fs.writeFileSync(path.join(ctx.hub, "spec-review", "open.json"), JSON.stringify({ pid: other.pid, round: 1, url: "http://localhost:9" }));
    const o = await opened(ctx);
    assert.strictEqual(o.round, 1, "a stale open.json starts the round again");
    assert.ok(alive(other.pid), "start left the other process alone");
    await run(ctx, ["stop", ctx.hub]);
  } finally { other.kill("SIGKILL"); }
});

// Without a UTF-8 locale, as in a shell started from a GUI app, ps escapes the bytes of a path outside ASCII.
const NO_LOCALE = { LANG: "", LC_ALL: "C" };
const UTF8 = { LANG: "", LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" };
test("a hub folder with a non-ASCII name and a space works with no locale set: one page, pending, and stop ends it", async () => {
  const ctx = setup({ name: "허브 h (2)" });
  const o = await opened(ctx, [], NO_LOCALE);
  assert.strictEqual((await run(ctx, ["start", ctx.hub], NO_LOCALE)).out, `open: ${o.url} (round 1)`);
  assert.strictEqual(starts(ctx).length, 1, "one page");
  assert.strictEqual((await run(ctx, ["read", ctx.hub], { ...NO_LOCALE, ...PENDING })).out, "decision: pending (round 1): the page is still open, with no decision yet");
  assert.strictEqual((await run(ctx, ["stop", ctx.hub], NO_LOCALE)).out, "stopped: round 1");
  await until("the page to end", () => !alive(o.pid));
});

// macOS reaches one folder by its name in NFC or in NFD, and a hub may type one form once and the other later. Elsewhere
// the two forms are two names, so a link stands in.
test("a hub folder named in NFC by start and in NFD by stop, or the other way, is still this round's page", async () => {
  const nfc = setup({ name: "허브".normalize("NFC") });
  const nfd = { ...nfc, hub: path.join(path.dirname(nfc.hub), "허브".normalize("NFD")) };
  if (!fs.existsSync(nfd.hub)) fs.symlinkSync(nfc.hub, nfd.hub);
  for (const [a, b] of [[nfc, nfd], [nfd, nfc]]) {
    const o = await opened(a);
    assert.strictEqual((await run(b, ["stop", b.hub])).out, `stopped: round ${o.round}`);
    await until("the page to end", () => !alive(o.pid));
  }
});

// After a reboot, open.json can name a pid that now belongs to another hub's page. Two names that differ only outside
// ASCII must still be told apart, whatever locale the hub's shell has.
test("two hub folders whose names differ only outside ASCII do not take each other's page for their own, with and without a locale", async () => {
  const a = setup({ name: "알림 설정" });
  const b = setup({ name: "결제 개편", top: path.dirname(a.hub) });
  const theirs = await opened(b);
  fs.mkdirSync(path.join(a.hub, "spec-review"));
  for (const env of [NO_LOCALE, UTF8]) {
    fs.writeFileSync(path.join(a.hub, "spec-review", "open.json"), JSON.stringify({ pid: theirs.pid, round: 1, url: theirs.url }));
    assert.strictEqual((await run(a, ["stop", a.hub], env)).out, "nothing open: round 1 had already ended", `LC_ALL=${env.LC_ALL}`);
    assert.ok(alive(theirs.pid), "the other hub's page is still open");
  }
  await run(b, ["stop", b.hub]);
});

test("without ps, as in a sandbox that refuses it, start, read, and stop still work and end the page through its exit", async () => {
  const ctx = setup({ withPs: false });
  const o = await opened(ctx);
  assert.strictEqual((await run(ctx, ["start", ctx.hub])).out, `open: ${o.url} (round 1)`, "a page that shows this spec.md is the open page");
  decide(ctx, { decision: "annotated", feedback: "x" });
  assert.strictEqual((await run(ctx, ["read", ctx.hub])).out, "decision: annotated (round 1)\nfeedback:\nx");
  const p = await opened(ctx);
  assert.strictEqual((await run(ctx, ["read", ctx.hub], PENDING)).out, "decision: pending (round 2): the page is still open, with no decision yet");
  assert.ok(alive(p.pid));
  fs.appendFileSync(path.join(ctx.hub, "spec.md"), "- G2.\n");
  const q = await opened(ctx);
  assert.strictEqual(q.round, 3);
  await until("the old page to end after spec.md changed", () => !alive(p.pid));
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "stopped: round 3");
  await until("the stopped page to end", () => !alive(q.pid));
  assert.deepStrictEqual(sigterms(ctx), [], "no signal is sent without ps to confirm the process");
});

// After a reboot, open.json can name a pid that now belongs to another program, and a port that another hub's page now
// holds. Without ps, only a page that shows this hub's spec.md counts as this hub's.
test("without ps, a stale open.json whose page shows another spec.md is never asked to end", async () => {
  const ctx = setup({ withPs: false });
  const other = setup({ withPs: false });
  const theirs = await opened(other);
  fs.mkdirSync(path.join(ctx.hub, "spec-review"));
  fs.writeFileSync(path.join(ctx.hub, "spec-review", "open.json"), JSON.stringify({ pid: theirs.pid, round: 1, url: theirs.url }));
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "nothing open: round 1 had already ended");
  assert.ok(alive(theirs.pid), "the other hub's page is still open");
  fs.writeFileSync(path.join(ctx.hub, "spec-review", "open.json"), JSON.stringify({ pid: theirs.pid, round: 1, url: theirs.url }));
  assert.match((await run(ctx, ["read", ctx.hub])).out, /^decision: none \(round 1\): the session ended without a decision/);
  assert.ok(alive(theirs.pid));
  await run(other, ["stop", other.hub]);
  await until("the other hub's page to end", () => !alive(theirs.pid));
});

test("without ps, a plannotator that prints no address is still ended", async () => {
  await checkSilentTimeout(setup({ withPs: false }));
});
