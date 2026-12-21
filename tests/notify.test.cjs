"use strict";
// The sync loop tells the developer at once when the hub waits for them: one desktop notification for each new row of the
// dashboard's to-do list, at the hub's autonomy level, one more after 10 minutes while that row is still open, and never a
// third. The notifier is optional (osascript on macOS, notify-send on Linux when found) and silent when it fails.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const SYNC = path.join(__dirname, "..", "skills", "hub", "templates", "sync.cjs");
const sync = require(SYNC);
const { sleep, until } = require("./helpers.cjs");

// A hub's state: N1 and N2 are the owner's PRs, X1 is another owner's.
function state(over = {}) {
  return {
    v: 2, lang: "en", title: "Notification settings", autonomy: "low", ask: "",
    lanes: [
      { name: "Base", countsAsPr: true, items: [
        { id: "N1", status: "walk", base: "main", walkthrough: "N1-w1", title: "Add the settings table" },
        { id: "N2", status: "ready", base: "main", title: "Read the settings" },
        { id: "N3", status: "ready", base: "ddevkim/n2", title: "Stacked on N2" },
        { id: "N4", status: "active", base: "main", title: "Still working" }
      ] },
      { name: "Earlier", countsAsPr: false, items: [ { id: "X1", status: "walk", base: "main", title: "Not ours" } ] }
    ],
    decisions: [], needs: [], workers: [], log: [],
    ...over
  };
}
const keys = (S, workers = {}) => sync.waitsOf(S, workers).map(w => w.key);

test("at low the developer's waits are the walkthrough and the merge approval of their own PRs", () => {
  assert.deepStrictEqual(keys(state()), ["walk:N1:N1-w1", "merge:N2"]);
  assert.deepStrictEqual(keys(state({ autonomy: "very-low" })), ["walk:N1:N1-w1", "merge:N2"]);
  assert.deepStrictEqual(keys(state({ autonomy: undefined })), ["walk:N1:N1-w1", "merge:N2"], "no autonomy is low");
});

test("a level that leaves a step to the hub sends nothing about that step", () => {
  assert.deepStrictEqual(keys(state({ autonomy: "medium" })), ["merge:N2"], "at medium the hub carries walkthroughs on");
  assert.deepStrictEqual(keys(state({ autonomy: "high" })), [], "at high it merges too");
});

test("a merge waits for the developer only once nothing else must come first", () => {
  const S = state();
  S.lanes[0].items[1].walkPending = true;
  assert.deepStrictEqual(keys(S), ["walk:N1:N1-w1"], "a walkthrough still to read comes first");
  S.lanes[0].items[1].walkPending = false;
  S.lanes[0].items[1].reviewPending = true;
  assert.deepStrictEqual(keys(S), ["walk:N1:N1-w1"], "a review still to run comes first");
});

test("a prompt, a task, a decision, and a blocked item wait for the developer at every level", () => {
  const S = state({
    autonomy: "high",
    needs: ["Put the staging secret into N4's terminal.", { text: "Log in to the registry.", how: "npm login" }, { how: "no text" }],
    decisions: [
      { id: "PLAN", status: "open", text: "Start with this plan?" },
      { id: "CODE-N4", status: "open", text: "N4: adds the reader. The worker commits it after your approval." },
      { id: "Q1", status: "answered", text: "Off by default?", answer: "Yes" }
    ]
  });
  S.lanes[0].items[3].status = "blocked";
  S.lanes[1].items.push({ id: "X2", status: "blocked", title: "Another owner's" });
  const workers = { N4: { state: "waiting", wait: { source: "hook", since: 1797000000000 } }, N1: { state: "working", wait: null } };
  assert.deepStrictEqual(keys(S, workers), [
    "prompt:N4:1797000000000",
    "need:Put the staging secret into N4's terminal.", "need:Log in to the registry.",
    "decision:PLAN:Start with this plan?", "decision:CODE-N4:N4: adds the reader. The worker commits it after your approval.",
    "blocked:N4", "blocked:X2"
  ]);
});

test("a new round, a new change, or a new prompt is a new wait", () => {
  const S = state();
  S.lanes[0].items[0].walkthrough = "N1-w2";
  assert.ok(keys(S).includes("walk:N1:N1-w2"));
  S.decisions = [{ id: "CODE-N1", status: "open", text: "N1: the next change." }];
  assert.ok(keys(S).includes("decision:CODE-N1:N1: the next change."));
  assert.deepStrictEqual(keys(state({ autonomy: "high" }), { N4: { wait: { since: 5 } } }), ["prompt:N4:5"]);
});

test("ask alone is a wait when no row is on the list, as at a stop-list hit at high", () => {
  assert.deepStrictEqual(keys(state({ autonomy: "high", ask: "N2 drops a column: say whether to merge it." })), ["ask:N2 drops a column: say whether to merge it."]);
  assert.deepStrictEqual(keys(state({ ask: "Approve the merge of N2 first." })), ["walk:N1:N1-w1", "merge:N2"], "ask only orders the rows when there are some");
});

test("each wait reads as a short sentence in the developer's language", () => {
  const S = state({ needs: ["Log in to the registry."], decisions: [{ id: "Q1", status: "open", text: "Off by default from 10 pm?" }] });
  S.lanes[0].items[3].status = "blocked";
  const en = sync.waitsOf(S, { N4: { wait: { since: 1 } } }).map(w => w.text);
  assert.deepStrictEqual(en, [
    "N4: a worker waits for your answer at a prompt",
    "Log in to the registry.",
    "Decision: Off by default from 10 pm?",
    "N1 walkthrough is waiting for your approval",
    "N2 merge is waiting for your approval",
    "N4 is blocked"
  ]);
  const ko = sync.waitsOf({ ...S, lang: "ko" }, { N4: { wait: { since: 1 } } }).map(w => w.text);
  assert.deepStrictEqual(ko, [
    "N4: 작업자가 터미널에서 답을 기다립니다",
    "Log in to the registry.",
    "결정: Off by default from 10 pm?",
    "N1 워크스루가 승인을 기다립니다",
    "N2 병합이 승인을 기다립니다",
    "N4 막힘"
  ]);
  assert.strictEqual(sync.waitsOf({ ...S, lang: undefined }, {})[2].text, "N1 워크스루가 승인을 기다립니다", "no lang is Korean, as on the pages");
});

test("a wait is notified when it appears, reminded once after 10 minutes, and never again", () => {
  const M = 60000, w = [{ key: "walk:N1:N1-w1", text: "N1" }];
  let r = sync.due(w, {}, 0);
  assert.deepStrictEqual(r.send, [{ key: "walk:N1:N1-w1", text: "N1", reminder: false }]);
  r = sync.due(w, r.record, 9 * M);
  assert.deepStrictEqual(r.send, [], "not before 10 minutes");
  r = sync.due(w, r.record, 10 * M);
  assert.deepStrictEqual(r.send, [{ key: "walk:N1:N1-w1", text: "N1", reminder: true }]);
  r = sync.due(w, r.record, 60 * M);
  assert.deepStrictEqual(r.send, [], "never a third");
  r = sync.due([], r.record, 61 * M);
  assert.deepStrictEqual(r.record, {}, "a closed wait is forgotten");
  r = sync.due(w, r.record, 62 * M);
  assert.deepStrictEqual(r.send, [{ key: "walk:N1:N1-w1", text: "N1", reminder: false }], "so it is notified again when it opens again");
});

test("one notification at a time: the first new wait, and how many more", () => {
  const S = state();
  assert.deepStrictEqual(sync.notification(S, [{ text: "N1 walkthrough is waiting for your approval", reminder: false }]),
    { title: "Vera · Notification settings", body: "N1 walkthrough is waiting for your approval" });
  assert.deepStrictEqual(sync.notification(S, [{ text: "N2 merge is waiting for your approval", reminder: true }, { text: "N1 walkthrough is waiting for your approval", reminder: false }, { text: "Decision: X", reminder: false }]),
    { title: "Vera · Notification settings", body: "N1 walkthrough is waiting for your approval (+2 more)" });
  assert.deepStrictEqual(sync.notification(S, [{ text: "N2 merge is waiting for your approval", reminder: true }]),
    { title: "Vera · Notification settings", body: "Still waiting: N2 merge is waiting for your approval" });
  assert.deepStrictEqual(sync.notification({ ...S, lang: "ko" }, [{ text: "N1 워크스루가 승인을 기다립니다", reminder: true }, { text: "결정: X", reminder: true }]),
    { title: "Vera · Notification settings", body: "아직 기다리는 중: N1 워크스루가 승인을 기다립니다 외 1건" });
  assert.strictEqual(sync.notification(S, []), null);
  assert.ok(sync.notification(S, [{ text: "x".repeat(400), reminder: false }]).body.length <= 180, "the body stays short");
});

test("the notifier is osascript on macOS, notify-send on Linux, and nothing elsewhere or when turned off", () => {
  const mac = sync.notifier("darwin", {});
  assert.strictEqual(mac.cmd, "osascript");
  assert.ok(mac.args("T", "B").includes("T") && mac.args("T", "B").includes("B"), "title and body go as arguments, never inside the script");
  assert.ok(!mac.args('a" & do shell script "x', "B").some(a => a.includes("do shell script") && a.startsWith("display")), "no text reaches the script");
  assert.strictEqual(sync.notifier("linux", {}).cmd, "notify-send");
  assert.strictEqual(sync.notifier("win32", {}), null);
  assert.strictEqual(sync.notifier("darwin", { VERA_NOTIFY: "0" }), null);
  assert.deepStrictEqual(sync.notifier("win32", { VERA_NOTIFY: "/x/fake" }).args("T", "B"), ["T", "B"]);
});

// ---- the loop, with a fake notifier that records its arguments ----

function hub(t, S) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "notify-")));
  const kids = [];
  t.after(async () => {
    // Sending a signal does not mean the child has stopped writing in the folder.
    const running = k => k.pid && k.exitCode === null && k.signalCode === null;
    for (const k of kids.filter(running)) k.kill("SIGKILL");
    await until("the hub processes to exit before cleanup", () => !kids.some(running));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  const write = s => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  write(S);
  fs.mkdirSync(path.join(dir, "transcripts"));
  const calls = path.join(dir, "calls.txt");
  const fake = path.join(__dirname, "fixtures", "record-notification.sh");
  const envForHub = { ...process.env, VERA_TRANSCRIPTS: path.join(dir, "transcripts"), VERA_NOTIFY: fake, FAKE_NOTIFY_RECORD: calls };
  const start = (env = {}) => {
    const k = spawn(process.execPath, ["--require", path.join(__dirname, "fixtures", "notification-order.cjs"), path.join(dir, "sync.cjs")], { env: { ...envForHub, VERA_CYCLE_MS: "100", VERA_NOTIFY_REMIND_MS: "1500", ...env } });
    k.out = "";
    k.stdout.on("data", d => { k.out += d; });
    k.stderr.on("data", d => { k.out += d; });
    kids.push(k);
    return k;
  };
  const got = (suffix = "") => { try { return fs.readFileSync(calls + suffix, "utf8").split("\n").filter(Boolean); } catch { return []; } };
  return { dir, write, start, got, envForHub };
}

const appState = over => state({ runtime: "claude-app", ...over }); // a Claude app hub: the loop runs no orca command

test("the loop notifies a new walkthrough once, reminds once, and notifies the next round again", { skip: process.platform === "win32", timeout: 30000 }, async t => {
  const h = hub(t, appState({ lanes: [{ name: "Base", countsAsPr: true, items: [{ id: "N1", status: "walk", base: "main", walkthrough: "N1-w1" }] }] }));
  h.start();
  // The children can finish in either order, and both can finish before the first poll.
  // Check dispatch order separately from the actual messages the children received.
  await until("the first notification and reminder", () => h.got().length >= 2);
  assert.deepStrictEqual(h.got(".sent"), [
    "Vera · Notification settings|N1 walkthrough is waiting for your approval",
    "Vera · Notification settings|Still waiting: N1 walkthrough is waiting for your approval",
  ]);
  assert.deepStrictEqual(h.got().sort(), h.got(".sent").sort());
  await sleep(2000);
  assert.strictEqual(h.got(".sent").length, 2, "never a third for the same wait");
  assert.strictEqual(h.got().length, 2);
  h.write(appState({ lanes: [{ name: "Base", countsAsPr: true, items: [{ id: "N1", status: "walk", base: "main", walkthrough: "N1-w2" }] }] }));
  const next = "Vera · Notification settings|N1 walkthrough is waiting for your approval";
  await until("the next round's notification", () => h.got().filter(line => line === next).length >= 2);
  assert.strictEqual(h.got(".sent")[2], next);
});

test("a sync started again does not notify the same wait again", { skip: process.platform === "win32", timeout: 30000 }, async t => {
  const h = hub(t, appState({ autonomy: "medium" }));
  const first = h.start({ VERA_NOTIFY_REMIND_MS: "600000" });
  await until("the first notification", () => h.got().length === 1);
  assert.deepStrictEqual(h.got(), ["Vera · Notification settings|N2 merge is waiting for your approval"], "at medium the walkthrough is not the developer's");
  first.kill("SIGTERM");
  await until("the first sync to leave", () => !fs.existsSync(path.join(h.dir, "sync.pid")));
  h.start({ VERA_NOTIFY_REMIND_MS: "600000" });
  await until("the second sync to write live.js", () => fs.existsSync(path.join(h.dir, "sync.pid")));
  await sleep(1000);
  assert.strictEqual(h.got().length, 1);
});

test("a notifier that is missing or fails changes nothing else and prints nothing", { skip: process.platform === "win32", timeout: 30000 }, async t => {
  for (const bad of ["missing", "fails"]) {
    const h = hub(t, appState());
    const notifier = path.join(h.dir, "bad-notifier");
    if (bad === "fails") fs.writeFileSync(notifier, "#!/bin/sh\necho broken >&2\nexit 1\n", { mode: 0o755 });
    const k = h.start({ VERA_NOTIFY: notifier });
    const live = path.join(h.dir, "live.js");
    await until("two cycles of live.js", () => fs.existsSync(live) && fs.existsSync(path.join(h.dir, "notified.json")));
    const at = fs.statSync(live).mtimeMs;
    await until("live.js to move on", () => fs.statSync(live).mtimeMs > at);
    assert.strictEqual(k.exitCode, null, `${bad}: the sync is still running`);
    assert.strictEqual(k.out.replace(/^serving http:\/\/127\.0\.0\.1:\d+\/dashboard\.html\n/m, ""), "", `${bad}: the sync printed nothing but its page address`);
  }
});

test("a closed hub, a --once cycle, and VERA_NOTIFY=0 notify nothing", { skip: process.platform === "win32", timeout: 30000 }, async t => {
  const h = hub(t, appState());
  require("node:child_process").execFileSync(process.execPath, [path.join(h.dir, "sync.cjs"), "--once"], { env: h.envForHub });
  await sleep(300);
  assert.deepStrictEqual(h.got(), [], "--once");
  const k = h.start({ VERA_NOTIFY: "0" });
  await until("live.js", () => fs.existsSync(path.join(h.dir, "live.js")));
  await sleep(600);
  assert.deepStrictEqual(h.got(), [], "VERA_NOTIFY=0");
  k.kill("SIGTERM");
  await until("the sync to leave", () => !fs.existsSync(path.join(h.dir, "sync.pid")));
  h.write(appState({ closed: true }));
  h.start();
  await sleep(800);
  assert.deepStrictEqual(h.got(), [], "closed: true");
});
