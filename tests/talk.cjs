"use strict";
// Not a test: what the tests of the talk under a ticket share. `behaviour(feature, title, fn)` is a test that runs fn once for each
// copy that holds the feature, the preview's alone while it is an experiment and Stable's too once it is promoted
// (`channel.cjs`, `copies`), at the same time, so that the second copy adds little to the time a file takes. fn gets the test and
// what belongs to that copy: `hub(t, o)`, a hub folder with the copy's sync running for real, a repository folder beside it and a
// stand-in `claude` on the PATH that writes down how it was started; `open(live, state)`, which draws the copy's page with `page.cjs`
// and keeps what it posts to the sync; and `page`, the page's text. No hub is started any other way: a test of a promoted
// feature cannot start one copy alone.
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until, atEnd, shownNow } = require("./helpers.cjs");
const channel = require("./channel.cjs");
const { draw } = require("./page.cjs");

const ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const PAGE = read("canary/skills/hub/templates/dashboard.html");
const decision = (id, o = {}) => ({ id, status: "open", text: `Which limit does ${id} take?`, options: ["Ten", "Twenty"], recommend: "Ten", items: ["N1"], ...o });

// The stand-in for Claude Code: it writes down how it was started, then answers as `claude -p --output-format stream-json` does.
// Its mode (hub's `mode`): "fail" exits before a word, "slow" stops after its first words and waits, "mute" waits before its first word.
// It keeps its sessions as Claude Code does, in a file beside its log: an id is spent once its session began, also by one that failed, a
// second start with it is refused, and so is going on from a session it does not hold. "mute" ends before its session is kept.
// Given the web tools, it uses both once.
const CLAUDE = `#!${process.execPath}
const fs = require("fs"), path = require("path"), a = process.argv.slice(2), of = k => a[a.indexOf(k) + 1];
fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args: a, cwd: process.cwd(), env: Object.keys(process.env).filter(k => /^(CLAUDE|ORCA_)/.test(k)) }) + "\\n");
const say = o => process.stdout.write(JSON.stringify(o) + "\\n"), d = text => say({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
const mode = (() => { try { return fs.readFileSync(process.env.FAKE_CLAUDE_LOG + ".mode", "utf8").trim(); } catch { return ""; } })();
const all = process.env.FAKE_CLAUDE_LOG + ".sessions", held = (() => { try { return fs.readFileSync(all, "utf8").split("\\n"); } catch { return []; } })();
const refuse = why => { process.stderr.write(why + "\\n"); process.exit(1); };
if (a.includes("--resume") && !held.includes(of("--resume"))) refuse("No conversation found with session ID: " + of("--resume"));
if (a.includes("--session-id") && held.includes(of("--session-id"))) refuse("Error: Session ID " + of("--session-id") + " is already in use.");
if (mode === "mute") { setTimeout(() => {}, 60000); return; }
if (a.includes("--session-id")) fs.appendFileSync(all, of("--session-id") + "\\n");
if (mode === "fail") { process.stderr.write("not logged in\\n"); process.exit(1); }
d("Ten holds. ");
say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: path.join(a[a.indexOf("--add-dir") + 2], "src", "limit.js") } }] } });
if (String(of("--tools")).includes("WebSearch")) { say({ type: "assistant", message: { content: [{ type: "tool_use", name: "WebSearch", input: { query: "page size limit documentation" } }, { type: "tool_use", name: "WebFetch", input: { url: "https://example.com/docs/paging", prompt: "the limit" } }] } }); }
if (mode === "slow") setTimeout(() => {}, 60000);
else { d("\`src/limit.js\` caps a page at ten.\\n\\u270e Keep ten, and log a page that asks for more."); say({ type: "result", session_id: of(a.includes("--session-id") ? "--session-id" : "--resume"), duration_ms: 5, is_error: false, result: "x" }); }
`;

// A hub folder with the sync of one copy running, a repository folder beside it, and `claude` on the PATH unless told otherwise.
async function hub(sync, t, { state = {}, claude = true, env = {} } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-talk-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), repo = path.join(top, "repo"), log = path.join(top, "claude.log");
  for (const d of [dir, bin, repo]) fs.mkdirSync(d);
  for (const name of ["orca", "gh", "osascript"]) fs.writeFileSync(path.join(bin, name), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  if (claude) fs.writeFileSync(path.join(bin, "claude"), CLAUDE, { mode: 0o755 });
  fs.copyFileSync(sync, path.join(dir, "sync.cjs"));
  const write = s => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(s)};\n`);
  const first = { v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "Limits", owner: "Dev", repo: "o/r", hubWorktree: repo, updatedAt: "2026-12-28 10:00", workers: [], needs: [], log: ["10:00 started"],
    lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Limit", status: "active", phases: 0, base: "main" }] }], decisions: [decision("K1"), decision("K2", { recommend: undefined })], ...state };
  write(first);
  // Only this folder's bin and the system's own: a `claude` of the machine that runs the tests is never found.
  const run = { ...process.env, PATH: [bin, "/usr/bin", "/bin"].join(path.delimiter), VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_CACHE_DIR: path.join(top, "cache"), FAKE_CLAUDE_LOG: log, CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CONFIG_DIR: path.join(top, "config"), ORCA_TERMINAL_HANDLE: "t1", ...env };
  delete run.VERA_TALK; delete run.VERA_TALK_WEB; Object.assign(run, env);
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: run, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk && live().cycleMs != null);
  const { port, token } = live().walk;
  // One POST. `lines` are what came, a JSON object each; `onLine` sees each as it comes, and what it returns truthy ends the read early.
  const post = (to, body, { headers = {}, onLine } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: to, method: "POST", headers }, res => {
      let text = "", seen = 0; res.setEncoding("utf8");
      const lines = () => text.split("\n").filter(Boolean).map(l => JSON.parse(l));
      res.on("data", d => { text += d; if (onLine) for (const l of lines().slice(seen)) { seen++; onLine(l, req); } });
      res.on("end", () => resolve({ status: res.statusCode, lines: text ? lines() : [], cors: res.headers["access-control-allow-origin"] }));
      res.on("error", () => resolve({ status: res.statusCode, lines: lines(), cut: true }));
    });
    req.on("error", reject);
    req.end(JSON.stringify({ token, ...body }));
  });
  const talk = (body, o) => post("/talk", body, o), one = async (body, o) => { const r = await talk(body, o); return { status: r.status, ...r.lines[0] }; };
  const calls = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").map(l => { const c = JSON.parse(l), v = k => c.args[c.args.indexOf(k) + 1]; return { ...c, v, prompt: c.args[1] }; }); } catch { return []; } };
  const feedback = () => JSON.parse(execFileSync(process.execPath, [path.join(dir, "sync.cjs"), "--feedback"], { encoding: "utf8", env: run }));
  const answer = body => post("/answer", { shownHash: shownNow(dir, body), ...body });
  return { top, dir, repo, live, talk, one, calls, feedback, answer, write, first, mode: m => fs.writeFileSync(log + ".mode", m), forget: () => fs.rmSync(log + ".sessions") };
}

// One copy's page over one state.js and one live.js, in a stand-in window (`page.cjs`): enough to see what it asks the sync for its talks.
async function open(file, live = {}, state = {}) {
  const p = await draw(file, { state: { decisions: [decision("K1"), decision("PLAN", { options: ["Approve", "Ask for changes"] })], lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Title N1", status: "todo", phases: 0, base: "main" }] }], ...state }, live,
    fetch: url => /\/talk$/.test(url) ? { ok: true, status: 200, json: async () => ({ talks: { K1: { turns: 2, gist: "Ten holds." } } }) } : { ok: true, status: 204 } });
  return { app: p.app, posts: p.posts.filter(q => /\/talk$/.test(q.url)).map(q => q.body), ctx: p.ctx };
}

// What one copy gives a behaviour test: its sync started in a hub folder, its page opened in a stand-in window, and the page's text.
function copyOf({ name, root }) {
  const sync = path.join(ROOT, root, "skills/hub/templates/sync.cjs"), file = root + "skills/hub/templates/dashboard.html";
  return { name, root, sync, page: read(file), hub: (t, o) => hub(sync, t, o), open: (live, state) => open(file, live, state) };
}

// One test of what the feature does, run on every copy that holds it. Each copy is a subtest with its name, and they run at the same
// time: each has a hub folder, a port and a cache of its own. `run` registers the test, as `node:test` does.
function behaviour(feature, title, fn, { copies = channel.copies, run = test } = {}) {
  const all = copies(feature).map(copyOf);
  run(title, { concurrency: all.length }, async t => { await Promise.all(all.map(copy => t.test(copy.name, s => fn(s, copy)))); });
}

module.exports = { ROOT, read, PAGE, decision, behaviour, copyOf };
