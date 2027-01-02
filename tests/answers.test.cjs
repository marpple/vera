"use strict";
// The answers to the dashboard's to-dos from the page: POST /answer on sync.cjs, the answers/ inbox the hub reads with
// --feedback and marks with --answered, and the buttons of the dashboard. These cases run on Stable here, and on the
// packaged Canary from answers-canary.test.cjs, a process of its own because they take a minute.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd, wholeFetch, fakeOrca, fakeGh, shownNow } = require("./helpers.cjs");
const { draw } = require("./page.cjs");
const { copies } = require("./channel.cjs");

const ROOT = path.join(__dirname, "..");
const HUB = path.join(ROOT, process.env.VERA_TEST_HUB || "skills/hub");
const SYNC = path.join(HUB, "templates", "sync.cjs");
// Whether this copy answers every to-do where it stands (canary-answer-here.test.cjs): then a step of the stop list has its buttons.
const HERE = copies("answer-here").some(c => path.join(ROOT, c.root, "skills/hub") === HUB);
const read = (...p) => fs.readFileSync(path.join(HUB, ...p), "utf8");
// Each row of a decision that has buttons ends with one more, which chooses nothing (canary-explain-option.test.cjs). A click on an option chooses it, and
// the one Send of the card sends it (canary-todo-send.test.cjs): what these cases call a click is the choice and then Send, and the mark of an answer on its way is on the card's form.
const OPTS = 4; // the options of two changes: each has the one that approves and the one that chooses nothing

const item = (id, o = {}) => ({ id, title: `Item ${id}`, status: "todo", phases: 0, base: "main", ...o });
const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lanes: [{ name: "Lane", countsAsPr: true, items: o.items || [] }],
  workers: [], decisions: o.decisions || [], needs: o.needs || [], log: [], ...(o.top || {}) });

// A hub folder with sync.cjs running in loop mode, and an `orca` on PATH that only records what it was asked.
async function hub(t, s, mode, fill) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-answers-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "orca-calls"), refuse = path.join(top, "refuse");
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh", "osascript"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\nif [ "$2" = send ] && [ -f "${refuse}" ]; then echo "runtime unavailable" >&2; exit 1; fi\necho '{}'\n`, { mode: 0o755 });
  const orca = mode && fakeOrca(bin); // one that keeps receipts, in place of the one above
  if (orca) orca.mode(mode);
  if (fill) fill(dir); else fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
  if (s) write(s);
  // VERA_UPDATE_CHECK: the loop asks the repository for a newer version, and no test here asks the network (canary-update.test.cjs has its own server).
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", ...(mode === "hang" ? { VERA_WAKE_TIMEOUT_MS: "1000" } : {}) };
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" });
  atEnd(t, async () => {
    if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
    await until("the sync to exit before cleanup", () => kid.exitCode !== null || kid.signalCode !== null);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); // a tool the killed sync started can still write its line in the folder
  });
  const live = () => {
    try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } // plain objects of this realm
    catch { return null; }
  };
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  const { port, token } = live().walk;
  const send = to => (body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: to, method: "POST", headers }, res => {
      let text = "";
      res.on("data", d => { text += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {}, cors: res.headers["access-control-allow-origin"] }));
    });
    req.on("error", reject);
    req.end(JSON.stringify({ token, ...body }));
  });
  const answer = send("/answer"), post = (body, headers) => answer({ shownHash: shownNow(dir, body), ...body }, headers), walk = send("/walk");
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
  const feedback = () => JSON.parse(run("--feedback"));
  const refuseSends = on => on ? fs.writeFileSync(refuse, "") : fs.rmSync(refuse, { force: true });
  const stop = () => { kid.kill("SIGKILL"); return until("the sync to end", () => kid.signalCode !== null); }; // live.js stays as it wrote it last
  return { dir, orca, stop, write, live, post, walk, run, feedback, refuseSends, calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
}

const decision = (o = {}) => ({ id: "K1", status: "open", text: "Which limit?", options: ["Ten", "Twenty"], recommend: "Ten", ...o });

// A page's own script on a stand-in document, over the files and the sync of a hub of these tests. It holds what an
// answer needs: a click on a button, a text typed in a field, which holds the dashboard's redraw, and the page's next cycle. stand() stops
// the page's own clock and its timers, and pass(ms) after it moves both on: what the page does within a second then holds on a slow machine
// too, and what it does after one needs no wait. While it stands, only a slow read (ctx.slow) takes time. A timer set before stand() and
// Date.now() run on. The clock stands at a whole number, so that a second is 1000 and never 999.99.
async function openPage(h, file, search = "", edit = x => x) {
  let busy = 0;
  const track = p => { const done = () => { busy--; }; busy++; p.then(done, done); return p; }, settle = async () => { for (let calm = 0; calm < 3; calm = busy ? 0 : calm + 1) await sleep(20); };
  const on = {}, ticks = [], el = () => { const kids = {}; return { innerHTML: "", textContent: "", querySelector: q => q === "textarea" || q[0] === "." ? null : kids[q] ||= el(), querySelectorAll: () => [], contains: () => false, append() {}, after() {}, close() {}, showModal() {}, show() {}, focus() {} }; };
  const parts = { app: el(), reviewDock: el(), composer: el() }, listen = (type, fn) => (on[type] ||= []).push(fn);
  parts.app.querySelector = () => null;
  let stood = null, timers = [];
  const pass = ms => { // each timer that comes due runs at its own time
    const end = stood + ms;
    for (let x; (x = timers.filter(y => y.at <= end).sort((a, b) => a.at - b.at)[0]);) { timers = timers.filter(y => y !== x); stood = Math.max(stood, x.at); x.fn(); }
    stood = end;
  };
  const ctx = { console, performance: { now: () => stood ?? performance.now() }, setTimeout: (fn, ms) => stood === null ? setTimeout(fn, ms).unref() : timers.push({ fn, at: stood + ms }), fetch: (...a) => track(wholeFetch(...a)), AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search, hash: "" }, addEventListener() {}, setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true }) };
  const document = { title: "", activeElement: null, documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), getElementById: k => parts[k] || null, addEventListener: listen,
    head: { appendChild: s => track(sleep(ctx.slow || 0)).then(() => { if (stood !== null && ctx.slow) pass(ctx.slow); try { vm.runInContext(fs.readFileSync(path.join(h.dir, s.src.split("?")[0]), "utf8"), ctx); } catch { return s.onerror(); } s.onload(); }) } };
  Object.assign(ctx, { window: ctx, document });
  vm.createContext(ctx);
  const own = path.join(h.dir, file), html = fs.existsSync(own) ? fs.readFileSync(own, "utf8") : read("templates", file);
  vm.runInContext(edit(html.match(/<script>([\s\S]*?)<\/script>/)[1]), ctx);
  await settle();
  const fire = (type, sel, target) => { for (const fn of on[type]) fn({ type, preventDefault() {}, target: { closest: q => q === sel ? target : null } }); };
  const row = id => parts.app.innerHTML.split(/<li(?: class="tn-[a-z]+")?>/).find(x => x.includes(`<span class="stub"><b>${id}</b>`)) || "";
  return { ctx, parts, row, settle, stand: () => { stood = Math.round(performance.now()); }, pass, cycle: s => { if (s) h.write(s); for (const fn of ticks) fn(); return settle(); },
    type: (id, value) => { document.activeElement = { matches: q => q === "form.say textarea", blur() { document.activeElement = null; } }; fire("input", "form.say[data-ans]", { dataset: { ans: row(id).match(/<form class="say" data-ans="(\d+)"/)[1] }, elements: { t: { value } } }); },
    click: (id, button, opt = 0) => { const [, ans] = row(id).match(/data-ans="(\d+)" data-opt="0"/);
      if (!row(id).includes(`data-ans="${ans}" data-opt="${opt}" aria-pressed="true"`)) fire("click", "button[data-ans][data-opt]", { dataset: { ans, opt } });
      fire("submit", "form.say[data-ans]", Object.assign(button || {}, { dataset: { ans }, elements: { t: { value: "" } } }));
      return settle(); },
    send: (id, value, form) => { fire("submit", "form.say[data-ans]", { ...form, dataset: { ans: row(id).match(/<form class="say" data-ans="(\d+)"/)[1] }, elements: { t: { value } } }); return settle(); },
    // The walkthrough page's dialog: opened, then sent, with what it says when nothing went out.
    ask: review => fire("click", "button", { dataset: { review }, closest: () => null }),
    submit: async () => { await parts.composer.querySelector("form").onsubmit({ preventDefault() {} }); await settle(); return parts.composer.querySelector("[role=alert]").textContent; },
    async approve() { this.ask("proceed"); return this.submit(); } };
}
const CLOSED = "its to-do closed, or they answered it again, before you read this answer";
const change = (n, unit, o) => decision({ id: `CODE-N${n}`, text: `N${n}: adds the rule.`, options: ["Approve", "Ask for changes"], recommend: undefined, items: [`N${n}`], unit, ...o });
const changes = (...decisions) => state({ items: [item("N2", { status: "active" }), item("N3", { status: "active" })], decisions, top: { autonomy: "very-low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } });

// A text typed in N3's row holds the redraw. N2's row still showed its last change, and Approve there approved the next one.
test("a click on a row that shows an earlier change approves nothing, and the row then shows the new one", async t => {
  const h = await hub(t, changes(change(2, 1), change(3, 1))), page = await openPage(h, "dashboard.html");
  assert.match(page.row("CODE-N2"), /N2: adds the rule\.[^\n]*Change 1</);
  page.type("CODE-N3", "Rename the helper");
  await page.cycle(changes(change(2, 2, { text: "N2: deletes the old table." }), change(3, 1)));
  assert.match(page.row("CODE-N2"), /adds the rule/, "the typed text holds the redraw");
  page.stand();
  await page.click("CODE-N2");
  assert.deepStrictEqual(h.feedback(), [], "nothing is approved");
  assert.match(page.row("CODE-N2"), /N2: deletes the old table\.[^\n]*Change 2<[^\n]*data-opt="0"[^\n]*This to-do just changed/);
  assert.match(page.row("CODE-N3"), />Rename the helper<\/textarea>/);
  await page.click("CODE-N2");
  assert.deepStrictEqual(h.feedback(), [], "the second click of a double click lands on a change that was on the page for a moment");
  page.pass(1000);
  await page.click("CODE-N2");
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.option, a.unit]), [["CODE-N2", "Approve", 2]]);
  assert.match(page.row("CODE-N2"), /Sent to the hub: Approve/);
  // What was sent for one change is not shown as sent for the next.
  await page.cycle(changes(change(2, 3), change(3, 1)));
  assert.match(page.row("CODE-N2"), /Change 3<[^\n]*data-opt="0"/);
  // A hub that has not written the number yet: no button, and the row says where the answer goes.
  await page.cycle(changes(change(2), change(3, 1)));
  assert.doesNotMatch(page.row("CODE-N2"), /data-ans=/);
  assert.match(page.row("CODE-N2"), HERE ? /The button to approve comes here once the hub has written all it needs\./ : /This one has no button\. Answer it in the hub chat\./);
});

// The text of a double click on the send button was listed as the answer to a change that had only just appeared.
test("for a second after a refusal every answer control is shut and looks it, also when the computer's clock is set back", async t => {
  const h = await hub(t, changes(change(2, 1), change(3, 1))), page = await openPage(h, "dashboard.html", "", src => "{ const now = Date.now; Date.now = () => now() + (window.skew || 0); }\n" + src);
  const controls = () => [...page.parts.app.innerHTML.matchAll(/<button (?:type="button" )?class="opt[^>]*>/g)].map(m => / disabled/.test(m[0]));
  assert.deepStrictEqual(controls(), Array(OPTS).fill(false), "both options of each change are open");
  page.type("CODE-N2", "Do not drop the table");
  await page.cycle(changes(change(2, 2), change(3, 1)));
  const drawn = [{ disabled: true }, { disabled: true }];
  page.parts.app.querySelectorAll = q => q === "button.opt:disabled" ? drawn : [];
  page.stand();
  await page.send("CODE-N2", "Do not drop the table");
  assert.match(page.row("CODE-N2"), /Change 2<[^\n]*><\/textarea>[^\n]*<div class="kept-t"[^>]*>Do not drop the table</, "the new change, with the text beside its field: it was about the last one");
  assert.deepStrictEqual(controls(), Array(OPTS).fill(true));
  page.ctx.skew = -300000;
  page.pass(999);
  await page.send("CODE-N2", "Do not drop the table");
  await page.click("CODE-N3");
  assert.deepStrictEqual(h.feedback(), [], "nobody has read the new rows yet");
  assert.deepStrictEqual(drawn, [{ disabled: true }, { disabled: true }]);
  page.pass(51);
  assert.deepStrictEqual(drawn, [{ disabled: false }, { disabled: false }], "the controls open again");
  await page.send("CODE-N2", "Do not drop the table");
  await page.click("CODE-N3");
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.option || a.text, a.unit]), [["CODE-N2", "Do not drop the table", 2], ["CODE-N3", "Approve", 1]]);
  assert.doesNotMatch(page.parts.app.innerHTML, /<button[^>]* class="opt[^>]* disabled/, "drawn open again");
});

// The cycle that could not read state.js wrote live.js without focus, and the page then drew the id and the title of every card as plain text
// until a cycle read it again: 15 seconds without the way to a session, each time the sync met the hub rewriting the file (#565).
test("a cycle that cannot read state.js keeps the way to a session that the last cycle gave the page", async t => {
  const s = changes(change(2, 1)); s.workers = [{ item: "N2", tone: "active", state: "At it", path: "/w/n2" }];
  const h = await hub(t, s);
  await until("a cycle that gives the page the way to a session", () => h.live()?.focus);
  const { focus } = h.live();
  fs.writeFileSync(path.join(h.dir, "state.js"), ""); // as a read between the truncation and the write of the hub's edit finds it
  await until("the cycle that could not read state.js", () => (h.live()?.errors || []).some(e => /^state\.js:/.test(e)));
  assert.deepStrictEqual(h.live().focus, focus);
});

// Both controls had the class that marks an answer on its way, and a refusal took it from them: they lost their look until the next draw.
test("a refused answer takes no class from the id and the title of a card, which open the worker's session", async t => {
  const at = unit => { const s = changes(change(2, unit)); s.workers = [{ item: "N2", tone: "active", state: "At it", path: "/w/n2" }]; return s; }, h = await hub(t, at(1)), page = await openPage(h, "dashboard.html"), stripped = [];
  let asked = 0;
  page.parts.app.querySelectorAll = q => q !== ".go, .busy" ? [] : (asked++, [...page.parts.app.innerHTML.matchAll(/ class="([^"]*)"/g)].filter(m => /\b(go|busy)\b/.test(m[1])).map(m => ({ classList: { remove: () => stripped.push(m[1]) } })));
  h.write(at(2));
  await page.click("CODE-N2");
  assert.match(page.row("CODE-N2"), /Change 2</, "refused, and drawn again");
  assert.strictEqual([...page.parts.app.innerHTML.matchAll(/data-focus="N2"[^>]* data-tip=/g)].length, 2, "the id and the title are controls");
  assert.deepStrictEqual([asked, stripped], [1, []]);
});

// The second ran from the refusal: a read that took longer drew the new change with live buttons, and the next click approved it.
test("the controls stay shut while a refusal's redraw is read, and open again when that read fails or never ends", { timeout: 120000 }, async t => {
  const h = await hub(t, changes(change(2, 1), change(3, 1))), page = await openPage(h, "dashboard.html"), old = [{ disabled: false }];
  const shown = parts => [...parts.app.innerHTML.matchAll(/<button (?:type="button" )?class="opt[^>]*>/g)].map(m => / disabled/.test(m[0]));
  page.parts.app.querySelectorAll = q => q === "button.opt" ? old : [];
  h.write(changes(change(2, 2), change(3, 1)));
  page.ctx.slow = 450; // each of the three files
  page.stand();
  await page.click("CODE-N2");
  assert.match(page.row("CODE-N2"), /Change 2</);
  assert.deepStrictEqual([old[0].disabled, ...shown(page.parts)], Array(1 + OPTS).fill(true), "the row it was clicked on, then the new ones");
  await page.click("CODE-N2");
  assert.deepStrictEqual(h.feedback(), [], "nobody has read change 2 yet");
  page.ctx.slow = 0;
  const { tick } = page.ctx;
  for (const [n, broken] of [[3, async () => { throw Error("a draw that fails"); }], [4, () => new Promise(() => {})]]) {
    page.pass(1050);
    h.write(changes(change(2, n), change(3, 1)));
    Object.assign(page.ctx, { tick: broken, console: { ...console, error() {} } });
    await page.click("CODE-N2");
    assert.deepStrictEqual(h.feedback(), [], "refused");
    page.pass(10000); // as long as the page waits for a read that never ends
    await page.settle();
    page.pass(1050);
    page.ctx.tick = tick;
    await page.cycle();
    assert.deepStrictEqual(shown(page.parts), Array(OPTS).fill(false), `change ${n}: open again`);
  }
  await page.click("CODE-N2");
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.unit]), [["CODE-N2", 4]]);
});

// An element that keeps its classes, and a to-do's row as it was drawn, which takes what the page puts above its last line.
const marked = more => { const has = new Set(); return { has, classList: { add: c => has.add(c), remove: (...c) => c.forEach(x => has.delete(x)) }, ...more }; };
const drawnRow = html => marked({ html, querySelector(q) {
  const at = this.html.lastIndexOf('<div class="how">'), fail = /<div class="sent fail"[^>]*>[^<]*<\/div>/;
  return q === ".request-body" ? { lastElementChild: { insertAdjacentHTML: (_, x) => { this.html = this.html.slice(0, at) + x + this.html.slice(at); } } } : q === ".sent.fail" && fail.test(this.html) ? { remove: () => { this.html = this.html.replace(fail, ""); } } : null;
} });
const reasons = html => [...html.matchAll(/<div class="sent fail" role="alert">([^<]*)</g)].map(m => m[1]);

// The mark was set before the page knew whether it had anywhere to post to.
test("an answer that is not posted leaves no mark, and its button stays free", async t => {
  const h = await hub(t, changes(change(2, 1), change(3, 1))), page = await openPage(h, "dashboard.html");
  const li = drawnRow(page.row("CODE-N2")), button = marked({ closest: () => li }), form = marked({ closest: () => li }), marks = () => [...button.has, ...form.has, ...li.has];
  let posts = 0;
  Object.assign(page.ctx, { matchMedia: () => ({ matches: false }), fetch: async () => { posts++; throw Error("refused"); } });
  vm.runInContext("L = null", page.ctx); // the sync went while a text in use held the redraw, so the controls still stand there
  await page.click("CODE-N2", button);
  await page.send("CODE-N3", "Rename the helper", form);
  assert.deepStrictEqual([marks(), posts, !!button.disabled], [[], 0, false]);
});

// What openPage waits for. The page reads why an answer was refused from the body, after the headers: a test that went on in between found the mark still there.
test("a page under test has its reply only once the body is here", async t => {
  let sent = false;
  const server = http.createServer((req, res) => { res.writeHead(409, { "content-type": "application/json" }); res.flushHeaders(); setTimeout(() => { sent = true; res.end(JSON.stringify({ why: "changed" })); }, 300); });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const r = await wholeFetch(`http://127.0.0.1:${server.address().port}/answer`, { method: "POST", body: "{}" });
  assert.deepStrictEqual([sent, r.status, r.ok, await r.json()], [true, 409, false, { why: "changed" }]);
});

// The page marks an answer as on its way until its row is drawn again. A refused one kept the mark when no redraw came, beside controls that were open again.
test("a refused answer is not shown as on its way once its row could have been drawn again, and its row says why, once", async t => {
  const h = await hub(t, changes(change(2, 1), change(3, 1))), page = await openPage(h, "dashboard.html"), old = [{ disabled: false }];
  const li = drawnRow(page.row("CODE-N2").replace('<div class="how">', x => '<div class="sent fail" role="alert">An older reason</div>' + x)), button = marked({ closest: () => li }), marks = () => [...button.has, ...li.has];
  page.parts.app.querySelectorAll = q => q === "button.opt" ? old : q === ".go, .busy" ? [button, li] : [];
  page.ctx.matchMedia = () => ({ matches: false }); // no wish for less motion
  h.write(changes(change(2, 2), change(3, 1)));
  page.ctx.slow = 450; // each of the three files
  const refused = page.click("CODE-N2", button);
  assert.deepStrictEqual(marks(), ["go", "busy"], "on its way");
  const form = marked({ closest: () => form }), unsent = when => { page.send("CODE-N3", "Rename the helper", form); assert.deepStrictEqual([...form.has], [], `a text sent ${when} goes nowhere, and does not look sent`); };
  unsent("while another answer is out");
  await until("the refusal", () => old[0].disabled);
  unsent("while the page is shut");
  page.type("CODE-N3", "Rename the helper");
  await refused;
  assert.match(page.row("CODE-N2"), /Change 1</, "the text they began holds the redraw");
  assert.deepStrictEqual(h.feedback(), [], "refused");
  assert.deepStrictEqual(marks(), []);
  assert.match(reasons(li.html).join("|"), /^This to-do just changed[^|]*$/, "in place of the older one");
  page.ctx.document.activeElement = null;
  await page.cycle();
  assert.match(page.row("CODE-N2"), /Change 2</);
  assert.deepStrictEqual(reasons(page.row("CODE-N2")), reasons(li.html), "and so does the row drawn after it");
});

// The page reads its files every five seconds: a redraw while an answer was out drew its row as if nothing had been pressed. The table:
// what stands in the row when the reply comes, by the reply. The mark is for the control that sends what was sent, the reason for the row.
test("an answer that is out keeps its mark through a redraw, on what was sent only, and its row says why it was refused", async t => {
  let answer, lis = {}, el = null, n = 0; // lis: the rows of this drawing that the page asked for; el: the control
  const at = (unit, head = "d4e5f6a", round = 1, options = ["Ten", "Twenty"]) => {
    const s = changes(...(unit ? [change(2, unit), decision({ options })] : []), change(3, 1));
    if (unit) s.lanes[0].items.push(item("N4", { status: "ready", pr: 41, head }), item("N5", { status: "walk", walkthrough: `N5-w${round}`, reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" }));
    return { ...s, summary: [String(++n)] };
  };
  const h = await hub(t, at(1)), press = () => marked({ closest: () => drawnRow("") });
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  for (const round of [1, 2]) fs.writeFileSync(path.join(h.dir, "walkthroughs", `N5-w${round}.js`), `window.HUB_WALK = ${JSON.stringify({ item: "N5", round, head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  await until("live.js to name the round", () => h.live()?.walkReady?.length);
  const page = await openPage(h, "dashboard.html"), run = code => vm.runInContext(code, page.ctx);
  page.ctx.fetch = () => new Promise(r => { answer = r; });
  page.parts.app.querySelector = q => {
    const [, kind, control] = /^(button|form\.say|)\[(data-ans=.*)\]$/.exec(q) || [], id = control && ["CODE-N2", "CODE-N3", "K1", "N4", "N5"].find(x => page.row(x).includes(control.replace("][", " ")));
    if (!id) return null;
    const li = lis[id] ||= drawnRow(page.row(id));
    return el = marked({ said: [id, kind, (/opt="(\d)/.exec(q) || [])[1]], closest: () => li });
  };
  const drawn = () => [el, ...Object.values(lis)].filter(Boolean), marks = () => drawn().flatMap(x => [...x.has]);
  page.parts.app.querySelectorAll = q => q === ".go, .busy" ? drawn() : [];
  const redraw = async (...o) => { lis = {}; el = null; await page.cycle(at(...o)); return marks().length ? [...el.said, ...marks(), !!el.disabled] : null; };
  const changed = { status: 409, json: async () => ({ why: "changed" }) }, held = ["refused, no redraw", changed, 1];
  const replies = [["taken", { status: 201 }, 0], ["refused, drawn again", changed, 1], held, ["no answer in time", { then: (_, no) => no(Error("timeout")) }, 1]];
  for (const [id, opt, ...newer] of [["N5", 0, 1, "d4e5f6a", 2], ["CODE-N2", 0, 2], ["K1", 1, 1, "d4e5f6a", 1, ["Ten", "Thirty"]], ["N4", 0, 1, "aaa1111"]]) // N4 last: without N5 in state.js the sync takes its round from live.js
    for (const [row, ...o] of [["the same", 1], ["a newer one", ...newer], ...(id === "N4" ? [["none", 0]] : [])])
      for (const [reply, r, said] of id === "N4" ? replies : [held]) {
        const why = `${id}, ${row}, ${reply}`, hold = reply === held[0];
        run("movedAt = 0; for (const o of [SENT, FAIL]) for (const k in o) delete o[k];");
        await redraw(1);
        await page.click(id, press(), opt);
        assert.deepStrictEqual(await redraw(...o), row === "the same" ? [id, "form.say", undefined, "go", "busy", false] : null, why);
        if (hold) { page.type("CODE-N3", "Rename the helper"); page.ctx.document.activeElement.blur = () => {}; } else lis = {}, el = null; // they type on after the refusal took the focus
        answer(r);
        await until("the end of the send", () => run("!sending && movedAt < Infinity"));
        assert.strictEqual(reasons(hold ? Object.values(lis).map(x => x.html).join("") : page.parts.app.innerHTML).length, row === "none" && hold ? 0 : said, why);
        assert.deepStrictEqual(marks(), [], why);
        page.ctx.document.activeElement = null;
        assert.strictEqual(await redraw(1), null, `${why}: over`);
      }
  run("movedAt = 0");
  await page.send("CODE-N3", "Rename the helper", press());
  assert.deepStrictEqual(await redraw(1), ["CODE-N3", "form.say", undefined, "go", "busy", false]);
});

test("a change before its commit takes only an answer that carries its number", async t => {
  const h = await hub(t, changes(change(2, 4), change(3, 1))), post = (ref, body) => h.post({ kind: "decision", ref, ...body }).then(x => [x.status, x.body.why]);
  for (const body of [{ option: "Approve" }, { text: "Rename it." }]) assert.deepStrictEqual(await post("CODE-N2", body), [400, "old"], "a page from before the numbers");
  for (const body of [{ option: "Approve", unit: 3 }, { option: "Approve", unit: "4" }, { text: "Rename it.", unit: 3 }])
    assert.deepStrictEqual(await post("CODE-N2", body), [409, "changed"], JSON.stringify(body));
  assert.deepStrictEqual([await post("CODE-N2", { option: "Approve", unit: 4 }), await post("CODE-N3", { text: "Rename it.", unit: 1 })], [[201, undefined], [201, undefined]]);
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.unit, a.stale]), [["CODE-N2", 4, undefined], ["CODE-N3", 1, undefined]]);
  // N2's next change comes with the same sentence before the hub acted on the click.
  h.write(changes(change(2, 5), change(3, 1)));
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.stale]), [["CODE-N2", "the change that waits for its commit is another one"], ["CODE-N3", undefined]]);
  h.write(changes(change(2), change(3, 1)));
  assert.deepStrictEqual(await post("CODE-N2", { option: "Approve", unit: 5 }), [409, "changed"], "the hub has not written the number");
});

// A tab that was open during the update keeps its old script: it draws a button for every change and sends no number.
test("a page from before the numbers sends the developer to the chat", async t => {
  const h = await hub(t, changes(change(2, 1))), cut = { " && (!isCode(d) || !!d.unit)": "", "isCode(d) ? { unit: d.unit } : {}": "{}" };
  const page = await openPage(h, "dashboard.html", "", src => Object.entries(cut).reduce((x, [a, b]) => { assert.ok(x.includes(a), a); return x.replace(a, b); }, src));
  await page.click("CODE-N2");
  assert.match(page.row("CODE-N2"), /Could not send it\. Answer in the hub chat\./);
  assert.deepStrictEqual(h.feedback(), []);
});

// They wrote what to change, the change got a new number before the hub read it, and they approved the row that stood there.
test("an answer they replaced before the hub read it is listed once beside the new one", async t => {
  const h = await hub(t, changes(change(2, 1))), post = b => h.post({ kind: "decision", ref: "CODE-N2", ...b }).then(x => x.status);
  assert.strictEqual(await post({ text: "Do not drop the table!", unit: 1 }), 201);
  h.write(changes(change(2, 2)));
  assert.strictEqual(await post({ option: "Approve", unit: 2 }), 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.option || a.text, a.unit, a.closed]), [["Approve", 2, undefined], ["Do not drop the table!", 1, CLOSED]]);
  assert.deepStrictEqual(h.feedback().map(a => a.option), ["Approve"], "once");
});

// The page said "sent", and --feedback printed an empty list.
test("an answer whose to-do closed before the hub read it is reported once, and one the hub read is not", async t => {
  const open = state({ decisions: [decision(), decision({ id: "K2" })], items: [item("N4", { status: "blocked" })] }), h = await hub(t, open);
  const say = a => [a.kind, a.ref, a.option || a.text, a.closed], send = async b => (await h.post(b)).body.id;
  await send({ kind: "decision", ref: "K1", option: "Ten" });
  assert.deepStrictEqual(h.feedback().map(say), [["decision", "K1", "Ten", undefined]]);
  h.refuseSends(true);
  const ids = [await send({ kind: "decision", ref: "K2", option: "Twenty" }), await send({ kind: "blocked", ref: "N4", text: "Use the staging key." })];
  // The hub writes what the developer said in the chat, and unblocks N4 by itself.
  h.write(state({ decisions: [decision({ status: "answered", answer: "Ten" }), decision({ id: "K2", status: "answered", answer: "Ten" })], items: [item("N4", { status: "active" })] }));
  await until("the sync to see them closed", () => fs.readdirSync(path.join(h.dir, "answers")).filter(f => f.endsWith(".gone.json")).length === 3);
  h.refuseSends(false);
  await until("the notice to go out all the same", () => ids.every(id => fs.existsSync(path.join(h.dir, "answers", `${id}.woke`))));
  assert.deepStrictEqual(h.feedback().map(say), [["decision", "K2", "Twenty", CLOSED], ["blocked", "N4", "Use the staging key.", CLOSED]]);
  assert.deepStrictEqual(h.feedback(), [], "once");
  assert.match(h.run("--answered", ...ids), /answered .*\nanswered /);
  h.write(open);
  assert.deepStrictEqual(h.feedback(), [], "opened again, the to-do starts without an answer");
});

// With both pages open, one round was approved twice: two notices, two entries, and one of them stayed after the hub was done.
for (const first of ["dashboard", "walkthrough"]) test(`a round approved on the ${first} page is approved once, and the other page says so`, async t => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "aa", reviewHead: "d4e5f6a" }), s = o => state({ items: [{ ...walk, ...o }], top: { lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } });
  const h = await hub(t, s()), sends = () => h.calls().split("\n").filter(l => l.startsWith("orchestration send")).length;
  const round = qa => fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a", qa, review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  round([]);
  await until("the dashboard's button", () => h.live()?.walkReady?.length);
  const dash = await openPage(h, "dashboard.html"), page = await openPage(h, "walkthrough.html", "?w=N1-w1"), SAID = /This round was approved already/;
  assert.match(page.parts.reviewDock.innerHTML, /data-review="proceed"/);
  if (first === "dashboard") {
    await dash.click("N1");
    assert.match(await page.approve(), SAID);
    await page.cycle();
    assert.doesNotMatch(page.parts.reviewDock.innerHTML, /data-review="proceed"/);
    assert.match(page.parts.reviewDock.innerHTML, SAID);
  } else {
    assert.strictEqual(await page.approve(), "");
    await dash.click("N1");
    assert.match(dash.row("N1"), SAID);
  }
  await until("the notice", sends);
  await sleep(400);
  assert.strictEqual(sends(), 1, "one notice");
  const [a, ...more] = h.feedback();
  assert.deepStrictEqual([a.kind || a.action, more], [first === "dashboard" ? "walk" : "proceed", []]);
  assert.strictEqual((await h.walk({ action: "ask", round: "N1-w1", head: "d4e5f6a", diff: "aa", level: "low", text: "Why this name?" })).status, 201, "a question is no approval");
  // The hub handled the approval and the question.
  const asked = h.feedback().find(m => m.action === "ask");
  round([asked, a].map(m => ({ q: "?", a: "Done.", feedbackId: m.id })));
  h.write(s({ status: "active", walkApproved: "N1-w1" }));
  if (a.kind) h.run("--answered", a.id);
  assert.deepStrictEqual(h.feedback(), []);
  assert.deepStrictEqual(await h.walk({ action: "proceed", round: "N1-w1", head: "d4e5f6a", diff: "aa", level: "low", text: "Approved" }).then(x => [x.status, x.body.why]), [409, "approved"]);
});

test("an option clicked on an open decision is saved once, listed for the hub, and shown as sent", async t => {
  const h = await hub(t, state({ decisions: [decision()] }));
  const r = await h.post({ kind: "decision", ref: "K1", option: "Twenty" }, { origin: "null" });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.cors, "null"); // the file: page reads the status
  // The hub is woken with a notice that carries no answer text. Wait for it before the first --feedback: an answer the hub
  // has read needs no notice, and on a slow machine that read could come before the sync sent one.
  await until("the wake", () => h.calls().includes("K1: page answer"));
  assert.doesNotMatch(h.calls(), /Twenty/);
  // The page has learned it too: the sync writes live.js before it wakes the hub.
  assert.deepStrictEqual(h.live().answers.map(x => [x.kind, x.ref, x.option]), [["decision", "K1", "Twenty"]]);
  const [a] = h.feedback();
  assert.deepStrictEqual({ action: a.action, kind: a.kind, ref: a.ref, option: a.option, level: a.level, id: a.id }, { action: "answer", kind: "decision", ref: "K1", option: "Twenty", level: "low", id: r.body.id });
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(h.dir, "answers", `${a.id}.json`), "utf8"))).sort(), ["action", "at", "id", "kind", "level", "option", "ref", "shownHash"]);
  // A second click on the same to-do is refused until the hub handled the first.
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K1", option: "Ten" }).then(x => [x.status, x.body.why]), [409, "sent"]);
  assert.match(h.run("--answered", a.id), /^answered /);
  assert.deepStrictEqual(h.feedback(), []);
  assert.ok(fs.existsSync(path.join(h.dir, "answers", `${a.id}.done.json`)), "the handled answer is kept");
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", text: "  Fifteen, please  " })).status, 201);
  assert.strictEqual(h.feedback()[0].text, "Fifteen, please");
});

test("an answer is refused without the token, from another site, for a to-do that is not open, and for an option the decision does not have", async t => {
  const h = await hub(t, state({ decisions: [decision(), decision({ id: "K2", status: "answered" }), decision({ id: "K3", chat: "money" }), decision({ id: "K4", chat: true })] }));
  assert.strictEqual((await h.post({ token: "0".repeat(32), kind: "decision", ref: "K1", option: "Ten" })).status, 403);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" }, { origin: "https://example.com" })).status, 403);
  for (const ref of ["K2", "K3", "K4", "K9"])
    assert.deepStrictEqual(await h.post({ kind: "decision", ref, option: "Ten" }).then(x => [x.status, x.body.why]), [409, HERE && /K[34]/.test(ref) ? "changed" : "gone"], ref);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "K1", option: "Thirty" }).then(x => [x.status, x.body.why]), [409, "changed"]);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1" })).status, 400);
  assert.strictEqual((await h.post({ kind: "command", ref: "K1", text: "x" })).status, 400);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", text: "x".repeat(2001) })).status, 400);
  assert.deepStrictEqual(h.feedback(), []);
  assert.ok(!fs.existsSync(path.join(h.dir, "answers")), "nothing was saved");
});

// One try was all a click had: when Orca refused it, the row said "sent" and the hub slept.
test("a click whose notice fails is told to the hub again until it goes through, and the page says so meanwhile", async t => {
  const h = await hub(t, state({ decisions: [decision(), decision({ id: "K2" }), decision({ id: "K3" })] }));
  const sends = () => h.calls().split("\n").filter(l => l.startsWith("orchestration send"));
  h.refuseSends(true);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" })).status, 201);
  await until("a second try", () => sends().length >= 2);
  await until("the page to say it", () => h.live()?.answers?.[0]?.late === true);
  h.refuseSends(false);
  await until("the notice to go through", () => h.live()?.answers?.length === 1 && !h.live().answers[0].late);
  const n = sends().length;
  assert.ok(sends().every(l => l.includes("K1: page answer")));
  await new Promise(r => setTimeout(r, 500));
  assert.strictEqual(sends().length, n, "one that went through is not sent again");
  // An answer the hub has read already needs no notice. A try may be under way when the hub reads it; the notice after that one names the
  // oldest answer the hub does not know of, and that is the later one. No notice goes through before that is seen: one that did would make
  // the later answer the oldest, whatever the hub had read.
  h.refuseSends(true);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K2", option: "Ten" })).status, 201);
  await until("its first try", () => sends().length > n);
  assert.strictEqual(h.feedback().length, 2);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K3", option: "Ten" })).status, 201);
  await until("a notice that names the later answer", () => sends().at(-1).includes("K3: page answer"));
  h.refuseSends(false);
  await until("no answer to be late", () => h.live()?.answers?.length === 3 && !h.live().answers.some(a => a.late));
});

// Orca can store the notice and then lose its answer, and every cycle after that left one more. The table: what Orca does,
// the ids of the tries in order (c the click's own, n a new one, - none), and how many notices it keeps.
for (const [mode, ids, kept, then] of [["lost", /^cccc+$/, 1], ["hang", /^cc+$/, 1, "ok"], ["down", /^cc+$/, 1, "ok"], ["old", /^c-$/, 1], ["quit", /^ccn$/, 1], ["unknown", /^cnn+$/, 1, "ok"], ["mismatch", /^c$/, 0]])
  test(`one click leaves the hub one notice when Orca's answer is "${mode}"${then ? `, then "${then}"` : ""}`, async t => {
    const h = await hub(t, state({ decisions: [decision()] }), mode), { orca } = h;
    const click = (await h.post({ kind: "decision", ref: "K1", option: "Ten" })).body.id;
    if (then) { await until("the first try to fail", () => h.live()?.answers?.[0]?.late && orca.tries().length); orca.mode(then); } // one that ran out of time before the fake had started left no line
    if (mode === "lost") await until("a fourth try", () => orca.tries().length >= 4);
    else await until("the hub to count as told", () => fs.existsSync(path.join(h.dir, "answers", `${click}.woke`)));
    await sleep(400);
    assert.strictEqual(orca.stored().length, kept);
    assert.match(orca.tries().map(m => !m.id ? "-" : m.id === click ? "c" : "n").join(""), ids);
    // The dashboard does not count it as a worker's.
    const inbox = { result: { messages: orca.stored().map(m => ({ ...m, type: "question", sequence: 1, from_handle: "term_hub" })) } };
    assert.strictEqual(require(SYNC).pending({}, inbox, null, null, new Set(["K1"]), {}).count, 0);
  });

// On the Claude app every wait ended at once for as long as one request was open, and each end is a turn of the hub.
test("an open walkthrough request ends the wait once in a hub session, and a new one or a worker's message ends the next", { timeout: 180000 }, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-wait-"))), worker = path.join(dir, "projects", "-w-n1"), waits = [];
  atEnd(t, () => { for (const w of waits) w.kill("SIGKILL"); fs.rmSync(dir, { recursive: true, force: true }); });
  for (const d of [worker, path.join(dir, "walkthroughs"), path.join(dir, "walk-feedback")]) fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(SYNC, path.join(dir, "sync.cjs"));
  const session = (hubSession, lastMsgAt = "2026-12-24T00:00:00Z") => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(state({ items: [item("N1", { status: "walk", walkthrough: "N1-w1" })], top: { runtime: "claude-app", hubSession, lastMsgAt, workers: [{ item: "N1", path: "/w/n1" }] } }))};\n`);
  fs.writeFileSync(path.join(dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a" })};\n`);
  const ask = (n, at = n) => { const id = `0a1b2c3d-0000-4000-8000-00000000000${n}`; fs.writeFileSync(path.join(dir, "walk-feedback", `${id}.json`), JSON.stringify({ id, at, round: "N1-w1", head: "d4e5f6a", level: "low", action: "ask", text: "Why?" })); };
  const env = { ...process.env, VERA_TRANSCRIPTS: path.join(dir, "projects"), VERA_WAIT_MS: "50" };
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
  const wait = () => { const w = spawn(process.execPath, [path.join(dir, "sync.cjs"), "--wait"], { env }); w.out = ""; w.stdout.on("data", d => { w.out += d; }); w.on("close", code => { w.code = code; }); waits.push(w); return w; };
  const ends = async w => { await until("the wait to end", () => w.code !== undefined); assert.strictEqual(w.code, 0); return w.out; };
  const holds = async w => { await until("the wait to run", () => { if (w.code !== undefined) return true; try { return fs.readFileSync(path.join(dir, "wait.pid"), "utf8") === String(w.pid); } catch { return false; } }); await sleep(500); assert.strictEqual(w.code, undefined, `the wait ended: ${w.out}`); };
  const LINE = "Walkthrough feedback: run sync.cjs --feedback\n";
  session("local_1");
  ask(1);
  assert.strictEqual(await ends(wait()), LINE);
  let w = wait();
  await holds(w);
  ask(2);
  assert.strictEqual(await ends(w), LINE, "a new request");
  await holds(w = wait());
  fs.writeFileSync(path.join(worker, "t.jsonl"), JSON.stringify({ type: "assistant", timestamp: "2026-12-24T00:01:00Z", message: { stop_reason: "end_turn", content: [{ type: "text", text: "VERA question N1: Which one?" }] } }) + "\n");
  assert.strictEqual(await ends(w), "2026-12-24T00:01:00Z VERA question N1: Which one?\n", "a worker's message, without the open requests");
  // The session ended before it handled them, and another one resumed the hub.
  session("local_2", "2026-12-24T00:01:00Z");
  assert.strictEqual(run("--wait", "--now"), LINE);
  assert.strictEqual(await ends(wait()), LINE);
  await holds(wait());
  // What the hub read with --feedback needs no wake, and stays listed until it is answered.
  ask(3, 1); // the computer's clock was set back
  assert.strictEqual(await ends(waits.at(-1)), LINE);
  ask(4);
  assert.strictEqual(JSON.parse(run("--feedback")).length, 4);
  await holds(wait());
  assert.strictEqual(run("--wait", "--now"), LINE);
  // An answer from the dashboard whose to-do closed before the hub read it (state.js holds no K1).
  const id = "0a1b2c3d-0000-4000-8000-000000000005", ANSWER = "Page answers: run sync.cjs --feedback\n";
  fs.mkdirSync(path.join(dir, "answers"));
  fs.writeFileSync(path.join(dir, "answers", `${id}.json`), JSON.stringify({ id, at: 5, action: "answer", kind: "decision", ref: "K1", level: "low", option: "Ten" }));
  assert.strictEqual(await ends(waits.at(-1)), ANSWER);
  await holds(wait());
  assert.strictEqual(run("--wait", "--now"), LINE + ANSWER);
  assert.deepStrictEqual(JSON.parse(run("--feedback")).filter(a => a.closed).map(a => [a.ref, a.option]), [["K1", "Ten"]]);
  assert.strictEqual(run("--wait", "--now"), LINE);
  await holds(waits.at(-1));
});

test("a click whose mark cannot be written wakes the hub once, not without end", { skip: process.getuid && process.getuid() === 0 ? "root writes anywhere" : false }, async t => {
  const h = await hub(t, state({ decisions: [decision()] })), sends = () => h.calls().split("\n").filter(l => l.startsWith("orchestration send")).length;
  h.refuseSends(true);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" })).status, 201);
  await until("the first try to fail", () => h.live()?.answers?.[0]?.late === true);
  fs.chmodSync(path.join(h.dir, "answers"), 0o500);
  try {
    h.refuseSends(false);
    await until("the notice to go through", () => h.live()?.answers?.length === 1 && !h.live().answers[0].late);
    const n = sends();
    await new Promise(r => setTimeout(r, 600));
    assert.strictEqual(sends(), n);
  } finally { fs.chmodSync(path.join(h.dir, "answers"), 0o700); } // or the hub's folder could not be removed
});

test("a walkthrough request the hub has read is not told again", async t => {
  const h = await hub(t, state({ items: [item("N1", { status: "walk", walkthrough: "N1-w1", reviewedDiff: "aa", reviewHead: "d4e5f6a" })], decisions: [decision()] })), sends = () => h.calls().split("\n").filter(l => l.startsWith("orchestration send"));
  h.refuseSends(true);
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  fs.mkdirSync(path.join(h.dir, "walk-feedback"));
  const id = "0a1b2c3d-0000-4000-8000-000000000001";
  fs.writeFileSync(path.join(h.dir, "walk-feedback", `${id}.json`), JSON.stringify({ id, at: Date.now(), round: "N1-w1", head: "d4e5f6a", level: "low", action: "proceed", diff: "aa", text: "ok" }));
  await until("a try", () => sends().length);
  await until("the page to say it", () => h.live()?.walkAsked?.N1?.late === true);
  assert.strictEqual(h.feedback()[0].id, id);
  await until("the page to stop saying it", () => h.live()?.walkAsked?.N1 && !h.live().walkAsked.N1.late);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" })).status, 201); // the next notice names the oldest the hub does not know of, as above
  await until("a notice that names the later answer", () => sends().at(-1).includes("K1: page answer"));
});

test("options that are numbers or one text have buttons that work", async t => {
  const h = await hub(t, state({ decisions: [decision({ options: [10, 20] }), decision({ id: "K2", options: "Yes" })] }));
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "20" })).status, 201);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K2", option: "Yes" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.option, a.stale]), [["20", undefined], ["Yes", undefined]]);
});

// The plan was left out of the buttons for a review page that never existed: its options were drawn, and a click did nothing.
test("the work plan is approved by its first option, only as the page showed it, and changed in words", async t => {
  const plan = decision({ id: "PLAN", text: "Start with this plan?", options: ["Start with this plan", "Change the plan"], recommend: "Start with this plan", items: ["N1", "N2"] });
  const items = [item("N1"), item("N2", { after: ["N1"] })], s = o => state({ items, decisions: [plan], ...o });
  const h = await hub(t, s());
  // planOf as the page has it: what the page shows and what the sync reads must give the same words.
  const src = read("templates", "dashboard.html").match(/^const planOf = [^\n]*$/m)[0];
  const planOf = vm.runInNewContext(`${src}; planOf`), shown = planOf(s());
  for (const body of [{ option: "Start with this plan" }, { option: "Start with this plan", plan: planOf(s({ items: [items[1], items[0]] })) }, { option: "Change the plan", plan: shown }])
    assert.deepStrictEqual(await h.post({ kind: "decision", ref: "PLAN", ...body }).then(x => [x.status, x.body.why]), [409, "changed"], JSON.stringify(body));
  assert.strictEqual((await h.post({ kind: "decision", ref: "PLAN", option: "Start with this plan", plan: shown }, { origin: "null" })).status, 201);
  await until("the wake", () => h.calls().includes("PLAN: page answer"));
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.option, a.stale]), [["decision", "PLAN", "Start with this plan", undefined]]);
  // What the plan message tells beside the ids counts too: an outcome, a lane's name, and how many workers run at a time.
  for (const o of [{ items: [item("N1", { ext: "Also deletes old accounts" }), items[1]] }, { top: { workerCap: 6 } }, { top: { lanes: [{ name: "Another lane", countsAsPr: true, items }] } }]) {
    h.write(s(o));
    assert.strictEqual(h.feedback()[0].stale, "the plan changed", JSON.stringify(o));
  }
  // The hub planned again before it read the click: the approval is not one of the new plan.
  h.write(s({ items: [...items, item("N3")] }));
  assert.strictEqual(h.feedback()[0].stale, "the plan changed");
  assert.strictEqual((await h.post({ kind: "decision", ref: "PLAN", text: "Put N3 first.", plan: planOf(s({ items: [...items, item("N3")] })) })).status, 201, "a stale click does not hold the row");
  assert.deepStrictEqual(h.feedback().map(a => [a.text, a.stale]), [["Put N3 first.", undefined]]);
});

test("a merge click names the head it saw, goes stale when the head moves, and leaves the list when the item is merged", async t => {
  const ready = item("N1", { status: "ready", phases: 7, pr: 41, head: "d4e5f6a", mergeAsked: "d4e5f6a", walkthrough: "N1-w1", walkApproved: "N1-w1" });
  const h = await hub(t, state({ items: [ready, item("N2", { status: "ready", pr: 42, head: "aaa1111", mergeAsked: "aaa1111", base: "feat/n1" }), item("N3", { status: "ready", pr: 43, head: "bbb2222", mergeAsked: "bbb2222", walkthrough: "N3-w2", walkApproved: "N3-w1" }),
    item("N5", { status: "ready", pr: 45, head: "ccc3333" }), item("N6", { status: "ready", pr: 46, head: "ddd4444", mergeAsked: "0000000" })] }));
  // Two ready items waited for the merge, and no page had a button: the hub had not noted that it asked (2026-12-23).
  for (const [ref, head] of [["N5", "ccc3333"], ["N6", "ddd4444"]]) {
    assert.strictEqual((await h.post({ kind: "merge", ref, head })).status, 201, `${ref}: taken without the hub's own note`);
    h.run("--answered", h.feedback()[0].id);
  }
  assert.deepStrictEqual(await h.post({ kind: "merge", ref: "N1", head: "0000000" }).then(x => [x.status, x.body.why]), [409, "changed"]);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N2", head: "aaa1111" })).status, 409, "a stacked item has no merge approval");
  assert.strictEqual((await h.post({ kind: "merge", ref: "N3", head: "bbb2222" })).status, 201, "changed after the approved round: the page says so and still takes the approval");
  assert.strictEqual(h.feedback()[0].round, "N3-w2", "the round the page showed");
  h.run("--answered", h.feedback()[0].id);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "d4e5f6a" })).status, 201);
  const [a] = h.feedback();
  assert.deepStrictEqual([a.kind, a.ref, a.pr, a.head, a.round, a.stale], ["merge", "N1", 41, "d4e5f6a", "N1-w1", undefined]);
  // The head moves: the answer was for another head, and says so. The new click replaces it.
  h.write(state({ items: [{ ...ready, head: "9999999" }] }));
  assert.deepStrictEqual(h.feedback().map(x => [x.head, x.stale]), [["d4e5f6a", "the PR head or the walkthrough round changed"]]);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "9999999" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(x => [x.head, x.stale]), [["9999999", undefined]]);
  // The hub wrote the approval down before it merges: nothing is left to click, and a new review asks again.
  const diff = "c".repeat(40), asked = { ...ready, head: "9999999", mergeAsked: "9999999", reviewedDiff: diff };
  h.write(state({ items: [{ ...asked, mergeApproved: diff }] }));
  assert.deepStrictEqual(h.feedback(), []);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "9999999" })).status, 409, "approved already");
  h.write(state({ items: [{ ...asked, mergeApproved: "d".repeat(40) }] }));
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "9999999" })).status, 201, "the lines changed after the approval");
  h.write(state({ items: [{ ...asked, hold: "until Friday" }] }));
  assert.deepStrictEqual([h.feedback(), h.feedback()].map(l => l.map(x => [x.ref, x.closed])), [[["N1", CLOSED]], []], "on hold: an earlier click does not merge it, and the hub hears of it once");
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "9999999" })).status, 409, "on hold: only the chat lifts it");
  h.write(state({ items: [{ ...ready, status: "merged", phases: 8 }] }));
  assert.deepStrictEqual(h.feedback(), []);
  h.write(state({ items: [ready], top: { autonomy: "high" } }));
  assert.deepStrictEqual(h.feedback(), [], "at high the hub merges alone: no approval to answer");
});

// The approval of a healthy pull request was refused, or that of a conflicting one taken, by what GitHub said of another repo's.
for (const late of ["acme/app", "acme/infra"]) test(`two pull requests with one number in two repos each have their own button, reason, and answer (${late} answers last)`, async t => {
  const own = (id, o) => item(id, { status: "ready", phases: 7, pr: 7, head: "d4e5f6a", walkthrough: `${id}-w1`, walkApproved: `${id}-w1`, ...o });
  const h = await hub(t, state({ items: [own("N1"), own("N2", { repo: "acme/infra" })], top: { repo: "acme/app", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } }));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  for (const id of ["N1", "N2"]) fs.writeFileSync(path.join(h.dir, "walkthroughs", `${id}-w1.js`), `window.HUB_WALK = ${JSON.stringify({ item: id, round: 1, head: "d4e5f6a", qa: [], review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  const gh = fakeGh(path.join(h.dir, "..", "bin"));
  gh("acme/app", 7, {}, late === "acme/app");
  gh("acme/infra", 7, { mergeStateStatus: "DIRTY" }, late === "acme/infra");
  await until("both answers of gh", () => { const l = h.live(); return l && !l.errors.some(e => e.startsWith("gh ")) && ["N1", "N2"].every(id => l.prs[id]?.state); });
  const dash = await openPage(h, "dashboard.html"), card = id => dash.parts.app.innerHTML.split('<div class="node ').find(c => c.includes(`id="i-${id}"`));
  const dock = async id => { const page = await openPage(h, "walkthrough.html", `?w=${id}-w1`); return page.parts.reviewDock.innerHTML; };
  for (const [id, clean] of [["N1", true], ["N2", false]]) {
    assert.strictEqual(card(id).includes("Has conflicts"), !clean, `${id}: its card`);
    assert.strictEqual(dash.row(id).includes(`Merge ${id}</button>`), clean, `${id}: its button on the dashboard`);
    const d = await dock(id);
    assert.deepStrictEqual([d.includes('data-review="merge"'), d.includes("The PR conflicts with its base branch")], [clean, !clean], `${id}: its walkthrough page`);
    assert.strictEqual((await h.post({ kind: "merge", ref: id, head: "d4e5f6a" })).status, clean ? 201 : 409, `${id}: its answer`);
  }
});

// In a repo whose pull requests merge into develop, a ready item had no button, and the sync refused its approval. A state.js
// without baseBranch, or whose value is no text, is a hub that merges into main.
test("the merge is offered and taken only on the branch the hub merges into", async t => {
  const own = (id, base, o) => item(id, { status: "ready", phases: 7, pr: 7, base, head: "d4e5f6a", walkthrough: `${id}-w1`, walkApproved: `${id}-w1`, ...o });
  const at = baseBranch => state({ items: [own("N1", "develop"), own("N2", "main"), own("N3", "feat/n1"), own("N4", "develop", { status: "pr" }), own("N5", "main", { status: "pr" })],
    top: { lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", ...baseBranch === undefined ? {} : { baseBranch } } });
  const h = await hub(t, at("develop"));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  for (const id of ["N1", "N2", "N3", "N4", "N5"]) fs.writeFileSync(path.join(h.dir, "walkthroughs", `${id}-w1.js`), `window.HUB_WALK = ${JSON.stringify({ item: id, round: 1, head: "d4e5f6a", qa: [], review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  for (const [field, takes, waits] of [["develop", "N1", "N4"], [undefined, "N2", "N5"], [["develop"], "N2", "N5"]]) {
    h.write(at(field));
    const says = `baseBranch ${JSON.stringify(field)}`, dash = await openPage(h, "dashboard.html");
    for (const id of ["N1", "N2", "N3"]) {
      const page = await openPage(h, "walkthrough.html", `?w=${id}-w1`);
      assert.deepStrictEqual([dash.row(id).includes(`Merge ${id}</button>`), page.parts.reviewDock.innerHTML.includes('data-review="merge"'), (await h.post({ kind: "merge", ref: id, head: "d4e5f6a" })).status], id === takes ? [true, true, 201] : [false, false, 409], `${id}, ${says}`);
    }
    h.run("--answered", h.feedback()[0].id);
    await until("live.js to list the answer no more", () => h.live()?.answers?.length === 0);
    for (const id of ["N4", "N5"]) assert.strictEqual((await openPage(h, "walkthrough.html", `?w=${id}-w1`)).parts.reviewDock.innerHTML.includes("Approved. Once the PR is ready to merge, the button"), id === waits, `${id}, ${says}`);
  }
});

// At medium the hub approves a round and the developer the merge: the bar never says that the developer approved the round.
test("the bar of the walkthrough page says that a round was approved, not by whom", async t => {
  const SAYS = { en: { N1: "Approved. Once the PR is ready", N2: "The code changed after an earlier round was approved." }, ko: { N1: "승인되었습니다. PR이 병합할 준비가 되면", N2: "앞선 회차가 승인된 뒤에 코드가 바뀌었습니다." } };
  const own = (id, o) => item(id, { phases: 7, pr: 7, head: "d4e5f6a", walkthrough: `${id}-w2`, ...o });
  const at = (autonomy, lang) => state({ items: [own("N1", { status: "pr", walkApproved: "N1-w2" }), own("N2", { status: "ready", walkApproved: "N2-w1" })], top: { autonomy, lang, title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } });
  const h = await hub(t, at("medium", "en"));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  for (const id of ["N1", "N2"]) fs.writeFileSync(path.join(h.dir, "walkthroughs", `${id}-w2.js`), `window.HUB_WALK = ${JSON.stringify({ item: id, round: 2, head: "d4e5f6a", qa: [], review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  for (const level of ["medium", "low"]) for (const lang of ["en", "ko"]) {
    h.write(at(level, lang));
    for (const id of ["N1", "N2"]) {
      const says = (await openPage(h, "walkthrough.html", `?w=${id}-w2`)).parts.reviewDock.innerHTML.match(/<div role="status">([^<]*)/)[1];
      assert.ok(says.startsWith(SAYS[lang][id]), `${level}, ${lang}, ${id}: ${says}`);
    }
  }
});

// An item that waits for the merge, one that is blocked, and a question, whose text field holds the dashboard's redraw while a text is typed in it.
const NOTHING = "Merging sets off nothing.", DEPLOY = "Merging starts the production deploy.", INDEX = "The old index can be dropped or kept: which?", TABLE = "The customer table is in the way: drop it?", ADMIN = "Which limit for the admin API?";
const asking = (merge = {}, reason = INDEX, ...summary) => state({ decisions: [decision()], top: { lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00", summary },
  items: [item("N1", { status: "ready", phases: 7, pr: 41, head: "d4e5f6a", walkthrough: "N1-w1", walkApproved: "N1-w1", ext: NOTHING, ...merge }), item("N3", { status: "blocked", ext: reason })] });
const roundOf = (h, ...rounds) => { fs.mkdirSync(path.join(h.dir, "walkthroughs")); for (const n of rounds.length ? rounds : [1]) fs.writeFileSync(path.join(h.dir, "walkthroughs", `N1-w${n}.js`), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: n, head: "d4e5f6a", qa: [], review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`); };
const about = (o, s = asking()) => ({ ...s, decisions: [decision(o), ...s.decisions.slice(1)] }); // K1 asks something else
const merges = h => h.feedback().map(a => [a.kind, a.ref, a.pr, a.head, a.stale]);

// The dialog said "#41, merging sets off nothing", and its button approved what state.js held by then: another head, another pull request, a deploy.
for (const [what, moved] of [["the head", { head: "9999999", reviewedDiff: "0f1e2d3c" }], ["the pull request", { pr: 42 }], ["what the merge sets off", { ext: DEPLOY }], ["the round", { walkthrough: "N1-w2" }]]) test(`the walkthrough page's merge dialog sends nothing once ${what} changed under it, and says so`, async t => {
  const h = await hub(t, asking());
  roundOf(h);
  const page = await openPage(h, "walkthrough.html", "?w=N1-w1"), refused = async when => {
    page.parts.composer.querySelector("[role=alert]").textContent = "";
    const said = await page.submit();
    assert.deepStrictEqual(merges(h), [], when);
    assert.match(said, /^Nothing was sent: this merge changed or no longer waits for your approval\./, when);
  };
  page.ask("merge");
  assert.match(page.parts.composer.innerHTML, /#41<[^\n]*Merging sets off nothing\./);
  await page.cycle(asking(moved));
  await refused("the page has read the change, and the dialog still shows what it opened with");
  await page.cycle(asking({ ...moved, status: "review" }));
  await refused("the item went back to its review: the sync alone would say no more than that no merge waits");
  await page.cycle(asking());
  h.write(asking(moved));
  await refused("state.js changed since the page read it");
  h.write(asking({ ...moved, status: "review" }));
  await refused("and there the item is back in its review, where no merge waits");
  h.write(asking(moved));
  await page.cycle();
  if (moved.walkthrough) vm.runInContext('inbox = { level: "low", mail: [] }', page.ctx); // the moment after its read of state.js, before it hears that its round is an old one
  page.ask("merge");
  await page.submit();
  assert.deepStrictEqual(merges(h), moved.walkthrough ? [] : [["merge", "N1", moved.pr || 41, moved.head || "d4e5f6a", undefined]], "opened again, it shows what there is now, but this page's round");
});
test("a merge approved on the walkthrough page names the head and the pull request its dialog showed", async t => {
  const h = await hub(t, asking());
  roundOf(h);
  const page = await openPage(h, "walkthrough.html", "?w=N1-w1");
  page.ask("merge");
  await page.cycle(asking({}, TABLE)); // another item's reason is no change to this merge
  assert.strictEqual(await page.submit(), "");
  assert.deepStrictEqual(merges(h), [["merge", "N1", 41, "d4e5f6a", undefined]]);
});

// "Yes, drop it" was typed about an index, and the hub got it as the answer about a customer table.
const say = (id, text) => page => page.send(id, text), press = id => page => page.click(id);
for (const [what, id, reply, shows, next, typed] of [["what the merge sets off", "N1", press("N1"), /Merging starts the production deploy\./, asking({ ext: DEPLOY })], ["the pull request", "N1", press("N1"), /pull\/42|#42/, asking({ pr: 42 })], ["the round", "N1", press("N1"), /N1-w2/, asking({ walkthrough: "N1-w2" })],
  ["the reason", "N3", say("N3", "Yes, drop it"), /The customer table is in the way: drop it\?/, asking({}, TABLE), "Yes, drop it"], ["the question", "K1", press("K1"), /Which limit for the admin API\?/, about({ text: ADMIN })],
  ["the question and its options", "K1", say("K1", "Fifteen"), /Which limit for the admin API\?/, about({ text: ADMIN, options: ["Fifty"] }), "Fifteen"], ["the options of the question", "K1", say("K1", "The first one"), /Fifty/, about({ options: ["Fifty", "Ten"] }), "The first one"],
  ["the recommendation", "K1", say("K1", "As you recommend"), /Twenty<\/span><i class="tag">/, about({ recommend: "Twenty" }), "As you recommend"]]) test(`a row of the dashboard drawn before ${what} changed takes no answer to ${id}, and then shows what there is now`, async t => {
  const h = await hub(t, asking()), page = await openPage(h, "dashboard.html");
  page.type(typed ? id : id === "K1" ? "N3" : "K1", typed || "Not sent yet");
  await page.cycle(next);
  assert.doesNotMatch(page.row(id), shows, "the typed text holds the redraw");
  page.stand();
  await reply(page);
  assert.deepStrictEqual(h.feedback(), [], "nothing is stored");
  assert.match(page.row(id), shows);
  assert.match(page.row(id), /This to-do just changed/);
  if (typed) assert.match(page.row(id), new RegExp(`></textarea>[^\\n]*<div class="kept-t"[^>]*>${typed}<`), "the text they typed stays, beside the field of what it was not written about");
  page.pass(1000);
  await reply(page);
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.stale]), [[id, undefined]]);
});

const CONTROLS = [["K1", /data-opt="1"/], ["N1", /data-opt="0"/], ["N3", /<form class="say"/]];
const OTHER_EXT = "the item's ext, which the page showed, changed", OTHER_TEXT = "the decision's text, options or recommendation changed";
test("an unread answer to a decision, one to a blocked item, and a merge click go stale once their to-do says something else, and their rows ask again", async t => {
  const h = await hub(t, asking()), page = await openPage(h, "dashboard.html"), listed = () => h.feedback().map(a => [a.ref, a.stale]);
  await page.send("N3", "Yes, drop it");
  await page.click("N1");
  await page.send("K1", "The first one");
  for (const id of ["K1", "N1", "N3"]) assert.match(page.row(id), /Sent to the hub/);
  assert.deepStrictEqual(listed(), [["N3", undefined], ["N1", undefined], ["K1", undefined]]);
  await page.cycle(asking({}, INDEX, "The hub wrote something else."));
  for (const id of ["K1", "N1", "N3"]) assert.match(page.row(id), /Sent to the hub/, "an edit of another place changes nothing");
  h.write(about({ text: ADMIN }, asking({ ext: DEPLOY }, TABLE)));
  assert.deepStrictEqual(listed(), [["N3", OTHER_EXT], ["N1", OTHER_EXT], ["K1", OTHER_TEXT]]);
  await until("live.js to drop them", () => h.live()?.answers?.length === 0);
  await page.cycle();
  for (const [id, control] of CONTROLS) {
    assert.match(page.row(id), control);
    assert.doesNotMatch(page.row(id), /Sent to the hub/);
  }
  h.write(asking({ ext: DEPLOY, head: "9999999" }, INDEX));
  assert.deepStrictEqual(listed(), [["N3", undefined], ["N1", "the PR head or the walkthrough round changed"], ["K1", undefined]], "back to what they answered, and the older words for a head that moved");
  h.write(about({ options: ["Fifty", "Ten"] }));
  assert.deepStrictEqual(listed()[2], ["K1", OTHER_TEXT], "the first one is another one now");
  h.write(about({ recommend: "Twenty" }));
  assert.deepStrictEqual(listed()[2], ["K1", OTHER_TEXT]);
});

// The sync writes live.js every 15 seconds (here it ends, so that it writes none). Until then it lists the answer to what the to-do said before, and the new question had no button.
test("a to-do that says something new shows no earlier answer as sent, also before the sync writes live.js again", async t => {
  const plan = decision({ id: "PLAN", text: "Start with this plan?", options: ["Start"] }), at = (s, o) => about(o, { ...s, decisions: [decision(), plan] });
  const h = await hub(t, at(asking())), round = (roundOf(h), await openPage(h, "walkthrough.html", "?w=N1-w1")), page = await openPage(h, "dashboard.html"), dock = () => round.parts.reviewDock.innerHTML;
  for (const id of ["K1", "PLAN"]) await page.click(id);
  await page.send("N3", "Yes, drop it");
  round.ask("merge");
  assert.strictEqual(await round.submit(), "");
  await until("live.js to list the merge", () => h.live()?.answers?.length === 4); // the sync writes it right after its 201, and the dashboard has no other way to know what the other page sent
  for (const p of [page, round]) await p.cycle();
  for (const id of ["K1", "PLAN", "N1", "N3"]) assert.match(page.row(id), /Sent to the hub/);
  assert.match(dock(), /The merge approval was sent to the hub/);
  await h.stop();
  await page.cycle(at(asking(), { options: ["Ten", "Fifty"] }));
  assert.match(page.row("K1"), /data-opt="1"[^\n]*Fifty/, "the same words with other options");
  await page.cycle(at(asking({ ext: DEPLOY }, TABLE), { text: ADMIN }));
  await round.cycle();
  assert.strictEqual(h.live().answers.length, 4, "live.js still lists them");
  for (const [id, control] of [...CONTROLS, ["PLAN", /data-opt="0"/]]) {
    assert.match(page.row(id), control);
    assert.doesNotMatch(page.row(id), /Sent to the hub/);
  }
  assert.match(dock(), /data-review="merge"/);
  assert.doesNotMatch(dock(), /was sent to the hub/);
});

// answers/ of a running hub holds what the sync before this one stored: no hash of what the page showed.
test("an answer stored before the pages sent what they showed is read as it was", async t => {
  const h = await hub(t, asking()), dir = path.join(h.dir, "answers"), old = { at: 1, action: "answer", level: "low" };
  const stored = [{ kind: "blocked", ref: "N3", text: "Yes, drop it" }, { kind: "merge", ref: "N1", pr: 41, head: "d4e5f6a", round: "N1-w1" }, { kind: "decision", ref: "K1", option: "Ten" }].map((a, n) => ({ ...old, id: `00000000-0000-4000-8000-00000000000${n}`, at: n + 1, ...a }));
  fs.mkdirSync(dir);
  for (const a of stored) fs.writeFileSync(path.join(dir, `${a.id}.json`), JSON.stringify(a));
  h.write(about({ text: ADMIN }, asking({ ext: DEPLOY }, TABLE)));
  assert.deepStrictEqual(h.feedback(), stored);
  await until("live.js to list them", () => h.live()?.answers?.length === 3);
  const page = await openPage(h, "dashboard.html");
  for (const id of ["K1", "N1", "N3"]) assert.match(page.row(id), /Sent to the hub/);
  h.write(asking({ head: "9999999" }, TABLE));
  assert.deepStrictEqual(h.feedback(), [stored[0], { ...stored[1], stale: "the PR head or the walkthrough round changed" }, stored[2]]);
});

// A tab that was open during the update runs the page of before: it cannot say what it showed, so its answer goes to the chat.
const BEFORE = "2e926706dd08dc89ebc2e3cb037c70bcfad5caa9"; // the commit before the pages sent it
test("a tab that still runs the page of before the update sends a merge, a decision and an answer to a blocked item to the chat", async t => {
  const h = await hub(t, asking());
  roundOf(h);
  for (const f of ["dashboard.html", "walkthrough.html"]) fs.writeFileSync(path.join(h.dir, f), shown(`${BEFORE}:${path.relative(ROOT, HUB)}/templates/${f}`));
  const page = await openPage(h, "dashboard.html"), round = await openPage(h, "walkthrough.html", "?w=N1-w1");
  page.type("N3", "Yes, drop it");
  await page.send("N3", "Yes, drop it");
  await page.click("N1");
  await page.click("K1");
  assert.deepStrictEqual(h.feedback(), []);
  round.ask("merge");
  assert.match(await round.submit(), /^Not completed\./);
  assert.deepStrictEqual(h.feedback(), []);
  for (const id of ["K1", "N1", "N3"]) assert.match(page.row(id), /Could not send it\. Answer in the hub chat\./);
  assert.match(page.row("N3"), />Yes, drop it<\/textarea>/, "the text they typed stays");
  for (const body of [{ kind: "blocked", ref: "N3", text: "Yes, drop it" }, { kind: "merge", ref: "N1", head: "d4e5f6a" }, { kind: "decision", ref: "K1", option: "Ten" }]) assert.deepStrictEqual(await h.post({ shownHash: undefined, ...body }).then(x => [x.status, x.body.why]), [400, "old"]);
});

// The page's own record stands in for live.js for 40 seconds. A question that came back under its id in that time had no button, and the row said "Sent to the hub: Ten".
for (const [what, next] of [["another question", { text: ADMIN }], ["other options", { options: ["Ten", "Fifty"] }]]) test(`a decision that comes back under its id with ${what} has its buttons, also when the page's answer to the one before was still out`, async t => {
  const h = await hub(t, asking()), page = await openPage(h, "dashboard.html"), send = page.ctx.fetch, ask = o => ({ ...asking(), decisions: [decision(o)] });
  for (const out of [false, true]) {
    const now = out ? "Which limit for the web?" : "Which limit?"; // a question of its own: the page's record of the first round still stands
    let arrive = () => {};
    if (out) page.ctx.fetch = (...a) => send(...a).then(r => new Promise(done => { arrive = () => done(r); }));
    await page.cycle(ask({ text: now }));
    await page.click("K1");
    if (!out) assert.match(page.row("K1"), /Sent to the hub: Ten/);
    const [a] = h.feedback();
    assert.strictEqual(a.option, "Ten");
    h.write(ask({ text: now, status: "answered", answer: "Ten" }));
    h.run("--answered", a.id);
    await until("live.js to drop it", () => h.live()?.answers?.length === 0);
    await page.cycle(ask({ text: now, ...next }));
    arrive();
    await until("the end of the send", () => vm.runInContext("!sending", page.ctx));
    assert.match(page.row("K1"), next.options ? /data-opt="1"[^\n]*Fifty/ : /Which limit for the admin API\?[^\n]*data-opt="1"/, out ? "the answer to the one before was still out" : "it was sent");
    assert.doesNotMatch(page.row("K1"), /Sent to the hub/);
  }
  await page.click("K1");
  assert.deepStrictEqual(h.feedback().map(a => a.option), ["Ten"], "and the button works");
});
test("a merge whose head moved after the click has its button again", async t => {
  const h = await hub(t, asking()), page = await openPage(h, "dashboard.html");
  await page.click("N1");
  assert.match(page.row("N1"), /Sent to the hub/);
  h.write(asking({ head: "9999999" }));
  await until("live.js to drop it", () => h.live()?.answers?.length === 0);
  await page.cycle();
  assert.match(page.row("N1"), /data-opt="0"/);
  assert.doesNotMatch(page.row("N1"), /Sent to the hub/);
});

// The row of round 2 said that the approval of round 1 was sent, and had no button.
for (const [when, move] of [["the page's own record still stands", async (h, next) => { h.write(next); await until("live.js to drop it", () => h.live()?.answers?.length === 0); }], ["live.js still lists it", async (h, next) => { await h.stop(); h.write(next); }]]) test(`the row of a walkthrough's next round has its button while ${when}`, async t => {
  const at = n => state({ items: [item("N1", { status: "walk", phases: 4, walkthrough: `N1-w${n}`, reviewedDiff: `a${n}`, reviewHead: "d4e5f6a" })], top: { lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } }), h = await hub(t, at(1));
  roundOf(h, 1, 2);
  await until("the round to take an approval", () => h.live()?.walkReady?.length);
  const page = await openPage(h, "dashboard.html");
  await page.click("N1");
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.round, a.diff]), [["walk", "N1-w1", "a1"]]);
  assert.match(page.row("N1"), /Sent to the hub: Approve · open the PR/);
  await move(h, at(2));
  await page.cycle();
  assert.match(page.row("N1"), /N1-w2[^\n]*data-opt="0"/);
  assert.doesNotMatch(page.row("N1"), /Sent to the hub/);
});

// A new worker's pull request is not the closed one before it, also while gh has not answered about it.
test("an item with a new pull request takes its merge approval, whatever GitHub said of the old one", async t => {
  const at = pr => state({ items: [item("N1", { status: "ready", phases: 7, pr, head: "d4e5f6a", walkthrough: "N1-w1", walkApproved: "N1-w1" })], top: { repo: "acme/app", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } });
  const h = await hub(t, at(41)), gh = fakeGh(path.join(h.dir, "..", "bin")), closed = /The PR was closed on GitHub/;
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a", qa: [], review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  gh("acme/app", 41, { state: "CLOSED" });
  gh("acme/app", 42, null, true);
  await until("the closed pull request", () => Object.values(h.live()?.prs || {}).some(p => p.state === "CLOSED"));
  const page = await openPage(h, "walkthrough.html", "?w=N1-w1");
  assert.match(page.parts.reviewDock.innerHTML, closed);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "d4e5f6a" })).status, 409);
  await page.cycle(at(42));
  assert.doesNotMatch(page.parts.reviewDock.innerHTML, closed);
  assert.match(page.parts.reviewDock.innerHTML, /data-review="merge"/);
  assert.strictEqual((await h.post({ kind: "merge", ref: "N1", head: "d4e5f6a" })).status, 201);
});

test("a walkthrough is approved from the dashboard only at low, for the reviewed round state.js holds", async t => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" });
  const h = await hub(t, state({ items: [walk, item("N2", { status: "walk", walkthrough: "N2-w1", reviewedDiff: "aa", reviewHead: "1234567" })] }));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  const round = (id, o) => fs.writeFileSync(path.join(h.dir, "walkthroughs", `${id}.js`), `window.HUB_WALK = ${JSON.stringify({ item: id.split("-w")[0], round: 1, ...o })};\n`);
  round("N1-w1", { head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] });
  round("N2-w1", { head: "1234567", review: [{ verdict: "CHANGES", head: "1234567" }] });
  // The dashboard draws the button only for a round the sync would take.
  await until("live.js to name the round", () => h.live()?.walkReady?.length);
  assert.deepStrictEqual(h.live().walkReady, ["N1"]);
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w0" })).status, 409, "another round than the one the page showed");
  assert.strictEqual((await h.post({ kind: "walk", ref: "N2", round: "N2-w1" })).status, 409, "not passed by the reviewer");
  for (const [diff, ...no] of [[undefined, 400, "old"], ["ffff", 409, "changed"]]) assert.deepStrictEqual(await h.post({ kind: "walk", ref: "N1", round: "N1-w1", diff }).then(x => [x.status, x.body.why]), no, "the code the page showed");
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1", diff: "0f1e2d3c" })).status, 201);
  const [a] = h.feedback();
  assert.deepStrictEqual([a.kind, a.ref, a.round, a.head, a.diff], ["walk", "N1", "N1-w1", "d4e5f6a", "0f1e2d3c"]);
  h.write(state({ items: [{ ...walk, reviewedDiff: "ffff" }] }));
  assert.match(h.feedback()[0].stale, /reviewed code/);
  await until("the page to stop showing a stale answer as sent", () => h.live()?.answers?.length === 0);
  // A stale answer does not hold the to-do: the new click replaces it.
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1", diff: "ffff" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(x => [x.diff, x.stale]), [["ffff", undefined]]);
  h.write(state({ items: [{ ...walk, hold: "until Friday" }] }));
  assert.deepStrictEqual(h.feedback(), [], "on hold: an earlier click opens no PR");
  await until("the held round to lose its button", () => h.live()?.walkReady?.length === 0);
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1" })).status, 409, "on hold: only the chat lifts it");
  h.write(state({ items: [walk], top: { autonomy: "medium" } }));
  assert.deepStrictEqual(h.feedback(), [], "at medium the hub carries the walkthrough on");
});

// An item whose pull request was open before its walkthrough was approved: it had no button, and the hub's message sent the developer to one (#748).
const PASSED = [{ verdict: "PASS", head: "d4e5f6a" }], opened = (id, o = {}) => item(id, { status: "walk", phases: 4, walkthrough: `${id}-w1`, reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a", head: "aaaaaaa", pr: 41, prUrl: "https://github.com/acme/app/pull/41", ...o });
const saveRound = (h, id, n = 1, review = PASSED) => { fs.mkdirSync(path.join(h.dir, "walkthroughs"), { recursive: true }); fs.writeFileSync(path.join(h.dir, "walkthroughs", `${id}-w${n}.js`), `window.HUB_WALK = ${JSON.stringify({ item: id, round: n, head: "d4e5f6a", base: "main", title: "T", qa: [], review })};\n`); };
const TOP = { repo: "acme/app", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" };
const WITH_PR = { en: { button: "Approve the walkthrough", old: "Approve · open the PR", how: "The PR is open already. After your approval the worker pushes what it has not pushed yet, and the merge is asked for separately.", chat: "The PR is open already. Read the walkthrough, then approve or ask in the hub chat.",
    confirm: ["Approve this round.", "The PR is open already: the worker pushes what it has not pushed yet.", "The merge is asked separately."], banner: "Read it, then approve the walkthrough. PR #41 is open already, and its merge is asked for separately." },
  ko: { button: "워크스루 승인", old: "승인 · PR 열기", how: "PR은 이미 열려 있습니다. 승인하면 작업자가 아직 올리지 않은 커밋을 올리고, 병합 승인은 나중에 따로 묻습니다.", chat: "PR은 이미 열려 있습니다. 워크스루를 읽고 허브 대화에서 승인하거나 질문하세요.",
    confirm: ["이 회차를 승인합니다.", "PR은 이미 열려 있어 작업자가 아직 올리지 않은 커밋만 올립니다.", "병합 승인은 따로 묻습니다."], banner: "읽어 보고 워크스루를 승인해 주세요. 이미 열려 있는 PR #41의 병합 승인은 따로 묻습니다." } };

test("the walkthrough of an open pull request takes an approval for its reviewed round alone, which names the pull request and is no merge", async t => {
  const items = [opened("N1"), opened("N2"), opened("N3", { reviewHead: "bbbbbbb" }), opened("N4", { walkApproved: "N4-w1", walkDiff: "0f1e2d3c" }), opened("N5", { hold: "until Friday" }), opened("N6", { reviewPending: true }), opened("N7", { status: "ready", phases: 7, walkApproved: "N7-w1" }), opened("N8", { walkPending: true })];
  const h = await hub(t, state({ items, top: TOP })), at = o => h.write(state({ items: [opened("N1", o)], top: TOP })), yes = { kind: "walk", ref: "N1", round: "N1-w1", diff: "0f1e2d3c", pr: 41 };
  const says = async b => { const r = await h.post(b); return r.body.why ? [r.status, r.body.why] : [r.status]; };
  for (const { id } of items) saveRound(h, id, 1, id === "N2" ? [...PASSED, { verdict: "CHANGES", head: "d4e5f6a" }] : PASSED);
  await until("live.js to name both rounds", () => ["N1", "N8"].every(id => h.live()?.walkReady?.includes(id))); // a cycle can read the folder between two of the files
  assert.deepStrictEqual(h.live().walkReady, ["N1", "N8"], "each reviewed round that waits, the one of an upgraded hub included");
  for (const [id, why, what] of [["N2", "changed", "the reviewer asked for changes"], ["N3", "changed", "not reviewed at this head"], ["N4", "changed", "approved already"], ["N5", "gone", "on hold"], ["N6", "changed", "its review is still owed"], ["N7", "gone", "it waits for its merge alone"]])
    assert.deepStrictEqual(await says({ ...yes, ref: id, round: id + "-w1" }), [409, why], what);
  assert.deepStrictEqual(await says({ kind: "merge", ref: "N1", head: "aaaaaaa" }), [409, "gone"], "no merge is asked for yet");
  for (const [o, what] of [[{ round: "N1-w0" }, "another round"], [{ diff: "ffff" }, "other lines"], [{ pr: undefined }, "a page that offered to open the pull request"], [{ pr: 40 }, "another pull request"]]) assert.deepStrictEqual(await says({ ...yes, ...o }), [409, "changed"], what);
  assert.deepStrictEqual(h.feedback(), [], "none of these is an answer");
  assert.deepStrictEqual(await says(yes), [201]);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.round, a.head, a.diff, a.pr, a.stale]), [["walk", "N1", "N1-w1", "d4e5f6a", "0f1e2d3c", 41, undefined]]);
  assert.deepStrictEqual(await h.walk({ action: "proceed", round: "N1-w1", head: "d4e5f6a", diff: "0f1e2d3c", pr: 41, text: "Yes" }).then(r => [r.status, r.body.why]), [409, "approved"], "one approval for a round, from either page");
  for (const [o, why] of [[{ walkthrough: "N1-w2" }, /round/], [{ reviewedDiff: "ffff" }, /reviewed code/], [{ pr: 43 }, /pull request/]]) { at(o); assert.match(h.feedback()[0].stale || "", why); }
  for (const autonomy of ["medium", "high"]) {
    h.write(state({ items: [opened("N1")], top: { ...TOP, autonomy } }));
    await until(`no round to approve at ${autonomy}`, () => h.live()?.walkReady?.length === 0);
    assert.deepStrictEqual(await says(yes), [409, "gone"], autonomy);
    at(); await until("the round to be back", () => h.live()?.walkReady?.length);
  }
});

test("a walkthrough whose pull request GitHub reports as closed or merged takes no approval by a button", async t => {
  const h = await hub(t, state({ items: [opened("N1"), opened("N2", { pr: 42 }), opened("N3", { pr: 43 })], top: TOP })), gh = fakeGh(path.join(h.dir, "..", "bin"));
  for (const id of ["N1", "N2", "N3"]) saveRound(h, id);
  for (const [n, st] of [[41, "OPEN"], [42, "CLOSED"], [43, "MERGED"]]) gh("acme/app", n, { state: st });
  await until("GitHub's answers", () => { const l = h.live(); return l?.prs.N2?.state === "CLOSED" && l.prs.N3?.state === "MERGED" && l.walkReady?.length === 1; }); // one round is also named before the other files are there
  assert.deepStrictEqual(h.live().walkReady, ["N1"]);
  for (const [id, pr] of [["N2", 42], ["N3", 43]]) assert.strictEqual((await h.post({ kind: "walk", ref: id, round: id + "-w1", diff: "0f1e2d3c", pr })).status, 409, id);
});

test("an approval sent from the walkthrough page counts nowhere once the pull request of its item changed, and its round then takes one new approval", async t => {
  for (const [from, to] of [[undefined, 41], [41, 43], [41, undefined]]) {
    const at = (pr, o = {}) => state({ items: [opened("N1", { pr, ...o })], top: TOP }), h = await hub(t, at(from)), what = `${from} to ${to}`;
    saveRound(h, "N1");
    const sends = async pr => { const r = await h.walk({ action: "proceed", round: "N1-w1", head: "d4e5f6a", diff: "0f1e2d3c", pr, text: "Yes" }); return [r.status, r.body.why]; };
    const page = async () => { const { body: b } = await h.walk({ action: "read", round: "N1-w1", head: "d4e5f6a" }); return [b.ready, b.mail.length]; };
    assert.deepStrictEqual(await sends(from), [201, undefined], what);
    assert.deepStrictEqual([await page(), h.feedback().map(m => m.stale)], [[false, 1], [undefined]], `${what}: it waits for the hub`);
    h.write(at(to));
    assert.deepStrictEqual(h.feedback().map(m => [m.action, m.pr, m.stale]), [["proceed", from, "the item's pull request changed"]], `${what}: the hub reads why it counts no more`);
    assert.deepStrictEqual(await page(), [true, 0], `${what}: the page offers the approval again`);
    assert.deepStrictEqual(await sends(to), [201, undefined], what);
    assert.deepStrictEqual(h.feedback().map(m => [m.pr, !!m.stale]), [[from, true], [to, false]], what);
    assert.deepStrictEqual(await sends(to), [409, "approved"], `${what}: one approval for a round`);
    assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1", diff: "0f1e2d3c", pr: to })).status, 409, `${what}: from either page`);
  }
  // The approval that opened the pull request is no old one, though the hub has not noted yet that it acted on it.
  const none = state({ items: [opened("N1", { pr: undefined })], top: TOP }), h = await hub(t, none);
  saveRound(h, "N1");
  assert.strictEqual((await h.walk({ action: "proceed", round: "N1-w1", head: "d4e5f6a", diff: "0f1e2d3c", text: "Yes" })).status, 201);
  h.write(state({ items: [opened("N1", { status: "pr", phases: 6, walkApproved: "N1-w1" })], top: TOP }));
  assert.deepStrictEqual(h.feedback().map(m => m.stale), [undefined]);
});

for (const lang of ["en", "ko"]) test(`${lang}: the ticket and the walkthrough page of an open pull request offer the same approval, which says what it sets off`, async t => {
  const T = WITH_PR[lang], top = { ...TOP, lang }, at = o => state({ items: [opened("N1", o)], top }), h = await hub(t, at());
  saveRound(h, "N1"); saveRound(h, "N1", 2);
  await until("live.js to name the round", () => h.live()?.walkReady?.length);
  const page = await openPage(h, "dashboard.html"), walk = await openPage(h, "walkthrough.html", "?w=N1-w1"), plain = s => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  assert.ok(page.row("N1").includes(`data-opt="0" aria-pressed="false">${T.button}</button>`) && page.row("N1").includes(T.how), page.row("N1"));
  assert.ok(!page.row("N1").includes(T.old) && !page.row("N1").includes(T.chat));
  // The round or the reviewed lines change between the page and the press.
  for (const o of [{ walkthrough: "N1-w2" }, { reviewedDiff: "ffff" }]) { h.write(at(o)); await page.click("N1"); assert.deepStrictEqual(h.feedback(), [], JSON.stringify(o)); page.ctx.performance = { now: () => performance.now() + 5000 }; await page.cycle(at()); }
  assert.ok(walk.parts.reviewDock.innerHTML.includes(`<button data-review="proceed">${T.button}</button>`), walk.parts.reviewDock.innerHTML);
  assert.ok(plain(walk.parts.app.innerHTML).includes(T.banner), "the page's own line");
  walk.ask("proceed");
  assert.ok(T.confirm.every(s => walk.parts.composer.innerHTML.includes(s)) && !walk.parts.composer.innerHTML.includes(T.old), walk.parts.composer.innerHTML);
  await walk.submit();
  assert.deepStrictEqual(h.feedback().map(m => [m.action, m.round, m.diff, m.pr, m.text]), [["proceed", "N1-w1", "0f1e2d3c", 41, T.confirm.join(" ")]]);
  await until("the ticket to hear of it", () => h.live()?.walkAsked?.N1);
  await page.cycle();
  assert.doesNotMatch(page.row("N1"), /data-ans=/, "sent from the walkthrough page: the ticket asks nothing more");
});

for (const lang of ["en", "ko"]) test(`${lang}: a press on the ticket of an open pull request sends the approval of its walkthrough`, async () => {
  const T = WITH_PR[lang], draws = async (o = {}, s = {}, live = { walkReady: ["N1"] }) => draw(path.relative(ROOT, path.join(HUB, "templates", "dashboard.html")), { state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [opened("N1", o)] }], ...s }, live });
  const ticket = p => (p.html().match(/<ol class="todo">([\s\S]*?)<\/ol>/) || ["", ""])[1], buttons = p => [...ticket(p).matchAll(/data-opt="\d"[^>]*>(?:<span>)?([^<]*)/g)].map(m => m[1]);
  for (const autonomy of ["low", "very-low"]) {
    const [open, none] = [await draws({}, { autonomy }), await draws({ pr: undefined, prUrl: undefined }, { autonomy })];
    assert.deepStrictEqual([buttons(open)[0], buttons(none)[0]], [T.button, T.old], autonomy);
    assert.deepStrictEqual(buttons(open).slice(1), buttons(none).slice(1), "the same two beside it");
    assert.ok(!ticket(none).includes(T.how));
    open.press({ "button[data-ans][data-opt]": { dataset: { ans: "0", opt: "0" }, closest: () => null } });
    open.listener("submit", "form.say[data-ans]")({ preventDefault() {}, target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans: "0" }, elements: { t: { value: "" } }, querySelector: () => null, closest: () => null } : null } });
    await open.settle();
    assert.deepStrictEqual(open.posts.filter(x => /\/answer$/.test(x.url)).map(({ body: { token, ...b } }) => b), [{ kind: "walk", ref: "N1", round: "N1-w1", diff: "0f1e2d3c", pr: 41 }]);
  }
  for (const autonomy of ["medium", "high"]) assert.strictEqual(ticket(await draws({}, { autonomy })), "", `${autonomy}: no to-do`);
  for (const [p, says, what] of [[await draws({}, {}, { walkReady: [] }), HERE ? "" : T.chat, "a round the sync would refuse"], [await draws({ hold: "until Friday" }), "until Friday", "on hold: the ticket stays, and says so"]]) { assert.strictEqual(buttons(p).length, HERE && says === "until Friday" ? 3 : 0, what); assert.ok(ticket(p).includes(says) && !ticket(p).includes(T.how), what); }
  assert.match(buttons(await draws({ status: "ready", phases: 7, walkApproved: "N1-w1" })).join(), /^(Merge N1|N1 병합),/, "its one approval is the merge");
});

// Two items with their pull requests open. The approval of one is refused as its to-do leaves the list: the row that stays answers nothing and asks for nothing.
for (const lang of ["en", "ko"]) test(`${lang}: an approval refused on the ticket of an open pull request leaves a row that answers nothing, until the to-do of the next round comes`, async () => {
  const T = WITH_PR[lang], gone = { status: "active" }, next = { walkthrough: "N1-w2", reviewedDiff: "ffff" }, at = o => ({ state: { lang, lanes: [{ name: "Lane", countsAsPr: true, items: [opened("N1", o), opened("N2", { pr: 42 })] }] }, live: { walkReady: o === gone ? ["N2"] : ["N1", "N2"] } });
  let status = 409;
  const p = await draw(path.relative(ROOT, path.join(HUB, "templates", "dashboard.html")), { ...at(), fetch: url => ({ ok: true, status: /\/answer$/.test(url) ? status : 202, json: async () => ({ why: "changed" }) }) }), list = {};
  const rows = () => (p.html().match(/<ol class="todo">([\s\S]*?)<\/ol>/) || ["", ""])[1].split("</li>").filter(Boolean), row = () => rows().find(x => x.includes("<b>N1</b>")) || "";
  p.app.querySelectorAll = q => q === "ol.todo > li" ? list[p.html()] ??= rows().map(() => ({ dataset: {}, style: {}, classList: { add() {} }, closest: () => null, querySelector: () => null, getBoundingClientRect: () => ({ left: 0, top: 0 }) })) : []; p.run("render()"); // a reading that changes nothing draws nothing
  const sees = async o => { p.set(at(o)); await p.tick(); return { names: p.app.querySelectorAll("ol.todo > li").map(e => e.dataset.row), lost: row().startsWith('<li class="lost">'), button: row().includes(T.button), count: p.html().match(/id="requests"[^]*?<b>(\d+)<\/b><\/h2>/)[1] }; };
  const sends = async () => { const ans = row().match(/<form class="say" data-ans="(\d+)"/)[1]; p.run("movedAt = 0");
    p.press({ "button[data-ans][data-opt]": { dataset: { ans, opt: "0" }, closest: () => null } });
    p.listener("submit", "form.say[data-ans]")({ preventDefault() {}, target: { closest: q => q === "form.say[data-ans]" ? { dataset: { ans }, elements: { t: { value: "" } }, querySelector: () => null, closest: () => null } : null } }); await p.settle(); };
  const names = ["walk:N1", "walk:N2"];
  assert.deepStrictEqual(await sees(), { names, lost: false, button: true, count: "2" });
  await sends();
  assert.deepStrictEqual(await sees(gone), { names, lost: true, button: false, count: "1" }, "the row stays under its name, and is no to-do");
  assert.ok(/class="sent fail"/.test(row()) && !/data-ans|<textarea|data-put/.test(row()) && !row().includes(T.how) && !row().includes(T.old), row());
  assert.deepStrictEqual(await sees(next), { names, lost: false, button: true, count: "2" }, "the next round's to-do stands there in its place");
  status = 201; await sends();
  assert.deepStrictEqual(p.posts.filter(x => /\/answer$/.test(x.url)).map(x => [x.body.kind, x.body.round, x.body.diff, x.body.pr]), [["walk", "N1-w1", "0f1e2d3c", 41], ["walk", "N1-w2", "ffff", 41]]);
  assert.deepStrictEqual((await sees(gone)).names, ["walk:N2"], "an approval that arrived leaves no row");
});

test("the hub sends the developer only to a place that takes the answer, and follows an approval with a pull request as one", () => {
  const skill = read("SKILL.md"), walk = read("references", "walkthrough.md"), part = (from, to) => walk.slice(walk.indexOf(from), walk.indexOf(to, walk.indexOf(from) + 5));
  assert.match(skill, /^\*\*Where they answer\.\*\* Name a button only when the ticket has it at that moment, and for a worker's permission prompt that worker's terminal\. Else name the chat, or no place: \[references\/walkthrough\.md\]\(references\/walkthrough\.md\), "Where you send the developer"\.$/m);
  assert.doesNotMatch(skill, /waits on a prompt; the dashboard lists it too/);
  const where = part("## Where you send the developer", "\n## ");
  for (const re of [/\| A worker's permission prompt \| That worker's terminal/, /\| A walkthrough [^|]*\| [^|]*with its pull request open or not/, HERE ? /\| A decision, also one for a step of the stop list \| Its ticket or the chat \|/ : /\| A decision \| [^|]*with \`chat\`, the chat alone/, /\| A merge \| [^|]*closed, conflicting, or failing/, /\| An item on hold \| (?:The chat alone|Its ticket, whose button lifts the hold, or the chat)[^|]*stays in the list and says that it is on hold: never say that it was taken off/]) assert.match(where, re);
  assert.match(where, /\| A merge \|[^\n]*A merge with `--admin`: the chat alone, by an answer that names the bypass/);
  assert.match(part("- A `proceed`", "\n"), /one with `stale`[^.]*its `pr` is not the item's[^.]*: do not act on it/);
  assert.match(walk, /with its pull request open already, the first choice is \*\*Approve the walkthrough\*\*/);
  assert.match(part("| `walk` |", "\n"), /With `pr`, that pull request is open already: do what "Approved" says for an open one\. It is never the approval of its merge/);
  assert.match(part("- A `proceed`", "\n"), /It approves this round, never a merge/);
  assert.match(part("- **Check it against the state now.**", "\n"), /its `pr` is the item's, or both have none/);
  for (const words of ["Approve the walkthrough", "Approve · open the PR"]) assert.ok(read("templates", "dashboard.html").includes(`"${words}"`) && read("templates", "walkthrough.html").includes(`"${words}"`), "the label the text names is the page's");
});

// A cycle reads state.js at its start and then waits for orca, and wakeHub() reads it before it sends the hub a message: what either
// read before the hold was lifted says nothing of an approval given since.
for (const [command, under] of [["ps", "a cycle"], ["send", "a message to the hub"]]) test(`an approval given after the hold was lifted reaches the hub, though ${under} that read the hold was under way`, async t => {
  const walk = id => item(id, { status: "walk", phases: 4, walkthrough: id + "-w1", reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" });
  const at = o => state({ items: [{ ...walk("N1"), ...o }, walk("N2")] });
  const h = await hub(t, at()), orca = path.join(h.dir, "..", "bin", "orca"), gate = path.join(h.dir, "..", "gate"), waits = path.join(h.dir, "..", "waits");
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  for (const id of ["N1", "N2"]) fs.writeFileSync(path.join(h.dir, "walkthroughs", id + "-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: id, round: 1, head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  const ask = async (action, id) => (await h.walk({ action, round: id + "-w1", head: "d4e5f6a", diff: "0f1e2d3c", text: "Approved" })).status;
  const cycles = async () => { for (const _ of "12") { const last = h.live()?.at; await until("a cycle", () => h.live() && h.live().at !== last); } };
  const offers = (id, on) => until(`the page ${on ? "" : "not "}to offer the approval of ${id}`, () => h.live()?.walkReady?.includes(id) === on);
  await offers("N1", true);
  h.write(at({ hold: "until Friday" }));
  await offers("N1", false); // so every cycle from here on read the hold
  fs.writeFileSync(gate, ""); // orca answers ${command} only once this file is gone
  fs.writeFileSync(orca + ".tmp", `#!/bin/sh\nif [ "$2" = ${command} ]; then echo >> "${waits}"; while [ -f "${gate}" ]; do sleep 0.05; done; fi\necho {}\n`, { mode: 0o755 });
  fs.renameSync(orca + ".tmp", orca);
  if (command === "send") assert.strictEqual(await ask("proceed", "N2"), 201); // what the hub is told of
  await until("orca to be asked", () => fs.existsSync(waits));
  h.write(at());
  assert.strictEqual(await ask("proceed", "N1"), 201);
  fs.rmSync(gate);
  await cycles();
  assert.deepStrictEqual(h.feedback().filter(m => m.round === "N1-w1").map(m => m.action), ["proceed"]);
  h.write(at({ hold: "until Friday" }));
  await cycles();
  h.write(at());
  assert.deepStrictEqual(h.feedback().filter(m => m.round === "N1-w1"), [], "a hold that comes after it still voids it");
});

test("at very-low the change that waits for its commit is approved by its first option or answered in words, and the walkthrough is approved as at low", async t => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" });
  const code = change(2, 1);
  const h = await hub(t, state({ items: [walk, item("N2", { status: "active" })], decisions: [code], top: { autonomy: "very-low" } }));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  assert.deepStrictEqual(await h.post({ kind: "decision", ref: "CODE-N2", option: "Ask for changes", unit: 1 }).then(x => [x.status, x.body.why]), [409, "changed"], "changes need words");
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N2", option: "Approve", unit: 1 })).status, 201);
  assert.strictEqual((await h.post({ kind: "walk", ref: "N1", round: "N1-w1", diff: "0f1e2d3c" })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.option || a.round, a.level]), [["decision", "CODE-N2", "Approve", "very-low"], ["walk", "N1", "N1-w1", "very-low"]]);
  h.run("--answered", h.feedback()[0].id);
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N2", text: "Rename the helper.", unit: 1 })).status, 201);
  // They asked to wait in the chat: the click from before counts no more, and only the chat lifts the hold.
  h.write(state({ items: [walk, item("N2", { status: "active", hold: "until Friday" })], decisions: [code], top: { autonomy: "very-low" } }));
  assert.deepStrictEqual(h.feedback().filter(a => a.kind === "decision").map(a => [a.text, a.closed]), [["Rename the helper.", CLOSED]]);
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N2", option: "Approve", unit: 1 })).status, 409, "on hold");
  h.write(state({ items: [walk, item("N2", { status: "active" })], decisions: [code], top: { autonomy: "very-low" } }));
  assert.deepStrictEqual(h.feedback().filter(a => a.kind === "decision"), [], "lifted: they approve again");
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N2", option: "Approve", unit: 1 })).status, 201);
});

// "Approve · open the PR", then "wait until Friday": lifting the hold must not let the old click open the PR.
test("a PR request from the walkthrough page that a hold overtook stays void once the hold is lifted", async t => {
  const walk = item("N1", { status: "walk", phases: 4, walkthrough: "N1-w1", reviewedDiff: "0f1e2d3c", reviewHead: "d4e5f6a" }), at = o => state({ items: [{ ...walk, ...o }] });
  const h = await hub(t, at());
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "d4e5f6a", review: [{ verdict: "PASS", head: "d4e5f6a" }] })};\n`);
  const { port, token } = h.live().walk, ask = async (action, text) => { const r = await fetch(`http://127.0.0.1:${port}/walk`, { method: "POST", body: JSON.stringify({ token, action, round: "N1-w1", head: "d4e5f6a", diff: "0f1e2d3c", text }) }); return [r.status, await r.json().catch(() => ({}))]; };
  assert.strictEqual((await ask("proceed", "Approved"))[0], 201);
  assert.deepStrictEqual(h.feedback().map(m => m.action), ["proceed"]);
  h.write(at({ hold: "until Friday" }));
  assert.deepStrictEqual(h.feedback(), [], "on hold");
  assert.strictEqual((await ask("proceed", "Approved"))[0], 409, "on hold: only the chat lifts it");
  h.write(at());
  assert.deepStrictEqual(h.feedback(), [], "the click from before the hold");
  const [, page] = await ask("read");
  assert.deepStrictEqual([page.ready, page.mail], [true, []], "the page offers the approval again");
  assert.strictEqual((await ask("proceed", "Approved"))[0], 201);
  assert.strictEqual(h.feedback().length, 1);
  // A question is no approval: a hold leaves it in the inbox.
  h.write(at({ walkthrough: "N1-w1", hold: "until Friday" }));
  assert.strictEqual((await ask("ask", "Why this name?"))[0], 201);
  assert.deepStrictEqual(h.feedback().map(m => m.action), ["ask"]);
});

test("a decision without an id is answered by its text, another owner's item has no approval, and --follow waits only for an answer the hub was not told about", async t => {
  const h = await hub(t, state({ decisions: [{ status: "open", text: "Which colour?", options: ["Red", "Blue"] }],
    top: { lanes: [{ name: "Other", countsAsPr: false, items: [item("P1", { status: "ready", pr: 9, head: "abc1234", mergeAsked: "abc1234" })] }] } }));
  assert.strictEqual((await h.post({ kind: "merge", ref: "P1", head: "abc1234" })).status, 409);
  assert.strictEqual((await h.post({ kind: "decision", ref: "Which colour?", option: "Blue" })).status, 201);
  assert.strictEqual(JSON.parse(h.run("--feedback", "--follow")).length, 1, "a new answer ends the wait");
  // The hub keeps it open (it asked something back): the next wait does not end on it again.
  const follow = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--feedback", "--follow"], { stdio: "ignore" });
  atEnd(t, () => follow.kill("SIGKILL"));
  await new Promise(r => setTimeout(r, 2500));
  assert.strictEqual(follow.exitCode, null, "still waiting");
  assert.strictEqual(h.feedback().length, 1, "a plain read still lists it");
});

test("a need is marked done and a blocked item takes the developer's words", async t => {
  const h = await hub(t, state({ needs: [{ text: "Put the secret into the N3 terminal." }], items: [item("N4", { status: "blocked" })] }));
  assert.strictEqual((await h.post({ kind: "need", ref: "Another need" })).status, 409);
  assert.strictEqual((await h.post({ kind: "need", ref: "Put the secret into the N3 terminal." })).status, 201);
  assert.strictEqual((await h.post({ kind: "blocked", ref: "N4" })).status, 400, "a blocked item needs words");
  assert.strictEqual((await h.post({ kind: "blocked", ref: "N4", text: "Use the staging key." })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.text]), [["need", "Put the secret into the N3 terminal.", undefined], ["blocked", "N4", "Use the staging key."]]);
  assert.throws(() => h.run("--answered", "not-an-id"), /no answer/);
  // A to-do that closes takes its answer with it: opened again under the same name, it starts without one.
  const [need, blocked] = h.feedback();
  h.write(state({ items: [item("N4", { status: "active" })] }));
  assert.deepStrictEqual(h.feedback(), []);
  h.write(state({ needs: [{ text: "Put the secret into the N3 terminal." }], items: [item("N4", { status: "blocked" })] }));
  assert.deepStrictEqual(h.feedback(), []);
  assert.match(h.run("--answered", need.id, blocked.id), /answered .*\nanswered /, "marking one that was retired meanwhile is fine");
});

// The page said "sent" and the hub was woken, but the close had not looked into the inbox and --feedback of a closed hub printed an empty list.
test("an answer clicked before the hub closed is listed once after the close, and a click after it is refused", async t => {
  const open = ["K1", "K2", "K3", "K4"].map(id => decision({ id })), h = await hub(t, state({ decisions: open })), files = () => fs.readdirSync(path.join(h.dir, "answers")).filter(f => f.endsWith(".json"));
  await h.post({ kind: "decision", ref: "K1", option: "Ten" });
  assert.strictEqual(h.feedback().length, 1, "the hub read this one");
  for (const ref of ["K2", "K3"]) assert.strictEqual((await h.post({ kind: "decision", ref, option: "Twenty" })).status, 201);
  const answered = open.map(d => d.id === "K3" ? { ...d, status: "answered", answer: "Ten" } : d);
  h.write(state({ decisions: answered }));
  await until("the sync to see K3 closed", () => files().some(f => f.endsWith(".gone.json")));
  h.write(state({ decisions: answered, top: { closed: true } }));
  assert.notStrictEqual(await h.post({ kind: "decision", ref: "K4", option: "Ten" }).then(x => x.status, () => "the sync has ended"), 201);
  assert.strictEqual(files().length, 3, "nothing more is stored");
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.option, a.closed]), [["K2", "Twenty", "the hub closed before you read it"], ["K3", "Twenty", CLOSED]]);
  assert.deepStrictEqual(h.feedback(), [], "once");
});
// Between the last look and the close nothing else tells the hub of a click on the Claude app: its wait ends with "closed", or marked the request as told.
for (const runtime of ["orca", "claude-app"]) test(`what the developer sent between the hub's last look and the close is listed once after it: ${runtime}`, async t => {
  const s = top => state({ items: [item("N1", { status: "walk", walkthrough: "N1-w1", reviewedDiff: "aa", reviewHead: "d4e5f6a" })], decisions: [decision()], top: { runtime, ...top } }), h = await hub(t, s());
  const headers = runtime === "orca" ? {} : { origin: `http://127.0.0.1:${h.live().walk.port}` }, ask = text => h.walk({ action: "ask", round: "N1-w1", head: "d4e5f6a", diff: "aa", level: "low", text }, headers).then(x => x.status);
  roundOf(h);
  assert.strictEqual(await ask("Why this rule?"), 201);
  assert.deepStrictEqual(h.feedback().map(a => a.text), ["Why this rule?"], "the last look");
  const wait = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--wait"], { stdio: "ignore" });
  wait.on("close", code => { wait.code = code; });
  atEnd(t, () => wait.kill("SIGKILL"));
  assert.strictEqual(await ask("Why this name?"), 201);
  await until("the wait to end", () => wait.code !== undefined);
  assert.strictEqual(wait.code, runtime === "orca" ? 2 : 0, "Orca has no such wait");
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" }, headers)).status, 201);
  h.write(s({ closed: true }));
  assert.deepStrictEqual(h.feedback().map(a => [a.text || a.option, a.closed]), [["Why this name?", "the hub closed before you read it"], ["Ten", "the hub closed before you read it"]]);
  assert.deepStrictEqual(h.feedback(), [], "once");
});
test("the close reads what the pages sent right before it sets closed: true, and once more right after it", () => {
  const step = read("references", "cleanup.md").split("## Closing the hub")[1].split("\n").find(l => l.startsWith("3. "));
  assert.match(step, /Run `node <hub>\/sync\.cjs --feedback` and handle what it lists \(\[walkthrough\.md\]\(walkthrough\.md\), "Walkthrough inbox" and "Answers from the pages"\)\. Set `closed: true` \([^)]*\), then run `--feedback` once more\. What a closed hub lists came too late: tell the developer what they answered and that the hub is closed, and act on nothing\./);
});

// archive.cjs takes a merged item's ext out of state.js: the page hashed the plan with it, the sync without it.
for (const [when, clicked] of [["before", true], ["after", false]]) test(`the work plan approved on the dashboard ${when} a merged item's fields were archived counts`, async t => {
  const plan = decision({ id: "PLAN", text: "Start with this plan?", options: ["Start with this plan"], recommend: undefined }), merged = item("N1", { status: "merged", phases: 8, pr: 41, ext: "Merging set off nothing.", branch: "feat/n1", mergeSha: "abc1234" });
  const h = await hub(t, state({ items: [merged, item("N2", { after: ["N1"], ext: "Sends a mail" })], decisions: [plan], top: { lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00" } }), undefined, dir => put(dir, ["sync.cjs", "dashboard.html", "walkthrough.html"]));
  const click = async () => (await openPage(h, "dashboard.html")).click("PLAN");
  if (clicked) await click();
  assert.match(execFileSync(process.execPath, [path.join(HUB, "scripts", "archive.cjs"), h.dir], { encoding: "utf8" }), /^ok: moved 1 item/);
  if (!clicked) await click();
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.option, a.stale]), [["PLAN", "Start with this plan", undefined]]);
});

test("--follow waits while a walkthrough request the hub was told about is open, and then lists it beside the new answer", async t => {
  const h = await hub(t, state({ items: [item("N1", { status: "walk", walkthrough: "N1-w1", reviewedDiff: "aa", reviewHead: "d4e5f6a" })], decisions: [decision()] }));
  roundOf(h);
  assert.strictEqual((await h.walk({ action: "ask", round: "N1-w1", head: "d4e5f6a", diff: "aa", level: "low", text: "Why this name?" })).status, 201);
  const follow = () => { const f = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--feedback", "--follow"]); f.out = ""; f.stdout.on("data", d => { f.out += d; }); f.on("close", code => { f.code = code; }); atEnd(t, () => f.kill("SIGKILL")); return f; };
  const ends = async f => { await until("the wait to end", () => f.code !== undefined); return JSON.parse(f.out).map(a => a.text || a.option); };
  assert.deepStrictEqual(await ends(follow()), ["Why this name?"], "a new request ends the wait");
  const next = follow();
  await sleep(2500);
  assert.strictEqual(next.out, "", "still waiting");
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" })).status, 201);
  assert.deepStrictEqual(await ends(next), ["Why this name?", "Ten"]);
});

test("--follow outlives a state.js that is being written, and ends when the file stays unreadable, as --wait does", async t => {
  const h = await hub(t, state({ decisions: [decision()] })), file = path.join(h.dir, "state.js"), whole = fs.readFileSync(file, "utf8");
  const f = spawn(process.execPath, [path.join(h.dir, "sync.cjs"), "--feedback", "--follow"]);
  f.out = f.err = ""; f.stdout.on("data", d => { f.out += d; }); f.stderr.on("data", d => { f.err += d; }); f.on("close", code => { f.code = code; });
  atEnd(t, () => f.kill("SIGKILL"));
  await sleep(700); // it looked once
  fs.writeFileSync(file, whole.slice(0, whole.length / 2));
  await until("a look at the half-written file", () => f.code !== undefined || /state\.js: /.test(f.err));
  assert.strictEqual(f.code, undefined, "still waiting");
  fs.writeFileSync(file, whole);
  assert.strictEqual((await h.post({ kind: "decision", ref: "K1", option: "Ten" })).status, 201);
  await until("the wait to end", () => f.code !== undefined);
  assert.deepStrictEqual([f.code, JSON.parse(f.out).map(a => a.option)], [0, ["Ten"]]);
  fs.writeFileSync(file, "window.HUB_STATE = {");
  assert.throws(() => h.run("--feedback", "--follow"), e => e.status === 1 && !/ at /.test(String(e.stderr)));
});

test("a need the hub keeps for the chat takes no Done where its row has no button", async t => {
  const h = await hub(t, state({ needs: [{ text: "Buy the plan.", chat: "money" }, { text: "Start the simulator." }] }));
  assert.deepStrictEqual(await h.post({ kind: "need", ref: "Buy the plan." }).then(x => [x.status, x.body.why]), HERE ? [201, undefined] : [409, "gone"]);
  assert.strictEqual((await h.post({ kind: "need", ref: "Start the simulator." })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => a.ref), [...(HERE ? ["Buy the plan."] : []), "Start the simulator."]);
});

test("a decision whose id is a number takes a click on its button", async t => {
  const h = await hub(t, about({ id: 3 })), page = await openPage(h, "dashboard.html");
  await page.click("3", undefined, 1);
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.option, a.stale]), [["3", "Twenty", undefined]]);
  await until("live.js to list it", () => h.live()?.answers?.length);
  await page.cycle();
  assert.match(page.row("3"), /Sent to the hub/);
});

test("the dashboard has the answer controls in both locales", () => {
  const page = read("templates", "dashboard.html");
  const keys = ["ansOk", "onHold", "mergeChanged", "ansSay", "ansSayBlocked", "ansSayCode", "ansSend", "ansDone", "ansWalk", "ansMerge", "ansSent", "ansWait", "ansFail", "ansGone", "ansQuestions", "ansSaved", "ansLate", "decChat"];
  assert.match(page, /list\(L && L\.walkReady\)\.includes\(i\.id\) \? answer\("walk"/);
  assert.match(page, /optsOf\(d\)\.map\(o => `<span class="opt chat">/, "an option without a button never looks like one");
  for (const k of keys) assert.strictEqual(page.split(`${k}:`).length - 1, 2, `${k} in ko and en`);
  assert.match(page, /\/answer`/);
  // Every to-do's id is drawn in one size: PLAN had a small text of its own beside Q1.
  assert.doesNotMatch(page, /\.stub\.long|stub\$\{/);
  assert.match(page, /<span class="stub"><b>\$\{/);
  const walk = read("references", "walkthrough.md");
  assert.match(walk, /^## Answers from the pages$/m);
  assert.match(walk, /A click is the developer's answer, as binding as the same words typed in the chat, a merge approval included/);
  assert.match(walk, /carries `chat` with the step's name, `"data"`, `"money"`, or `"secrets"`[^\n]*No other decision carries it/);
  assert.match(walk, /`decision` with the `ref` `PLAN`/);
  assert.match(walk, /`decision` with a `ref` of `CODE-<item-id>` \(`very-low`\)/);
  assert.match(walk, /where it prints `pending:`, `closed:` or `held:` \(the page has no button while the item has a `hold`, so the click came after they lifted it\) with the answer's own `unit`, take `option` as their explicit chat approval/);
  assert.match(walk, /^- \*\*Its to-do had closed\.\*\* [^\n]*`closed`[^\n]*answered the same row again[^\n]*lists it once[^\n]*tell the developer which of the two you followed[^\n]*never take it as the approval of anything else/m);
  const code = read("references", "code-review.md");
  assert.match(code, /\*\*The number of the change\.\*\* Each time `start` prints `\(unit <n>\)`, here or below, write `unit: <n>` into the `CODE-<item-id>` decision before you show the change/);
  // After `changed:` the answer is about a change that is gone: it is marked, and the change there is now is shown.
  assert.match(code, /when it prints `approved:`, `pending:`, or `closed:`, run `node <hub>\/sync\.cjs --feedback` first: an answer to this decision whose `unit` is the one `read` printed is about this same change[^\n]*run no `start`[^\n]*After `changed:` run it too: an answer with that `unit` is about a change that is gone, so tell the developer, mark it [^\n]*, and run `start`\. Otherwise run `start` again/);
  assert.match(read("references", "claude-app.md"), /^\| Exit 0 with `Walkthrough feedback: run sync\.cjs --feedback` or `Page answers: run sync\.cjs --feedback` \| Run it, handle what it lists [^\n]*then start the wait again\. \|$/m);
  // The step that asks for the merge says to note it, since a click counts as the answer to that message.
  assert.match(read("references", "merging.md"), /In the `state\.js` edit that goes with this message, set the item's `mergeAsked` to its `head`, and `ext` to what the merge sets off/);
  assert.match(walk, /it never depends on your notes\. An item with a `hold`(?: has no button, and neither has|, and) one whose PR GitHub reports as closed, conflicting, or failing(?:\.|, has no button that approves\.) A click counts when `mergeAsked` is the `head` it names/);
  const round = read("templates", "walkthrough.html");
  for (const k of [' merge:"', ' late:"', ' held:"', ' moved:"', 'confirmMerge:"', 'mergeSent:"']) assert.strictEqual(round.split(k).length - 1, 2, `${k} in ko and en`);
  assert.match(round, /\["very-low","low","medium"\]\.includes\(inbox\.level\)/);
  assert.match(read("SKILL.md"), /Do not use AskUserQuestion for them: its open menu holds your turn/);
});

test("the walkthrough page offers the merge only while it still waits for the developer", () => {
  const cond = read("templates", "walkthrough.html").match(/const canMerge = ([\s\S]*?);\n/)[1];
  const can = (o = {}, level = "low") => new Function("i", "answers", "inbox", "id", `return ${cond}`.replace("onBase(i)", 'i.base === "main"'))(
    { status: "ready", base: "main", walkthrough: "N1-w1", walkApproved: "N1-w1", head: "d4e5f6a", mergeAsked: "d4e5f6a", reviewedDiff: "a".repeat(40), ...o }, [], { level }, "N1-w1");
  assert.strictEqual(can(), true);
  assert.strictEqual(can({ mergeApproved: "a".repeat(40) }), false, "approved: the hub is merging");
  assert.strictEqual(can({ mergeApproved: "b".repeat(40) }), true, "approved before the lines changed");
  // Whether the button is there never hangs on the hub's own note, nor on code that changed after the approved round.
  for (const mergeAsked of [undefined, "0000000"]) assert.strictEqual(can({ mergeAsked }), true);
  assert.strictEqual(can({ walkApproved: "N1-w0" }), true, "a later round than the approved one");
  assert.strictEqual(can({ walkthrough: "N1-w2" }), false, "this page shows an earlier round");
  for (const status of ["walk", "pr", "merged"]) assert.strictEqual(can({ status }), false, status);
  assert.strictEqual(can({ head: "" }), false, "nothing to name");
  assert.strictEqual(can({ hold: "until Friday" }), false, "on hold");
  for (const level of ["very-low", "medium"]) assert.strictEqual(can({}, level), true, level);
  assert.strictEqual(can({}, "high"), false);
  // Between the two approvals the page has nothing to press, so it says what comes next and where.
  const page = read("templates", "walkthrough.html"), next = page.match(/const between = ([\s\S]*?);\n/)[1];
  const between = (o, ready = false) => new Function("i", "inbox", "id", `return ${next}`.replace("onBase(i)", 'i.base === "main"'))({ base: "main", walkthrough: "N1-w1", walkApproved: "N1-w1", ...o }, { level: "low", ready }, "N1-w1");
  assert.deepStrictEqual(["walk", "active", "review", "pr", "ready", "merged"].map(status => between({ status })), [true, true, true, true, false, false]);
  assert.strictEqual(between({ status: "walk", walkApproved: undefined }, true), false);
  // What GitHub reports stops the button here as on the dashboard, with the reason in its place; the sync refuses the click for the same.
  const why = page.match(/ stop = ([\s\S]*?);\n/)[1], stop = pr => new Function("p", "t", `return ${why}`)(pr, { stopMerged: "m", stopClosed: "c", stopConflict: "d", stopCi: "f" });
  assert.deepStrictEqual([undefined, { state: "OPEN", merge: "CLEAN", ci: "pass" }, { state: "MERGED" }, { state: "CLOSED" }, { state: "OPEN", merge: "DIRTY" }, { state: "OPEN", ci: "fail" }].map(stop), ["", "", "m", "c", "d", "f"]);
  assert.match(page, /canMerge && !merging && !stop \? btn\("merge"\)/);
  assert.match(page, /a === "merge" && me\(\)\?\.ext \? '<p>'\+esc\(me\(\)\.ext\)/, "the confirmation says what the merge sets off");
  // The buttons are drawn again when the item or GitHub's word changes, not only when an answer comes in (a rerun that passed, a hold that was lifted).
  const drawn = page.match(/ drawn = (JSON\.stringify\([^\n]*\));\n/)[1], key = (item, pr) => new Function("next", "me", "pr", `return ${drawn}`)([], () => item, pr);
  const N1 = { id: "N1", head: "a" }, pass = { state: "OPEN", merge: "CLEAN", ci: "pass" };
  assert.strictEqual(new Set([key(N1, pass), key({ ...N1, hold: "until Friday" }, pass), key({ ...N1, head: "b" }, pass), key(N1, { ...pass, ci: "fail" }), key(N1)]).size, 5);
  assert.match(page, /if \(drawn !== lastDock\) \{ lastDock = drawn; answers = next; updateDock\(\); \}/);
  for (const k of [' between:"', ' mergeChanged:"', ' held:"', ' stopMerged:"', ' stopClosed:"', ' stopConflict:"', ' stopCi:"']) assert.strictEqual(page.split(k).length - 1, 2, `${k} in ko and en`);
});

// Each approval a level asks for has its button on the dashboard, whatever the hub forgot to write (2026-12-23).
test("at very-low the dashboard has a button for the plan, a commit, a walkthrough, and a merge", async t => {
  const plan = { id: "PLAN", status: "open", text: "Start?" }, code = { id: "CODE-N1", status: "open", text: "Commit it?", options: [], items: ["N1"], unit: 1 };
  const s = state({ decisions: [plan, code], top: { autonomy: "very-low", lang: "en", title: "T", owner: "D", baseSha: "a", summary: [], refs: [], ask: "", updatedAt: "2026-12-23 10:00" },
    items: [item("N1", { status: "active" }), item("N2", { status: "walk", walkthrough: "N2-w1", reviewedDiff: "a".repeat(40), reviewHead: "abc1234" }), item("N3", { status: "ready", pr: 7, head: "d4e5f6a", walkthrough: "N3-w2", walkApproved: "N3-w1", ext: "Merging deploys <prod>" }), item("N4", { status: "ready", pr: 8, head: "e5f6a7b", hold: "until <Friday>" }), item("N5", { status: "walk", pr: 9, walkthrough: "N5-w2", reviewedDiff: "b".repeat(40) })] });
  const planOf = vm.runInNewContext(`${read("templates", "dashboard.html").match(/^const planOf = [^\n]*$/m)[0]}; planOf`);
  const h = await hub(t, s);
  // The sync takes the approval of a decision that came without options, and only that word.
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N1", option: "Ship it", unit: 1 })).status, 409);
  assert.strictEqual((await h.post({ kind: "decision", ref: "CODE-N1", option: "Approve", unit: 1 })).status, 201);
  assert.strictEqual((await h.post({ kind: "decision", ref: "PLAN", option: "Approve", plan: planOf(s) })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.option, a.stale, a.level]), [["CODE-N1", "Approve", undefined, "very-low"], ["PLAN", "Approve", undefined, "very-low"]]);
  const page = read("templates", "dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], drawn = async (lang, sent = []) => {
    const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] }, at = new Date().toISOString();
    const ctx = { console, queueMicrotask, setInterval() {}, addEventListener() {}, matchMedia: () => ({ matches: true }), HUB_STATE: { ...s, lang } };
    ctx.window = ctx;
    ctx.document = { title: "", documentElement: { style: {} }, querySelector: () => null, addEventListener() {}, getElementById: () => app, createElement: () => ({ remove() {} }),
      head: { appendChild(el) { if (/state\.js/.test(el.src)) ctx.HUB_STATE = { ...s, lang }; else ctx.HUB_LIVE = { at, stateAt: at, workers: {}, prs: {}, answers: sent, walkReady: ["N2"], walk: { port: 4321, token: "a".repeat(32) } }; setImmediate(() => el.onload && el.onload()); } } };
    vm.createContext(ctx); vm.runInContext(page, ctx);
    await until("the page to draw its buttons", () => /data-ans=/.test(app.innerHTML));
    // N3 has a later round than the one approved: its ticket says so above the button, after what the merge sets off.
    assert.match(app.innerHTML, lang === "en" ? /<div class="how">Merging deploys &lt;prod&gt;<\/div><div class="how">The code changed after you approved the walkthrough: [^<]*<\/div><div class="opts">/ : /<div class="how">Merging deploys &lt;prod&gt;<\/div><div class="how">워크스루를 승인한 뒤에 코드가 바뀌었습니다\. [^<]*<\/div><div class="opts">/);
    // N4 is on hold: their words stand where its button was.
    assert.match(app.innerHTML, /<div class="how">[^<]*until &lt;Friday&gt;[^<]*<\/div>/);
    // N5's PR is open already, so its approval opens none.
    assert.match(app.innerHTML, lang === "en" ? /The PR is open already\./ : /PR은 이미 열려 있습니다\./);
    if (sent.length) return app.innerHTML.match(/<div class="sent" role="status">([^<]*)</)[1];
    return [...app.innerHTML.matchAll(/<button type="button" class="opt[^>]*data-ans="[^>]*>(?:<span>)?([^<]*)</g)].filter(m => !m[0].includes('class="opt unsure"')).map(m => m[1]); // the buttons that answer
  };
  // A button that says not yet stands beside an approval: tests/canary-todo-options.test.cjs.
  assert.deepStrictEqual((await drawn("en")).filter(w => !/^Do not .* yet$| hold$/.test(w)), ["Approve", "Approve", "Approve · open the PR", "Merge N3"]);
  assert.deepStrictEqual((await drawn("ko")).filter(w => !/^아직 .* 안 함$|보류/.test(w)), ["승인", "승인", "승인 · PR 열기", "N3 병합"]);
  // The answer that was sent reads as the button did.
  const sent = [{ kind: "decision", ref: "CODE-N1", option: "Approve", unit: 1, at: Date.now() }];
  assert.match(await drawn("ko", sent), /승인/); assert.match(await drawn("en", sent), /Approve/);
});

// A hub in Codex marked an ordinary product question chat: true, and its row had no button (2026-12-23).
test("statecheck.cjs names a to-do the page would show without its button", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-statecheck-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ready = item("N1", { status: "ready", phases: 7, pr: 41, head: "d4e5f6a", reviewPending: false, reviewedDiff: "a".repeat(40) });
  const warns = s => {
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ updatedAt: "2026-12-23 10:00", ...s })};\n`);
    return execFileSync(process.execPath, [path.join(HUB, "scripts", "statecheck.cjs"), dir, "--resume"], { encoding: "utf8" }).split("\n").filter(l => l.startsWith("warn:")).map(l => l.split(": ").slice(1, 3).join(": "));
  };
  const waits = ["N1: it waits for the merge approval, and mergeAsked is not its head"];
  for (const [base, baseBranch, says] of [["develop", "develop", waits], ["main", "develop", []], ["main", undefined, waits], ["develop", undefined, []], ["main", ["develop"], waits]])
    assert.deepStrictEqual(warns(state({ items: [{ ...ready, base }], top: { baseBranch } })), says, `base ${base}, baseBranch ${JSON.stringify(baseBranch)}`);
  const s = state({ items: [ready], decisions: [decision({ chat: true }), decision({ id: "K2", chat: "money" }), decision({ id: "K3", chat: true, status: "answered" })] });
  assert.deepStrictEqual(warns(s), ["N1: it waits for the merge approval, and mergeAsked is not its head", "K1: chat is true, which names no stop-list step (\"data\", \"money\", \"secrets\")"]);
  assert.deepStrictEqual(warns(state({ items: [{ ...ready, mergeAsked: "d4e5f6a" }] })), []);
  assert.deepStrictEqual(warns(state({ items: [{ ...ready, mergeApproved: ready.reviewedDiff }] })), [], "approved: no button is missing");
  assert.deepStrictEqual(warns(state({ items: [{ ...ready, hold: "until Friday" }] })), [], "on hold: nothing to ask");
  assert.deepStrictEqual(warns(state({ items: [ready], top: { autonomy: "high" } })), []);
  assert.deepStrictEqual(warns(state({ top: { lanes: [{ name: "Other", countsAsPr: false, items: [ready] }] } })), [], "another owner's item has no merge row");
  assert.deepStrictEqual(warns(state({ items: [{ ...ready, mergeAsked: "d4e5f6a" }], decisions: [decision({ options: [{ label: "Ten" }] }), decision({ id: "K2", options: "Yes", status: "answered" })] })), ["K1: one of its options is not a text"]);
  assert.deepStrictEqual(warns(state({ items: [{ ...ready, mergeAsked: "d4e5f6a" }], decisions: [decision({ options: [10, 20] }), decision({ id: "K2", options: "Yes" })] })), [], "a number and a single text get a button");
  assert.deepStrictEqual(warns(state({ items: [{ ...ready, mergeAsked: "d4e5f6a" }], decisions: [change(2), change(3, 1), change(4, undefined, { status: "answered" })] })), ["CODE-N2: it has no unit, so its row has no button"]);
  const walk = o => state({ items: [{ ...ready, mergeAsked: "d4e5f6a" }, item("N2", { status: "walk", phases: 4, walkthrough: "N2-w1", reviewedDiff: "a".repeat(40), reviewHead: "abc1234", ...o })] });
  assert.deepStrictEqual(warns(walk()), []);
  assert.deepStrictEqual(warns(walk({ reviewHead: undefined })), ["N2: it waits for the walkthrough approval without reviewHead"]);
});

test("a question about a line of a changed file keeps the line and its code, and one about a line the page does not show is refused", async t => {
  const h = await hub(t, state({ items: [item("N1", { status: "walk", walkthrough: "N1-w1", reviewedDiff: "aa" })] }));
  fs.mkdirSync(path.join(h.dir, "walkthroughs"));
  const put = (f, name, v) => fs.writeFileSync(path.join(h.dir, "walkthroughs", f), `window.${name} = ${JSON.stringify(v)};\n`);
  put("N1-w1.js", "HUB_WALK", { item: "N1", round: 1, head: "d4e5f6a", files: [{ path: "src/a.js" }], flow: [], review: [{ verdict: "PASS", head: "d4e5f6a" }] });
  const diff = head => put("N1-w1.diff.js", "HUB_DIFF", { head, files: [{ path: "src/a.js", lines: ["@@ -3,2 +3,3 @@", " three", "-gone", "+four", "+five", "\\ No newline at end of file"] }], code: [{ file: "src/a.js", from: 20, lines: ["twenty", "twenty-one"] }] });
  diff("d4e5f6a");
  const ask = o => h.walk({ action: "ask", round: "N1-w1", head: "d4e5f6a", diff: "aa", level: "low", text: "Why?", file: 0, ...o });
  for (const line of [3, 5, 21]) assert.strictEqual((await ask({ line, label: `src/a.js:${line}` })).status, 201, `line ${line}`);
  assert.strictEqual((await ask({ label: "src/a.js" })).status, 201, "the whole file");
  assert.deepStrictEqual(h.feedback().map(m => [m.file, m.line, m.code]), [["src/a.js", 3, "three"], ["src/a.js", 5, "five"], ["src/a.js", 21, "twenty-one"], ["src/a.js", 1, undefined]]);
  for (const line of [2, 6, 19, 22, 0, -1, "4", 4.5]) assert.strictEqual((await ask({ line })).status, 400, `line ${line}`);
  assert.strictEqual((await ask({ line: 4, label: "src/b.js:4" })).status, 409, "the list of files changed under the form");
  diff("fff9999");
  assert.strictEqual((await ask({ line: 4 })).status, 400, "the diff is another commit's");
});

// The whole way on a hub folder: a new one, and one that version 0.20.0 of Stable built and used, brought up to date by
// the copies a resume makes. Its walkthroughs have no guide, terms, or titles, and its state.js has none of the newer fields.
const V0_20_0 = "e2601fe31d080b851d9e936ddaf3ea46bdf91d3d"; // the commit of the tag, which a clone may lack
const shown = spec => {
  try { return execFileSync("git", ["show", spec], { cwd: ROOT, encoding: "utf8", stdio: "pipe", maxBuffer: 1 << 26 }); }
  catch { throw Error("this test reads the files of version 0.20.0 from the repo's history, and this clone does not hold them: run `git fetch --unshallow`"); }
};
const listed = (file, re) => [...read(...file).match(re)[1].matchAll(/`([^`]+)`/g)].map(m => m[1]);
const RESUME = listed(["SKILL.md"], /Otherwise copy ([^\n]*?) from `templates\/` again/), BUILD = listed(["references", "start.md"], /\*\*Build the folder\.\*\*[^\n]*?[Cc]opy ([^\n]*?) from (?:this skill's )?`templates\/`/);
const put = (dir, names) => { for (const f of names) fs.copyFileSync(path.join(HUB, "templates", f), path.join(dir, f)); };
const putOld = dir => { for (const f of shown(`${V0_20_0}:skills/hub/templates/`).split("\n").slice(2).filter(Boolean)) fs.writeFileSync(path.join(dir, f), shown(`${V0_20_0}:skills/hub/templates/${f}`)); };
const oldWalk = (item, spec) => ({ item, round: 1, title: `${item} title`, owner: "Alex", worker: "W", date: "2026-11-09", head: "d4e5f6a", base: "main", baseSha: "a1b2c3d", branch: "b", kind: "behaviour",
  purpose: { why: "Nights are loud.", after: "Nights are quiet.", spec: [{ id: "S1", text: spec }] }, map: { layers: ["app"], nodes: [{ id: "a", label: "rules", layer: "app", file: "rules.js", state: "new" }], links: [] },
  flow: [{ title: "Reads the hour", file: "rules.js", line: 1, code: "const h = hour();", note: "Local time." }], tests: [{ spec: "S1", test: "night at 23", file: "rules.test.js", line: 5, asserts: "true", red: "false !== true" }],
  verify: { command: "npm test", summary: "6 pass" }, files: [{ path: "rules.js", added: 10, removed: 0, role: "the rules" }], qa: [], review: [{ round: 1, verdict: "PASS", head: "d4e5f6a", findings: [] }] });
for (const [name, old] of [["a hub folder of version 0.20.0, resumed on this one", true], ["a new hub folder", false]]) test(`${name}: both pages draw, keep the approvals, and take an answer`, async t => {
  let before;
  const h = await hub(t, null, undefined, dir => {
    const at = path.join(dir, "state.js");
    if (old) putOld(dir); else put(dir, BUILD);
    // As a hub edits it: N1's merge was approved, and N2's walkthrough waits for the developer.
    before = fs.readFileSync(at, "utf8").replace('walkApproved: "N1-w1" }', 'walkApproved: "N1-w1", mergeApproved: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c" }')
      .replace('status: "active", phases: 2,', 'status: "walk", phases: 4, walkthrough: "N2-w1", reviewedDiff: "aa", reviewHead: "d4e5f6a",');
    fs.writeFileSync(at, before);
    fs.mkdirSync(path.join(dir, "walkthroughs"));
    for (const [id, spec] of [["N1", "The choice is stored."], ["N2", "Night is 22-06."]]) fs.writeFileSync(path.join(dir, "walkthroughs", `${id}-w1.js`), `window.HUB_WALK = ${JSON.stringify(oldWalk(id, spec))};\n`);
    if (old) put(dir, RESUME);
  });
  await until("the dashboard's button", () => h.live()?.walkReady?.length);
  const dash = await openPage(h, "dashboard.html"), card = id => dash.parts.app.innerHTML.split('<div class="node ').find(c => c.includes(`id="i-${id}"`));
  assert.match(card("N1"), /Hub goes on/, "the merge approval stands");
  assert.strictEqual(dash.row("N1"), "", "and is not asked for again");
  await dash.click("Q1");
  assert.match(dash.row("Q1"), /Sent to the hub: Off by default/);
  for (const [id, spec] of [["N1", "The choice is stored."], ["N2", "Night is 22-06."]]) {
    const page = await openPage(h, "walkthrough.html", `?w=${id}-w1`), html = page.parts.app.innerHTML;
    assert.strictEqual(html.match(/<section class="sec"/g).length, 6, id);
    assert.ok(html.includes(spec) && html.includes("Reads the hour") && !html.includes("cannot be read"), `${id}: ${html}`);
    assert.strictEqual(page.parts.reviewDock.innerHTML.includes('data-review="proceed"'), id === "N2", id);
    if (id === "N2") assert.strictEqual(await page.approve(), "");
  }
  assert.deepStrictEqual(h.feedback().map(a => [a.kind || a.action, a.ref || a.round, a.option]), [["proceed", "N2-w1", undefined], ["decision", "Q1", "Off by default"]]);
  assert.ok(fs.existsSync(path.join(h.dir, "highlight.min.js")), "what colours the code came with the pages");
  assert.strictEqual(fs.readFileSync(path.join(h.dir, "state.js"), "utf8"), before, "state.js is the hub's alone");
});

// Version 0.20.0 had no `chat`: it kept a stop-list hit as an open decision without it, or in `ask` or `needs` alone.
// The second case marks each as the resume's step says, when SKILL.md has that step before the copy of the new pages.
const [MARKS = ""] = read("SKILL.md").match(/\n   - Stop-list steps[^\n]*`chat`[^\n]*(?=\n   - No `v: 2`)/) || [];
for (const marked of [false, true]) test(`a stop-list step version 0.20.0 asked about, ${marked ? "marked on the resume: answered by the rule of this copy" : "not marked: the new page takes a click, or does not show it"}`, async t => {
  const HIT = "Run N1's migration? It drops the column quiet_hours for good.", PAY = "Buy the SMS plan for N4?", LOGIN = "Log in to the SMS console.", moved = marked && MARKS.includes("`needs`"), asks = `options: ["Run it", "Do not run it"], items:`;
  const h = await hub(t, null, undefined, dir => {
    const at = path.join(dir, "state.js"), secret = `{ id: "Q2", status: "open", text: "Run gh secret set NOTIFY_KEY? N2 signs with it.", ${asks} ["N2"]`;
    putOld(dir);
    fs.writeFileSync(at, fs.readFileSync(at, "utf8").replace('autonomy: "low"', 'autonomy: "high"').replace(/\n  ask: "[^"]*"/, () => `\n  ask: ${JSON.stringify(HIT)}`).replace("\n  needs: []", `\n  needs: ${JSON.stringify([!moved && PAY, (!moved || MARKS.includes("is no hit and stays")) && LOGIN].filter(Boolean).map(text => ({ text })))}`)
      .replace("\n  decisions: [", m => `${m} ${secret}${marked && MARKS ? `, chat: "secrets" }, { id: "Q3", status: "open", text: "${HIT}", ${asks} ["N1"], chat: "data"` : ""}${moved ? ` }, { id: "Q4", status: "open", text: "${PAY}", ${asks} ["N4"], chat: "money"` : ""} },`));
    put(dir, RESUME);
  });
  const page = await openPage(h, "dashboard.html"), click = ref => h.post({ kind: "decision", ref, option: ref === "Q1" ? "On by default" : "Run it", ...(HERE && marked && ref !== "Q1" ? { step: { Q2: "secrets", Q3: "data", Q4: "money" }[ref] } : {}) }).then(x => [x.status, x.body.why]);
  assert.match(page.row("Q1"), /data-opt="0"/, "an ordinary decision has its buttons");
  for (const [ref, status] of [[PAY, marked ? 409 : 201], [LOGIN, 201]]) assert.strictEqual((await h.post({ kind: "need", ref })).status, status, `Done on the needs row: ${ref}`);
  if (!marked) {
    assert.match(page.row("Q2"), /data-opt="0"/);
    assert.strictEqual((await click("Q2"))[0], 201);
    return assert.ok(!page.parts.app.innerHTML.includes("quiet_hours"), "the page draws ask only while no to-do stands");
  }
  for (const [ref, text] of [["Q2", "NOTIFY_KEY"], ["Q3", "quiet_hours"], ["Q4", "SMS plan"]]) {
    assert.ok(page.row(ref).includes(text), `${ref} is on the page`);
    if (HERE) { assert.match(page.row(ref), /cannot be taken back[^\n]*data-opt="0"/, ref); assert.strictEqual((await click(ref))[0], 201); continue; }
    assert.doesNotMatch(page.row(ref), /data-ans=/, `${ref} has no button`);
    assert.match(page.row(ref), /This one has no button\. Answer it in the hub chat\./);
    assert.deepStrictEqual(await click(ref), [409, "gone"]);
  }
  assert.strictEqual((await click("Q1"))[0], 201);
  assert.match(execFileSync(process.execPath, [path.join(HUB, "scripts", "statecheck.cjs"), h.dir, "--resume"], { encoding: "utf8" }), /^ok:(?![\s\S]*warn:)/);
});
