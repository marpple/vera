"use strict";
// check-turns, what is seen of it: the dashboard says of a worker that its full check waits for its turn, since when and behind how many, so that
// a waiting worker does not look stuck. The sync reads the user's list of turns (scripts/checkturn.cjs), finds its own workers in it by their folder,
// and gives the page only what waits: `turns` in live.js, by item. Every hub of the machine shares that list, so an entry of nobody here is not named.
// Each cycle runs over a cache folder of the test, and the entries name processes the test knows: itself, one of its own that ended, or none.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const { copies, stableHas } = require("./channel.cjs");
const { until, atEnd } = require("./helpers.cjs");
const { endOwn, held } = require("./own.cjs");
const { draw, DASHBOARD } = require("./page.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "check-turns";
const read = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const psOf = pid => execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: "UTC" } }).trim();
const min = m => new Date(Date.now() - m * 60000).toISOString();

// A hub folder with the workers N1, N2 (live) and N3 (cleaned up), each with a worktree. cycle(list): the live.js one cycle writes with that list of
// turns: an array, the text of a file, or null for no folder. ps(): the processes the sync asked ps for since the last look, a call each; its stand-in fails where `psFails` says so.
function lab(t, root, { runtime = "orca", psFails = false, inner = "n2", orca = "echo '{}'" } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-shown-"))), hub = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "ps-calls"), places = path.join(top, "cache", "vera-check-turns");
  atEnd(t, () => fs.rmSync(top, { recursive: true, force: true }));
  for (const d of ["hub", "bin", "w/n1/src", "w/n1-other", "w/n2", "w/n3", "w/n4", "w/n1/.worktrees/n2", "elsewhere"]) fs.mkdirSync(path.join(top, d), { recursive: true });
  fs.symlinkSync(path.join(top, "w"), path.join(top, "link"));
  fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), path.join(hub, "sync.cjs"));
  fs.writeFileSync(path.join(bin, "orca"), `#!/bin/sh\n${orca}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "ps"), `#!/bin/sh\necho "$*" | sed "s/.*-p //" >> "${calls}"\n${psFails ? "exit 2" : 'PATH=/bin:/usr/bin; exec ps "$@"'}\n`, { mode: 0o755 });
  const worker = (item, tone, folder = item.toLowerCase()) => ({ item, tone, path: path.join(top, "link", folder) }); // through a link, as /tmp is on macOS
  fs.writeFileSync(path.join(hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime, runId: "run_1", lanes: [{ items: ["N1", "N2", "N3", "N4"].map(id => ({ id, status: "active" })) }], workers: [worker("N1", "active"), worker("N2", "idle", inner), worker("N3", "done")] })};\n`);
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CACHE_DIR: path.join(top, "cache"), VERA_TRANSCRIPTS: top, HUB_TOP: top };
  const state = fs.readFileSync(path.join(hub, "state.js"), "utf8");
  const live = () => {
    execFileSync(process.execPath, [path.join(hub, "sync.cjs"), "--once"], { env, timeout: 30000 });
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(hub, "live.js"), "utf8"), ctx);
    assert.equal(fs.readFileSync(path.join(hub, "state.js"), "utf8"), state, "state.js is the hub's");
    return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE));
  };
  const cycle = (list, n = 7) => {
    fs.rmSync(places, { recursive: true, force: true });
    if (list === null) return live();
    fs.mkdirSync(places, { recursive: true });
    fs.writeFileSync(path.join(places, `turns.${n - 1}.json`), "[]"); // the list before the newest is still there
    const text = typeof list === "string" ? list : JSON.stringify(list);
    fs.writeFileSync(path.join(places, `turns.${n}.json`), text);
    const l = live();
    assert.deepEqual(fs.readdirSync(places).sort(), [`turns.${n - 1}.json`, `turns.${n}.json`].sort(), "the sync writes nothing beside the list");
    assert.equal(fs.readFileSync(path.join(places, `turns.${n}.json`), "utf8"), text, "nor into it");
    return l;
  };
  const born = psOf(process.pid), at = f => path.join(top, f);
  // An entry of a process that lives, by default: one that waits, or with `at` one that holds a place.
  const entry = (folder, since, o = {}) => ({ pid: process.pid, born, group: false, cwd: at(folder), since, at: null, ...o });
  return { top, at, env, live, cycle, entry, ps: () => { try { return fs.readFileSync(calls, "utf8").trim().split("\n").sort(); } catch { return []; } finally { fs.rmSync(calls, { force: true }); } } };
}

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: a worker whose full check waits is named with since when and behind how many, until its turn came`, t => {
    const { cycle, entry } = lab(t, root), since = min(12), holds = entry("elsewhere", min(20), { at: min(20) });
    assert.deepEqual(cycle([holds, entry("w/n1", since)]).turns, { N1: { since, ahead: 1 } });
    assert.equal(cycle([entry("w/n1", since, { at: min(1) })]).turns, undefined, "its turn came");
    assert.equal(cycle([holds, entry("w/n1", since, { at: min(1) })]).turns, undefined, "and with two places beside another check");
    assert.equal(cycle([entry("w/n1", since)]).turns, undefined, "nobody is before it: its turn comes in this second");
  });

  test(`${name}: two workers that wait are each named with their own place in the line`, t => {
    const { cycle, entry } = lab(t, root), [a, b] = [min(9), min(3)];
    const list = [entry("elsewhere", min(20), { at: min(20) }), entry("w/n2", a), entry("elsewhere", min(5)), entry("w/n1", b)];
    assert.deepEqual(cycle(list).turns, { N2: { since: a, ahead: 1 }, N1: { since: b, ahead: 3 } });
    assert.deepEqual(cycle([...list, entry("w/n1", min(1))]).turns.N1, { since: b, ahead: 3 }, "of two checks in one worktree, the one that is served first");
  });

  test(`${name}: a folder inside a worktree is that worker's, and a folder of nobody here is named nowhere`, t => {
    const { cycle, entry, top } = lab(t, root), since = min(4), holds = entry("elsewhere", min(20), { at: min(20) });
    assert.deepEqual(cycle([holds, entry("w/n1/src", since)]).turns, { N1: { since, ahead: 1 } });
    for (const folder of ["elsewhere", "w/n1-other", "w/n3", "w", "gone"]) {
      const l = cycle([holds, entry(folder, since)]);
      assert.equal(l.turns, undefined, folder);
      assert.ok(!JSON.stringify(l).includes(top), "no path of the list is in live.js");
    }
    const l = JSON.stringify(cycle([holds, entry("w/n1", since)]).turns);
    assert.ok(!l.includes(top) && !l.includes(String(process.pid)), l);
  });

  test(`${name}: of a worktree inside another one, the check is the inner worker's`, t => {
    const { cycle, entry } = lab(t, root, { inner: "n1/.worktrees/n2" }), since = min(4), holds = entry("elsewhere", min(20), { at: min(20) });
    assert.deepEqual(cycle([holds, entry("w/n1/.worktrees/n2", since)]).turns, { N2: { since, ahead: 1 } });
    assert.deepEqual(cycle([holds, entry("w/n1", since)]).turns, { N1: { since, ahead: 1 } });
  });

  test(`${name}: a worker the hub did not write down yet is named too`, t => {
    const list = `case "$2" in worker-list) echo '{"result":{"workers":[{"dispatchId":"d4","taskId":"t4","state":"running","workspace":"repo::'"$HUB_TOP"'/w/n4"}]}}' ;; task-list) echo '{"result":{"tasks":[{"id":"t4","title":"N4: go"}]}}' ;; *) echo '{}' ;; esac`;
    const { cycle, entry } = lab(t, root, { orca: list }), since = min(4);
    const l = cycle([entry("elsewhere", min(20), { at: min(20) }), entry("w/n4", since)]);
    assert.deepEqual([Object.keys(l.discovered), l.turns], [["N4"], { N4: { since, ahead: 1 } }]);
  });

  test(`${name}: an entry whose process is gone, or whose id another program got, is not shown and is not counted`, t => {
    const { cycle, entry } = lab(t, root), since = min(4), gone = { pid: spawnSync("true").pid }, other = { born: "Thu Jan  1 00:00:00 1970" }, holds = entry("elsewhere", min(20), { at: min(20) });
    for (const dead of [gone, other]) {
      assert.equal(cycle([holds, entry("w/n1", since, dead)]).turns, undefined);
      assert.deepEqual(cycle([holds, entry("elsewhere", min(9), dead), entry("w/n1", since)]).turns, { N1: { since, ahead: 1 } });
    }
    assert.equal(cycle([holds, entry("w/n1", min(31))]).turns, undefined, "nobody waits longer than the bound of the script");
    assert.equal(cycle([entry("elsewhere", min(40), { at: min(31) }), entry("w/n1", since)]).turns, undefined, "and no place is held longer");
  });

  test(`${name}: a place whose shell is gone counts while a process of its group is left`, async t => {
    const { cycle, entry } = lab(t, root), since = min(4), shell = spawn("/bin/sh", ["-c", "sleep 60 & echo up"], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const group = held(shell); atEnd(t, () => { endOwn([group]); });
    await new Promise(r => shell.on("exit", r));
    const holds = entry("elsewhere", min(9), { pid: shell.pid, born: "Thu Dec 31 10:00:00 2026", group: true, at: min(9) });
    assert.deepEqual(cycle([holds, entry("w/n1", since)]).turns, { N1: { since, ahead: 1 } });
    endOwn([group]);
    await until("the group is gone", () => { try { process.kill(-shell.pid, 0); } catch { return true; } });
    assert.equal(cycle([holds, entry("w/n1", since)]).turns, undefined);
  });

  test(`${name}: a list that is broken or not there, or a ps that fails, says nothing of a turn and stops no cycle`, t => {
    const { cycle, entry, at } = lab(t, root), since = min(4), holds = entry("elsewhere", min(20), { at: min(20) });
    for (const list of [null, "", "{", "null", "7", '{"0":1}', "[]", '[null,3,"x",[]]', JSON.stringify([holds, { cwd: at("w/n1") }]), JSON.stringify([holds, entry("w/n1", "soon")]), JSON.stringify([holds, entry("w/n1", since, { pid: "1; true" })]), JSON.stringify([holds, entry("w/n1", since, { cwd: 5 })])]) {
      const l = cycle(list);
      assert.deepEqual([l.turns, l.errors], [undefined, []], String(list));
    }
    assert.deepEqual(cycle([null, holds, { pid: -1 }, entry("w/n1", since)]).turns, { N1: { since, ahead: 1 } }, "a broken entry hides no whole one");
    assert.deepEqual(cycle([holds, entry("w/n1", since)], 10).turns, { N1: { since, ahead: 1 } }, "the newest list is the one with the highest number, 10 after 9");
    const bad = lab(t, root, { psFails: true });
    assert.equal(bad.cycle([bad.entry("elsewhere", min(20), { at: min(20) }), bad.entry("w/n1", since)]).turns, undefined);
    assert.deepEqual(bad.ps(), [String(process.pid)]);
  });

  // Asked for several at once, ps of macOS reads every process of the machine: ten times the time it takes for one.
  test(`${name}: ps starts only while a full check of a worker here waits, and is asked for one process at a time, none behind that worker`, t => {
    const { cycle, entry, ps } = lab(t, root), holds = entry("elsewhere", min(20), { at: min(20) });
    for (const list of [null, [], [holds], [holds, entry("elsewhere", min(2))], [entry("w/n1", min(3), { at: min(1) })], [entry("w/n1", min(3), { at: min(1) }), entry("elsewhere", min(2))], [holds, entry("w/n3", min(2))]]) cycle(list);
    assert.deepEqual(ps(), []);
    cycle([holds, entry("elsewhere", min(3), { pid: process.ppid, born: psOf(process.ppid) }), entry("w/n1", min(2)), entry("elsewhere", min(1), { pid: 1 })]);
    assert.deepEqual(ps(), [process.pid, process.ppid].map(String).sort());
  });

  test(`${name}: on the Claude app a waiting worker is named the same way`, t => {
    const { cycle, entry } = lab(t, root, { runtime: "claude-app" }), since = min(4);
    assert.deepEqual(cycle([entry("elsewhere", min(20), { at: min(20) }), entry("w/n1", since)]).turns, { N1: { since, ahead: 1 } });
  });

  test(`${name}: the sync reads what the script itself writes: a check that waits, and then has its turn`, async t => {
    const { at, env, live } = lab(t, root), script = path.join(ROOT, root, "skills/hub/scripts/checkturn.cjs"), lines = [];
    atEnd(t, () => { endOwn(lines); });
    const line = folder => { const p = spawn("/bin/sh", ["-c", `node "${script}"; sleep 60`], { cwd: at(folder), detached: true, env, stdio: ["ignore", "ignore", "pipe"] }); p.said = ""; p.stderr.on("data", d => { p.said += d; }); lines.push(held(p)); return p; };
    const first = line("elsewhere");
    await until("the first has its turn", () => first.said.includes("taken"));
    const second = line("w/n1/src");
    await until("the second waits", () => second.said.includes("waiting"));
    const { turns = {} } = live();
    assert.deepEqual([Object.keys(turns), turns.N1?.ahead, Math.abs(Date.now() - Date.parse(turns.N1?.since)) < 60000], [["N1"], 1, true]);
    endOwn(lines.slice(0, 1));
    await until("the second has its turn", () => second.said.includes("taken"));
    assert.equal(live().turns, undefined);
  });
}

// The page. A worker whose last sign is 40 minutes old, at one step or with its turn over: without a turn the page says that it is slow or stopped.
const NOW = "2026-12-31T10:40:00.000Z", ago = m => new Date(Date.parse(NOW) - m * 60000).toISOString(), clock = iso => new Date(iso).toTimeString().slice(0, 5);
const TURN = { N1: { since: ago(15), ahead: 2 } }, VIEWS = ["s", "m", "r", "l"];
const SAYS = { ko: n => `${clock(ago(15))}부터 전체 검사 차례를 기다리는 중 · 앞에 ${n}건`, en: n => `Full check waiting for its turn since ${clock(ago(15))}, behind ${n} ${n === 1 ? "other" : "others"}` };
const WORDS = { ko: { stopped: "작업자 멈춤 40분", slow: "같은 단계 40분째", check: "세션 확인", counts: "1명 대기", review: "심사 2회차" }, en: { stopped: "Worker stopped 40 min", slow: "Same step for 40 min", check: "Check session", counts: "1 waiting", review: "Review round 2" } };
const words = html => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const FIRST = /<script id="vw-first">([\s\S]*?)<\/script>/;
async function page(file, { lang, view = "m", folded = [], turns = TURN, worker = {}, item = {}, state = {}, live = {}, sum = false }) {
  const p = await draw(file, { now: NOW, stored: { "vera-view": JSON.stringify({ view }), "vera-folds-/dashboard.html": JSON.stringify(folded) },
    state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Title N1", status: "active", phases: 2, base: "main", ...item }] }], workers: [{ item: "N1", path: "/w/n1", tone: "active", state: "" }], ...state },
    live: { ...(turns && { turns }), workers: { N1: { at: ago(40), state: "working", say: "The last sentence.", ...worker } }, ...live } });
  Object.assign(p.ctx.location, { pathname: "/dashboard.html" });
  Object.assign(p.ctx.document.documentElement, { dataset: {}, clientWidth: 1280, scrollHeight: 5000 });
  Object.assign(p.ctx, { scrollX: 0, scrollY: 0 });
  Object.assign(p.app, { children: [], style: { setProperty() {} } });
  const head = fs.readFileSync(path.join(ROOT, file), "utf8").match(FIRST);
  if (head) p.run(head[1]);
  if (sum) p.run('SUM.Lane = true');
  p.run("render()");
  const html = p.html(), part = re => words((html.match(re) || [])[0] || "");
  return { html, text: words(html), row: part(/<div class="wn-row[\s\S]*?<span class="wn-age">[^<]*<\/span>/), card: part(/<div class="node [\s\S]*?(?=<\/section>)/), short: part(/<div class="sr [\s\S]*?(?=<\/section>)/), line: part(/<div class="fd-l">[\s\S]*?(?=<\/section>)/), heading: part(/<p class="wn-h">[\s\S]*?<\/p>/) };
}

for (const { name, root } of copies(FEATURE)) for (const lang of ["ko", "en"]) {
  const file = root + DASHBOARD, W = WORDS[lang], say = SAYS[lang];
  test(`${name}, ${lang}: in every view, folded and open, a waiting worker reads as waiting for its turn and not as slow or stopped`, async () => {
    for (const view of VIEWS) for (const folded of [[], ["agents", "flow"]]) for (const worker of [{}, { state: "done" }]) {
      const label = JSON.stringify({ view, folded, worker }), p = await page(file, { lang, view, folded, worker }), before = await page(file, { lang, view, folded, worker, turns: null });
      assert.ok(p.row.includes(say(2)), `${label}: ${p.row}`);
      for (const w of [W.stopped, W.slow, W.check]) assert.ok(!p.text.includes(w), `${label} says ${w}`);
      assert.ok(before.row.includes(worker.state ? W.stopped : W.slow), `${label}: without a turn the row says what it said: ${before.row}`);
      assert.ok(!before.text.includes(say(2)));
      assert.ok(!/class="wn-row[^"]* on"/.test(p.html), `${label}: the row is not one that runs`);
      if (folded.length) assert.match(p.line, lang === "ko" ? /작업 중 0 대기 1/ : /Working 0 Waiting 1/, label);
      if (view !== "s") assert.ok(p.card.includes(say(2)), `${label}: ${p.card}`);
    }
  });

  test(`${name}, ${lang}: a summarized card says it too, one other is one, and what is no turn says nothing`, async () => {
    assert.ok((await page(file, { lang, sum: true })).short.includes(say(2)));
    assert.ok((await page(file, { lang, turns: { N1: { since: ago(15), ahead: 1 } } })).row.includes(say(1)));
    const none = (await page(file, { lang, turns: null })).html;
    for (const turns of [{}, { N2: TURN.N1 }, { N1: null }, { N1: { since: "soon", ahead: 1 } }, { N1: { since: ago(15), ahead: 0 } }, { N1: { since: ago(15), ahead: "<b>" } }, [], "x"])
      assert.equal((await page(file, { lang, turns })).html, none, JSON.stringify(turns));
  });

  // A worker's own words show only while it is at work, and one that waits for its turn is not: the line of the turn stands alone, once, with no empty line in its place.
  test(`${name}, ${lang}: while the turn waits, its line stands alone in place of the worker's words or of what ended its turn, and they are back after it`, async () => {
    const said = "The last sentence.", cut = lang === "ko" ? "오류로 멈췄습니다" : "Stopped by an error", times = (text, of) => text.split(of).length - 1;
    for (const [worker, shown] of [[{ at: ago(1), say: said }, said], [{ at: ago(1), say: null }, ""], [{ at: ago(1), state: "done", say: said, stop: "error" }, cut]]) for (const sum of [false, true]) {
      const label = JSON.stringify({ worker, sum }), p = await page(file, { lang, sum, worker }), after = await page(file, { lang, sum, worker, turns: null });
      const [place, then] = [p, after].map(x => sum ? x.short : x.card);
      for (const text of [p.row, place]) assert.deepEqual([times(text, say(2)), times(text, said), times(text, cut), /▸|· *$/.test(text)], [1, 0, 0, false], `${label}: ${text}`);
      assert.doesNotMatch(p.html, /<div>\s*(▸\s*)?<\/div>/, label);
      for (const text of [after.row, then]) assert.deepEqual([times(text, say(2)), !shown || times(text, shown) === 1], [0, true], `${label}, after it: ${text}`);
    }
  });

  // Orca lists no worker for it yet, or no longer: nothing of a worker stands beside the turn.
  test(`${name}, ${lang}: the card of an item with no worker entry in live.js says that its check waits, and nothing once its turn came`, async () => {
    const none = { live: { workers: {} } }, now = html => (html.match(/<div class="now">.*?<\/div>/g) || []).map(words);
    assert.deepEqual(now((await page(file, { lang, ...none })).html), [say(2)]);
    assert.deepEqual(now((await page(file, { lang, turns: null, ...none })).html), []);
  });

  test(`${name}, ${lang}: a prompt, a review and a stopped sync keep what is true of them`, async () => {
    const wait = { wait: { source: "hook", since: 1 }, waits: [{ wait: { source: "hook", since: 1 }, terminal: "term_1" }] };
    for (const sum of [false, true]) {
      const p = await page(file, { lang, worker: wait, sum });
      for (const text of [p.row, sum ? p.short : p.card]) assert.deepEqual([text.includes("Title N1"), text.includes(say(2))], [true, false], `the prompt is what the developer has to see: ${text}`);
    }
    const review = await page(file, { lang, item: { status: "review", ext: W.review } });
    assert.ok(review.row.includes(say(2)), `the check in the item's worktree waits, whoever started it: ${review.row}`);
    assert.ok((await page(file, { lang, item: { status: "review", ext: W.review }, turns: null })).row.includes(W.review));
    for (const o of [{ live: { at: ago(3) } }, { state: { closed: true } }, { item: { status: "merged" } }]) assert.ok(!(await page(file, { lang, ...o })).text.includes(say(2)), JSON.stringify(o));
    const rests = await page(file, { lang, state: { workers: [{ item: "N1", path: "/w/n1", tone: "idle", state: "Rests" }] }, item: { status: "pr", phases: 6 }, worker: { state: "done" } });
    assert.ok(rests.row.includes(say(2)), "also of a worker whose own row says that it rests");
  });
}

test("Stable reads no list of turns and shows none, until the feature is promoted", async () => {
  assert.equal(/vera-check-turns/.test(read("", "templates/sync.cjs")), stableHas(FEATURE));
  for (const lang of ["ko", "en"]) assert.equal((await page(DASHBOARD, { lang })).text.includes(SAYS[lang](2)), stableHas(FEATURE), lang);
});
