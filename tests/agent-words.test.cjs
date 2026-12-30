"use strict";
// What an agent said last, as `sync.cjs` writes it into `live.js` for the HUB card and the items' cards: plain text, without the marks of
// its Markdown, and cut only after they are gone. In both copies, on each way the words come in: Orca's row of the hub's session and of a
// worker, `worker-read` for a worker in its turn, and a Claude app worker's transcript.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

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

for (const channel of [".", "canary"]) {
  const SYNC = path.join(__dirname, "..", channel, "skills", "hub", "templates", "sync.cjs");
  // A hub folder after one cycle: its live.js. orca: what each subcommand answers. files: the transcripts, by worktree.
  const live = (t, state, orca = {}, files = {}) => {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agent-words-"))), dir = path.join(top, "hub"), bin = path.join(top, "bin");
    t.after(() => fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 }));
    for (const d of [dir, bin]) fs.mkdirSync(d);
    for (const [name, answer] of Object.entries(orca)) fs.writeFileSync(path.join(bin, name + ".json"), JSON.stringify(answer));
    fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\nf="${bin}/$2.json"\n[ -f "$f" ] && cat "$f" || echo '{}'\n`, { mode: 0o755 });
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
  const says = l => workers.map(w => l.workers[w.item].say);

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
