"use strict";
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const SYNC = path.join(__dirname, "..", "skills", "hub", "templates", "sync.cjs");

// A copy in an empty folder: if loading it started the loop, it would write sync.pid there and exit, not touch templates/.
function loadInEmptyFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-"));
  try {
    fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
    const out = execFileSync(process.execPath, ["-e", "const m = require('./sync.cjs'); setTimeout(() => console.log(typeof m.notes), 50)"], { cwd: dir, encoding: "utf8" });
    return { out: out.trim(), files: fs.readdirSync(dir), dir };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("loading sync.cjs as a module exports notes and starts no loop", () => {
  const { out, files, dir } = loadInEmptyFolder();
  assert.strictEqual(out, "function");
  assert.deepStrictEqual(files, ["sync.cjs"]);
  assert.strictEqual(fs.existsSync(dir), false, "the temp folder is removed");
});

test("node sync.cjs --once as the main module still runs a cycle", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  execFileSync(process.execPath, ["sync.cjs", "--once"], { cwd: dir, encoding: "utf8" });
  // No state.js here: the cycle records that error in live.js, which only the start path writes.
  assert.match(fs.readFileSync(path.join(dir, "live.js"), "utf8"), /"state\.js: /);
});

const msg = (sequence, type, item, body) => ({ sequence, type, item, body, created_at: `t${sequence}` });
const run = (messages, after = 0) => require(SYNC).notes({ result: { messages } }, m => m.item, after);

test("notes keeps each item's newest SUMMARY line, in sequence order", () => {
  const out = run([
    msg(3, "status", "S1", "SUMMARY: 세 번째"),
    msg(1, "status", "S1", "SUMMARY: 첫 번째"),
    msg(2, "worker_done", "S2", "SUMMARY: 끝났습니다\nmore"),
  ]);
  assert.strictEqual(out.S1.text, "세 번째");
  assert.strictEqual(out.S1.at, "t3");
  assert.strictEqual(out.S2.text, "끝났습니다");
});

test("a SUMMARY of one long sentence reaches the page whole", () => {
  const long = `The function that decides night hours is written, ${"with a test for each of its edges, ".repeat(8)}and all of them pass`;
  assert.ok(long.length > 300 && long.length < 500, String(long.length));
  assert.strictEqual(run([msg(1, "status", "S1", `SUMMARY: ${long}`)]).S1.text, long);
});

// Two workers of the release runs of 2026-12-30 wrote their whole report on this line. The card has room for its first sentence.
const REPORT = "PR: https://github.com/acme/app/pull/250 Branch: feat/takas-count. Base SHA (origin/main): 9cdbb4f. Head SHA: 6d7eaf9. Files: bin/notes.js +1.";
const noteOf = line => (run([msg(1, "status", "S1", `SUMMARY: ${line}`)]).S1 || {}).text;

test("a report on the SUMMARY line gives the card its first sentence", () => {
  for (const [first, rest] of [
    ["The command counts the marks of 2.5 and v1.2 notes, and 10 tests pass.", REPORT],
    ["The command counts the marks.", "branch feat/takas-count, head 6d7eaf9"],
    ["notes takas 명령을 만들었고, --json도 지원합니다.", REPORT],
    ["밑줄 바로 뒤의 R을 세지 않도록 고쳤습니다.", "follow-up: changes"],
    ["通知の設定を追加し、テストが通りました。", REPORT],
    ["Does the limit hold?", `It does! ${REPORT}`],
    ["The command says \"no notes.\"", REPORT],
  ]) {
    assert.strictEqual(noteOf(`${first} ${rest}`), first);
    assert.strictEqual(noteOf(first), first, "one sentence stays as it is");
  }
  assert.strictEqual(noteOf(`通りました。${REPORT}`), "通りました。", "no space follows this full stop");
});

test("a report on the SUMMARY line of a Claude app worker gives the card its first sentence too", () => {
  const S = { lastMsgAt: "2026-12-30T01:00:30Z", lanes: [{ items: [{ id: "S1" }] }] };
  const vera = (at, kind, summary) => ({ kind, item: "S1", subject: "x", at: `2026-12-30T01:0${at}:00Z`, summary });
  const notes = (...said) => require(SYNC).appPending(S, said).notes;
  const last = vera(2, "done", `The command counts the marks. ${REPORT}`);
  assert.deepStrictEqual(notes(vera(1, "status", "It is red."), last), { S1: { text: "The command counts the marks.", at: last.at, fresh: true } });
  assert.strictEqual(notes(vera(1, "status", "It is red."), vera(2, "done", `The command is written, ${REPORT}`)).S1.text, "It is red.");
});

test("a period inside a sentence does not end it", () => {
  for (const line of ["It counts marks, e.g. Rp and KSh, in every note.", "The U.S. Dollar sign is counted, vs. Euro and Yen before.", "1. The table is added and 4 tests pass.",
    "The file src/a.js reads app.config.json and ... Every test passes", "Rule No. 5 holds with 6 tests"]) assert.strictEqual(noteOf(line), line);
});

test("a first sentence with an address or a commit hash, or one with no end in sight, is left out: the line before it stands, or none", () => {
  const bad = [`The command is written, ${REPORT}`, "PR #226 passes all checks at head 36c6530.", "승인된 커밋 3864f64를 원격 브랜치에 올리려고 합니다.", "The command is written, ".repeat(30)];
  for (const line of bad) {
    assert.strictEqual(noteOf(line), undefined, line);
    const out = run([msg(1, "status", "S1", "SUMMARY: The command is written."), msg(2, "worker_done", "S1", `SUMMARY: ${line}`)], 1);
    assert.deepStrictEqual(out.S1, { text: "The command is written.", at: "t1", fresh: false }, line);
  }
  assert.strictEqual(noteOf("The facade of 1234567 notes is added"), "The facade of 1234567 notes is added", "a word and a number are no hash");
});

test("notes ignores other message types and bodies without the line", () => {
  const out = run([
    msg(1, "status", "S1", "SUMMARY: 남습니다"),
    msg(2, "ask", "S1", "SUMMARY: 질문입니다"),
    msg(3, "escalation", "S1", "SUMMARY: 막혔습니다"),
    msg(4, "status", "S1", "no summary here"),
    msg(5, "status", "S3", "nothing"),
  ]);
  assert.deepStrictEqual(Object.keys(out), ["S1"]);
  assert.strictEqual(out.S1.text, "남습니다");
});

test("notes accepts the line indented, in a list, and in bold", () => {
  for (const body of ["   SUMMARY: 가", "- SUMMARY: 가", "1. SUMMARY: 가", "**SUMMARY:** 가", "**SUMMARY: 가**", "SUMMARY: 가", "intro\n  - **SUMMARY:** 가"]) {
    assert.strictEqual(run([msg(1, "status", "S1", body)]).S1.text, "가", body);
  }
  for (const [body, text] of [["**SUMMARY: The limit works.** More.", "The limit works."], ["SUMMARY: The **limit** works.", "The **limit** works."], ["SUMMARY: It keeps **ten**", "It keeps **ten**"], ["SUMMARY: It covers src/**", "It covers src/**"]])
    assert.strictEqual(run([msg(1, "status", "S1", body)]).S1.text, text, body);
});

test("notes marks fresh only for messages after the given sequence", () => {
  const out = run([msg(4, "status", "S1", "SUMMARY: 옛것"), msg(5, "status", "S2", "SUMMARY: 새것")], 4);
  assert.strictEqual(out.S1.fresh, false);
  assert.strictEqual(out.S2.fresh, true);
});

// Measured on Orca 1.4.271: `send` to a worker that already sent worker_done (or was stopped) continues it under a new
// dispatch id and a task titled after the message's subject. Its messages carry that new id, so until the hub writes it
// into state.js only the worktree path says which item they belong to.
test("a message from a worker's follow-up dispatch counts for its item, by the worktree path", () => {
  const S = { lastMsgId: "", workers: [{ item: "W1", dispatch: "ctx_old", path: "/w/app-w1", tone: "support" }] };
  const workerList = { result: { workers: [
    { dispatchId: "ctx_new", taskId: "task_new", state: "ready", workspace: "repo-id::/w/app-w1" },
    { dispatchId: "ctx_old", taskId: "task_old", state: "succeeded", workspace: "repo-id::/w/app-w1" },
    { dispatchId: "ctx_other", taskId: "task_x", state: "ready", workspace: "repo-id::/w/elsewhere" },
  ] } };
  const taskList = { result: { tasks: [{ id: "task_new", title: "REVIEW" }, { id: "task_old", title: "W1: add the table" }, { id: "task_x", title: "REVIEW" }] } };
  const m = (sequence, dispatchId) => ({ id: `m${sequence}`, sequence, type: "worker_done", subject: "done", body: "SUMMARY: 고쳤습니다", created_at: `t${sequence}`,
    payload: JSON.stringify({ dispatchId, taskId: dispatchId === "ctx_new" ? "task_new" : "task_x" }) });
  const out = require(SYNC).pending(S, { result: { messages: [m(1, "ctx_new"), m(2, "ctx_other")] } }, workerList, taskList, new Set(["W1"]), {});
  assert.deepStrictEqual(Object.keys(out.items), ["W1"]);
  assert.strictEqual(out.items.W1.count, 1);
  assert.strictEqual(out.notes.W1.text, "고쳤습니다");
});

// A rebase notice sent to N2's worker is titled after its parent: "N1: merged, rebase onto main". The follow-up
// dispatch's task then names N1, while its worktree is N2's.
test("a follow-up dispatch whose task title names another item still counts for its own worktree's item", () => {
  const S = { lastMsgId: "", workers: [{ item: "N1", dispatch: "ctx_n1", path: "/w/n1", tone: "done" }, { item: "N2", dispatch: "ctx_n2", path: "/w/n2", tone: "support" }] };
  const workerList = { result: { workers: [null, { dispatchId: "ctx_new", taskId: "task_new", state: "ready", workspace: "r::/w/n2" }] } };
  const taskList = { result: { tasks: [{ id: "task_new", title: "N1: merged, rebase onto main" }, "junk"] } };
  const inbox = { result: { messages: [null, { id: "m1", sequence: 1, type: "status", subject: "N2: green", body: "SUMMARY: 통과", created_at: "t1",
    payload: JSON.stringify({ dispatchId: "ctx_new", taskId: "task_new", phase: "green" }) }] } };
  const ids = new Set(["N1", "N2"]);
  const sync = require(SYNC);
  assert.deepStrictEqual(sync.discover(S, workerList, taskList, ids), {}, "the follow-up dispatch is not a new worker");
  const out = sync.pending(S, inbox, workerList, taskList, ids, {});
  assert.deepStrictEqual(Object.keys(out.items), ["N2"]);
  assert.strictEqual(out.items.N2.phase, "green");
});

// As Orca 1.4.324 gives them: a status names no dispatch, only the terminal it was sent from, which the worker list has too.
test("after an item's worker was replaced, only what its present worker wrote counts", () => {
  const list = (...rows) => ({ result: { workers: rows.map(([dispatchId, terminal, path, state = "ready"]) => ({ dispatchId, taskId: `t_${dispatchId}`, terminal, state, workspace: `repo-id::${path}` })) } });
  const OLD = ["ctx_old", "term_old", "/w/a1", "stopped"], NEW = ["ctx_new", "term_new", "/w/a1-again"];
  const tasks = { result: { tasks: [{ id: "t_ctx_old", title: "A1: add the command" }, { id: "t_ctx_new", title: "A1: add the command" }, { id: "t_ctx_more", title: "CHANGES" }] } };
  const mail = (sequence, terminal, text, o = {}) => ({ id: `m${sequence}`, sequence, type: "status", subject: "A1: pr-open", body: `SUMMARY: ${text}`, from_handle: terminal, created_at: `t${sequence}`, payload: '{"phase":"pr-open"}', ...o });
  const done = (sequence, terminal, dispatchId, text) => mail(sequence, terminal, text, { type: "worker_done", payload: JSON.stringify({ dispatchId, taskId: `t_${dispatchId}` }) });
  const oldRow = { item: "A1", dispatch: "ctx_old", path: "/w/a1", tone: "done" }, newRow = { item: "A1", dispatch: "ctx_new", path: "/w/a1-again", tone: "active" };
  const { pending, discover } = require(SYNC), ids = new Set(["A1", "B1"]);
  const noteOf = (rows, workers, messages) => {
    const S = { lastMsgId: "m2", workers: rows }, workerList = list(...workers);
    return (pending(S, { result: { messages } }, workerList, tasks, ids, discover(S, workerList, tasks, ids)).notes.A1 || {}).text;
  };
  const before = [mail(1, "term_old", "The command is written."), mail(2, "term_old", "The PR is open.")];
  assert.strictEqual(noteOf([{ ...oldRow, tone: "support" }], [OLD], before), "The PR is open.", "before it is replaced");
  assert.strictEqual(noteOf([oldRow], [OLD], before), undefined, "cleaned up, and no new worker yet");
  assert.strictEqual(noteOf([oldRow], [NEW, OLD], before), undefined, "the new worker is not in state.js yet");
  assert.strictEqual(noteOf([oldRow, newRow], [NEW, OLD], before), undefined, "the new worker wrote nothing yet");
  assert.strictEqual(noteOf([oldRow, newRow], [NEW, OLD], [...before, mail(3, "term_new", "The test is red.")]), "The test is red.");
  assert.strictEqual(noteOf([oldRow], [NEW, OLD], [...before, mail(3, "term_new", "The test is red.")]), "The test is red.", "also before the hub recorded it");
  assert.strictEqual(noteOf([oldRow, newRow], [NEW, OLD], [done(1, "term_old", "ctx_old", "All is done."), mail(2, "dispatch:ctx_old", "The PR is open.")]), undefined, "named by its dispatch");
  // A follow-up has a dispatch of its own, in the worktree of its worker.
  const MORE = ["ctx_more", "term_old", "/w/a1", "succeeded"], AGAIN = ["ctx_more", "term_new", "/w/a1-again"];
  assert.strictEqual(noteOf([oldRow, newRow], [NEW, MORE, OLD], [done(1, "term_old", "ctx_more", "The change is in.")]), undefined, "the old worker's follow-up");
  assert.strictEqual(noteOf([oldRow, newRow], [AGAIN, NEW, OLD], [done(3, "term_new", "ctx_more", "The change is in.")]), "The change is in.", "the present worker's follow-up");
  // A worker nobody lists any more cannot be told apart: its line counts, as it did.
  assert.strictEqual(noteOf([oldRow, newRow], [NEW], [mail(3, "term_gone", "The test is red.")]), "The test is red.");
});

test("pending says more may be waiting when the fetched window is full, whatever the message types", () => {
  const messages = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, sequence: i + 1, type: i % 2 ? "status" : "dispatch", subject: "x", body: "", created_at: "t" }));
  const out = require(SYNC).pending({ lastMsgId: "gone", workers: [] }, { result: { messages } }, { result: { workers: [] } }, { result: { tasks: [] } }, new Set(), {});
  assert.strictEqual(out.more, true);
});
