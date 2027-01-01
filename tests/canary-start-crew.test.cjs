"use strict";
// start-page: which agent does the work and how many work at once. `startcrew.cjs` writes both questions from what `startfacts.cjs` and `ceiling.cjs` say of this computer, and the developer answers them on the page. The agents are
// stand-ins on PATH that the copy's real startfacts.cjs asks, and the cores, the memory and the other hubs are given from outside. The page is the packaged one, over the copy's real `startserve.cjs`. How it looks is seen in a browser.
require("./git-env.cjs");
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { copies } = require("./channel.cjs"), { FACTS, question, level, form, text, one, hub: folder, open } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), GIT = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), script = (root, name) => path.join(ROOT, root, "skills/hub/scripts", name);
const starts = (...ids) => `echo '${JSON.stringify({ result: { agents: ids.map(id => ({ id })) } })}'`, IN = "echo '{\"loggedIn\":true}'", OUT = "echo '{\"loggedIn\":false}'; exit 1", BAD = "echo what; exit 1";
// What orca, claude and codex say, how each of the two agents then stands, and which one is recommended to a hub that runs on Claude Code.
const AGENTS = {
  "both are ready": [starts("claude", "codex"), IN, "echo 'Logged in using ChatGPT'", ["ready", "ready"], "Claude Code"], "one is not installed": [starts("claude"), IN, null, ["ready", "missing"], "Claude Code"],
  "one is not signed in": [starts("claude", "codex"), IN, "echo 'Not logged in'; exit 1", ["ready", "signed-out"], "Claude Code"], "the hub's own is not signed in": [starts("claude", "codex"), OUT, "echo 'Logged in using ChatGPT'", ["signed-out", "ready"], "Codex"],
  "the hub's own could not be read": [starts("claude", "codex"), BAD, "echo 'Logged in using ChatGPT'", ["unread", "ready"], "Codex"], "none can work": [starts("claude"), OUT, null, ["signed-out", "missing"], ""], "one could not be read": [starts("claude", "codex"), IN, BAD, ["ready", "unread"], "Claude Code"], "neither could be read": [BAD, BAD, BAD, ["unread", "unread"], "Claude Code"],
};
// The computer: the cores, the memory vm_stat gives, or null where it fails, and how many work in another hub. Then what sets the number, and a word of it in each language. 4 is the most for one hub, 1 is always there.
const ROOM = { "the cores": [{ cores: 12 }, 4, 6, "12"], "the memory": [{ gb: 5 }, 2, 2, "5"], "the other hubs": [{ other: 3 }, 3, 3, "3"], "the cores of a small one": [{ cores: 8 }, 4, 4, "8"], "the memory, with none left": [{ gb: 2 }, 1, 1, "2"] };
const S = {
  ko: { state: { ready: "로그인되어 있습니다", "signed-out": "로그인이 필요합니다", missing: "설치되어 있지 않습니다", unread: "확인하지 못했습니다", barred: "Claude 앱에서는 쓸 수 없습니다" }, auto: "자동", most: n => `최대 ${n}명`, now: n => `지금은 ${n} 명`, by: { cores: "코어", memory: "메모리", hubs: "다른 허브" }, noMemory: "메모리는 읽지 못해", noCause: "무엇이 이 수를 정했는지는 읽지 못했습니다", noNow: "지금 인원은 계산하지 못했습니다", over: n => `${n}명보다 많`, ask: "정해 주세요", none: "쓸 수 있는 에이전트가 없습니다", at: n => `한 번에 최대 ${n}명`, autoAt: n => `인원은 자동, 지금은 ${n}명`, where: n => `아래 ${n}번`, tag: "허브 권장", took: "추천대로", again: ["작업자를 시작할 때마다", "시작할 때"] },
  en: { state: { ready: "signed in", "signed-out": "not signed in", missing: "not installed", unread: "could not be read", barred: "not on the Claude app" }, auto: "Automatic", most: n => `At most ${n}`, now: n => `now ${n}`, by: { cores: "cores", memory: "memory", hubs: "other hub" }, noMemory: "memory could not be read", noCause: "What set this number could not be read", noNow: "could not be worked out", over: n => `more than the ${n} `, ask: "To decide", none: "No agent can be used", at: n => `At most ${n} at once`, autoAt: n => `Automatic, ${n} now`, where: n => `uestion ${n} below`, tag: "Recommended", took: "as recommended", again: ["before each worker starts", "when it starts"] } };

let dir, home, stub, made = 0; const READ = {}; // by copy and case, the agents as startfacts.cjs of that copy prints them
before(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-crew-"))); home = path.join(dir, "home"); stub = path.join(dir, "stub.cjs");
  for (const d of ["home", "app", "room"]) fs.mkdirSync(path.join(dir, d));
  const git = (...a) => execFileSync(GIT, ["-C", path.join(dir, "app"), ...a]); git("init", "-q"); git("remote", "add", "origin", "https://github.com/acme/app.git");
  fs.writeFileSync(path.join(dir, "stand-in"), '#!/bin/sh\n. "$0.body"\n', { mode: 0o755 }); // one file for all: macOS looks at each new program once, which takes long
  const stand = (bin, name, body) => { fs.linkSync(path.join(dir, "stand-in"), path.join(bin, name)); fs.writeFileSync(path.join(bin, `${name}.body`), `${body}\n`); };
  stand(path.join(dir, "room"), "vm_stat", 'test "$VM" = null && exit 1\necho "$VM"');
  fs.writeFileSync(stub, 'const os = require("node:os"), n = Number(process.env.CORES); os.cpus = () => { if (!n) throw Error("no cores"); return Array(n).fill({}); }; Object.defineProperty(process, "platform", { value: "darwin" }); const M = require("node:module"), load = M._load, [from, to] = JSON.parse(process.env.SAYS); M._load = (...a) => { const real = load(...a); return from && /ceiling\\.cjs$/.test(a[0]) ? { ceiling: hub => { const r = real.ceiling(hub); if (!r.line.includes(from)) throw Error(r.line); return { ...r, line: r.line.replace(from, to) }; } } : real; };\n');
  await Promise.all(copies(NAME).flatMap(({ root }) => Object.entries(AGENTS).map(async ([what, [orca, claude, codex]], i) => {
    const bin = path.join(dir, `bin${i}${root && "c"}`); fs.mkdirSync(bin);
    for (const [name, body] of Object.entries({ git: `exec '${GIT}' "$@"`, orca, claude, codex })) if (body) stand(bin, name, body);
    const out = await new Promise((done, no) => execFile(process.execPath, [script(root, "startfacts.cjs"), path.join(dir, "app")], { env: { PATH: bin, HOME: home, VERA_UPDATE_CHECK: "0", STARTFACTS_TIMEOUT_MS: "60000" } }, (e, out) => e ? no(e) : done(out)));
    READ[root + what] = JSON.parse(out).agents;
  })));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Runs a script of the copy on a computer with that room, for a hub folder beside another hub. says: what stands in the line of ceiling.cjs, and what to put there.
function on({ cores = 12, gb = 32, other = 0, says = ["", ""] } = {}, root, name, ...args) {
  const at = path.join(dir, `w${made++}`), mine = path.join(at, "app", "_hub", "mine"), them = path.join(at, "app", "_hub", "them"), items = Array.from({ length: other }, (_, i) => `A${i}`), now = new Date().toISOString(), pages = n => Math.round(n * 2 ** 30 / 16384);
  for (const d of [mine, them]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(them, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, workers: items.map(item => ({ item, tone: "active" })) })};`); fs.writeFileSync(path.join(them, "live.js"), `window.HUB_LIVE = ${JSON.stringify({ at: now, workers: Object.fromEntries(items.map(i => [i, { at: now }])) })};`);
  const VM = gb === null ? "null" : `(page size of 16384 bytes)\nPages free: ${pages(gb)}.\nFile-backed pages: 0.\nPages purgeable: 0.`;
  const r = spawnSync(process.execPath, ["-r", stub, script(root, name), mine, ...args], { encoding: "utf8", env: { ...process.env, HOME: home, PATH: path.join(dir, "room") + path.delimiter + process.env.PATH, CORES: String(cores), VM, SAYS: JSON.stringify(says) } });
  return { code: r.status, said: r.stdout.trim(), err: r.stderr, files: fs.readdirSync(mine) };
}
// Both questions as startcrew.cjs prints them, and a whole start with them: the level, these two, what a merge sets off, and one of what is made.
const facts = (root, what = "both are ready") => ({ ...FACTS, agents: READ[root + what] });
function crew(root, lang, { room, agents, runtime = "orca", on: runs = "claude" } = {}) {
  const file = path.join(dir, `facts${made++}.json`); fs.writeFileSync(file, JSON.stringify(facts(root, agents)));
  const r = on(room, root, "startcrew.cjs", file, lang, runtime, runs); assert.deepEqual([r.code, r.err, r.files], [0, "", []], r.said); const both = JSON.parse(r.said); assert.deepEqual(both.map(q => q.id), ["worker-agent", "worker-count"]); return both;
}
const start = (root, lang, o = {}) => ({ lang, runtime: o.runtime || "orca", facts: facts(root, o.agents), questions: [level(lang), ...crew(root, lang, o), question("merge", "settings", { bulk: false }), question("built", "made")] });
const show = async (t, root, lang, o) => { const h = folder(t, root, start(root, lang, o)); return [h, await open(h, { protocol: o?.runtime === "claude-app" ? "http:" : "file:" })]; };
// The fact of the workers at the top: its value, what is said of it, its look, and what else it can say, which is drawn unseen in the same place so that nothing below moves when it changes.
const fact = at => { const all = at.p.html().split(/<div class="vf(?=[ "])/)[3], HELD = /<div aria-hidden="true">(.*?)<\/div>/g, f = all.replace(HELD, ""); return { held: [...all.matchAll(HELD)].map(m => text(m[1])), value: one(f, /<b>(.*?)<\/b>/), notes: [...f.matchAll(/<span>(.*?)<\/span>/g)].map(m => text(m[1])).join(" · "), look: f.match(/^([^"]*)"/)[1].trim() }; };
// Every option of a question as it is drawn while it takes an answer: what it says, whether it can be pressed, and its look.
const opts = li => [...li.matchAll(/<button type="button" class="((?:opt|cn-b)[^"]*)"([^>]*)>([^]*?)<\/button>/g)].map(([, look, a, inside]) => ({ look: look.split(" ").slice(1).join(" "), k: a.match(/data-do="pick" data-k="(\d)"/)?.[1], dead: / disabled/.test(a), says: text(`${a.match(/aria-label="(.*?)"/)?.[1] || ""} ${inside}`) }));
// Everything decided but these two, which are given as [what, k], and sent: the saved answers by their id.
async function sent(h, at, ...presses) {
  await at.press(1, "pick", 1); for (const [n, what, k] of presses) await at.press(n, what, k); await at.press(4, "pick", 1); if (at.now()[4] === "open") await at.press(5, "pick", 1); await at.press(0, "end"); await at.press(0, "send");
  return Object.fromEntries(h.list()[0].answers.map(({ id, ...a }) => [id, a]));
}

for (const { name, root } of copies(NAME)) for (const [lang, W] of Object.entries(S)) {
  const it = (title, fn) => test(`${name}, ${lang}: ${title}`, fn);

  for (const [what, [, , , states, recommend]] of Object.entries(AGENTS)) it(`the agents, where ${what}: each stands there as it was read, and the fact at the top says the same`, async t => {
    const [q] = crew(root, lang, { agents: what });
    assert.deepEqual([q.id, q.options.map(o => [o.agent, o.name, o.state]), q.recommend, q.words, q.bulk], ["worker-agent", [["claude", "Claude Code", states[0]], ["codex", "Codex", states[1]]], recommend, true, !!recommend]);
    const [, at] = await show(t, root, lang, { agents: what }), dead = states.map(s => ["missing", "signed-out"].includes(s)); at.p.press({ ".dz": { dataset: { n: "2" } }, ".ask-q": {} }); const all = opts(at.li(2));
    assert.deepEqual(all.map(o => [o.dead, o.k, o.look.includes("off")]), dead.map((d, k) => [d, d ? undefined : String(k), d]), "one that cannot work has no press of its own");
    for (const [k, o] of all.entries()) assert.ok(o.says.includes(W.state[states[k]]) && o.says.includes(W.tag) === (q.options[k].name === recommend), o.says), assert.equal(q.options[k].text.includes(W.state.unread), states[k] === "unread", q.options[k].text);
    const f = fact(at); assert.deepEqual([f.value, f.look], recommend ? [W.ask, "vf-ask"] : [W.none, "vf-w"]);
    for (const [k, s] of states.entries()) assert.equal(f.notes.includes(`${q.options[k].name}: ${W.state[s]}`), s !== "ready", f.notes);
    if (states.includes("unread")) assert.ok(f.notes.endsWith(READ[root + what].why), "and why it was not read");
  });

  it("an agent that cannot work is not chosen by a press, by the recommendation or by a press on several, and the server refuses a request made by hand", async t => {
    const [h, at] = await show(t, root, lang, { agents: "one is not signed in" }); at.p.press({ ".dz": { dataset: { n: "2" } }, ".ask-q": {} });
    assert.doesNotMatch(at.li(2), /class="opt[^"]*off[^"]*"(?! disabled)/, "a button that is off takes neither the pointer nor the keyboard");
    const { port, token, asked } = h.live(), { questions } = JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")), send = async (option, by) => { const r = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", headers: { origin: "null" }, body: JSON.stringify({ token, asked, answers: questions.map(q => ({ id: q.id, option: q.id === "worker-agent" ? option : q.recommend, by: q.id === "worker-agent" ? by : "self", text: "" })) }) }); return [r.status, await r.json()]; };
    for (const by of ["self", "recommended", "bulk"]) assert.deepEqual(await send("Codex", by), [409, { why: "option", id: "worker-agent" }], by);
    assert.deepEqual(h.saved(), []); assert.equal((await send("Claude Code", "self"))[0], 201);
    const [n, none] = await show(t, root, lang, { agents: "none can work" }); await none.press(0, "all");
    assert.deepEqual([none.now()[1], none.li(2).includes('data-do="rec"'), none.alone()[0].includes("2 ")], ["", false, true], "with none there is nothing to take, and the question stays open");
    await none.press(1, "pick", 1); await none.press(4, "pick", 1); await none.press(0, "end"); assert.deepEqual([none.focus.at(-1), none.dlg.opened, n.saved()], ['[data-n="2"] .ask-q', 0, []], "the page's own button leads there and starts nothing");
  });

  it("on the Claude app, where every worker is a Claude Code session, Codex stands there with that reason", async t => {
    const [h, at] = await show(t, root, lang, { runtime: "claude-app" }); at.p.press({ ".dz": { dataset: { n: "2" } }, ".ask-q": {} });
    assert.deepEqual(opts(at.li(2)).map(o => o.dead), [false, true]); assert.ok(opts(at.li(2))[1].says.includes(W.state.barred)); assert.equal((await sent(h, at, [2, "pick", 0], [3, "pick", 0]))["worker-agent"].agent, "claude");
  });

  it("a hub that runs on Codex is recommended Codex, and each reason says what it rests on", () => {
    const why = o => crew(root, lang, o)[0].why, all = [why({}), why({ agents: "the hub's own is not signed in" }), why({ agents: "none can work" }), why({ agents: "neither could be read" })];
    assert.equal(crew(root, lang, { on: "codex" })[0].recommend, "Codex"); assert.equal(why({ on: "codex" }), all[0], "the same reason for either"); assert.equal(new Set(all).size, 4, all.join("\n"));
  });

  for (const [by, [room, now, carries, word]] of Object.entries(ROOM)) it(`how many, where ${by} set it: "${W.auto}" shows the number ceiling.cjs prints and its cause, and a number above what the computer carries is dashed and says so`, async t => {
    const line = on(room, root, "ceiling.cjs").said, [, q] = crew(root, lang, { room }), [h, at] = await show(t, root, lang, { room }), kind = by.includes("cores") ? "cores" : by.includes("memory") ? "memory" : "hubs";
    assert.equal(Number(line.match(/^ceiling: (\d+); set by/)[1]), now, line);
    assert.deepEqual([q.id, q.now, q.carries, q.recommend, q.options.map(o => [o.count, o.name])], ["worker-count", now, carries, W.auto, [["auto", W.auto], ...[1, 2, 3, 4, 5].map(n => [n, W.most(n)])]]);
    assert.ok(q.cells[0].text.includes(W.by[kind]) && q.cells[0].text.includes(word) && q.cells[0].name.includes(now), JSON.stringify(q.cells));
    at.p.press({ ".dz": { dataset: { n: "3" } }, ".ask-q": {} }); const [auto, ...many] = opts(at.li(3));
    assert.ok(auto.says.includes(W.now(now)) && auto.says.includes(W.tag), auto.says);
    assert.deepEqual(many.map(o => [o.dead, o.k, o.look.includes("far"), o.says.includes(W.over(carries))]), [1, 2, 3, 4, 5].map(n => [false, String(n), n > carries, n > carries]));
    for (const [n, k] of [[Math.min(5, carries), 0], [5, 1]]) { if (k) await at.press(3, "redo"); await at.press(3, "pick", n); assert.match(at.now()[2], new RegExp(`^${W.most(n)} `)); } // at what it carries, then above
    assert.deepEqual((await sent(h, at, [2, "pick", 0]))["worker-count"], { option: W.most(5), by: "self", text: "", count: 5 }, "saved as it was chosen");
  });

  it("what could not be worked out is said: a memory that was not read decides nothing, and without a number none is shown, none is dashed and each can still be chosen", async t => {
    const [, half] = crew(root, lang, { room: { gb: null } }); assert.deepEqual([half.now, half.cells.length, half.cells[1].mark, half.cells[1].text.includes(W.noMemory)], [4, 2, "none", true]);
    for (const says of [["the cores", "the battery"], ["the cores", "constructor"], ["half of 12 cores", "twelve cores, halved"], ["; set by", ", because of"]]) { const [, q] = crew(root, lang, { room: { says } }); assert.deepEqual([q.now, q.carries, q.cells.length, q.cells[0].mark, q.cells[0].text.startsWith(W.noCause)], [4, 6, 1, "none", true], `${says}: ${q.cells[0].text}`); } // a word it does not know takes the reason and leaves the number
    const [h, at] = await show(t, root, lang, { room: { cores: 0 } }), { questions } = JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")); at.p.press({ ".dz": { dataset: { n: "3" } }, ".ask-q": {} }); const [auto, ...many] = opts(at.li(3));
    assert.deepEqual([questions[2].now, questions[2].carries, many.some(o => o.look.includes("far")), many.every(o => o.k)], [null, null, false, true]); assert.ok(auto.says.includes(W.noNow) && !/\d/.test(auto.says), auto.says);
    assert.deepEqual((await sent(h, at, [2, "pick", 0], [3, "pick", 0]))["worker-count"], { option: W.auto, by: "self", text: "", count: "auto" }); assert.ok(!/null|undefined/.test(text(at.p.html())));
  });

  it("one press answers, all as recommended takes both and leaves the level and the merge question, and a script reads the agent and the number without the words of a language", async t => {
    const [h, at] = await show(t, root, lang, { room: { gb: 5 } });
    await at.press(0, "all"); assert.deepEqual([at.now(), at.p.posts], [["open", `Claude Code ${W.took}`, `${W.auto} ${W.took}`, "", `That built ${W.took}`], []]);
    await at.press(2, "redo"); await at.press(2, "pick", 1); assert.match(at.now()[1], /^Codex /); await at.press(3, "redo"); at.type(3, "until noon"); await at.press(3, "pick", 1);
    const { "worker-agent": agent, "worker-count": count } = await sent(h, at);
    assert.deepEqual([agent, count, at.p.posts.length], [{ option: "Codex", by: "self", text: "", agent: "codex" }, { option: W.most(1), by: "self", text: "until noon", count: 1 }, 1]);
    const other = await show(t, root, lang); assert.deepEqual(await sent(other[0], other[1], [0, "group", 0]).then(a => [a["worker-agent"].agent, a["worker-count"].count, a["worker-count"].by]), ["claude", "auto", "bulk"]);
  });

  it("the fact at the top and the two answers say the same at every step, and once they are sent", async t => {
    const [h, at] = await show(t, root, lang, { room: { gb: 5 } }), { held } = fact(at), is = (value, look, ...notes) => { const f = fact(at); assert.deepEqual([f.value, f.look], [value, look], f.notes); assert.deepEqual(f.held, held); assert.ok(held.includes(text(`${f.value} ${f.notes}`)), f.notes); for (const n of notes) assert.ok(f.notes.includes(n), `${n} in ${f.notes}`); };
    is(W.ask, "vf-ask", W.where(2), W.where(3)); await at.press(2, "pick", 1); is("Codex", "vf-ask", W.where(3)); await at.press(3, "rec"); is("Codex", "", W.autoAt(2));
    await at.press(3, "redo"); is("Codex", "vf-ask", W.where(3)); await at.press(3, "pick", 4); is("Codex", "", W.at(4)); await at.press(2, "redo"); is(W.ask, "vf-ask", W.where(2), W.at(4)); await at.press(2, "pick", 0); is("Claude Code", "", W.at(4));
    await sent(h, at); is("Claude Code", "", W.at(4)); assert.ok(!at.takes());
  });

  it("each is a group of buttons with a name, folded it says its name and its answer, and to read it is a list", async t => {
    const h = folder(t, root, { ...start(root, lang, { room: { gb: 5 } }), serve: false }), still = await open(h); assert.ok(!still.takes() && [2, 3].every(n => still.li(n).includes('class="ways"'))); assert.ok(text(still.li(3)).includes(W.over(2)), "also there it says which are above");
    const [, at] = await show(t, root, lang); for (const [n, size] of [[2, 2], [3, 6]]) { at.p.press({ ".dz": { dataset: { n: String(n) } }, ".ask-q": {} }); assert.match(at.li(n), /role="group" aria-label="[^"]+"/); assert.equal(opts(at.li(n)).length, size); assert.doesNotMatch(at.li(n), /tabindex/); }
    const { questions } = JSON.parse(fs.readFileSync(h.at("start-page.json"), "utf8")); await at.press(2, "rec"); await at.press(3, "pick", 2);
    for (const n of [2, 3]) assert.equal(one(at.li(n), /class="nm">(.*?)<\/b>/), questions[n - 1].name); assert.match(at.now()[2], new RegExp(`^${W.most(2)} `));
  });

  it("what \"Automatic\" says is what references/splitting.md has the hub do", () => {
    const said = fs.readFileSync(path.join(ROOT, root, "skills/hub/references/splitting.md"), "utf8"), [, q] = crew(root, lang);
    for (const rule of ["The ceiling is worked out once, and the free memory and the other hubs change while you run.", "`startcheck.cjs` reads them at each count and each start", "With no worker of yours at work, one may always start.", "it never lowers the number", "or at any time later, is the ceiling from then on"]) assert.ok(said.includes(rule), rule); for (const words of W.again) assert.ok(q.options[0].text.includes(words), q.options[0].text);
  });
}

for (const { name, root } of copies(NAME)) {
  test(`${name}: startserve.cjs names what does not agree with the facts, and a start without these two questions stands as before`, t => {
    const h = folder(t, root, { serve: false }), good = start(root, "en", { agents: "one is not signed in", room: { gb: 5 } }), [, agent, count] = good.questions, but = (q, more) => ({ ...good, questions: good.questions.map(x => x === q ? { ...q, ...more } : x) }), opt = (q, k, more) => ({ options: q.options.map((o, i) => i === k ? { ...o, ...more } : o) });
    const AGENTS = 'question 2 (worker-agent): its options are not "Claude Code" (claude, ready) and "Codex" (codex, signed-out), in this order and as the facts say', COUNT = 'question 3 (worker-count): its options are not "Automatic" (auto) and "At most 1" (1) to "At most 5" (5), in this order', NOW = "question 3 (worker-count): now and carries are neither two whole numbers, the first not above the second, nor both null";
    for (const [data, says] of [[but(agent, opt(agent, 1, { state: "ready" })), AGENTS], [but(agent, opt(agent, 0, { agent: "gemini" })), AGENTS], [but(agent, { options: agent.options.slice(0, 1) }), AGENTS], [{ ...good, facts: FACTS, questions: but(agent, opt(agent, 1, { state: "missing" })).questions }, AGENTS],
      [but(agent, { recommend: "Codex" }), "question 2 (worker-agent): recommend names an agent that cannot work"], [but(agent, { recommend: "" }), "question 2 (worker-agent): recommend names none of its options"], [but(count, opt(count, 5, { count: 6 })), COUNT], [but(count, { options: count.options.slice(1), recommend: "At most 1" }), COUNT],
      [but(count, { now: 3 }), NOW], [but(count, { now: null }), NOW], [but(count, { carries: "2", now: "2" }), NOW], [but(count, { recommend: "At most 2" }), "question 3 (worker-count): recommend is not \"Automatic\""]]) {
      h.write(data); assert.equal(h.run("startserve.cjs", "--start"), `problem: ${says}`);
    }
    h.write(form({ facts: facts(root) })); assert.equal(h.run("pages.cjs", "start-page"), "ok: start-page.html");
  });

  test(`${name}: startcrew.cjs says how it is used, and names a file of facts it cannot take`, () => {
    const file = path.join(dir, "bad.json"), usage = /^cannot ask: usage: node startcrew\.cjs <hub folder> <facts file> ko\|en orca\|claude-app claude\|codex$/;
    for (const args of [[], [file, "de", "orca", "claude"], [file, "en", "terminal", "claude"], [file, "en", "orca", "gemini"], [file, "en", "orca"]]) { const r = on({}, root, "startcrew.cjs", ...args); assert.equal(r.code, 2); assert.match(r.said, usage); }
    for (const body of ["{", "[]", "{}", '{"form":2,"agents":{}}']) { fs.writeFileSync(file, body); const r = on({}, root, "startcrew.cjs", file, "en", "orca", "claude"); assert.deepEqual([r.code, r.said], [2, "cannot ask: the file does not hold what startfacts.cjs prints"], body); }
  });
}
