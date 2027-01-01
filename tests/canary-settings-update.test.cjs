"use strict";
// settings-update: the hub's own version at the top of the panel of the display settings, and a newer one there beside it with its one button. The button of that panel
// carries a mark, which tells by its sign, and by the button's name, whether an update is out, is on its way or waits for the developer. What each state says and when it
// holds is in update-notice.test.cjs and canary-update.test.cjs, which read the same places; here is where it stands, and what the panel does with it. A stand-in window
// (page.cjs, `settings`) has no layout: the widths, the heights and the frames were looked at in a browser.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { draw, cssRules, item, DASHBOARD, TOKEN } = require("./page.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const NAME = "settings-update", ROOT = path.join(__dirname, ".."), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const OWN = "9.9.8", V = "9.9.9", NOW = "2026-12-30T10:00:00.000Z", AGO = s => Date.parse(NOW) - s * 1000, ASKED = [{ id: "x", at: 1, kind: "update", ref: V }], LINE = "/vera:hub notify";
const SAYS = { en: { name: "Display settings", ver: "Version", none: "not known yet", to: "newer version" }, ko: { name: "화면 설정", ver: "버전", none: "아직 모름", to: "새 버전" } };
// What live.js says in each state, the look of the mark, its word and the note's head in both languages, and what stands under the note's words.
const STATES = {
  offer: [{}, "", ["Update", "업데이트"], [`Version ${V} is out`, `${V} 버전이 나왔습니다`], 'data-up="go"'],
  asked: [{ answers: ASKED }, "asked", ["Update requested", "업데이트 요청됨"], [`Update to ${V} requested`, `${V} 업데이트를 요청했습니다`]],
  moving: [{ update: { installedAt: AGO(30) } }, "asked", ["Moving", "이동 중"], ["Moving to a new session", "새 세션으로 이동 중"]],
  taken: [{ update: { installedAt: AGO(30), taken: true } }, "asked", ["Finishing", "마무리 중"], ["A new session took the hub", "새 세션이 허브를 이어받았습니다"]],
  stuck: [{ update: { installedAt: AGO(130) } }, "warn", ["Needs a look", "확인 필요"], ["Check the new session", "새 세션 확인 필요"]],
  "waiting for the chat": [{ app: true, update: { installedAt: AGO(3600) } }, "warn", ["Waiting to move", "이동 대기"], ["Waiting to move", "이동 대기"]],
  lost: [{ update: { installedAt: AGO(600), launchFailedAt: AGO(60), invocation: LINE } }, "fail", ["Launch failed", "시작 실패"], ["The new session did not start", "새 세션 시작 실패"], `<code>${LINE}</code><button type="button" class="up-copy" data-up="copy">`],
  reload: [{ syncVersion: V, pageHash: "0000beef", update: null }, "go", ["Reload", "새로고침"], ["This tab shows an older page", "이전 페이지가 열려 있습니다"], 'data-up="reload"'],
  "a page that cannot send": [{ walk: undefined, focus: undefined, answers: undefined }, "", ["Update", "업데이트"], [`Version ${V} is out`, `${V} 버전이 나왔습니다`], 'class="said fail"'] };

whileExperiment(NAME, "the experiment changes the dashboard and what the references say of it, in the preview alone", () => {
  assert.deepEqual([...read("tools/canary", `${NAME}.patch`).matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(m => m[1]), ["references/dashboard.md", "references/update.md", "references/walkthrough.md", "templates/dashboard.html"].map(f => `skills/hub/${f}`));
  assert.match(read("canary/README.md"), /^`settings-update` /m, "the preview's guide says what it does");
  assert.equal(read(DASHBOARD).includes('class="up-v"'), stableHas(NAME));
});

for (const { name, root } of copies(NAME)) {
  const file = root + DASHBOARD, html = read(file), rules = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1]));
  const live = ({ app, update = {}, ...more } = {}) => ({ syncVersion: OWN, ...(update && { update: { version: V, ...update } }), ...more });
  const open = async (lang, l = {}, o = {}) => {
    const p = await draw(file, { panel: true, now: NOW, state: { lang, ...(l?.app && { runtime: "claude-app" }) }, live: l && live(l), ...o }), s = p.settings, clicks = () => p.listeners.filter(x => x.type === "click").map(x => x.fn);
    p.ctx.navigator.clipboard = { writeText: async () => {} };
    return Object.assign(p, { press: what => { s.press(what, clicks()); return p.settle(); }, name: () => s.button().attrs["aria-label"], marks: () => s.button().marks.map(m => m.className.replace(" in", "")), top: () => s.top(),
      version: () => (s.top().match(/^<div class="up-v">(.*?)<\/div>/) || [""])[0].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), head: () => (s.top().match(/<div class="up-note"[^>]*><b>([^<]*)<\/b>/) || [])[1] });
  };

  test(`${name}: nothing of an update stands over the header any more, and its place is there once`, () => {
    assert.equal(html.split('id="vera-update"').length, 2);
    assert.doesNotMatch(html, /<div id="v[cs]">.*vera-update|id="vs"|#vera-update\{margin|data-up="open"/);
    assert.ok(html.indexOf('<div id="vera-update"></div>') < html.indexOf('<div id="vw"'), "the panel takes the place in, and the line a screen reader hears stays outside it: a shut panel is not heard");
    if (root) assert.match(html, /<div id="vc"><i><\/i><span>VERA CANARY<\/span><a [^>]*><span>PREVIEW [\d.]+<\/span>/, "the channel's label stays");
  });

  for (const [k, lang] of [[0, "en"], [1, "ko"]]) {
    const w = SAYS[lang];
    test(`${name}: the opened panel has the hub's version at its top, newer one or not, as the sync that writes live.js names it (${lang})`, async () => {
      const p = await open(lang, { update: null });
      assert.equal(p.top(), "", "shut");
      await p.press("open");
      assert.deepEqual([p.version(), p.head(), p.marks(), p.name()], [`${w.ver} ${OWN}`, undefined, [], w.name], "its own version alone, and no mark");
      p.set({ state: { lang }, live: live({ update: null, syncVersion: "9.9.7" }) }); await p.tick();
      assert.equal(p.version(), `${w.ver} 9.9.7`, "and follows it while it is open");
      for (const gone of [null, { syncVersion: undefined }, { syncVersion: "<b>1</b>" }]) { const q = await open(lang, gone && { update: null, ...gone }); await q.press("open"); assert.equal(q.version(), `${w.ver} ${w.none}`, JSON.stringify(gone)); }
      const both = await open(lang); await both.press("open");
      assert.equal(both.version(), `${w.ver} ${OWN} → ${w.to} ${V}`, "the newer one beside it");
    });

    test(`${name}: every state of an update is in the panel whole, and its mark and its word on the button without opening it (${lang})`, async () => {
      for (const [state, [l, look, word, head, under]] of Object.entries(STATES)) {
        const p = await open(lang, l), want = [`up-b${look && ` ${look}`}`];
        assert.deepEqual([p.marks(), p.name(), p.settings.button().attrs.title], [want, `${w.name}, ${word[k]} ${V}`, head[k]], state);
        assert.equal(p.settings.pop.hidden, true, `${state}: it opens by a press alone`);
        p.run("render()");
        assert.deepEqual([p.marks(), p.name()], [want, `${w.name}, ${word[k]} ${V}`], `${state}: once, also on the button of the next drawing`);
        await p.press("open");
        assert.equal(p.head(), head[k], state);
        assert.ok(!under || p.top().includes(under), `${state}: ${under}`);
        assert.equal(p.top().includes('data-up="go"'), state === "offer", state);
      }
    });
  }

  test(`${name}: one press sends the one answer, whatever is pressed after it, and the panel stays open`, async () => {
    for (const [status, why, kind] of [[201, "", "asked"], [409, "sent", "asked"], [409, "gone", ""], [500, "", ""]]) {
      let reply; const p = await open("en", {}, { stored: { "vera-view": '{"view":"l"}' }, fetch: () => new Promise(r => { reply = () => r({ status, json: async () => ({ why }) }); }) });
      await p.press("open"); await p.press("go"); await p.press("go");
      assert.match(p.top(), /aria-disabled="true">Sending…/);
      assert.deepEqual(p.posts, [{ url: "http://127.0.0.1:4321/answer", method: "POST", body: { token: TOKEN, kind: "update", ref: V } }]);
      reply(); await p.settle();
      assert.deepEqual([p.settings.pop.hidden, p.marks(), /role="alert"/.test(p.top())], [false, [kind ? "up-b asked" : "up-b"], !kind], `${status} ${why}`);
      if (kind) { await p.press("go"); assert.equal(p.posts.length, 1); }
      assert.equal(p.stored["vera-view"], '{"view":"l"}', "a press in the notice is no reset of the settings");
      await p.press("open"); await p.press("open");
      assert.doesNotMatch(p.top(), /role="alert"/, "why it failed is read once");
    }
  });

  test(`${name}: a version released meanwhile marks the button without a reload, and comes into an open panel, which a shut one does not open for`, async () => {
    for (const shown of [false, true]) {
      const p = await open("en", { update: null }); if (shown) await p.press("open");
      p.set({ state: {}, live: live() }); await p.tick();
      assert.deepEqual([p.marks(), p.settings.pop.hidden, p.head()], [["up-b"], !shown, shown ? `Version ${V} is out` : undefined]);
      assert.equal(p.run("UP_SAY.textContent = 'kept'; drawUpdate(); UP_SAY.textContent"), "kept", "the line that is heard is written at a change alone");
      p.set({ state: {}, live: live({ answers: ASKED }) }); await p.tick();
      assert.equal(p.run("UP_SAY.textContent"), `Update to ${V} requested`);
    }
  });

  test(`${name}: a mark that waits for a press lets the page come to rest, and a new one wakes it`, async () => {
    const p = await open("en"), rests = () => Object.hasOwn(p.ctx.document.documentElement.dataset, "rest");
    await p.press("open");
    for (let s = 0; s < 70; s += 5) await p.tick();
    assert.ok(rests());
    p.set({ state: {}, live: live({ answers: ASKED }) }); await p.tick();
    assert.ok(!rests());
  });

  test(`${name}: the keyboard stays in the open panel: on the note once its button is gone, and on the same button when the language changes`, async () => {
    const p = await open("en"), went = [], note = p.settings.up.querySelector; p.settings.up.querySelector = q => { const e = note(q); return e && { ...e, focus: how => { went.push([q, how.preventScroll]); e.focus(how); } }; };
    await p.press("open");
    const on = up => { p.ctx.document.activeElement = { inside: true, dataset: { up } }; };
    on("go"); p.set({ state: {}, live: live({ answers: ASKED }) }); await p.tick();
    assert.deepEqual(went.splice(0), [[".up-note", true]]);
    p.set({ state: {}, live: live(STATES.lost[0]) }); await p.tick(); went.length = 0;
    on("copy"); p.set({ state: { lang: "ko" }, live: live(STATES.lost[0]) }); await p.tick();
    assert.deepEqual(went.at(-1), ['[data-up="copy"]', true], "the panel is drawn anew around it");
    assert.match(p.top(), /새 세션 시작 실패/);
    // The arrows go along a row of settings: from a button of the notice they go nowhere.
    assert.match(html, /b\.dataset\.k === on\?\.dataset\?\.k && b\.dataset\.up === on\?\.dataset\?\.up/);
  });

  test(`${name}: each look has a sign of its own, and the panel scrolls where the window is too low for it`, async () => {
    const sign = look => rules.filter(r => r.selector === `.up-b${look}::before` || r.selector === `.up-b${look} i::before`).map(r => r.body.match(/content: "(.)"/)?.[1]).find(Boolean);
    const signs = ["", ".asked", ".go", ".warn", ".fail"].map(sign);
    assert.equal(new Set(signs.filter(Boolean)).size, 5, signs.join(" "));
    assert.match(rules.find(r => r.selector === "#vw" && /max-height|overflow/.test(r.body)).body, /overflow-y: auto/);
    // The panel opens at once, so a note that faded in would leave a hole in its first frame: it slides into its place and is there from the start.
    assert.equal(rules.filter(r => r.selector === "#vera-update[data-rise] .up-note").at(-1).body, "animation-name: up-slide;");
    assert.match(html, /@keyframes up-slide \{ from \{ transform: translateY\(6px\); \} \}/);
    const p = await open("en"); await p.press("open");
    assert.equal(p.settings.pop.style.maxHeight, "max(10rem, 744px)", "800 less the button's foot, and 8px at each end");
    p.ctx.innerHeight = 150; p.tell("resize");
    assert.equal(p.settings.pop.style.maxHeight, "max(10rem, 94px)", "and never lower than a note's first lines, at every text size");
  });
}
