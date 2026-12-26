"use strict";
// todo-options, a part of Stable and of the preview: no to-do offers one button alone. Beside the approval of a walkthrough or a merge, and
// beside "done" on the developer's own task, stand a button that says not yet, the one that asks to explain, and a field for
// their own words. Those three reach the hub as a note on the to-do, a kind of its own that approves nothing. The dashboard's
// own script runs here in a stand-in window, over a hub folder whose sync runs.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd, wholeFetch } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), CANARY = path.join(ROOT, "canary/skills/hub"), STABLE = path.join(ROOT, "skills/hub");
const read = (hub, ...p) => fs.readFileSync(path.join(hub, ...p), "utf8");
const EN = "Not sure. Explain it more simply", KO = "잘 모르겠음. 더 자세히 쉽게 설명해줘";
const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "todo", phases: 0, base: "main", ...o });
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: o.items || [] }], workers: [], decisions: o.decisions || [], needs: [], log: [], ...o.top });

// A hub folder with the preview's sync.cjs in loop mode, and an `orca` and a `gh` on PATH that only record what they were asked.
async function hub(t, s) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-options-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "calls");
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
  fs.copyFileSync(path.join(CANARY, "templates/sync.cjs"), path.join(dir, "sync.cjs"));
  const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
  write(s);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0" };
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    // A gh the sync had started may still write its call here, so the removal tries again. atEnd, not t.after: a removal that
    // fails all the same does not keep the end of a test's second sync from running (#428).
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  const { port, token } = live().walk;
  const post = body => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST" }, res => { let text = ""; res.on("data", d => { text += d; }); res.on("end", () => resolve({ status: res.statusCode, why: (text ? JSON.parse(text) : {}).why })); });
    req.on("error", reject);
    req.end(JSON.stringify({ token, ...body }));
  });
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
  return { dir, write, live, post, run, feedback: () => JSON.parse(run("--feedback")), calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
}

// The dashboard's script over the files of that folder, or with `files` over a state alone: its to-do rows, a click on a
// button of one, and its next cycle.
async function open(h, { files, page = read(CANARY, "templates/dashboard.html") } = {}) {
  let busy = 0;
  const track = p => { const done = () => { busy--; }; busy++; p.then(done, done); return p; }, settle = async () => { for (let calm = 0; calm < 3; calm = busy ? 0 : calm + 1) await sleep(20); };
  const on = {}, ticks = [], el = () => ({ innerHTML: "", textContent: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false, append() {}, after() {} }), app = el();
  const ctx = { console, performance, setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout, fetch: (...a) => track(wholeFetch(...a)), AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {}, setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true }) };
  const source = name => files ? files[name] : fs.readFileSync(path.join(h.dir, name), "utf8");
  ctx.document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => k === "app" ? app : null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild: s => track(sleep(0)).then(() => { try { const text = source(s.src.split("?")[0]); if (text == null) throw 0; vm.runInContext(text, ctx); } catch { return s.onerror(); } s.onload(); }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const row = id => app.innerHTML.split(/<li(?: class="tn-[a-z]+")?>/).find(x => x.startsWith(`<span class="stub"><b>${id}</b>`)) || "";
  const buttons = id => [...row(id).matchAll(/<button type="button" class="opt ([a-z]*)" data-ans="(\d+)" data-opt="(\d+)"[^>]*><span>([^<]*)<\/span>/g)].map(m => ({ cls: m[1], ans: m[2], opt: m[3], text: m[4] }));
  return { row, buttons, type: (ans, value) => { for (const fn of on.input) fn({ type: "input", target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans }, elements: { t: { value } } } : null } }); }, drafts: () => vm.runInContext("Object.keys(DRAFT).length", ctx), press: (ans, opt, text = "") => { for (const fn of on.click) fn({ type: "click", preventDefault() {}, target: { closest: q => q === "button[data-ans][data-opt]" ? { dataset: { ans, opt } } : null } }); for (const fn of on.submit) fn({ type: "submit", preventDefault() {}, target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans: ans }, elements: { t: { value: text } }, classList: { add() {} }, closest: () => null } : null } }); return settle(); }, html: () => app.innerHTML, cycle: () => { for (const fn of ticks) fn(); return settle(); } };
}

const HEAD = "d4e5f6a", NEED = "Log in: the staging database";
const items = [item("N3", { status: "ready", pr: 7, head: HEAD, walkthrough: "N3-w1", walkApproved: "N3-w1" })];
// What the merge row shows of an item, as the page hashes it: a note carries it, as the approval does.
const hashOf = i => vm.runInNewContext(`${read(CANARY, "templates/dashboard.html").match(/^const shownHash = [^\n]*$/m)[0]}; shownHash`)({}, "merge", i), SHOWN = hashOf(items[0]);
const both = () => state({ items, top: { needs: [NEED] } });
const LIVE = { answers: [], walkReady: ["N2"], walk: { port: 4321, token: "a".repeat(32) }, workers: {}, prs: {} };
const over = (s, live = {}) => { const at = new Date().toISOString(); return { "state.js": `window.HUB_STATE = ${JSON.stringify(s)}`, "live.js": `window.HUB_LIVE = ${JSON.stringify({ at, stateAt: at, ...LIVE, ...live })}` }; };
const words = row => [...row.matchAll(/data-opt="\d+"[^>]*>(?:<span>)?([^<]*)/g)].map(m => m[1]);
const field = row => (row.match(/<textarea[^>]* placeholder="([^"]*)"/) || [])[1];

test("an approval and the developer's own task have three buttons and a field, in both locales", async () => {
  const s = lang => state({ items: [item("N2", { status: "walk", walkthrough: "N2-w1", reviewedDiff: "a".repeat(40) }), ...items], top: { needs: [NEED], lang } });
  const en = await open(null, { files: over(s("en")) }), ko = await open(null, { files: over(s("ko")) });
  assert.deepStrictEqual(["01", "N2", "N3"].map(id => words(en.row(id))), [["Done", "Cannot do it now", EN], ["Approve · open the PR", "Do not approve yet", EN], ["Merge N3", "Do not merge yet", EN]]);
  assert.deepStrictEqual(["01", "N2", "N3"].map(id => words(ko.row(id)).slice(1)), [["지금은 못 함", KO], ["아직 승인 안 함", KO], ["아직 병합 안 함", KO]]);
  for (const id of ["01", "N2", "N3"]) { assert.match(field(en.row(id)), /^Say why, or ask /); assert.match(field(ko.row(id)), /^이유나 질문 적기 /); }
  // Without a sync that takes answers there is no button at all, as before.
  const none = await open(null, { files: { "state.js": over(s("en"))["state.js"] } });
  for (const id of ["01", "N2", "N3"]) assert.deepStrictEqual(words(none.row(id)), []);
});

test("the row says which of the three is out", async () => {
  const said = async (o, id = "N3", ref = "merge:N3") => ((await open(null, { files: over(both(), { answers: [{ id: "a", at: Date.now(), kind: "note", ref, ...o }] }) })).row(id).match(/<div class="sent" role="status"[^>]*>([^<]*)/) || [])[1];
  assert.match(await said({ option: "no" }), /^Sent to the hub: Do not merge yet/);
  assert.match(await said({ option: "no", text: "Wait for QA" }), /^Sent to the hub: Do not merge yet · Wait for QA/);
  assert.match(await said({ explain: true }), new RegExp(`^Sent to the hub: ${EN}`));
  assert.match(await said({ text: "Why now?" }), /^Sent to the hub: Why now\?/);
  assert.match(await said({ option: "no" }, "01", "need:" + NEED), /^Sent to the hub: Cannot do it now/);
  assert.strictEqual(await said({ option: "no" }, "N3", "merge:N9"), undefined, "a note on another item");
});

test("not yet, explain and their own words reach the hub as a note, never as the approval", { timeout: 120000 }, async t => {
  const h = await hub(t, both()), note = (ref, more) => h.post({ kind: "note", ref, shownHash: SHOWN, ...more }).then(r => [r.status, r.why]);
  assert.deepStrictEqual(await note("merge:N3", {}), [400, undefined], "it says nothing");
  for (const option of ["yes", "Merge N3", true]) assert.deepStrictEqual(await note("merge:N3", { option, text: "Merge it" }), [400, undefined], String(option));
  assert.deepStrictEqual(await note("merge:N9", { option: "no" }), [409, "gone"], "no such to-do");
  for (const ref of ["N3", "merge:", "decision:N3", "blocked:N3", "note:merge:N3"]) assert.deepStrictEqual(await note(ref, { option: "no" }), [409, "gone"], ref);
  assert.deepStrictEqual(await note("merge:N3", { option: "no", shownHash: "0" }), [409, "changed"], "the row showed something else");
  assert.strictEqual((await note("merge:N3", { option: "no", head: HEAD }))[0], 201);
  assert.strictEqual((await note("need:" + NEED, { text: "  The account is locked  " }))[0], 201);
  const got = h.feedback();
  assert.deepStrictEqual(got.map(a => [a.kind, a.ref, a.option, a.text, a.head, a.pr]), [["note", "merge:N3", "no", undefined, undefined, undefined], ["note", "need:" + NEED, undefined, "The account is locked", undefined, undefined]]);
  assert.ok(!got.some(a => ["merge", "need", "walk"].includes(a.kind)), "nothing that reads an approval finds one");
  // One answer at a time: neither the approval nor a second note goes in until the hub handled this one, and then either does.
  const merge = () => h.post({ kind: "merge", ref: "N3", head: HEAD, shownHash: SHOWN }).then(r => [r.status, r.why]);
  assert.deepStrictEqual([await merge(), await note("merge:N3", { explain: true })], [[409, "sent"], [409, "sent"]]);
  h.run("--answered", got[0].id);
  assert.strictEqual((await merge())[0], 201);
  assert.deepStrictEqual(await note("merge:N3", { explain: true }), [409, "sent"], "nor a note beside an approval that is out");
  // The to-do closed: its note goes with it.
  h.write(state({ items }));
  assert.deepStrictEqual(h.feedback().filter(a => !a.closed).map(a => a.kind), ["merge"]);
});

test("a note counts only for what its row showed: a new head, or another walkthrough round, makes it stale", { timeout: 120000 }, async t => {
  const h = await hub(t, both());
  assert.strictEqual((await h.post({ kind: "note", ref: "merge:N3", text: "Why now?", shownHash: SHOWN })).status, 201);
  assert.strictEqual(h.feedback()[0].stale, undefined);
  h.write(state({ items: [{ ...items[0], head: "e5f6a7b" }], top: { needs: [NEED] } }));
  assert.strictEqual(h.feedback()[0].stale, "what the merge row showed changed");
  const walk = { status: "walk", walkthrough: "N2-w1", reviewedDiff: "a".repeat(40) }, g = await hub(t, state({ items: [item("N2", walk)] })), post = o => g.post({ kind: "note", ref: "walk:N2", explain: true, round: "N2-w1", diff: walk.reviewedDiff, ...o }).then(r => [r.status, r.why]);
  for (const o of [{ round: "N2-w2" }, { round: undefined }, { diff: "b".repeat(40) }]) assert.deepStrictEqual(await post(o), [409, "changed"]);
  assert.strictEqual((await post({}))[0], 201);
  await until("live.js to list it", () => g.live().answers.length);
  assert.deepStrictEqual(g.live().answers.map(a => [a.kind, a.ref, a.explain]), [["note", "walk:N2", true]]);
  g.write(state({ items: [item("N2", { ...walk, walkthrough: "N2-w2" })] }));
  assert.strictEqual(g.feedback()[0].stale, "the walkthrough round or the reviewed code changed");
  await until("live.js to drop the stale one", () => !g.live().answers.length); // so the row of the new round takes an answer
});

test("an approval or a note that went stale never comes back over the later word", { timeout: 120000 }, async t => {
  // The hub's text of what the merge sets off changes and comes back, so what went stale would fit the row again.
  const ready = ext => ({ ...items[0], ext }), put = ext => state({ items: [ready(ext)] }), live = h => h.feedback().filter(a => !a.closed).map(a => [a.kind, a.stale]);
  const merge = ext => ({ kind: "merge", ref: "N3", head: HEAD, shownHash: hashOf(ready(ext)) }), no = ext => ({ kind: "note", ref: "merge:N3", option: "no", shownHash: hashOf(ready(ext)) });
  for (const [first, then, kind] of [[merge, no, "note"], [no, merge, "merge"]]) {
    const h = await hub(t, put("A"));
    assert.strictEqual((await h.post(first("A"))).status, 201);
    h.write(put("B"));
    assert.strictEqual((await h.post(then("B"))).status, 201);
    assert.deepStrictEqual(live(h), [[kind, undefined]], "the later word alone");
    h.write(put("A"));
    assert.deepStrictEqual(live(h).map(a => a[0]), [kind], "and the earlier one stays out");
  }
});

test("the longest text of a task takes a note as it takes done", { timeout: 120000 }, async t => {
  const need = "x".repeat(2000), h = await hub(t, state({ items, top: { needs: [need] } }));
  assert.strictEqual((await h.post({ kind: "note", ref: "need:" + need, option: "no" })).status, 201);
});

test("what stands in the field goes with the row they chose, the approval too", { timeout: 120000 }, async t => {
  for (const [k, kind, text] of [[1, "note", "Wait for QA"], [2, "note", "Wait for QA"], [0, "merge", "Wait for QA"]]) {
    const h = await hub(t, both()), page = await open(h), all = [...page.row("N3").matchAll(/data-ans="(\d+)" data-opt="(\d+)"/g)];
    page.type(all[k][1], "  Wait for QA ");
    await page.press(all[k][1], all[k][2], "  Wait for QA ");
    const [a] = await until("the answer", () => { const f = h.feedback(); return f.length && f; });
    assert.deepStrictEqual([a.kind, a.text], [kind, text]);
    assert.strictEqual(page.drafts(), 0);
  }
});

test("a row they chose and sent goes out: the approval as the approval, and the two others as a note", { timeout: 120000 }, async t => {
  for (const [k, kind, ref, more] of [[0, "merge", "N3", { head: HEAD }], [1, "note", "merge:N3", { option: "no" }], [2, "note", "merge:N3", { explain: true }]]) {
    const h = await hub(t, both()), page = await open(h), all = [...page.row("N3").matchAll(/data-ans="(\d+)" data-opt="(\d+)"/g)];
    await page.press(all[k][1], all[k][2]);
    const [a] = await until("the answer", () => { const f = h.feedback(); return f.length && f; });
    assert.deepStrictEqual([a.kind, a.ref], [kind, ref]);
    for (const [name, v] of Object.entries(more)) assert.strictEqual(a[name], v, name);
  }
});

test("the hub is told that a note approves nothing", () => {
  const text = read(CANARY, "references/walkthrough.md"), row = text.split("\n").find(l => l.startsWith("| `note` |"));
  assert.match(row, /`walk:<item-id>`, `merge:<item-id>`, or `need:<the row's text>`/);
  assert.match(row, /It approves nothing: never take it as the walkthrough's approval, the merge approval, or the task done/);
  assert.match(row, /but for words that approve or say done: they do not count here/);
  assert.match(text, /^- \*\*A note beside an approval\.\*\* .*`void` a decision that says `approved`.*the later `at` holds\.$/m);
  assert.match(text, /^- \*\*No button alone\.\*\* .*of that row, only its first button approves or says done\.$/m);
});

// A file of the preview without what the packager writes into it for its channel: what is left is Stable's.
const unmark = text => text.replace(/\n<style>#vc\{.*\n<div id="vc">.*/, "").replaceAll("vera-canary", "vera").replaceAll("VERA_CANARY", "VERA").replace("main/canary/", "main/").replace(/(const OWN_VERSION = )".*"/, '$1""');
test("Stable has the same buttons there, and its sync takes the same note", () => {
  assert.match(read(STABLE, "templates/dashboard.html"), /ansNo[^]*kind: "note"/);
  assert.match(read(STABLE, "templates/sync.cjs"), /KINDS\.push\("note"\)/);
  assert.match(read(STABLE, "references/walkthrough.md"), /\| `note` \|/);
  for (const name of ["templates/dashboard.html", "templates/sync.cjs", "references/walkthrough.md"]) assert.ok(unmark(read(CANARY, name)) === read(STABLE, name), `${name}: the two differ by the channel's names alone`);
});
