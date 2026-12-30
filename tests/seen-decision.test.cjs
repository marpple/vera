"use strict";
// The button under a stage review's record that the hub decided alone (CUT-<k> with by: "hub"): the developer says that they saw it,
// which reaches the hub as an answer of the kind "seen", and the hub takes the sentence out of `summary` and notes `seen` on the
// record (references/staging.md, "What you decided alone"). It is no approval and closes no to-do. The page's part is drawn with
// page.cjs, the sync's part runs over a hub folder with a fake `orca`, both in each copy.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until, atEnd } = require("./helpers.cjs");
const { draw, DASHBOARDS } = require("./page.cjs");

const cut = (n, o) => ({ id: "CUT-" + n, by: "hub", status: "answered", verdict: "keep", count: 17, limit: 20, text: `Record ${n}`, answer: "Stays here", items: [], ...o });
const LONE = { id: "P3", by: "hub", status: "answered", text: "Short text?", answer: "Short" };
const SAY = { en: { go: "I have seen this", sent: "The hub has been told" }, ko: { go: "확인했습니다", sent: "허브에 알렸습니다" } };

for (const file of DASHBOARDS) {
  const buttons = p => [...p.html().matchAll(/<button[^>]*data-seen="([^"]*)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]);
  const press = (p, ref) => p.press({ "[data-seen]": { dataset: { seen: ref } } });
  const seen = p => p.posts.filter(x => x.body && x.body.kind === "seen");

  test(`${file}: only a stage review's record that the hub decided alone has the button, until it is noted as seen`, async () => {
    const decisions = [cut(1), cut(2, { seen: true }), cut(3, { by: undefined }), cut(4, { status: "open", options: ["Yes", "No"] }), cut(5, { verdict: "base" }), LONE];
    for (const lang of ["en", "ko"]) assert.deepStrictEqual(buttons(await draw(file, { state: { lang, autonomy: "high", decisions } })), [["CUT-1", SAY[lang].go]], lang);
    // Nobody to tell: a closed hub, no sync, or one that takes no answers.
    for (const [why, o] of [["closed", { state: { decisions, closed: true } }], ["no live.js", { state: { decisions }, live: null }], ["a sync that takes no answers", { state: { decisions }, live: { walk: null } }]])
      assert.deepStrictEqual(buttons(await draw(file, o)), [], why);
  });

  test(`${file}: a record that waits to be seen stands before the newer decisions of the hub, so that the fold never hides its button`, async () => {
    const newer = Array.from({ length: 7 }, (_, n) => ({ ...LONE, id: `P${n + 1}` })), ids = p => [...p.html().split('id="decided"')[1].matchAll(/<span class="did">([^<]*)</g)].map(m => m[1]);
    const p = await draw(file, { state: { autonomy: "high", decisions: [cut(1), cut(2), ...newer] } }), late = ["P7", "P6", "P5", "P4", "P3", "P2", "P1"];
    assert.deepStrictEqual(ids(p).slice(0, 9), ["CUT-2", "CUT-1", ...late]);
    p.set({ live: { answers: [{ id: "x", at: Date.now(), kind: "seen", ref: "CUT-1", late: true }] } });
    await p.tick();
    assert.deepStrictEqual(ids(p).slice(0, 9), ["CUT-2", "CUT-1", ...late], "the row stays where they pressed it");
    p.set({ state: { autonomy: "high", decisions: [cut(1, { seen: true }), cut(2, { seen: true }), ...newer] }, live: { answers: [] } });
    await p.tick();
    assert.deepStrictEqual(ids(p).slice(0, 9), [...late, "CUT-2", "CUT-1"], "noted: by age again");
  });

  test(`${file}: a press says so once, and the row says that the hub has been told until the hub noted it`, async () => {
    for (const lang of ["en", "ko"]) {
      const state = { lang, autonomy: "high", decisions: [cut(1), cut(2)] };
      const p = await draw(file, { state, fetch: () => ({ ok: true, status: 201, json: async () => ({ id: "x" }) }) });
      press(p, "CUT-1");
      press(p, "CUT-1");
      await p.settle();
      assert.deepStrictEqual(seen(p).map(x => [x.method, x.body.ref, Object.keys(x.body).sort()]), [["POST", "CUT-1", ["kind", "ref", "token"]]]);
      assert.deepStrictEqual([buttons(p).map(b => b[0]), p.html().split(SAY[lang].sent).length - 1], [["CUT-2"], 1]);
      // Another tab, or this one opened again: live.js lists the answer.
      const other = await draw(file, { state, live: { answers: [{ id: "x", at: Date.now(), kind: "seen", ref: "CUT-2" }] } });
      assert.deepStrictEqual([buttons(other).map(b => b[0]), other.html().split(SAY[lang].sent).length - 1], [["CUT-1"], 1]);
      p.set({ state: { ...state, decisions: [cut(1, { seen: true }), cut(2)] } });
      await p.tick();
      assert.ok(!p.html().includes(SAY[lang].sent), "noted: the row is a record like the others");
    }
  });

  test(`${file}: a press that fails says so and can be made again`, async () => {
    let reply = { ok: false, status: 500, json: async () => ({}) };
    const p = await draw(file, { state: { decisions: [cut(1)] }, fetch: () => reply });
    press(p, "CUT-1");
    await p.settle();
    assert.match(p.html(), /<div class="said fail" role="alert">/);
    assert.deepStrictEqual(buttons(p), [["CUT-1", SAY.en.go]]);
    reply = { ok: false, status: 409, json: async () => ({ why: "sent" }) }; // the hub holds it already, from another tab
    press(p, "CUT-1");
    await p.settle();
    assert.deepStrictEqual([buttons(p), p.html().includes(SAY.en.sent), p.html().includes('class="said fail"')], [[], true, false]);
  });
}

for (const channel of [".", "canary"]) {
  const SYNC = path.join(__dirname, "..", channel, "skills", "hub", "templates", "sync.cjs");
  const state = (...decisions) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "high", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main" }] }], workers: [], decisions, needs: [], log: [] });
  // The hub folder with its sync in the loop, and an `orca` and a `gh` that only record what they were asked.
  async function hub(t, s) {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "seen-decision-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "calls");
    for (const d of [dir, bin]) fs.mkdirSync(d);
    for (const name of ["orca", "gh", "osascript"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
    fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
    const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
    write(s);
    const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "60", VERA_UPDATE_CHECK: "0" };
    const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
    const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" }), gone = () => kid.exitCode !== null || kid.signalCode !== null;
    atEnd(t, async () => { if (!gone()) kid.kill("SIGKILL"); await until("the sync to exit", gone); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
    await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
    const post = (ref, o = {}) => new Promise((resolve, reject) => {
      const { port, token } = live().walk, req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST" }, res => {
        let text = "";
        res.on("data", d => { text += d; }).on("end", () => resolve([res.statusCode, text ? JSON.parse(text).why : undefined]));
      });
      req.on("error", reject);
      req.end(JSON.stringify({ token, kind: "seen", ref, ...o }));
    });
    const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
    return { live, post, run, write, feedback: () => JSON.parse(run("--feedback")), calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
  }

  test(`${channel}: that the developer saw a record reaches the hub once, and is over when the hub noted it`, async t => {
    const h = await hub(t, state(cut(1)));
    assert.deepStrictEqual(await h.post("CUT-1", { text: "Move them back", option: "Yes" }), [201, undefined]);
    assert.deepStrictEqual(await h.post("CUT-1"), [409, "sent"]);
    const [a, ...more] = h.feedback();
    assert.deepStrictEqual([more, a.action, a.kind, a.ref, a.text, a.option, a.stale], [[], "answer", "seen", "CUT-1", undefined, undefined, undefined], "that they saw it, and nothing else");
    await until("the answer in live.js", () => h.live().answers.some(x => x.kind === "seen" && x.ref === "CUT-1"));
    await until("the hub to be told", () => /orchestration send --to run:run_1 --type question --subject CUT-1: page answer /.test(h.calls()));
    h.write(state(cut(1, { seen: true })));
    await until("live.js without the answer", () => !h.live().answers.length);
    assert.deepStrictEqual([h.feedback(), await h.post("CUT-1")], [[], [409, "gone"]]);
  });

  test(`${channel}: nothing else can be said to be seen, and it answers no decision`, async t => {
    const h = await hub(t, state(cut(1, { by: undefined }), cut(2, { status: "open", options: ["Yes", "No"] }), cut(3, { verdict: "base" }), LONE, { id: "STAGE-REVIEW", by: "hub", status: "answered", text: "x" }));
    for (const ref of ["CUT-1", "CUT-2", "CUT-3", "CUT-9", "P3", "STAGE-REVIEW", "N1"]) assert.deepStrictEqual(await h.post(ref), [409, "gone"], ref);
    assert.deepStrictEqual(h.feedback(), []);
  });

  test(`${channel}: the hub is told what the answer means, and what it does then`, () => {
    const read = f => fs.readFileSync(path.join(__dirname, "..", channel, "skills", "hub", ...f.split("/")), "utf8");
    const row = read("references/walkthrough.md").split("\n").find(l => l.startsWith("| `seen` |")) || "";
    assert.match(row, /\*\*I have seen this\*\*/);
    assert.match(row, /approves nothing and takes nothing back/);
    assert.match(row, /\[staging\.md\]\(staging\.md\), "What you decided alone"/);
    const alone = read("references/staging.md").split("### What you decided alone")[1].split("\n### ")[0];
    assert.match(alone, /until the developer presses \*\*I have seen this\*\* under the record/);
    assert.match(alone, /sets `seen: true` on the record: the button then leaves the page\. On a press, set it also when the sentence is gone already\./);
    assert.match(read("templates/state.js"), /\/\/   seen: true on one with by: "hub"/);
    assert.match(read("references/dashboard.md"), /Your own `CUT-<k>` stands first, with \*\*I have seen this\*\*\./);
  });
}
