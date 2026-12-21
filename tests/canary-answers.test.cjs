"use strict";
// The Canary experiment that answers the dashboard's to-dos from the page: POST /answer on the packaged preview's
// sync.cjs, the answers/ inbox the hub reads with --feedback and marks with --answered, and the buttons of the packaged
// dashboard. Stable has none of it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const SYNC = path.join(ROOT, "canary", "skills", "hub", "templates", "sync.cjs");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "todo", phases: 0, base: "main", ...o });
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lanes: [{ name: "Lane", countsAsPr: true, items: o.items || [] }],
  workers: [], decisions: o.decisions || [], needs: o.needs || [], log: [], ...(o.top || {}) });

// A hub folder with the preview's sync.cjs running in loop mode, and an `orca` on PATH that only records what it was asked.
async function hub(t, s) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-answers-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "orca-calls");
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
  write(s);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100" };
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" });
  t.after(async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true });
  });
  const live = () => {
    try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } // plain objects of this realm
    catch { return null; }
  };
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  const { port, token } = live().walk;
  const post = (body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST", headers }, res => {
      let text = "";
      res.on("data", d => { text += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {}, cors: res.headers["access-control-allow-origin"] }));
    });
    req.on("error", reject);
    req.end(JSON.stringify({ token, ...body }));
  });
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
  const feedback = () => JSON.parse(run("--feedback"));
  return { dir, write, live, post, run, feedback, calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
}

const decision = (o = {}) => ({ id: "K1", status: "open", text: "Which limit?", options: ["Ten", "Twenty"], recommend: "Ten", ...o });

test("an option clicked on an open decision is saved once, listed for the hub, and shown as sent", async t => {
  const h = await hub(t, state({ decisions: [decision()] }));
  const r = await h.post({ kind: "decision", ref: "K1", option: "Twenty" }, { origin: "null" });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.cors, "null"); // the file: page reads the status
  const [a] = h.feedback();
  assert.deepStrictEqual({ action: a.action, kind: a.kind, ref: a.ref, option: a.option, level: a.level, id: a.id }, { action: "answer", kind: "decision", ref: "K1", option: "Twenty", level: "low", id: r.body.id });
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(h.dir, "answers", `${a.id}.json`), "utf8"))).sort(), ["action", "at", "id", "kind", "level", "option", "ref"]);
  // The page learns it at once, not a cycle later, and the hub is woken with a notice that carries no answer text.
  assert.deepStrictEqual(h.live().answers.map(x => [x.kind, x.ref, x.option]), [["decision", "K1", "Twenty"]]);
  await until("the wake", () => h.calls().includes("K1: page answer"));
  assert.doesNotMatch(h.calls(), /Twenty/);
  // A second click on the same to-do is refused until the hub handled the first.
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K1", option: "Ten" }).then(x => [x.status, x.body.why]), [409, "sent"]);
  assert.match(h.run("--answered", a.id), /^answered /);
  assert.deepStrictEqual(h.feedback(), []);
  assert.ok(fs.existsSync(path.join(h.dir, "answers", `${a.id}.done.json`)), "the handled answer is kept");
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", text: "  Fifteen, please  " })).status, 201);
  assert.strictEqual(h.feedback()[0].text, "Fifteen, please");
});

test("an answer is refused without the token, from another site, for a to-do that is not open, and for an option the decision does not have", async t => {
  const h = await hub(t, state({ decisions: [decision(), decision({ id: "K2", status: "answered" }), decision({ id: "K3", chat: true }), decision({ id: "PLAN" })] }));
  assert.strictEqual((await h.post({ token: "0".repeat(32), kind: "decision", ref: "K1", option: "Ten" })).status, 403);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" }, { origin: "https://example.com" })).status, 403);
  for (const ref of ["K2", "K3", "PLAN", "K9"])
    assert.deepStrictEqual(await h.post({ kind: "decision", ref, option: "Ten" }).then(x => [x.status, x.body.why]), [409, "gone"], ref);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K1", option: "Thirty" }).then(x => [x.status, x.body.why]), [409, "changed"]);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1" })).status, 400);
  assert.strictEqual((await h.post({ kind: "command", ref: "K1", text: "x" })).status, 400);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", text: "x".repeat(2001) })).status, 400);
  assert.deepStrictEqual(h.feedback(), []);
  assert.ok(!fs.existsSync(path.join(h.dir, "answers")), "nothing was saved");
});

test("a merge click names the head it saw, goes stale when the head moves, and leaves the list when the item is merged", async t => {
  const ready = item("N1", { status: "ready", phases: 7, pr: 41, head: "d4e5f6a", mergeAsked: "d4e5f6a", walkthrough: "N1-w1", walkApproved: "N1-w1" });
  const h = await hub(t, state({ items: [ready, item("N2", { status: "ready", pr: 42, head: "aaa1111", mergeAsked: "aaa1111", base: "feat/n1" }), item("N3", { status: "ready", pr: 43, head: "bbb2222", mergeAsked: "bbb2222", walkthrough: "N3-w2", walkApproved: "N3-w1" }),
    item("N5", { status: "ready", pr: 45, head: "ccc3333" }), item("N6", { status: "ready", pr: 46, head: "ddd4444", mergeAsked: "0000000" })] }));
  assert.strictEqual((await h.post({ kind: "merge", ref: "N5", head: "ccc3333" })).status, 409, "the hub has not asked for this approval yet");
  assert.strictEqual((await h.post({ kind: "merge", ref: "N6", head: "ddd4444" })).status, 409, "the hub asked about another head");
  assert.deepStrictEqual(await h.post({ kind: "merge", ref: "N1", head: "0000000" }).then(x => [x.status, x.body.why]), [409, "changed"]);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N2", head: "aaa1111" })).status, 409, "a stacked item has no merge approval");
  assert.strictEqual((await h.post({ kind: "merge", ref: "N3", head: "bbb2222" })).status, 409, "changed after the approved round");
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "d4e5f6a" })).status, 201);
  const [a] = h.feedback();
  assert.deepStrictEqual([a.kind, a.ref, a.pr, a.head, a.round, a.stale], ["merge", "N1", 41, "d4e5f6a", "N1-w1", undefined]);
  // The head moves: the answer is gone with the approval it answered. The hub asks again, and the new click is taken.
  h.write(state({ items: [{ ...ready, head: "9999999" }] }));
  assert.deepStrictEqual(h.feedback(), []);
  h.write(state({ items: [{ ...ready, head: "9999999", mergeAsked: "9999999" }] }));
  assert.deepStrictEqual(h.feedback(), [], "the old answer does not come back");
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "9999999" })).status, 201);
  assert.strictEqual(h.feedback()[0].head, "9999999");
  h.write(state({ items: [{ ...ready, status: "merged", phases: 8 }] }));
  assert.deepStrictEqual(h.feedback(), []);
  h.write(state({ items: [ready], top: { autonomy: "high" } }));
  assert.deepStrictEqual(h.feedback(), [], "at high the hub merges alone: no approval to answer");
});

test("a walkthrough is approved from the dashboard only at low, for the reviewed round state.js holds", async t => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" });
  const h = await hub(t, state({ items: [walk, item("N2", { status: "walk", walkthrough: "N2-w1", reviewedDiff: "aa", reviewHead: "1234567" })] }));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  const round = (id, o) => fs.writeFileSync(path.join(h.dir, "walkthroughs", `${id}.js`), `window.HUB_WALK = ${JSON.stringify({ item: id.split("-w")[0], round: 1, ...o })};\n`);
  round("N1-w1", { head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] });
  round("N2-w1", { head: "1234567", review: [{ verdict: "CHANGES", head: "1234567" }] });
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w0" })).status, 409, "another round than the one the page showed");
  assert.strictEqual((await h.post({ kind: "walk", ref: "N2", round: "N2-w1" })).status, 409, "not passed by the reviewer");
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1" })).status, 201);
  const [a] = h.feedback();
  assert.deepStrictEqual([a.kind, a.ref, a.round, a.head, a.diff], ["walk", "N1", "N1-w1", "d4e5f6a", "0f1e2d3c"]);
  h.write(state({ items: [{ ...walk, reviewedDiff: "ffff" }] }));
  assert.match(h.feedback()[0].stale, /reviewed code/);
  await until("the page to stop showing a stale answer as sent", () => h.live()?.answers?.length === 0);
  // A stale answer does not hold the to-do: the new click replaces it.
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(x => [x.diff, x.stale]), [["ffff", undefined]]);
  h.write(state({ items: [walk], top: { autonomy: "medium" } }));
  assert.deepStrictEqual(h.feedback(), [], "at medium the hub carries the walkthrough on");
});

test("at very-low the change that waits for its commit is approved by its first option or answered in words, and the walkthrough is approved as at low", async t => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" });
  const code = decision({ id: "CODE-N2", text: "N2: adds the rule.", options: ["Approve", "Ask for changes"], recommend: undefined });
  const h = await hub(t, state({ items: [walk, item("N2", { status: "active" })], decisions: [code], top: { autonomy: "very-low" } }));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "CODE-N2", option: "Ask for changes" }).then(x => [x.status, x.body.why]), [409, "changed"], "changes need words");
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N2", option: "Approve" })).status, 201);
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.option || a.round, a.level]), [["decision", "CODE-N2", "Approve", "very-low"], ["walk", "N1", "N1-w1", "very-low"]]);
  h.run("--answered", h.feedback()[0].id);
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N2", text: "Rename the helper." })).status, 201);
});

test("a decision without an id is answered by its text, another owner's item has no approval, and --follow waits only for an answer the hub was not told about", async t => {
  const h = await hub(t, state({ decisions: [{ status: "open", text: "Which colour?", options: ["Red", "Blue"] }],
    top: { lanes: [{ name: "Other", countsAsPr: false, items: [item("P1", { status: "ready", pr: 9, head: "abc1234", mergeAsked: "abc1234" })] }] } }));
  assert.strictEqual((await h.post({ kind: "merge", ref: "P1", head: "abc1234" })).status, 409);
  assert.strictEqual((await h.post({ kind: "decision", ref: "Which colour?", option: "Blue" })).status, 201);
  assert.strictEqual(JSON.parse(h.run("--feedback", "--follow")).length, 1, "a new answer ends the wait");
  // The hub keeps it open (it asked something back): the next wait does not end on it again.
  const follow = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--feedback", "--follow"], { stdio: "ignore" });
  t.after(() => follow.kill("SIGKILL"));
  await new Promise(r => setTimeout(r, 2500));
  assert.strictEqual(follow.exitCode, null, "still waiting");
  assert.strictEqual(h.feedback().length, 1, "a plain read still lists it");
});

test("a need is marked done and a blocked item takes the developer's words", async t => {
  const h = await hub(t, state({ needs: [{ text: "Put the secret into the N3 terminal." }], items: [item("N4", { status: "blocked" })] }));
  assert.strictEqual((await h.post({ kind: "need", ref: "Another need" })).status, 409);
  assert.strictEqual((await h.post({ kind: "need", ref: "Put the secret into the N3 terminal." })).status, 201);
  assert.strictEqual((await h.post({ kind: "blocked", ref: "N4" })).status, 400, "a blocked item needs words");
  assert.strictEqual((await h.post({ kind: "blocked", ref: "N4", text: "Use the staging key." })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.text]), [["need", "Put the secret into the N3 terminal.", undefined], ["blocked", "N4", "Use the staging key."]]);
  assert.throws(() => h.run("--answered", "not-an-id"), /no answer/);
  // A to-do that closes takes its answer with it: opened again under the same name, it starts without one.
  const [need, blocked] = h.feedback();
  h.write(state({ items: [item("N4", { status: "active" })] }));
  assert.deepStrictEqual(h.feedback(), []);
  h.write(state({ needs: [{ text: "Put the secret into the N3 terminal." }], items: [item("N4", { status: "blocked" })] }));
  assert.deepStrictEqual(h.feedback(), []);
  assert.match(h.run("--answered", need.id, blocked.id), /answered .*\nanswered /, "marking one that was retired meanwhile is fine");
});

test("the preview's dashboard has the answer controls in both locales, and Stable has none", () => {
  const canary = read("canary", "skills", "hub", "templates", "dashboard.html"), stable = read("skills", "hub", "templates", "dashboard.html");
  const keys = ["ansHow", "ansSay", "ansSayBlocked", "ansSayCode", "ansSend", "ansDone", "ansWalk", "ansMerge", "ansSent", "ansWait", "ansFail", "ansGone", "ansQuestions"];
  for (const k of keys) assert.strictEqual(canary.split(`${k}:`).length - 1, 2, `${k} in ko and en`);
  assert.match(canary, /\/answer`/);
  for (const text of [stable, read("skills", "hub", "templates", "sync.cjs")]) assert.doesNotMatch(text, /data-ans|\/answer|answers\//);
  const walk = read("canary", "skills", "hub", "references", "walkthrough.md");
  assert.match(walk, /^## Answers from the pages$/m);
  assert.match(walk, /A click is the developer's answer, as binding as the same words typed in the chat, a merge approval included/);
  assert.match(walk, /carries `chat: true`/);
  assert.match(walk, /`decision` with a `ref` of `CODE-<item-id>` \(`very-low`\)/);
  const page = read("canary", "skills", "hub", "templates", "walkthrough.html");
  for (const k of [' merge:"', 'confirmMerge:"', 'mergeSent:"']) assert.strictEqual(page.split(k).length - 1, 2, `${k} in ko and en`);
  assert.match(page, /\["very-low","low","medium"\]\.includes\(inbox\.level\)/);
  assert.match(read("canary", "skills", "hub", "SKILL.md"), /Do not use AskUserQuestion for them: its open menu holds your turn/);
});
