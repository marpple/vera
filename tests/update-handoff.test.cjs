"use strict";
// An update whose install is recorded and whose move to a new session did not come about (update.md, "An update asked for on
// the dashboard", step 5). The install and the takeover are two things: the request stays open for the session that takes the
// hub, and the sync does not wake the outgoing hub again and again for it as for a page answer nobody handled. It names the
// move ten minutes after the record, until a turn of the hub ended well, and says which session it takes its reader for. After a
// shell that died the hub may launch once more by itself, when the sync says yes. A launch that is known to have failed is
// recorded with its own command: then no wake names the move, live.js says what to type, and one more launch is recorded as a
// new attempt. The terminal that recorded the install never closes the move, unless a session started there after it.
// Every case runs on Stable's copy and on the preview's, with a stand-in `orca` and clock: no session, install or launch is real.
// The page's side is tests/update-notice.test.cjs.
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

const ROOT = path.join(__dirname, "..");
const CHANNELS = [["Stable", path.join(ROOT, "skills", "hub")], ["Canary", path.join(ROOT, "canary", "skills", "hub")]];
const ID = n => `00000000-0000-4000-a000-00000000000${n}`;
// The test's own clock, minute by minute, a day behind the machine's. The marks of an install and of a failed launch carry the
// file system's time, so the harness sets that time too, and the moment between a command's write and that setting reads as a
// time yet to come, which is overdue for nothing: no case depends on the second it starts in, or on how slow the machine is.
const T0 = Math.floor(Date.now() / 60000) * 60000 - 86400000, at = (m, s = 0) => T0 + m * 60000 + s * 1000;
const iso = (m, s) => new Date(at(m, s)).toISOString().replace(/\./g, "\\.");
const agent = (address, main, o = {}) => ({ address, state: main.state, stateStartedAt: main.stateStartedAt, updatedAt: main.stateStartedAt, lastAssistantMessage: null, toolName: null, toolInput: null, agentWait: null, mainAgent: main, ...o });
// A session whose own turn ended at that minute, well or with an API error, and one in a turn.
const idle = (m, handle = "term_hub") => agent(handle, { state: "done", stateStartedAt: at(m) });
const failed = (m, handle = "term_hub") => agent(handle, { state: "done", stateStartedAt: at(m) }, { programStatus: { state: "error" }, lastAssistantMessage: "API Error: 529" });
const working = (m, handle = "term_hub") => agent(handle, { state: "working", stateStartedAt: at(m) }, { toolName: "Bash" });
const silent = (m, handle = "term_hub") => agent(handle, { state: "working", stateStartedAt: at(m) }); // in a turn, with no tool named and no sign since that minute
// The hash sync.cjs writes for a page: FNV-1a, 32 bits, over the UTF-16 units of its script.
const fnv = text => { let h = 0x811c9dc5; for (const c of Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))) h = Math.imul(h ^ c, 0x01000193); return (h >>> 0).toString(16).padStart(8, "0"); };
const worktrees = (...agents) => ({ result: { worktrees: [{ path: "/w/hub", agents }] } });
const coordinator = handle => ({ result: { run: { id: "run_1", coordinator_handle: handle } } });
const mail = (n, m) => ({ id: `msg_${n}`, sequence: n, type: "status", subject: "N1: pr-open", body: "", from_handle: "dispatch:ctx_1", created_at: new Date(at(m)).toISOString() });

// A hub folder with the channel's sync.cjs in its loop, beside an `orca` that answers a subcommand with what orca(name, answer) set,
// `{}` otherwise, and an error for null, and a clock the test sets. The hub's session is idle at term_hub and holds the Run.
async function hub(t, skill, more = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "update-handoff-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), log = path.join(top, "calls"), answers = path.join(dir, "answers");
  for (const d of [dir, bin, answers]) fs.mkdirSync(d);
  const put = (file, text, mode = 0o644) => { fs.writeFileSync(file + ".tmp", text, { mode }); fs.renameSync(file + ".tmp", file); };
  put(path.join(bin, "orca"), `#!/bin/sh\necho "$*" >> "${log}"\nf="${bin}/$2.json"\n[ -f "$f" ] || { echo '{}'; exit 0; }\n[ -s "$f" ] || { echo "error: runtime_unavailable: no" >&2; exit 1; }\ncat "$f"\n`, 0o755);
  put(path.join(bin, "gh"), "#!/bin/sh\necho '{}'\n", 0o755);
  put(path.join(bin, "osascript"), `#!/bin/sh\necho "$*" >> "${path.join(top, "notices")}"\n`, 0o755); // the one notification the sync shows: the hub does not answer
  put(path.join(bin, "machine.cjs"), `const fs = require("fs"), now = Date.now;\nDate.now = () => { try { return Number(fs.readFileSync(${JSON.stringify(path.join(bin, "time"))}, "utf8")) || now(); } catch { return now(); } };
const held = () => { try { return fs.readFileSync(${JSON.stringify(path.join(bin, "hold"))}, "utf8"); } catch { return ""; } };
const later = setTimeout, between = loop => held() ? (fs.writeFileSync(${JSON.stringify(path.join(bin, "stands"))}, held()), later(between, 5, loop)) : loop();
setTimeout = (f, ...more) => f.name === "loop" ? later(between, more[0], f) : later(f, ...more); // sync.cjs starts each cycle but the first this way
`);
  const own = fs.readFileSync(path.join(skill, "VERSION"), "utf8").trim(), [major, minor, patch] = own.split(".").map(Number), newer = `${major}.${minor}.${patch + 1}`;
  const file = path.join(dir, "sync.cjs"), source = fs.readFileSync(path.join(skill, "templates", "sync.cjs"), "utf8");
  put(file, source);
  // A cycle that read what Orca says before a change and the clock after it, or the other way around, notes a time that is not the change's.
  // So a change of orca() waits while the loop runs: see() makes it together with the new time, and next() alone, both while the sync stands
  // between two cycles. A command of the test's own (runAs) and clock() do not make it: called with a change that still waits, they fail.
  let kid = null, held = 0;
  const gone = () => !kid || kid.exitCode !== null || kid.signalCode !== null, changes = [];
  const change = () => { for (const f of changes.splice(0)) f(); };
  const orca = (name, answer) => { changes.push(() => put(path.join(bin, name + ".json"), answer === null ? "" : JSON.stringify(answer))); if (gone()) change(); };
  const made = () => assert.strictEqual(changes.length, 0, "a change of orca() waits: call see() or next() first");
  const time = ms => put(path.join(bin, "time"), String(ms)), clock = ms => { made(); time(ms); };
  const between = async f => {
    const stands = () => { try { return fs.readFileSync(path.join(bin, "stands"), "utf8"); } catch { return ""; } };
    if (!gone()) { put(path.join(bin, "hold"), String(++held)); await until("the sync to stand between two cycles", () => gone() || stands() === String(held)); }
    f();
    fs.rmSync(path.join(bin, "hold"), { force: true });
  };
  put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item", status: "active" }] }], workers: [], decisions: [], needs: [], log: [], ...more })};\n`);
  orca("run-show", coordinator("term_hub"));
  orca("ps", worktrees(idle(-1)));
  clock(at(0));
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CYCLE_MS: "50", VERA_TRANSCRIPTS: top, VERA_NAP_MS: "1e12", VERA_UPDATE_CHECK: "0" };
  delete env.ORCA_TERMINAL_HANDLE; // the terminal a command runs in is the test's to say, never the one the tests run in
  const args = () => ["-r", path.join(bin, "machine.cjs"), file];
  const stop = async () => { if (!gone()) kid.kill("SIGKILL"); await until("the sync to exit", gone); change(); };
  atEnd(t, async () => { await stop(); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
  // first(): what the first cycle of a loop that starts wrote. With a long cycle it stands long enough to be read.
  const first = async (more = {}) => { fs.rmSync(path.join(dir, "live.js"), { force: true }); kid = spawn(process.execPath, args(), { env: { ...env, ...more }, stdio: "ignore" }); return until("the first live.js", live); };
  const start = async () => { await first(); await until("the loop to take answers", () => live()?.walk); };
  const cycles = async n => { while (n--) { const last = live()?.at; await until("a cycle", () => live() && live().at !== last); } return live(); };
  const next = async () => { if (changes.length) await between(change); return cycles(2); };
  const see = async (m, s) => { await between(() => { change(); time(at(m, s)); }); return cycles(3); }; // the first sends what is due, and the last shows it
  // A copy that does not know a command takes it for a start of its loop, which never returns: the limit ends that one.
  const runAs = (handle, ...a) => made() || execFileSync(process.execPath, [...args(), ...a], { encoding: "utf8", env: handle ? { ...env, ORCA_TERMINAL_HANDLE: handle } : env, stdio: "pipe", timeout: 30000, killSignal: "SIGKILL" });
  const run = (...a) => runAs("", ...a);
  const calls = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n"); } catch { return []; } };
  const wakes = () => calls().filter(c => c.includes(" --subject hub: overdue "));
  const body = k => (/--subject hub: overdue --body (.*) --retry-request [0-9a-f-]{36}$/.exec(wakes().at(k)) || [])[1] || "";
  // An answer as POST /answer stores it for a press on the dashboard's button.
  const asked = (n, m, a = {}) => { put(path.join(answers, ID(n) + ".json"), JSON.stringify({ id: ID(n), at: at(m), action: "answer", kind: "update", ref: newer, level: "low", from: own, ...a })); return ID(n); };
  const timed = (id, how, m) => fs.utimesSync(path.join(answers, `${id}.${how}`), new Date(at(m)), new Date(at(m)));
  // The hub's two records, at a minute of the test's clock, from the terminal `handle` when one is given.
  const installed = (id, m, handle = "") => { const said = runAs(handle, "--update-installed", id); timed(id, "installed", m); return said; };
  const lost = (id, m, ...line) => { const said = run("--update-launch-failed", id, ...line); timed(id, "unlaunched", m); return said; };
  const post = sent => new Promise((resolve, reject) => {
    const { port, token } = live().walk;
    const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST" }, res => { let text = ""; res.on("data", d => { text += d; }); res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {} })); });
    req.on("error", reject);
    req.end(JSON.stringify({ token, ...sent }));
  });
  // The copy the receiving session brings: the same file with the version that was asked for.
  const upgrade = () => { assert.strictEqual(source.split(`const OWN_VERSION = "${own}";`).length, 2); put(file, source.replace(`const OWN_VERSION = "${own}";`, `const OWN_VERSION = "${newer}";`)); };
  return { dir, answers, own, newer, orca, clock, start, first, stop, live, next, see, run, runAs, calls, wakes, body, asked, timed, installed, lost, post, upgrade, feedback: () => JSON.parse(run("--feedback")),
    notices: () => { try { return fs.readFileSync(path.join(top, "notices"), "utf8").trim().split("\n"); } catch { return []; } } };
}
const refused = (h, pattern, ...args) => assert.throws(() => h.run(...args), e => pattern.test(e.stderr) && !/\n\s+at /.test(e.stderr), `${args.join(" ")} is refused in one line`);
const GENERIC = /Handle it now, before lastMsgId moves past it: /;

for (const [channel, skill] of CHANNELS) {
  const INVOCATION = channel === "Canary" ? "$vera-canary:hub notify-settings" : "/vera:hub notify-settings";

  test(`${channel}: an installed move is named once the outgoing session has had ten minutes, not as a page answer, and no more after a turn that ended well`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    assert.strictEqual(h.installed(id, 0, "term_hub"), `recorded ${id}\n`);
    await h.start();
    assert.strictEqual((await h.see(1)).update.installedAt, at(0), "the page shows the move");
    // The outgoing session checks the takeover itself for two minutes: no notice asks it for the same check on top of that.
    for (const m of [3, 8]) await h.see(m);
    assert.deepStrictEqual([h.wakes().length, (await h.see(9, 59)).hubSession.state], [0, "waiting"], "a second before ten minutes");
    assert.strictEqual((await h.see(10)).hubSession.state, "late");
    assert.strictEqual(h.wakes().length, 1);
    const body = h.body(0);
    assert.match(body, new RegExp(`^Overdue in this hub while your session is idle: the move to ${h.newer.replace(/\./g, "\\.")} after its install, which no session confirmed since ${iso(0)}\\. This is a local notice from sync\\.cjs, not a worker question\\. No reply needed\\. For the move of the update: `));
    assert.match(body, /this terminal recorded the install\. Unless the invocation started you in it after that install, you are the outgoing session, also after a compaction: install nothing, launch nothing unless references\/update\.md, "A shell that died" or "One more launch", allows it, and never run --answered for it\./);
    assert.match(body, /follow references\/update\.md, "The sync's notice of a move", in the installed copy when this skill's folder is gone\. With ownership unknown or that folder gone, handle nothing else of this hub\.$/);
    assert.doesNotMatch(body, /a page answer|Handle (it|the rest) now|lastMsgId/, "nothing else is overdue, and it is no answer the hub forgot");
    // The real case: the old session answers the notice, can do no more, and was woken again at 8 and at 18 minutes.
    h.orca("ps", worktrees(idle(11)));
    for (const m of [12, 15, 16, 25, 26, 45, 85, 145, 300]) assert.strictEqual((await h.see(m)).hubSession.state, "waiting", `at ${m} minutes`);
    assert.strictEqual(h.wakes().length, 1, "one notice, however long the move waits");
    assert.deepStrictEqual(h.feedback().map(a => [a.id, a.installedAt, a.installedBy]), [[id, at(0), "term_hub"]], "and the request stays open for the session that takes the hub");
  });

  test(`${channel}: a hub that does not answer the notice of a move is woken again and turns stalled, as for anything else it left undone`, { timeout: 180000 }, async t => {
    for (const after of [null, failed(10)]) { // no turn at all, and a turn that an API error ended
      const h = await hub(t, skill), id = h.asked(1, 0);
      h.installed(id, 0);
      await h.start();
      await h.see(10);
      assert.strictEqual(h.wakes().length, 1);
      if (after) { h.orca("ps", worktrees(after)); await h.next(); }
      await h.see(14, 59);
      assert.strictEqual(h.wakes().length, 1, "not before five minutes passed");
      await h.see(15);
      assert.strictEqual(h.wakes().length, 2, "the handoff is not left to a notice nobody answered");
      assert.strictEqual((await h.see(21)).hubSession.state, "stalled", "and the developer is told that the hub does not answer");
      assert.match(h.body(1), /No reply needed\. For the move of the update: install nothing, and launch nothing unless references\/update\.md, "A shell that died" or "One more launch", allows it\. .* An outgoing session with ownership unknown or that folder gone handles nothing else of this hub\.$/, "a record that names no terminal takes its reader for neither session");
      await h.stop();
    }
  });

  test(`${channel}: a sync that starts again shows the move in its first cycle and sends no second notice for it`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0, "term_hub");
    await h.start();
    await h.see(10);
    h.orca("ps", worktrees(idle(11)));
    await h.see(12);
    assert.strictEqual(h.wakes().length, 1);
    await h.stop();
    const first = await h.first({ VERA_CYCLE_MS: "4000" });
    assert.deepStrictEqual([first.walk, first.answers, first.update], [undefined, undefined, { version: h.newer, installedAt: at(0) }], "before the page server listens: a page must not read the move as over");
    await h.stop();
    await h.start();
    for (const m of [20, 30, 60]) await h.see(m);
    assert.strictEqual(h.wakes().length, 1);
    assert.strictEqual(h.live().update.installedAt, at(0), "the move still shows");
  });

  test(`${channel}: a notice that Orca refused is tried again and counts only once it went out`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0);
    h.orca("send", null);
    await h.start();
    await h.see(10);
    await until("a second try", () => h.wakes().length >= 2);
    assert.deepStrictEqual((await h.next()).hubSession.wakes, { count: 0, at: null }, "none of them is a wake the hub got");
    h.orca("send", {});
    await until("the notice to go out", async () => (await h.next()).hubSession.wakes.count === 1);
    const tried = h.wakes().length;
    h.orca("ps", worktrees(idle(11)));
    for (const m of [12, 30]) await h.see(m);
    assert.strictEqual(h.wakes().length, tried, "and after the hub's answer none follows");
  });

  test(`${channel}: a launch known to have failed is recorded, wakes nobody, and says what to type`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    refused(h, /^not installed: /, "--update-launch-failed", id, INVOCATION);
    h.installed(id, 0, "term_hub");
    // Only an invocation of this skill: no other command a developer would be told to type, and nothing a shell or a page could read as more.
    for (const line of ["$vera:hub x; rm -rf .", "<b>hub</b> x", "/exit now", "/hooks trust-all", "/permissions bypassPermissions", "/vera:hubs x", "/vera:hub", "/vera:hub a b", "vera:hub x", ""]) refused(h, /^the invocation /, "--update-launch-failed", id, line);
    refused(h, /^no pending update /, "--update-launch-failed", ID(9), INVOCATION);
    for (const line of ["/hub notify-settings", "$hub n1", "$vera:hub a.b_c-1", "/vera:hub notify-settings", "$vera-canary:hub notify-settings"]) assert.strictEqual(h.run("--update-launch-failed", id, line), `recorded ${id}: the launch failed\n`);
    assert.strictEqual(h.lost(id, 3, INVOCATION), `recorded ${id}: the launch failed\n`);
    await h.start();
    for (const m of [3, 10, 15, 25, 45, 85]) assert.strictEqual((await h.see(m)).hubSession.state, "waiting", `at ${m} minutes`);
    assert.deepStrictEqual(h.wakes(), [], "nothing is left for a wake to ask for");
    assert.deepStrictEqual(h.live().update, { version: h.newer, installedAt: at(0), launchFailedAt: at(3), invocation: INVOCATION });
    assert.deepStrictEqual(h.feedback().map(a => [a.id, a.installedAt, a.installedBy, a.launchFailed]), [[id, at(0), "term_hub", { at: at(3), invocation: INVOCATION }]]);
    // Nothing installs again, and the session that did not hand the hub over closes nothing.
    assert.strictEqual((await h.post({ kind: "update", ref: h.newer })).status, 409, "a second press asks for no second install");
    assert.deepStrictEqual(fs.readdirSync(h.answers).filter(f => f.endsWith(".json")), [id + ".json"], "and leaves no second request");
    refused(h, /already installed/, "--update-failed", id);
    refused(h, /takeover/, "--answered", id);
    assert.doesNotMatch(h.calls().join("\n"), /agent launch|plugin|run-use/, "the sync launches nothing, installs nothing and takes no Run");
    // What the mark holds is read back only in that form: a line written there by anything else is never shown.
    for (const text of ["<img src=x onerror=alert(1)>\n", `${INVOCATION}\nrm -rf .\n`, "/exit now\n"]) {
      fs.writeFileSync(path.join(h.answers, id + ".unlaunched"), text);
      h.timed(id, "unlaunched", 3);
      await h.next();
      assert.deepStrictEqual((await h.next()).update, { version: h.newer, installedAt: at(0), launchFailedAt: at(3) });
    }
    assert.strictEqual(h.lost(id, 3), `recorded ${id}: the launch failed\n`, "without the line to type too");
    assert.strictEqual((await h.next()).update.invocation, undefined);
  });

  test(`${channel}: once another terminal holds the Run, a recorded failure is over, and the notice takes its reader for the receiving session`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0, "term_hub");
    h.lost(id, 3, INVOCATION);
    await h.start();
    assert.strictEqual((await h.see(4)).update.launchFailedAt, at(3));
    // The developer typed the line in a new tab: that session resumed and took the Run, and is still at work.
    h.orca("run-show", coordinator("term_new"));
    h.orca("ps", worktrees(idle(2), working(5, "term_new")));
    assert.deepStrictEqual((await h.see(6)).update, { version: h.newer, installedAt: at(0), taken: true }, "the page stops asking the developer to type the line");
    h.orca("ps", worktrees(idle(2), working(19, "term_new")));
    await h.see(20);
    assert.deepStrictEqual(h.wakes(), [], "a session in its turn is not woken");
    // Its turn ended, and it did not close the request.
    h.orca("ps", worktrees(idle(2), idle(21, "term_new")));
    await h.see(22);
    assert.strictEqual(h.wakes().length, 1);
    assert.match(h.body(0), new RegExp(`No reply needed\\. For the move of the update: another terminal than the one that recorded the install holds the Run\\. If the invocation started you after that install, you are the receiving session: finish the resume as references/update\\.md, "Receiving session" says, close the request with --answered ${id} there, and launch nothing\\.$`));
    assert.doesNotMatch(h.body(0), /outgoing session|One more launch|A shell that died/);
    assert.doesNotMatch(h.calls().join("\n"), /agent launch|run-use/);
  });

  test(`${channel}: one more launch after a recorded failure is a new attempt, and a record made twice is not`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0, "term_hub");
    await h.start();
    await h.see(10);
    h.orca("ps", worktrees(idle(11)));
    await h.see(12);
    assert.strictEqual(h.wakes().length, 1);
    assert.strictEqual(h.runAs("term_other", "--update-installed", id), `recorded ${id}\n`);
    assert.deepStrictEqual([(await h.see(30)).update.installedAt, h.feedback()[0].installedBy], [at(0), "term_hub"], "the same attempt, of the terminal that recorded it first");
    assert.strictEqual(h.wakes().length, 1);
    h.lost(id, 31, INVOCATION);
    assert.strictEqual((await h.see(31)).update.launchFailedAt, at(31));
    // The developer asked for one more try, and the hub recorded it before the launch: the command itself gives the record a new time.
    const mark = path.join(h.answers, id + ".installed");
    assert.strictEqual(fs.statSync(mark).mtimeMs, at(0));
    assert.strictEqual(h.runAs("term_hub", "--update-installed", id), `recorded ${id}\n`);
    assert.ok(fs.statSync(mark).mtimeMs > at(300), "the machine's time, which the test then sets to its own");
    h.timed(id, "installed", 32);
    assert.deepStrictEqual((await h.see(32)).update, { version: h.newer, installedAt: at(32) }, "the failure is over, and the wait for the takeover starts anew");
    await h.see(41, 59);
    assert.strictEqual(h.wakes().length, 1, "ten minutes for this launch too");
    await h.see(42);
    assert.strictEqual(h.wakes().length, 2);
    h.orca("ps", worktrees(idle(43)));
    for (const m of [44, 60, 120]) await h.see(m);
    assert.strictEqual(h.wakes().length, 2, "one notice for the new attempt too, and no more");
  });

  test(`${channel}: after a shell that died the hub may launch once more by itself, where the sync can check the rest, and never twice`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0), again = (handle, ...a) => h.runAs(handle, "--update-relaunch", ...a);
    const no = (why, handle, ...a) => assert.throws(() => again(handle, ...a), e => e.status === 1 && e.stdout === "" && why.test(e.stderr) && e.stderr.trim().split("\n").length === 1, `${why} for ${a.join(" ")}`);
    const marks = () => fs.readdirSync(h.answers).filter(f => /\.relaunch\d+$/.test(f));
    no(/^no pending update /, "term_hub", ID(9), "term_dead");
    no(/^not installed: /, "term_hub", id, "term_dead");
    h.installed(id, 0, "term_hub");
    // The launched session has its two minutes first.
    h.clock(at(1, 59));
    no(/^no automatic relaunch: the launched session has 1 s more to take the hub$/m, "term_hub", id, "term_dead");
    h.clock(at(2));
    // Only the session that recorded the install, in a terminal that Orca names, and only for a terminal it read.
    no(/the terminal of this session or of the install is not known/, "", id, "term_dead");
    no(/another terminal recorded the install: only the outgoing session launches again/, "term_new", id, "term_dead");
    for (const dead of [[], [""], ["term_hub"], ["two words"], ["<b>"]]) no(/name the launched terminal whose screen you read: --update-relaunch <id> <handle>/, "term_hub", id, ...dead);
    // Only while that session holds the Run, as Orca says it now. In every doubt the answer is no.
    h.orca("run-show", null);
    no(/ownership unknown, Orca could not be read/, "term_hub", id, "term_dead");
    h.orca("run-show", coordinator("term_new"));
    no(/another session holds the Run: the hub moved/, "term_hub", id, "term_dead");
    h.orca("run-show", { result: { run: { id: "run_1" } } });
    no(/ownership unknown, the Run names no coordinator/, "term_hub", id, "term_dead");
    h.orca("run-show", coordinator("term_hub"));
    // Only when Orca lists no session in the terminal the hub read as dead.
    h.orca("ps", null);
    no(/ownership unknown, Orca could not be read/, "term_hub", id, "term_dead");
    h.orca("ps", worktrees(idle(-1), working(1, "term_dead")));
    no(/Orca lists a session in that terminal: it is alive, so look at what it waits for/, "term_hub", id, "term_dead");
    h.orca("ps", worktrees(idle(-1)));
    assert.deepStrictEqual([marks(), h.feedback()[0].installedAt, h.feedback()[0].relaunched], [[], at(0), undefined], "a no records nothing");
    // Yes, once: the wait for the takeover starts anew, and live.js says that it is the second launch.
    await h.start();
    assert.strictEqual(again("term_hub", id, "term_dead"), `relaunch 1 of 1 for ${id}: launch once now, as in step 4, and check the takeover from its start\n`);
    assert.ok(fs.statSync(path.join(h.answers, id + ".installed")).mtimeMs > at(300), "the machine's time, which the test then sets to its own");
    h.timed(id, "installed", 2);
    assert.deepStrictEqual([marks(), fs.readFileSync(path.join(h.answers, id + ".relaunch1"), "utf8")], [[id + ".relaunch1"], "term_dead\n"]);
    assert.deepStrictEqual(h.feedback().map(a => [a.installedAt, a.installedBy, a.relaunched]), [[at(2), "term_hub", 1]]);
    assert.deepStrictEqual((await h.see(3)).update, { version: h.newer, installedAt: at(2), relaunched: 1 });
    await h.see(11, 59);
    assert.deepStrictEqual(h.wakes(), [], "ten minutes for this launch too");
    await h.see(12);
    assert.strictEqual(h.wakes().length, 1);
    // Never twice for a request: not for a second dead shell, not after the failure is recorded, not after the developer's own try.
    no(/^no automatic relaunch: 1 of 1 used for this request: record --update-launch-failed and tell the developer$/m, "term_hub", id, "term_dead2");
    h.lost(id, 13, INVOCATION);
    no(/the failed launch is recorded and the developer was told: one more launch is theirs to ask for/, "term_hub", id, "term_dead2");
    h.installed(id, 14, "term_hub");
    h.clock(at(17));
    no(/1 of 1 used for this request/, "term_hub", id, "term_dead2");
    assert.deepStrictEqual(marks(), [id + ".relaunch1"]);
    assert.doesNotMatch(h.calls().join("\n"), /agent launch|plugin|run-use/, "the sync says yes or no: it launches nothing itself");
    // A hub without an Orca Run has no such launch.
    const app = await hub(t, skill, { runtime: "claude-app", runId: undefined }), id2 = app.asked(2, 0);
    app.installed(id2, 0, "term_hub");
    app.clock(at(3));
    assert.throws(() => app.runAs("term_hub", "--update-relaunch", id2, "term_dead"), e => /^no automatic relaunch: this hub has no Orca Run\n$/.test(e.stderr));
  });

  test(`${channel}: the terminal that recorded the install closes the move only as a session the invocation started there after it`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0, "term_hub");
    h.lost(id, 3, INVOCATION);
    for (const said of [[], ["--receiving"]]) assert.throws(() => h.runAs("term_new", "--answered", id, ...said), e => /^Update awaits takeover: keep the answer open\n$/.test(e.stderr), "the copy of the outgoing session closes it for nobody");
    // The outgoing session after a compaction: it copied the new templates and holds the Run, and is still the outgoing session.
    h.upgrade();
    assert.deepStrictEqual(h.feedback().map(a => [a.id, !!a.launchFailed, a.installedBy]), [[id, true, "term_hub"]], "a copied sync alone settles nothing");
    assert.throws(() => h.runAs("term_hub", "--answered", id), e => new RegExp(`^This terminal recorded the install: the session that ran the update never closes its move, also after a compaction \\(--update-withdrawn closes one the developer gave up\\)\\. Only a session the invocation started in this terminal after that install runs --answered ${id} --receiving\\n$`).test(e.stderr));
    assert.deepStrictEqual(h.feedback().map(a => a.id), [id], "it stays open");
    // A session that took the hub late in another terminal, also after the launch was recorded as failed.
    assert.match(h.runAs("term_new", "--answered", id), /^answered /);
    assert.deepStrictEqual(h.feedback(), []);
    await h.start();
    for (const m of [6, 10, 30]) await h.see(m);
    assert.deepStrictEqual([h.live().update, h.wakes()], [undefined, []], "no move is shown any more, and nobody is woken");
    // The developer ended the old session and typed the line in its terminal: no terminal tells the two apart, so the new one says so.
    const same = await hub(t, skill), id2 = same.asked(2, 0);
    same.installed(id2, 0, "term_hub");
    same.upgrade();
    assert.throws(() => same.runAs("term_hub", "--answered", id2), /--receiving/);
    assert.strictEqual(same.runAs("term_hub", "--answered", id2, "--receiving"), `answered ${id2}\n`);
    assert.deepStrictEqual(same.feedback(), []);
    // Where Orca names no terminal, the record holds none, and the text alone says who closes it: nothing is refused that was not before.
    const other = await hub(t, skill), id3 = other.asked(3, 0);
    other.installed(id3, 0);
    other.upgrade();
    assert.strictEqual(other.feedback()[0].installedBy, undefined);
    assert.match(other.runAs("term_hub", "--answered", id3), /^answered /);
  });

  test(`${channel}: a session that takes the hub starts anew: the stall of the one before it is not its own, and its own is told again`, { timeout: 180000 }, async t => {
    const told = async n => { if (process.platform === "darwin") await until(`${n} notification(s)`, () => h.notices().length === n); }; // the sync notifies on macOS only
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0, "term_hub");
    await h.start();
    for (const m of [10, 15]) await h.see(m);
    assert.strictEqual((await h.see(21)).hubSession.state, "stalled");
    await told(1);
    // Another terminal takes the Run, and gives no sign in its first turn.
    h.orca("run-show", coordinator("term_new"));
    h.orca("ps", worktrees(idle(-1), silent(22, "term_new")));
    assert.strictEqual((await h.see(22)).hubSession.state, "working");
    const quiet = await h.see(26);
    assert.deepStrictEqual([quiet.hubSession.state, quiet.hubSession.cause], ["late", "silent"], "three minutes of silence are late, and not the stall of the session before it");
    assert.deepStrictEqual([(await h.see(34, 59)).hubSession.state, h.wakes().length], ["late", 2], "a session in its turn is not woken, and the count of the wakes stays");
    const own = await h.see(35);
    assert.deepStrictEqual([own.hubSession.state, own.hubSession.cause], ["stalled", "silent"], "thirteen minutes of its own are a stall of its own");
    await told(2);
    if (process.platform === "darwin") assert.match(h.notices()[1], /The hub does not answer\. Look at its session: it goes on by itself once its connection is back\./, "and the developer hears of that one too");
    // The same terminal goes on holding the Run: no third start.
    await h.see(40);
    await told(2);
    assert.deepStrictEqual(Object.entries(JSON.parse(fs.readFileSync(path.join(h.dir, "wakes.json"), "utf8"))).filter(([k]) => ["holder", "since"].includes(k)), [["holder", "term_new"], ["since", at(22)]]);
  });

  // #533 and #468 together: Orca opens the outgoing session again in its pane, in a new terminal, while its move waits. It binds the Run
  // to that terminal (handover.md, "A new terminal"), and is still the session that recorded the install.
  test(`${channel}: an outgoing session that Orca opened again in its pane stays the outgoing one, and only another pane is a takeover`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0), pane = (a, paneKey) => ({ ...a, paneKey });
    const kept = () => JSON.parse(fs.readFileSync(path.join(h.dir, "wakes.json"), "utf8"));
    h.installed(id, 0, "term_hub");
    h.orca("ps", worktrees(pane(idle(-1), "tab:hub")));
    await h.start();
    await h.see(1);
    // The Run still names the old terminal, where nobody is.
    h.orca("ps", worktrees(pane(idle(2, "term_again"), "tab:hub")));
    const waits = await h.see(10);
    assert.deepStrictEqual([waits.hubSession.state, h.wakes().length], ["late", 1], "it is the hub by its pane, and hears of the move once");
    assert.match(h.body(0), /^Your session is in another terminal than this Run names: first run orca orchestration run-use --id run_1 there \(references\/handover\.md, "A new terminal"\)\. Overdue in this hub while your session is idle: the move to [\d.]+ after its install, which no session confirmed since .* No reply needed\. For the move of the update: this terminal recorded the install\./, "the terminal first, then the move");
    // It ran run-use. That is no takeover: the page does not say so, the count of the wakes and their clock go on, and the notice is no second one.
    h.orca("run-show", coordinator("term_again"));
    assert.deepStrictEqual((await h.see(12)).update, { version: h.newer, installedAt: at(0) }, "no other session took the hub");
    assert.deepStrictEqual([kept().holder, kept().since, kept().pane], ["term_again", undefined, "tab:hub"]);
    assert.deepStrictEqual(h.feedback().map(a => [a.installedBy, a.installedAt]), [["term_again", at(0)]], "the mark names its new terminal, and keeps its time");
    assert.deepStrictEqual([(await h.see(14, 59)).hubSession.state, h.wakes().length], ["late", 1]);
    await h.see(15);
    assert.strictEqual(h.wakes().length, 2, "five minutes after the first, as for one attempt");
    assert.match(h.body(1), /No reply needed\. For the move of the update: this terminal recorded the install\./);
    // Another session took the Run and is not listed yet, while the outgoing one still sits in its pane: that one is not the hub any more.
    h.orca("run-show", coordinator("term_new"));
    const left = await h.see(16);
    assert.deepStrictEqual([left.update.taken, left.hubSession.cause], [true, "gone"], "the session in the old pane is not read as the hub");
    h.orca("ps", worktrees(pane(idle(2, "term_again"), "tab:hub"), pane(working(17, "term_new"), "tab:new")));
    assert.strictEqual((await h.see(17)).hubSession.state, "working");
    assert.deepStrictEqual([kept().holder, kept().since, kept().pane], ["term_new", at(16), "tab:new"]);
    // The outgoing session, with the new copy in the folder: only its terminal tells it from the session that may close the move.
    h.upgrade();
    assert.throws(() => h.runAs("term_again", "--answered", id), e => /^This terminal recorded the install: /.test(e.stderr));
    assert.strictEqual(h.runAs("term_new", "--answered", id), `answered ${id}\n`);
  });

  test(`${channel}: live.js names the page the folder holds by its script, and anew once the file is replaced`, { timeout: 120000 }, async t => {
    assert.deepStrictEqual([fnv(""), fnv("a"), fnv("foobar")], ["811c9dc5", "e40c292c", "bf9cf968"], "FNV-1a as it is published, which the page works out too");
    const h = await hub(t, skill), page = text => fs.writeFileSync(path.join(h.dir, "dashboard.html"), text);
    await h.start();
    assert.strictEqual("pageHash" in h.live(), false, "a folder without a page names none");
    page("<html><style>a {}</style><script>\nlet a = 1; // é\n</script><script>let b;</script></html>");
    assert.strictEqual((await h.next()).pageHash, fnv("\nlet a = 1; // é\n"), "the first script, whatever stands around it");
    page("<html>\r\n<script>\r\nlet a = 1; // é\r\n</script>\r\n</html>");
    assert.strictEqual((await h.next()).pageHash, fnv("\nlet a = 1; // é\n"), "line ends as a browser reads them");
    page("<html><script>\nlet a = 2; // é\n</script></html>");
    assert.strictEqual((await h.next()).pageHash, fnv("\nlet a = 2; // é\n"), "a page that was replaced has another one");
    const own = fs.readFileSync(path.join(skill, "templates", "dashboard.html"), "utf8");
    page(own);
    assert.strictEqual((await h.next()).pageHash, fnv(own.match(/<script>([\s\S]*?)<\/script>/)[1]), "and so has this skill's own page");
    page("<html>no script</html>");
    assert.strictEqual("pageHash" in (await h.next()), false);
  });

  test(`${channel}: a hub folder as the release before left it is carried on: its install mark, its wakes.json and its state.js`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    // The release before wrote an empty mark, woke the outgoing hub for "a page answer" at 3 and at 8 minutes, and read it as stalled.
    fs.writeFileSync(path.join(h.answers, id + ".installed"), "");
    h.timed(id, "installed", 0);
    const left = { turn: at(-1), stalled: at(8, 30), ["answer " + id]: { count: 2, at: at(8), open: at(8) } };
    fs.writeFileSync(path.join(h.dir, "wakes.json"), JSON.stringify(left));
    const state = fs.readFileSync(path.join(h.dir, "state.js"));
    // The receiving session copied the templates, took the Run, and is in its turn.
    h.upgrade();
    h.orca("run-show", coordinator("term_new"));
    h.orca("ps", worktrees(idle(2), working(9, "term_new")));
    h.clock(at(9));
    await h.start();
    const taken = await h.see(9);
    assert.deepStrictEqual(taken.update, { version: h.newer, installedAt: at(0) }, "the move still shows, and no takeover is read into a mark that names no terminal");
    assert.deepStrictEqual([taken.syncVersion, taken.hubSession.state, taken.hubSession.wakes], [h.newer, "working", { count: 0, at: null }], "the session that took the hub starts with no wake and no stall of the one before it");
    const kept = JSON.parse(fs.readFileSync(path.join(h.dir, "wakes.json"), "utf8"));
    assert.deepStrictEqual([kept.holder, "since" in kept], ["term_new", false], "a record that names no holder yet learns the one it finds, and takes that for no change of hands");
    assert.deepStrictEqual(h.feedback().map(a => [a.id, a.installedAt, a.installedBy, a.relaunched, a.launchFailed]), [[id, at(0), undefined, undefined, undefined]]);
    // What this version does by itself needs a record of its own: none of it applies to that one.
    assert.throws(() => h.runAs("term_hub", "--update-relaunch", id, "term_dead"), e => /the terminal of this session or of the install is not known/.test(e.stderr));
    h.orca("ps", worktrees(idle(2), working(19, "term_new")));
    await h.see(20);
    assert.deepStrictEqual(h.wakes(), [], "the session at work is not woken, whatever the release before counted");
    assert.match(h.runAs("term_new", "--answered", id), /^answered /);
    const closed = await h.see(21);
    assert.deepStrictEqual([closed.update, closed.hubSession.state, h.feedback()], [undefined, "working", []]);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(h.dir, "wakes.json"), "utf8")).stalled, undefined, "with nothing overdue the stall it inherited is over");
    assert.deepStrictEqual(fs.readFileSync(path.join(h.dir, "state.js")), state, "state.js is what the outgoing session left");
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(h.dir, "wakes.json"), "utf8"))["answer " + id], left["answer " + id], "and so is what it counted");
    // The hub goes on as before: a worker's message that waits is overdue at its usual time, in the usual words.
    h.orca("inbox", { result: { messages: [mail(1, 22)] } });
    h.orca("ps", worktrees(idle(22, "term_new")));
    await h.see(24, 59);
    assert.deepStrictEqual(h.wakes(), []);
    await h.see(25);
    assert.strictEqual(h.wakes().length, 1);
    assert.match(h.body(0), GENERIC);
    assert.doesNotMatch(h.body(0), /the move|update\.md/);
  });

  test(`${channel}: an option this copy does not have starts no loop and does nothing, with a loop running and without one`, { timeout: 120000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    const refused = (...args) => assert.throws(() => h.run(...args), e => e.status === 2 && e.stdout === "" && new RegExp(`^unknown option --update-later: this sync\\.cjs \\(${h.own.replace(/\./g, "\\.")}\\) does not have it and did nothing\\. A resume copies the one that has it\n$`).test(e.stderr));
    // No loop runs: the command must not become one, which would hold the caller and leave a sync.pid behind.
    refused("--update-later", id);
    assert.ok(!fs.existsSync(path.join(h.dir, "sync.pid")) && !fs.existsSync(path.join(h.dir, "live.js")));
    await h.start();
    const pid = fs.readFileSync(path.join(h.dir, "sync.pid"), "utf8");
    refused("--update-later", id, "/vera:hub x"); // and beside a loop it is not "sync already running", which reads as done
    assert.strictEqual(fs.readFileSync(path.join(h.dir, "sync.pid"), "utf8"), pid);
    assert.deepStrictEqual(h.feedback().map(a => [a.id, a.installedAt]), [[id, undefined]], "the request is as it was");
    assert.match(h.run("--update-installed", id), /^recorded /, "an option it has is taken as before");
  });

  test(`${channel}: a move the developer gave up closes after a recorded failure, from the terminal that recorded it too, and the button comes back`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    h.installed(id, 0, "term_hub");
    h.lost(id, 3, INVOCATION);
    assert.strictEqual(h.runAs("term_hub", "--update-withdrawn", id), `closed ${id}\n`);
    await h.start();
    for (const m of [3, 10, 30]) await h.see(m);
    assert.deepStrictEqual([h.feedback(), h.live().update, h.wakes()], [[], undefined, []]);
    // The marks of that request stay in the folder and mean nothing to the next one.
    const again = h.asked(2, 31);
    assert.deepStrictEqual(h.feedback().map(a => [a.id, a.installedAt]), [[again, undefined]]);
  });

  test(`${channel}: an update answer whose install is not recorded, and a worker's message beside a move, are overdue as before`, { timeout: 180000 }, async t => {
    const h = await hub(t, skill), id = h.asked(1, 0);
    await h.start();
    await h.see(2, 59);
    assert.deepStrictEqual(h.wakes(), []);
    assert.strictEqual((await h.see(3)).hubSession.state, "late");
    await h.see(8);
    assert.strictEqual(h.wakes().length, 2, "at 3 and at 8 minutes");
    assert.match(h.body(0), new RegExp(`^Overdue in this hub while your session is idle: a page answer since ${iso(0)}\\. This is a local notice from sync\\.cjs, not a worker question\\. No reply needed\\. Handle it now, before lastMsgId moves past it: `));
    assert.match(h.body(0), /; then remove lookAgain or write the next time, and update state\.js\.$/);
    assert.doesNotMatch(h.wakes().join("\n"), /the move|update\.md/, "an ordinary notice says nothing of a move");
    // The install is recorded at 8 minutes: the answer is a move from now on. A worker's message that waits is still named, at its times,
    // and the move with it once its ten minutes passed: first in the notice, before the order to handle the rest.
    h.installed(id, 8, "term_hub");
    h.orca("inbox", { result: { messages: [mail(1, 9)] } });
    for (const m of [10, 12, 17, 27]) await h.see(m);
    assert.strictEqual(h.wakes().length - 2, 3, "at 12, 17 and 27 minutes");
    for (const k of [2, 3]) { assert.match(h.body(k), new RegExp(`: 1 worker message, the oldest since ${iso(9)}\\. `)); assert.match(h.body(k), GENERIC); assert.doesNotMatch(h.body(k), /the move/); }
    assert.match(h.body(4), new RegExp(`: 1 worker message, the oldest since ${iso(9)}; the move to [\\d.]+ after its install, which no session confirmed since ${iso(8)}\\. `));
    assert.match(h.body(4), /No reply needed\. For the move of the update: this terminal recorded the install\. .* handle nothing else of this hub\. Handle the rest now, before lastMsgId moves past it: /);
    assert.doesNotMatch(h.wakes().slice(2).join("\n"), /a page answer/);
  });

  test(`${channel}: the instructions keep the install, the takeover and a failed launch apart, and leave no state without a next step`, () => {
    const read = (...p) => fs.readFileSync(path.join(skill, ...p), "utf8");
    const update = read("references", "update.md"), part = update.slice(update.indexOf("\n## An update asked for on the dashboard\n"));
    const bold = name => { const m = part.match(new RegExp(`^\\*\\*${name}\\.\\*\\* [^\\n]*$`, "m")); assert.ok(m, `the part "${name}" is there`); return m[0]; };
    // No rule of the part forbids what another part of it allows.
    assert.match(part, /If `--feedback` shows `installedAt`, never install again, and launch again only as "A shell that died" and "One more launch" below say/);
    assert.doesNotMatch(part, /never install or launch again/);
    assert.match(part, /^5\. .*Only `run-current` decides ownership: it is unknown when that command fails or cannot be read, and a terminal that cannot be read changes nothing about it\. On loss or uncertainty stop all hub actions, including writes, launches and `run-use`; tell the developer once what the command printed .* and run it again at their next message and at the sync's notice\. Never reclaim the Run\./m);
    assert.match(part, /pause all hub work, a "hub: overdue" wake included\. What "A shell that died", "A launch that failed", "One more launch" and "The sync's notice of a move" below name is yours to do in that pause too\. While a launched session is alive, start no worker and no merge, and check `run-current` before each write/);
    assert.match(bold("Which session you are"), /The outgoing session is the one that ran step 2 or 4, also after a compaction.*The receiving session is one the invocation started after the install was recorded: its conversation begins with that invocation, and holds neither the update nor a compaction\..*`installedBy`\. When that is your `\$ORCA_TERMINAL_HANDLE`, you are the outgoing session, unless the developer started you in that same terminal after the install: `--answered <id>` refuses that terminal, and only such a later session adds `--receiving`\. A session that Orca opened again in its pane is still the one it was: once it bound the Run to its new terminal \(\[handover\.md\]\(handover\.md\), "A new terminal"\), the sync names that terminal in `installedBy` too\.$/);
    // The one launch of its own: only for a shell the hub read as dead, only after the sync said yes, and never a third.
    assert.match(bold("A shell that died"), /One failure you try once more by yourself: the launched session never ran, because its process ended at once and left the shell at its prompt\. It is that case only when you read it yourself on the screen of the launched terminal \(`orca terminal read --terminal <handle> --screen`\): after the launch's own command line the shell is back at its prompt, with an error before it \(for example `session_pointer_unusable`, `stale-dead`\) or with nothing at all, and that screen holds no line of a session that ran, no sign-in, no `Hooks need review` and no permission prompt\. A launch that gave no handle, a screen you cannot read, a session that is alive, one that ran a turn and then ended, which the developer may have closed, a guess, and the developer's word are not that case: go on with "A launch that failed"\.$/);
    assert.match(part, /^Then, after the two minutes of step 5 and with `run-current` here still printing the `runId`, run `node <hub>\/sync\.cjs --update-relaunch <id> <handle>` with the handle of that terminal\. The sync says yes once for a request, and only to the terminal that recorded the install while it holds the Run, Orca lists no session at `<handle>`, and no failed launch is recorded\. When it says no, launch nothing, and go on with "A launch that failed"\. When it prints `relaunch`, launch once as in step 4, tell the developer in one line .*and do step 5 from its start\. Do not repair that terminal and do not close it.*When the second one ends the same way, do not wait for a third: it is "A launch that failed"\.$/m);
    const failed = bold("A launch that failed");
    assert.match(failed, /When "A shell that died" allows a launch of your own, that comes first\./);
    assert.match(failed, /`live\.js` then carries the failure and that line for the dashboard, and the sync sends no notice for the move\./);
    assert.match(failed, /outside Vera/, "the terminal's own fault is not the hub's to repair");
    assert.match(failed, /only when all three hold: `run-current` here still prints the `runId` after the two minutes, the process of the launched session has ended, and no prompt waits in it\. The process has ended when its terminal says so, when an error reports its shell dead, when the launch command itself reported that it started no session, or when the developer says so\./);
    assert.match(failed, /`node <hub>\/sync\.cjs --update-launch-failed <id> '<invocation>'`/);
    assert.match(failed, /`Hooks need review`, a sign-in or a permission prompt is no failed launch.*A session that is alive and cannot go on .* is theirs to close.*Never approve or bypass trust\. Do not reinstall\.$/);
    assert.match(bold("What you tell the developer"), /^.{0,40}Once for each failed launch: .*one of two ways on, not both\. Either they close the tab of the failed attempt, open one fresh session .*or they tell you to launch once more\. When they asked for the update in the chat, .*there is no `<id>` to record: .*the three conditions and their word alone allow one more launch\.$/);
    assert.match(bold("One more launch"), /^.{0,30}Beyond the one of "A shell that died", launch again only on the developer's word in the chat for it, after a recorded failure, and check all three again first\. A notice of the sync and a press on the page are not their word\. Ask whether they opened a session themselves, and launch none when they did\. While this skill's folder is there, do the second and third bullets of step 1 again\. Record `--update-installed <id>` once more before the launch.*Then one launch, and step 5 from its start\./);
    assert.match(bold("The sync's notice of a move"), /is no answer you left undone\. It goes to whichever session holds the Run, ten minutes after the record at the earliest, and again only until a turn of that session ended well after it\..*If `run-current` here does not print the `runId`, the hub moved.*As the outgoing session, install nothing, and launch only as "A shell that died" says: .*When ownership is unknown, stop all hub actions, as step 5 says\.$/);
    assert.match(bold("A session that took the hub and ended"), /do not resume here.*give them the line for one fresh session, which resumes and closes the request\.$/);
    assert.match(part, /^When the developer gives the move up in the chat, .*With the old skill gone there is no such copy: .*give them the line for one fresh session.*have them close a tab of the attempt that still waits at a prompt/m);
    assert.match(bold("A `sync\\.cjs` from before these commands"), /Before `--update-relaunch` and before `--update-launch-failed`, run `grep -c -- <that command> <hub>\/sync\.cjs`\. At 0 that copy would take it for a start of its loop\. For `--update-relaunch`, launch nothing by yourself\. For `--update-launch-failed`, leave it out, give the developer the line to type in your message, since the page cannot show it, and take the three conditions and their word alone for one more launch\. That copy names an installed update as "a page answer" in each notice it sends.*run `node <hub>\/sync\.cjs --stop`, then `--start`, before the record/);
    assert.match(bold("Receiving session"), /another try and giving the move up\. Either one closes this request with `--update-withdrawn <id>`; another try is then a new request of theirs/);
    assert.match(part, /^\*\*On the Claude app\*\* .*The three conditions of a failed launch read there: `hubSession` is still your id, the session you started has ended, as `list_sessions` shows it, and no prompt waits in it\. The sync sends no notice of a move on the app, and `--update-relaunch` says no there: one more launch is the developer's to ask for\.$/m);
    for (const l of update.split("\n")) assert.ok(l.length <= 1500, `a line of update.md is over 1,500 characters: ${l.slice(0, 60)}`);
    // What the text says of the script is what the script does and says.
    const sync = read("templates", "sync.cjs");
    assert.match(sync, /node <hub>\/sync\.cjs --update-launch-failed <id> \[<invocation>\]/);
    for (const named of ["The sync's notice of a move", "A shell that died", "One more launch", "Receiving session"]) { assert.ok(sync.includes(`"${named.replace("'", "\\'")}"`), `the notice names "${named}"`); bold(named); }
    assert.match(sync, /node <hub>\/sync\.cjs --update-relaunch <id> <handle> /);
    assert.match(sync, /const AUTO_RELAUNCHES = 1, RELAUNCH_AFTER_MS = 120000;/, "once for a request, after the two minutes of step 5, as the text says");
    assert.match(sync, /MOVE \+ a\.id \+ " " \+ Math\.round\(a\.installedAt\), a\.installedAt, .*, FREE_MS\);/, "ten minutes, as a free place");
  });
}
