"use strict";
// The dashboard's notice of an update, from the press that asks for it to the session that takes the hub: the mark in the header
// and the note it opens, in every state live.js can say (skills/hub/templates/dashboard.html, drawUpdate). Each state has a look,
// a head, three steps and words of its own in both locales; a move that waits never becomes an install button, one that ended
// never steps back to a request, and a launch that failed shows only a line of this skill's own to type. The page's script runs
// on a stand-in document, on Stable's copy and on the preview's: no hub, sync or browser is real. The preview has the mark on the button of its display settings
// and the note in the panel behind it (settings-update): page.cjs gives both in the shape Stable's strip has them, so each case asserts the same of both.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { settings } = require("./page.cjs");
const { stableHas } = require("./channel.cjs");

const ROOT = path.join(__dirname, "..");
const CHANNELS = [["Stable", path.join(ROOT, "skills", "hub")], ["Canary", path.join(ROOT, "canary", "skills", "hub")]];
const ID = n => `00000000-0000-4000-a000-00000000000${n}`;
// The hash sync.cjs writes for the page a folder holds, and the page works out for the script it runs: FNV-1a, 32 bits, over UTF-16 units.
const fnv = text => { let h = 0x811c9dc5; for (const c of Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))) h = Math.imul(h ^ c, 0x01000193); return (h >>> 0).toString(16).padStart(8, "0"); };

for (const [channel, skill] of CHANNELS) {
  const INVOCATION = channel === "Canary" ? "$vera-canary:hub notify-settings" : "/vera:hub notify-settings";

  // The dashboard's own script on a stand-in document: what it writes into the notice's place. The preview's page names its own version.
  async function page(lang, update, o = {}) {
    const on = {}, ticks = [], posts = [], reloads = [], copied = [], rise = [], focused = [];
    let shift = 0;
    const now = () => new Date(Date.now() + shift).toISOString();
    const s = { v: 2, runtime: o.runtime || "orca", runId: "run_1", autonomy: "low", lang, title: "T", owner: "D", updatedAt: "2026-12-24 10:00", lanes: [], workers: [], decisions: [], needs: [], log: [] };
    const liveOf = (u, more = {}) => ({ at: now(), stateAt: now(), workers: {}, prs: {}, walk: { port: 4567, token: "a".repeat(32) }, answers: [], ...(u ? { update: u } : {}), ...more });
    const files = { "state.js": ["HUB_STATE", s], "live.js": ["HUB_LIVE", liveOf(update, o.live)] };
    const settle = async () => { for (let k = 0; k < 30; k++) await new Promise(r => setImmediate(r)); };
    const app = { innerHTML: "", contains: () => false, querySelector: () => null, querySelectorAll: () => [] };
    const shown = () => (/<code>([^<]*)<\/code>/.exec(mount.innerHTML) || [])[1];
    const strip = { innerHTML: "", contains: e => !!(e && e.inside), toggleAttribute: (name, is) => { if (name === "data-rise") rise.push(is); },
      querySelector: q => { const m = /^\[data-up=(\w+)\]$/.exec(q); return m ? (mount.innerHTML.includes(`data-up="${m[1]}"`) ? { focus: () => focused.push(m[1]) } : null) : q === ".up-line code" && shown() ? { textContent: shown() } : null; } };
    const ctx = { console, performance, setTimeout, AbortSignal, URLSearchParams, queueMicrotask, navigator: { platform: "", ...(o.clipboard ? { clipboard: { writeText: async text => { copied.push(text); } } } : {}) },
      location: { search: "", hash: "", reload: () => reloads.push(1) }, addEventListener() {},
      setInterval: fn => ticks.push(fn), matchMedia: () => ({ matches: true, addEventListener() {} }), fetch: async (url, init) => { posts.push(JSON.parse(init.body)); return { status: 201, json: async () => ({}) }; } };
    const html = fs.readFileSync(path.join(skill, "templates", "dashboard.html"), "utf8"), script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const set = channel === "Canary" && settings(html, app, ctx, { rise: is => rise.push(is), focus: what => focused.push(what === "note" ? "open" : what) }); // the note has the keyboard where the strip gave it to the mark
    const mount = set ? { get innerHTML() { return set.notice(); } } : strip;
    const document = { title: "", activeElement: null, documentElement: { style: {} }, createElement: () => ({ remove() {} }), ...(o.unnamed ? {} : { currentScript: { textContent: script } }),
      querySelector: q => q === "#vc a span" && channel === "Canary" ? { textContent: "PREVIEW " + (o.pageVersion || "0.1.0") } : null,
      getElementById: id => id === "app" ? app : set ? set.parts[id] || null : id === "vera-update" ? mount : null, addEventListener: (type, fn) => (on[type] ||= []).push(fn),
      head: { appendChild(el) { const [global, v] = files[el.src.split("?")[0]] || []; queueMicrotask(() => { if (v == null) return el.onerror(); ctx[global] = structuredClone(v); el.onload(); }); } } };
    Object.assign(ctx, { window: ctx, document });
    vm.createContext(ctx);
    vm.runInContext(script, ctx);
    await settle();
    if (set) set.start();
    const press = async up => { if (set) { set.press(up, on.click); return settle(); } for (const fn of on.click || []) fn({ type: "click", preventDefault() {}, target: { inside: true, closest: q => q === "[data-up]" ? { dataset: { up } } : null } }); await settle(); };
    const cycle = async (u, more) => { files["live.js"][1] = liveOf(u, more); for (const fn of ticks) fn(); await settle(); };
    // The page's clock, and the time of what it reads next, ms later.
    const ahead = ms => { shift += ms; vm.runInContext(`{ const real = Date.now; Date.now = () => real() + ${ms}; }`, ctx); };
    // The mark as the developer sees it closed, and the note's parts when it is open.
    const mark = () => (mount.innerHTML.match(/^<button type="button" class="up-b(?: in)?(?: (\w+))?" data-up="open" aria-expanded="(?:true|false)" aria-controls="up-note"><i aria-hidden="true"><\/i><span class="w">([^<]*)<\/span><span>([^<]*)<\/span><\/button>/) || []).slice(1);
    const head = () => (mount.innerHTML.match(/<div class="up-note" id="up-note" role="group" aria-label="([^"]*)"><b>\1<\/b>/) || [])[1];
    const steps = () => [...mount.innerHTML.matchAll(/<li class="(\w+)"(?: aria-current="step")?>([^<]*)<span class="sr"> \(([^)]*)\)<\/span><\/li>/g)].map(m => m[1]);
    const words = () => (mount.innerHTML.match(/<\/ol><p>(.*?)<\/p>/) || [])[1];
    return { mount, document, posts, press, cycle, ahead, rise, focused, reloads, copied, mark, head, steps, words, own: fnv(script) };
  }
  const V = "9.9.9", AGO = ms => Date.now() - ms, ANSWER = { answers: [{ id: ID(1), at: 1, kind: "update", ref: V }] };
  const html = () => fs.readFileSync(path.join(skill, "templates", "dashboard.html"), "utf8");

  test(`${channel}: the note rises when a press opens it, and not again when its words change while it is open`, async () => {
    const p = await page("en", { version: V });
    await p.press("open");
    assert.deepStrictEqual(p.rise.filter(Boolean).length, 1, "once, for the press");
    const before = p.rise.length;
    await p.cycle({ version: V, installedAt: AGO(1000) });
    assert.strictEqual(p.head(), "Moving to a new session");
    await p.cycle({ version: V, installedAt: AGO(600000) });
    assert.strictEqual(p.head(), "Check the new session");
    await p.cycle({ version: V, installedAt: AGO(600000), launchFailedAt: AGO(1000) });
    assert.strictEqual(p.head(), "The new session did not start");
    assert.deepStrictEqual(p.rise.slice(before), [false, false, false], "each change draws the note anew without the rise");
    await p.press("open");
    await p.press("open");
    assert.strictEqual(p.rise.at(-1), true, "closed and opened again, it rises again");
    assert.match(html(), /#vera-update\[data-rise\] \.up-note \{ animation: m-rise /);
    assert.strictEqual(html().split(".up-note { animation:").length, 2, "and no other rule moves the note at every draw");
  });

  test(`${channel}: every state of an update has its own mark, head, steps and words, in both languages`, async () => {
    const HOW = { // what live.js says, the look of the closed mark, its word, the note's head, the three steps
      offer: [{ version: V }, {}, undefined, ["Update", "업데이트"], ["Version 9.9.9 is out", "9.9.9 버전이 나왔습니다"], ["todo", "todo", "todo"]],
      asked: [{ version: V }, ANSWER, "asked", ["Update requested", "업데이트 요청됨"], ["Update to 9.9.9 requested", "9.9.9 업데이트를 요청했습니다"], ["done", "now", "todo"]],
      moving: [{ version: V, installedAt: AGO(30000) }, ANSWER, "asked", ["Moving", "이동 중"], ["Moving to a new session", "새 세션으로 이동 중"], ["done", "done", "now"]],
      stuck: [{ version: V, installedAt: AGO(121000) }, ANSWER, "warn", ["Needs a look", "확인 필요"], ["Check the new session", "새 세션 확인 필요"], ["done", "done", "warn"]],
      lost: [{ version: V, installedAt: AGO(600000), launchFailedAt: AGO(60000), invocation: INVOCATION }, ANSWER, "fail", ["Launch failed", "시작 실패"], ["The new session did not start", "새 세션 시작 실패"], ["done", "done", "fail"]],
      "lost in the first two minutes": [{ version: V, installedAt: AGO(30000), launchFailedAt: AGO(1000) }, ANSWER, "fail", ["Launch failed", "시작 실패"], ["The new session did not start", "새 세션 시작 실패"], ["done", "done", "fail"]],
      taken: [{ version: V, installedAt: AGO(600000), taken: true, launchFailedAt: AGO(60000), invocation: INVOCATION }, ANSWER, "asked", ["Finishing", "마무리 중"], ["A new session took the hub", "새 세션이 허브를 이어받았습니다"], ["done", "done", "now"]]
    };
    for (const [k, lang] of [[0, "en"], [1, "ko"]]) for (const [name, [update, more, look, word, head, steps]] of Object.entries(HOW)) {
      const p = await page(lang, update, { live: more });
      assert.deepStrictEqual(p.mark(), [look, word[k], V], `${lang}: the closed mark of ${name}`);
      await p.press("open");
      assert.deepStrictEqual([p.head(), p.steps()], [head[k], steps], `${lang}: the note of ${name}`);
      assert.ok(p.words() && !/undefined/.test(p.mount.innerHTML), `${lang}: ${name} has words, and every label is there`);
      assert.strictEqual(/data-up="go"/.test(p.mount.innerHTML), name === "offer", `${lang}: only the offer has the button that asks (${name})`);
      if (name !== "offer") { await p.press("go"); assert.deepStrictEqual(p.posts, [], `${lang}: a press sends nothing in ${name}`); }
    }
    // The hub's own second launch, after a shell that died: the note says why there is one more tab.
    for (const [lang, again] of [["en", /The first launch never became a session: it ended at once\. The hub launched one more session, which is taking the hub over\./], ["ko", /첫 실행은 시작하자마자 끝나 세션이 되지 못했습니다\. 허브가 한 번 더 실행했고, 새 세션이 허브를 이어받는 중입니다\./]]) {
      for (const relaunched of [1, undefined, 0, "1"]) {
        const p = await page(lang, { version: V, installedAt: AGO(30000), relaunched }, { live: ANSWER });
        await p.press("open");
        assert.deepStrictEqual([p.mark()[1], p.steps(), again.test(p.words())], [lang === "ko" ? "이동 중" : "Moving", ["done", "done", "now"], relaunched === 1], `${lang}: ${relaunched}`);
      }
    }
    // On the Claude app the move waits for the developer's word in the chat, and a failed launch is told there as anywhere.
    for (const [k, lang] of [[0, "en"], [1, "ko"]]) {
      const waits = await page(lang, { version: V, installedAt: AGO(3600000) }, { runtime: "claude-app", live: ANSWER });
      assert.deepStrictEqual(waits.mark(), ["warn", ["Waiting to move", "이동 대기"][k], V]);
      await waits.press("open");
      assert.deepStrictEqual(waits.steps(), ["done", "done", "warn"], "the third step waits for them, and is not in progress");
      const lost = await page(lang, { version: V, installedAt: AGO(3600000), launchFailedAt: AGO(1000), invocation: INVOCATION }, { runtime: "claude-app", live: ANSWER });
      assert.deepStrictEqual(lost.mark(), ["fail", ["Launch failed", "시작 실패"][k], V]);
      await lost.press("open");
      assert.doesNotMatch(lost.words(), /workspace|작업공간/, "the app has no workspace to open a session in");
    }
    // A time that is no time is no install: the offer stays an offer, and the page never says "moving" for ever.
    for (const installedAt of ["soon", true, 0, -5, null, NaN]) assert.deepStrictEqual((await page("en", { version: V, installedAt })).mark(), [undefined, "Update", V], String(installedAt));
    const script = html().match(/<script>([\s\S]*?)<\/script>/)[1];
    const used = [...new Set([...script.matchAll(/\bT\.(up[A-Za-z]+)/g)].map(m => m[1]))];
    assert.ok(used.length >= 30);
    for (const key of used) assert.strictEqual(script.split(new RegExp(`[ {]${key}:`)).length - 1, 2, `${key} in ko and en`);
    // The closed mark tells a state that waits for the developer by more than its colour, and keeps its word for who hears the page.
    assert.match(html(), /\.up-b\.warn i::before \{ content: "!"; \} \.up-b\.fail i::before \{ content: "✕"; \}/);
    assert.doesNotMatch(html(), /\.up-b \.w \{ display: none; \}/, "a hidden word would leave the button named by its version alone");
  });

  test(`${channel}: the page says that the launch failed and what to type, on a line of its own, and offers no install; a session that waits for trust keeps its own words`, async () => {
    const installedAt = AGO(600000), lost = { version: V, installedAt, launchFailedAt: installedAt + 130000 };
    for (const lang of ["en", "ko"]) {
      const p = await page(lang, { ...lost, invocation: INVOCATION }, { clipboard: true });
      await p.press("open");
      assert.ok(p.mount.innerHTML.includes(`</p><div class="up-line"><code>${INVOCATION}</code><button type="button" class="up-copy" data-up="copy">${lang === "ko" ? "복사" : "Copy"}</button></div></div>`), "the line, under the words, with a way to copy it");
      assert.match(p.words(), lang === "ko" ? /허브는 다시 설치하지 않습니다\. 허브 작업공간에서 새 세션을 열고 아래 명령을 입력하거나, 기존 허브 대화에서 다시 시도해 달라고 말해 주세요\. 둘 중 하나만 하면 됩니다\.$/ : /The hub does not install again\. Open a new session in the hub's workspace and type the line below, or tell the hub in its original chat to try once more\. Do one of the two, not both\.$/);
      assert.doesNotMatch(p.mount.innerHTML, /data-up="(go|reload)"/);
      await p.press("copy");
      assert.deepStrictEqual(p.copied, [INVOCATION], "the line the note shows, and nothing else");
      assert.match(p.mount.innerHTML, lang === "ko" ? />복사됨</ : />Copied</);
      // Without a clipboard there is no button for it, and the line can still be selected.
      const plain = await page(lang, { ...lost, invocation: INVOCATION });
      await plain.press("open");
      assert.ok(plain.mount.innerHTML.includes(`<code>${INVOCATION}</code></div></div>`));
      // A line that is not an invocation of this skill is never written into the page.
      for (const invocation of ["<img src=x onerror=alert(1)>", "$vera:hub a b", "/exit now", "/hooks trust-all", `${INVOCATION}\nrm -rf .`, 7, undefined]) {
        const other = await page(lang, { ...lost, invocation }, { clipboard: true });
        await other.press("open");
        assert.strictEqual(other.head(), lang === "ko" ? "새 세션 시작 실패" : "The new session did not start");
        assert.doesNotMatch(other.mount.innerHTML, /<code>|<img|onerror|data-up="copy"/);
        assert.match(other.words(), lang === "ko" ? /명령은 기존 허브 대화에 있습니다/ : /The original hub chat has the line to type/, "the hub's chat has the line");
      }
      // The new session stands at `Hooks need review`: nothing failed, and the developer decides there.
      const waits = await page(lang, { version: V, installedAt });
      await waits.press("open");
      assert.strictEqual(waits.head(), lang === "ko" ? "새 세션 확인 필요" : "Check the new session");
      assert.equal(waits.words().includes("/hooks"), channel === "Stable" && !stableHas("codex-no-hooks"), "the preview brings no hook to Codex");
      assert.doesNotMatch(waits.mount.innerHTML, /data-up="go"|up-line|Launch failed|시작 실패/);
    }
    assert.match(html(), /\.up-line code \{[^}]*white-space: nowrap; overflow-x: auto;/, "no break falls inside the command");
  });

  test(`${channel}: a move that ends never steps back to a request, and a page that saw it end asks for a reload`, async () => {
    // The page is the copy of 9.9.8, as is the sync that ran so far; the preview's page says so itself.
    const pending = { version: V, installedAt: AGO(30000) }, old = { syncVersion: "9.9.8" }, fresh = { syncVersion: V }, o = { pageVersion: "9.9.8" };
    // Taken over: the sync that writes live.js now is the new copy.
    const p = await page("en", pending, { ...o, live: { ...ANSWER, ...old } });
    await p.press("open");
    assert.strictEqual(p.head(), "Moving to a new session");
    await p.cycle(undefined, fresh);
    assert.deepStrictEqual([p.mark(), p.head(), p.steps()], [["go", "Reload", V], "Update finished", ["done", "done", "done"]]);
    assert.match(p.mount.innerHTML, /<button type="button" class="up-go" data-up="reload">Reload page<\/button><\/div>$/);
    await p.press("reload");
    assert.deepStrictEqual(p.reloads, [1], "the button reloads the page");
    for (let k = 0; k < 3; k++) await p.cycle(undefined, fresh);
    assert.deepStrictEqual(p.mark(), ["go", "Reload", V], "and the mark stays until the page is the new one");
    await p.cycle({ version: "9.9.10", installedAt: AGO(1000) }, { ...fresh, answers: [{ id: ID(2), at: 2, kind: "update", ref: "9.9.10" }] });
    assert.deepStrictEqual([p.mark(), p.steps()], [["asked", "Moving", "9.9.10"], ["done", "done", "now"]], "a move that waits comes before a reload: it is not over");
    // The move left live.js while the sync of the old copy still runs: for two minutes nobody can tell a takeover from a move given up.
    const q = await page("en", pending, { ...o, live: { ...ANSWER, ...old } });
    await q.press("open");
    await q.cycle({ version: V }, old);
    assert.deepStrictEqual([q.mark(), q.head(), q.steps()], [["asked", "Checking", V], "The move was closed", ["done", "done", "todo"]]);
    assert.doesNotMatch(q.mount.innerHTML, /data-up="go"|Update requested|Update now/, "no step back to a request, and no button for a version that may be installed");
    await q.press("go");
    assert.deepStrictEqual(q.posts, []);
    await q.cycle(undefined, fresh); // the new session started its own sync
    assert.deepStrictEqual([q.mark()[1], q.head()], ["Reload", "Update finished"]);
    // A page that was loaded while the new session's sync already ran is the new page: its mark goes at once, and it asks for no reload.
    const n = await page("en", pending, { pageVersion: V, live: { ...ANSWER, ...fresh } });
    assert.strictEqual(n.mark()[1], "Moving");
    await n.cycle(undefined, fresh);
    assert.strictEqual(n.mount.innerHTML, "");
    // Given up: after the two minutes the offer is back, and it can be asked for again.
    const g = await page("en", pending, { ...o, live: { ...ANSWER, ...old } });
    await g.cycle({ version: V }, old);
    g.ahead(121000);
    await g.cycle({ version: V }, old);
    assert.deepStrictEqual(g.mark(), [undefined, "Update", V]);
    // Once the sync names another version, that one is what the page offers: nothing is unsure about it.
    const x = await page("en", pending, { ...o, live: { ...ANSWER, ...old } });
    await x.cycle({ version: "9.9.10" }, old);
    assert.deepStrictEqual(x.mark(), [undefined, "Update", "9.9.10"]);
    // A sync that starts again writes a first live.js without its answers: the page keeps what it showed.
    const lost = { ...pending, launchFailedAt: AGO(1000), invocation: INVOCATION };
    const r = await page("en", lost, { ...o, live: ANSWER });
    await r.press("open");
    await r.cycle(undefined, { answers: undefined, walk: undefined });
    assert.deepStrictEqual([r.mark(), r.head()], [["fail", "Launch failed", V], "The new session did not start"]);
    await r.cycle(lost, ANSWER);
    assert.strictEqual(r.head(), "The new session did not start");
    // A move that still waits comes before a reload: the new copy's sync runs, and nobody closed the request.
    const s = await page("en", lost, { ...o, live: { ...ANSWER, ...fresh } });
    await s.press("open");
    assert.deepStrictEqual([s.mark()[1], s.steps()], ["Launch failed", ["done", "done", "fail"]], "the steps do not say done while the launch is recorded as failed");
    assert.doesNotMatch(s.mount.innerHTML, /data-up="reload"/);
  });

  test(`${channel}: a tab that runs another script than the page the folder holds asks for a reload, whatever the versions say, and the same script needs none`, async () => {
    assert.deepStrictEqual([fnv(""), fnv("a"), fnv("foobar")], ["811c9dc5", "e40c292c", "bf9cf968"], "FNV-1a as it is published, which sync.cjs writes");
    const SV = "9.9.8", o = { pageVersion: SV }, live = (hash, more) => ({ syncVersion: SV, ...(hash === undefined ? {} : { pageHash: hash }), ...more });
    for (const lang of ["en", "ko"]) {
      const p = await page(lang, undefined, { ...o, live: live() });
      assert.match(p.own, /^[0-9a-f]{8}$/);
      assert.strictEqual(p.mount.innerHTML, "", "a sync that names no page: nothing to say");
      await p.cycle(undefined, live(p.own));
      assert.strictEqual(p.mount.innerHTML, "", "the page the folder holds is the one this tab runs");
      await p.cycle(undefined, live("0000beef"));
      assert.deepStrictEqual(p.mark(), ["go", lang === "ko" ? "새로고침" : "Reload", SV]);
      await p.press("open");
      assert.deepStrictEqual([p.head(), p.steps()], [lang === "ko" ? "이전 페이지가 열려 있습니다" : "This tab shows an older page", []], "no update is what this tab is behind by: no steps");
      assert.match(p.mount.innerHTML, lang === "ko" ? /<\/b><p>허브 폴더의 페이지가 이 탭이 열린 뒤에 바뀌었습니다\. 이전 페이지는 새 정보를 잘못 보여 줄 수 있으니 새로고침해 주세요\.<\/p><button type="button" class="up-go" data-up="reload">페이지 새로고침<\/button><\/div>$/
        : /<\/b><p>The page in the hub folder changed after this tab was opened\. The older page can show newer data wrongly: reload it\.<\/p><button type="button" class="up-go" data-up="reload">Reload page<\/button><\/div>$/);
      await p.press("reload");
      assert.deepStrictEqual(p.reloads, [1]);
      // What is no hash says nothing, and the mark of an older page leaves with it at once: it is no version to offer.
      for (const not of ["0000BEEF", "beef", 7, null]) { await p.cycle(undefined, live(not)); assert.strictEqual(p.mount.innerHTML, "", String(not)); await p.cycle(undefined, live("0000beef")); assert.strictEqual(p.mark().length, 3); }
      // A newer version waits for the reload, and a move that waits comes first.
      await p.cycle({ version: V }, live("0000beef"));
      assert.deepStrictEqual([p.mark()[1], p.posts], [lang === "ko" ? "새로고침" : "Reload", []], "the older page offers no update");
      await p.cycle({ version: V, installedAt: AGO(1000) }, live("0000beef", ANSWER));
      assert.strictEqual(p.mark()[1], lang === "ko" ? "이동 중" : "Moving");
    }
    // After a move this tab saw end, the folder's page decides for a page that names no version: the same script needs no reload.
    const pending = { version: V, installedAt: AGO(30000) }, before = { ...o, live: { ...ANSWER, syncVersion: SV } };
    const same = await page("en", pending, before);
    await same.cycle(undefined, { syncVersion: V, pageHash: same.own });
    if (channel === "Stable") assert.strictEqual(same.mount.innerHTML, "", "nothing to reload, and no offer of the version it moved to");
    else assert.deepStrictEqual(same.mark(), ["go", "Reload", V], "the preview's page shows its version, which a reload brings up to date");
    const other = await page("en", pending, before);
    await other.press("open");
    await other.cycle(undefined, { syncVersion: V, pageHash: "0000beef" });
    assert.deepStrictEqual([other.mark(), other.head(), other.steps()], [["go", "Reload", V], "Update finished", ["done", "done", "done"]]);
    // A browser that gives the page no script of its own to read: as before.
    const unnamed = await page("en", undefined, { ...o, unnamed: true, live: live("0000beef") });
    assert.strictEqual(unnamed.mount.innerHTML, "");
  });

  test(`${channel}: a request that was closed without an install gives the button back and says so once`, async () => {
    const p = await page("en", { version: V }, { live: ANSWER });
    await p.press("open");
    assert.strictEqual(p.head(), "Update to 9.9.9 requested");
    await p.cycle({ version: V }); // one reading without it, as a live.js written before the answer
    assert.strictEqual(p.mark()[1], "Update requested");
    p.ahead(20000); // it stays away: --update-failed, or a request the hub closed before the install
    await p.cycle({ version: V });
    assert.deepStrictEqual([p.mark(), p.head()], [[undefined, "Update", V], "Version 9.9.9 is out"]);
    assert.match(p.mount.innerHTML, /data-up="go">Update now<\/button><div class="said fail" role="alert">The earlier request was closed without an update\. The hub's chat says why\.<\/div><\/div>$/);
    await p.press("open");
    await p.press("open");
    assert.doesNotMatch(p.mount.innerHTML, /closed without an update/, "read once, it is gone");
    await p.press("go");
    assert.deepStrictEqual(p.posts.map(b => [b.kind, b.ref]), [["update", V]], "and it can be asked for again");
  });

  test(`${channel}: a draw that the page's own reading asked for leaves the keyboard in the notice`, async () => {
    const p = await page("en", { version: V, installedAt: AGO(60000) }, { live: ANSWER });
    await p.press("open");
    const before = p.focused.length;
    p.document.activeElement = { inside: true, dataset: { up: "open" } }; // on the mark, as after a press
    await p.cycle({ version: V, installedAt: AGO(125000) }, ANSWER);
    assert.strictEqual(p.head(), "Check the new session");
    assert.deepStrictEqual(p.focused.slice(before), ["open"], "the mark was made anew, and has the keyboard again");
    p.document.activeElement = { elsewhere: true };
    await p.cycle({ version: V, installedAt: AGO(125000), launchFailedAt: AGO(1) }, ANSWER);
    assert.strictEqual(p.head(), "The new session did not start");
    assert.deepStrictEqual(p.focused.slice(before), ["open"], "and it takes the keyboard from nowhere else on the page");
    // A send in its way leaves the button where it is: one that is disabled loses the keyboard, so this one says so and stays.
    const script = html();
    assert.match(script, /data-up="go"\$\{upBusy \? ' aria-disabled="true"' : ""\}>\$\{upBusy \? T\.upSending : T\.upGo\}/);
    assert.doesNotMatch(script, /data-up="go"[^>]* disabled/);
    assert.match(script, /UP_SAY\.setAttribute\("role", "status"\)/, "a change of state is said to who does not see the mark");
  });
}
