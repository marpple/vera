"use strict";
// level-switch, a part of Stable and of the preview: the autonomy level in the dashboard's header is a button, behind it stands who does what
// at each of the four levels, and the developer can ask the hub for another level there. The page only asks: the click is an
// answer of the kind "level" to the sync (POST /answer), and the hub changes the level as for the same words in the chat
// (SKILL.md, "Choosing and changing"). The sync's part runs here over a hub folder with a fake `orca`; the page's part runs
// the dashboard's own script in a stand-in window.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn, execFileSync } = require("node:child_process");
const { until, atEnd, unchannel, asPreview } = require("./helpers.cjs");
const { draw, DASHBOARDS } = require("./page.cjs");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const preview = (...p) => read("canary", "skills", "hub", ...p);

const state = (o = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", lang: "en", title: "T", owner: "D", updatedAt: "2026-12-24 10:00",
  lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item N1", status: "active", phases: 2, base: "main" }] }], workers: [], decisions: [], needs: [], log: [], ...o });

// A hub folder with the preview's sync.cjs in loop mode, and an `orca` and a `gh` that only record what they were asked.
async function hub(t, s) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canary-level-")));
  const dir = path.join(top, "hub"), bin = path.join(top, "bin"), calls = path.join(top, "orca-calls");
  fs.mkdirSync(dir);
  fs.mkdirSync(bin);
  for (const name of ["orca", "gh", "osascript"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${calls}"\necho '{}'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "sync.cjs"), preview("templates", "sync.cjs"));
  const write = next => fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(next)};\n`);
  write(s);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "60", VERA_UPDATE_CHECK: "0" };
  const live = () => {
    try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); }
    catch { return null; }
  };
  const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { env, stdio: "ignore" });
  const gone = () => kid.exitCode !== null || kid.signalCode !== null;
  atEnd(t, async () => { if (!gone()) kid.kill("SIGKILL"); await until("the sync to exit", gone); fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  await until("live.js to offer answers", () => Array.isArray(live()?.answers) && live().walk);
  const post = (body, o = {}) => new Promise((resolve, reject) => {
    const { port, token } = live().walk;
    const req = http.request({ host: "127.0.0.1", port, path: "/answer", method: "POST", headers: o.headers || {} }, res => {
      let text = "";
      res.on("data", d => { text += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {} }));
    });
    req.on("error", reject);
    req.end(JSON.stringify({ ...(o.token === false ? {} : { token }), ...body }));
  });
  const run = (...args) => execFileSync(process.execPath, [path.join(dir, "sync.cjs"), ...args], { encoding: "utf8", env });
  const levels = () => live().answers.filter(a => a.kind === "level").map(a => a.ref);
  return { dir, live, post, run, write, levels, feedback: () => JSON.parse(run("--feedback")), calls: () => { try { return fs.readFileSync(calls, "utf8"); } catch { return ""; } } };
}

test("a level asked for in the header is saved once, reaches the hub, and is open until state.js holds it", async t => {
  const h = await hub(t, state());
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).status, 201);
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).body, { why: "sent" }, "one answer until the hub handled it");
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "very-low", from: "low" })).body, { why: "sent" }, "and one level asked for at a time");
  const list = h.feedback();
  assert.deepStrictEqual(list.map(a => [a.action, a.kind, a.ref, a.from, a.level, a.stale]), [["answer", "level", "medium", "low", "low", undefined]]);
  await until("the answer in live.js", () => h.levels().includes("medium"));
  await until("the hub to be told", () => /orchestration send --to run:run_1 --type question --subject \S+ page answer /.test(h.calls()));
  assert.match(fs.readFileSync(path.join(h.dir, "state.js"), "utf8"), /"autonomy":"low"/);
  // The hub changes the level: the edit of state.js closes the answer, and the next level can be asked for.
  h.write(state({ autonomy: "medium" }));
  await until("live.js without the answer", () => !h.levels().length);
  assert.deepStrictEqual(h.feedback(), [], "an answer the hub read is not listed again once its level holds");
  assert.strictEqual((await h.post({ kind: "level", ref: "low", from: "medium" })).status, 201);
  // The hub will not change it: it marks the answer, and the header is free again.
  assert.match(h.run("--answered", h.feedback()[0].id), /^answered /);
  assert.deepStrictEqual(h.feedback(), []);
  assert.strictEqual((await h.post({ kind: "level", ref: "low", from: "medium" })).status, 201);
});

test("a level answer is refused for a level that is none, for the one that holds, from a page that showed another, and without the token", async t => {
  const h = await hub(t, state({ autonomy: "medium" }));
  for (const ref of ["max", "Low", "", "high; rm -rf ."]) assert.ok([400, 409].includes((await h.post({ kind: "level", ref, from: "medium" })).status), `not for ${JSON.stringify(ref)}`);
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "medium", from: "medium" })).body, { why: "gone" }, "the level that holds");
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "low", from: "low" })).body, { why: "changed" }, "the page showed another level than state.js holds");
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "low" })).body, { why: "changed" }, "or none");
  assert.strictEqual((await h.post({ kind: "level", ref: "low", from: "medium" }, { token: false })).status, 403);
  assert.strictEqual((await h.post({ kind: "level", ref: "low", from: "medium" }, { headers: { origin: "https://example.com" } })).status, 403, "another site");
  assert.deepStrictEqual(h.feedback(), [], "none of them was saved");
  // An absent or unknown level in state.js is low, as everywhere else.
  h.write(state({ autonomy: undefined }));
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).status, 201);
});

test("high is taken only from the page's second step", async t => {
  const h = await hub(t, state({ autonomy: "medium" }));
  for (const confirm of [undefined, false, "true", 1]) assert.deepStrictEqual(await h.post({ kind: "level", ref: "high", from: "medium", confirm }), { status: 400, body: { why: "old" } }, `confirm: ${confirm}`);
  assert.deepStrictEqual(h.feedback(), []);
  assert.strictEqual((await h.post({ kind: "level", ref: "high", from: "medium", confirm: true })).status, 201);
  assert.deepStrictEqual(h.feedback().map(a => [a.kind, a.ref, a.from]), [["level", "high", "medium"]]);
});

test("a level that changed in the chat after the click makes the answer stale, and a new one replaces it", async t => {
  const h = await hub(t, state());
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).status, 201);
  h.write(state({ autonomy: "high" }));
  await until("live.js without the stale answer", () => !h.levels().length);
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.stale]), [["medium", "the level changed after they asked"]], "the hub is told, and does not act on it");
  assert.strictEqual((await h.post({ kind: "level", ref: "low", from: "high" })).status, 201, "a stale one does not hold the header");
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.from, a.stale]), [["low", "high", undefined]]);
});

test("a request is taken back until the hub read it, and the hub hears of it no more", async t => {
  const h = await hub(t, state());
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "medium", from: "low", cancel: true })).body, { why: "gone" }, "none is out");
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).status, 201);
  assert.deepStrictEqual((await h.post({ kind: "level", ref: "high", from: "low", cancel: true })).body, { why: "gone" }, "not the one that is out");
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low", cancel: true }, { token: false })).status, 403);
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low", cancel: true })).status, 200);
  assert.deepStrictEqual(h.feedback(), [], "the hub is not told what they took back");
  await until("live.js without it", () => !h.levels().length);
  assert.match(fs.readFileSync(path.join(h.dir, "state.js"), "utf8"), /"autonomy":"low"/);
  // Once the hub read it, the chat is the place.
  assert.strictEqual((await h.post({ kind: "level", ref: "high", from: "low", confirm: true })).status, 201, "the header is free for another level");
  assert.deepStrictEqual(h.feedback().map(a => a.ref), ["high"]);
  assert.deepStrictEqual(await h.post({ kind: "level", ref: "high", from: "low", cancel: true }), { status: 409, body: { why: "read" } });
  assert.deepStrictEqual(h.feedback().map(a => a.ref), ["high"], "and it stays the hub's to handle");
});

test("a level answer the chat overtook stays stale when the level comes back to the one the page showed", async t => {
  const h = await hub(t, state());
  assert.strictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).status, 201);
  await until("the answer in live.js", () => h.levels().includes("medium"));
  h.write(state({ autonomy: "high" }));
  await until("live.js without the stale answer", () => !h.levels().length);
  h.write(state());
  await new Promise(r => setTimeout(r, 400));
  assert.deepStrictEqual(h.levels(), [], "it is not out again");
  assert.deepStrictEqual(h.feedback().map(a => [a.ref, a.stale]), [["medium", "the level changed after they asked"]]);
});

test("a closed hub takes no level", async t => {
  const h = await hub(t, state());
  h.write(state({ closed: true }));
  assert.notStrictEqual((await h.post({ kind: "level", ref: "medium", from: "low" })).status, 201);
  assert.deepStrictEqual(h.feedback(), []);
});

// The dashboard's own script in a stand-in window, with a sync that is only a list of what the page posted.
async function page(s, live, o = {}) {
  const on = {}, ticks = [], posts = [], files = { "state.js": ["HUB_STATE", s], "live.js": ["HUB_LIVE", live] };
  const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
  let html = "", draws = 0;
  const LV_AT = /<span class="lv" id="lv">[\s\S]*?(?=<\/span><\/div>)/, PLAIN = /<span title="[^"]*"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 18a9 9 0 1 1 16 0"\/><path d="M12 14l4-5"\/><\/svg>[^<]*<b>[^<]*<\/b><\/span>/;
  const el = at => { const m = html.match(at); return m ? { set outerHTML(v) { html = html.replace(m[0], () => v); }, contains: () => false, querySelector: () => null } : null; };
  const app = { get innerHTML() { return html; }, set innerHTML(v) { html = v; draws++; }, querySelectorAll: () => [],
    querySelector: q => q === "#lv" ? el(LV_AT) : q.startsWith(".ticket .facts path") && el(PLAIN) ? { closest: () => el(PLAIN) } : null };
  const ctx = { console, performance, setTimeout, clearTimeout, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "" }, location: { search: "", hash: "" }, addEventListener() {},
    setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true }),
    fetch: async (url, init) => {
      posts.push({ url, method: init.method, body: JSON.parse(init.body) });
      if (o.answer === "offline") throw new Error("offline");
      const r = o.answer ? o.answer(posts.length) : { status: 201 };
      return { status: r.status, json: async () => r.body || {} };
    } };
  const document = { title: "", activeElement: null, documentElement: { style: {}, clientWidth: o.width || 1200 }, querySelector: () => null, createElement: () => ({ remove() {} }),
    getElementById: id => id === "app" ? app : null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
    head: { appendChild(el) {
      const [global, v] = files[el.src.split("?")[0]] || [];
      queueMicrotask(() => { if (v === undefined || v === null) return el.onerror(); ctx[global] = structuredClone(v); el.onload(); });
    } } };
  Object.assign(ctx, { window: ctx, document });
  vm.createContext(ctx);
  vm.runInContext(preview("templates", "dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  await settle();
  const fire = (type, e) => { for (const fn of on[type] || []) fn({ type, preventDefault() {}, ...e }); return settle(); };
  const inside = dataset => ({ closest: q => q === "#lv" ? {} : q === "[data-lv], [data-lv-sel]" && dataset ? { dataset } : null });
  const lv = () => (html.match(LV_AT) || [""])[0];
  return { app, posts, lv, settle, fit: pop => ctx.lvFit(pop), draws: () => draws, rest: () => html.replace(LV_AT, ""),
    button: () => (lv().match(/<button type="button" class="lv-b"[^>]*>.*?<\/button>/) || [""])[0],
    over: () => fire("mouseover", { target: inside() }),
    away: () => fire("mouseover", { target: { closest: () => null } }),
    press: lvName => fire("click", { target: inside({ lv: lvName }) }),
    choose: level => fire("click", { target: inside({ lvSel: level }) }),
    elsewhere: () => fire("click", { target: { closest: () => null } }),
    key: key => fire("keydown", { key, target: { closest: () => null, matches: () => false } }),
    cycle: (nextLive, nextState) => { if (nextLive !== undefined) files["live.js"][1] = nextLive; if (nextState) files["state.js"][1] = nextState; for (const fn of ticks) fn(); return settle(); } };
}
const now = () => new Date().toISOString();
const liveWith = (o = {}) => ({ at: now(), stateAt: now(), workers: {}, prs: {}, walk: { port: 4567, token: "a".repeat(32) }, answers: [], ...o });
const GAUGE = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 14l4-5"/></svg>';
const heads = html => [...html.matchAll(/<(button|span) (?:type="button" )?class="lv-h([^"]*)" style="grid-row:1;grid-column:(\d)"(?: data-lv-sel="([^"]*)" aria-pressed="(true|false)")?>([^<]*)<i>([^<]*)<\/i>/g)].map(m => [m[1], m[2].trim(), m[4] || "", m[6], m[7]]);
const bars = html => [...html.matchAll(/<span class="lv-k" style="grid-row:\d+;grid-column:1">([^<]*)<\/span><span class="lv-bar me( full)?" style="grid-row:\d+;grid-column:2 \/ span (\d)" role="img" aria-label="([^"]*)">.*?<\/span>(?:<span class="lv-bar hub" style="grid-row:\d+;grid-column:(\d) \/ span (\d)" role="img" aria-label="([^"]*)">)?/g)]
  .map(m => [m[1], Number(m[3]), m[6] ? Number(m[6]) : 0]);

test("the header names the level on a button, and a press on it opens who does what at each level, in both locales", async () => {
  const p = await page(state(), liveWith());
  assert.strictEqual(p.button(), `<button type="button" class="lv-b" data-lv="open" aria-expanded="false" aria-controls="lv-pop" title="AUTONOMY LEVEL">${GAUGE}Autonomy <b>low</b><i class="lv-car" aria-hidden="true">▾</i></button>`);
  assert.doesNotMatch(p.lv(), /lv-pop" id=/, "closed until asked for");
  await p.over();
  assert.doesNotMatch(p.lv(), /lv-pop" id=/, "the pointer over the button opens nothing");
  await p.press("open");
  assert.match(p.button(), /aria-expanded="true" aria-controls="lv-pop">/);
  assert.match(p.lv(), /<span class="lv-pop" id="lv-pop" role="group" aria-label="AUTONOMY LEVEL"><h4><span>AUTONOMY LEVEL<\/span><span>now <b>low<\/b><\/span><\/h4>/);
  assert.deepStrictEqual(heads(p.lv()), [["button", "", "very-low", "very low", ""], ["span", "c-cur", "", "low", "now"], ["button", "", "medium", "medium", ""], ["button", "", "high", "high", ""]], "the level that holds is no button");
  // Each row: how many levels ask the developer, from the lowest, and how many leave it to the agent. The last row is the stop list.
  assert.deepStrictEqual(bars(p.lv()), [["Commits", 1, 3], ["PR plan", 2, 2], ["Opening a PR", 2, 2], ["Feature decisions", 3, 1], ["Merging a PR", 3, 1], ["Deploy steps", 3, 1], ["Steps nobody can undo", 4, 0]]);
  assert.match(p.lv(), /aria-label="You: very low, low">.*?aria-label="Agent: medium, high">/, "a bar says in words which levels it covers");
  assert.match(p.lv(), /<span class="lv-k lv-pm"[^>]*>Worker permission prompts<\/span><span class="lv-pm"[^>]*>rm only<\/span><span class="lv-pm"[^>]*>rm only<\/span><span class="lv-pm"[^>]*>some allowed<\/span><span class="lv-pm"[^>]*>all allowed<\/span>/);
  assert.match(p.lv(), /<span class="lv-sum">Press a level's name to choose it\.<\/span><button type="button" class="lv-btn lv-go" data-lv="apply" disabled>Ask for the change<\/button>/);
  assert.deepStrictEqual(p.posts, [], "looking asks for nothing");
  // None of it draws the page again: a draw inside a press would replace the to-do button that press was on.
  const drawn = p.draws(), rest = p.rest();
  assert.match(rest, /class="ticket/);
  // The pointer that leaves closes nothing: a press or Escape does.
  await p.away();
  await new Promise(r => setTimeout(r, 450));
  assert.match(p.lv(), /id="lv-pop"/, "it stays when the pointer leaves");
  await p.key("Escape");
  assert.doesNotMatch(p.lv(), /id="lv-pop"/, "Escape closes it");
  await p.over();
  assert.doesNotMatch(p.lv(), /id="lv-pop"/, "and the pointer on the button does not open it again");
  await p.press("open");
  await p.elsewhere();
  assert.doesNotMatch(p.lv(), /id="lv-pop"/, "and so does a press elsewhere");
  await p.press("open");
  await p.press("open");
  assert.doesNotMatch(p.lv(), /id="lv-pop"/, "a second press on the button closes it");
  await p.press("open");
  assert.match(p.lv(), /id="lv-pop"/, "and a third opens it again");
  await p.choose("medium");
  await p.elsewhere();
  assert.deepStrictEqual([p.draws(), p.rest()], [drawn, rest], "the page around the button stayed as it was drawn");
  const ko = await page(state({ lang: "ko", autonomy: "very-low" }), liveWith());
  await ko.press("open");
  assert.match(ko.button(), /자율 <b>매우 낮음<\/b>/);
  assert.deepStrictEqual(heads(ko.lv()).map(h => [h[0], h[3], h[4]]), [["span", "매우 낮음", "현재"], ["button", "낮음", ""], ["button", "중간", ""], ["button", "높음", ""]]);
  assert.deepStrictEqual(bars(ko.lv()).map(r => r[0]), ["커밋", "PR 계획", "PR 열기", "기능 결정", "PR 병합", "배포 단계", "되돌릴 수 없는 작업"]);
  assert.match(ko.lv(), /aria-label="나: 매우 낮음">/);
});

// The words the start page will use for who does what, in the order of the window's rows, and the words the window had before.
const WORDS = {
  ko: { rows: ["커밋", "PR 계획", "PR 열기", "기능 결정", "PR 병합", "배포 단계", "되돌릴 수 없는 작업"], me: "나", agent: "에이전트", head: "자율 수준", old: /커밋 승인|작업 계획|제품 결정|워크스루|나에게 묻기|허브가 (?:진행|스스로)|단계/,
    medium: "에이전트로 넘어가는 일: <b>PR 계획, PR 열기</b> · 워커 권한 <b>일부 허용</b>", high: "에이전트로 넘어가는 일: <b>PR 계획, PR 열기, 기능 결정, PR 병합, 배포 단계</b> · 워커 권한 <b>전부 허용</b>", "very-low": "나에게 돌아오는 일: <b>커밋</b>" },
  en: { rows: ["Commits", "PR plan", "Opening a PR", "Feature decisions", "Merging a PR", "Deploy steps", "Steps nobody can undo"], me: "You", agent: "Agent", head: "AUTONOMY LEVEL", old: /commit approval|work plan|product (?:decision|question)|walkthrough|asks you|hub (?:goes on|merges|answers|decides)/i,
    medium: "Goes to the agent: <b>PR plan, Opening a PR</b> · worker prompts <b>some allowed</b>", high: "Goes to the agent: <b>PR plan, Opening a PR, Feature decisions, Merging a PR, Deploy steps</b> · worker prompts <b>all allowed</b>", "very-low": "Comes back to you: <b>Commits</b>" } };
for (const file of DASHBOARDS) for (const [lang, w] of Object.entries(WORDS)) {
  // The stand-in of page.cjs has no elements, so the window is read from the script that fills it, after real presses.
  const open = async autonomy => {
    const p = await draw(file, { state: { lang, autonomy } }), hit = dataset => p.press({ "#lv": {}, "[data-lv], [data-lv-sel]": { dataset } });
    const shut = p.run("levelHtml()");
    hit({ lv: "open" });
    return { shut, html: () => p.run("levelHtml()"), choose: lvSel => hit({ lvSel }), apply: () => hit({ lv: "apply" }) };
  };
  const at = `${file}, ${lang}`;
  test(`the window names the rows and who does them in the words of the start page (${at})`, async () => {
    const html = (await open("low")).html();
    assert.deepStrictEqual(bars(html).map(r => r[0]), w.rows);
    assert.deepStrictEqual([...html.matchAll(/<span class="(me|hub)">(?:<em>.*?<\/em>)?([^<]+)/g)].map(m => [m[1], m[2]]), [["me", w.me], ["hub", w.agent]], "the legend");
    assert.deepStrictEqual([...new Set([...html.matchAll(/role="img" aria-label="([^:"]*): /g)].map(m => m[1]))], [w.me, w.agent], "and what a bar says");
    assert.ok(html.includes(`<h4><span>${w.head}</span>`), "the name of the level itself");
  });
  test(`a press on another level says in those words what would change (${at})`, async () => {
    for (const level of ["medium", "high", "very-low"]) {
      const p = await open("low");
      p.choose(level);
      assert.strictEqual(p.html().match(/<span class="lv-sum">(.*?)<\/span>/)[1], w[level], level);
    }
  });
  test(`no old word is left in the window or on its button (${at})`, async () => {
    const bare = html => html.replaceAll(w.rows[5], ""); // the deploy steps keep their name
    for (const autonomy of ["very-low", "low", "medium", "high"]) {
      const p = await open(autonomy);
      assert.doesNotMatch(bare(p.shut), w.old, `the button at ${autonomy}`);
      assert.doesNotMatch(bare(p.html()), w.old, `the window at ${autonomy}`);
      if (autonomy === "high") continue;
      p.choose("high");
      p.apply();
      assert.match(p.html(), /lv-confirm/);
      assert.doesNotMatch(bare(p.html()), w.old, `what high allows, from ${autonomy}`);
    }
    const off = await draw(file, { state: { lang }, live: null });
    off.press({ "#lv": {}, "[data-lv], [data-lv-sel]": { dataset: { lv: "open" } } });
    assert.match(off.run("levelHtml()"), /lv-foot/);
    assert.doesNotMatch(bare(off.run("levelHtml()")), w.old, "without a sync");
    assert.doesNotMatch(bare(off.run("[T.lvChanged, ...Object.values(T.level)].join()")), w.old, "and when the level changed meanwhile");
  });
}

test("the table stands inside a window that is narrower than the place under the button", async () => {
  // A table that is 420 wide, 300 from the left when it stands under the button: its left edge moves by what would be outside.
  const pop = base => ({ style: { left: "" }, getBoundingClientRect() { const left = base + (this.style.left ? parseFloat(this.style.left) + 7 : 0); return { left, right: left + 420 }; } });
  const at = async width => { const p = await page(state(), liveWith(), { width }), el = pop(300); p.fit(el); return [el.style.left, el.getBoundingClientRect().left]; };
  assert.deepStrictEqual(await at(1200), ["", 300], "wide: under the button");
  assert.deepStrictEqual(await at(580), ["-159px", 148], "narrow: its right edge 12 from the window's");
  assert.deepStrictEqual(await at(440), ["-295px", 12], "narrower than the table: its left edge 12 from the window's, never outside");
  assert.match(preview("templates", "dashboard.html"), /addEventListener\("resize", \(\) => lvFit\(\)\);/, "and again when the window changes while the table is open");
});

test("choosing a level says what would change, and only the button asks the hub, once", async () => {
  const p = await page(state(), liveWith());
  await p.press("open");
  await p.choose("medium");
  assert.deepStrictEqual(heads(p.lv()).map(h => [h[1], h[3]]), [["", "very low"], ["c-cur", "low"], ["c-sel", "medium"], ["", "high"]]);
  assert.match(p.lv(), /<span class="lv-band c-cur" style="grid-column:3"><\/span><span class="lv-band c-sel" style="grid-column:4"><\/span>/);
  assert.match(p.lv(), /<span class="lv-sum">Goes to the agent: <b>PR plan, Opening a PR<\/b> · worker prompts <b>some allowed<\/b><\/span><button type="button" class="lv-btn lv-go" data-lv="apply">Ask for medium<\/button>/);
  assert.deepStrictEqual(p.posts, [], "choosing asks for nothing");
  await p.away();
  await new Promise(r => setTimeout(r, 450));
  assert.match(p.lv(), /Ask for medium/, "the table and the choice stay when the pointer leaves");
  await p.choose("very-low");
  assert.match(p.lv(), /<span class="lv-sum">Comes back to you: <b>Commits<\/b><\/span>/, "a lower level: what comes back to the developer");
  await p.choose("very-low");
  assert.match(p.lv(), /Press a level's name to choose it\./, "a second press takes the choice back");
  await p.choose("medium");
  await p.press("apply");
  assert.deepStrictEqual(p.posts, [{ url: "http://127.0.0.1:4567/answer", method: "POST", body: { token: "a".repeat(32), kind: "level", ref: "medium", from: "low" } }]);
  assert.strictEqual(p.button(), `<button type="button" class="lv-b" data-lv="open" aria-expanded="true" aria-controls="lv-pop">${GAUGE}Autonomy <b>low</b><i class="lv-arr" aria-hidden="true">→</i><b class="lv-to">medium</b><i class="lv-dot" title="asked"></i></button>`, "the header names both until the hub changed it");
  assert.match(p.lv(), /<span class="lv-note"><i><\/i><span>Asked the hub for <b>medium<\/b>\. This changes once the hub has taken it, and running workers follow as the hub rewrites their rules and permissions\.<\/span><button type="button" class="lv-btn" data-lv="undo">Take it back<\/button><\/span>/);
  assert.deepStrictEqual(heads(p.lv()).map(h => [h[0], h[1], h[4]]), [["span", "", ""], ["span", "c-cur", "now"], ["span", "c-sel", "asked"], ["span", "", ""]], "nothing more to choose while one is asked for");
  assert.doesNotMatch(p.lv(), /data-lv="apply"/);
  await p.press("apply");
  await p.choose("high");
  assert.strictEqual(p.posts.length, 1, "no second request");
  // The sync lists it, then the hub sets the level: the header names the new one, and the table offers the others again.
  await p.cycle(liveWith({ answers: [{ id: "x", at: 1, kind: "level", ref: "medium" }] }));
  assert.match(p.button(), /<b class="lv-to">medium<\/b>/);
  await p.cycle(liveWith(), state({ autonomy: "medium" }));
  assert.match(p.button(), /Autonomy <b>medium<\/b><i class="lv-car"/);
  assert.deepStrictEqual(heads(p.lv()).map(h => [h[0], h[1], h[4]]), [["button", "", ""], ["button", "", ""], ["span", "c-cur", "now"], ["button", "", ""]]);
});

test("high takes a second press, after what it allows", async () => {
  const p = await page(state({ autonomy: "medium" }), liveWith());
  await p.press("open");
  await p.press("send");
  assert.deepStrictEqual(p.posts, [], "no request for high before it was chosen and shown");
  await p.choose("high");
  assert.match(p.lv(), /Goes to the agent: <b>Feature decisions, Merging a PR, Deploy steps<\/b> · worker prompts <b>all allowed<\/b><\/span><button type="button" class="lv-btn lv-go" data-lv="apply">Ask for high<\/button>/);
  await p.press("apply");
  assert.deepStrictEqual(p.posts, [], "the first press only shows what high allows");
  assert.match(p.lv(), /<span class="lv-confirm"><strong>Raise the level to high\?<\/strong><span class="lv-two"><button type="button" class="lv-btn" data-lv="cancel">Cancel<\/button><button type="button" class="lv-btn warn" data-lv="send">Change to high<\/button><\/span><ul><li>Claude workers run commands and edits without asking; a merge, a push to main and a plain force push are refused, and a Codex worker follows its own approval settings\.<\/li><li>The agent merges each PR whose verification, review, and preflight pass\.<\/li><li>The agent makes feature decisions by its own recommendation and records them\.<\/li><li>It still stops before deleting data, spending money, and changing secrets or permissions\.<\/li><\/ul><span class="lv-more">The hub tells you all of it in the chat as it confirms the change\.<\/span><\/span>/);
  await p.press("send");
  assert.deepStrictEqual(p.posts, [], "a press right after the first, as the second half of a double press, asks for nothing");
  await p.press("cancel");
  assert.match(p.lv(), /data-lv="apply">Ask for high</, "Cancel goes back to the table, with the choice");
  assert.deepStrictEqual(p.posts, []);
  await p.press("apply");
  await new Promise(r => setTimeout(r, 900));
  await p.press("send");
  assert.deepStrictEqual(p.posts.map(x => x.body), [{ token: "a".repeat(32), kind: "level", ref: "high", from: "medium", confirm: true }]);
  assert.match(p.button(), /<b>medium<\/b><i class="lv-arr" aria-hidden="true">→<\/i><b class="lv-to">high<\/b>/);
  // The chat set high while the second step stood open: there is nothing left to confirm.
  const late = await page(state({ autonomy: "medium" }), liveWith());
  await late.press("open");
  await late.choose("high");
  await late.press("apply");
  await late.cycle(liveWith(), state({ autonomy: "high" }));
  assert.doesNotMatch(late.lv(), /lv-confirm/);
  assert.match(late.lv(), /now <b>high<\/b>/);
  const ko = await page(state({ lang: "ko" }), liveWith());
  await ko.press("open");
  await ko.choose("high");
  await ko.press("apply");
  assert.match(ko.lv(), /<strong>높음으로 올릴까요\?<\/strong><span class="lv-two"><button type="button" class="lv-btn" data-lv="cancel">취소<\/button><button type="button" class="lv-btn warn" data-lv="send">높음으로 변경<\/button><\/span><ul><li>Claude 워커는 명령과 편집을 묻지 않고 실행합니다\. 병합, main 푸시, 강제 푸시는 거부되고, Codex 워커는 자신의 승인 설정을 따릅니다\.<\/li>/);
});

test("a request that is out can be taken back in the header until the hub read it", async () => {
  const p = await page(state(), liveWith(), { answer: n => n === 1 ? { status: 201 } : { status: 200 } });
  await p.press("open");
  await p.choose("medium");
  await p.press("apply");
  await p.press("undo");
  assert.deepStrictEqual(p.posts[1].body, { token: "a".repeat(32), kind: "level", ref: "medium", from: "low", cancel: true });
  assert.match(p.button(), /Autonomy <b>low<\/b><i class="lv-car"/, "the header names one level again");
  // live.js may name the answer for one more read: the page does not show it as out again.
  await p.cycle(liveWith({ answers: [{ id: "x", at: 1, kind: "level", ref: "medium" }] }));
  assert.match(p.button(), /Autonomy <b>low<\/b><i class="lv-car"/);
  assert.deepStrictEqual(heads(p.lv()).map(h => h[0]), ["button", "span", "button", "button"], "and another level can be chosen");
  const read = await page(state(), liveWith({ answers: [{ id: "x", at: 1, kind: "level", ref: "medium" }] }), { answer: () => ({ status: 409, body: { why: "read" } }) });
  await read.press("open");
  await read.press("undo");
  assert.match(read.lv(), /<span class="lv-fail" role="alert">The hub has read this request already\. Say so in the hub chat\.<\/span>/);
  assert.match(read.button(), /<b class="lv-to">medium<\/b>/, "it is still out");
  const closed = await page(state({ autonomy: "none of them" }), liveWith(), { answer: "offline" });
  assert.match(closed.button(), /Autonomy <b>low<\/b>/, "a level state.js does not know is low, as for the sync");
  await closed.choose("medium");
  await closed.press("apply");
  assert.match(closed.lv(), /id="lv-pop"[\s\S]*<span class="lv-fail" role="alert">/, "a request that failed while the table was shut opens it, so that it is seen");
});

test("a level asked for in another tab shows here, late when the hub could not be told, and without a sync the table only shows", async () => {
  const other = await page(state({ lang: "ko" }), liveWith({ answers: [{ id: "x", at: 1, kind: "level", ref: "high", late: true }] }));
  assert.match(other.button(), /자율 <b>낮음<\/b><i class="lv-arr" aria-hidden="true">→<\/i><b class="lv-to">높음<\/b><i class="lv-dot" title="요청됨"><\/i>/);
  await other.press("open");
  assert.match(other.lv(), /<span class="lv-note"><i><\/i><span>저장했지만 허브에 아직 알리지 못했습니다\./);
  assert.doesNotMatch(other.lv(), /data-lv-sel=|data-lv="apply"/);
  for (const [name, s, live] of [["no sync", state(), undefined], ["a sync that takes no answers", state(), { ...liveWith(), answers: undefined }], ["a closed run", state({ closed: true }), liveWith()]]) {
    const p = await page(s, live);
    await p.press("open");
    assert.deepStrictEqual(heads(p.lv()).map(h => h[0]), ["span", "span", "span", "span"], name);
    assert.match(p.lv(), /<span class="lv-foot">While the live sync runs, the level changes here\. For now, say so in the hub chat\.<\/span>/, name);
    await p.choose("medium");
    await p.press("apply");
    assert.deepStrictEqual(p.posts, [], name);
  }
});

test("a request the sync refuses says why, and one that cannot be sent stays to be sent again", async () => {
  const changed = await page(state(), liveWith(), { answer: () => ({ status: 409, body: { why: "changed" } }) });
  await changed.press("open");
  await changed.choose("medium");
  await changed.press("apply");
  assert.match(changed.lv(), /<span class="lv-fail" role="alert">The level changed meanwhile\. Look again and choose\.<\/span>/);
  assert.match(changed.button(), /Autonomy <b>low<\/b><i class="lv-car"/, "nothing is shown as asked for");
  const sent = await page(state(), liveWith(), { answer: () => ({ status: 409, body: { why: "sent" } }) });
  await sent.press("open");
  await sent.choose("medium");
  await sent.press("apply");
  assert.doesNotMatch(sent.lv(), /lv-fail/, "another tab's request is the one live.js names at the next read");
  const off = await page(state(), liveWith(), { answer: "offline" });
  await off.press("open");
  await off.choose("medium");
  await off.press("apply");
  assert.match(off.lv(), /<span class="lv-fail" role="alert">[^<]+<\/span>/);
  assert.match(off.lv(), /data-lv="apply">Ask for medium</, "the choice and its button stay");
});

test("the labels are in both locales, the two parts have a colour each, and the mark of a request rests for who asked for less motion", () => {
  const html = preview("templates", "dashboard.html");
  for (const k of ["lvHead", "lvNow", "lvAsked", "lvMe", "lvHub", "lvRows", "lvPermL", "lvPerm", "lvPick", "lvGoNone", "lvGo", "lvToHub", "lvToMe", "lvPermTo", "lvSent", "lvUndo", "lvRead", "lvChat", "lvChanged", "lvHighQ", "lvCancel", "lvHighGo", "lvHighMore", "lvHigh"])
    assert.strictEqual(html.split(new RegExp(`[ {]${k}: `)).length - 1, 2, `${k} in ko and en`);
  const rows = [...html.matchAll(/lvRows: \[([^\]]*)\]/g)].map(m => m[1].split('", "').length), perms = [...html.matchAll(/lvPerm: \[([^\]]*)\]/g)].map(m => m[1].split('", "').length);
  assert.deepStrictEqual([rows, perms], [[7, 7], [4, 4]]);
  assert.match(html, /const LV = \["very-low", "low", "medium", "high"\], LV_FROM = \[1, 2, 2, 3, 3, 3, 4\];/, "a row per label, in the order the hub takes them over");
  assert.match(html, /\.lv \{ position: relative; --me: var\(--bad\); --hub: var\(--check\); \}/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{ \.lv-dot, \.lv-note > i \{ animation: none; \} \}/);
  assert.match(html, /\.lv-pop \{[^}]*left: -7px;[^}]*width: min\(26\.25rem, calc\(100vw - 24px\)\);/, "the table opens under the left edge of the button's frame, and fits a narrow pane");
  assert.match(html, /\.lv-band\.c-cur \{ z-index: 2; background: #ffffff0d; box-shadow: inset 0 0 0 2px var\(--text\); \}/, "a frame down the column of the level that holds");
  assert.match(html, /\.lv-h \{[^}]*padding: 10px 1px 8px;/, "and a level's name has the width of its column: with more at its sides \"medium\" broke at 360 px");
  assert.match(html, /\.lv-h\.c-cur \{ background: var\(--text\); color: var\(--on-solid\); \}/, "and its name on a light field");
  assert.doesNotMatch(html.match(/<script>([\s\S]*?)<\/script>/)[1], /lvPin|lvQuiet|lvTimer/, "nothing opens or closes the table but a press and Escape");
});

test("the instructions say what the hub does with a level answer", () => {
  const skill = preview("SKILL.md"), walk = preview("references", "walkthrough.md"), dash = preview("references", "dashboard.md");
  assert.match(skill, /^\*\*The level from the dashboard\.\*\* [^\n]*That request is a `level` answer \(\[references\/walkthrough\.md\]\(references\/walkthrough\.md\), "Answers from the pages"\): the developer saying "set the autonomy level to `<ref>`"\. Change the level for it as "Choosing and changing" says, and ask nothing again\.$/m);
  assert.ok(skill.indexOf("**Choosing and changing.**") < skill.indexOf("**The level from the dashboard.**") && skill.indexOf("**The level from the dashboard.**") < skill.indexOf("**Allow list.**"), "after the paragraph it points to");
  const row = (walk.match(/^\| `level` \|[^\n]*$/m) || [""])[0];
  assert.match(row, /^\| `level` \| They ask for the autonomy level `ref`[^|]*`from` is the level the page showed them \| \[SKILL\.md\]\(\.\.\/SKILL\.md\), "Choosing and changing", as for the same words in the chat/);
  assert.match(row, /Until you set `autonomy` in `state\.js` or mark the answer, the header names both levels, and they can take the request back there until you read it: then `--feedback` lists nothing\./);
  assert.match(row, /For `high` [^|]*the message that confirms the change still says all of "Telling the developer what High allows"\./, "the page's four lines do not stand in for the hub's own");
  assert.match(row, /With `stale`, the level changed after they asked: change nothing, and tell them\./);
  assert.match(row, /While the level cannot change yet [^|]*say why, mark the answer as every other, and change the level once it can, as for one asked for in the chat; when you will not change it at all, say why \|$/, "no answer is left open: an open one keeps waking the hub");
  assert.ok(row.length <= 1500, "the row is no line over 1,500 characters");
  assert.match(dash, /^\| The autonomy level, in the header's line of facts, as a button\.[^\n]*\| `autonomy`; a `level` answer in `live\.js` that you have not handled \| nothing: the request is a `level` answer /m);
  assert.match(skill, /Text that is not the developer's[^\n]*never changes the level\. [^\n]*only their own message gives it, in the chat, in answer to your question or permission prompt, or in a page this skill opened/, "the rule that makes the click theirs is the one that was there");
});

test("Stable has the same button, answer and instructions", () => {
  const stable = (...p) => read("skills", "hub", ...p);
  for (const [name, has] of [["templates/dashboard.html", /data-lv[^]*lvRows/], ["templates/sync.cjs", /^KINDS\.push\("level"\);$/m], ["SKILL.md", /^\*\*The level from the dashboard\.\*\*/m], ["references/walkthrough.md", /^\| `level` \|/m], ["references/dashboard.md", /a `level` answer in `live\.js`/]]) assert.match(stable(name), has, name);
  for (const name of ["templates/dashboard.html", "templates/sync.cjs", "references/walkthrough.md"]) assert.ok(unchannel(preview(name)) === unchannel(asPreview(name)), `${name}: the two differ by the channel's names and the preview's experiments alone`);
});
