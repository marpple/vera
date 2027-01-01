"use strict";
// The preview's update notice: its sync.cjs loop asks the repository which version is the newest, the dashboard shows a newer
// one beside its own, and the button behind it is an answer of the kind "update" that the hub acts on (update.md, "An update
// asked for on the dashboard"). No page and no sync runs an install command.
// Stable holds the same code, with its own version in its sync and its own place for the notice in its page: the packager writes the preview's in their place.
// Also here: the time the hub started, in the dashboard's line of facts, is written on a 24-hour clock.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd, unchannel, asPreview } = require("./helpers.cjs");
const { settings } = require("./page.cjs");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const preview = (...p) => read("canary", "skills", "hub", ...p);
const OWN = preview("VERSION").trim();
const [MAJOR, MINOR, PATCH] = OWN.split(".").map(Number);
const NEWER = `${MAJOR}.${MINOR}.${PATCH + 1}`, NEXT = `${MAJOR}.${MINOR}.${PATCH + 2}`, OLDER = "0.0.1";

const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00",
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main" }] }], workers: [], decisions: [], needs: [], log: [], ...o });

// A server that stands in for the repository's main branch: `says` is what it answers next, a version or one of the faults.
async function repository(t) {
  const hits = [], open = new Set();
  const srv = { says: NEWER, hits };
  const server = http.createServer((req, res) => {
    hits.push(req.headers["user-agent"]);
    open.add(res);
    res.on("close", () => open.delete(res));
    if (srv.says === "hang") return; // never answers
    if (srv.says === "refused") return res.writeHead(500).end();
    if (srv.says === "moved") return res.writeHead(302, { location: "/elsewhere" }).end();
    res.writeHead(200, { "content-type": "application/json" }).end(srv.says === "garbage" ? "{ not json" : JSON.stringify({ name: "x", version: srv.says }));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  atEnd(t, () => { for (const res of open) res.destroy(); server.close(); });
  srv.url = `http://127.0.0.1:${server.address().port}/plugin.json`;
  return srv;
}

// A hub folder with the preview's sync.cjs in loop mode, an `orca` and a `gh` that only record what they were asked, and
// that server as the place it asks for the newest version.
async function hub(t, s, given = {}) {
  const env = { ...given };
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-update-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "orca-calls");
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh", "osascript"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "sync.cjs"), (env.edit || (x => x))(preview("templates", "sync.cjs")));
  delete env.edit;
  const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
  write(typeof s === "function" ? s(top) : s);
  // A long timeout unless the test names one: on a slow machine the one lookup of a test must not end before its answer.
  const all = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "60", VERA_UPDATE_TIMEOUT_MS: "30000", ...env };
  if (!("ORCA_TERMINAL_HANDLE" in env)) delete all.ORCA_TERMINAL_HANDLE; // the sync records the terminal of an install: never the one these tests run in
  delete all.VERA_UPDATE_CHECK; // a developer's own setting must not turn the lookup of these tests off
  Object.assign(all, env);
  let kid = null;
  const live = () => {
    try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); }
    catch { return null; }
  };
  const gone = () => !kid || kid.exitCode !== null || kid.signalCode !== null;
  const stop = async () => { if (!gone()) kid.kill("SIGKILL"); await until("the sync to exit", gone); };
  const start = async () => {
    fs.rmSync(path.join(dir, "live.js"), { force: true });
    kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: all, stdio: "ignore" });
    await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  };
  atEnd(t, async () => { await stop(); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }); // a tool the killed sync started can still write its line in the folder
  await start();
  const post = (body, headers = {}) => new Promise((resolve, reject) => {
    const { port, token } = live().walk;
    const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST", headers }, res => {
      let text = "";
      res.on("data", d => { text += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {} }));
    });
    req.on("error", reject);
    req.end(JSON.stringify({ token, ...body }));
  });
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env: all });
  return { top, dir, live, post, run, start, stop, write, feedback: () => JSON.parse(run("--feedback")), calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
}
// A few cycles later: what a loop that has nothing to add would have written by then.
const cycles = async (h, n = 3) => { for (let k = 0; k < n; k++) { const at = h.live()?.at; await until("the next cycle", () => h.live() && h.live().at !== at); } };

test("the loop names a newer version in live.js, and none for the same or an older one", async t => {
  const repo = await repository(t);
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url, VERA_UPDATE_EVERY_MS: "100" });
  assert.deepStrictEqual((await until("the newer version", () => h.live()?.update)), { version: NEWER });
  assert.strictEqual(repo.hits[0], "vera-hub", "it asks as latest.cjs does");
  for (const same of [OWN, OLDER, `v${OWN}`]) {
    repo.says = same;
    await until(`live.js without ${same}`, () => h.live() && !h.live().update);
    repo.says = NEWER;
    await until("the newer version again", () => h.live()?.update);
  }
});

test("the lookup is made when the loop starts and then once an hour, not every cycle", async t => {
  const repo = await repository(t);
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url });
  await until("the newer version", () => h.live()?.update);
  await cycles(h, 6);
  assert.strictEqual(repo.hits.length, 1, "one request for the first hour");
  assert.match(preview("templates", "sync.cjs"), /UPDATE_EVERY_MS = Number\(process\.env\.VERA_UPDATE_EVERY_MS\) \|\| 3600000/);
});

test("VERA_UPDATE_CHECK=0 makes no request and shows nothing", async t => {
  const repo = await repository(t);
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url, VERA_UPDATE_EVERY_MS: "100", VERA_UPDATE_CHECK: "0" });
  await cycles(h, 5);
  assert.strictEqual(repo.hits.length, 0);
  assert.strictEqual(h.live().update, undefined);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER })).status, 409, "and takes no answer for a version it never read");
});

test("a lookup that fails shows nothing, and a later one that fails keeps what an earlier one found", { timeout: 180000 }, async t => {
  const repo = await repository(t);
  repo.says = "refused";
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url, VERA_UPDATE_EVERY_MS: "100", VERA_UPDATE_TIMEOUT_MS: "200" });
  const asked = async (n = 2) => { const from = repo.hits.length; await until("the next lookups", () => repo.hits.length >= from + n); await cycles(h, 2); };
  for (const fault of ["refused", "moved", "garbage", "hang"]) {
    repo.says = fault;
    await asked();
    assert.strictEqual(h.live().update, undefined, `nothing after ${fault}`);
  }
  repo.says = NEWER;
  await until("the newer version", () => h.live()?.update);
  for (const fault of ["refused", "garbage", "hang"]) {
    repo.says = fault;
    await asked();
    assert.deepStrictEqual(h.live().update, { version: NEWER }, `kept through ${fault}`);
  }
  // Nothing listens there at all.
  await h.stop();
  const dead = await hub(t, state(), { VERA_CANARY_LATEST_URL: "http://127.0.0.1:1/plugin.json", VERA_UPDATE_EVERY_MS: "100" });
  await cycles(dead, 5);
  assert.strictEqual(dead.live().update, undefined);
});

test("a lookup that failed is made again within the hour, and a copy without a version of its own asks nothing", { timeout: 180000 }, async t => {
  const repo = await repository(t);
  repo.says = "refused";
  // An hour between lookups, as a hub has it, and a retry the test can wait for.
  const edit = js => { assert.strictEqual(js.split("Math.min(UPDATE_EVERY_MS, 300000)").length, 2, "five minutes after a failure"); return js.replace("Math.min(UPDATE_EVERY_MS, 300000)", "Math.min(UPDATE_EVERY_MS, 150)"); };
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url, edit });
  await until("the lookups that fail", () => repo.hits.length >= 2);
  repo.says = NEWER;
  await until("the newer version", () => h.live()?.update);
  const hits = repo.hits.length;
  await cycles(h, 6);
  assert.strictEqual(repo.hits.length, hits, "and after one that was read, not before the hour is over");
  await h.stop();
  // A copy that was not packaged: nothing to compare with, so no request.
  const bare = js => { assert.strictEqual(js.split(`const OWN_VERSION = "${OWN}";`).length, 2); return js.replace(`const OWN_VERSION = "${OWN}";`, 'const OWN_VERSION = "";'); };
  const none = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url, VERA_UPDATE_EVERY_MS: "100", edit: bare });
  await cycles(none, 5);
  assert.strictEqual(repo.hits.length, hits);
  assert.strictEqual(none.live().update, undefined);
  assert.strictEqual((await none.post({ kind: "update", ref: NEWER })).status, 409);
});

test("the button's answer is saved once for the version the sync read, wakes the hub, and shows its workspace", async t => {
  const repo = await repository(t);
  repo.says = "refused";
  const h = await hub(t, top => state({ hubWorktree: top }), { VERA_CANARY_LATEST_URL: repo.url, VERA_UPDATE_EVERY_MS: "100" });
  await until("a lookup that found nothing", () => repo.hits.length);
  assert.deepStrictEqual((await h.post({ kind: "update", ref: NEWER })).body, { why: "gone" }, "no answer for a version the sync did not read itself");
  repo.says = NEWER;
  await until("the newer version", () => h.live()?.update);
  for (const ref of [`${MAJOR + 1}.0.0`, OWN, OLDER, "newest", `${NEWER}; rm -rf .`]) assert.strictEqual((await h.post({ kind: "update", ref })).status, 409, `not for ${ref}`);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER })).status, 201);
  assert.deepStrictEqual((await h.post({ kind: "update", ref: NEWER })).body, { why: "sent" }, "one answer until the hub handled it");
  const list = h.feedback();
  assert.deepStrictEqual(list.map(a => [a.action, a.kind, a.ref, a.from]), [["answer", "update", NEWER, OWN]]);
  // What to do with it travels with the answer: the file that says so can be gone with the skill's folder, the hub folder's sync is not.
  assert.strictEqual(list[0].how, 'Follow references/update.md, "An update asked for on the dashboard". When this skill\'s folder is gone, another session updated this install: read that file in the folder of the new version, beside where yours was, and run this skill\'s scripts from there.');
  await until("the answer in live.js", () => h.live().answers.some(a => a.kind === "update" && a.ref === NEWER));
  await until("the hub to be told", () => /orchestration send --to run:run_1 --type question --subject update: page answer /.test(h.calls()));
  await until("the hub's workspace to come to the front", () => h.calls().includes(`worktree activate --worktree path:${h.top} --json`));
  assert.doesNotMatch(h.calls(), /plugin|marketplace|agent launch/, "the sync runs no update and starts no session");
  // A confirmed installation failure permits a retry.
  assert.strictEqual(h.run("--update-failed", list[0].id), `closed ${list[0].id}\n`);
  assert.deepStrictEqual(h.feedback(), []);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER })).status, 201);
});

test("an update answer needs the token, and on the Claude app no workspace is shown", async t => {
  const repo = await repository(t);
  const h = await hub(t, top => state({ runtime: "claude-app", hubWorktree: top, hubSession: "s1" }), { VERA_CANARY_LATEST_URL: repo.url, VERA_TRANSCRIPTS: os.tmpdir() });
  await until("the newer version", () => h.live()?.update);
  const origin = { origin: `http://127.0.0.1:${h.live().walk.port}`, host: `127.0.0.1:${h.live().walk.port}` };
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER, token: "0".repeat(32) }, origin)).status, 403);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER }, { ...origin, origin: "https://example.com" })).status, 403);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER }, origin)).status, 201);
  await cycles(h, 2);
  assert.doesNotMatch(h.calls(), /worktree activate/);
});

test("an update answer that waits outlives a sync that starts again, and a newer copy sets it aside", async t => {
  const repo = await repository(t);
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url });
  await until("the newer version", () => h.live()?.update);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER })).status, 201);
  const [answer] = h.feedback();
  // The loop is gone, the repository does not answer: --feedback, which looks nothing up, still lists it, and so does a new loop.
  await h.stop();
  repo.says = "refused";
  assert.deepStrictEqual(h.feedback().map(a => a.id), [answer.id]);
  await h.start();
  assert.deepStrictEqual(h.live().answers.map(a => [a.kind, a.ref]), [["update", NEWER]]);
  assert.deepStrictEqual(h.feedback().map(a => a.id), [answer.id]);
  // The resume on the new copy brings its sync.cjs: the answer asked for no more than that copy has.
  await h.stop();
  const file = path.join(h.dir, "sync.cjs"), copy = fs.readFileSync(file, "utf8");
  assert.strictEqual(copy.split(`const OWN_VERSION = "${OWN}";`).length, 2);
  fs.writeFileSync(file, copy.replace(`const OWN_VERSION = "${OWN}";`, `const OWN_VERSION = "${NEWER}";`));
  assert.deepStrictEqual(h.feedback(), [], "the hub had read it, so nothing is listed again");
  assert.ok(fs.existsSync(path.join(h.dir, "answers", `${answer.id}.gone.json`)));
});

test("the packaging writes the preview's version into its sync and its strip, and no place for the notice there, over the code that Stable holds too", () => {
  const sync = preview("templates", "sync.cjs"), page = preview("templates", "dashboard.html");
  assert.strictEqual(sync.split(`const OWN_VERSION = "${OWN}";`).length, 2, "the packaged sync knows the version in VERSION");
  assert.match(sync, /const LATEST_URL = process\.env\.VERA_CANARY_LATEST_URL \|\| "https:\/\/raw\.githubusercontent\.com\/marpple\/vera\/main\/canary\/\.claude-plugin\/plugin\.json";/, "the file latest.cjs reads");
  assert.match(sync, /const KINDS = \["decision", "walk", "merge", "need", "blocked", "update"\];/);
  assert.match(sync, /if \(kind === "update"\) return newerThanOwn\(ref\) \? \{\} : null;/);
  assert.match(sync, /if \(b\.ref !== latest\) return end\(409, \{ why: "gone" \}\);/);
  assert.match(page, /<span>VERA CANARY<\/span><a href="[^"]*" [^>]*><span>PREVIEW [\d.]+<\/span>/, "the strip keeps the channel and the version, and nothing of an update");
  assert.strictEqual(page.split('id="vera-update"').length, 2);
  assert.doesNotMatch(preview("templates", "walkthrough.html"), /vera-update/, "only the dashboard has the notice");
  // The root names no channel: the packaging writes the preview's names, and its version into the line it finds there.
  const stable = (...p) => read("skills", "hub", ...p), sync0 = stable("templates", "sync.cjs"), page0 = stable("templates", "dashboard.html");
  assert.strictEqual(sync0.split(`const OWN_VERSION = "${read("skills", "hub", "VERSION").trim()}";`).length, 2, "one line, with the version in Stable's VERSION");
  assert.strictEqual(OWN, JSON.parse(read("tools", "canary", "profile.json")).version, "the preview's version is the profile's");
  assert.strictEqual(page0.split('id="vera-update"').length, 2);
  // Between the body tag and the signs stand the sheets that came with a promoted experiment, each a sheet of its own.
  assert.match(page0, /\n<body>\n(?:<style>\n(?:(?!<\/style>)[\s\S])*<\/style>\n)*<!-- .*-->\n<svg id="si-set".*<\/svg>\n<style>#vs\{.*\n<div id="vs"><span id="vera-update"><\/span><\/div>\n/, "in the root's own place, under the body tag, the sheets and the signs");
  assert.doesNotMatch(page, /<style>#vs\{|id="vs"/, "the preview's panel of the display settings holds the notice instead");
  assert.match(sync0, /const LATEST_URL = process\.env\.VERA_LATEST_URL \|\| "https:\/\/raw\.githubusercontent\.com\/marpple\/vera\/main\/\.claude-plugin\/plugin\.json";/, "Stable's own file");
  assert.match(page0, /const UP = document\.getElementById\("vera-update"\)/);
  assert.match(stable("references", "update.md"), /^## An update asked for on the dashboard$/m);
  assert.match(stable("references", "walkthrough.md"), /`update` answer|\| `update` \|/);
  for (const text of [sync0, page0, stable("references", "update.md"), stable("references", "walkthrough.md"), stable("references", "dashboard.md")]) assert.doesNotMatch(text, /vera-canary|VERA CANARY|VERA_CANARY|_hub-canary/);
  assert.ok(unchannel(page) === unchannel(asPreview("templates/dashboard.html")), "the pages differ by the lines under the body tag and the preview's experiments alone");
  assert.ok(unchannel(sync) === unchannel(asPreview("templates/sync.cjs")), "and the syncs by its names, its version and the preview's experiments");
});

// The packaged dashboard's own script on a stand-in document, with the display settings that hold the notice. state.js and live.js
// come from memory, a POST /answer goes to `answer`, and `mount.innerHTML` is the mark on the settings button and the note in the open panel, as page.cjs gives them.
async function page(s, live, o = {}) {
  const on = {}, ticks = [], posts = [], files = { "state.js": ["HUB_STATE", s], "live.js": ["HUB_LIVE", live] };
  const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  const focused = [];
  const mount = { get innerHTML() { return set.notice(); } };
  const ctx = { console, performance, setTimeout, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {},
    setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true, addEventListener() {} }),
    fetch: async (url, init) => {
      posts.push({ url, method: init.method, body: JSON.parse(init.body) });
      if (o.answer === "offline") throw new Error("offline");
      const r = o.answer ? o.answer(posts.length) : { status: 201 };
      return { status: r.status, json: async () => r.body || {} };
    } };
  const document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: q => q === "#vc a span" ? { textContent: "PREVIEW " + (o.pageVersion || OWN) } : null, createElement: () => ({ remove() {} }),
    getElementById: id => id === "app" ? app : id === "vera-update" && o.place === false ? null : set.parts[id] || null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild(el) {
      const [global, v] = files[el.src.split("?")[0]] || [];
      queueMicrotask(() => { if (v === undefined || v === null) return el.onerror(); ctx[global] = structuredClone(v); el.onload(); });
    } } };
  Object.assign(ctx, { window: ctx, document });
  vm.createContext(ctx);
  const html = preview("templates", "dashboard.html"), set = settings(html, app, ctx, { focus: (what, how) => { assert.strictEqual(how && how.preventScroll, true, "the page stays where the developer scrolled it"); focused.push(mark(mount.innerHTML)[1]); } });
  vm.runInContext((o.edit || (x => x))(html.match(/<script>([\s\S]*?)<\/script>/)[1]), ctx);
  await settle();
  set.start();
  const fire = (type, e) => { for (const fn of on[type] || []) fn({ type, preventDefault() {}, ...e }); return settle(); };
  return { app, mount, posts, settle, focused, document,
    press: up => { set.press(up, on.click); return settle(); },
    elsewhere: () => fire("click", { target: { closest: () => null } }),
    key: key => fire("keydown", { key, target: { closest: () => null, matches: () => false } }),
    cycle: (nextLive, nextState) => { if (nextLive !== undefined) files["live.js"][1] = nextLive; if (nextState) files["state.js"][1] = nextState; for (const fn of ticks) fn(); return settle(); } };
}
const now = () => new Date().toISOString();
const liveWith = (o = {}) => ({ at: now(), stateAt: now(), workers: {}, prs: {}, walk: { port: 4567, token: "a".repeat(32) }, answers: [], update: { version: NEWER }, ...o });
const mark = html => (html.match(/<button type="button" class="([^"]*)" data-up="open" aria-expanded="(true|false)" aria-controls="up-note"><i aria-hidden="true"><\/i><span class="w">([^<]*)<\/span><span>([^<]*)<\/span><\/button>/) || []).slice(1);

test("the dashboard shows a newer version beside its own, in both locales, and nothing without one", async () => {
  const en = await page(state(), liveWith());
  assert.deepStrictEqual(mark(en.mount.innerHTML), ["up-b in", "false", "Update", NEWER], "the mark comes down once, closed");
  assert.doesNotMatch(en.mount.innerHTML, /class="up-note"/, "what an update does stays behind the mark");
  const ko = await page(state({ lang: "ko" }), liveWith());
  assert.deepStrictEqual(mark(ko.mount.innerHTML), ["up-b in", "false", "업데이트", NEWER]);
  for (const live of [liveWith({ update: undefined }), liveWith({ update: { version: "1.2" } }), liveWith({ update: { version: `${NEWER}<b>` } }), liveWith({ update: NEWER })])
    assert.strictEqual((await page(state(), live)).mount.innerHTML, "", JSON.stringify(live.update));
  assert.strictEqual((await page(state({ closed: true }), liveWith())).mount.innerHTML, "", "a closed hub updates nothing");
  assert.strictEqual((await page(state(), null)).mount.innerHTML, "", "nor a page whose sync wrote nothing");
  // A copy without the notice's place draws its page as before.
  const bare = await page(state(), liveWith(), { place: false });
  assert.match(bare.app.innerHTML, /Item N1/);
  await bare.press("open");
  assert.deepStrictEqual(bare.posts, []);
});

test("a press opens what an update does, and only its button sends the answer, once", async () => {
  const p = await page(state(), liveWith());
  await p.press("open");
  assert.deepStrictEqual(mark(p.mount.innerHTML).slice(0, 2), ["up-b", "true"], "open, and not coming down a second time");
  assert.match(p.mount.innerHTML, new RegExp(`<div class="up-note" id="up-note" role="group" aria-label="Version ${NEWER.replaceAll(".", "\\.")} is out"><b>Version ${NEWER.replaceAll(".", "\\.")} is out</b><ol class="up-steps"><li class="todo">Request<span class="sr"> \\(to come\\)</span></li><li class="todo">Install<span class="sr"> \\(to come\\)</span></li><li class="todo">New session<span class="sr"> \\(to come\\)</span></li></ol><p>The hub finishes the step it is on, updates, and goes on in a new session\\. The workers keep running\\.</p><button type="button" class="up-go" data-up="go">Update now</button></div>$`));
  assert.deepStrictEqual(p.posts, [], "opening it asks for nothing");
  await p.elsewhere();
  assert.doesNotMatch(p.mount.innerHTML, /class="up-note"/, "a press elsewhere closes it");
  await p.press("open");
  const before = p.focused.length;
  await p.key("Escape");
  assert.doesNotMatch(p.mount.innerHTML, /class="up-note"/, "and so does Escape");
  assert.deepStrictEqual(p.focused.slice(before), ["false"], "which leaves the keyboard on the mark");
  p.document.activeElement = { elsewhere: true };
  await p.press("open");
  assert.strictEqual(p.focused.length, before + 1, "a draw takes the keyboard from nowhere else on the page");
  p.document.activeElement = null;
  await p.elsewhere();
  await p.press("open");
  await p.press("go");
  assert.deepStrictEqual(p.posts, [{ url: "http://127.0.0.1:4567/answer", method: "POST", body: { token: "a".repeat(32), kind: "update", ref: NEWER } }], "an answer, and no command");
  assert.deepStrictEqual(mark(p.mount.innerHTML), ["up-b asked", "true", "Update requested", NEWER]);
  assert.strictEqual(p.focused.at(-1), "true", "the keyboard is on the mark again, whose button is gone");
  // What was asked is the note's head now, the first step is done, and no box repeats the words under it.
  assert.match(p.mount.innerHTML, new RegExp(`<b>Update to ${NEWER.replaceAll(".", "\\.")} requested</b><ol class="up-steps"><li class="done">✓ Request<span class="sr"> \\(done\\)</span></li><li class="now" aria-current="step">Install<span class="sr"> \\(in progress\\)</span></li><li class="todo">New session<span class="sr"> \\(to come\\)</span></li></ol><p>The hub finishes the step it is on first, then installs and opens a new session\\.</p></div>$`));
  assert.doesNotMatch(p.mount.innerHTML, /data-up="go"/, "no second request");
  // The sync lists the answer, then the hub marks it and updates: the mark goes on saying so.
  await p.cycle(liveWith({ answers: [{ id: "x", at: 1, kind: "update", ref: NEWER }] }));
  await p.cycle(liveWith());
  assert.deepStrictEqual(mark(p.mount.innerHTML).slice(2), ["Update requested", NEWER]);
  const ko = await page(state({ lang: "ko" }), liveWith({ answers: [{ id: "x", at: 1, kind: "update", ref: NEWER, late: true }] }));
  await ko.press("open");
  assert.deepStrictEqual(mark(ko.mount.innerHTML), ["up-b asked", "true", "업데이트 요청됨", NEWER], "an answer from another tab shows here too");
  assert.match(ko.mount.innerHTML, /<b>[\d.]+ 업데이트를 요청했습니다<\/b><ol class="up-steps">.*<\/ol><p>허브가 진행 중인 단계를 먼저 마친 뒤 설치하고 새 세션을 엽니다\.<\/p><div class="said">저장했지만 허브에 아직 알리지 못했습니다\./, "and says when the hub could not be told yet");
});

test("the note says why an update could not be asked for, and sends the developer to the chat without a sync that takes answers", async () => {
  const cases = [[() => ({ status: 409, body: { why: "gone" } }), "Not sent: the sync is reading the newest version again. Try again in a moment."], [() => ({ status: 409 }), "Could not send it. Answer in the hub chat."],
    [() => ({ status: 403 }), "Could not send it. Answer in the hub chat."], ["offline", "Could not send it. Answer in the hub chat."]];
  for (const [answer, text] of cases) {
    const p = await page(state(), liveWith(), { answer });
    await p.press("open");
    await p.press("go");
    assert.ok(p.mount.innerHTML.endsWith(`<button type="button" class="up-go" data-up="go">Update now</button><div class="said fail" role="alert">${text}</div></div>`), text);
    assert.deepStrictEqual(mark(p.mount.innerHTML).slice(0, 3), ["up-b", "true", "Update"], "the button is free for another try");
    // Why it failed belongs to that try: closed and opened again, or under a still newer version, the note does not say it.
    await p.press("open");
    await p.press("open");
    assert.doesNotMatch(p.mount.innerHTML, /said fail/, "not after the note was closed");
    await p.press("go");
    assert.match(p.mount.innerHTML, /said fail/);
    // One that came while the note was closed is still there when it opens.
    await p.press("open");
    await p.press("open");
    await p.press("go");
    await p.elsewhere();
    await p.press("open");
    await p.press("go");
    assert.match(p.mount.innerHTML, /said fail/);
    await p.cycle(liveWith({ update: { version: `${MAJOR}.${MINOR}.${PATCH + 2}` } }));
    assert.match(p.mount.innerHTML, /data-up="go"/);
    assert.doesNotMatch(p.mount.innerHTML, /said fail/, "not under another version");
  }
  const sent = await page(state(), liveWith(), { answer: () => ({ status: 409, body: { why: "sent" } }) });
  await sent.press("open");
  await sent.press("go");
  assert.deepStrictEqual(mark(sent.mount.innerHTML).slice(2), ["Update requested", NEWER], "the hub holds this answer already");
  // live.js without a port and a token: an older sync, or none in loop mode.
  const chat = await page(state(), liveWith({ walk: undefined, answers: undefined }));
  await chat.press("open");
  assert.match(chat.mount.innerHTML, /<\/p><div class="said fail">This page cannot send the request now\. Ask the hub in its chat to update\.<\/div><\/div>$/);
  await chat.press("go");
  assert.deepStrictEqual(chat.posts, []);
  const ko = await page(state({ lang: "ko" }), liveWith({ walk: undefined, answers: undefined }));
  await ko.press("open");
  assert.match(ko.mount.innerHTML, /<div class="said fail">지금은 이 페이지에서 요청을 보낼 수 없습니다\. 허브 대화에서 업데이트를 요청해 주세요\.<\/div>/);
});

test("the mark outlives one reading of live.js without the version, and leaves when the version stays away", async () => {
  const p = await page(state(), liveWith());
  await p.cycle(liveWith({ update: undefined })); // one cycle written by another run of the sync
  assert.deepStrictEqual(mark(p.mount.innerHTML).slice(2), ["Update", NEWER]);
  const brief = await page(state(), liveWith(), { edit: js => { assert.strictEqual(js.split("UP_KEEP_MS = 120000").length, 2); return js.replace("UP_KEEP_MS = 120000", "UP_KEEP_MS = 40"); } });
  await brief.press("open");
  assert.ok(mark(brief.mount.innerHTML).length);
  await sleep(80);
  await brief.cycle(liveWith({ update: undefined }));
  assert.strictEqual(brief.mount.innerHTML, "", "the mark and its note are gone");
  // The newest version moved on: the mark names it, and an answer for the old one is not shown for the new.
  const moved = await page(state(), liveWith({ answers: [{ id: "x", at: 1, kind: "update", ref: NEWER }] }));
  const next = `${MAJOR}.${MINOR}.${PATCH + 2}`;
  await moved.cycle(liveWith({ update: { version: next } }));
  assert.deepStrictEqual(mark(moved.mount.innerHTML).slice(2), ["Update", next]);
});

test("the notice's labels are in both locales, and its motion stops for who asked for less", () => {
  const html = preview("templates", "dashboard.html");
  for (const k of ["upNew", "upAsked", "upHead", "upBody", "upGo", "upAskedNote", "upChat", "upGone"]) assert.strictEqual(html.split(` ${k}:`).length - 1, 2, `${k} in ko and en`);
  assert.match(html, /\.up-b i::after \{[^}]*animation: wn-ping 2\.4s var\(--ease\) var\(--ever\); \}/, "the mark of a version that waits moves");
  assert.match(html, /\.up-b\.asked i::after, \.up-b\.go i::after, \.up-b\.warn i::after, \.up-b\.fail i::after \{ content: none; \}/, "and rests once the update is asked for, in every state after that");
  const [, less] = html.match(/@media \(prefers-reduced-motion: reduce\) \{ ([^{]*) \{ animation: none !important; \}/);
  assert.ok(less.split(", ").includes(".up-b i::after"), less);
  const [, some] = html.match(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/);
  assert.match(some, /\.up-b\.in \{ animation: m-drop /, "the mark comes down only for who did not ask for less motion");
  assert.match(html, /@media \(max-width: 460px\) \{ \.up-b \.w \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\); white-space: nowrap; \} \}/, "a narrow header keeps the version and takes the word from the eye, not from the button's name");
});

test("the instructions say in which order the hub acts on an update answer", () => {
  const update = preview("references", "update.md"), walk = preview("references", "walkthrough.md"), dash = preview("references", "dashboard.md");
  assert.match(update, /^Read this when `latest\.cjs` prints an `update:` line[^\n]*, and when `sync\.cjs --feedback` lists an answer of the kind `update` \("An update asked for on the dashboard" below\)\./m);
  const part = update.slice(update.indexOf("\n## An update asked for on the dashboard\n"));
  assert.ok(part.startsWith("\n## An update asked for on the dashboard\n"), "the part is there");
  assert.match(part, /It is the developer's yes to the question of "Asking", and their request to move this hub to a new session: ask neither again\./);
  assert.match(part, /^An update can take this skill's folder away while you still run from it: Codex removes the old copy at once\. So read this part to its end before step 1, and do the steps in order\. What needs the folder comes before the commands, and nothing after them does\.$/m);
  const steps = [...part.matchAll(/^(\d)\. \*\*([^*]+)\*\*/gm)].map(m => `${m[1]} ${m[2]}`);
  assert.deepStrictEqual(steps, ["1 Before the commands.", "2 Update.", "3 When the commands fail.", "4 Move.", "5 When the launch fails."]);
  // Step 1 holds all that reads this skill's folder or edits state.js, in this order, and the commands come after it.
  const [first, rest] = part.split(/^2\. /m);
  const bullets = [...first.matchAll(/^   - ([^\n]*)$/gm)].map(m => m[1]);
  assert.strictEqual(bullets.length, 5);
  assert.match(bullets[0], /^Read \[handover\.md\]\(handover\.md\), "Moving a running hub" and "Launching the session" \(on the Claude app, "Handing the hub over" in \[claude-app\.md\]\(claude-app\.md\)\): step 4 follows them/);
  assert.match(bullets[1], /^Finish what you are in the middle of: .*Start no new worker and no new merge\.$/);
  assert.match(bullets[2], /^Bring `state\.js` and `spec\.md` up to date as "Moving a running hub" says, with a log line that says the update was asked for on the page, and check `state\.js`\. It is your last edit of it before the move\.$/);
  assert.match(bullets[3], /scripts\/findhub\.cjs <root>\/_hub-canary\/` and keep its `open:` lines other than this hub's for step 4\.$/);
  assert.match(bullets[4], /^Run `latest\.cjs` and keep its `update:` line\.$/);
  assert.doesNotMatch(rest, /<this skill's folder>|statecheck|findhub/, "nothing after the commands runs from the folder they may remove");
  assert.match(part, /If .*installedAt.*never install again, and launch again only as "A shell that died" and "One more launch" below say/);
  assert.match(part, /^2\. .*only for the requested version.*Verify the installed version/m);
  assert.match(part, /joins that attempt, and so does a page answer for a version you already launched a session for: record it with `--update-installed <id>` and launch nothing/);
  assert.match(part, /^2\. .*run `latest\.cjs` once more\. If it still does, close the request with `node <hub>\/sync\.cjs --update-failed <id>`/m, "a request the hub cannot serve does not stay open for ever");
  assert.match(part, /^3\. .*confirmed failed install.*--update-failed <id>/m);
  assert.match(part, /still owns the Run.*go on as the hub while this skill's folder is there\. With the old skill gone, pause all hub work, a "hub: overdue" wake included/);
  assert.match(part, /^When the developer gives the move up in the chat, check again that you own the Run, close the request with `node <hub>\/sync\.cjs --update-withdrawn <id>`/m);
  assert.match(part, /^\*\*An older `sync\.cjs` in the hub folder\.\*\* Before any `--update-` command, run `grep -c -- --update-installed <hub>\/sync\.cjs`\. At 0 .*leave out `--update-installed`, and close a failed or withdrawn request with `--answered <id>`\.$/m);
  assert.match(part, /^\*\*Receiving session.*without `installedAt` may already be set aside.*proves no takeover.*your own copy is older than the request/m);
  assert.match(part, /^\*\*On the Claude app.*Until then go on as the hub while this skill's folder is there\. A request made/m);
  assert.match(part, /^4\. .*--update-installed <id>.*before launch.*Never run `--answered` in the outgoing session.*Launch once/m);
  assert.match(part, /^5\. .*run-current --json.*same `runId` means no transfer.*terminal read.*On loss or uncertainty stop.*Never reclaim/m);
  // The launch that failed has a part of its own now, with the three conditions that make it one (update-handoff.test.cjs).
  assert.match(part, /^\*\*A launch that failed\.\*\* .*session_pointer_unusable.*all three hold.*--update-launch-failed <id>.*Hooks need review.*Never approve or bypass trust\. Do not reinstall\.$/m);
  assert.match(part, /^\*\*Receiving session.*run-current.*after `run-use`.*Only this owner.*--answered <id>.*syncVersion.*old sync still runs.*--stop`, then `--start`.*reload matching tabs.*visible version in the actual tab/m);
  assert.match(part, /folder is gone before step 1.*installed sibling copy.*skip installation/);
  assert.match(part, /^\*\*On the Claude app.*keep the answer open.*needs.*Only that developer turn clears the entry and launches once/m);
  assert.match(walk, /For an `update`, follow \[update.md\]\(update.md\) instead/);
  assert.match(preview("references", "handover.md"), /^\*\*Moving a running hub\.\*\* /m, "the step the update ends with");
  assert.match(preview("references", "handover.md"), /^## Launching the session$/m);
  assert.match(preview("references", "claude-app.md"), /^## Handing the hub over$/m);
  for (const l of update.split("\n")) assert.ok(l.length <= 1500, `a line of update.md is over 1,500 characters: ${l.slice(0, 60)}`);
  assert.match(walk, /^\| `update` \| They ask for the update to version `ref`[^\n]*\| \[update\.md\]\(update\.md\), "An update asked for on the dashboard", which also says when to mark it \|$/m);
  assert.match(dash, /^\| The hub's version at the top of the panel of the display settings, and a newer one as a mark on the button of that panel[^\n]*\| `update` in `live\.js`[^\n]*once an hour[^\n]*\| nothing: the button is an `update` answer /m);
});

// The line of facts under the title: MM/DD HH:MM from the time the sync read, in the reader's own zone.
test("the time the hub started is written on a 24-hour clock", async () => {
  const at = (h, m) => new Date(2026, 11, 24, h, m, 30).toISOString();
  const shown = async (lang, h, m) => ((await page(state({ lang }), liveWith({ update: undefined, startedAt: at(h, m) }))).app.innerHTML.match(/<span title="(?:Started|시작): ([^"]*)"><svg [^>]*>.*?<\/svg><b><span class="day">([^<]*)<\/span>([^<]*)<\/b><\/span>/) || []).slice(1).join("|");
  const said = hour => `12/24 ${hour}|12/24 |${hour}`; // the title, then the day, which a narrow page leaves out, and the hour
  for (const lang of ["en", "ko"]) {
    assert.strictEqual(await shown(lang, 17, 5), said("17:05"), `${lang}: an afternoon hour is not counted from noon`);
    assert.strictEqual(await shown(lang, 0, 7), said("00:07"), `${lang}: midnight is 00, not 12`);
    assert.strictEqual(await shown(lang, 12, 0), said("12:00"), lang);
    assert.strictEqual(await shown(lang, 23, 59), said("23:59"), lang);
  }
  assert.doesNotMatch(preview("templates", "dashboard.html"), /toLocaleTimeString|hour12|\b[AP]M\b/, "no clock of the browser's locale");
});

test("the outgoing sync cannot consume a move or accept a duplicate after launch", async t => {
  const repo = await repository(t);
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url });
  await until("the newer version", () => h.live()?.update);
  const request = { kind: "update", ref: NEWER };
  await h.post(request);
  const [{ id }] = h.feedback();
  const before = fs.readFileSync(path.join(h.dir, "state.js"));
  assert.throws(() => h.run("--answered", id), /takeover/);
  assert.strictEqual(h.run("--update-installed", id), `recorded ${id}\n`);
  assert.throws(() => h.run("--update-failed", id), /already installed/);
  assert.throws(() => h.run("--update-installed"), e => /^no pending update undefined\n$/.test(e.stderr), "one line, no stack");
  await h.stop();
  repo.says = NEXT;
  await h.start();
  await until("the pending move", () => h.live()?.update?.installedAt);
  assert.strictEqual(h.feedback()[0].id, id);
  assert.strictEqual((await h.post(request)).status, 409);
  assert.strictEqual(h.live().update.version, NEWER, "the page shows the move, not the release after it");
  assert.strictEqual((await h.post({ kind: "update", ref: NEXT })).status, 409, "nor is a still newer release taken while the move waits");
  assert.deepStrictEqual(h.feedback().map(a => a.id), [id]);
  assert.deepStrictEqual(fs.readFileSync(path.join(h.dir, "state.js")), before);
  await h.stop();
  const file = path.join(h.dir, "sync.cjs");
  fs.writeFileSync(file, preview("templates", "sync.cjs").replace('const OWN_VERSION = "' + OWN + '"', 'const OWN_VERSION = "' + NEWER + '"'));
  assert.ok(h.feedback()[0].installedAt, "copying templates alone cannot acknowledge takeover");
  assert.match(h.run("--answered", id), /^answered /);
  assert.deepStrictEqual(h.feedback(), []);
  await h.start();
  assert.strictEqual(h.live().syncVersion, NEWER);
  await until("the release after it", () => h.live()?.update);
  assert.deepStrictEqual(h.live().update, { version: NEXT }, "the move is over: the next release is offered as any other");
});

test("a stalled move and an old tab never offer another install", async () => {
  for (const lang of ["en", "ko"]) {
    const p = await page(state({ lang }), liveWith({ update: { version: NEWER, installedAt: Date.now() - 121000 } }));
    await p.press("open");
    assert.match(p.mount.innerHTML, lang === "ko" ? /새 세션 확인 필요/ : /Check the new session/);
    assert.match(p.mount.innerHTML, lang === "ko" ? /로그인이나 다른 질문이 떠 있는지/ : /a sign-in or another question that waits for you/);
    assert.doesNotMatch(p.mount.innerHTML, /data-up="go"/);
    await p.cycle(liveWith({ syncVersion: NEWER, update: undefined }));
    assert.match(p.mount.innerHTML, lang === "ko" ? /새로고침/ : /Reload/);
    assert.doesNotMatch(p.mount.innerHTML, /data-up="go"/);
  }
});

test("a page of the new copy offers no update to its own version while the old sync still writes live.js", async () => {
  for (const lang of ["en", "ko"]) {
    // The receiving session copied the templates, and the sync of the old copy still runs: it names no syncVersion.
    const p = await page(state({ lang }), liveWith(), { pageVersion: NEWER });
    assert.strictEqual(p.mount.innerHTML, "", "the page already runs the version the old sync names");
    await p.cycle(liveWith());
    assert.strictEqual(p.mount.innerHTML, "");
    await p.press("go");
    assert.deepStrictEqual(p.posts, [], "and it sends no request for it");
    // A pending move still shows on it, and a version newer than the page still asks.
    await p.cycle(liveWith({ update: { version: NEWER, installedAt: Date.now() } }));
    assert.match(p.mount.innerHTML, lang === "ko" ? /<span class="w">이동 중<\/span>/ : /<span class="w">Moving<\/span>/);
    await p.cycle(liveWith({ update: { version: NEXT } }));
    assert.strictEqual(mark(p.mount.innerHTML)[3], NEXT);
    // The old sync of a copy that names its version: for the moment it runs on, the reloaded page asks for nothing.
    const q = await page(state({ lang }), liveWith({ syncVersion: OWN }), { pageVersion: NEWER });
    assert.strictEqual(q.mount.innerHTML, "", "an older sync is no reason to reload, and its version is no update");
    await q.cycle(liveWith({ syncVersion: NEWER, update: undefined }));
    assert.strictEqual(q.mount.innerHTML, "");
    // The move the page showed is confirmed: its mark goes at once, and does not turn into an install button for two minutes.
    await q.cycle(liveWith({ syncVersion: NEWER, update: { version: NEWER, installedAt: Date.now() } }));
    assert.match(q.mount.innerHTML, lang === "ko" ? /<span class="w">이동 중<\/span>/ : /<span class="w">Moving<\/span>/);
    await q.cycle(liveWith({ syncVersion: NEWER, update: undefined }));
    assert.strictEqual(q.mount.innerHTML, "");
  }
});

test("a move the developer gave up is closed by its own command, and on the Claude app the page says what it waits for", async t => {
  const repo = await repository(t);
  const h = await hub(t, state(), { VERA_CANARY_LATEST_URL: repo.url });
  await until("the newer version", () => h.live()?.update);
  await h.post({ kind: "update", ref: NEWER });
  const [{ id }] = h.feedback();
  h.run("--update-installed", id);
  assert.strictEqual(h.run("--update-withdrawn", id), `closed ${id}\n`);
  assert.deepStrictEqual(h.feedback(), []);
  await until("the button to come back", () => h.live()?.update && !h.live().update.installedAt);
  assert.strictEqual((await h.post({ kind: "update", ref: NEWER })).status, 201);
  for (const lang of ["en", "ko"]) {
    const p = await page(state({ lang, runtime: "claude-app" }), liveWith({ update: { version: NEWER, installedAt: Date.now() - 3600000 } }));
    await p.press("open");
    assert.match(p.mount.innerHTML, lang === "ko" ? /이동 대기/ : /Waiting to move/, "hours of waiting for the developer are no fault");
    assert.match(p.mount.innerHTML, lang === "ko" ? /허브 대화에서 허브를 옮기라고/ : /once you tell it to in its chat/);
    assert.doesNotMatch(p.mount.innerHTML, /\/hooks|data-up="go"/);
  }
});
