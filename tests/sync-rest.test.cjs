"use strict";
// Keeps true: the sync of a hub at rest asks Orca in every 4th look and GitHub in every 20th, and each sign of work puts that back (#1028). On both copies, over an `orca` and a `gh` that
// add a letter to one log for each question: P `orca worktree ps`, S a message to the hub, G `gh pr view`. T is a look of the loop, which asks for state.js in each. So no test measures time.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const { until, atEnd, shownNow } = require("./helpers.cjs");

const COPIES = { Stable: "skills/hub/templates", Canary: "canary/skills/hub/templates" };
const both = (title, fn) => test(title, { concurrency: 2, timeout: 180000 }, async t => { await Promise.all(Object.keys(COPIES).map(name => t.test(name, s => fn(s, COPIES[name])))); });

// A hub whose one worker ended its turn, whose pull request is green and whose session waits. says(o): what Orca and GitHub answer from now on.
async function hub(t, root, { cycle = 100, ...state } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-rest-"))), dir = path.join(top, "hub"), at = name => path.join(top, name), log = at("log");
  const put = (to, text, mode = 0o644) => { fs.writeFileSync(to + ".tmp", text, { mode }); fs.renameSync(to + ".tmp", to); };
  const row = (address, o) => ({ address, paneKey: "tab:" + address, hasLivePty: true, state: "done", stateStartedAt: 1000, updatedAt: 1000, mainAgent: { state: o?.state || "done", stateStartedAt: 1000 }, ...o });
  const says = ({ worker, session, messages = [], check = "COMPLETED" } = {}) => {
    const all = { ps: { worktrees: [{ path: "/w/hub", agents: [row("term_hub", session)] }, { path: "/w/n1", agents: [row("term_n1", worker)] }] }, "run-show": { run: { id: "run_1", coordinator_handle: "term_hub" } },
      "worker-list": { workers: [] }, "task-list": { tasks: [] }, inbox: { messages }, send: {} };
    for (const [name, result] of Object.entries(all)) put(at(name), JSON.stringify({ result, _meta: { runtimeId: "o1" } }));
    put(at("pr"), JSON.stringify({ state: "OPEN", mergeStateStatus: "CLEAN", headRefOid: "abc", statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: check, conclusion: check === "COMPLETED" ? "SUCCESS" : "" }] }));
  };
  const S = { v: 2, runtime: "orca", runId: "run_1", lang: "en", title: "T", hubWorktree: "/w/hub", autonomy: "high", log: [], needs: [], lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "One", status: "pr", phases: 6, pr: 7 }] }],
    workers: [{ item: "N1", path: "/w/n1", tone: "active" }], decisions: [{ id: "K1", status: "open", text: "Ten or twenty?", options: ["Ten", "Twenty"] }], ...state };
  const write = more => put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(Object.assign(S, more))};\n`);
  fs.mkdirSync(dir), fs.mkdirSync(at("bin"));
  put(at("bin/orca"), `#!/bin/sh\ncase $2 in ps) printf P >> "${log}";; send) printf S >> "${log}";; esac\nexec cat "${top}/$2"\n`, 0o755);
  put(at("bin/gh"), `#!/bin/sh\nprintf G >> "${log}"\nexec cat "${top}/pr"\n`, 0o755);
  put(at("looks.cjs"), `const fs = require("fs"), exists = fs.existsSync; fs.existsSync = file => { if (String(file).endsWith("hub/state.js")) fs.appendFileSync(${JSON.stringify(log)}, "T"); return exists(file); };`);
  for (const f of ["sync.cjs", "dashboard.html"]) fs.copyFileSync(path.join(__dirname, "..", root, f), path.join(dir, f));
  says(), write();
  const p = spawn(process.execPath, ["--require", at("looks.cjs"), path.join(dir, "sync.cjs")], { stdio: "ignore", env: { ...process.env, PATH: [at("bin"), "/usr/bin", "/bin"].join(path.delimiter), VERA_CYCLE_MS: String(cycle), VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: top, VERA_CACHE_DIR: at("cache") } });
  atEnd(t, async () => { p.kill("SIGKILL"); await until("the sync to exit", () => p.signalCode || p.exitCode !== null); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const live = () => { const ctx = { window: {} }; try { vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); } catch {} return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE || {})); };
  // The number of the look in which each question of one kind was asked, from the look `from` on.
  const read = () => fs.readFileSync(log, "utf8"), looks = () => read().split("T").length - 1, asked = (kind, from = 0) => { let n = 0; const out = []; for (const c of read()) { if (c === "T") n++; else if (c === kind && n >= from) out.push(n); } return out; };
  const gaps = (kind, from) => asked(kind, from).slice(1).map((n, k, all) => n - (k ? all[k - 1] : asked(kind, from)[0]));
  const rests = () => until("the hub to rest", () => gaps("P").slice(-2).join() === "4,4").catch(() => assert.fail("it never rests: " + gaps("P").slice(-12)));
  const answer = () => { const { port, token } = live().walk; return fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", body: JSON.stringify({ token, kind: "decision", ref: "K1", option: "Ten", shownHash: shownNow(dir, { kind: "decision", ref: "K1" }) }) }).then(r => assert.ok(r.ok, String(r.status))); };
  await until("the pages' server", () => live().walk);
  return { dir, says, write, looks, asked, gaps, rests, answer, read };
}

both("a hub at rest is asked about in every 4th look and its pull request in every 20th, and on the Claude app, where nothing but files is read, GitHub alone is asked less", async (t, root) => {
  const h = await hub(t, root), app = await hub(t, root, { runtime: "claude-app" });
  await h.rests();
  const from = h.looks(), since = app.looks();
  await until("60 looks", () => h.looks() > from + 62 && app.looks() > since + 62);
  assert.deepEqual([...new Set(h.gaps("P", from))], [4], "the looks between two passes");
  assert.deepEqual([...new Set(h.gaps("G", from))], [20], "and between two questions to GitHub");
  assert.deepEqual([...new Set(app.gaps("G", since))], [20], "on the Claude app");
});

both("each sign of work brings a pass in every look back, and the hub rests again once it is over", async (t, root) => {
  const h = await hub(t, root), message = { id: "msg_1", sequence: 1, type: "ask", from_handle: "term_n1", subject: "N1: which one?", body: "", created_at: new Date().toISOString(), payload: "{}" };
  const SIGNS = [["a worker that moves", { worker: { state: "working" } }], ["a worker at a prompt", { worker: { state: "waiting", agentWait: { source: "permission", since: 1000 } } }], ["the hub in its own turn", { session: { state: "working", updatedAt: Date.now() + 1e7 } }],
    ["a message", { messages: [message] }], ["an answer on the page", h.answer, true], ["a state.js that changed", () => h.write({ updatedAt: "2027-01-02 10:00" }), true], ["a check that runs", { check: "IN_PROGRESS" }]];
  for (const [why, sign, file] of SIGNS) {
    await h.rests();
    const before = h.looks();
    if (typeof sign === "function") await sign(); else h.says(sign);
    const seen = h.looks();
    const first = await until(`a pass after ${why}`, () => h.asked("P", before + 1)[0]);
    if (file) assert.ok(first <= seen + 1, `${why}: the next look after ${seen} makes a pass, and it was ${first}`);
    if (why === "a state.js that changed") continue; // nothing waits in it: one pass
    if (why === "a check that runs") await until("GitHub's answer", () => h.asked("G", before + 1).length);
    const from = why === "a check that runs" ? h.asked("G", before + 1)[0] : first + 4; // Orca's own signs come with the first pass after them
    await until(`passes after ${why}`, () => h.looks() > from + 7);
    assert.deepEqual([...new Set(h.gaps("P", from))], [1], why);
    if (why === "an answer on the page") { for (const f of fs.readdirSync(path.join(h.dir, "answers"))) fs.rmSync(path.join(h.dir, "answers", f)); }
    h.says();
  }
  await h.rests();
});

both("a worker that only waits for the hub's answer lets the hub rest", async (t, root) => {
  const h = await hub(t, root);
  h.says({ worker: { state: "working", toolName: "Bash", toolInput: "orca orchestration ask --resume msg_1 --timeout-ms 540000" } });
  await h.rests();
});

both("an answer on the page of a hub at rest wakes the hub at once, and a lookAgain with the first pass after its time", async (t, root) => {
  const h = await hub(t, root, { cycle: 5000 }), before = h.read(); // rests from its second look on, which wrote where the page sends
  await h.answer();
  await until("the message to the hub", () => h.read().slice(before.length).includes("S"));
  assert.doesNotMatch(h.read().slice(before.length).split("S")[0], /P/, "it waited for no pass");
  const look = at => ({ lookAgain: { at: new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 23), why: "CI" } }), g = await hub(t, root, look(Date.now() + 3600000));
  await g.rests();
  const due = Date.now() + 2000; g.write(look(due)); // only now: past its time the hub does not rest, and a slow machine gets there first
  await until("its time", () => Date.now() >= due);
  const passes = g.asked("P").length;
  await until("the message to the hub", () => g.asked("S").length);
  assert.ok(g.asked("P").length <= passes + 3, `${g.asked("P").length - passes} passes after its time`);
});

test("the longest time between two passes of a hub at rest is below what each reader of live.js takes for a sync that stopped", () => {
  for (const [name, root] of Object.entries(COPIES)) {
    const read = (file, re) => Number(fs.readFileSync(path.join(__dirname, "..", root, file), "utf8").match(re)?.[1]), sync = re => read("sync.cjs", re);
    const longest = sync(/CYCLE_MS = Number\(process\.env\.VERA_CYCLE_MS\) \|\| (\d+)/) * sync(/REST_EVERY = (\d+)/) + sync(/CALL = \{ timeout: Number\(process\.env\.VERA_CALL_MS\) \|\| (\d+)/);
    assert.ok(longest < read("dashboard.html", /SYNC_STALE_MIN = (\d+)/) * 60000, `${name}: the dashboard, with ${longest} ms`);
    assert.ok(longest < read("../scripts/startcheck.cjs", /LIVE_MS = (\d+)/), `${name}: startcheck.cjs`);
    assert.ok(longest < sync(/NAP_MS = Number\(process\.env\.VERA_NAP_MS\) \|\| (\d+) \* 60000/) * 60000, `${name}: a computer that slept`);
  }
});
