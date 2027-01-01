"use strict";
// What an agent said last, as `sync.cjs` writes it into `live.js` for the HUB card and the items' cards: plain text, without the marks of
// its Markdown, and cut only after they are gone. In both copies, on each way the words come in: Orca's row of the hub's session and of a
// worker, `worker-read` for a worker in its turn, and a Claude app worker's transcript. Of a turn that runs it is the first sentence, and none
// with an address or a commit hash. The page shows a worker's words only while it is at work, and then says in its own what stopped it.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { draw, item, DASHBOARDS } = require("./page.cjs");

const LONG = "https://github.com/acme/app/pull/" + "9".repeat(180);
// [what was written, what the card says]
const WORDS = [
  ["[#249](https://github.com/acme/app/pull/249) is merged, and `N2` starts.", "#249 is merged, and N2 starts."],
  [`[#9](${LONG}) waits for **your** answer.`, "#9 waits for your answer."], // the address alone is longer than what a card gets
  ["**[`main`](https://a.b/c_(d) \"The branch\")**는 *그대로*입니다.", "main는 그대로입니다."],
  ["## ***Done***: ~~three~~ _two_ of ``a `b` c``", "Done: three two of a `b` c"],
  ["> ![A chart](a.png) shows <https://a.b/c>", "A chart shows https://a.b/c"],
  ["- N1 is in review", "N1 is in review"],
  ["```\nnode --test\n```", "node --test"],
  // Not a mark: a name, a product, a path pattern, brackets, and what stands in code.
  ["read_me_first, __init__.py and _id: 2 * 3 * 4, **/*.cjs, tests/*.cjs, *.md, a[0] (see it), [x] done", null],
  ["`**kept**` and `[a](b)`, one ` alone", "**kept** and [a](b), one ` alone"],
  ["회의_기록_정리.md, dist/**, build/** and tests/**", null],
  ["COUNT(*), SUM(*), handlers[i](event) and gh pr create *--body-file $*", null],
  ["**`skills/**` only** changed, see [the notes](docs/notes.md) and [below](#next)", "skills/** only changed, see the notes and below"],
  ["2**10 rows are read by f(**kwargs), a *star\nand _one\n\n**Done** and *so* on_", "2**10 rows are read by f(**kwargs), a *star and _one Done and so on_"], // no mark spans two lines
  ["**Stable**/**Canary**, dist/**/a.js or [MIT](LICENSE), [a](<my doc.md>), handlers[name](event.target)", "Stable/Canary, dist/**/a.js or MIT, a, handlers[name](event.target)"],
  ["2**10, 3**2 and **Done**, f(**kwargs) and (**so** on), 값은**9**, **a *b* c** and **d**", "2**10, 3**2 and Done, f(**kwargs) and (so on), 값은9, a b c and d"],
  ["src/*/**, lib/*/** and **a\nb** or *c\nd*", "src/*/**, lib/*/** and **a b** or *c d*"],
  ["1. ```sh\n   rg '*a*'\n   ```\n   **ran**", "rg '*a*' ran"],
  ["As asked:\n~~~js\n# rg '*foo*' _a_\n- x = a[0](y.z)\n~~~\n## **Done**", "As asked: # rg '*foo*' _a_ - x = a[0](y.z) Done"], // code in a fence is no Markdown
  ["API Error: 529 {\"type\":\"overloaded_error\"}", null]
].map(([text, plain]) => [text, plain ?? text]);
const LIMIT = "You've hit your weekly limit. See [the usage page](https://a.b/c).", LIMIT_SAY = "You've hit your weekly limit. See the usage page.";
// [what a worker wrote in a turn that runs, what live.js holds of it]
const PR = "https://github.com/acme/app/pull/268", RUNNING = [
  [`The tests pass. PR: ${PR}. CI is green at 6d7eaf9.`, "The tests pass."], ["Reading the **spec**", "Reading the spec"],
  [`I read [the review](${PR}) now.`, "I read the review now."], [`I read ${PR} now.`, null], ["See http://localhost:3000/a for it.", null],
  ["Rebased onto 6d7eaf9 and pushed.", null], [`Pushed ${"6d7eaf9012".repeat(4)} to ${PR}`, null],
  ["word ".repeat(37) + PR, null], ["word ".repeat(39) + "6d7eaf9012", null], ["word ".repeat(60), "word ".repeat(40)], // an address and a hash that the cut would halve
  ["On 2026-12-31 (20261231) the 1234567 notes of #738 went into facade-2.cjs", null]
].map(([text, said], i, all) => [text, i === all.length - 1 ? text : said]);

for (const channel of [".", "canary"]) {
  const SYNC = path.join(__dirname, "..", channel, "skills", "hub", "templates", "sync.cjs");
  // A hub folder after one cycle: its live.js. orca: what each subcommand answers, or "<subcommand>-<dispatch>" for one worker. files: the transcripts, by worktree.
  const live = (t, state, orca = {}, files = {}) => {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agent-words-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin");
    t.after(() => fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 }));
    for (const d of [dir, bin]) fs.mkdirSync(d);
    for (const [name, answer] of Object.entries(orca)) fs.writeFileSync(path.join(bin, name + ".json"), JSON.stringify(answer));
    fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\nf="${bin}/$2-$4.json"\n[ -f "$f" ] || f="${bin}/$2.json"\n[ -f "$f" ] && cat "$f" || echo '{}'\n`, { mode: 0o755 });
    for (const [worktree, lines] of Object.entries(files)) {
      const to = path.join(top, worktree.replace(/[^A-Za-z0-9]/g, "-"));
      fs.mkdirSync(to);
      fs.writeFileSync(path.join(to, "t.jsonl"), lines.map(l => JSON.stringify(l) + "\n").join(""));
    }
    fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, lanes: [], ...state })};\n`);
    execFileSync(process.execPath, [path.join(dir, "sync.cjs"), "--once"], { env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_TRANSCRIPTS: top, VERA_UPDATE_CHECK: "0" }, stdio: "pipe" });
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx);
    return ctx.window.HUB_LIVE;
  };
  const at = Date.UTC(2026, 11, 24, 8), workers = WORDS.map((_, i) => ({ item: "N" + i, path: "/w/" + i, tone: "active" }));
  const agent = (address, lastAssistantMessage, state = "done") => ({ address, state, stateStartedAt: at, updatedAt: at, mainAgent: { state, stateStartedAt: at }, lastAssistantMessage, agentWait: null });
  const says = (l, n = workers.length) => workers.slice(0, n).map(w => l.workers[w.item].say);

  test(`${channel}: a worker's last message, from Orca and from its transcript, is shown as plain text`, t => {
    const ps = { result: { worktrees: WORDS.map(([text], i) => ({ path: "/w/" + i, agents: [agent("t" + i, text)] })) } };
    assert.deepStrictEqual(says(live(t, { workers }, { ps })), WORDS.map(([, plain]) => plain.replace(/\s+/g, " ")));
    const files = Object.fromEntries(WORDS.map(([text], i) => ["/w/" + i, [{ type: "assistant", timestamp: new Date(at).toISOString(), message: { stop_reason: "end_turn", content: [{ type: "text", text }] } }]]));
    assert.deepStrictEqual(says(live(t, { runtime: "claude-app", workers }, {}, files)), WORDS.map(([, plain]) => plain.replace(/\s+/g, " ")), "on the Claude app");
  });

  test(`${channel}: what worker-read gives of a worker in its turn is shown as plain text`, t => {
    const [text, plain] = WORDS[1], one = [{ ...workers[0], dispatch: "ctx_1" }];
    const l = live(t, { workers: one }, { ps: { result: { worktrees: [{ path: "/w/0", agents: [agent("t0", "", "working")] }] } }, "worker-read": { transcript: { messages: [{ role: "assistant", blocks: [{ type: "text", text }] }] } } });
    assert.strictEqual(l.workers.N0.say, plain);
  });

  test(`${channel}: of a turn that runs, live.js holds the first sentence, and none with an address or a commit hash`, t => {
    const n = RUNNING.length, said = RUNNING.map(([, say]) => say), read = text => ({ transcript: { messages: [{ role: "assistant", blocks: [{ type: "text", text }] }] } });
    const all = workers.slice(0, n).map((w, i) => ({ ...w, dispatch: "ctx_" + i })), reads = Object.fromEntries(RUNNING.map(([text], i) => ["worker-read-ctx_" + i, read(text)]));
    assert.deepStrictEqual(says(live(t, { workers: all }, { ps: { result: { worktrees: all.map((w, i) => ({ path: w.path, agents: [agent("t" + i, "", "working")] })) } }, ...reads }), n), said);
    // A subagent or a command in the background goes on after the agent's own turn: the row works, with or without an answer of worker-read.
    const ps = { result: { worktrees: all.map((w, i) => ({ path: w.path, agents: [{ ...agent("t" + i, RUNNING[i][0]), state: "working" }] })) } };
    for (const answer of [{}, reads]) assert.deepStrictEqual(says(live(t, { workers: all }, { ps, ...answer }), n), said, "after its own turn");
    const files = Object.fromEntries(RUNNING.map(([text], i) => ["/w/" + i, [{ type: "assistant", timestamp: new Date(at).toISOString(), message: { stop_reason: "tool_use", content: [{ type: "text", text }] } }]]));
    assert.deepStrictEqual(says(live(t, { runtime: "claude-app", workers: all }, {}, files), n), said, "on the Claude app");
  });

  test(`${channel}: live.js says that an error or a usage limit ended a worker's turn`, t => {
    const failed = (error, message) => ({ ...agent("t", ""), mainAgent: { state: "done", stateStartedAt: at, outcome: "failure", failure: { error, message } } });
    // Orca drops how the turn ended after a while: only then its last words tell. A worker's report about an error or a limit is none.
    const reports = ["API Error responses now carry a code, and the tests pass.", "You've hit your limit message is now translated.", "API Error: 529 is what the page shows now."], well = text => ({ ...agent("t", text), mainAgent: { state: "done", stateStartedAt: at, outcome: "success" } });
    const rows = [[failed("rate_limit", LIMIT), "limit"], [failed("server_error", "529"), "error"], [agent("t", LIMIT), "limit"], [agent("t", "API Error: 529 Overloaded"), "error"], [agent("t", "The API Error: 529 is handled."), undefined], [{ ...failed("server_error", "529"), state: "working", mainAgent: { state: "working", outcome: "failure" } }, undefined],
      ...reports.map(text => [well(text), undefined]), [agent("t", reports[0]), undefined], [agent("t", "API Error (529): Overloaded"), "error"]];
    const l = live(t, { workers: workers.slice(0, rows.length) }, { ps: { result: { worktrees: rows.map(([a], i) => ({ path: "/w/" + i, agents: [a] })) } } });
    assert.deepStrictEqual(rows.map((_, i) => l.workers["N" + i].stop), rows.map(([, stop]) => stop));
    const line = (text, o) => ({ type: "assistant", timestamp: new Date(at).toISOString(), ...o, message: { stop_reason: "stop_sequence", content: [{ type: "text", text }] } });
    const app = [[[line(LIMIT, { isApiErrorMessage: true, error: "rate_limit" })], "limit"], [[line("API Error: 529", { isApiErrorMessage: true })], "error"], [[line("API Error: 529", { isApiErrorMessage: true }), line("Done.")], undefined],
      [[line("API Error: 529", { isApiErrorMessage: true }), ...["Go on.", "[Request interrupted by user]"].map(content => ({ type: "user", timestamp: new Date(at).toISOString(), message: { content } }))], undefined],
      ...reports.map(text => [[line(text)], undefined])];
    const a = live(t, { runtime: "claude-app", workers: workers.slice(0, app.length) }, {}, Object.fromEntries(app.map(([lines], i) => ["/w/" + i, lines])));
    assert.deepStrictEqual(app.map((_, i) => a.workers["N" + i].stop), app.map(([, stop]) => stop), "on the Claude app");
  });

  // The end counts from the turn that the limit ended, not from the last thing the worktree did.
  test(`${channel}: live.js says when a worker's usage limit ends, where Orca or the error names the time, and for no other stop`, t => {
    const RESET = "You've hit your limit · resets 11am (UTC)", ends = Date.UTC(2026, 11, 24, 11), failed = (failure, o) => ({ ...agent("t", "", "done"), updatedAt: at + 5 * 3600000, mainAgent: { state: "done", stateStartedAt: at, outcome: "failure", failure }, ...o });
    const rows = [[failed({ error: "rate_limit", message: RESET }), ends], [failed({ error: "usage_limit_exceeded", message: "You've hit your usage limit.", resetsAt: at + 60000 }), at + 60000], [{ ...agent("t", RESET), updatedAt: at + 5 * 3600000 }, ends],
      [failed({ error: "rate_limit", message: LIMIT }), null], [failed({ error: "usage_limit_exceeded", message: LIMIT, resetsAt: at / 1000 }), null], [failed({ error: "server_error", message: "529, resets 11am (UTC)" }), null]];
    const until = (l, n) => workers.slice(0, n).map(w => l.workers[w.item].until ?? null), iso = rows => rows.map(([, ms]) => ms && new Date(ms).toISOString());
    assert.deepStrictEqual(until(live(t, { workers: workers.slice(0, rows.length) }, { ps: { result: { worktrees: rows.map(([a], i) => ({ path: "/w/" + i, agents: [a] })) } } }), rows.length), iso(rows));
    const line = (text, error) => [{ type: "assistant", timestamp: new Date(at).toISOString(), isApiErrorMessage: true, error, message: { stop_reason: "stop_sequence", content: [{ type: "text", text }] } }], app = [[line(RESET, "rate_limit"), ends], [line(LIMIT, "rate_limit"), null], [line("API Error: 529", "server_error"), null]];
    assert.deepStrictEqual(until(live(t, { runtime: "claude-app", workers: workers.slice(0, app.length) }, {}, Object.fromEntries(app.map(([lines], i) => ["/w/" + i, lines]))), app.length), iso(app), "on the Claude app");
  });

  test(`${channel}: the HUB card gets the first line of the hub's last message as plain text`, t => {
    for (const [text, plain] of [...WORDS.slice(0, 5), ["\n## Summary of the run\n\n**N1** is merged.", "Summary of the run"], ["```\nnode --test\n```\nIt passed.", "node --test"]]) {
      const l = live(t, { runId: "run_1", workers: [] }, { "run-show": { result: { run: { id: "run_1", coordinator_handle: "term_hub" } } }, ps: { result: { worktrees: [{ path: "/w/hub", agents: [agent("term_hub", text)] }] } } });
      assert.deepStrictEqual([l.hubSession.state, l.hubSession.say], ["waiting", plain]);
    }
  });

  test(`${channel}: the card of a hub that a usage limit or an error stopped has the error's words as plain text`, t => {
    const failed = (error, message) => ({ ...agent("term_hub", ""), prompt: "", mainAgent: { state: "done", stateStartedAt: Date.now(), outcome: "failure", failure: { error, message } } });
    const card = (a, state) => live(t, { runId: "run_1", workers: [], ...state }, { "run-show": { result: { run: { id: "run_1", coordinator_handle: "term_hub" } } }, ps: { result: { worktrees: [{ path: "/w/hub", agents: [a] }] } } }).hubSession;
    const limit = card(failed("rate_limit", LIMIT));
    assert.deepStrictEqual([limit.state, limit.cause, limit.say], ["waiting", "limit", LIMIT_SAY]);
    const late = card(failed("server_error", "**529** from [the API](https://a.b/c)"), { lang: "en", lookAgain: { at: "2026-12-24 08:00", why: "CI of N1" } });
    assert.deepStrictEqual([late.state, late.say], ["late", "CI of N1 · 529 from the API"]);
  });
}

// What the item's card, its row in a summarized lane and the worker's row show, for each state of a worker.
const STOP = { ko: { error: "오류로 멈췄습니다", limit: "사용 한도로 멈췄습니다" }, en: { error: "Stopped by an error", limit: "Stopped by a usage limit" } };
for (const file of DASHBOARDS) for (const lang of ["ko", "en"]) test(`${file.startsWith("canary") ? "Canary" : "Stable"}, ${lang}: a worker's words show only while it is at work, and what stopped it in the page's own`, async () => {
  const now = "2026-12-31T09:00:00Z", at = "2026-12-31T08:59:00Z", SAYS = "The tests pass.", HUB = "The hub's sentence.", ended = { state: "done" };
  const show = async (w, o = {}, live = {}, tone = "active") => {
    const p = await draw(file, { now, state: { lang, workers: [{ item: "N1", path: "/w/1", state: "Builds it", tone }], lanes: [{ name: "Lane", countsAsPr: true, items: [item("N1", "active", 2, { done: HUB, ...o })] }] }, live: { workers: { N1: { state: "working", at, say: SAYS, tool: null, wait: null, ...w } }, ...live } });
    const [, card, said] = p.html().match(/id="i-N1"[^]*?(<div class="now">(.*?)<div class="age">[^<]*<\/div><\/div>)/) || [], row = (p.html().match(/<span class="wn-say">([^<]*)<\/span>/) || [])[1], stands = p.html().includes(`<div class="sofar">${HUB}</div>`);
    p.run("SUM.Lane = true; render()");
    assert.ok(!/<div>(?:▸ ?)?<\/div>/.test(card || ""), "no empty line");
    return [said && said.replace(/<span class="pill.*?<\/svg>[^<]*<\/span>/g, ""), row, (p.html().match(/<div class="sr-l"><span>(.*?)<\/span>/) || [])[1], stands];
  };
  const quiet = ["", "Builds it", HUB, true], own = [`<div>▸ ${SAYS}</div>`, SAYS, `<b>▸</b> ${SAYS}`, true], stop = k => [`<div>${STOP[lang][k]}</div>`, STOP[lang][k], STOP[lang][k], true];
  for (const [name, want, ...given] of [
    ["at work", own, {}], ["at work, with no words to show", quiet, { say: null }], ["its turn ended", quiet, ended], ["idle", quiet, { state: "idle" }],
    ["inside its ask", quiet, {}, { askId: "msg_1" }], ["on hold", null, {}, { hold: "the key" }], ["no session any more", quiet, { state: "inactive" }],
    ["stopped by an error", stop("error"), { ...ended, stop: "error" }], ["stopped by a usage limit", stop("limit"), { ...ended, stop: "limit" }],
    ["not read by the sync", quiet, {}, {}, { workersStale: true }], ["the sync stopped", quiet, {}, {}, { at: "2026-12-31T08:30:00Z" }]
  ]) { const got = await show(...given); if (want) assert.deepEqual(got, want, name); else assert.ok(!got.join().includes(SAYS), name); }
  const prompt = await show({ wait: { source: "x", reason: "Allow push?" } });
  assert.ok(prompt[0] === "" && prompt[1].includes("Allow push?") && prompt[2] === HUB, `at a prompt: ${prompt}`);
  // Its pull request is open: the hub's words stand in the summarized row, also while it works again.
  assert.deepEqual([(await show(ended, { status: "pr", pr: 7 }, {}, "support")).slice(0, 3), (await show({}, { status: "pr", pr: 7 }, {}, "support")).slice(0, 3)], [["", "Builds it", HUB], [own[0], SAYS, HUB]]);
});
