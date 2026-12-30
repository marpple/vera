"use strict";
// Keeps true: approval.cjs shows one text of <hub>/approvals/ in Plannotator for the developer to approve or annotate
// (references/approvals.md): the stages of a project, the work plan, a walkthrough, or a merge. Without Plannotator it prints `skipped:` and starts
// nothing; each key has rounds of its own; an approval counts only while the file still holds the text the page showed;
// with --run, the developer's decision, or a page they closed, sends the Orca run one question, which wakes the hub, and a
// page the hub ended or a decision it has read already sends none; stop without a key ends every open page of the hub.
// The fake `plannotator` is the one specreview.test.cjs describes; a fake `orca` records how it was called.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { sleep, until, publishDecision, FAKE_PLANNOTATOR, fakeOrca } = require("./helpers.cjs");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "approval.cjs");
const dirs = [], records = [];
const lines = f => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(JSON.parse); } catch { return []; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
test.after(() => {
  for (const r of records) for (const s of lines(r)) if (s.pid) { try { process.kill(s.pid, "SIGKILL"); } catch { /* ended */ } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

function setup({ plannotator = true, script = SCRIPT } = {}) {
  const tmp = name => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name))); dirs.push(d); return d; };
  const hub = tmp("approval-hub-"), bin = tmp("approval-bin-");
  fs.mkdirSync(path.join(hub, "approvals"));
  if (plannotator) fs.writeFileSync(path.join(bin, "plannotator"), FAKE_PLANNOTATOR, { mode: 0o755 });
  const log = JSON.stringify(path.join(bin, "orca.log")), refusals = path.join(bin, "refuse");
  // It records each call, and fails the first <refuse> of them.
  fs.writeFileSync(path.join(bin, "orca"), `#!/usr/bin/env node\nconst fs = require("fs");\nfs.appendFileSync(${log}, JSON.stringify(process.argv.slice(2)) + "\\n");\nlet n = 0; try { n = Number(fs.readFileSync(${JSON.stringify(refusals)}, "utf8")); } catch {}\nif (n) { fs.writeFileSync(${JSON.stringify(refusals)}, String(n - 1)); process.exit(1); }\n`, { mode: 0o755 });
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  const record = path.join(bin, "record");
  records.push(record);
  const ctx = {
    hub, bin, record,
    refuse: n => fs.writeFileSync(refusals, String(n)),
    write: (key, text) => fs.writeFileSync(path.join(hub, "approvals", `${key}.md`), text),
    starts: () => lines(record).filter(r => r.args),
    sent: () => lines(path.join(bin, "orca.log")),
    decide: (key, d) => publishDecision(path.join(hub, "approvals", key, "decide.json"), d),
    run: (args, env = {}) => new Promise(resolve => execFile(process.execPath, [script, ...args], {
      env: { PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, HOME: hub, FAKE_PN_RECORD: record, VERA_APPROVAL_GRACE_MS: "15000", ...env }, encoding: "utf8", timeout: 30000,
    }, (err, stdout) => resolve({ code: err ? err.code : 0, out: stdout.trim() }))),
  };
  return ctx;
}
const OPEN = /^open: http:\/\/localhost:\d+ \(round (\d+)\)$/;

test("without Plannotator start prints skipped: and starts nothing, and a wrong call is refused", async () => {
  const ctx = setup({ plannotator: false });
  ctx.write("PLAN", "# Plan\n");
  const r = await ctx.run(["start", ctx.hub, "PLAN", "--title", "Tags: work plan", "--run", "run_1"]);
  assert.deepStrictEqual(r, { code: 0, out: "skipped: plannotator is not installed; ask for the approval in the chat" });
  assert.ok(!fs.existsSync(path.join(ctx.hub, "approvals", "PLAN")));
  for (const args of [[], ["start", ctx.hub], ["read", ctx.hub], ["read", ctx.hub, "PLAN", "x"], ["start", ctx.hub, "PLAN", "--run"], ["start", ctx.hub, "PLAN", "--name", "x"], ["start", ctx.hub, "../spec"], ["open", ctx.hub, "PLAN"],
    // a key without the round or the head would let an earlier decision answer a later approval
    ["start", ctx.hub, "WALK-N1"], ["read", ctx.hub, "MERGE-N1"], ["start", ctx.hub, "MERGE-ALL"]]) {
    const bad = await ctx.run(args);
    assert.strictEqual(bad.code, 2, JSON.stringify(args));
    assert.match(bad.out, /^refused: usage: /, JSON.stringify(args));
  }
  assert.deepStrictEqual(await ctx.run(["start", ctx.hub, "WALK-N1-w1"]), { code: 2, out: `refused: no approvals/WALK-N1-w1.md in ${ctx.hub}` });
});

test("an approval in the page wakes the hub once and is read back, and each key has its own rounds", { timeout: 120000 }, async () => {
  const ctx = setup();
  ctx.write("WALK-N1-w1", "# N1\n"); ctx.write("MERGE-N2-a1b2c3d", "# N2\n");
  const [a, b] = await Promise.all([ctx.run(["start", ctx.hub, "WALK-N1-w1", "--title", "N1: walkthrough", "--run", "run_1"]), ctx.run(["start", ctx.hub, "MERGE-N2-a1b2c3d", "--run", "run_1"])]);
  assert.match(a.out, OPEN); assert.match(b.out, OPEN);
  const walk = ctx.starts().find(s => s.args[1].endsWith("WALK-N1-w1.md"));
  assert.deepStrictEqual(walk.args, ["annotate", path.join(ctx.hub, "approvals", "WALK-N1-w1.md"), "--gate", "--json", "--title", "N1: walkthrough", "--result-file", path.join(ctx.hub, "approvals", "WALK-N1-w1", "r1.json")]);
  assert.strictEqual(walk.browser, "none", "the hub opens the page itself");
  assert.strictEqual((await ctx.run(["start", ctx.hub, "WALK-N1-w1", "--run", "run_1"])).out, a.out, "the same text is not opened twice");
  assert.strictEqual(ctx.starts().length, 2);
  ctx.decide("WALK-N1-w1", { decision: "approved", feedback: "Nice." });
  await until("the hub to be told", () => ctx.sent().length);
  assert.deepStrictEqual(ctx.sent(), [["orchestration", "send", "--to", "run:run_1", "--type", "question", "--subject", "N1: approval decided (WALK-N1-w1)",
    "--body", "The developer decided in the page, or closed it. Run approval.cjs read for WALK-N1-w1, and write the decision into state.js before anything it sets off. The hub's own script sent this, not a worker: it needs no reply.", "--retry-request", ctx.sent()[0].at(-1)]]);
  assert.deepStrictEqual(await ctx.run(["read", ctx.hub, "WALK-N1-w1"]), { code: 0, out: "decision: approved (round 1)\nfeedback:\nNice." });
  assert.strictEqual((await ctx.run(["read", ctx.hub, "MERGE-N2-a1b2c3d"], { VERA_APPROVAL_GRACE_MS: "300" })).out, "decision: pending (round 1): the page is still open, with no decision yet");
  assert.strictEqual((await ctx.run(["stop", ctx.hub])).out, "MERGE-N2-a1b2c3d: stopped: round 1");
  assert.strictEqual((await ctx.run(["stop", ctx.hub])).out, "nothing open: no approval page is open");
  await sleep(1500); // the watcher of a page the hub ended would have spoken by now
  assert.strictEqual(ctx.sent().length, 1, "a page the hub ended sends nothing");
});

test("an approval of a text that changed since is no approval, however often it is read", { timeout: 120000 }, async () => {
  const ctx = setup();
  ctx.write("MERGE-N1-a1b2c3d", "Merge N1 at a1b2c3d.\n");
  assert.match((await ctx.run(["start", ctx.hub, "MERGE-N1-a1b2c3d"])).out, OPEN);
  ctx.decide("MERGE-N1-a1b2c3d", { decision: "approved", feedback: "After lunch." });
  await until("the decision", () => fs.existsSync(path.join(ctx.hub, "approvals", "MERGE-N1-a1b2c3d", "r1.json")));
  ctx.write("MERGE-N1-a1b2c3d", "Merge N1 at ffffff0.\n");
  for (let i = 0; i < 2; i++) assert.match((await ctx.run(["read", ctx.hub, "MERGE-N1-a1b2c3d"])).out, /^decision: changed \(round 1\): MERGE-N1-a1b2c3d\.md is not the text the page opened with \(.*r1\.md\), so nothing is approved\nfeedback:\nAfter lunch\.$/);
  const again = await ctx.run(["start", ctx.hub, "MERGE-N1-a1b2c3d"]);
  assert.strictEqual(again.out.match(OPEN)[1], "2");
  ctx.decide("MERGE-N1-a1b2c3d", { decision: "annotated", feedback: "Rename it first." });
  assert.strictEqual((await ctx.run(["read", ctx.hub, "MERGE-N1-a1b2c3d"])).out, "decision: annotated (round 2)\nfeedback:\nRename it first.");
  assert.match((await ctx.run(["read", ctx.hub, "MERGE-N1-a1b2c3d"])).out, /^decision: annotated/, "read again before the hub acted: the same notes");
  // The hub acted on the notes and wrote the text new: a compaction before the next start must not bring the old notes back.
  ctx.write("MERGE-N1-a1b2c3d", "Merge N1 at ffffff0, renamed.\n");
  assert.match((await ctx.run(["read", ctx.hub, "MERGE-N1-a1b2c3d"])).out, /^decision: none \(round 2\): its decision was read before, and MERGE-N1-a1b2c3d\.md holds another text since: run start to show that one$/);
});

// The stages of a project are confirmed before it has a project file or a spec.md (staging.md, "The stages in Plannotator"):
// the folder then holds approvals/ alone, and the search for hubs must offer it to nobody, whatever became of the page.
test("the stages are shown and annotated in a folder that findhub.cjs offers to nobody", { timeout: 120000 }, async () => {
  const ctx = setup();
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "approval-root-")));
  dirs.push(root);
  const hub = path.join(root, "notes-cli"), text = path.join(hub, "approvals", "STAGES.md");
  fs.mkdirSync(path.join(hub, "approvals"), { recursive: true });
  const found = () => new Promise(resolve => execFile(process.execPath, [path.join(path.dirname(SCRIPT), "findhub.cjs"), root], { encoding: "utf8" }, (err, out) => resolve(out.trim())));
  const NOTHING = `none: nothing to resume or start in ${root}`;
  const decide = d => publishDecision(path.join(hub, "approvals", "STAGES", "decide.json"), d);
  fs.writeFileSync(text, "# Notes: scope and stages\n\n- A9 Tags\n");
  assert.match((await ctx.run(["start", hub, "STAGES", "--title", "Notes: scope and stages"])).out, OPEN);
  assert.strictEqual(await found(), NOTHING);
  decide({ decision: "annotated", feedback: "A9: move it to stage 2" });
  assert.strictEqual((await ctx.run(["read", hub, "STAGES"])).out, "decision: annotated (round 1)\nfeedback:\nA9: move it to stage 2");
  fs.writeFileSync(text, "# Notes: scope and stages\n\nA9 is in stage 2 now.\n");
  assert.strictEqual(OPEN.exec((await ctx.run(["start", hub, "STAGES"])).out)[1], "2");
  decide({ decision: "approved" });
  assert.strictEqual((await ctx.run(["read", hub, "STAGES"])).out, "decision: approved (round 2)");
  // A later cut needs its own approval, and a page that ends without one gives none.
  fs.writeFileSync(text, "# Notes: scope and stages\n\nB1 is new.\n");
  assert.match((await ctx.run(["read", hub, "STAGES"])).out, /^decision: none \(round 2\): its decision was read before/);
  assert.strictEqual(OPEN.exec((await ctx.run(["start", hub, "STAGES"])).out)[1], "3");
  assert.strictEqual((await ctx.run(["stop", hub, "STAGES"])).out, "stopped: round 3");
  assert.strictEqual(await found(), NOTHING);
});

// Nothing wakes the hub for the stages, so a session can end before it read their notes.
test("void keeps an earlier session's answer about the stages away from a new cut", { timeout: 120000 }, async () => {
  const ctx = setup();
  ctx.write("STAGES", "# Notes: scope and stages\n\n- A9 Tags\n");
  assert.match((await ctx.run(["start", ctx.hub, "STAGES"])).out, OPEN);
  ctx.decide("STAGES", { decision: "annotated", feedback: "one hub" });
  await until("the decision", () => fs.existsSync(path.join(ctx.hub, "approvals", "STAGES", "r1.json")));
  assert.match((await ctx.run(["void", ctx.hub, "STAGES"])).out, /^voided: round 1: /);
  ctx.write("STAGES", "# Notes: scope and stages\n\n- B1 Priorities\n");
  assert.strictEqual((await ctx.run(["start", ctx.hub, "STAGES"])).out.match(OPEN)[1], "2");
  assert.match((await ctx.run(["read", ctx.hub, "STAGES"], { VERA_APPROVAL_GRACE_MS: "100" })).out, /^decision: pending \(round 2\)/);
});

// "Hold it until tomorrow" after an Approve: once the hub forgot the chat, read gave the same approval again.
test("void takes an approval back for good, and the next start asks again about the same text", { timeout: 120000 }, async () => {
  const ctx = setup(), key = "MERGE-N1-a1b2c3d";
  ctx.write(key, "# Merge N1\n");
  assert.strictEqual((await ctx.run(["void", ctx.hub, key])).out, `nothing to void: no approval was started in ${ctx.hub}`);
  await ctx.run(["start", ctx.hub, key]);
  ctx.decide(key, { decision: "approved", feedback: "Watch the log." });
  await until("the decision", () => fs.existsSync(path.join(ctx.hub, "approvals", key, "r1.json")));
  assert.strictEqual((await ctx.run(["read", ctx.hub, key])).out, "decision: approved (round 1)\nfeedback:\nWatch the log.");
  assert.match((await ctx.run(["void", ctx.hub, key])).out, /^voided: round 1.*\nfeedback:\nWatch the log\.$/);
  for (let n = 0; n < 2; n++) assert.match((await ctx.run(["read", ctx.hub, key])).out, /^decision: none \(round 1\): it was set aside.*\nfeedback:\nWatch the log\.$/);
  assert.match((await ctx.run(["start", ctx.hub, key])).out, /\(round 2\)$/);
  // A page that is still open ends with it, and sends the hub nothing.
  assert.match((await ctx.run(["void", ctx.hub, key])).out, /^voided: round 2/);
  assert.ok(!fs.existsSync(path.join(ctx.hub, "approvals", key, "open.json")));
  assert.deepStrictEqual(ctx.sent(), []);
});

test("a round set aside says so although its page left no decision", { timeout: 120000 }, async () => {
  const ctx = setup();
  ctx.write("PLAN", "# Plan\n");
  await ctx.run(["start", ctx.hub, "PLAN"]);
  process.kill(ctx.starts()[0].pid, "SIGKILL");
  await ctx.run(["void", ctx.hub, "PLAN"]);
  assert.match((await ctx.run(["read", ctx.hub, "PLAN"])).out, /^decision: none \(round 1\): it was set aside/);
});

// In a sandbox neither ps nor the page answers. read then took the page for gone, and its later Approve woke no one.
test("a page this command cannot reach stays open, and its approval still wakes the hub", { timeout: 120000 }, async () => {
  const ctx = setup(), open = path.join(ctx.hub, "approvals", "PLAN", "open.json");
  ctx.write("PLAN", "# Plan\n");
  await ctx.run(["start", ctx.hub, "PLAN", "--run", "run_1"]);
  const was = fs.readFileSync(open, "utf8"), refused = path.join(ctx.hub, "refused"), blind = { PATH: `${refused}${path.delimiter}${path.dirname(ctx.record)}`, VERA_APPROVAL_GRACE_MS: "300" };
  fs.mkdirSync(refused);
  fs.writeFileSync(path.join(refused, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  fs.writeFileSync(open, JSON.stringify({ ...JSON.parse(was), url: "http://localhost:1" }));
  assert.match((await ctx.run(["read", ctx.hub, "PLAN"], blind)).out, /^decision: pending \(round 1\): .*run it again outside the sandbox$/);
  assert.match((await ctx.run(["stop", ctx.hub, "PLAN"], blind)).out, /^still open: round 1's process runs/);
  assert.match((await ctx.run(["start", ctx.hub, "PLAN", "--run", "run_1"], blind)).out, /^failed: round 1's page may still be open, .*run it again outside the sandbox$/);
  fs.writeFileSync(open, was);
  ctx.decide("PLAN", { decision: "approved" });
  await until("the hub to be told", () => ctx.sent().length);
  assert.strictEqual((await ctx.run(["read", ctx.hub, "PLAN"])).out, "decision: approved (round 1)");
});

test("an approval whose text and copy are both gone approves nothing", { timeout: 120000 }, async () => {
  const ctx = setup();
  ctx.write("PLAN", "# Plan\n");
  await ctx.run(["start", ctx.hub, "PLAN"]);
  ctx.decide("PLAN", { decision: "approved" });
  await until("the decision", () => fs.existsSync(path.join(ctx.hub, "approvals", "PLAN", "r1.json")));
  for (const f of ["PLAN.md", "PLAN/r1.md"]) fs.rmSync(path.join(ctx.hub, "approvals", f));
  assert.match((await ctx.run(["read", ctx.hub, "PLAN"])).out, /^decision: changed \(round 1\)/);
});

test("stop with an item id ends that item's pages and one that lists several items, and the wake is tried again when Orca refuses it", { timeout: 120000 }, async () => {
  const ctx = setup();
  for (const k of ["WALK-N1-w2", "WALK-N2-w1", "MERGE-ALL-a1b2c3d-b2c3d4e"]) { ctx.write(k, `# ${k}\n`); assert.match((await ctx.run(["start", ctx.hub, k, "--run", "run_1"], { VERA_WAKE_RETRY_MS: "100" })).out, OPEN); }
  assert.strictEqual((await ctx.run(["stop", ctx.hub, "N1"])).out, "MERGE-ALL-a1b2c3d-b2c3d4e: stopped: round 1\nWALK-N1-w2: stopped: round 1");
  assert.strictEqual((await ctx.run(["stop", ctx.hub, "N1"])).out, "nothing open: no approval page of N1 is open");
  ctx.refuse(2);
  ctx.decide("WALK-N2-w1", { decision: "approved" });
  await until("the third try to reach the hub", () => ctx.sent().length === 3);
  assert.ok(ctx.sent().every(a => a[7] === "N2: approval decided (WALK-N2-w1)"));
  await sleep(800);
  assert.strictEqual(ctx.sent().length, 3, "one that went through is not sent again");
});

test("a page the developer closes, or that ends by itself, wakes the hub and reads as no approval", { timeout: 120000 }, async () => {
  const ctx = setup();
  ctx.write("PLAN", "# Plan\n");
  await ctx.run(["start", ctx.hub, "PLAN", "--run", "run_1"]);
  ctx.decide("PLAN", { decision: "dismissed", closedBy: "tab" });
  await until("the hub to be told", () => ctx.sent().length);
  assert.strictEqual(ctx.sent()[0][7], "PLAN: approval decided (PLAN)");
  assert.strictEqual((await ctx.run(["read", ctx.hub, "PLAN"])).out, "decision: dismissed (round 1, the page was closed)");
  await ctx.run(["start", ctx.hub, "PLAN", "--run", "run_1"]);
  const page = ctx.starts().at(-1).pid;
  process.kill(page, "SIGKILL");
  await until("the page to be gone", () => !alive(page));
  await until("the hub to be told again", () => ctx.sent().length === 2);
  assert.match((await ctx.run(["read", ctx.hub, "PLAN"])).out, /^decision: none \(round 2\): the session ended without a decision\./);
});

// Orca can store the notice and then lose its answer, and each try after that left one more. Every try of one decision now
// carries one request id, which Orca answers from its receipt. The table: what Orca does, the ids of the tries in order
// (a and b, or - for none), and how many notices it keeps.
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]]) {
  const hub = path.join(__dirname, "..", folder, "hub");
  test(`${channel}: one decision leaves the hub one notice, whatever Orca answers`, { timeout: 180000 }, async t => {
    const ctx = setup({ script: path.join(hub, "scripts", "approval.cjs") }), page = fakeOrca(ctx.bin);
    page.mode("lost");
    ctx.write("PLAN", "# Plan\n");
    await ctx.run(["start", ctx.hub, "PLAN", "--run", "run_1"], { VERA_WAKE_RETRY_MS: "20" });
    ctx.decide("PLAN", { decision: "approved" });
    await until("the fifth try", () => page.tries().length === 5);
    assert.strictEqual(page.stored().length, 1);
    // The dashboard does not count it as a worker's.
    const inbox = { result: { messages: [{ ...page.stored()[0], type: "question", sequence: 1, from_handle: "term_hub" }] } };
    assert.strictEqual(require(path.join(hub, "templates", "sync.cjs")).pending({}, inbox, null, null, new Set(["PLAN"]), {}).count, 0);

    for (const [mode, ids, kept, then] of [["lost", "aaaaa", 1], ["hang", "aa", 1, "ok"], ["down", "aa", 1, "ok"], ["down", "aaaaa", 0], ["old", "a-", 1], ["quit", "aab", 1], ["unknown", "ab", 0], ["mismatch", "a", 0]])
      await t.test(`${mode}${then ? `, then ${then}` : ""}`, async () => {
        const c = setup(), orca = fakeOrca(c.bin);
        orca.mode(mode);
        const done = new Promise(r => execFile(process.execPath, ["-e", "require(process.argv[1]).wake('run_1', 'N1: x', 'y')", path.join(hub, "scripts", "plannotator.cjs")],
          { env: { PATH: c.bin, VERA_WAKE_RETRY_MS: then && mode === "down" ? "5000" : "20", VERA_WAKE_TIMEOUT_MS: mode === "hang" ? "5000" : "20000" } }, r));
        if (then) { await until("the first try", () => orca.tries().length); await until("Orca to store it", () => mode === "down" || orca.stored().length); orca.mode(then); }
        await done;
        const seen = [...new Set(orca.tries().map(m => m.id).filter(Boolean))];
        assert.strictEqual(orca.tries().map(m => m.id ? "ab"[seen.indexOf(m.id)] : "-").join(""), ids);
        assert.ok(seen.every(id => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)), "Orca takes only a UUID");
        assert.strictEqual(orca.stored().length, kept);
      });
  });
}

const root = path.join(__dirname, "..");
const doc = f => fs.readFileSync(path.join(root, "skills", "hub", f), "utf8");
test("the hub asks once whether approvals open in Plannotator, only where it is installed, and before the spec", () => {
  const a = doc("references/approvals.md");
  assert.match(a, /- `ok:`: Plannotator is on this machine\. Ask, once for this hub:/);
  assert.match(a, /"Always in Plannotator" \(recommended\)/);
  // Without Plannotator there is nothing to choose: the install offer is a question of its own (skill-text.test.cjs).
  assert.match(a, /- `missing:`: do not ask this question\. Show every approval in the chat, leave the field `""`, and offer the install as below\./);
  assert.match(a, /A hub that was started before this question existed asks it right before the next approval\./);
  assert.match(a, /For a project over 12 PRs it comes before the stages, with "The scope and the stages" in place of "The spec"/);
  assert.match(a, /In a new hub it is the first question of the subject "What is built", in a call of its own before the one about the spec, since its answer decides how the spec is shown/);
  assert.match(a, /A skipped or unclear answer is `"chat"`\./);
  const start = doc("references/start.md");
  const step3 = start.slice(start.indexOf("3. **Confirm the spec and the standing choices.**"), start.indexOf("4. **Plan items**"));
  const order = ["Where approvals are shown, when Plannotator is installed, first and in a call of its own", "Is the spec summary right?", "The autonomy level, as"].map(s => step3.indexOf(s));
  assert.ok(order.every(i => i > 0) && order[0] < order[1] && order[1] < order[2], String(order));
  assert.match(step3, /With the choice `"chat"`, skip this paragraph and its steps\./);
  assert.match(doc("SKILL.md"), /\*\*Where approvals are shown\.\*\* Read \[references\/approvals\.md\]\(references\/approvals\.md\) before the first approval you ask the developer for, on a resume too/);
  assert.match(doc("templates/state.js"), /\n {2}approvals: "", +\/\/ "plannotator" \| "chat"/);
});

test("each approval has its page and its chat form, and what Approve cannot answer never opens as one", () => {
  const a = doc("references/approvals.md");
  for (const row of ["| Scope and stages of a project | `approval.cjs`, key `STAGES` ([staging.md](staging.md), \"The stages in Plannotator\")", "| Spec | `specreview.cjs`", "| Change before its commit | `codereview.cjs start`", "| Work plan | `approval.cjs`, key `PLAN` |", "| Walkthrough | `approval.cjs`, key `WALK-<item-id>-w<n>` |", "| Merge | `approval.cjs`, key `MERGE-<item-id>-<head>`"]) assert.ok(a.includes(row), row);
  assert.match(a, /Approve cannot answer them: a product decision or any other question with options, a merge while a required step is not done or a constraint line is `unknown`, a bypass with `--admin`, a stop-list hit, and a worker's permission prompt\./);
  assert.match(a, /\| `approved` \| An explicit approval of exactly what the page showed, and of nothing else\./);
  assert.match(a, /\| `dismissed` or `none` \| There is no answer to this text: [^|]*That is not an approval\./);
  assert.match(a, /\*\*A chat message beats Approve\.\*\*[^\n]*it is not approved, whatever the page says, before or after Approve: do what they wrote\. Only a message you had already acted on when they approved[^\n]*no longer counts\./);
  assert.match(a, /Where it says "set aside", follow the hold in your log and open nothing\. Where it still says `approved` but the item has a `hold`, or `PLAN` is `open` and the last log line about it says that they took it back, you were cut off before `void`: run it now, then the same\./);
  // Sent back, it is in no state that waits for an approval, so "each approval that still waits" missed it (#245).
  assert.match(a, /\n\nAn item whose `reply` starts with `CHANGES` waits for no approval any more[^\n]*Run `read` for the approval it was sent back from, too: `WALK-<its walkthrough>` for an item that is `active`, and for one that is `pr` the `MERGE-<item-id>-<head>`[^\n]*On `approved` or `pending`, run `void`\. Then, whatever it printed, open nothing for this item and go on with the `reply`[^\n]*After a `MERGE-ALL-…`, show the items that still wait again without this one\./);
  assert.match(a, /When `read` printed a decision that the chat overrides, first undo in `state\.js` what the decision had set [^\n]*, then run `approval\.cjs void <hub> <key>`: it sets the decision aside/);
  assert.match(a, /A page with no decision yet stays open while they ask to wait: they may be writing notes in it\./);
  assert.match(a, /The key names the walkthrough round, or the first 7 characters of each head the message is about/);
  // The message is a question by type, and the loop stores a worker's question as the item's askId.
  assert.match(doc("SKILL.md"), /\| "<item-id>: approval decided \(<key>\)", "<ref>: page answer", "<round>: walkthrough feedback", or in Codex "<item-id>: review done" \|[^\n]*never an `askId`, no reply\./);
  // Plannotator 0.29.51 saves an edit made in the page into the file and reports it as already applied.
  assert.match(a, /The notes then hold a diff that says it is already applied: it is, but only to `approvals\/<key>\.md`, never to the plan, the code, or the PR\./);
  for (const f of ["start.md", "walkthrough.md", "merging.md"]) assert.match(doc(`references/${f}`), /With `approvals: "plannotator"`[^\n]*\[approvals\.md\]\(approvals\.md\), "Showing one"/, f);
  assert.match(doc("references/code-review.md"), /with `approvals: "chat"`, add `--chat`, which opens no page/);
});
