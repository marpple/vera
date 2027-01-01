"use strict";
// The Claude desktop app runtime (skills/hub/references/claude-app.md): the hub picks it by itself,
// preflight checks the app instead of Orca, and sync.cjs reads workers' transcripts instead of Orca's inbox.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");
const { until } = require("./helpers.cjs");

const root = path.join(__dirname, "..");
const skillDir = path.join(root, "skills", "hub");
const read = f => fs.readFileSync(f, "utf8");

test("SKILL.md decides the runtime first and points the app to claude-app.md", () => {
  const runtime = read(path.join(skillDir, "SKILL.md")).match(/\n## Runtime\n([\s\S]*?)(?=\n## )/);
  assert.ok(runtime, "SKILL.md has no '## Runtime' section");
  assert.match(runtime[1], /`mcp__ccd_session__start_session`/);
  assert.match(runtime[1], /\[references\/claude-app\.md\]\(references\/claude-app\.md\)/);
  assert.match(runtime[1], /without `runtime` is an Orca hub/);
});

test("preflight --runtime claude-app checks the app, not Orca", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "home-"));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "bin-"));
  try {
    fs.mkdirSync(path.join(home, ".claude", "projects"), { recursive: true });
    fs.writeFileSync(path.join(bin, "git"), '#!/bin/sh\necho "git version 2.40.0"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, "gh"), '#!/bin/sh\ncase "$1" in repo) echo "https://github.com/acme/app" ;; api) echo octo ;; *) echo "  ✓ Logged in to github.com account octo (keyring)" ;; esac\n', { mode: 0o755 });
    const r = spawnSync(process.execPath, [path.join(skillDir, "scripts", "preflight.cjs"), "--runtime", "claude-app"],
      { env: { PATH: bin, HOME: home }, encoding: "utf8", timeout: 20000 });
    assert.strictEqual(r.status, 0, r.stdout);
    assert.match(r.stdout.trim(), /^ok: claude-app, gh octo, node v\d+\.\d+\.\d+, git 2\.40\.0$/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

test("sync.cjs --once on a claude-app hub reads a worker's transcript into live.js", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-"));
  try {
    const hub = path.join(dir, "hub"), projects = path.join(dir, "projects"), worktree = "/w/app/.claude/worktrees/s1";
    fs.mkdirSync(hub);
    fs.copyFileSync(path.join(skillDir, "templates", "sync.cjs"), path.join(hub, "sync.cjs"));
    fs.writeFileSync(path.join(hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({
      runtime: "claude-app", lastMsgAt: "2026-11-17T05:00:30Z", workers: [{ item: "S1", path: worktree }],
      lanes: [{ items: [{ id: "S1", status: "active" }] }]
    })};`);
    const tdir = path.join(projects, worktree.replace(/[^A-Za-z0-9]/g, "-"));
    fs.mkdirSync(tdir, { recursive: true });
    const send = (id, at, message) => ({ type: "assistant", timestamp: at, message: { content: [{ type: "tool_use", id, name: "SendMessage", input: { to: "local_hub", message } }] } });
    const done = (id, at) => ({ type: "user", timestamp: at, message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
    fs.writeFileSync(path.join(tdir, "t.jsonl"), [
      send("a", "2026-11-17T05:00:00Z", "VERA status S1 phase=red: red\nSUMMARY: 이미 반영된 상태"), done("a", "2026-11-17T05:00:01Z"),
      send("b", "2026-11-17T05:01:00Z", "VERA status S1 phase=green: green\nSUMMARY: 시험 6건이 통과합니다"), done("b", "2026-11-17T05:01:01Z"),
      send("c", "2026-11-17T05:02:00Z", "VERA ask S1: S1: ready for review: w1. Head abc."), done("c", "2026-11-17T05:02:01Z"),
      { type: "assistant", timestamp: "2026-11-17T05:02:05Z", message: { stop_reason: "end_turn", content: [{ type: "text", text: "Asked the hub; ending my turn." }] } }
    ].map(o => JSON.stringify(o)).join("\n") + "\n");
    execFileSync(process.execPath, [path.join(hub, "sync.cjs"), "--once"], { env: { ...process.env, VERA_TRANSCRIPTS: projects }, encoding: "utf8" });
    const live = new Function("window", `${read(path.join(hub, "live.js"))}; return window.HUB_LIVE;`)({});
    assert.strictEqual(live.workers.S1.state, "idle");
    assert.strictEqual(live.workers.S1.say, "Asked the hub; ending my turn.");
    assert.strictEqual(live.hub.count, 2, "only the messages after lastMsgAt are not handled yet");
    assert.strictEqual(live.hub.items.S1.last.type, "ask");
    assert.strictEqual(live.hub.items.S1.last.subject, "S1: ready for review: w1. Head abc.", "the id shows once");
    assert.strictEqual(live.hub.items.S1.phase, "green");
    assert.deepStrictEqual(live.hub.notes.S1, { text: "시험 6건이 통과합니다", at: "2026-11-17T05:01:01Z", fresh: true }, "a sent message has the time of its result");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("after an item's worker was replaced in the app, its card takes only what the present worker wrote", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-"));
  try {
    const hub = path.join(dir, "hub"), projects = path.join(dir, "projects"), OLD = "/w/app/.claude/worktrees/s1", NEW = "/w/app/.claude/worktrees/s1-again";
    fs.mkdirSync(hub);
    fs.copyFileSync(path.join(skillDir, "templates", "sync.cjs"), path.join(hub, "sync.cjs"));
    const say = (worktree, at, text) => {
      const folder = path.join(projects, worktree.replace(/[^A-Za-z0-9]/g, "-"));
      fs.mkdirSync(folder, { recursive: true });
      fs.appendFileSync(path.join(folder, "t.jsonl"), JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: "end_turn", content: [{ type: "text", text }] } }) + "\n");
    };
    const noteOf = (...workers) => {
      fs.writeFileSync(path.join(hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ runtime: "claude-app", lastMsgAt: "2026-11-17T05:00:30Z", workers, lanes: [{ items: [{ id: "S1", status: "active" }] }] })};`);
      execFileSync(process.execPath, [path.join(hub, "sync.cjs"), "--once"], { env: { ...process.env, VERA_TRANSCRIPTS: projects }, encoding: "utf8" });
      const live = new Function("window", `${read(path.join(hub, "live.js"))}; return window.HUB_LIVE;`)({});
      return (live.hub.notes.S1 || {}).text;
    };
    const old = { item: "S1", path: OLD, tone: "done" }, present = { item: "S1", path: NEW, tone: "active" };
    say(OLD, "2026-11-17T05:00:00Z", "VERA status S1 phase=pr-open: pr-open\nSUMMARY: The PR is open.");
    assert.strictEqual(noteOf({ ...old, tone: "support" }), "The PR is open.", "before it is replaced");
    assert.strictEqual(noteOf(old), undefined, "cleaned up, and no new worker yet");
    say(NEW, "2026-11-17T05:10:00Z", "The work starts.");
    assert.strictEqual(noteOf(old, present), undefined, "the new worker wrote nothing yet");
    say(NEW, "2026-11-17T05:11:00Z", "VERA status S1 phase=red: red\nSUMMARY: The test is red.");
    assert.strictEqual(noteOf(old, present), "The test is red.");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("readTranscript decodes a Korean character split across two reads", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const file = path.join(dir, "t.jsonl");
    const line = Buffer.from(JSON.stringify({ type: "assistant", timestamp: "2026-11-17T05:00:00Z",
      message: { stop_reason: "end_turn", content: [{ type: "text", text: "시험이 통과합니다" }] } }) + "\n");
    const cut = line.indexOf(Buffer.from("험")) + 1; // inside the three bytes of one character
    fs.writeFileSync(file, line.subarray(0, cut));
    sync.readTranscript(file);
    fs.appendFileSync(file, line.subarray(cut));
    const c = sync.readTranscript(file);
    assert.strictEqual(c.say, "시험이 통과합니다");
    assert.strictEqual(c.ended, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("sync.cjs reads the documented approval line, skips local slash commands, and drops failed sends", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const at = "2026-11-18T00:00:00Z";
    assert.strictEqual(sync.parseVera("VERA status S1 phase=approval\ngit push -u origin HEAD", at).phase, "approval");
    // Words with "=" in the subject are no options: these end at the colon.
    assert.deepStrictEqual((({ phase, outcome, subject }) => [phase, outcome, subject])(sync.parseVera("VERA done S1 outcome=failed: exit=1", at)), [null, "failed", "exit=1"]);
    assert.deepStrictEqual((({ phase, outcome, subject }) => [phase, outcome, subject])(sync.parseVera("VERA status S1 phase=green: tests=12 fail=0", at)), ["green", null, "tests=12 fail=0"]);
    const line = o => JSON.stringify({ timestamp: at, ...o });
    const send = (id, message) => line({ type: "assistant", message: { stop_reason: "tool_use", content: [{ type: "tool_use", id, name: "SendMessage", input: { message } }] } });
    const result = (id, is_error) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error, content: "" }] } });
    const file = path.join(dir, "t.jsonl");
    fs.writeFileSync(file, [
      send("x", "VERA ask S1: q"), result("x", true), send("y", "VERA ask S1: q"), result("y", false),
      line({ type: "assistant", message: { stop_reason: "end_turn", content: [{ type: "text", text: "Asked the hub." }] } }),
      line({ type: "user", isMeta: true, message: { content: "<local-command-caveat>…</local-command-caveat>" } }),
      line({ type: "user", message: { content: "<command-name>/model</command-name>" } }),
      line({ type: "user", message: { content: "<local-command-stdout>Set model</local-command-stdout>" } })
    ].join("\n") + "\n");
    const c = sync.readTranscript(file);
    assert.strictEqual(c.ended, true, "a local slash command starts no turn");
    assert.deepStrictEqual(c.vera.map(v => v.kind), ["ask"], "the failed send is not counted");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// A developer's own hook or ask rule can stop SendMessage on a prompt, whatever the worktree's allow rules say, and
// that prompt shows the worker's question with only Deny and Allow. So a worker ends its turn with the VERA message
// as its text, and the hub waits on sync.cjs --wait, which exits as soon as a worker has something for it.
test("readTranscript counts a VERA message the worker wrote as its turn's text, without SendMessage", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const file = path.join(dir, "t.jsonl");
    const text = (at, t, stop) => JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: stop, content: [{ type: "text", text: t }] } });
    fs.writeFileSync(file, [
      text("2026-11-23T00:00:00Z", "Running the tests now.", "tool_use"),
      text("2026-11-23T00:01:00Z", "VERA question S1: How should the payment screen look?\n(a) A button (b) Fixed", "end_turn")
    ].join("\n") + "\n");
    const c = sync.readTranscript(file);
    assert.deepStrictEqual(c.vera.map(v => [v.kind, v.item, v.subject, v.at]),
      [["question", "S1", "How should the payment screen look?", "2026-11-23T00:01:00Z"]]);
    assert.strictEqual(c.ended, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

function waitLab(lastMsgAt, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-"));
  const hub = path.join(dir, "hub"), projects = path.join(dir, "projects"), worktree = "/w/app/.claude/worktrees/s1";
  fs.mkdirSync(hub);
  fs.copyFileSync(path.join(skillDir, "templates", "sync.cjs"), path.join(hub, "sync.cjs"));
  fs.writeFileSync(path.join(hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({
    runtime: "claude-app", lastMsgAt, workers: [{ item: "S1", path: worktree }], lanes: [{ items: [{ id: "S1", status: "active" }] }], ...extra
  })};`);
  const tdir = path.join(projects, worktree.replace(/[^A-Za-z0-9]/g, "-"));
  fs.mkdirSync(tdir, { recursive: true });
  const file = path.join(tdir, "t.jsonl");
  const add = (at, t, stop) => fs.appendFileSync(file, JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: stop, content: [{ type: "text", text: t }] } }) + "\n");
  // How the app records another session's message in the worker's transcript.
  const peer = (at, t) => fs.appendFileSync(file, JSON.stringify({ type: "user", timestamp: at, isMeta: true, origin: { kind: "peer", from: "local_hub", body: t }, message: { content: `Another Claude session sent a message:\n<cross-session-message from="local_hub">${t}</cross-session-message>` } }) + "\n");
  const note = (at, t) => fs.appendFileSync(file, JSON.stringify({ type: "user", timestamp: at, origin: { kind: "task-notification" }, message: { content: t } }) + "\n");
  // An old-protocol worker's SendMessage and its result, then the turn's end.
  const sent = (at, msg, id) => {
    fs.appendFileSync(file, JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: "tool_use", content: [{ type: "tool_use", id, name: "SendMessage", input: { to: "local_hub", message: msg } }] } }) + "\n");
    fs.appendFileSync(file, JSON.stringify({ type: "user", timestamp: at, message: { content: [{ type: "tool_result", tool_use_id: id, content: "sent" }] } }) + "\n");
  };
  const user = (at, t) => fs.appendFileSync(file, JSON.stringify({ type: "user", timestamp: at, message: { content: t } }) + "\n");
  const start = () => {
    const { spawn } = require("node:child_process");
    const p = spawn(process.execPath, [path.join(hub, "sync.cjs"), "--wait"], { env: { ...process.env, VERA_TRANSCRIPTS: projects, VERA_WAIT_MS: "100" } });
    let out = "";
    p.stdout.on("data", d => { out += d; });
    p.stderr.on("data", d => { out += d; });
    const exited = new Promise(r => p.on("exit", code => r({ code, out })));
    return { p, exited };
  };
  return { dir, hub, file, add, user, peer, note, sent, start };
}
const within = (ms, p) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
// A wait holds wait.pid once the file names its pid. sync.cjs installs its SIGTERM handler before it writes the file.
const holds = (l, w) => { try { return fs.readFileSync(path.join(l.hub, "wait.pid"), "utf8").trim() === String(w.p.pid); } catch { return false; } };

test("sync.cjs --wait exits at once with a VERA message the hub has not handled", async () => {
  const l = waitLab("2026-11-23T00:00:00Z");
  try {
    l.add("2026-11-23T00:01:00Z", "VERA question S1: How should the screen look?", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /^2026-11-23T00:01:00Z VERA question S1: How should the screen look\?$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait keeps waiting while nothing is new, and exits when a worker ends its turn with a VERA message", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.add("2026-11-23T00:01:00Z", "VERA ask S1: ready for review: w1. Head abc.", "end_turn"); // handled already
    l.add("2026-11-23T00:02:00Z", "Fixing the review findings.", "tool_use"); // working again
    const w = l.start();
    assert.strictEqual(await within(800, w.exited), null, "--wait exited with nothing new");
    l.add("2026-11-23T00:03:00Z", "VERA done S1 outcome=succeeded: PR open", "end_turn");
    const r = await within(5000, w.exited);
    if (!r) w.p.kill();
    assert.ok(r, "--wait did not exit after the new message");
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /^2026-11-23T00:03:00Z VERA done S1 outcome=succeeded: PR open$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait exits when a working worker stops without a VERA message", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "Fixing the review findings.", "tool_use");
    const w = l.start();
    assert.strictEqual(await within(800, w.exited), null, "--wait exited with nothing new");
    l.add("2026-11-23T00:03:00Z", "I could not finish.", "end_turn");
    const r = await within(5000, w.exited);
    if (!r) w.p.kill();
    assert.ok(r, "--wait did not exit after the worker stopped");
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /^2026-11-23T00:03:00\.000Z stopped S1: I could not finish\.$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait exits at once for a worker that stopped without ask, question, or done before the wait began", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.add("2026-11-23T00:01:00Z", "VERA status S1 phase=tdd: tests red", "tool_use"); // handled already
    l.add("2026-11-23T00:02:00Z", "I am stuck on the fixture.", "end_turn"); // stopped while the hub handled the status
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual(r.code, 0, r.out);
    assert.match(r.out, /^2026-11-23T00:02:00\.000Z stopped S1: I am stuck on the fixture\.$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait does not wake again for a stop the hub handled, nor for a worker waiting on the hub's reply", async () => {
  for (const [lastMsgAt, text] of [
    ["2026-11-23T00:02:00.000Z", "I am stuck on the fixture."], // lastMsgAt set to the stopped line's time
    ["2026-11-23T00:02:00Z", "VERA question S1: How should the screen look?"] // handled; the reply has not reached it yet
  ]) {
    const l = waitLab(lastMsgAt);
    try {
      l.add("2026-11-23T00:02:00Z", text, "end_turn");
      const w = l.start();
      const r = await within(800, w.exited);
      if (!r) w.p.kill();
      assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
    } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
  }
});

test("sync.cjs --wait counts a worker as stopped when the turn after the hub's reply ends without a VERA message", async () => {
  const l = waitLab("2026-11-23T00:02:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "VERA question S1: How should the screen look?", "end_turn"); // handled
    l.peer("2026-11-23T00:03:00Z", "Go with (a)."); // the hub's reply starts a new turn
    l.add("2026-11-23T00:04:00Z", "Done, I think.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, /^2026-11-23T00:04:00\.000Z stopped S1: Done, I think\.$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait does not count a worker as stopped between the hub's reply and its first answer, nor after a task notification while it waits", async () => {
  for (const after of [
    l => l.peer("2026-11-23T00:03:00Z", "Go with (a)."), // the reply arrived; the worker has not written yet
    l => { l.note("2026-11-23T00:03:00Z", "<task-notification>tests done</task-notification>"); l.add("2026-11-23T00:03:01Z", "Waiting for the hub.", "end_turn"); }
  ]) {
    const l = waitLab("2026-11-23T00:02:00Z");
    try {
      l.add("2026-11-23T00:02:00Z", "VERA question S1: How should the screen look?", "end_turn"); // handled
      after(l);
      const w = l.start();
      const r = await within(800, w.exited);
      if (!r) w.p.kill();
      assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
    } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
  }
});

test("sync.cjs --wait counts a worker as stopped when its last VERA names another item", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "VERA question s1: How should the screen look?", "end_turn"); // wrong id: the hub never sees it
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, /^2026-11-23T00:02:00\.000Z stopped S1: VERA question s1/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait counts a worker as stopped when the developer's own prompt in its session ends without a VERA message", async () => {
  const l = waitLab("2026-11-23T00:02:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "VERA question S1: How should the screen look?", "end_turn"); // handled
    l.user("2026-11-23T00:03:00Z", "Why did you stop?"); // typed in the worker's session: a new turn
    l.add("2026-11-23T00:04:00Z", "I was waiting for the hub.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, /^2026-11-23T00:04:00\.000Z stopped S1: I was waiting for the hub\.$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("the app instructions keep workers off SendMessage and the hub on sync.cjs --wait", () => {
  const app = fs.readFileSync(path.join(skillDir, "references", "claude-app.md"), "utf8");
  // In auto or bypass permissions mode, between sessions in the same mode, the prompt comes from the developer's own hook or
  // ask rule, not from the app (measured 2026-12-15; manual mode was not measured).
  assert.match(app, /The app itself does not ask before it in auto or bypass permissions mode/);
  assert.match(app, /When the worker is in the hub's own mode, and that mode is auto or bypass permissions, it goes through with no prompt, unless a hook or an ask rule in the developer's own settings asks \("Worker to hub"\); manual mode was not measured and may ask\./);
  // Measured too: auto to bypass permissions showed no prompt and the worker never ran the message.
  assert.match(app, /omit it: the worker inherits the hub's mode\. A worker in another mode may never run the hub's messages, with no prompt in either session/);
  assert.match(app, /When the result reads `delivery: unconfirmed`, the worker may not have the message: do not send it again, because it may still run the first one, and tell the developer in the same turn that the message may not have arrived\./);
  assert.doesNotMatch(app, /always stops on a prompt|The app asks the developer to allow each one/);
  // Not "as your own text": a status the worker keeps working after is no text (rule 0, below).
  assert.match(app, /Read <hub>\/specs\/<id>\.md in full before anything else and follow it exactly\. Write every hub message as rule 0 of that file says, never with SendMessage\./);
  assert.match(app, /0\. MESSAGES\. Never call SendMessage: it can stop on a prompt the developer cannot answer\./);
  assert.match(app, /For a question, list the options in the body as \(a\), \(b\), \(c\) with your recommendation; the hub asks the developer with them\./);
  // Before step 5 of references/start.md there is no sync.cjs in the hub folder to run.
  assert.match(app, /From start\.md step 5 on, once `sync\.cjs` is in the hub folder, end every hub turn with `node <hub>\/sync\.cjs --wait` run in the background/);
  assert.match(app, /set `lastMsgAt` to the newest time among the lines the wait printed, including a line that needs nothing, so a handled stop does not wake you again/);
  assert.match(app, /set `lastMsgAt` to the newest time among the `sync\.cjs --wait` lines it printed, including a line that needs nothing/);
  assert.doesNotMatch(app, /HUB MOVED/);
  // A no-reply notice wakes a worker that waits on the hub, which then stops without a message.
  const skill = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
  // A "walkthrough answered" status owes no reply, so the worker stops after it.
  assert.match(skill, /When the worker's turn ends with that status as its last text, the `escalation` right after it \(on the Claude app, a `stopped` line whose text is that status\) needs nothing; a stop that ends with anything else is the `escalation` row as usual/);
  assert.match(app, /One runs per hub folder: a new wait replaces the running one, which exits 3 and prints nothing/);
  // The loop's question row still decides who answers (high, technical) and what the ask carries (impact, recommendation).
  assert.match(app, /start from the \(a\), \(b\), \(c\) options in the body, keeping their words, add impact and your recommendation as that row says, and never offer an option the body does not give; at `high`, or for a technical question, decide as that row says\./);
  assert.match(app, /\| Any other exit, such as 143 when something outside ended the wait \| No wait is running: start it again\. \|/);
  // A sync.cjs copied before --wait existed runs the plain loop: it prints a line that is neither VERA nor stopped and exits 0.
  assert.match(app, /\| Exit 0 with any other line, such as `sync already running \(pid N\)` \| The hub folder holds a `sync\.cjs` from before `--wait`: copy `sync\.cjs` from this skill's `templates\/` into it again, then start the wait\. \|/);
  assert.match(app, /First copy `sync\.cjs` from this skill's `templates\/` into the hub folder again: a plugin update may have left an older one there/);
  // A replaced wait's own exit would wake the hub; starting another then would replace the running one, and so on.
  assert.match(app, /a turn that only its exit started ends without starting another wait/);
  // Stops are not in live.js: resume and every move of lastMsgAt read them from --wait --now.
  assert.match(app, /`node <hub>\/sync\.cjs --wait --now`, which prints at once, as `--wait` does, every VERA message and every stop after `lastMsgAt`/);
  assert.match(app, /Before you move it, run `node <hub>\/sync\.cjs --wait --now` and handle every line it prints that you have not handled/);
  // A message can reach the hub twice (an earlier wait's exit, the app's own note): only lines after lastMsgAt count.
  assert.match(app, /A line whose time is not after `lastMsgAt` was handled already \(an earlier wait printed it too\): skip it\./);
  assert.match(app, /Handle a stop only from that line, which carries the time to set `lastMsgAt` to\./);
  // An old-rule worker's SendMessage starts a hub turn directly and also comes back as a wait line.
  assert.match(app, /So does a VERA message that reaches you as a message from a worker's session \(a worker still on the old rule 0, right after an upgrade\): handle it from its wait line\./);
  assert.doesNotMatch(app, /So at every wake, check `mcp__ccd_session_mgmt__list_sessions`/);
  assert.match(skill, /One that ended its turn to wait, as every worker on the Claude app does and a worker on an earlier protocol did, wakes for it: [^\n]*\(on the Claude app, a `stopped` line\) is handled by the `escalation` row, while an ask or question it waited on still waits for your answer/);
});

test("sync.cjs --wait does not count a worker as stopped after a tool result in a turn that sent ask", async () => {
  const l = waitLab("2026-11-23T00:02:00Z");
  try {
    l.sent("2026-11-23T00:02:00Z", "VERA ask S1: ready for review: w1.", "tu1"); // handled; the tool result is no new prompt
    l.add("2026-11-23T00:02:01Z", "Waiting for the hub.", "end_turn");
    const w = l.start();
    const r = await within(1500, w.exited);
    if (!r) w.p.kill();
    assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait exits 0 with closed, 2 on an Orca hub, and 1 when state.js stays unreadable", async () => {
  const closed = waitLab("2026-11-23T00:02:00Z", { closed: true });
  const orca = waitLab("2026-11-23T00:02:00Z", { runtime: "orca" });
  const gone = waitLab("2026-11-23T00:02:00Z");
  try {
    fs.rmSync(path.join(gone.hub, "state.js"));
    const [a, b, c] = await Promise.all([closed, orca, gone].map(l => within(5000, l.start().exited)));
    assert.ok(a && b && c, "a wait did not exit");
    assert.strictEqual(a.code, 0, a.out); assert.match(a.out, /^closed$/m);
    assert.strictEqual(b.code, 2, b.out);
    assert.strictEqual(c.code, 1, c.out);
    for (const l of [closed, orca, gone]) assert.ok(!fs.existsSync(path.join(l.hub, "wait.pid")), "wait.pid left behind");
  } finally { for (const l of [closed, orca, gone]) fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("a second sync.cjs --wait replaces the first, which exits 3 without a line, so one message wakes the hub once", async () => {
  const l = waitLab("2026-11-23T00:02:00Z");
  try {
    const first = l.start();
    await until("the first wait to write wait.pid", () => holds(l, first));
    const second = l.start();
    const r1 = await within(5000, first.exited);
    assert.ok(r1, "the first wait did not leave");
    assert.strictEqual(r1.code, 3, r1.out);
    assert.strictEqual(r1.out, "");
    l.add("2026-11-23T00:03:00Z", "VERA question S1: How should the screen look?", "end_turn");
    const r2 = await within(5000, second.exited);
    if (!r2) second.p.kill();
    assert.ok(r2, "the second wait did not exit");
    assert.strictEqual(r2.code, 0, r2.out);
    assert.match(r2.out, /VERA question S1/);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait --now prints the stops and messages after lastMsgAt at once, takes no lock, and prints nothing when none wait", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    fs.writeFileSync(path.join(l.hub, "wait.pid"), "999999"); // a running wait's pid stays as it is
    const run = () => require("node:child_process").spawnSync(process.execPath, [path.join(l.hub, "sync.cjs"), "--wait", "--now"], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(l.dir, "projects") }, encoding: "utf8", timeout: 10000 });
    l.add("2026-11-23T00:00:30Z", "VERA status S1 phase=tdd: red", "tool_use"); // handled
    let r = run();
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, "");
    l.add("2026-11-23T00:02:00Z", "I am stuck on the fixture.", "end_turn");
    r = run();
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /^2026-11-23T00:02:00\.000Z stopped S1: I am stuck on the fixture\.$/m);
    assert.strictEqual(fs.readFileSync(path.join(l.hub, "wait.pid"), "utf8"), "999999");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait never ends this hub's sync loop when wait.pid names it", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  const { spawn } = require("node:child_process");
  // A process whose command names this hub's sync.cjs without --wait, as the loop's does.
  const loop = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)", path.join(l.hub, "sync.cjs")]);
  try {
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(path.join(l.hub, "wait.pid"), String(loop.pid)); // a stale pid the loop now holds
    const w = l.start();
    await new Promise(r => setTimeout(r, 1000));
    assert.strictEqual(loop.exitCode, null, "the loop was ended");
    assert.strictEqual(loop.signalCode, null, "the loop was signalled");
    w.p.kill();
  } finally { loop.kill(); fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait prints a VERA message's body under its line, so the hub asks with the worker's own options", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "VERA question S1: Pick the button label\n(a) \"Order again\"\n(b) \"Reorder\"\nRecommended: (a)", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, /^2026-11-23T00:02:00Z VERA question S1: Pick the button label\n {4}\(a\) "Order again"\n {4}\(b\) "Reorder"\n {4}Recommended: \(a\)$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait counts a turn that ended on an API error, a refusal, or max_tokens as ended", async () => {
  for (const [stop, extra] of [["tool_use", { isApiErrorMessage: true }], ["refusal", {}], ["max_tokens", {}], ["stop_sequence", {}], ["model_context_window_exceeded", {}]]) {
    const l = waitLab("2026-11-23T00:01:00Z");
    try {
      fs.appendFileSync(l.file, JSON.stringify({ type: "assistant", timestamp: "2026-11-23T00:02:00Z", ...extra, message: { stop_reason: stop, content: [{ type: "text", text: "API Error: Connection lost" }] } }) + "\n");
      const r = await within(5000, l.start().exited);
      assert.ok(r, `--wait did not exit for ${stop}`);
      assert.match(r.out, /stopped S1: API Error: Connection lost/);
    } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
  }
});

test("sync.cjs --wait ended from outside exits 143 and removes wait.pid, so the hub starts it again", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    const w = l.start();
    await until("the wait to write wait.pid", () => holds(l, w));
    w.p.kill("SIGTERM");
    const r = await within(5000, w.exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual(r.code, 143, r.out);
    assert.ok(!fs.existsSync(path.join(l.hub, "wait.pid")), "wait.pid left behind");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait does not count a compaction's summary in the worker's session as a new prompt", async () => {
  const l = waitLab("2026-11-23T00:02:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "VERA question S1: How should the screen look?", "end_turn"); // handled
    fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: "2026-11-23T00:03:00Z", isCompactSummary: true, message: { content: "This session is being continued from a previous conversation." } }) + "\n");
    l.add("2026-11-23T00:03:01Z", "Still waiting for the hub.", "end_turn");
    const w = l.start();
    const r = await within(1500, w.exited);
    if (!r) w.p.kill();
    assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait ended from outside after wait.pid was removed exits 143, not 3", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    const w = l.start();
    await until("the wait to write wait.pid", () => holds(l, w));
    fs.rmSync(path.join(l.hub, "wait.pid"));
    w.p.kill("SIGTERM");
    const r = await within(5000, w.exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual(r.code, 143, r.out);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait does not wake again for a handled stop when a local command in the worker's session comes later", async () => {
  const l = waitLab("2026-11-23T00:02:00.000Z"); // the stop at 00:02 was handled
  try {
    l.add("2026-11-23T00:02:00Z", "I am stuck on the fixture.", "end_turn");
    l.user("2026-11-23T00:05:00Z", "<command-name>/cost</command-name>"); // opens no turn
    fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: "2026-11-23T00:05:01Z", message: { content: "<local-command-stdout>Total cost: $0.10</local-command-stdout>" } }) + "\n");
    const w = l.start();
    const r = await within(1500, w.exited);
    if (!r) w.p.kill();
    assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait counts a VERA message the worker writes again in the same turn once, with the later body", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.add("2026-11-23T00:02:00Z", "VERA ask S1: ready for review: w1. Head abc.\nThe work is ready.", "end_turn");
    // A Stop hook sends the turn back (an isMeta line, no new prompt) and the worker writes the message again.
    fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: "2026-11-23T00:02:05Z", isMeta: true, message: { content: "Stop hook feedback:\nRewrite it." } }) + "\n");
    l.add("2026-11-23T00:02:09Z", "VERA ask S1: ready for review: w1. Head abc.\nThe work is ready, rewritten.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual((r.out.match(/VERA ask S1/g) || []).length, 1, r.out);
    assert.match(r.out, /^2026-11-23T00:02:00Z VERA ask S1: ready for review: w1\. Head abc\.\n {4}The work is ready, rewritten\.$/m);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait does not wake again when the worker rewrites a message the hub handled", async () => {
  const l = waitLab("2026-11-23T00:02:00Z"); // the first copy was handled
  try {
    l.add("2026-11-23T00:02:00Z", "VERA ask S1: ready for review: w1. Head abc.", "end_turn");
    fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: "2026-11-23T00:02:05Z", isMeta: true, message: { content: "Stop hook feedback:\nRewrite it." } }) + "\n");
    l.add("2026-11-23T00:02:09Z", "VERA ask S1: ready for review: w1. Head abc.\nThe work is ready, rewritten.", "end_turn");
    const w = l.start();
    const r = await within(1500, w.exited);
    if (!r) w.p.kill();
    assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});


// Only ask, question, and done end a turn, so only they can be a rewrite. A status is not: a worker at low writes the
// same approval status before each prompt it waits at, and the hub tells the developer each time.
test("readTranscript keeps every status in a turn and counts an ask written again with another subject once", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const file = path.join(dir, "t.jsonl");
    const text = (at, t, stop) => JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: stop, content: [{ type: "text", text: t }] } });
    fs.writeFileSync(file, [
      text("2026-11-23T00:00:00Z", "VERA status S1 phase=approval: git push", "tool_use"),
      text("2026-11-23T00:01:00Z", "VERA status S1 phase=approval: git push", "tool_use"),
      text("2026-11-23T00:02:00Z", "VERA status S1 phase=red: tests", "tool_use"),
      text("2026-11-23T00:03:00Z", "VERA status S1 phase=green: tests", "tool_use"),
      text("2026-11-23T00:04:00Z", "VERA ask S1: ready for review: w1. Head abc.", "end_turn"),
      JSON.stringify({ type: "user", timestamp: "2026-11-23T00:04:05Z", isMeta: true, message: { content: "Stop hook feedback:\nRewrite it." } }),
      text("2026-11-23T00:04:09Z", "VERA ask S1: w1 is ready for review at abc.\nRewritten.", "end_turn")
    ].join("\n") + "\n");
    const c = sync.readTranscript(file);
    assert.deepStrictEqual(c.vera.map(v => [v.kind, v.phase, v.at]), [
      ["status", "approval", "2026-11-23T00:00:00Z"], ["status", "approval", "2026-11-23T00:01:00Z"],
      ["status", "red", "2026-11-23T00:02:00Z"], ["status", "green", "2026-11-23T00:03:00Z"],
      ["ask", null, "2026-11-23T00:04:00Z"]
    ]);
    assert.strictEqual(c.vera[4].body, "Rewritten.", "the rewrite's body replaces the first one's");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Only tool calls split a turn's text into blocks, so a worker that writes a summary before its VERA line puts both in one.
test("readTranscript reads a VERA message that follows a summary in the same text block", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const file = path.join(dir, "t.jsonl");
    fs.writeFileSync(file, JSON.stringify({ type: "assistant", timestamp: "2026-11-23T00:01:00Z", message: { stop_reason: "end_turn",
      content: [{ type: "text", text: "All tests pass.\n\nVERA question S1: which label?\n(a) X (b) Y" }] } }) + "\n");
    const c = sync.readTranscript(file);
    assert.deepStrictEqual(c.vera.map(v => [v.kind, v.item, v.subject, v.body]), [["question", "S1", "which label?", "(a) X (b) Y"]]);
    assert.strictEqual(sync.readTranscript(file).vera.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// A model can give back the text it wrote before a tool call as a summary of it, or as no text at all, so a status the worker
// keeps working after is not a text: rule 0 carries it in a Bash call whose whole command is echo and the message in one pair of
// single quotes. The transcript keeps a tool call's input as it was written. blockOf is one content block of an assistant
// message, on a line of its own as the app writes it; echoOf is that call, and resultOf the line with its result.
const blockOf = (at, b, stop = "tool_use") => JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: stop, content: [b] } });
const echoOf = (id, message) => ({ type: "tool_use", id, name: "Bash", input: { command: `echo '${message.replace(/'/g, "'\\''")}'`, description: "Status for the hub" } });
const resultOf = (at, id, content = "") => JSON.stringify({ type: "user", timestamp: at, message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });
const working = at => blockOf(at, { type: "tool_use", id: "work", name: "Bash", input: { command: "node --test" } }); // the worker is still at work: no stop line
const waitNow = l => spawnSync(process.execPath, [path.join(l.hub, "sync.cjs"), "--wait", "--now"], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(l.dir, "projects") }, encoding: "utf8", timeout: 20000 });

test("sync.cjs --wait prints a status carried in an echo call word for word, though its message holds only a summary of it or no text", async () => {
  const l = waitLab("2026-11-23T00:00:00Z");
  try {
    const red = "VERA status S1 phase=red: red\nSUMMARY: It's red: `night()` gives $(nothing) for \"23:00\"\nThe test fails; the code comes next && nothing else.";
    const approval = "VERA status S1 phase=approval: git push -u origin HEAD";
    fs.appendFileSync(l.file, [
      blockOf("2026-11-23T00:01:00Z", { type: "thinking", thinking: "Told the hub that the test is red." }), // what the model gave back of the worker's words
      blockOf("2026-11-23T00:01:00Z", echoOf("a", red)), resultOf("2026-11-23T00:01:01Z", "a", red),
      blockOf("2026-11-23T00:02:00Z", { type: "text", text: "I reported the push that waits for an approval." }),
      blockOf("2026-11-23T00:02:00Z", echoOf("b", approval)), resultOf("2026-11-23T00:02:01Z", "b", approval),
      blockOf("2026-11-23T00:03:00Z", echoOf("c", "VERA status S1 phase=green: green")), resultOf("2026-11-23T00:03:01Z", "c"), // no text at all
      working("2026-11-23T00:04:00Z")
    ].join("\n") + "\n");
    const lines = "2026-11-23T00:01:00Z VERA status S1 phase=red: red\n" +
      "    SUMMARY: It's red: `night()` gives $(nothing) for \"23:00\"\n    The test fails; the code comes next && nothing else.\n" +
      "2026-11-23T00:02:00Z VERA status S1 phase=approval: git push -u origin HEAD\n2026-11-23T00:03:00Z VERA status S1 phase=green: green\n";
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual(r.code, 0, r.out);
    assert.strictEqual(r.out, lines);
    assert.strictEqual(waitNow(l).stdout, lines, "--wait --now prints the same lines");
    execFileSync(process.execPath, [path.join(l.hub, "sync.cjs"), "--once"], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(l.dir, "projects") }, encoding: "utf8" });
    const live = new Function("window", `${read(path.join(l.hub, "live.js"))}; return window.HUB_LIVE;`)({});
    assert.strictEqual(live.hub.notes.S1.text, "It's red: `night()` gives $(nothing) for \"23:00\"", "the card's sentence is the worker's own");
    assert.strictEqual(live.hub.items.S1.phase, "green");
    assert.strictEqual(live.hub.count, 3);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// A worker that started under the old rule 0 writes every message as a text, and goes on doing so until the hub sends it the new rule.
test("sync.cjs --wait still prints a status a worker on the old rule 0 wrote as a text before a tool call", () => {
  const l = waitLab("2026-11-23T00:00:00Z");
  try {
    fs.appendFileSync(l.file, [
      blockOf("2026-11-23T00:01:00Z", { type: "text", text: "VERA status S1 phase=red: red\nSUMMARY: The test for night hours fails as expected" }),
      working("2026-11-23T00:01:00Z")
    ].join("\n") + "\n");
    assert.strictEqual(waitNow(l).stdout, "2026-11-23T00:01:00Z VERA status S1 phase=red: red\n    SUMMARY: The test for night hours fails as expected\n");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// A worker between the two rules writes a status both ways in one message, and the text may be the model's summary of it. The hub
// hears it once, in the call's words. Two statuses in two messages are two: a status is never a rewrite (the test above this group).
test("sync.cjs --wait prints a status that one message holds as a text and in an echo call once, in the call's words", () => {
  const l = waitLab("2026-11-23T00:00:00Z");
  try {
    const red = "VERA status S1 phase=red: red\nSUMMARY: The test for night hours fails as expected";
    const green = "VERA status S1 phase=green: green\nSUMMARY: The function that decides night hours is written and 6 tests pass";
    fs.appendFileSync(l.file, [
      blockOf("2026-11-23T00:01:00Z", { type: "text", text: red }), // the same words
      blockOf("2026-11-23T00:01:00Z", echoOf("a", red)), resultOf("2026-11-23T00:01:01Z", "a", red),
      blockOf("2026-11-23T00:02:00Z", { type: "text", text: "VERA status S1 phase=green: green\nSUMMARY: Night hours work." }), // a summary of them
      blockOf("2026-11-23T00:02:00Z", echoOf("b", green)), resultOf("2026-11-23T00:02:01Z", "b", green),
      blockOf("2026-11-23T00:03:00Z", { type: "text", text: "VERA status S1 phase=approval: git push" }), // one prompt it waits at …
      blockOf("2026-11-23T00:03:00Z", { type: "tool_use", id: "p", name: "Bash", input: { command: "git push" } }), resultOf("2026-11-23T00:03:30Z", "p"),
      blockOf("2026-11-23T00:04:00Z", echoOf("c", "VERA status S1 phase=approval: git push")), resultOf("2026-11-23T00:04:01Z", "c"), // … and the next, in a later message
      working("2026-11-23T00:05:00Z")
    ].join("\n") + "\n");
    assert.strictEqual(waitNow(l).stdout, "2026-11-23T00:01:00Z VERA status S1 phase=red: red\n    SUMMARY: The test for night hours fails as expected\n" +
      "2026-11-23T00:02:00Z VERA status S1 phase=green: green\n    SUMMARY: The function that decides night hours is written and 6 tests pass\n" +
      "2026-11-23T00:03:00Z VERA status S1 phase=approval: git push\n2026-11-23T00:04:00Z VERA status S1 phase=approval: git push\n");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// "Alone in its text block" kept a quoted VERA line from being a message. In a call, the whole command is the echo and its one
// quoted word, whose first line is the VERA line: the same words anywhere else are what the worker works on, not what it tells the hub.
test("sync.cjs --wait takes no VERA line for a status that stands in a command that is not the echo of rule 0, or in a file", () => {
  const l = waitLab("2026-11-23T00:00:00Z");
  try {
    const v = "VERA status S1 phase=red: red", bash = (id, command) => ({ type: "tool_use", id, name: "Bash", input: { command } });
    const calls = [
      bash("a", `git commit -m '${v}'`), bash("b", `grep -n '${v}' notes.md`), bash("c", `echo '${v}' > notes.md`), bash("d", `echo 'done' && echo '${v}'`),
      bash("e", `echo 'What the old rule wrote:\n${v}'`), bash("f", `echo "${v}"`), bash("g", `echo '${v}' 'and more'`), bash("h", `cat <<'EOF'\n${v}\nEOF`),
      bash("i", `printf '%s\\n' '${v}'`), bash("j", `echo -n '${v}'`), bash("k", `echo '${v}' # for the hub`), bash("m", `echo '${v}'\necho 'done'`),
      { type: "tool_use", id: "n", name: "Write", input: { file_path: "notes.md", content: `${v}\n` } },
      { type: "tool_use", id: "o", name: "Edit", input: { file_path: "notes.md", old_string: "x", new_string: `echo '${v}'` } },
      { type: "tool_use", id: "q", name: "Read", input: { file_path: "notes.md" } },
      { type: "tool_use", id: "r", name: "Monitor", input: { command: `echo '${v}'`, description: "Another tool with a command" } } // the whole form, but not a Bash call
    ];
    fs.appendFileSync(l.file, calls.flatMap((c, i) => {
      const at = `2026-11-23T00:${String(i + 1).padStart(2, "0")}:00Z`;
      return [blockOf(at, c), resultOf(at, c.id, `${v}\n`)]; // what the command printed, or the file it read, is no message either
    }).concat(working("2026-11-23T00:30:00Z")).join("\n") + "\n");
    assert.strictEqual(waitNow(l).stdout, "");
    // The one that is a status, to show the fixture is read: the same line as the whole command.
    fs.appendFileSync(l.file, [blockOf("2026-11-23T00:31:00Z", echoOf("z", v)), resultOf("2026-11-23T00:31:01Z", "z")].join("\n") + "\n");
    assert.strictEqual(waitNow(l).stdout, "2026-11-23T00:31:00Z VERA status S1 phase=red: red\n");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// The rule and the reader are written apart, so the form the rule gives is filled in here as the rule says and read by the sync.
test("rule 0 on the Claude app gives a status the worker keeps working after the echo form sync.cjs reads, and says why", () => {
  const app = read(path.join(skillDir, "references", "claude-app.md"));
  const rule = app.match(/^- Add this rule before rule 1: `(0\. MESSAGES\. [^\n]*)`$/m);
  assert.ok(rule, "claude-app.md has no rule 0");
  assert.match(rule[1], /Every message to the hub starts with the line VERA <kind> <item-id>\[ phase=<phase>\]\[ outcome=<succeeded\|failed>\]: <subject>;/);
  assert.match(rule[1], /An ask, a question, and a done are a text you write, alone in its text block\./);
  assert.match(rule[1], /A status you keep working after is never a text, because a text you write before a tool call can reach the transcript as a summary of it, or not at all: run a Bash call whose whole command is echo '<the message>', the message between one pair of single quotes with its lines as they are and each ' in it written as '\\'', and nothing before or after it\./);
  // SKILL.md's "walkthrough answered" row knows a stop that needs nothing by the status that is the turn's last text.
  assert.match(rule[1], /Only a status your turn ends with is a text, your last one\./);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tr-"));
  try {
    const sync = require(path.join(skillDir, "templates", "sync.cjs"));
    const message = "VERA status S1 phase=red: red\nSUMMARY: It's red", file = path.join(dir, "t.jsonl");
    const command = rule[1].match(/whose whole command is (echo '<the message>'),/)[1].replace("<the message>", () => message.split("'").join(rule[1].match(/each ' in it written as (\S+),/)[1]));
    fs.writeFileSync(file, blockOf("2026-11-23T00:01:00Z", { type: "tool_use", id: "a", name: "Bash", input: { command } }) + "\n");
    assert.deepStrictEqual(sync.readTranscript(file).vera.map(v => [v.kind, v.phase, v.subject, v.summary]), [["status", "red", "red", "It's red"]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const toHub = app.match(/\n## Worker to hub\n([\s\S]*?)(?=\n## )/)[1];
  assert.match(toHub, /A `status` the worker keeps working after is not a text: a model can give back what it wrote before a tool call as a summary of it, or as no text at all/);
  assert.match(toHub, /The worker carries it in a Bash call whose whole command is `echo '<the message>'`, because the transcript keeps the input of a call as it was written\./);
  // At low the allow list holds only rm (allow.cjs), so the command has to be one that runs without a rule.
  assert.match(toHub, /`echo` is one of the read-only commands Claude Code runs without asking, so the call needs no allow rule at any level, `low` included \(measured on 2026-12-29 with Claude Code 2\.1\.358 in manual mode and no allow rule, where a message of several lines ran with no prompt; not measured in the app\)\./);
  assert.match(toHub, /`sync\.cjs` goes on reading a status written as a text, as a worker that started under the earlier rule 0 writes it, and a status that one message holds both ways counts once, in the call's words\./);
  assert.doesNotMatch(app, /every worker message is a text|Every message to the hub is a text you write|as your own text/);
});

test("sync.cjs --wait prints a VERA message a worker on the old rule 0 sent with SendMessage", async () => {
  const l = waitLab("2026-11-23T00:01:00Z");
  try {
    l.sent("2026-11-23T00:02:00Z", "VERA question S1: which label?\n(a) X (b) Y", "x");
    l.add("2026-11-23T00:02:01Z", "Asked the hub.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.strictEqual(r.code, 0);
    assert.match(r.out, /^2026-11-23T00:02:00Z VERA question S1: which label\?\n {4}\(a\) X \(b\) Y$/m);
    assert.doesNotMatch(r.out, /stopped S1/, "a worker waiting on its question has not stopped");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait prints no stop for a worker whose turn ended after it wrote done", async () => {
  const l = waitLab("2026-11-23T00:02:00Z"); // the done was handled
  try {
    l.add("2026-11-23T00:02:00Z", "VERA done S1: merged", "tool_use");
    l.add("2026-11-23T00:02:30Z", "Finished.", "end_turn");
    const w = l.start();
    const r = await within(1500, w.exited);
    if (!r) w.p.kill();
    assert.strictEqual(r, null, `--wait exited: ${r && r.out}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// On 2026-12-10 a hub that thought its wait had gone quiet ran pkill -f "sync.cjs --wait", which also ended the wait of
// another hub on the same machine. A new wait already replaces the old one, so nothing needs a kill. The sync runs with no
// arguments, so that pattern lists only the waits. The rule for the sync itself is in SKILL.md, which every runtime reads.
test("claude-app.md holds the rule against ending a sync.cjs process for the wait, since a pattern reaches every hub", () => {
  const app = fs.readFileSync(path.join(skillDir, "references", "claude-app.md"), "utf8");
  const waking = app.slice(app.indexOf("**Waking the hub.**"), app.indexOf("\n## Hub to worker"));
  assert.match(waking, /The rule against ending a `sync\.cjs` process yourself \(SKILL\.md, "Common mistakes"\) holds for the wait too: never end it, by any means \(`pkill`, `killall`, `kill`, stopping its background task\)\./);
  assert.match(waking, /A pattern such as `sync\.cjs --wait` ends the wait of every hub on this machine, and each spends a turn starting its wait again\./);
  assert.match(waking, /A wait that seems quiet is replaced by starting one again, and `--wait --now` reads the lines without touching the running one\./);
  // One home for the sync's own rule: the stop command and the sync's harm are SKILL.md's, not repeated here.
  assert.doesNotMatch(waking, /sync\.cjs --stop|ends their syncs/);
  // "It exits once" must still follow a sentence about the wait, the rule be its own paragraph right after the wait's, and
  // the next paragraph name the wait rather than say "it".
  assert.match(waking, /start it again without checking\. It exits once a worker has something for you/);
  assert.match(waking, /Its exit starts your next turn\.\n\nThe rule against ending a `sync\.cjs` process yourself/);
  assert.match(waking, /set `lastMsgAt` to the newest time among the lines the wait printed/);
});

// A worker that starts its checks in the background and ends its turn is not stopped: the task's end starts its next turn.
// Seen on 2026-12-10: every such turn woke the hub with a stopped line it then had to read and drop. The shapes below are
// the app's own (toolUseResult fields, a task notification as a prompt or as a queued_command attachment, a TaskStop result).
const bgStart = (l, at, id, kind) => {
  const tid = `toolu_${id}`;
  const shapes = {
    bash: [`Command running in background with ID: ${id}. Output is being written to: /tmp/x/tasks/${id}.output.`, { stdout: "", stderr: "", backgroundTaskId: id }],
    moved: [`Command did not complete within its 120s timeout and was moved to the background (ID: ${id}).`, { stdout: "", backgroundTaskId: id, backgroundOutputPath: `/tmp/x/tasks/${id}.output` }],
    agent: [`Async agent launched successfully. agentId: ${id} (internal ID).`, { isAsync: true, status: "async_launched", agentId: id }],
    workflow: [`Workflow launched in the background. Task ID: ${id}.`, { status: "async_launched", taskId: id, taskType: "local_workflow" }],
    skill: ["Running in the background as @code-review.", { success: true, commandName: "code-review", status: "forked", background: true, agentId: id }]
  };
  const [text, result] = shapes[kind];
  const tool = { agent: "Agent", workflow: "Workflow", skill: "Skill" }[kind] || "Bash";
  fs.appendFileSync(l.file, JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: tid, name: tool, input: { command: "pnpm test", run_in_background: true } }] } }) + "\n");
  fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: at, toolUseResult: result, message: { content: [{ type: "tool_result", tool_use_id: tid, content: text }] } }) + "\n");
};
const notice = id => `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>toolu_${id}</tool-use-id>\n<status>completed</status>\n<summary>done</summary>\n</task-notification>`;
const bgEnd = (l, at, id, how) => {
  if (how === "prompt") return l.note(at, notice(id));
  if (how === "queued") return fs.appendFileSync(l.file, JSON.stringify({ type: "attachment", timestamp: at, attachment: { type: "queued_command", prompt: notice(id) } }) + "\n");
  if (how === "status") return fs.appendFileSync(l.file, JSON.stringify({ type: "attachment", timestamp: at, attachment: { type: "task_status", taskId: id, status: "completed" } }) + "\n");
  if (how === "enqueue") return fs.appendFileSync(l.file, JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: at, content: notice(id) }) + "\n");
  if (how === "remove") return fs.appendFileSync(l.file, JSON.stringify({ type: "queue-operation", operation: "remove", timestamp: at, content: notice(id), reason: "absorbed_mid_turn" }) + "\n");
  if (how === "output") { // the worker waited on it with TaskOutput: the end is in that result alone
    fs.appendFileSync(l.file, JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: `toolu_out_${id}`, name: "TaskOutput", input: { task_id: id, block: true } }] } }) + "\n");
    return fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: at, toolUseResult: { retrieval_status: "success", task: { task_id: id, task_type: "local_bash", status: "completed", output: "ok" } }, message: { content: [{ type: "tool_result", tool_use_id: `toolu_out_${id}`, content: "ok" }] } }) + "\n");
  }
  // how === "stop": the worker ended it with TaskStop, which may bring no notification at all
  fs.appendFileSync(l.file, JSON.stringify({ type: "assistant", timestamp: at, message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: `toolu_stop_${id}`, name: "TaskStop", input: { task_id: id } }] } }) + "\n");
  fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: at, toolUseResult: { message: `Successfully stopped task: ${id}`, task_id: id, task_type: "local_bash" }, message: { content: [{ type: "tool_result", tool_use_id: `toolu_stop_${id}`, content: `Successfully stopped task: ${id}` }] } }) + "\n");
};
const iso = msAgo => new Date(Date.now() - msAgo).toISOString();
// Two of these ends the app writes only into a turn that runs: a queued_command attachment hands the notice to that turn, and
// a task_status attachment comes with a compaction's summary. In the transcripts of one machine none of 1,136 and none of 43
// came after a turn's end. Written after one, as this test did, the end left the worker with no task and no turn, and a wait
// that read before the next line printed the stop of the turn before (#373). So a line that puts the worker in a turn comes first.
const turnOf = {
  queued: (l, at) => l.peer(at, "Go on with the next step."), // the hub's message starts the turn the task ends in
  status: (l, at) => fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: at, isCompactSummary: true, message: { content: "This session is being continued from a previous conversation." } }) + "\n")
};

test("sync.cjs --wait prints no stop while a background task the worker started runs, and one after the turn that follows its end", async () => {
  for (const [kind, how] of [["bash", "prompt"], ["agent", "prompt"], ["moved", "prompt"], ["workflow", "prompt"], ["skill", "prompt"], ["bash", "queued"], ["agent", "status"], ["bash", "stop"], ["bash", "output"]]) {
    const l = waitLab(iso(60000));
    try {
      l.add(iso(30000), "Running the full check in the background.", "tool_use");
      bgStart(l, iso(29000), "bgcheck1", kind);
      l.add(iso(28000), "The full check runs in the background; I go on when it ends.", "end_turn");
      const w = l.start();
      const r1 = await within(800, w.exited);
      if (r1) assert.fail(`${kind}/${how}: --wait exited while the task ran: ${r1.out}`);
      if (turnOf[how]) turnOf[how](l, iso(3000));
      bgEnd(l, iso(2000), "bgcheck1", how);
      // From the task's end on the worker is in a turn, so a wait that reads before that turn's end prints nothing.
      const r2 = await within(300, w.exited);
      if (r2) assert.fail(`${kind}/${how}: --wait exited between the task's end and the end of the turn that follows: ${r2.out}`);
      const ended = iso(1000);
      l.add(ended, "The check passed, but I cannot push.", "end_turn");
      const r = await within(5000, w.exited);
      if (!r) w.p.kill();
      assert.ok(r, `${kind}/${how}: --wait did not exit after the turn that followed the task's end`);
      assert.match(r.out, new RegExp(`^${ended.replace(/[.]/g, "\\.")} stopped S1: The check passed, but I cannot push\\.$`, "m"), `${kind}/${how}`);
    } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
  }
});

test("sync.cjs --wait counts a worker as stopped once its background task has run for an hour with no end", async () => {
  const l = waitLab(iso(3 * 3600000));
  try {
    bgStart(l, iso(2 * 3600000), "bglost1", "bash"); // an app restart ended it: no notification will come
    l.add(iso(2 * 3600000 - 1000), "Waiting for the tests.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, /stopped S1: Waiting for the tests\./);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait reports a worker whose task with no end stopped counting, though the hub handled other lines since its turn ended", async () => {
  const l = waitLab(iso(90 * 60000)); // the hub handled another worker's line half an hour after this turn ended
  try {
    bgStart(l, iso(2 * 3600000), "bglost2", "bash");
    l.add(iso(2 * 3600000 - 1000), "Waiting for the tests.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit: the stop was hidden behind lastMsgAt");
    const line = r.out.split("\n").find(x => / stopped S1: Waiting for the tests\.$/.test(x));
    assert.ok(line, r.out);
    const at = Date.parse(line.split(" ")[0]);
    assert.ok(Math.abs(at - (Date.now() - 3600000)) < 60000, `the line takes the time the task stopped counting: ${line}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// The app writes the notice of a task's end (a queue-operation line) before the prompt that starts the worker's next turn.
// In the transcripts of one machine the two were 12 ms apart at the median and more than a second apart 26 times in 1234.
test("sync.cjs --wait prints no stop between the notice of a task's end and the turn it starts", async () => {
  const l = waitLab(iso(60000));
  try {
    bgStart(l, iso(30000), "bgwake1", "bash");
    l.add(iso(29000), "The check runs in the background.", "end_turn");
    bgEnd(l, iso(1000), "bgwake1", "enqueue"); // the task ended a second ago: the prompt has not been written yet
    const w = l.start();
    const r1 = await within(800, w.exited);
    if (r1) assert.fail(`--wait exited before the turn started: ${r1.out}`);
    bgEnd(l, iso(0), "bgwake1", "prompt");
    const ended = iso(0);
    l.add(ended, "The check failed and I do not know why.", "end_turn");
    const r = await within(5000, w.exited);
    if (!r) w.p.kill();
    assert.ok(r, "--wait did not exit after the turn the notice started");
    assert.match(r.out, new RegExp(`^${ended.replace(/[.]/g, "\\.")} stopped S1: The check failed and I do not know why\\.$`, "m"));
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// A task that ends while the worker is in a turn: the notice is queued, the turn ends (its Stop hooks run), and only then
// the notice starts the next turn. Seen 66 times in the transcripts of one machine, up to 20 s between the two.
test("sync.cjs --wait prints no stop when the turn ends with the notice of a task's end still queued, and one when the notice was taken into the turn", async () => {
  for (const taken of [false, true]) {
    const l = waitLab(iso(60000));
    try {
      l.add(iso(30000), "Running the check in the background while I read the code.", "tool_use");
      bgStart(l, iso(29000), "bgmid1", "bash");
      bgEnd(l, iso(3000), "bgmid1", "enqueue"); // the task ended while the turn ran
      if (taken) bgEnd(l, iso(2000), "bgmid1", "remove"); // the app handed it to the turn that ran
      const ended = iso(1000);
      l.add(ended, taken ? "The check failed and I stop here." : "I read the code.", "end_turn");
      const w = l.start();
      const r = await within(taken ? 5000 : 800, w.exited);
      if (!r) w.p.kill();
      if (taken) {
        assert.ok(r, "--wait did not exit, though the worker had the notice in its turn");
        assert.match(r.out, new RegExp(`^${ended.replace(/[.]/g, "\\.")} stopped S1: The check failed and I stop here\\.$`, "m"));
      } else assert.strictEqual(r, null, `--wait exited while the notice waited to start the next turn: ${r && r.out}`);
    } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
  }
});

test("sync.cjs --wait holds no stop for a notice that was queued long before the turn ended", async () => {
  const l = waitLab(iso(60000));
  try {
    bgStart(l, iso(40 * 60000), "bgold1", "bash");
    bgEnd(l, iso(30 * 60000), "bgold1", "enqueue"); // the app dropped it: no prompt, no attachment, and the worker went on
    const ended = iso(1000);
    l.add(ended, "I cannot push from here.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, new RegExp(`^${ended.replace(/[.]/g, "\\.")} stopped S1: I cannot push from here\\.$`, "m"));
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait reports a worker whose queued notice started no turn, though the hub handled other lines in the minute it waited", async () => {
  const l = waitLab(iso(60000)); // the hub handled another worker's line half a minute after the task ended
  try {
    bgStart(l, iso(30 * 60000), "bgdead1", "bash");
    l.add(iso(29 * 60000), "Waiting for the tests.", "end_turn");
    const queued = Date.now() - 90000;
    bgEnd(l, new Date(queued).toISOString(), "bgdead1", "enqueue"); // the worker's session was gone: the notice started no turn
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit: the stop was hidden behind lastMsgAt");
    const at = new Date(queued + 60000).toISOString();
    assert.match(r.out, new RegExp(`^${at.replace(/[.]/g, "\\.")} stopped S1: Waiting for the tests\\.$`, "m"), "the line takes the time the minute ran out");
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait keeps a task running when a message only quotes its id", async () => {
  const l = waitLab(iso(60000));
  try {
    bgStart(l, iso(30000), "bgquote2", "bash");
    fs.appendFileSync(l.file, JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: iso(29600), content: "is <task-id>bgquote2</task-id> done?" }) + "\n");
    fs.appendFileSync(l.file, JSON.stringify({ type: "attachment", timestamp: iso(29500), attachment: { type: "queued_command", prompt: "is <task-id>bgquote2</task-id> done?" } }) + "\n");
    l.add(iso(29000), "The check runs in the background.", "end_turn");
    const w = l.start();
    const r = await within(1500, w.exited);
    if (!r) w.p.kill();
    assert.strictEqual(r, null, `--wait exited while the task ran: ${r && r.out}`);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

test("sync.cjs --wait counts a worker as stopped when it only quoted a background start in a file it read", async () => {
  const l = waitLab(iso(60000));
  try {
    const quoted = "Command running in background with ID: bquoted1. Async agent launched successfully. agentId: aquoted1";
    fs.appendFileSync(l.file, JSON.stringify({ type: "assistant", timestamp: iso(30000), message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "toolu_read1", name: "Read", input: { file_path: "/tmp/log" } }] } }) + "\n");
    fs.appendFileSync(l.file, JSON.stringify({ type: "user", timestamp: iso(29000), toolUseResult: { type: "text", file: { content: quoted } }, message: { content: [{ type: "tool_result", tool_use_id: "toolu_read1", content: quoted }] } }) + "\n");
    l.add(iso(28000), "I read the log and stop here.", "end_turn");
    const r = await within(5000, l.start().exited);
    assert.ok(r, "--wait did not exit");
    assert.match(r.out, /stopped S1: I read the log and stop here\./);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
});

// What a worker's transcript holds, read exactly, on both channels. The shapes below are Claude Code's own, taken on 2026-12-29
// with 2.1.358 from sessions started for it: the lines of one assistant message share its id, each has the time its block ended,
// and all are written together once the message is over; the result of a quick call can stand between them. A message from another
// session that arrives while a turn runs is a queued_command attachment with the origin of a peer. A call-started line says that a
// call which changes something begins to run, after its prompt if it had one, and can stand before the line of the call itself.
for (const [channel, folder] of [["Stable", "skills"], ["Canary", "canary/skills"]]) {
  const SYNC = path.join(root, folder, "hub", "templates", "sync.cjs");
  // A hub with two workers. handled(at) is the hub setting lastMsgAt; live() is one cycle of the sync.
  const lab = lastMsgAt => {
    const two = { workers: ["s1", "s2"].map(s => ({ item: s.toUpperCase(), path: `/w/app/.claude/worktrees/${s}` })), lanes: [{ items: [{ id: "S1", status: "active" }, { id: "S2", status: "active" }] }] };
    const l = waitLab(lastMsgAt, two), other = path.join(l.dir, "projects", "-w-app--claude-worktrees-s2");
    fs.copyFileSync(SYNC, path.join(l.hub, "sync.cjs"));
    fs.mkdirSync(other);
    const write = (file, lines) => fs.appendFileSync(file, lines.map(o => typeof o === "string" ? o : JSON.stringify(o)).join("\n") + "\n");
    return {
      ...l, s1: (...lines) => write(l.file, lines), s2: (...lines) => write(path.join(other, "t.jsonl"), lines),
      handled: at => fs.writeFileSync(path.join(l.hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ runtime: "claude-app", ...two, lastMsgAt: at })};`),
      live: () => {
        execFileSync(process.execPath, [path.join(l.hub, "sync.cjs"), "--once"], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(l.dir, "projects") }, encoding: "utf8" });
        return new Function("window", `${read(path.join(l.hub, "live.js"))}; return window.HUB_LIVE;`)({});
      }
    };
  };
  const inLab = (lastMsgAt, fn) => () => { const l = lab(lastMsgAt); try { fn(l); } finally { fs.rmSync(l.dir, { recursive: true, force: true }); } };
  const part = (at, id, b, stop = "tool_use") => ({ type: "assistant", timestamp: at, message: { id, stop_reason: stop, content: [b] } });
  const queued = (at, a) => ({ type: "attachment", timestamp: at, attachment: { type: "queued_command", timestamp: at, ...a } });
  const started = (at, id, command) => ({ type: "call-started", timestamp: at, toolUseId: id, name: "Bash", input: { command } });
  const bash = (id, command) => ({ type: "tool_use", id, name: "Bash", input: { command } });

  test(`${channel}: sync.cjs --wait prints a message's first line whole, and one over 4,000 characters with the mark of a cut body`, inLab("2026-11-23T00:00:00Z", l => {
    const mark = "… (cut here: read the rest with list_events)", stop = n => "STOP LIST: ".padEnd(n - 1, "psql -c x; ") + "Z";
    for (const [i, n] of [200, 201, 1200, 4000, 4001].entries()) l.add(`2026-11-23T00:0${i + 1}:00Z`, `VERA ask S1: ${stop(n)}\nWhy the item needs it.`, "tool_use"), l.peer(`2026-11-23T00:0${i + 1}:30Z`, "Go on.");
    const said = waitNow(l).stdout.split("\n").filter(x => !x.startsWith("    ")).map(x => x.replace(/^\S+ VERA ask S1: /, ""));
    assert.deepStrictEqual(said, [stop(200), stop(201), stop(1200), stop(4000), `${stop(4001).slice(0, 4000)} ${mark}`, ""]);
  }));

  test(`${channel}: sync.cjs --wait prints a second request of a turn that the hub's answer or the developer's words reached as an attachment`, () => {
    const answer = { prompt: "<cross-session-message from=\"local_hub\">\nGo with (a).\n</cross-session-message>", commandMode: "prompt", isMeta: true, origin: { kind: "peer", from: "local_hub", body: "Go with (a)." } };
    const ended = { prompt: notice("bg1"), commandMode: "task-notification", origin: { kind: "task-notification" } };
    for (const [what, a, lines] of [
      ["the hub's answer", answer, "2026-11-23T00:05:00Z VERA question S1: And the colour?\n"],
      ["the developer's words", { prompt: "Take (a).", commandMode: "prompt" }, "2026-11-23T00:05:00Z VERA question S1: And the colour?\n"],
      ["the end of a task, which answers nothing", ended, ""]
    ]) inLab("2026-11-23T00:02:00Z", l => {
      l.add("2026-11-23T00:02:00Z", "VERA question S1: Which label?", "end_turn"); // handled
      l.note("2026-11-23T00:03:00Z", notice("bg0")); // a command of its own ended and woke it before the answer came
      l.s1(blockOf("2026-11-23T00:03:10Z", bash("a", "node --test")), queued("2026-11-23T00:03:20Z", a), resultOf("2026-11-23T00:04:00Z", "a"));
      l.add("2026-11-23T00:05:00Z", "VERA question S1: And the colour?", "end_turn");
      assert.strictEqual(waitNow(l).stdout, lines, what);
    })();
  });

  test(`${channel}: a done with another outcome, after a background check ended, reaches the hub, and one with the same outcome is the first one written again`, () => {
    for (const [handled, second, lines] of [
      ["2026-11-23T00:02:00Z", "outcome=failed: the suite is red\n3 tests fail", ["2026-11-23T00:05:00Z VERA done S1 outcome=failed: the suite is red", "    3 tests fail"]],
      ["2026-11-23T00:01:00Z", "outcome=failed: the suite is red\n3 tests fail", ["2026-11-23T00:02:00Z VERA done S1 outcome=succeeded: PR 7 is ready", "2026-11-23T00:05:00Z VERA done S1 outcome=failed: the suite is red", "    3 tests fail"]],
      ["2026-11-23T00:02:00Z", "outcome=succeeded: PR 7 is ready, checks too", []],
      ["2026-11-23T00:02:00Z", ": PR 7 is ready", []] // the outcome left out: written again
    ]) inLab(handled, l => {
      l.add("2026-11-23T00:02:00Z", "VERA done S1 outcome=succeeded: PR 7 is ready", "end_turn");
      l.note("2026-11-23T00:04:00Z", notice("bg0"));
      l.add("2026-11-23T00:05:00Z", `VERA done S1 ${second}`.replace(" :", ":"), "end_turn");
      assert.deepStrictEqual(waitNow(l).stdout.split("\n").filter(Boolean), lines, `${handled} ${second}`);
    })();
  });

  test(`${channel}: a worker that waits for its answer and reports a status in between has not stopped, until the hub writes to it`, () => {
    const into = a => l => l.s1(queued("2026-11-23T00:03:00Z", a)); // while a turn runs, words come as an attachment
    for (const [what, answer, stopped] of [["no answer", null, false], ["the hub's message", l => l.peer("2026-11-23T00:03:00Z", "Ten."), true],
      ["the hub's message into a turn", into({ prompt: "Ten.", commandMode: "prompt", isMeta: true, origin: { kind: "peer" } }), true], ["the developer's words into a turn", into({ prompt: "Ten.", commandMode: "prompt" }), true]
    ]) inLab("2026-11-23T00:05:00Z", l => {
      l.add("2026-11-23T00:02:00Z", "VERA question S1: Which limit?", "end_turn");
      if (answer) answer(l);
      l.note("2026-11-23T00:04:00Z", notice("bg0"));
      l.add("2026-11-23T00:05:00Z", "VERA status S1 phase=ci-green: checks pass");
      l.add("2026-11-23T00:06:00Z", "Nothing more to do now.", "end_turn");
      assert.strictEqual(/ stopped S1: /.test(waitNow(l).stdout), stopped, what);
    })();
  });

  test(`${channel}: a worker that reported done, then works on what its background check showed, and ends without a message has stopped`, inLab("2026-11-23T00:05:00Z", l => {
    l.add("2026-11-23T00:02:00Z", "VERA done S1 outcome=succeeded: PR 7 is ready", "end_turn");
    l.note("2026-11-23T00:04:00Z", notice("bg0"));
    l.add("2026-11-23T00:05:00Z", "VERA status S1 phase=red: the suite is red, I am fixing it");
    l.add("2026-11-23T00:07:00Z", "I could not finish.", "end_turn");
    assert.match(waitNow(l).stdout, /^2026-11-23T00:07:00\.000Z stopped S1: I could not finish\.$/m);
  }));

  test(`${channel}: a done in one message, as a text and in the echo call, with two outcomes is no copy: the hub gets both`, inLab("2026-11-23T00:01:00Z", l => {
    l.s1(part("2026-11-23T00:02:00Z", "m1", { type: "text", text: "VERA done S1 outcome=succeeded: PR 7 is ready" }), part("2026-11-23T00:02:01Z", "m1", bash("a", "echo 'VERA done S1 outcome=failed: the suite is red'")), resultOf("2026-11-23T00:02:02Z", "a"));
    assert.deepStrictEqual(waitNow(l).stdout.split("\n").filter(x => x && !x.startsWith("  ")).map(x => x.replace(/^\S+ /, "")), ["VERA done S1 outcome=succeeded: PR 7 is ready", "VERA done S1 outcome=failed: the suite is red"]);
  }));

  test(`${channel}: sync.cjs --wait prints a status once that was written after the hub handled a newer message of another worker`, () => {
    const file = { type: "tool_use", id: "w", name: "Write", input: { file_path: "night.js", content: "long" } }, status = "VERA status S1 phase=red: red";
    for (const said of [
      [part("2026-11-23T00:01:00Z", "m1", { type: "text", text: status })],
      [part("2026-11-23T00:01:00Z", "m1", echoOf("e", status)), resultOf("2026-11-23T00:01:01Z", "e", status)] // the call ran while the model still wrote the file
    ]) inLab("2026-11-23T00:00:00Z", l => {
      l.s2(part("2026-11-23T00:01:10Z", "n1", { type: "text", text: "VERA ask S2: ready for review: w1." }, "end_turn"));
      assert.strictEqual(waitNow(l).stdout, "2026-11-23T00:01:10Z VERA ask S2: ready for review: w1.\n");
      l.handled("2026-11-23T00:01:10Z");
      l.s1(...said, part("2026-11-23T00:01:26Z", "m1", file)); // the whole message, once the file's text is over
      assert.strictEqual(waitNow(l).stdout, `2026-11-23T00:01:26Z ${status}\n`);
      const hub = l.live().hub;
      assert.deepStrictEqual([hub.count, hub.items.S1.phase], [1, "red"]);
      l.handled("2026-11-23T00:01:26Z");
      l.s1(resultOf("2026-11-23T00:01:27Z", "w"), part("2026-11-23T00:02:00Z", "m2", bash("t", "node --test")));
      assert.strictEqual(waitNow(l).stdout, "", "the next message moves no time");
    })();
  });

  // A worker on the earlier rule 0 sends its status with SendMessage: it counts once the call's result is read, which is after its
  // message's last line or, for a quick call, between two of its lines.
  test(`${channel}: sync.cjs --wait prints a status once that a SendMessage call carried, though the hub handled a newer message of another worker`, () => {
    const file = { type: "tool_use", id: "w", name: "Write", input: { file_path: "night.js", content: "long" } }, status = "VERA status S1 phase=red: red";
    const call = stop => part("2026-11-23T00:01:00Z", "m1", { type: "tool_use", id: "e", name: "SendMessage", input: { to: "local_hub", message: status } }, stop);
    const wrote = stop => part("2026-11-23T00:01:26Z", "m1", file, stop), sent = at => resultOf(at, "e", "sent");
    for (const [what, at, lines] of [
      ["the result after the message", "2026-11-23T00:01:27Z", [call(), wrote(), sent("2026-11-23T00:01:27Z")]],
      ["the result between two lines of the message", "2026-11-23T00:01:26Z", [call(), sent("2026-11-23T00:01:01Z"), wrote()]],
      ["a call that waited at a prompt", "2026-11-23T00:03:00Z", [call(), sent("2026-11-23T00:03:00Z")]]
    ]) inLab("2026-11-23T00:01:10Z", l => { // the hub handled a line of S2
      l.s1(...lines);
      assert.strictEqual(waitNow(l).stdout, `${at} ${status}\n`, what);
      l.handled(at);
      l.s1(resultOf("2026-11-23T00:03:01Z", "w"), part("2026-11-23T00:04:00Z", "m2", bash("t", "node --test")));
      assert.strictEqual(waitNow(l).stdout, "", `${what}: the next message moves no time`);
    })();
    // Lines written while the message still ran: the hub handled the status at its result, and a later line does not bring it back.
    inLab("2026-11-23T00:00:00Z", l => {
      l.s1(call(null), sent("2026-11-23T00:01:01Z"));
      assert.strictEqual(waitNow(l).stdout, `2026-11-23T00:01:01Z ${status}\n`);
      l.handled("2026-11-23T00:01:01Z");
      l.s1(wrote(null));
      assert.strictEqual(waitNow(l).stdout, "");
    })();
  });

  // The computer's clock can be set back while the call runs: its result then has an earlier time than the call.
  test(`${channel}: sync.cjs --wait prints a status that a SendMessage call carried though the clock was set back before its result`, inLab("2026-11-23T00:00:58Z", l => {
    const status = "VERA status S1 phase=red: red", call = { type: "tool_use", id: "e", name: "SendMessage", input: { to: "local_hub", message: status } };
    l.s1(part("2026-11-23T00:01:00Z", "m1", call), resultOf("2026-11-23T00:00:55Z", "e", "sent"));
    assert.strictEqual(waitNow(l).stdout, `2026-11-23T00:01:00Z ${status}\n`);
    l.handled("2026-11-23T00:01:00Z");
    assert.strictEqual(waitNow(l).stdout, "");
  }));

  // A line with no stop_reason was written before its message was over: the hub may have handled it already, at its own time.
  test(`${channel}: sync.cjs --wait prints a status once whose line was written while its message still ran`, inLab("2026-11-23T00:00:00Z", l => {
    l.s1(part("2026-11-23T00:01:00Z", "m1", { type: "text", text: "VERA status S1 phase=red: red" }, null));
    assert.strictEqual(waitNow(l).stdout, "2026-11-23T00:01:00Z VERA status S1 phase=red: red\n");
    l.handled("2026-11-23T00:01:00Z");
    l.s1(part("2026-11-23T00:01:26Z", "m1", bash("a", "node --test"), null));
    assert.strictEqual(waitNow(l).stdout, "");
  }));

  // The text can be the model's summary of the call. One the hub handled before the call's line came must not be all it hears.
  test(`${channel}: sync.cjs --wait prints the call's words of a status its message also holds as a text, though the hub handled the text before the call's line came`, () => {
    const short = "VERA status S1 phase=green: green\nSUMMARY: Night hours work.", full = "VERA status S1 phase=green: green\nSUMMARY: The function that decides night hours is written";
    const text = words => part("2026-11-23T00:01:00Z", "m1", { type: "text", text: words }, null), call = stop => part("2026-11-23T00:01:05Z", "m1", echoOf("e", full), stop);
    const line = words => `2026-11-23T00:01:05Z ${words.replace("\n", "\n    ")}\n`;
    for (const [what, words, lines] of [["other words", short, line(full)], ["the same words", full, ""]]) inLab("2026-11-23T00:01:00Z", l => { // the hub handled the text
      l.s1(text(words), call(null));
      assert.strictEqual(waitNow(l).stdout, lines, `a text written while its message still ran: ${what}`);
    })();
    inLab("2026-11-23T00:01:07Z", l => { // a line of another worker was handled at 01:07
      l.s1(part("2026-11-23T00:01:10Z", "m1", { type: "text", text: short }, null), call(null));
      assert.strictEqual(waitNow(l).stdout, line(full).replace("01:05Z", "01:10Z"), "the clock was set back before the call: the time never goes back");
    })();
    inLab("2026-11-23T00:01:10Z", l => { // a line of another worker was handled at 01:10
      l.s1(text(short), call(), part("2026-11-23T00:01:30Z", "m1", bash("a", "ls")));
      assert.strictEqual(waitNow(l).stdout, line(full).replace("01:05Z", "01:30Z"), "a call whose line was written once its message was over has the time of the message's last line");
    })();
  });

  // A join may cost a repeat, never a report: it needs the same words or a single text, and never goes over a call's result.
  test(`${channel}: sync.cjs --wait prints every report of one message that is no copy of its echo call`, () => {
    const say = (at, words, stop) => part(`2026-11-23T00:01:${at}Z`, "m1", { type: "text", text: `VERA status S1 phase=red: ${words}` }, stop);
    const echo = (at, id, words) => part(`2026-11-23T00:01:${at}Z`, "m1", echoOf(id, `VERA status S1 phase=red: ${words}`)), result = (at, id) => resultOf(`2026-11-23T00:01:${at}Z`, id);
    for (const [what, after, lines, said] of [
      ["a text after the call's result", "00:00", [echo("00", "e", "one"), result("02", "e"), say("10", "two")], ["10 one", "10 two"]],
      ["the same, with the call handled", "01:00", [echo("00", "e", "one"), result("02", "e"), say("10", "two")], ["10 one", "10 two"]],
      ["a result between two texts", "00:00", [say("00", "A"), part("2026-11-23T00:01:01Z", "m1", bash("a", "ls")), result("02", "a"), say("03", "B"), echo("05", "e", "B in full")], ["05 A", "05 B in full"]],
      ["two texts, and the second in full", "00:00", [say("00", "A"), say("03", "B"), echo("05", "e", "B in full")], ["05 A", "05 B", "05 B in full"]],
      ["two texts, and the first in full", "00:00", [say("00", "A"), say("03", "B"), echo("05", "e", "A in full")], ["05 A", "05 B", "05 A in full"]],
      ["two texts, and the first again", "00:00", [say("00", "A"), say("03", "B"), echo("05", "e", "A")], ["05 A", "05 B"]],
      ["two texts and another report", "00:00", [say("00", "A"), say("03", "B"), echo("05", "e", "C")], ["05 A", "05 B", "05 C"]],
      ["the same, and one more text", "00:00", [say("00", "A"), say("03", "B"), echo("05", "e", "C"), say("07", "D")], ["07 A", "07 B", "07 C", "07 D"]]
    ]) inLab(`2026-11-23T00:${after}Z`, l => {
      l.s1(...lines);
      assert.deepStrictEqual(waitNow(l).stdout.trim().split("\n"), said.map(x => `2026-11-23T00:01:${x.slice(0, 2)}Z VERA status S1 phase=red: ${x.slice(3)}`), what);
    })();
  });

  // Only a text can be a summary of the echo call: what a SendMessage call carried is a report of its own.
  test(`${channel}: sync.cjs --wait prints a report sent with SendMessage and another one that the same message holds in an echo call`, () => {
    const one = "VERA status S1 phase=red: the first report", two = "VERA status S1 phase=red: the second report", sent = { type: "tool_use", id: "s", name: "SendMessage", input: { to: "local_hub", message: one } };
    for (const [what, after, echoAt, lines] of [
      ["in order", "2026-11-23T00:00:00Z", "2026-11-23T00:01:15Z", `2026-11-23T00:01:15Z ${one}\n2026-11-23T00:01:15Z ${two}\n`],
      ["the clock was set back before the echo", "2026-11-23T00:01:07Z", "2026-11-23T00:01:05Z", `2026-11-23T00:01:10Z ${one}\n`]
    ]) inLab(after, l => {
      l.s1(part("2026-11-23T00:01:09Z", "m1", sent), resultOf("2026-11-23T00:01:10Z", "s", "sent"), part(echoAt, "m1", echoOf("e", two)));
      assert.strictEqual(waitNow(l).stdout, lines, what);
    })();
  });

  // The hub cannot be told what a report it cannot read says, but its loss must not be silent: sync.log gets what this writes to stderr.
  test(`${channel}: sync.cjs says in its log which report of a worker it could not read, once, and nothing of one it read`, inLab("2026-11-23T00:00:00Z", l => {
    const text = t => ({ type: "text", text: t }), at = n => `2026-11-23T00:0${n}:00Z`;
    const once = () => spawnSync(process.execPath, [path.join(l.hub, "sync.cjs"), "--once"], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(l.dir, "projects") }, encoding: "utf8", timeout: 20000 }).stderr;
    l.s1(part(at(1), "m1", echoOf("a", "VERA status S1 phase=purple: no such phase, and no SUMMARY")), part(at(2), "m2", text("I read what a VERA status line is.")),
      part(at(2), "m8", text("Vera done with the first part, now the rest")), part(at(2), "m9", text("VERA status lines are parsed in sync.cjs")),
      part(at(2), "m3", bash("b", "grep -n 'VERA status S1 red' notes.md")));
    assert.strictEqual(waitNow(l).stdout, `${at(1)} VERA status S1 phase=purple: no such phase, and no SUMMARY\n`);
    assert.strictEqual(once(), "", "the hub gets the first, and the others are no reports");
    l.s1(part(at(3), "m4", echoOf("c", "VERA status S1 phase=red the test fails\nSUMMARY: It fails")), part(at(4), "m5", bash("d", 'echo "VERA status S1 phase=red: red"')),
      part(at(5), "m6", text("Done so far:\nVERA status lines follow:\n**VERA status S1 phase=green: green**")), part(at(6), "m7", echoOf("e", "VERA status s1 phase=green: green")), part(at(6), "m10", text("Vera status S1 phase=red: red")));
    const lost = [[3, "echo 'VERA status S1 phase=red the test fails"], [4, 'echo "VERA status S1 phase=red: red"'], [5, "**VERA status S1 phase=green: green**"], [6, "Vera status S1 phase=red: red"], [6, "VERA status s1: green"]];
    const wait = waitNow(l);
    assert.deepStrictEqual([wait.stdout.split("\n").length, wait.stderr], [2, ""], "the wait prints none of them, and its own output holds no log");
    assert.deepStrictEqual(once().trim().split("\n").map(x => x.replace(/^\S+ /, "")), lost.map(([n, said]) => `transcript S1: the report of ${at(n)} did not reach the hub, not in the form of rule 0 or for another item: ${said}`));
    const loop = `const { syncAppWorkers } = require(${JSON.stringify(path.join(l.hub, "sync.cjs"))}), S = { workers: [{ item: "S1", path: "/w/app/.claude/worktrees/s1" }] };
      console.log([1, 2].map(() => syncAppWorkers(S, []).lost.length).join());`;
    assert.strictEqual(execFileSync(process.execPath, ["-e", loop], { env: { ...process.env, VERA_TRANSCRIPTS: path.join(l.dir, "projects") }, encoding: "utf8" }), "5,0\n", "a loop's next cycle says none of them again");
    l.s1(...Array.from({ length: 8 }, (_, i) => part(at(7), `n${i}`, text("VERA status S1 red"))));
    assert.match(once(), /^(?:.*\n){5}\S+ transcript S1: and 8 more\n$/, "a worker gets five lines and a count in one cycle");
  }));

  // The app writes a line about a tenth of a second after its time, so another worker's older line can still be on its way.
  test(`${channel}: sync.cjs --wait holds a line for two seconds, so that no older line of another worker comes after it`, () => {
    const { waitLines, parseVera } = require(SYNC), S = { lastMsgAt: "2026-11-23T00:00:00Z", lanes: [{ items: [{ id: "S1" }, { id: "S2" }] }] };
    const at = "2026-11-23T00:01:00.000Z", t = Date.parse(at), vera = [parseVera("VERA status S1 phase=red: red", at)], workers = { S2: { state: "idle", endedAt: at, say: "Stuck." } };
    assert.deepStrictEqual(waitLines(S, workers, vera, t + 1999), []);
    assert.deepStrictEqual(waitLines(S, workers, vera, t + 2000), [`${at} VERA status S1 phase=red: red`, `${at} stopped S2: Stuck.`]);
    assert.strictEqual(waitLines(S, workers, vera, t - 60000).length, 2, "a clock that was set back holds nothing");
  });

  test(`${channel}: live.js shows a wait for a call open over five minutes only while no line says that it runs`, () => {
    const min = 60000, call = (ago, id, command) => part(iso(ago), "m1", bash(id, command));
    for (const [what, lines, wait, tool] of [
      ["no line", [call(6 * min, "a", "git push")], true, "Bash: git push"],
      ["its line", [call(6 * min, "a", "node --test"), started(iso(6 * min), "a", "node --test")], false, "Bash: node --test"],
      ["its line first", [started(iso(6 * min), "a", "node --test"), call(6 * min, "a", "node --test")], false, "Bash: node --test"],
      ["another call's line, over", [started(iso(9 * min), "z", "node --test"), call(9 * min, "z", "node --test"), resultOf(iso(8 * min), "z"), call(6 * min, "a", "git push")], true, "Bash: git push"],
      ["a call behind the one that runs", [started(iso(6 * min), "a", "node --test"), call(6 * min, "a", "node --test"), call(6 * min - 1, "b", "git push")], false, "Bash: node --test"],
      ["a call whose turn came a minute ago", [started(iso(6 * min), "a", "node --test"), call(6 * min, "a", "node --test"), call(6 * min - 1, "b", "git push"), resultOf(iso(min), "a")], false, "Bash: git push"]
    ]) inLab("", l => {
      l.s1(...lines);
      const w = l.live().workers.S1;
      assert.deepStrictEqual([!!w.wait, w.tool, w.state], [wait, tool, "working"], what);
    })();
  });

  // Made-up lines: that Claude Code leaves a started call without a result, when its session ended during the command, was not seen.
  test(`${channel}: live.js shows a later turn's wait and stop though a call of an earlier turn started and never got a result`, () => {
    const min = 60000, call = (ago, id, command) => part(iso(ago), `m-${id}`, bash(id, command));
    const lost = [call(30 * min, "a", "node --test"), started(iso(30 * min), "a", "node --test")], push = call(10 * min, "b", "git push");
    const line = (content, more = {}) => ({ type: "user", timestamp: iso(11 * min), ...more, message: { content } });
    const prompt = line("Go on."), peer = line("Go on.", { isMeta: true, origin: { kind: "peer" } }), woke = line(notice("bg0"), { origin: { kind: "task-notification" } });
    for (const [what, lines, wait, tool, state] of [
      ["the developer's prompt", [prompt, push], true, "Bash: git push", "working"],
      ["the hub's message", [peer, push], true, "Bash: git push", "working"],
      ["the notice of a task's end", [woke, push], true, "Bash: git push", "working"],
      ["a new turn with no call yet", [prompt], false, null, "working"],
      ["a new turn that ended", [prompt, part(iso(10 * min), "m-c", { type: "text", text: "Stuck." }, "end_turn")], false, null, "idle"],
      ["a message into the turn that runs the call", [queued(iso(11 * min), { prompt: "Go on.", commandMode: "prompt" })], false, "Bash: node --test", "working"],
      ["a local command while the call runs", [line("<command-name>/cost</command-name>")], false, "Bash: node --test", "working"]
    ]) inLab(iso(60 * min), l => {
      bgStart(l, iso(31 * min), "bgone", "bash");
      l.s1(...lost, ...lines);
      const w = l.live().workers.S1;
      assert.deepStrictEqual([!!w.wait, w.tool, w.state, w.background], [wait, tool, state, 1], what);
      bgEnd(l, iso(10 * min), "bgone", "enqueue");
      assert.strictEqual(/ stopped S1: Stuck\./.test(waitNow(l).stdout), state === "idle", what);
    })();
  });

  // The interrupt's text is the one sync.cjs reads. The two lines of a resume are as public reports of Claude Code show them
  // (anthropics/claude-code#65969 and #60802). That either follows a call without a result is made up, as above.
  test(`${channel}: live.js and --wait show a worker as stopped after an interrupt or a resume, though a call before it never got a result`, () => {
    const min = 60000, user = (text, more = {}) => ({ type: "user", timestamp: iso(11 * min), ...more, message: { content: [{ type: "text", text }] } });
    const call = part(iso(30 * min), "m-a", bash("a", "node --test")), runs = started(iso(30 * min), "a", "node --test");
    const push = part(iso(10 * min), "m-b", bash("b", "git push")), resumed = user("Continue from where you left off.", { isMeta: true });
    const noReply = part(iso(11 * min), "m-r", { type: "text", text: "No response requested." }, "stop_sequence");
    for (const [what, lines, wait, tool, state] of [
      ["an interrupt of the call that runs", [call, runs, user("[Request interrupted by user for tool use]")], false, null, "idle"],
      ["an interrupt of a call at its prompt", [call, user("[Request interrupted by user for tool use]")], false, null, "idle"],
      ["an interrupt of the turn", [call, runs, user("[Request interrupted by user]")], false, null, "idle"],
      ["a resume", [call, runs, resumed, noReply], false, null, "idle"],
      ["a resume that goes on", [call, runs, resumed, push], true, "Bash: git push", "working"],
      ["a skill's text while the call runs", [call, runs, user("Base directory for this skill: skills/x", { isMeta: true })], false, "Bash: node --test", "working"]
    ]) inLab(iso(60 * min), l => {
      l.s1(...lines);
      const w = l.live().workers.S1;
      assert.deepStrictEqual([!!w.wait, w.tool, w.state], [wait, tool, state], what);
      assert.strictEqual(/ stopped S1: /.test(waitNow(l).stdout), state === "idle", what);
    })();
  });
}

test("live.js counts the worker's running background tasks, and the dashboard does not call such a worker stopped", () => {
  const sync = require(path.join(skillDir, "templates", "sync.cjs"));
  const l = waitLab(iso(60000));
  try {
    bgStart(l, iso(30000), "bgone", "bash");
    bgStart(l, iso(29000), "bgtwo", "agent");
    bgStart(l, iso(2 * 3600000), "bgold", "bash"); // started two hours ago with no end: no longer counted
    bgEnd(l, iso(20000), "bgone", "queued");
    l.add(iso(10000), "Waiting on the agent.", "end_turn");
    const c = sync.readTranscript(l.file);
    assert.deepStrictEqual([...c.bg.keys()].sort(), ["bgold", "bgtwo"]);
    const S = { runtime: "claude-app", workers: [{ item: "S1", path: "/w/app/.claude/worktrees/s1" }], lanes: [{ items: [{ id: "S1", status: "active" }] }] };
    const prev = process.env.VERA_TRANSCRIPTS;
    process.env.VERA_TRANSCRIPTS = path.join(l.dir, "projects");
    const fresh = (delete require.cache[require.resolve(path.join(skillDir, "templates", "sync.cjs"))], require(path.join(skillDir, "templates", "sync.cjs")));
    if (prev === undefined) delete process.env.VERA_TRANSCRIPTS; else process.env.VERA_TRANSCRIPTS = prev;
    assert.strictEqual(fresh.syncAppWorkers(S, []).workers.S1.background, 1);
  } finally { fs.rmSync(l.dir, { recursive: true, force: true }); }
  const html = fs.readFileSync(path.join(skillDir, "templates", "dashboard.html"), "utf8");
  assert.match(html, /if \(w\.state !== "working" && !w\.background && itemStatus === "active" && m >= STOPPED_MIN\)/);
});

test("claude-app.md says a stop waits for the worker's background work and the app's 'waiting on the user' is no prompt", () => {
  const app = fs.readFileSync(path.join(skillDir, "references", "claude-app.md"), "utf8");
  assert.match(app, /while no background command, agent, or workflow it started still runs \(one with no end after an hour counts as gone\)/);
  const esc = app.slice(app.indexOf("## Escalations"), app.indexOf("\n## Sidebar"));
  assert.match(esc, /that a worker "reported that it was waiting on the user" is the app's guess from how its turn ended, not a prompt/);
  assert.match(esc, /Never tell the developer to open a worker's session or allow something there from such a note/);
  assert.match(esc, /only a worker whose `state` in `mcp__ccd_session_mgmt__list_sessions` is `needs_input` has a prompt waiting for the developer; when the row has no `state`, read the worker with `list_events`/);
  assert.match(esc, /idle for five minutes, with no background task of its own running, on an active item/);
});

test("claude-app.md never starts a second session for an item whose session failed to start, since the app restarts that one", () => {
  const doc = read(path.join(skillDir, "references", "claude-app.md"));
  const start = doc.match(/\n## Starting a worker\n([\s\S]*?)(?=\n## )/);
  assert.ok(start, "claude-app.md has no '## Starting a worker' section");
  const failed = start[1].match(/\*\*A session that failed to start\.\*\*([^\n]*)\n\n(While that session waits[^\n]*)\n\n(Send that session nothing[^\n]*)\n\n(In every later turn[^\n]*)\n\n(A \*\*Done\*\* on that `needs` row[^\n]*)\n\n(Then start the items still waiting[^\n]*)\n\n(A session that `get_session` shows archived[^\n]*)\n\n(Once it is archived or gone[^\n]*)/);
  assert.ok(failed, "'Starting a worker' has no eight paragraphs for a session that failed to start");
  const [, first, waiting, silent, recovery, pressed, after, gone, again] = failed;
  assert.match(first, /`get_session` on that id shows `state: failed` and no worktree path/);
  assert.match(first, /Write the item's `workers` row as usual, with `session`, `branch`, `tone: "active"`, `state: "Waiting for repository trust"`, and no `path`, set the item's `waiting` to "Repository trust", and do not call `start_session` again for this item or for any other while that session has not run/);
  assert.match(first, /the app starts that same session with its original task/);
  // Neither run on 2026-12-21 got the app's note, so the hub goes by get_session.
  assert.match(first, /The app may add a note that the session never received its task, or say nothing \(both seen\): go by `get_session`, not by the note\./);
  assert.match(first, /Give each item you have not started `ext` "Starts once <id>'s session runs"\./);
  assert.match(waiting, /set the item's `ext` to "Waiting for you to trust the repository" and add one entry to `needs` \(`text`: "Trust the repository so <id> can start", `how`: "Press Trust repository in the <its title> session"\)/);
  assert.match(waiting, /with a link to that session \(`\[<its title>\]\(#<its session id>\)`\)/);
  // The worker may end its first turn on an ask before the hub looks, so the hub must not wait for `working`.
  // The app showed `failed` for about half a minute after the button was pressed.
  assert.match(recovery, /^In every later turn, read `get_session` on that session first\./);
  assert.match(recovery, /Right after a sign that it may run, the developer saying they pressed the button or the app's note about that session, it can still show `failed` for half a minute \(measured on 2026-12-21\): read it once more after `sleep 30`, and when it still shows `failed`, end the turn with the item waiting and start nothing\./);
  assert.match(recovery, /Once its state is anything but `failed` and it has a worktree path/);
  assert.match(waiting, /When the app's note gives a reason other than trust, write that reason in place of the trust wording \(the row's `state`, the item's `waiting` and `ext`, the entry, your answer\), and ask the developer what to do\./);
  // The dashboard hides a stopped worker while the item is `waiting`, so recovery must clear it.
  assert.match(recovery, /write `path` into the row and set its `state` to "Working", clear the item's `waiting` and `ext`, remove the `needs` entry, run `allow\.cjs` as above, and read the worker with `list_events`, handling each VERA message it wrote at or before `lastMsgAt`: `sync\.cjs` did not read it while its row had no path, so such a message would never print\. A later one the wait prints from now on: handle it from that line only, so no message is answered twice\./);
  assert.match(recovery, /Run no `allow\.cjs` before the row has a path\./);
  // A message to a session that never ran was not measured, and its spec and allow list reach it without one.
  assert.match(silent, /^Send that session nothing while its row has no `path`: what the app does with a message to a session that never ran was not measured, and it needs none\./);
  assert.match(silent, /When the level or the protocol changes meanwhile .*, change its `specs\/<id>\.md` as for every live worker: it reads that file when it starts\. Its allow list is written once it has a worktree path, as the next paragraph says, at the level `state\.js` holds then\. When the level or the protocol changed while it waited, send it that change once at that step: it may have read the file before the change\.$/);
  // The page gives a `needs` row a Done button, and its answer removes the row (walkthrough.md): here the session decides.
  assert.match(pressed, /^A \*\*Done\*\* on that `needs` row from the page \(\[walkthrough\.md\]\(walkthrough\.md\), "Answers from the pages"\) is such a sign and no more: `get_session` says whether the session runs, not the press\. When it still shows `failed` after the second read, mark the answer and keep the row, in place of removing it as that file's table says, and tell the developer that the session has not started\.$/);
  // The held items' to-do is a row in `needs`, as "Which turns can start a worker" writes it: the page shows `ask` as a
  // to-do only while the list has no other ticket, and statecheck.cjs warns about one written there alone.
  assert.match(after, /^Then start the items still waiting, if this turn is one the developer started\. In any other turn, .*do what "Which turns can start a worker" says of a freed slot: `ext` "Starts at your next message" on each, and one row in `needs` with `chat: true`\.$/);
  assert.doesNotMatch(start[1], /to-do (to|in) `ask`/);
  assert.match(gone, /^A session that `get_session` shows archived or cannot find will not start\. Start a new session for the item only when that is so or the developer says the failed one will not start; skip `archive_session` for one already archived or gone, and otherwise call `archive_session` on it first, so it can never run beside the new one\./);
  assert.match(gone, /when it says the session was not archived \(open on screen, pinned, or declined\), start nothing, tell the developer the reason and that the session must be closed or archived first, and leave the item waiting, with its `needs` entry asking for that in place of the trust\.$/);
  // The new session starts as every item does: startcheck.cjs holds an item that is not `todo` (the test below runs it).
  assert.match(again, /^Once it is archived or gone, write that into `state\.js` in one edit: its row gets `tone: "done"` and `state: "Did not start"`, the item goes back to `todo` with an `ext` that says it starts again, and its `waiting` and its `needs` entry go\. Then start the item by step 6 of \[start\.md\]\(start\.md\), as any other: `startcheck\.cjs` holds an item that is not `todo`, and counts a place for a row that is not `done`\. The new session gets a row of its own\./);
  assert.match(again, /The failed one wrote nothing, so this is no replacement worker \(\[worker-model\.md\]\(worker-model\.md\)\): the spec and the branch name stay\. These paragraphs hold for the new session as for the first: check it for a failed start\. The items the first one held keep their `ext` until a session of this item runs\.$/);
  assert.doesNotMatch(start[1], /put its id in the same row/);
  const cleanup = doc.match(/\n## Cleaning up a worker\n([\s\S]*?)(?=\n## )/);
  assert.ok(cleanup, "claude-app.md has no '## Cleaning up a worker' section");
  // A failed session left unarchived could start its task later with no hub watching it.
  assert.match(cleanup[1], /- A row with a `session` and no `path` that is not `done` \(a session that failed to start, "Starting a worker"\) has no worktree to save: skip steps 1 to 3 and call `archive_session` on it at once, reading its result as step 4 says\./);
  assert.match(cleanup[1], /In "Parking or dropping an item", step 1, such a row has nothing to stop or save: send no `PARKED` and make no bundle\. Once its session is archived or gone, remove its `needs` entry and write again the `ext` of each item it held: they wait for it no more\. When the archive is refused, the row stays as it is and the entry asks for the session to be closed or archived: try again in a later turn, and start no session for the item\./);
  assert.match(cleanup[1], /In "Closing the hub", step 1 checks `list_sessions` and `git worktree list` in place of the Orca lists, and that the session of every `workers` row with no `path` that is not `done` is archived or gone \(archive it as above; when it is not archived, tell the developer and do not set `closed`\),/);
  const escalations = doc.match(/\n## Escalations\n([\s\S]*?)(?=\n## )/);
  assert.ok(escalations, "claude-app.md has no '## Escalations' section");
  assert.match(escalations[1], /The app's notes above do carry something for a session whose `workers` row has no `path` and is not `done`: `sync\.cjs` does not read it, so a note about it may be the only sign that it runs\. Do the `get_session` check of "Starting a worker" for it\./);
  const resume = doc.match(/\n## Resume\n([\s\S]*?)(?=\n## |$)/);
  assert.ok(resume, "claude-app.md has no '## Resume' section");
  // A row that ended as "Did not start" has no path either: read as a failed session, its item would start a second time.
  assert.match(resume[1], /A `workers` row with a `session` and no `path` that is not `done` is a session that failed to start \(a `done` one never started and is over\): handle it as "Starting a worker" says, before you start anything\./);
});

for (const [channel, hub] of [["Stable", skillDir], ["Canary", path.join(root, "canary", "skills", "hub")]]) {
  const part = name => { const m = read(path.join(hub, "references", "claude-app.md")).match(new RegExp(`\\n## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`)); assert.ok(m, `claude-app.md has no '## ${name}' section`); return m[1]; };

  // `ask` is empty with exactly one to-do (dashboard.md), and a row in `needs` alone never sets it.
  test(`${channel}: claude-app.md marks the hub's session unread whenever the developer has a to-do, a row in needs included`, () => {
    const mark = part("Sidebar");
    assert.ok(mark.includes('mark the hub\'s session unread with `mcp__ccd_sidebar__set_unread` (`"self"`, `true`) while the dashboard lists a to-do, one alone included, read (`false`) with none.'), mark);
    assert.match(mark, /A row in `needs` is such a to-do too:[^\n]*"Which turns can start a worker"[^\n]*"Trust the repository so <id> can start"[^\n]*`ask` stays empty/);
    assert.doesNotMatch(mark, /when `ask` is not empty/);
  });

  test(`${channel}: claude-app.md links the walkthroughs of a closed hub's final report as files, since its server ended`, () => {
    const pages = part("Pages");
    assert.match(pages, /"Closing the hub"[^\n]*final report[^\n]*`<hub>\/report\.md`[^\n]*`file:\/\/<hub>\/walkthrough\.html\?w=<round>`/);
  });

  test(`${channel}: claude-app.md reads sync.port once the file is there again, and opens the pages again after every restart of the sync`, () => {
    const pages = part("Pages");
    assert.doesNotMatch(pages, /Wait a second/);
    assert.ok(pages.includes("read the port only once `<hub>/sync.port` is there again: a starting sync removes the `sync.port` an earlier one left"), pages);
    assert.match(pages, /After every restart of the sync[^\n]*\(\[dashboard\.md\]\(dashboard\.md\), "A page left open"\): open them again from the new port\./);
  });
}

// What "Starting a worker" has the hub write for a session that failed to start, given to the two scripts that read it.
// The first text of this rule kept the item `active` and put the new session's id into the old row: startcheck.cjs holds
// that start. It also wrote the held items' to-do into `ask`, where statecheck.cjs warns and any other ticket hides it.
test("the state a failed start leaves passes statecheck.cjs, and startcheck.cjs lets the item start again only from todo", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = (id, over) => ({ id, title: `${id} counts a sign`, status: "todo", base: "main", branch: `feat/${id.toLowerCase()}`, phases: 0, ...over });
  const row = over => ({ lane: "Pipes", item: "PI1", session: "local_1", state: "Waiting for repository trust", tone: "active", ...over });
  let n = 0;
  const hub = (over, pi1 = {}) => {
    const h = path.join(dir, `h${++n}`);
    fs.mkdirSync(h);
    fs.writeFileSync(path.join(h, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, feature: "counts", repo: "acme/notes", baseBranch: "main", autonomy: "high", language: "en",
      workerCap: 1, planLimit: 15, hashForm: 2, protocolFrom: "x", runId: "", runtime: "claude-app", hubSession: "local_hub", hubOldTitle: "notes", hubWorktree: "", hubWorktreeOldName: "",
      hubWorktreeOldNameMode: "", approvals: "chat", closed: false, ask: "", needs: [], summary: ["Two counting commands."], flowSummary: "Pipes, then Dollars", updatedAt: "2026-12-29 10:00",
      lastMsgAt: "", baseSha: "", decisions: [], log: ["10:00 · PI1's session did not start"], workers: [row()],
      lanes: [{ name: "Pipes", countsAsPr: true, items: [item("PI1", { status: "active", ...pi1 })] }, { name: "Dollars", countsAsPr: true, items: [item("DL1", { ext: "Starts once PI1's session runs" })] }], ...over }, null, 1)};\n`);
    return h;
  };
  const run = (script, ...args) => { const r = spawnSync(process.execPath, [path.join(skillDir, "scripts", script), ...args], { encoding: "utf8", timeout: 30000 }); return [r.status, r.stdout.trim()]; };
  const trust = { text: "Trust the repository so PI1 can start", how: "Press Trust repository in the PI1 session" };

  // While it waits: a row with a session and no path, the item `waiting`, the to-do in `needs`.
  const waits = hub({ needs: [trust] }, { waiting: "Repository trust", ext: "Waiting for you to trust the repository" });
  assert.deepStrictEqual(run("statecheck.cjs", waits), [0, "ok: 2 items in 2 lanes, 1 worker row, 0 decisions"]);
  assert.match(run("startcheck.cjs", waits)[1], /^places: 0 of 1 free; taken by PI1;/);

  // It runs in a turn the developer did not start: the held item's to-do is a row in `needs`, not a sentence in `ask`.
  const running = row({ state: "Working", path: path.join(dir, "wt") });
  assert.deepStrictEqual(run("statecheck.cjs", hub({ workers: [running], needs: [{ text: "Reply anything to the hub and DL1 starts", chat: true }] })), [0, "ok: 2 items in 2 lanes, 1 worker row, 0 decisions"]);
  assert.match(run("statecheck.cjs", hub({ workers: [running], ask: "Reply anything to the hub and DL1 starts" }))[1], /\nwarn: ask: it is "Reply anything to the hub and DL1 starts", and state\.js holds nothing the page lists for the developer/);

  // The failed session is archived. An item still `active` never starts again. A row still live keeps its place, which
  // holds the item only when no other place is free: so the text ends the row, and names a live one by its tone.
  assert.deepStrictEqual(run("startcheck.cjs", hub({}, { waiting: "Repository trust" }), "PI1", dir), [1, "held: PI1 is active, not todo: it started before, and an item starts once"]);
  assert.deepStrictEqual(run("startcheck.cjs", hub({}, { status: "todo" }), "PI1", dir), [1, "held: no place under the ceiling is free (workerCap 1): PI1 starts when a worker ends"]);
  const again = hub({ workers: [row({ tone: "done", state: "Did not start" })] }, { status: "todo", ext: "Starts again: its first session never ran" });
  assert.deepStrictEqual(run("statecheck.cjs", again), [0, "ok: 2 items in 2 lanes, 1 worker row, 0 decisions"]);
  assert.match(run("startcheck.cjs", again, "PI1", dir)[1], /^ok: PI1 waits for no unmerged item: it starts from main\./);
});
