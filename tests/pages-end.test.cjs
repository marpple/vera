"use strict";
// Keeps true: a page of Plannotator ends with its hub (#1028), for each of the three scripts that open one, on both channels. Each page is opened as a hub opens it, by a
// process of its own that stands for the session and is ended by SIGKILL. Its keeper starts the page and ends it once the hub is closed, its folder is gone or its session is
// lost, never for its age. Whoever starts something is killed right before and right after, and nothing is left. A keeper somebody killed is followed by another, at the next
// start of any page and as the sync ends, which ends only the process whose start time and command were recorded. The stand-in for `plannotator` serves the one page, takes a decision from a file, and answers it half a second later, as the real one does 1.5 s later.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn, execFile, execFileSync } = require("node:child_process");
const { until, atEnd, sleep, launcher } = require("./helpers.cjs");
const { endOwn } = require("./own.cjs");

const ROOT = path.join(__dirname, ".."), LIMIT = 1000, WAITS = ms => Object.fromEntries(["APPROVAL", "SPEC_REVIEW", "CODE_REVIEW"].map(k => [`VERA_${k}_WAIT_MS`, String(ms)])); // for the address of a page
const PN = `#!/usr/bin/env node
const fs = require("fs"), a = process.argv.slice(2), top = process.env.PN_TOP, rf = a[0] === "annotate" && a[a.indexOf("--result-file") + 1];
fs.appendFileSync(top + "/pages", JSON.stringify({ pid: process.pid, args: a }) + "\\n");
setTimeout(() => process.exit(0), 300000);
let settled = false;
const settle = (d, ms) => { if (settled) return; settled = true; setTimeout(() => { if (rf) try { fs.writeFileSync(rf, JSON.stringify(d)); } catch {} console.log(JSON.stringify(d)); process.exit(0); }, ms); };
setInterval(() => { if (fs.existsSync(top + "/decide." + process.pid)) { settle({ decision: "approved" }, 500); fs.writeFileSync(top + "/taken." + process.pid, ""); } }, 20);
const srv = require("http").createServer((q, r) => { if (q.url === "/api/exit") process.env.PN_STAYS === "silent" ? (r.setHeader("connection", "close"), srv.close()) : process.env.PN_STAYS || settle({ decision: "dismissed" }, 20); r.end(JSON.stringify(q.url === "/api/diff" ? { serverSession: "s" + process.pid } : { filePath: a[1] })); });
if (!process.env.PN_SILENT) srv.listen(0, "127.0.0.1", () => fs.writeFileSync(process.env.PLANNOTATOR_READY_FILE, JSON.stringify({ url: "http://localhost:" + srv.address().port }) + "\\n"));
`;
// With SESSION_NODE the command is the one of a shell's line, and zsh replaces itself by it.
const SESSION = `const fs = require("fs"), [to, ...line] = process.argv.slice(1), run = require("child_process").execFileSync; fs.writeFileSync(to + ".tmp", process.env.SESSION_NODE ? run("/bin/zsh", ["-f", "-c", '"' + [process.env.SESSION_NODE, ...line].join('" "') + '"']) : run(process.execPath, line)); fs.renameSync(to + ".tmp", to); setTimeout(() => process.exit(0), 300000);`;
// Ends the process that starts the other, as KILL_WHO and KILL_WHEN say, by SIGKILL. A start first starts the keepers again that somebody killed in the hubs beside it: not those.
// noted: the page is on record and not told to begin. told: it was just told. heard: the file with its address is just gone. Of the keepers only the first, which has the page's command line, and not the one that follows it.
const KILLER = `const cp = require("child_process"), fs = require("fs"), real = cp.spawn, rm = fs.rmSync, { KILL_WHO, KILL_WHEN } = process.env, kill = (when, it = true) => it && when === KILL_WHEN && process.kill(process.pid, "SIGKILL");
if (process.argv[2] === KILL_WHO && (KILL_WHO === "start" || process.argv.at(-1)[0] === "{")) {
  cp.spawn = (...a) => { const it = KILL_WHO !== "start" || a[1].includes(process.argv[3]); kill("before", it); const kid = real(...a), end = kid.stdin?.end; kill("after", it); if (end) kid.stdin.end = (...b) => { kill("noted"); end.apply(kid.stdin, b); kill("told"); }; return kid; };
  fs.rmSync = (file, o) => { rm(file, o); kill("heard", String(file).endsWith(".ready")); };
}`;
// key: what the script is asked for beside the hub. at: where it keeps the page. yes: what read says of an approval. failed: what start says without a page.
const KINDS = {
  "approval.cjs": { key: () => ["PLAN"], more: () => ["--run", "run_1"], at: "approvals/PLAN", yes: /^decision: approved/, failed: /^failed: / },
  "specreview.cjs": { key: () => [], more: () => [], at: "spec-review", yes: /^decision: approved/, failed: /^failed: / },
  "codereview.cjs": { key: () => ["N1"], more: h => [h.wt], at: "code-review/N1", yes: /^approved: unit 1/, failed: /^chat: .*the page did not open/ },
};
const alive = pid => { assert.ok(pid > 1, "there is none to ask about"); try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = (pid, what) => until(`${what} to end`, () => !alive(pid));
const both = (name, fn) => { for (const [channel, root] of [["Stable", ""], ["Canary", "canary/"]]) test(`${channel}: ${name}`, { timeout: 120000 }, t => fn(t, lab(t, path.join(ROOT, root, "skills/hub"), root ? "_hub-canary" : "_hub"))); };

function lab(t, skill, hubs) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pages-end-"))), bin = path.join(top, "bin");
  fs.mkdirSync(bin);
  for (const [name, text] of [["plannotator", PN], ["orca", "#!/bin/sh\necho '{}'\n"]]) fs.writeFileSync(path.join(bin, name), text, { mode: 0o755 });
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, PN_TOP: top, VERA_PAGE_LOOK_MS: "100", VERA_OWNER_MS: "100", VERA_LOST_MS: String(LIMIT), VERA_SILENT_MS: String(LIMIT), VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_CACHE_DIR: top, VERA_TRANSCRIPTS: top, ...WAITS(60000) };
  const pages = () => { try { return fs.readFileSync(path.join(top, "pages"), "utf8").trim().split("\n").map(l => JSON.parse(l)); } catch { return []; } };
  const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
  const run = (...args) => execFileSync(process.execPath, args, { env, encoding: "utf8" }).trim();
  const listed = (...dirs) => execFileSync("/bin/ps", ["-ww", "-A", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(l => dirs.some(d => l.includes(d + "/") || l.includes(d + " ") || l.endsWith(d)));
  const end = lines => endOwn(lines.map(l => ({ pid: parseInt(l), at: Date.now(), words: top }))).length; // lines of listed(): each names this folder, which no other program does
  atEnd(t, async () => {
    await until("all of it to exit before cleanup", () => !end(listed(top)));
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const start = (...args) => spawn(process.execPath, args, { env, stdio: "ignore" });
  fs.writeFileSync(path.join(top, "killer.cjs"), KILLER);
  // A hub beside the others, for a page of this script, and the worktree of a change.
  const hub = (name, script) => {
    const kind = KINDS[script], dir = path.join(top, hubs, name), wt = path.join(top, "wt", name);
    for (const d of [path.join(dir, "approvals"), wt]) fs.mkdirSync(d, { recursive: true });
    for (const f of ["spec.md", "approvals/PLAN.md"]) fs.writeFileSync(path.join(dir, f), "# Text\n");
    const git = (...args) => execFileSync("git", ["-C", wt, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" });
    git("init", "-q"); git("commit", "-q", "--allow-empty", "-m", "base"); fs.writeFileSync(path.join(wt, "a"), "1\n");
    const put = (file, text) => { fs.writeFileSync(path.join(dir, file + ".tmp"), text); fs.renameSync(path.join(dir, file + ".tmp"), path.join(dir, file)); };
    const args = what => [path.join(skill, "scripts", script), what, dir, ...kind.key()];
    const h = { hub: dir, wt, args, watch: path.join(dir, kind.at, script === "codereview.cjs" ? "u1.watch" : "r1.watch"), state: o => put("state.js", `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "claude-app", lanes: [], ...o })};\n`), live: o => put("live.js", `window.HUB_LIVE = ${JSON.stringify(o)};\n`) };
    h.state({});
    return Object.assign(h, { line: [...args("start"), ...kind.more(h)], read: () => run(...args("read")), stop: () => run(...args("stop")) });
  };
  const withEnv = (more, fn) => { const was = { ...env }; Object.assign(env, more); try { return fn(); } finally { for (const k of Object.keys(more)) delete env[k]; Object.assign(env, was); } };
  const start2 = (h, script, more = {}) => withEnv(more, () => start(...h.line));
  // What start prints, or the command in `line`, by a process that ends with it. Empty when somebody killed it, as this does with one that says nothing for 90 s.
  const begun = (h, script, more = {}, line = h.line) => new Promise(resolve => withEnv(more, () => execFile(process.execPath, line, { env, encoding: "utf8", timeout: 90000, killSignal: "SIGKILL" }, (e, out) => resolve(out))));
  // A session of its own that runs start and lives on.
  const session = (h, script, name) => { const to = path.join(top, name + ".said"), kid = start("-e", SESSION, to, ...h.line); return { kid, said: async () => { await until("the page of " + name, () => fs.existsSync(to)); return fs.readFileSync(to, "utf8"); } }; };
  const pagesOf = h => pages().filter(p => p.args.some(a => a.startsWith(h.hub + path.sep) || a === h.wt));
  // Each process whose command line names the hub or its worktree: whoever keeps a page, and the page.
  const named = h => listed(h.hub, h.wt);
  const keeps = h => { try { return alive(json(h.watch).pid); } catch { return false; } }; // not yet: the file is not there, or the keeper has not signed it
  const open = async (name, script, more = {}) => {
    const h = hub(name, script), s = withEnv(more, () => session(h, script, name)), said = await s.said();
    assert.match(said, /^open: /);
    const keeper = fs.existsSync(h.watch) ? json(h.watch).pid : 0, page = pagesOf(h)[0].pid;
    return Object.assign(h, { said, url: said.match(/http:\S+/)[0], page, keeper, session: s.kid, decide: async () => { fs.writeFileSync(path.join(top, "decide." + page), ""); await until("the page to hear the decision", () => fs.existsSync(path.join(top, "taken." + page))); }, kill: async pid => { assert.equal(end(named(h).filter(l => parseInt(l) === pid)), 1, "there is none to kill"); await gone(pid, "what was killed"); } });
  };
  return { top, end, hub, open, start, start2, withEnv, begun, session, keeps, pagesOf, named, json, run, skill, killer: path.join(top, "killer.cjs") };
}

for (const script of Object.keys(KINDS)) both(`a page of ${script} ends once its hub is closed, its folder or its record is gone or its session is lost, and stays while the hub lives, however old it is`, async (t, l) => {
  const [lives, closed, folder, record, lost, decided] = await Promise.all(["lives", "closed", "folder", "record", "lost", "decided"].map(name => l.open(name, script)));
  const from = Date.now(); closed.state({ closed: true });
  for (const gone of [folder.hub, path.dirname(path.dirname(record.watch))]) fs.rmSync(gone, { recursive: true, force: true, maxRetries: 10 });
  lost.session.kill("SIGKILL");
  await decided.decide(); decided.state({ closed: true });
  for (const [what, h] of Object.entries({ closed, folder, record, lost, decided })) { await gone(h.page, `the page whose hub is ${what}`); await gone(h.keeper, `the keeper whose hub is ${what}`); }
  assert.match(decided.read(), KINDS[script].yes, "a decision on its way when the hub closed is kept");
  assert.doesNotMatch(closed.read(), KINDS[script].yes);
  await sleep(Math.max(0, from + 3 * LIMIT - Date.now()));
  assert.ok(alive(lives.page) && alive(lives.keeper), "past both limits, with no sync and no word of the hub: its session lives");
  await lives.decide();
  for (const [pid, what] of [[lives.page, "the page the developer decided"], [lives.keeper, "its keeper"]]) await gone(pid, what);
  assert.match(lives.read(), KINDS[script].yes);
  assert.ok(!fs.existsSync(lives.watch), "it takes its file along");
});

both("where ps is slow, as on a busy computer, a page names its session, and none is left of a keeper that was killed as it began", async (t, l) => {
  fs.writeFileSync(path.join(l.top, "bin", "ps"), "#!/bin/sh\ncase \"$1\" in -A) sleep 6;; esac\nexec /bin/ps \"$@\"\n", { mode: 0o755 });
  const killed = (name, when) => { const h = l.hub(name, "approval.cjs"); return l.begun(h, "approval.cjs", { NODE_OPTIONS: `--require ${l.killer}`, KILL_WHO: "watch", KILL_WHEN: when }).then(out => Object.assign(h, { out })); };
  const [h, after, told] = await Promise.all([l.open("slow", "approval.cjs"), killed("after", "after"), killed("told", "told")]);
  assert.equal(l.json(h.watch.replace(/watch$/, "owner")).owner?.pid, h.session.pid, "without it the page ends at the limit for none told");
  for (const [{ out }, says] of [[after, /^failed: /], [told, /^open: /]]) assert.match(out, says);
  await until("nothing to be left of the page that never began", () => !l.named(after).length);
  told.state({ closed: true });
  await until("the page that was told to begin to end with its hub", () => !l.named(told).length);
});
both("what the sync says of the session counts: one that is gone ends the page, one that only gave no sign does not while it lives, and a sync that runs decides alone", async (t, l) => {
  const never = { VERA_LOST_MS: "1e12", VERA_SILENT_MS: "1e12" }, ended = (why, at = Date.now() + 1000) => ({ ended: { at: new Date(at).toISOString(), why } });
  const [said, silent, older, runs, untold] = await Promise.all(["said", "silent", "older", "runs", "untold"].map(name => l.open(name, "specreview.cjs", ["runs", "untold"].includes(name) ? {} : never)));
  runs.live({}); // written just now, as a sync does in each pass
  older.live(ended("gone", Date.now() - 3600000));
  silent.live(ended("silent"));
  fs.writeFileSync(untold.watch.replace(/watch$/, "owner"), JSON.stringify({ owner: null }));
  await gone(untold.page, "the page with no owner told, at the longer limit");
  await runs.kill(runs.session.pid);
  said.live(ended("gone"));
  await gone(said.page, "the page whose hub the sync calls gone");
  await sleep(2 * LIMIT);
  for (const [what, h] of Object.entries({ silent, older, runs })) assert.ok(alive(h.page) && alive(h.keeper), what);
  silent.session.kill("SIGKILL");
  await gone(silent.page, "the page whose hub gave no sign, once its session ended too");
});

for (const script of Object.keys(KINDS)) both(`${script}: a page that a second session finds open is that session's from then on`, async (t, l) => {
  const h = await l.open("h", script), second = l.session(h, script, "second");
  assert.equal(await second.said(), h.said, "the same page");
  await h.kill(h.session.pid);
  await sleep(3 * LIMIT);
  assert.ok(alive(h.page) && alive(h.keeper), "the first session is gone past the limit, and the second lives");
  second.kid.kill("SIGKILL");
  await gone(h.page, "the page once the second session is gone too");
});

// Whoever starts a process is killed right before and right after it did: start, which starts the keeper, and the keeper, which starts the page.
for (const script of Object.keys(KINDS)) both(`${script}: nothing is left of a page whose start or whose keeper was killed in the moment something began`, async (t, l) => {
  const { failed } = KINDS[script], open = /^open: /, none = /^$/, says = { "start before": none, "start after": none, "start after, and stop": none, "watch before": failed, "watch after": failed, "watch noted": failed, "watch told": open, "watch heard": open };
  const hubs = await Promise.all(Object.keys(says).map(async (c, k) => {
    const [who, when] = c.split(/[ ,]+/), h = l.hub("h" + k, script), out = await l.begun(h, script, { NODE_OPTIONS: `--require ${l.killer}`, KILL_WHO: who, KILL_WHEN: when });
    return Object.assign(h, { c, out });
  }));
  const of = Object.fromEntries(hubs.map(h => [h.c, h]));
  for (const h of hubs) assert.match(h.out, says[h.c], h.c);
  for (const c of ["start before", "watch before", "watch after", "watch noted"]) await until(`nothing to run after "${c}", while its hub lives`, () => !l.named(of[c]).length);
  // The start that was killed told nobody of its page: the next one finds it, and opens no second. It also has another keeper go on with a page that lost its own.
  for (const c of ["start after", "watch told", "watch heard"]) { await until("the first keeper to run", () => fs.existsSync(of[c].watch)); assert.match(await l.begun(of[c], script), /^open: .*\((?:round|unit) 1\)/, c); await until(`a keeper after "${c}"`, () => l.keeps(of[c])); }
  assert.deepEqual(["start after", "watch told", "watch heard", "watch before", "watch after", "watch noted"].map(c => l.pagesOf(of[c]).length), [1, 1, 1, 0, 0, 0]);
  const stopped = of["start after, and stop"];
  await until("its keeper to run", () => fs.existsSync(stopped.watch));
  assert.match(stopped.stop(), /^stopped: /);
  await until("the page that was stopped to end", () => !l.named(stopped).length);
  for (const h of hubs) h.state({ closed: true });
  for (const h of hubs) await until(`what was left after "${h.c}" to end`, () => !l.named(h).length);
});

both("a page whose start was killed while it waited for the address ends when none comes", async (t, l) => {
  await Promise.all(Object.keys(KINDS).map(async script => {
    const h = l.hub(script, script), kid = l.start2(h, script, { PN_SILENT: "1", ...WAITS(6000) });
    await until("the page that gives no address", () => l.pagesOf(h).length);
    kid.kill("SIGKILL");
    await until("the page and its keeper to end", () => !l.named(h).length);
  }));
});

both("a page that gives no address ends too when its keeper is killed while it waits for one, and no command waits for longer than two keepers need", async (t, l) => {
  const env = { PN_SILENT: "1", ...WAITS(15000) }; // long enough for two keepers to begin on a slow computer, before the page ends for its silence
  await Promise.all(Object.keys(KINDS).flatMap(script => ["start", "read", "stop"].map(async asks => {
    const h = l.hub(asks + script, script), out = l.begun(h, script, env), at = () => { try { return l.json(h.watch); } catch { return {}; } };
    const now = await until("the shell to become the page that gives no address", () => { const pid = at().page?.pid, now = pid ? l.named(h) : []; return now.some(x => parseInt(x) === pid && !x.includes(" vera-page ")) && now; });
    if (asks !== "start") l.end(now.filter(x => x.includes(" start ")));
    const { pid, page, argv } = at();
    assert.equal(l.end(now.filter(x => parseInt(x) === pid)), 1, "its keeper waits for the address");
    if (asks === "start") { // two keepers follow, and the one that the other passed leaves at once, before it could end the page
      const first = await until("a keeper to follow", () => ![pid, undefined].includes(at().pid) && at().pid); l.withEnv(env, () => l.start(...argv));
      await gone(first, "the keeper that another one passed");
      assert.ok(alive(page.pid), "the page is the other one's");
      assert.match(await out, /^(failed|chat): .*no address within 15000 ms/);
    } else assert.match(await l.begun(h, script, env, h.args(asks)), /^(decision: none|nothing open|pending: unit 1, shown in the chat)/);
    await until(`the page and its keeper to end after ${asks}`, () => !l.named(h).length, 60000);
  })));
  const h = l.hub("dumb", "specreview.cjs"), put = (file, o) => fs.writeFileSync(file, JSON.stringify(o));
  fs.mkdirSync(path.dirname(h.watch)), put(path.join(path.dirname(h.watch), "open.json"), { round: 1 }), put(h.watch, { pid: process.pid, argv: [], page: {} });
  assert.match(await l.begun(h, "", { ...WAITS(500), VERA_PAGE_WORD_MS: "500" }, h.args("read")), /^decision: none/, "a keeper that says nothing");
});

both("a page that an older version opened, which only its record names, gets a keeper by the next start of any page and ends with its hub", async (t, l) => {
  const hubs = await Promise.all(["own", "beside"].flatMap(who => Object.keys(KINDS).map(async script => Object.assign(await l.open(who + script, script), { script, who }))));
  for (const h of hubs) { // once no start runs any more, which would have another keeper follow
    const dir = path.dirname(h.watch), file = ["open.json", "record.json"].map(f => path.join(dir, f)).find(f => fs.existsSync(f)), old = l.json(file), page = old.units ? old.units[0] : old;
    await h.kill(h.keeper);
    for (const ext of ["watch", "owner"]) fs.rmSync(h.watch.replace(/watch$/, ext));
    Object.assign(page, { born: undefined, ...(page.mark ? { token: page.mark, mark: undefined } : {}) }); fs.writeFileSync(file, JSON.stringify(old));
  }
  for (const h of hubs.filter(h => h.who === "own")) assert.equal(await l.begun(h, h.script, { VERA_LOST_MS: "1e12", VERA_SILENT_MS: "1e12" }), h.said, "the same page"); // no limit is looked at here
  for (const h of hubs) { await until("its keeper to run", () => l.keeps(h)); assert.ok(alive(h.page)); h.state({ closed: true }); }
  for (const h of hubs) { await gone(h.page, "the page of the older version"); await until("its keeper to leave", () => !fs.existsSync(h.watch)); }
});

for (const script of Object.keys(KINDS)) both(`the next start of ${script} ends the pages whose keeper was killed, and no process that is not the one recorded`, async (t, l) => {
  const names = Object.keys(KINDS), hubs = await Promise.all([...names, "specreview.cjs", "specreview.cjs", "specreview.cjs"].map((kind, k) => l.open("h" + k, kind))), [other, doubt, asked] = hubs.slice(names.length);
  for (const h of hubs) { await h.kill(h.keeper); h.state({ closed: true }); }
  const { page } = l.json(other.watch), change = (h, more) => { const w = l.json(h.watch); fs.writeFileSync(h.watch, JSON.stringify({ ...w, page: { ...w.page, ...more } })); };
  await until("the second in which the page began to be over", () => Date.now() > Date.parse(page.born + " UTC") + 1000); // ps names no smaller part of it
  const twin = l.start("-e", "setTimeout(() => process.exit(0), 300000)", "plannotator", page.mark); // the same words, and begun later
  change(other, { pid: twin.pid, url: "http://127.0.0.1:9" });
  change(doubt, { born: undefined, url: "http://127.0.0.1:9" });
  change(asked, { born: undefined });
  await l.open("next", script);
  for (const h of [...hubs.slice(0, names.length), asked]) { await gone(h.page, "a page whose keeper was killed"); await until("its new keeper to leave", () => !fs.existsSync(h.watch)); }
  await until("the keeper of the other program to leave", () => !fs.existsSync(other.watch));
  if (script === "specreview.cjs") await sleep(5000); // a page that does not end when it is asked gets a signal after 4 s
  assert.ok(alive(twin.pid), "a program that got the pid of a page lives on");
  assert.ok(alive(doubt.page), "a page whose start time nobody recorded, and that does not say that it is this page, is left alone");
});

// An older version recorded no start time. Such a page is asked at its own address; a program that has its id and its words by now lives on, and so does a page that only stops to answer when it is asked. The address on record is another page's by then, which is not asked.
both("no command of the hub ends a process by its id and its words alone: without a start time it asks the page, and says which one it leaves", async (t, l) => {
  const asks = { "approval.cjs": ["stop", "read", "start", "void"], "specreview.cjs": ["stop", "read", "start"], "codereview.cjs": ["stop", "read", "approve", "start", "void"] }; fs.writeFileSync(path.join(l.top, "bin", "ps"), '#!/bin/sh\n[ "$END" = "$3" ] && /bin/ps -ww -p "$3" -o command= | grep -q "$PN_TOP/" && kill -9 "$3" && sleep 0.2\nexec /bin/ps "$@"\n', { mode: 0o755 }); // END: a page that ends in the moment ps is asked about it
  await Promise.all(Object.keys(asks).map(async script => {
    const [h, stays, talks] = await Promise.all([{}, { PN_STAYS: "silent" }, { PN_STAYS: "talks" }].map((more, k) => l.open(script + k, script, more))), at = x => path.dirname(x.watch), review = script === "codereview.cjs", file = review ? "record.json" : "open.json"; for (const x of [h, stays, talks]) { await x.kill(x.keeper); x.was = fs.readFileSync(path.join(at(x), file), "utf8"); } const { url } = stays;
    const ask = async (x, what, more, decision) => { const o = JSON.parse(x.was); Object.assign(review ? o.units[0] : o, { born: undefined, ...more }); for (const f of fs.readdirSync(at(x))) if (/^[ru]1\.(json|read|out|ended|watch|owner)$/.test(f)) fs.rmSync(path.join(at(x), f)); // on the record as an older version left it, without what a command added since
      fs.writeFileSync(path.join(at(x), file), JSON.stringify(o)); if (decision) fs.writeFileSync(path.join(at(x), "r1.json"), JSON.stringify({ decision })); return l.begun(x, script, {}, what === "start" ? x.line : x.args(what)); };
    assert.match(await ask(h, "stop"), /^stopped: /); await gone(h.page, "the page that was asked"); const twin = l.start("-e", "setTimeout(() => process.exit(0), 300000)", "plannotator", review ? h.wt : path.join(at(h), "r1.json")); for (const x of [h, talks]) for (const f of [path.join(x.wt, "a"), path.join(x.hub, "spec.md"), path.join(x.hub, "approvals/PLAN.md")]) fs.writeFileSync(f, "another text\n"); // start ends a page that shows an older one, and read one that was decided
    for (const what of asks[script]) for (const decision of what === "read" && !review ? ["", "approved"] : [""]) { const out = await ask(h, what, { pid: twin.pid, url }, decision);
      assert.ok(alive(twin.pid), `${script} ${what}: the other program lives on`); assert.ok(out.includes(what === "void" ? `close that tab, ${url},` : `close ${url}`), `${script} ${what}: ${out}`); }
    for (const what of asks[script].filter(a => ["start", "approve"].includes(a))) { const out = await ask(talks, what); assert.ok(alive(talks.page) && out.includes(`close ${talks.url}`), `${script} ${what}, of a page that stays and goes on to answer: ${out}`); }
    assert.ok(await fetch(url), "the page at that address was not asked to end"); const out = await ask(stays, "stop"); assert.ok(out.startsWith("still open: ") && out.includes(`close ${url}`), out); assert.ok(alive(stays.page), "a page that stays when it is asked"); assert.match(await l.begun(stays, script, { END: String(stays.page) }, stays.args("stop")), /^(stopped|nothing open): /, "a page that ends in the moment ps is asked"); }));
});

both("where the computer has no ps, a page that was asked to end and stays is not taken for one that ended, and the command names it", async (t, l) => {
  const bare = path.join(l.top, "bare"), asks = { "approval.cjs": ["stop", "read", "void"], "specreview.cjs": ["stop", "read"], "codereview.cjs": ["stop", "void"] };
  fs.mkdirSync(bare); for (const [name, to] of [["node", process.execPath], ["plannotator", path.join(l.top, "bin/plannotator")]]) fs.symlinkSync(to, path.join(bare, name));
  await Promise.all(Object.keys(asks).flatMap(script => asks[script].map(async what => {
    const h = await l.open(what + script, script, { PN_STAYS: "silent" }); await h.kill(h.keeper);
    if (what === "read") fs.writeFileSync(path.join(path.dirname(h.watch), "r1.json"), JSON.stringify({ decision: "approved" }));
    const out = await l.begun(h, script, { PATH: bare }, h.args(what));
    assert.ok(alive(h.page) && out.includes(what === "void" ? `close that tab, ${h.url},` : `close ${h.url}`), `${script} ${what}: ${out}`);
  })));
});

both("without ps the page ends with its hub all the same, and its keeper with it, and so does one that gives no address", async (t, l) => {
  fs.writeFileSync(path.join(l.top, "bin", "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  for (const script of Object.keys(KINDS)) {
    const h = l.hub(script, script), mute = l.hub("mute" + script, script);
    assert.match(await l.begun(h, script), /^open: /);
    assert.match(await l.begun(mute, script, { PN_SILENT: "1", ...WAITS(1000) }), KINDS[script].failed);
    h.state({ closed: true });
    for (const x of [h, mute]) await until("the page and its keeper to end", () => !l.named(x).length);
  }
});

both("a page is its session's although ps gave the command that opened it no answer at first", async (t, l) => {
  fs.writeFileSync(path.join(l.top, "first"), ""), fs.writeFileSync(path.join(l.top, "bin", "ps"), `#!/bin/sh\ncase "$1" in -A) rm "${l.top}/first" 2> /dev/null && exit 2;; esac\nexec /bin/ps "$@"\n`, { mode: 0o755 });
  const h = await l.open("missed", "specreview.cjs");
  assert.deepEqual([fs.existsSync(path.join(l.top, "first")), l.json(h.watch.replace(/watch$/, "owner")).owner?.pid], [false, h.session.pid]);
});

for (const script of Object.keys(KINDS)) both(`a page of ${script} is its session's where node is a launcher that the session started with no shell between`, async (t, l) => {
  launcher(path.join(l.top, "bin"));
  const h = await l.open("launched", script, { SESSION_NODE: path.join(l.top, "bin", "node") });
  assert.equal(l.json(h.watch.replace(/watch$/, "owner")).owner?.pid, h.session.pid, "not the launcher, which ended with the command");
  await sleep(3 * LIMIT), assert.ok(alive(h.page), "its session lives");
  h.session.kill("SIGKILL"), await gone(h.page, "the page whose session was killed");
});

both("an orca that takes no SIGTERM does not hold the keeper of a page that was decided", async (t, l) => {
  fs.writeFileSync(path.join(l.top, "bin", "orca"), `#!/usr/bin/env node\nprocess.on("SIGTERM", () => {});\nrequire("fs").writeFileSync(${JSON.stringify(path.join(l.top, "sends"))}, String(process.pid));\nsetTimeout(() => process.exit(0), 300000);\n`, { mode: 0o755 });
  const h = await l.open("h", "approval.cjs", { VERA_WAKE_TIMEOUT_MS: "2000" }), sends = path.join(l.top, "sends");
  await h.decide();
  await until("the message to the hub", () => fs.existsSync(sends) && fs.readFileSync(sends, "utf8"));
  h.state({ closed: true });
  await gone(h.keeper, "the keeper");
  await gone(Number(fs.readFileSync(sends, "utf8")), "the orca that was called last");
});

both("the sync starts a killed keeper again as it ends, by a close or by the loss of its session, and leaves the file of one whose version is gone", async (t, l) => {
  for (const [name, end] of [["closed", h => h.state({ closed: true })], ["lost", h => h.kill(h.session.pid)]]) {
    const h = await l.open(name, "codereview.cjs"), old = path.join(h.hub, "spec-review", "r1.watch");
    await h.kill(h.keeper);
    fs.mkdirSync(path.dirname(old), { recursive: true }); fs.writeFileSync(old, JSON.stringify({ pid: h.keeper, argv: [path.join(l.top, "gone", "specreview.cjs"), "watch"] }));
    await end(h);
    assert.ok(alive(h.page), "nobody ends it yet");
    fs.copyFileSync(path.join(l.skill, "templates/sync.cjs"), path.join(h.hub, "sync.cjs"));
    const sync = l.start(path.join(h.hub, "sync.cjs"));
    await gone(sync.pid, "the sync");
    await gone(h.page, "the page");
    assert.ok(fs.existsSync(old), "the next start of a page finds it");
  }
});
