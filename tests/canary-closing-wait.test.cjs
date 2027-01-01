"use strict";
// closing-page: a hub whose pull requests are all merged stays open while its closing page holds decisions, by `closing: { left: <n> }` in state.js.
// These cases draw the dashboard on each side of the field, compare its three tabs with the ones of the built page, run statecheck.cjs and doctor.cjs
// over such a state.js, ask the sync of a Claude app hub for the page, and read the hub's steps. When the sync wakes such a hub: canary-hub-watch.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { DASHBOARD, draw } = require("./page.cjs"), { until, atEnd } = require("./helpers.cjs"), { copies } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), count = (text, part) => text.split(part).length - 1;
const job = (id, status) => ({ id, title: `Title ${id}`, status, phases: status === "merged" ? 8 : 2, base: "main" }), lane = (...items) => ({ name: "Lane", countsAsPr: true, items });
const DONE = { lanes: [lane(job("N1", "merged"), job("N2", "merged"))] }, LEFT = { ...DONE, closing: { left: 3 } }, PARKED = { lanes: [...DONE.lanes, { name: "On hold", items: [job("P1", "todo")] }] }; // a hub that closes early parks what is open
const WORDS = {
  ko: { kind: "마무리", text: "마무리 화면에서 남은 일 3건을 정해 주세요", open: "마무리 화면 열기 →", next: "마무리 화면에서 남은 일을 정해 주세요", chat: "허브 대화에서", here: "맨 아래 단추로 보내", sent: "답을 허브에 보냈습니다", waits: "남은 일을 정하실 때까지 HUB가 기다립니다", closes: "허브가 마무리하고 있습니다", later: "모두 병합한 뒤에 열립니다", tab: "정하실 것 <b>3</b>건", done: "보고서", gone: "새 세션을 열어 허브를 다시 시작해 주세요.",
    hand: { write: "인계 문서를 쓰고 있습니다", opening: "새 세션을 열고 있습니다", taken: "새 세션이 이어받았습니다", failed: "새 세션이 이어받지 못했습니다" }, runs: "따로 하실 일은 없습니다", tabs: ["이어받는 중", "이어받지 못함"], word: { here: "마무리 화면에서 다시 시도하거나 닫기만", sent: "답을 허브가 받았습니다", chat: "허브 대화에서 다시 시도" }, stands: "어떻게 할지 정하실 때까지 HUB가 기다립니다" },
  en: { kind: "Close", text: "Decide on the closing page what to do with the 3 things that are left", open: "Open the closing page →", next: "Decide what is left on the closing page", chat: "in the hub chat", here: "the button at its foot", sent: "Your answers are with the hub", waits: "The hub waits until you have decided what is left", closes: "the hub is closing", later: "opens once all is merged", tab: "<b>3</b> to decide", done: "Report", gone: "Open a new session and start the hub again.",
    hand: { write: "The hub is writing the hand-over document", opening: "A new session is being opened", taken: "The new session took over", failed: "The new session did not take over" }, runs: "Nothing is asked of you", tabs: ["Handover", "Not taken"], word: { here: "Try again or close only on the closing page", sent: "The hub has your word", chat: "say try again or close only in the hub chat" }, stands: "The hub waits for your word on it" } };
const session = state => ({ hubSession: { state, since: new Date().toISOString(), say: null, wakes: { count: 0, at: null } } });
// The dashboard of a copy: what it drew, its to-dos, the line of its header, and its tabs as [what it is, where it leads, its name, what stands small in it].
async function page(root, state, live = session("waiting")) {
  const tabs = { innerHTML: "" }, p = await draw(root + DASHBOARD, { state, live, parts: { tabs } }), html = p.html();
  return { html, p, tabs, rows: (html.match(/<ol class="todo">([\s\S]*?)<\/ol>/) || ["", ""])[1].split(/(?=<li class="tn-)/).filter(Boolean), next: (html.match(/<a class="next" href="#requests"><span>(.*?) ↘<\/span><b[^>]*>(\d+)/) || []).slice(1), stages: stages(tabs.innerHTML) };
}
const stages = html => [...html.matchAll(/<li(?: class="(\w+)")?[^>]*><(\w+)(?: href="([^"]*)")?>([^<]*)(?:<small>(.*?)<\/small>)?</g)].map(m => m.slice(1, 6).map(x => x || ""));
function temp(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-wait-")));
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  for (const [name, text] of Object.entries(files)) fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }), fs.writeFileSync(path.join(dir, name), text);
  return dir;
}
const state = o => `window.HUB_STATE = ${JSON.stringify({ v: 2, lang: "en", workers: [], decisions: [], log: [], ...o })};\n`;

for (const { name, root } of copies(NAME)) {
  const run = (script, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", script), ...args], { encoding: "utf8", timeout: 30000, env: { ...process.env, VERA_UPDATE_CHECK: "0" } }); return [r.status, r.stdout]; };

  for (const [lang, W] of Object.entries(WORDS)) test(`${name}, ${lang}: while decisions wait, one to-do leads to the closing page, first and with their number, the tab says it too, and the card says that the hub waits`, async () => {
    const at = await page(root, { ...LEFT, lang });
    assert.equal(at.rows.length, 1, "exactly one to-do");
    assert.match(at.rows[0], new RegExp(`^<li class="tn-end"><span class="stub"><b>01</b><small>${W.kind}</small>`));
    for (const part of [W.text, `<a class="opt end-go" href="closing.html">${W.open}</a>`, W.chat]) assert.equal(count(at.rows[0], part), 1, part);
    assert.deepEqual([at.next, at.stages[2]], [[W.next, "1"], ["end", "a", "closing.html", W.kind, W.tab]]);
    assert.deepEqual([W.waits, W.closes].map(part => at.html.includes(part)), [true, false], "nothing says that the hub closes by itself");
    // The answer is given on the page only while the sync takes one there: its live.js then names what it asks (asked), and lists an answer that is out.
    const out = { id: "a", at: 1, kind: "close", ref: "close" }, old = new Date(Date.now() - 600000).toISOString();
    for (const [why, live, how] of [["it takes them", { asked: "h" }, "here"], ["they are out", { asked: "h", answers: [out] }, "sent"], ["an older sync", {}, "chat"], ["a sync that stopped", { asked: "h", at: old }, "chat"], ["no way to send", { asked: "h", walk: null }, "chat"], ["they are out, and no way to send", { asked: "h", walk: null, answers: [out] }, "sent"], ["they are out, and a sync that stopped", { asked: "h", at: old, answers: [out] }, "chat"]]) {
      const row = (await page(root, { ...LEFT, lang }, { ...session("waiting"), ...live })).rows.find(r => r.startsWith('<li class="tn-end">'));
      assert.deepEqual(["here", "sent", "chat"].filter(k => row.includes(W[k])), [how], why);
    }
    const gone = session("stalled"); gone.hubSession.cause = "gone"; // over the to-do that leads to the page, one asks for a new session
    assert.deepEqual((await page(root, { ...LEFT, lang }, gone)).rows.map(r => [W.gone, W.text].map(part => r.includes(part))), [[true, false], [false, true]]);
    const both = await page(root, { ...LEFT, lang, ask: "x", needs: [{ text: "Log in" }] });
    assert.deepEqual([both.rows.length, both.rows[0].includes(W.text), both.next], [2, true, [W.next, "2"]], "it stands before what else waits, and an ask beside it adds no row");
    assert.deepEqual([count(both.html, '<button type="button" class="tn-end" data-to="0"'), count(fs.readFileSync(path.join(ROOT, root, DASHBOARD), "utf8"), ".td-nav .tn-end { --k: #85dfa1; }")], [1, 1], "its chip on the rail has the green of its stub");
    assert.doesNotMatch((await page(root, { ...LEFT, ...PARKED, lang })).rows[0], /모두 병합|Every PR is merged/, "a hub that closes early has a parked one");
    // Without the field, once nothing waits any more, and after the close.
    for (const [why, o, tab, closes] of [["no field", { closing: undefined }, ["", "span", "", W.kind, W.later], true], ["answered", { closing: { left: 0 } }, ["end", "a", "closing.html", W.kind, ""], true], ["closed", { closed: true }, ["end", "a", "closing.html", W.kind, W.done], false], ["closed with nothing to decide", { closed: true, closing: { left: 0 } }, ["end", "a", "closing.html", W.kind, W.done], false],
      ["a field of another form", { closing: { left: "<b>" } }, ["", "span", "", W.kind, W.later], true]]) {
      const off = await page(root, { ...LEFT, lang, ...o });
      assert.deepEqual([off.rows, off.next, off.stages[2], off.html.includes(W.waits), off.html.includes(W.closes)], [[], [], tab, false, closes], why);
    }
  });

  for (const [lang, W] of Object.entries(WORDS)) test(`${name}, ${lang}: while the hub hands over, and when the new session did not take it, the one to-do and the tab say what the closing page says, and lead there`, async () => {
    const ON = { left: 0, then: "go-on" }, line = "/vera-canary:hub f-next", why = "It stands at a <sign-in>.", FAILED = { ...ON, session: "failed", line, why }, own = fs.readFileSync(path.join(ROOT, root, "skills/hub/pages/closing.html"), "utf8");
    const see = async (closing, live, more) => { const at = await page(root, { ...DONE, lang, closing, ...more }, { ...session("waiting"), ...live }); return { ...at, row: at.rows.find(r => r.startsWith('<li class="tn-end">')) || "", tab: at.stages[2] }; };
    for (const [k, closing] of [["write", ON], ["opening", { ...ON, session: "opening", line }], ["taken", { ...ON, session: "taken", line }], ["failed", FAILED]]) {
      const at = await see(closing), failed = k === "failed";
      assert.deepEqual([at.rows.length, at.next, at.tab], [1, [W.hand[k], "1"], ["end", "a", "closing.html", W.kind, W.tabs[+failed]]], k);
      for (const part of [W.hand[k], `<a class="opt end-go" href="closing.html">${W.open}</a>`]) assert.equal(count(at.row, part), 1, `${k}: ${part}`);
      assert.ok(own.includes(`["${W.hand[k]}"`), "in the words of the closing page");
      assert.deepEqual([at.row.includes(W.runs), at.row.includes("It stands at a &lt;sign-in&gt;."), at.html.includes(W.stands), at.html.includes(W.closes)], [!failed, failed, failed, !failed], k);
    }
    const old = new Date(Date.now() - 600000).toISOString(), out = { id: "a", at: 1, kind: "handover", ref: "handover", option: "again" };
    for (const [what, live, how] of [["the sync takes a word", { failed: "1.0" }, "here"], ["the word is out", { failed: "1.0", answers: [out] }, "sent"], ["an older sync", {}, "chat"], ["a sync that stopped", { failed: "1.0", at: old }, "chat"], ["no way to send", { failed: "1.0", walk: null }, "chat"]]) { const { row } = await see(FAILED, live); assert.deepEqual(Object.keys(W.word).filter(k => row.includes(W.word[k])), [how], what); }
    for (const [what, closing, more, small] of [["it only closes", { left: 0, then: "close" }, {}, ""], ["closed, and gone on", { ...ON, session: "taken", line }, { closed: true }, W.done]]) { const at = await see(closing, {}, more); assert.deepEqual([at.rows, at.tab[4]], [[], small], what); }
  });

  test(`${name}: the tabs are drawn again only when they change, so a link under the pointer or the focus stays`, async () => {
    const at = await page(root, LEFT), drawn = at.tabs.innerHTML;
    assert.ok(drawn);
    at.tabs.innerHTML = "kept";
    await at.p.tick();
    assert.equal(at.tabs.innerHTML, "kept");
    at.p.set({ state: { ...LEFT, closed: true } });
    await at.p.tick();
    assert.match(at.tabs.innerHTML, /Report/);
  });

  test(`${name}: the three tabs are the same on the dashboard and on the closing page, from one sheet, and the strip of the channel stands beside them on both`, async t => {
    const template = fs.readFileSync(path.join(ROOT, root, "skills/hub/pages/closing.html"), "utf8"), dashboard = fs.readFileSync(path.join(ROOT, root, DASHBOARD), "utf8");
    const report = JSON.stringify({ feature: "F", lead: "L", span: { began: "", merged: null }, ...Object.fromEntries(["items", "other", "care", "followUps", "settled", "alone", "noCi", "specChanges", "offBaseline", "kept", "checks", "stalls"].map(k => [k, []])) });
    for (const lang of ["ko", "en"]) {
      const dir = temp(t, { "state.js": state({ lang }), "report.json": report, "start-page.html": "", "dashboard.html": "" }), tabs = { innerHTML: "" };
      assert.deepEqual(run("pages.cjs", dir, "closing"), [0, "ok: closing.html\n"]);
      const built = fs.readFileSync(path.join(dir, "closing.html"), "utf8");
      await draw(path.relative(ROOT, path.join(dir, "closing.html")), { early: html => html.match(/<script id="vw-first">([\s\S]*?)<\/script>/)[1], parts: { tabs, report: { textContent: built.match(/id="report">([\s\S]*?)<\/script>/)[1] } } });
      const here = (await page(root, { ...DONE, lang, closing: { left: 0 } }, { pages: { start: true, dashboard: true, closing: true } })).stages, there = stages(tabs.innerHTML);
      assert.equal(here.length, 3);
      assert.deepEqual(here.map(s => s.slice(3)), there.map(s => s.slice(3)), "the names, in one order, and what stands small beside them");
      assert.deepEqual([here, there].map(all => all.map(s => [s[0], s[2]])), [[["", "start-page.html"], ["on", ""], ["end", "closing.html"]], [["", "start-page.html"], ["", "dashboard.html"], ["on", ""]]], "each leads to the two others and marks its own");
    }
    const nav = '<nav class="ph"><ol id="tabs"></ol>', own = template.match(/<style id="closing">[\s\S]*?<\/style>/)[0];
    assert.deepEqual([dashboard, template].map(html => count(html, nav)), [1, 1]);
    assert.deepEqual([count(dashboard, "\nnav.ph { display: flex;"), /\.ph\b/.test(own)], [1, false], "the closing page takes the sheet from the dashboard and has no rule of its own for them");
    // The strip holds the update's button and note too (live.js update): the button keeps its sign, and the note its words that break and, on a narrow page, its width.
    for (const rule of [".ph #vc > i { display: none; }", ".ph .up-note { white-space: normal; }", "@media (max-width: 35em) { .ph .up-note { left: 8px; right: 8px; } }", '@media (max-width: 28.75em) { html[data-view="l"] .ph > ol > li > * { font-size: .875rem; } }']) assert.ok(dashboard.includes(rule), rule);
    assert.doesNotMatch(dashboard.match(/\nnav\.ph \{[\s\S]*?<\/style>/)[0], /\.ph (?!\{|> ol\b|:is\(#vc|#vc|\.up-note)/, "no rule of the tabs reaches the steps in that note");
    assert.match(dashboard, /<script id="ph-mark">[^<]*\.append\(document\.getElementById\("vc"\)/, "the name and the version of a preview move beside the tabs");
  });

  test(`${name}: statecheck.cjs takes the field only as a number of decisions, and beside an open hub's items only when all are merged`, t => {
    const check = o => run("statecheck.cjs", temp(t, { "state.js": state({ ...LEFT, ...o }) }));
    for (const [why, o] of [["it waits", {}], ["a parked item", PARKED], ["answered", { closing: { left: 0 } }], ["closed", { closed: true }], ["an ask, whose to-do the page lists", { ask: "The three things that are left." }]]) {
      const [code, out] = check(o);
      assert.deepEqual([code, out.startsWith("ok:"), out.includes("warn: ask")], [0, true, false], `${why}: ${out}`);
    }
    for (const closing of [3, null, [], {}, { left: -1 }, { left: 1.5 }, { left: "3" }]) {
      const [code, out] = check({ closing });
      assert.deepEqual([code, out.includes(`problem: closing: it is ${JSON.stringify(closing)}, not { left: <how many decisions wait for the developer> }`)], [2, true], out);
    }
    const [code, out] = check({ lanes: [lane(job("N1", "merged"), job("N2", "active"))] });
    assert.deepEqual([code, out.includes('problem: N2: status is "active", not "merged" while closing stands: take closing out before work goes on')], [2, true], out);
  });

  test(`${name}: doctor.cjs asks nobody to resume a hub that waits for the developer's decisions, and names the page instead`, t => {
    const top = temp(t, { "a/state.js": state({ ...LEFT, ...PARKED }), "b/state.js": state({ ...LEFT, closing: { left: 0 } }) }), at = path.join(top, "a"), old = new Date(Date.now() - 30 * 86400000);
    for (const hub of ["a", "b"]) fs.utimesSync(path.join(top, hub, "state.js"), old, old);
    const said = run("doctor.cjs", "--claude-home", path.join(top, "a"), top)[1].split("\n").filter(l => !l.includes("templates"));
    assert.deepEqual(said.filter(l => l.includes(`${at}:`)), [`note: ${at}: the hub is at its close, and 3 decisions wait for the developer on closing.html: it closes once they are answered in its session`]);
    assert.ok(said.some(l => l.startsWith(`warn: ${path.join(top, "b")}: every one of its 2 items is merged and the hub is not closed`)), "one whose answer came is still to be finished");
  });

  test(`${name}: on the Claude app the sync serves the closing page of a hub that waits, and not the data beside it`, { timeout: 120000 }, async t => {
    const dir = temp(t, { "state.js": state({ ...LEFT, runtime: "claude-app" }), "closing.html": "<p>closing</p>", "report.json": "{}", "transcripts/.keep": "" });
    fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), path.join(dir, "sync.cjs"));
    const kid = spawn(process.execPath, [path.join(dir, "sync.cjs")], { stdio: "ignore", env: { ...process.env, VERA_CYCLE_MS: "100", VERA_TRANSCRIPTS: path.join(dir, "transcripts"), VERA_UPDATE_CHECK: "0" } });
    atEnd(t, async () => { kid.kill("SIGKILL"); await until("the sync to exit", () => kid.exitCode !== null || kid.signalCode !== null); });
    const port = await until("the port", () => { try { return Number(fs.readFileSync(path.join(dir, "sync.port"), "utf8")); } catch { return 0; } }), ask = async file => { const r = await fetch(`http://127.0.0.1:${port}/${file}`); return [r.status, await r.text()]; };
    assert.deepEqual([await ask("closing.html"), (await ask("report.json"))[0], kid.exitCode], [[200, "<p>closing</p>"], 404, null]);
  });

  test(`${name}: the hub's steps put the question before the close, name what does not wait, and ask nothing twice`, () => {
    const text = file => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8"), close = text("references/cleanup.md").split("\n## Closing the hub\n")[1], wait = close.indexOf("**A hub that waits.**");
    assert.ok(wait > close.indexOf("\n2. ") && wait < close.indexOf("\n3. "), "it stands before the step that closes");
    const rule = close.slice(wait, close.indexOf("\n3. "));
    for (const part of ["write `closing: { left: <n> }` into `state.js`", "ask the question of step 5", "no entry in `decisions` and no row in `needs`", "end your turn", "`closing: { left: 0, then: ", "only then go on with step 3", // the order
      "Nothing to decide", "with `closing: { left: 0 }` in the edit that sets `closed: true`", // what does not wait
      "`cannot build:`", "write no `closing`", // no page
      "After a compaction or a resume", "build nothing again", "ask nothing again and go on waiting", "neither the chat nor `log` shows that the question was asked", "a `log` line that says you ask"]) assert.ok(rule.includes(part), part);
    // A hub whose spec.md held the choice "every question goes through the dashboard's to-dos" wrote a decision and no `closing`: the step itself says that this choice is met.
    for (const part of ["whatever a standing choice in `spec.md` or an answered decision says about where questions are asked", "beside `closing` or in its place", "one that sends every question to the dashboard's to-dos is met by this to-do", "its answer is given on that page or in this chat, with the same effect", "ask the question of step 5 in a plain message, as every product decision"]) assert.ok(rule.split("\n")[0].includes(part), part);
    assert.ok(!rule.includes("question menu"), "the plain message is no matter of a choice");
    assert.match(text("references/staging.md").split("\n## Closing a stage\n")[1].split("\n")[1], /as every hub does.*while `closing` still waits/);
    assert.match(text("references/claude-app.md"), /While `closing` holds the hub open, link the closing page and the walkthroughs through the server/);
    assert.match(text("templates/state.js"), /^ {2}\/\/ closing: \{ left: 3 \}: /m);
  });

  test(`${name}: the hub's steps ask by the options of the report, write the answer down with the script before it sets anything off, and start no work`, () => {
    const text = file => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8"), close = text("references/cleanup.md").split("\n## Closing the hub\n")[1], [report, ask] = [close.slice(close.indexOf("\n4. "), close.indexOf("\n5. ")), close.slice(close.indexOf("\n5. "), close.indexOf("\n6. "))];
    const has = (where, ...parts) => { for (const part of parts) assert.ok(where.includes(part), part); };
    has(close.match(/\n   - \*\*When the answer comes\*\*.*/)[0], "One given on the page wakes you as every page answer does", "with the script, as step 5 says", "Then write it into `log` and set `closing: { left: 0, then: ", "mark a page's answer");
    has(close.match(/\n   - \*\*After a compaction or a resume\*\* with `closing`.*/)[0], "an answer of the page that `--feedback` lists");
    has(report, "While the hub waits, the developer answers on it what step 5 asks, one follow-up at a time or as recommended for one, a group or all that is left", "in every other case it is to read, and says why");
    assert.doesNotMatch(close, /The page is to read only|takes none yet/, "no step says that the page takes no answer");
    has(report, "A hub that waited gave it with its question", "The question of step 5 goes by them");
    has(ask, "what becomes of each", '"as recommended" is an answer too', "by the `recommend` of its entry and by nothing else", "report.cjs <hub> --answers - <<'EOF'\n", "copied from their message, never reworded", "`title` and `option` are the words of the report", "`--answers <id>`", "stays unanswered, which is never a yes", "Read each `note` before you go on", "handled as the same words in the chat", "Say so in one sentence", "file nothing");
    assert.doesNotMatch(ask, /'\\''/, "no quoting of the shell to go round");
    assert.doesNotMatch(report + ask, /do not put them to the developer|first two groups, by their numbers|which of them to file/, "one question, and one recommendation");
    const row = text("references/walkthrough.md").split("\n").find(l => l.startsWith("| `close` |"));
    has(row || "", "Sent once, by a closing button of the window that the button at the foot of the closing page opens", '[cleanup.md](cleanup.md), "Closing the hub", "When the answer comes"', "With `stale`", "approves nothing else", "`by` is `recommended` where they took the recommendation as it stands, which is an answer as any other");
    assert.doesNotMatch(row, /No page sends it/);
    has(text("references/dashboard.md").split("\n").find(l => l.startsWith("| **The stages of the hub**")), "says that the answer is given on that page while the sync takes one there, and else in the chat");
    assert.match(text("references/dashboard.md"), /^The wait for decisions at your close makes you `late` only once your session is gone, and `stalled` 13 minutes after it went: [^\n]*the closing page[^\n]*$/m);
    has(text("references/claude-app.md").split("\n").find(l => l.startsWith("- **A hub that waits at its close.**")), "The answer is given there as on the dashboard", "`file://`, it takes none");
    has(text("references/doctor.md").split("\n").find(l => l.startsWith("| Nothing to do now |")), "An open hub that waits at its close");
  });
}
