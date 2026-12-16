"use strict";
// Keeps true: specreview.cjs, run at start.md step 3, prints `skipped:` and starts nothing without Plannotator; with it,
// starts one detached `plannotator annotate <hub>/spec.md --gate --json --result-file <hub>/spec-review/r<n>.json` with
// no browser of its own, prints the page's address, and prints it again instead of starting a second page; `read` gives
// the developer's decision even when it is read in the moments before Plannotator writes it, ends a page left open, and
// a round's decision is never lost to the next round; it never ends a process that is not this round's session; and it
// works without `ps`, as in a sandbox that refuses it.
// A fake `plannotator` stands in for the real one. It records how it was started, serves a page on 127.0.0.1 while
// printing a localhost address (as Plannotator does), takes a decision from `decide.json` in the result's folder or from
// POST /api/exit, prints it, and writes the result file FAKE_PN_DELAY ms later, just before it exits.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "specreview.cjs");

const FAKE = `#!/usr/bin/env node
"use strict";
const fs = require("fs"), http = require("http"), path = require("path");
const args = process.argv.slice(2);
const mode = process.env.FAKE_PN_MODE || "serve";
const rf = args[args.indexOf("--result-file") + 1];
fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ args, browser: process.env.PLANNOTATOR_BROWSER, cwd: process.cwd(), pid: process.pid }) + "\\n");
process.on("SIGTERM", () => { fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ sigterm: process.pid }) + "\\n"); process.exit(143); });
if (mode === "fail") { console.error("File not found: spec.md"); process.exit(2); }
if (mode === "silent") { setInterval(() => {}, 1000); }
else {
  if (fs.existsSync(rf)) { console.error("Result file already exists: " + rf); process.exit(2); }
  let settled = false;
  const settle = d => {
    if (settled) return;
    settled = true;
    console.log(JSON.stringify(d));
    setTimeout(() => { fs.writeFileSync(rf, JSON.stringify(d)); process.exit(0); }, Number(process.env.FAKE_PN_DELAY || 300));
  };
  const srv = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/exit" && mode !== "deaf") { res.end('{"ok":true}'); settle({ decision: "dismissed" }); }
    else { res.statusCode = 404; res.end(); }
  });
  srv.listen(0, "127.0.0.1", () => console.error("Resolved: spec.md\\n\\n  Plannotator session ready: http://localhost:" + srv.address().port));
  const decide = path.join(path.dirname(rf), "decide.json");
  setInterval(() => {
    if (!fs.existsSync(decide)) return;
    const d = JSON.parse(fs.readFileSync(decide, "utf8"));
    fs.unlinkSync(decide);
    settle(d);
  }, 30);
}
`;

const dirs = [];
function tmp(name) {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  dirs.push(d);
  return d;
}

// A hub folder with a spec.md, and a bin folder with the fake plannotator and node (so PATH can leave out everything else).
function setup({ withPs = true } = {}) {
  const hub = tmp("specreview-hub-");
  fs.writeFileSync(path.join(hub, "spec.md"), "# Spec\n\n- G1: tag notes.\n");
  const bin = tmp("specreview-bin-");
  fs.writeFileSync(path.join(bin, "plannotator"), FAKE, { mode: 0o755 });
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  const record = path.join(hub, "..", path.basename(hub) + ".record");
  fs.writeFileSync(record, "");
  const PATH = withPs ? `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin` : bin;
  return { hub, bin, record, PATH };
}

function run(ctx, args, env = {}) {
  return new Promise(resolve => {
    execFile(process.execPath, [SCRIPT, ...args], {
      env: { PATH: ctx.PATH, FAKE_PN_RECORD: ctx.record, VERA_SPEC_REVIEW_GRACE_MS: "1500", ...env },
      encoding: "utf8", timeout: 30000,
    }, (err, stdout) => resolve({ code: err ? err.code : 0, out: stdout.trim() }));
  });
}

const starts = ctx => fs.readFileSync(ctx.record, "utf8").split("\n").filter(Boolean).map(JSON.parse).filter(r => r.args);
const sigterms = ctx => fs.readFileSync(ctx.record, "utf8").split("\n").filter(Boolean).map(JSON.parse).filter(r => r.sigterm);
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const decide = (ctx, d) => fs.writeFileSync(path.join(ctx.hub, "spec-review", "decide.json"), JSON.stringify(d));
const openJson = ctx => JSON.parse(fs.readFileSync(path.join(ctx.hub, "spec-review", "open.json"), "utf8"));

const leftover = [];
test.after(() => {
  for (const pid of leftover) { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch {} } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
// Every session a test starts is ended by the test, or here.
async function opened(ctx, extra = [], env = {}) {
  const r = await run(ctx, ["start", ctx.hub, ...extra], env);
  const m = r.out.match(/^open: (http:\/\/localhost:\d+) \(round (\d+)\)$/);
  assert.ok(m, `start printed: ${r.out}`);
  assert.strictEqual(r.code, 0);
  leftover.push(openJson(ctx).pid);
  return { url: m[1], round: Number(m[2]), pid: openJson(ctx).pid };
}

test("without plannotator on PATH, start prints skipped: and starts nothing", async () => {
  const ctx = setup();
  fs.unlinkSync(path.join(ctx.bin, "plannotator"));
  const r = await run(ctx, ["start", ctx.hub, "--title", "Tags: spec"]);
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /^skipped: plannotator is not on PATH; confirm the spec in the chat$/);
  assert.ok(!fs.existsSync(path.join(ctx.hub, "spec-review")), "nothing is written to the hub folder");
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
  assert.strictEqual(s.cwd, ctx.hub);
  assert.deepStrictEqual(openJson(ctx), { pid: s.pid, round: 1, url: o.url });
  assert.ok(alive(s.pid), "the page outlives the command that started it");
  // start again while the page is open: the same page, no second session
  const again = await run(ctx, ["start", ctx.hub, "--title", "Tags: spec"]);
  assert.strictEqual(again.out, `open: ${o.url} (round 1)`);
  assert.strictEqual(starts(ctx).length, 1);
  const st = await run(ctx, ["stop", ctx.hub]);
  assert.strictEqual(st.out, "stopped: round 1");
  assert.ok(!alive(s.pid));
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "nothing open: no spec review page is open");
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
  await sleep(100);
  const r = await run(ctx, ["read", ctx.hub], env);
  assert.strictEqual(r.out, "decision: annotated (round 1)\nfeedback:\nG1: wrong.");
  assert.deepStrictEqual(sigterms(ctx), [], "the session ended by itself");
  await sleep(200);
  assert.ok(!alive(o.pid));
});

test("start after a decision that was never read prints decided: and starts no new round", async () => {
  const ctx = setup();
  await opened(ctx);
  decide(ctx, { decision: "approved" });
  await sleep(800);
  const r = await run(ctx, ["start", ctx.hub]);
  assert.strictEqual(r.out, "decided: round 1 has a decision; run read");
  assert.strictEqual(starts(ctx).length, 1);
  assert.strictEqual((await run(ctx, ["read", ctx.hub])).out, "decision: approved (round 1)");
});

test("read with the page still open and no decision ends the page through its own exit, and says none", async () => {
  const ctx = setup();
  const o = await opened(ctx);
  const r = await run(ctx, ["read", ctx.hub]);
  assert.strictEqual(r.out, "decision: none (round 1): the page was still open; it is closed now");
  assert.ok(!alive(o.pid));
  assert.deepStrictEqual(sigterms(ctx), [], "the page's own exit was enough");
  assert.strictEqual((await opened(ctx)).round, 2, "the next start is a new round");
  await run(ctx, ["stop", ctx.hub]);
});

test("a page that does not answer its exit is ended with a signal", async () => {
  const ctx = setup();
  const env = { FAKE_PN_MODE: "deaf" };
  const o = await opened(ctx, [], env);
  const r = await run(ctx, ["read", ctx.hub], env);
  assert.strictEqual(r.out, "decision: none (round 1): the page was still open; it is closed now");
  assert.ok(!alive(o.pid));
  assert.deepStrictEqual(sigterms(ctx).map(s => s.sigterm), [o.pid]);
});

test("read after a session that ended without a decision says none and quotes its log", async () => {
  const ctx = setup();
  const o = await opened(ctx);
  process.kill(o.pid, "SIGKILL");
  await sleep(200);
  const r = await run(ctx, ["read", ctx.hub]);
  assert.match(r.out, /^decision: none \(round 1\): the session ended without a decision\. Its log ends: .*Plannotator session ready: http:\/\/localhost:\d+/);
  assert.match((await run(ctx, ["read", ctx.hub])).out, /^decision: none \(round 1\): the session ended without a decision/);
});

test("read before any start says no review was started", async () => {
  const ctx = setup();
  assert.match((await run(ctx, ["read", ctx.hub])).out, /^decision: none: no spec review was started in /);
});

test("a plannotator that exits at once, or prints no address, gives failed: with its log and exit 1, and leaves nothing running", async () => {
  let ctx = setup();
  let r = await run(ctx, ["start", ctx.hub], { FAKE_PN_MODE: "fail" });
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /^failed: plannotator gave no page address: it exited \(2\)\. Its log ends: File not found: spec\.md$/);
  assert.ok(!fs.existsSync(path.join(ctx.hub, "spec-review", "open.json")));

  ctx = setup();
  r = await run(ctx, ["start", ctx.hub], { FAKE_PN_MODE: "silent", VERA_SPEC_REVIEW_WAIT_MS: "800" });
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /^failed: plannotator gave no page address: no address within 800 ms\. Its log ends: \(empty log\)$/);
  const [s] = starts(ctx);
  leftover.push(s.pid);
  await sleep(300);
  assert.ok(!alive(s.pid), "the silent session was ended");
});

// The likeliest stranger is another hub's own Plannotator session: its command line names plannotator too, but not this
// round's result file.
test("a pid in open.json that is not this round's session is never ended, not even another Plannotator session", async () => {
  const ctx = setup();
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "plannotator", "annotate", "/elsewhere/spec.md",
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

test("without ps, as in a sandbox that refuses it, start, read, and stop still work and end the page through its exit", async () => {
  const ctx = setup({ withPs: false });
  const o = await opened(ctx);
  assert.strictEqual((await run(ctx, ["start", ctx.hub])).out, `open: ${o.url} (round 1)`, "a live pid counts as the open page");
  decide(ctx, { decision: "annotated", feedback: "x" });
  assert.strictEqual((await run(ctx, ["read", ctx.hub])).out, "decision: annotated (round 1)\nfeedback:\nx");
  const p = await opened(ctx);
  const r = await run(ctx, ["read", ctx.hub]);
  assert.strictEqual(r.out, "decision: none (round 2): the page was still open; it is closed now");
  assert.ok(!alive(p.pid));
  const q = await opened(ctx);
  assert.strictEqual((await run(ctx, ["stop", ctx.hub])).out, "stopped: round 3");
  assert.ok(!alive(q.pid));
  assert.deepStrictEqual(sigterms(ctx), [], "no signal is sent without ps to confirm the process");
});
