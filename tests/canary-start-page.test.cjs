"use strict";
// start-page: before a hub runs, `startserve.cjs` takes what the developer answers on the start page. A case makes a hub folder with the questions of a start,
// runs the script over it as a hub does, and sends over HTTP what the page would send. An answer counts for the questions the page showed, once, and a question
// that was left open is never a yes.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), http = require("node:http"), os = require("node:os"), path = require("node:path"), vm = require("node:vm");
const { spawn, spawnSync } = require("node:child_process");
const { sleep, until, atEnd } = require("./helpers.cjs"), { copies, stableHas, whileExperiment } = require("./channel.cjs"), { form, question, level: levels } = require("./start.cjs");

const NAME = "start-page", ROOT = path.join(__dirname, ".."), script = root => path.join(ROOT, root, "skills/hub/scripts/startserve.cjs");
const ask = (id, names, recommend, more) => question(id, "settings", { ask: `${id}?`, options: names.map(name => ({ name, text: "So it goes." })), recommend, why: "It fits.", ...more });
// The questions of a start, by language: the level, with no words; what a merge sets off; and three that one press may answer together.
const ASKS = {
  en: [levels("en"), ask("merge", ["That is right", "It is not", "I do not know"], "That is right", { bulk: false }), ask("workers", ["Automatic", "At most 2"], "Automatic"), ask("built", ["That is it", "Something is missing"], "That is it"), ask("mail", ["Later", "With it"], "Later")],
  ko: [levels("ko"), ask("merge", ["맞습니다", "다릅니다", "잘 모르겠습니다"], "맞습니다", { bulk: false }), ask("workers", ["자동", "최대 2명"], "자동"), ask("built", ["맞습니다", "빠진 것이 있습니다"], "맞습니다"), ask("mail", ["다음에", "이번에 함께"], "다음에")],
};
const WORDS = { en: 'Only <b>"after"</b> May\n  and \'not\' ~~before~~ & then </script> ', ko: ' 5월 "이후"에만 <b>보냅니다</b>.\n\'그 전\'에는 아닙니다 🌙 \\n' };
// An answer to each, as the page sends them: one they chose, one by the recommendation for that question, one by a press on several, one with their words, and one that is left open.
const give = (lang, ...how) => ASKS[lang].map((q, i) => ({ id: q.id, text: "", ...(how[i] === null ? { open: true } : { option: q.options[how[i][0]].name, by: how[i][1] }) }));
const GIVEN = Object.fromEntries(["en", "ko"].map(lang => { const all = give(lang, [2, "self"], [0, "recommended"], [0, "bulk"], [1, "self"], null); all[3].text = WORDS[lang]; return [lang, all]; }));
const start = (lang = "en", more) => form({ lang, questions: ASKS[lang], ...more });

// A hub folder at its start, in a folder whose name holds a space and a letter outside ASCII. It holds `data` as what is asked.
function hub(t, root, data = start()) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-page-"))), dir = path.join(top, "밤 mode"), at = (...p) => path.join(dir, ...p);
  // A server that outlives its test ends by itself: after a minute with nobody.
  const env = { ...process.env, VERA_CYCLE_MS: "40", VERA_START_NOBODY_MS: "60000" };
  atEnd(t, () => fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.mkdirSync(dir);
  fs.writeFileSync(at("spec.md"), "# Night mode\n");
  const write = what => { fs.writeFileSync(path.join(top, "new"), typeof what === "string" ? what : JSON.stringify(what)), fs.renameSync(path.join(top, "new"), at("start-page.json")); }, files = () => fs.readdirSync(dir).sort(), read = name => fs.readFileSync(at(name), "utf8");
  write(data);
  const run = (...args) => { const r = spawnSync(process.execPath, [script(root), dir, ...args], { encoding: "utf8", env, timeout: 30000 }); return { code: r.status, said: r.stdout + r.stderr }; };
  atEnd(t, () => { if (fs.existsSync(at("start-page.pid"))) run("--stop"); });
  // The same where no ps is found, so that nothing tells whose a process is.
  const blind = (...args) => { const PATH = env.PATH; env.PATH = dir; try { return run(...args); } finally { env.PATH = PATH; } };
  // What a page reads of the server.
  const live = () => { const c = { window: {} }; vm.runInNewContext(read("start-page.js"), c); return JSON.parse(JSON.stringify(c.window.START_PAGE)); };
  // A request as a browser makes it for a page opened as a file; `to` changes it. It gives the status, the reply and its headers.
  const send = (path, body, { headers, ...to } = {}) => new Promise(done => {
    const req = http.request({ host: "127.0.0.1", port: live().port, path, method: body === undefined ? "GET" : "POST", headers: { origin: "null", ...headers }, timeout: 20000, ...to }, res => { let said = ""; res.setEncoding("utf8").on("data", d => { said += d; }).on("end", () => done([res.statusCode, said, res.headers])); });
    req.on("timeout", () => req.destroy(new Error("no reply"))).on("error", e => done([0, JSON.stringify(e.message)])).end(body);
  });
  const post = async (body, to) => { const { token, asked } = live(), [status, said] = await send("/answer", typeof body === "string" ? body : JSON.stringify({ token, asked, answers: GIVEN[data.lang], ...body }), to); return [status, said && JSON.parse(said)]; };
  const saved = () => fs.existsSync(at("answers")) ? fs.readdirSync(at("answers")).sort() : [], list = (...more) => { const { code, said } = run("--feedback", ...more); assert.equal(code, 0, said); return JSON.parse(said); };
  // A wait of the hub, once it runs: whether it still waits, and how it ended.
  const follow = async () => {
    const up = path.join(top, "up.cjs"), got = { code: null, said: "" };
    fs.writeFileSync(up, 'setImmediate(() => process.stderr.write("up")); setTimeout(() => process.exit(9), 300000).unref();');
    const kid = spawn(process.execPath, ["-r", up, script(root), dir, "--feedback", "--follow"], { env, stdio: ["ignore", "pipe", "pipe"] });
    atEnd(t, () => kid.kill("SIGKILL"));
    kid.stdout.on("data", d => { got.said += d; }), kid.on("close", code => { got.code = code; });
    await new Promise(done => kid.stderr.once("data", done));
    return { got, end: async () => { await until("the wait to end", () => got.code !== null); return got; } };
  };
  const ends = pid => until("the server to end", () => !lives(pid));
  return { top, dir, at, env, write, files, read, run, blind, live, send, post, saved, list, follow, ends };
}
const lives = pid => { try { return process.kill(Number(pid), 0); } catch { return false; } };

for (const { name, root } of copies(NAME)) {
  test(`${name}: each thing of start-page.json that does not fit is named, all at once, and no server starts`, t => {
    const h = hub(t, root), [level, merge, workers] = ASKS.en, with3 = more => level.options.map((o, i) => i === 3 ? { ...o, ...more } : o), BROKEN = [ // a question, and what is said of it
      [null, "it is no object"], [{ ...workers, id: "Two words\nproblem: x" }, "id is not made of small letters, digits and hyphens"], [workers], [workers, "another question has its id"],
      [{ ...workers, id: "a", ask: " " }, "ask says nothing"], [{ ...workers, id: "b", options: [] }, "options holds no option, or one without a name", "recommend names none of its options"], [{ ...workers, id: "c", options: [{ name: "Automatic", text: "x" }, { text: "x" }] }, "options holds no option, or one without a name"],
      [{ ...workers, id: "d", options: [{ name: "Automatic", text: "x" }, { name: "Automatic", text: "x" }] }, "two of its options have one name"], [{ ...workers, id: "e", recommend: "automatic" }, "recommend names none of its options"], [{ ...workers, id: "f", why: undefined }, "why says nothing"],
      ...[level.options.slice(1), [...level.options.slice(0, 3), level.options[2]], [...level.options, level.options[0]], with3({ level: "highest" }), with3({ level: undefined }), with3({ name: "Top" }), with3({ text: "More" })].map((options, i) => [{ ...level, id: "level", options, recommend: "Low" }, ...(i ? ["another question has its id"] : []), ...(i === 1 || i === 2 ? ["two of its options have one name"] : []), 'its options are not "Very low" (very-low), "Low" (low), "Medium" (medium) and "High" (high), each once and with nothing but its name and its level']),
      [{ ...workers, id: "g", words: undefined, bulk: "no" }, "words is neither true nor false", "bulk is neither true nor false"], [{ ...merge, bulk: true }, "bulk has to be false: a press on several never answers it"],
      [{ ...level, bulk: true, words: true }, "another question has its id", "bulk has to be false: a press on several never answers it", "words has to be false: a level takes no words"]];
    for (const [what, data, lines] of [
      ["no JSON", "{\nno", [/^start-page\.json cannot be read: .+/]], ["a list", [], ["start-page.json holds no object"]], ["no questions", start("en", { questions: [] }), ["questions holds no question"]],
      ["another language, no runtime, and questions that are no list", start("en", { lang: "de", runtime: undefined, questions: {} }), ['lang is neither "ko" nor "en"', 'runtime is neither "orca" nor "claude-app"', "questions holds no question"]],
      ["each fault of a question", start("en", { questions: BROKEN.map(b => b[0]) }), BROKEN.flatMap(([q, ...faults], i) => faults.map(f => `question ${i + 1}${i > 1 ? ` (${q.id})` : ""}: ${f}`))],
    ]) {
      h.write(data);
      const { code, said } = h.run("--start"), got = said.split("\n").slice(0, -1).map(l => l.replace(/^problem: /, ""));
      assert.deepEqual([code, got.map((l, i) => lines[i] instanceof RegExp && lines[i].test(l) ? lines[i] : l), said.split("problem: ").length - 1], [1, lines, lines.length], what);
    }
    fs.rmSync(h.at("start-page.json"));
    assert.deepEqual([h.run("--start"), h.files()], [{ code: 1, said: "problem: start-page.json is not there\n" }, ["spec.md"]], "nothing was started or written");
  });

  test(`${name}: --start returns once the server takes answers and changes nothing when one runs, and --stop ends that one alone`, async t => {
    const h = hub(t, root), other = hub(t, root), first = h.run("--start"), [, pid] = first.said.match(/^started: pid (\d+)\n$/) || assert.fail(`--start said "${first.said}"`), live = h.live();
    // The server writes start-page.js anew all the time, each time through a file of its own beside it.
    assert.deepEqual([first.code, h.read("start-page.pid"), typeof live.port, /^[0-9a-f]{32}$/.test(live.token), h.files().filter(n => !n.endsWith(".tmp"))], [0, pid, "number", true, ["spec.md", "start-page.js", "start-page.json", "start-page.owner", "start-page.pid"]]);
    assert.deepEqual([h.run("--start"), h.live().port, h.live().token], [{ code: 0, said: `running: pid ${pid}\n` }, live.port, live.token]);
    assert.equal(other.run("--start").code, 0);
    assert.deepEqual([h.run("--stop"), lives(pid), lives(other.read("start-page.pid"))], [{ code: 0, said: `stopped: pid ${pid}\n` }, false, true], "the server of another folder goes on");
    assert.deepEqual([h.files(), h.live().port, h.live().token, h.live().ended, h.run("--stop")], [["spec.md", "start-page.js", "start-page.json"], undefined, undefined, "stopped", { code: 0, said: "none: no server of this folder runs\n" }], "nothing it leaves says that it still takes an answer");
  });

  test(`${name}: a process id that another program got since is no server: --start starts one, and --stop ends nothing`, async t => {
    const h = hub(t, root), kid = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)", h.at()], { stdio: "ignore" });
    atEnd(t, () => kid.kill("SIGKILL"));
    fs.writeFileSync(h.at("start-page.pid"), String(kid.pid));
    assert.deepEqual([h.run("--stop"), lives(kid.pid)], [{ code: 0, said: "none: no server of this folder runs\n" }, true]);
    fs.writeFileSync(h.at("start-page.pid"), String(kid.pid));
    fs.linkSync(h.at("start-page.pid"), path.join(h.top, "old"));
    assert.match(h.run("--start").said, /^started: pid \d+\n$/);
    assert.deepEqual([h.read("start-page.pid") === String(kid.pid), lives(kid.pid)], [false, true]);
    assert.equal(h.read("../old"), String(kid.pid), "the new id takes the place of the old one at once: no other server reads a file that is being written");
  });

  // Issue #1086. A program that stands for another one is a real tail or node, which SIGALRM ends after two minutes: an alarm outlives the exec. argv: what ps shows of it.
  const program = (t, real, argv) => { const kid = spawn("/usr/bin/perl", ["-e", "alarm 120; my $real = shift; exec { $real } @ARGV", real, ...argv], { stdio: "ignore" }); atEnd(t, () => kid.kill("SIGKILL")); return kid; };
  // A command of the script while the test goes on, so that a program it ended is seen to be gone: [code, what it said, whether the program lives].
  const beside = async (h, kid, ...args) => { const k = spawn(process.execPath, [script(root), h.dir, ...args], { env: h.env, stdio: ["ignore", "pipe", "ignore"] }); let said = ""; k.stdout.on("data", d => { said += d; }); const code = await new Promise(done => k.on("close", done)); await sleep(100); return [code, said, kid.exitCode === null && kid.signalCode === null]; };
  const shown = (kid, argv) => until("ps to show " + argv.join(" "), () => spawnSync("/bin/ps", ["-ww", "-p", String(kid.pid), "-o", "command="], { encoding: "utf8", env: { ...process.env, LC_ALL: "en_US.UTF-8" } }).stdout.normalize("NFC").trim() === argv.join(" ").normalize("NFC"));

  test(`${name}: --stop ends no program whose command only ends with the words of the server, and says so, and no wait takes it for the server`, async t => {
    const h = hub(t, root), words = [script(root), h.at(), "--serve"], editor = path.join(h.top, "editor.js"), node = path.join(h.top, "node"), TAIL = "/usr/bin/tail", NODE = process.execPath, stays = "setTimeout(() => {}, 300000)";
    for (const file of [editor, node]) fs.writeFileSync(file, stays);
    for (const [real, argv] of [[TAIL, [TAIL, "-f", ...words]], [TAIL, ["vim", "-f", ...words]], [TAIL, [TAIL, "-f", node, ...words]], [NODE, [NODE, editor, ...words]], [NODE, ["node", "editor.js", ...words]], [NODE, [NODE, node, ...words]], [NODE, [NODE, "-e", stays, ...words]]]) {
      if (argv[1] === "editor.js") argv[1] = path.relative(process.cwd(), editor);
      const kid = program(t, real, argv), names = () => fs.writeFileSync(h.at("start-page.pid"), String(kid.pid)), text = argv.join(" ");
      await shown(kid, argv);
      names();
      assert.deepEqual(await beside(h, kid, "--stop"), [1, `not ended: pid ${kid.pid} is another program, whose command only ends with the words of the server. No server of this folder runs\n`, true], text);
      assert.equal(h.run("--stop").said, "none: no server of this folder runs\n", "the id is taken away");
      names(), assert.deepEqual(await beside(h, kid, "--feedback", "--follow"), [3, "ended: no server of this folder runs, so no answer can come\n", true], text);
      if (!argv.includes(node) || real !== TAIL) continue;
      names(); // a ps that names no program, where the command alone does not tell it
      fs.writeFileSync(path.join(h.top, "ps"), '#!/bin/sh\ncase "$*" in *comm=*) exit 1;; esac\nexec /bin/ps "$@"\n', { mode: 0o755 });
      const PATH = h.env.PATH; h.env.PATH = h.top + path.delimiter + PATH;
      const [, said, stays] = await beside(h, kid, "--stop");
      assert.deepEqual([said.split(" is.")[0], stays], [`not ended: ps does not tell whose pid ${kid.pid}`, true]);
      h.env.PATH = PATH;
    }
  });

  test(`${name}: --stop ends a server that another copy of the skill started, by each way its Node can be named`, async t => {
    const h = hub(t, root), copy = path.join(h.top, "my skill", "startserve.cjs"), spaced = path.join(h.top, "my tools", "node");
    for (const file of [copy, spaced]) fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(copy, "setTimeout(() => {}, 300000)"), fs.symlinkSync(process.execPath, spaced);
    for (const node of ["node", process.execPath, spaced, "/gone for good/node"]) {
      const argv = [node, copy, h.at(), "--serve"], kid = program(t, process.execPath, argv);
      await shown(kid, argv);
      fs.writeFileSync(h.at("start-page.pid"), String(kid.pid));
      assert.deepEqual(await beside(h, kid, "--stop"), [0, `stopped: pid ${kid.pid}\n`, false], node);
    }
  });

  test(`${name}: startserve.cjs and sync.cjs tell a Node by the same lines`, () => {
    const lines = file => (fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8").match(/^function isNode\([\s\S]*?^}$/m) || [""])[0];
    assert.ok(lines("templates/sync.cjs")), assert.equal(lines("scripts/startserve.cjs"), lines("templates/sync.cjs"));
  });

  test(`${name}: a server takes away no process id but its own, and leaves the page to the server that took its place`, async t => {
    const h = hub(t, root), next = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore" });
    atEnd(t, () => next.kill("SIGKILL"));
    assert.equal(h.run("--start").code, 0);
    const pid = h.read("start-page.pid");
    fs.writeFileSync(h.at("start-page.pid"), "");
    await h.ends(pid);
    assert.deepEqual([h.read("start-page.pid"), h.live().ended], ["", "stopped"]);
    assert.equal(h.run("--start").code, 0);
    const { port, token } = h.live(), replaced = h.read("start-page.pid");
    fs.writeFileSync(path.join(h.top, "next"), String(next.pid)), fs.renameSync(path.join(h.top, "next"), h.at("start-page.pid"));
    await h.ends(replaced);
    assert.deepEqual([h.read("start-page.pid"), h.live().ended, h.live().port, h.live().token], [String(next.pid), undefined, port, token]);
  });

  for (const lang of ["en", "ko"]) test(`${name}: an answer to every kind of question is saved once and read back word for word, with the option's name and how it came (${lang})`, async t => {
    const h = hub(t, root, start(lang)), asked = h.read("start-page.json");
    assert.equal(h.run("--start").code, 0);
    assert.deepEqual([h.list(), h.live().answer], [[], undefined]);
    const before = Date.now(), { asked: list } = h.live(), [status, { id, ...more }] = await h.post();
    assert.deepEqual([status, more, h.saved()], [201, {}, [`${id}.json`]]);
    const file = h.read(`answers/${id}.json`), a = JSON.parse(file);
    assert.deepEqual([{ ...a, at: 0 }, a.at >= before && a.at <= Date.now(), h.list()], [{ id, at: 0, kind: "start", asked: list, answers: GIVEN[lang].map((a, i) => i ? a : { ...a, level: "medium" }) }, true, [a]], "the level also by a value that is the same in every language");
    assert.deepEqual(h.live().answer, { ...a, handled: false }, "every open page reads that it arrived, and what it says");
    assert.deepEqual([await h.post(), await h.post({ answers: give(lang, [0, "self"], [1, "self"], [1, "self"], [0, "self"], [1, "self"]) }), h.saved()], [[409, { why: "sent" }], [409, { why: "sent" }], [`${id}.json`]], "a second one is refused");
    assert.deepEqual([h.read(`answers/${id}.json`), h.read("start-page.json")], [file, asked], "neither file is written again");
  });

  test(`${name}: what does not fit is refused with its reason, and nothing is saved`, async t => {
    const h = hub(t, root), all = GIVEN.en, but = (i, more) => ({ answers: all.map((a, k) => k === i ? { ...a, ...more } : a) }), [level, merge, workers, built, mail] = ASKS.en.map(q => q.id);
    assert.equal(h.run("--start").code, 0);
    const { port } = h.live(), got = [], wanted = [];
    for (const [what, body, status, reply, request] of [
      ["no token", { token: undefined }, 403, { why: "token" }], ["another token", { token: "0".repeat(32) }, 403, { why: "token" }], ["a token that is no text", { token: { toString: 1 } }, 403, { why: "token" }], ["a name that leads to this machine", {}, 403, { why: "host" }, { headers: { host: `example.com:${port}` } }],
      ["a page of a site", {}, 403, { why: "origin" }, { headers: { origin: "https://example.com" } }], ["another method", {}, 405, { why: "method" }, { method: "PUT" }], ["no JSON", "{ no", 400, { why: "request" }], ["a list", "[]", 400, { why: "request" }], ["more than it reads", "x".repeat(262145), 413, { why: "size" }],
      ["another list of questions", { asked: "0".repeat(32) }, 409, { why: "changed" }], ["no word of which list", { asked: undefined }, 409, { why: "changed" }],
      ["no answers", { answers: undefined }, 409, { why: "missing" }], ["a question missing", { answers: all.slice(1) }, 409, { why: "missing" }], ["a question twice", { answers: [...all.slice(1), all[1]] }, 409, { why: "missing" }], ["one that was not asked", { answers: [...all, { ...all[0], id: "other" }] }, 409, { why: "missing" }],
      ["an option that is not there", but(3, { option: "that is it" }), 409, { why: "option", id: built }], ["no option, and not left open", but(3, { option: undefined }), 409, { why: "option", id: built }], ["an option, and left open", but(4, { option: "Later", by: "self" }), 409, { why: "option", id: mail }], ["somebody else, for the recommendation", but(1, { by: "hub" }), 409, { why: "option", id: merge }],
      ["the recommendation, and another option", but(1, { option: "It is not" }), 409, { why: "option", id: merge }], ["a press on several, and another option", but(2, { option: "At most 2" }), 409, { why: "option", id: workers }],
      ["the level by a press on several", but(0, { option: "Low", by: "bulk" }), 409, { why: "bulk", id: level }], ["the level by its recommendation", but(0, { option: "Low", by: "recommended" }), 409, { why: "option", id: level }], ["the merge line by a press on several", but(1, { by: "bulk" }), 409, { why: "bulk", id: merge }],
      ["words without end", but(3, { text: "x".repeat(2001) }), 409, { why: "words", id: built }], ["words that are none", but(3, { text: undefined }), 409, { why: "words", id: built }], ["words where none may stand", but(0, { text: "why" }), 409, { why: "words", id: level }],
    ]) { wanted.push([what, status, reply]); got.push([what, ...await h.post(body, request)]); }
    assert.deepEqual([got, h.saved(), h.list(), h.live().answer], [wanted, [], [], undefined]);
    assert.deepEqual([(await h.post(but(3, { text: "x".repeat(2000) })))[0], h.saved().length], [201, 1], "the longest words that fit");
  });

  test(`${name}: an answer counts for the questions it was given to: a change of them refuses it, or marks the one the hub has not read, and a change beside them does not`, async t => {
    const h = hub(t, root), word = text => start("en", { questions: ASKS.en.map((q, i) => i ? q : { ...q, why: text }) }), now = not => until("the page to read which questions are asked", () => h.live().asked !== not && h.live().asked);
    assert.equal(h.run("--start").code, 0);
    const old = h.live().asked;
    h.write(word("It fits better."));
    assert.deepEqual([await h.post({ asked: old }), h.saved()], [[409, { why: "changed" }], []]);
    const asked = await now(old);
    h.write({ ...word("It fits better."), runtime: "none" });
    assert.deepEqual([await h.post({ asked }), h.saved()], [[409, { why: "form" }], []], "a file that does not fit its form takes no answer");
    await until("the page to read that nothing is asked", () => h.live().asked === undefined);
    h.write({ ...word("It fits better."), title: "Another", plan: [{ id: "N1" }] });
    const [status, { id }] = await h.post({ asked }), [first] = h.list();
    assert.deepEqual([status, first.id, first.stale], [201, id, undefined], "the plan and the facts may change beside the questions");
    h.write(word("It fits best."));
    const last = await now(asked), stale = { ...first, stale: "the questions changed after they answered" };
    assert.deepEqual([h.list(), h.live().answer], [[stale], undefined]);
    assert.equal((await h.post({ asked: last }))[0], 201, "the questions as they are now take an answer of their own");
    const [one, two, ...more] = h.list();
    assert.deepEqual([one, two.asked, two.stale, more], [stale, last, undefined, []], "the oldest first");
  });

  test(`${name}: a question that is left open stays open, in the file, for the page and for the hub, with the words beside it`, async t => {
    const h = hub(t, root), open = give("en", null, null, null, null, null);
    open[4].text = "Ask me about it on Monday.";
    assert.equal(h.run("--start").code, 0);
    const [status, { id }] = await h.post({ answers: open }), [a] = h.list();
    assert.deepEqual([status, JSON.parse(h.read(`answers/${id}.json`)).answers, h.live().answer.answers, a.answers], [201, open, open, open]);
  });

  test(`${name}: a wait ends for an answer that came before it or comes during it, not for one that was handled, and when nobody takes answers any more`, async t => {
    const h = hub(t, root), none = { code: 3, said: "ended: no server of this folder runs, so no answer can come\n" };
    assert.deepEqual(h.run("--feedback", "--follow"), none, "before the start");
    assert.equal(h.run("--start").code, 0);
    const { asked } = h.live(), [, { id }] = await h.post(), again = JSON.stringify({ token: h.live().token, asked, answers: GIVEN.en });
    assert.deepEqual([h.list("--follow"), h.list("--follow")].map(l => l.map(a => a.id)), [[id], [id]], "as long as it is not handled");
    assert.deepEqual([h.run("--answered", "x", id), h.run("--answered", id), h.list(), h.saved()], [{ code: 1, said: `problem: no answer x\nanswered: ${id}\n` }, { code: 0, said: `answered: ${id}\n` }, [], [`${id}.done.json`]]);
    assert.equal((await until("the page to read that the hub has it", () => h.live().answer.handled && h.live())).answer.id, id);
    const wait = await h.follow();
    assert.deepEqual([await h.send("/answer", again).then(r => r.slice(0, 2)), h.saved().length], [[409, '{"why":"sent"}'], 1], "a handled answer is the answer");
    await sleep(300);
    assert.deepEqual(wait.got, { code: null, said: "" }, "a handled one ends no wait");
    h.write(start("en", { questions: ASKS.en.slice(1) }));
    await until("the page to read the new questions", () => h.live().asked !== asked);
    const [, next] = await h.post({ answers: GIVEN.en.slice(1) }), { code, said } = await wait.end();
    assert.deepEqual([code, JSON.parse(said).map(a => a.id)], [0, [next.id]]);
    h.run("--stop");
    assert.deepEqual(h.list("--follow").map(a => a.id), [next.id], "one that came before the server ended is still handed out");
    h.run("--answered", next.id), h.run("--start");
    const last = await h.follow();
    h.run("--stop");
    assert.deepEqual(await last.end(), none);
  });

  test(`${name}: while start-page.json does not fit its form, no answer is called stale: --feedback names what does not fit, and a wait goes on for a moment in which it is written`, async t => {
    const h = hub(t, root), whole = h.read("start-page.json");
    assert.equal(h.run("--start").code, 0);
    await h.post();
    const list = h.list();
    h.write(whole.slice(0, -9));
    for (const { code, said } of [h.run("--feedback"), h.run("--feedback", "--follow")]) assert.deepEqual([code, /^problem: start-page\.json cannot be read: [^\n]+\n$/.test(said)], [1, true], said);
    h.env.VERA_CYCLE_MS = "600000"; // a moment of two looks is long then
    const wait = await h.follow();
    await sleep(300);
    assert.deepEqual(wait.got, { code: null, said: "" });
    h.write(whole);
    const { code, said } = await wait.end();
    assert.deepEqual([code, JSON.parse(said), list[0].stale], [0, list, undefined]);
  });

  test(`${name}: once state.js is there the server takes no answer, and it ends as soon as the dashboard is there too, which it says`, async t => {
    const h = hub(t, root), state = () => fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {};\n");
    assert.equal(h.run("--start").code, 0);
    const pid = h.read("start-page.pid");
    state(), await until("the page to say so", () => h.live().ended);
    const { ended, dashboard, port, token } = h.live();
    assert.deepEqual([ended, dashboard, port, token, lives(pid)], ["started", undefined, undefined, undefined, true], "the two files are not written at one moment");
    fs.writeFileSync(h.at("dashboard.html"), ""), await h.ends(pid);
    assert.deepEqual([h.files(), h.live().ended, h.live().dashboard, h.run("--start")], [["dashboard.html", "spec.md", "start-page.js", "start-page.json", "state.js"], "started", true, { code: 1, said: "problem: state.js is there, so this start has ended\n" }]);
    const cut = hub(t, root); cut.run("--start"), fs.writeFileSync(cut.at("state.js"), ""), await until("the page to say so", () => cut.live().ended);
    cut.run("--stop"), assert.deepEqual([cut.live().ended, cut.live().dashboard], ["started", false], "a start that is over stays so, whoever ends its server");
    const slow = hub(t, root);
    slow.env.VERA_CYCLE_MS = "600000"; // it does not look again before the answer comes
    assert.equal(slow.run("--start").code, 0);
    fs.writeFileSync(slow.at("state.js"), "window.HUB_STATE = {};\n");
    assert.deepEqual([await slow.post(), slow.saved()], [[409, { why: "started" }], []]);
  });

  test(`${name}: the server ends when its folder is gone, and after a long time in which the hub wrote nothing and no answer came`, async t => {
    const gone = hub(t, root), h = hub(t, root), at = (ms, name = "start-page.json") => fs.utimesSync(h.at(name), new Date(), new Date(Date.now() + ms));
    assert.equal(gone.run("--start").code, 0);
    const pid = gone.read("start-page.pid");
    fs.renameSync(gone.dir, path.join(gone.top, "away")); // at once: a deletion meets what the server writes meanwhile
    await gone.ends(pid);
    assert.equal(fs.existsSync(gone.dir), false, "it makes no folder anew");
    h.env.VERA_START_NOBODY_MS = "300", at(3600000);
    assert.equal(h.run("--start").code, 0);
    const mine = h.read("start-page.pid");
    await sleep(900);
    assert.equal(lives(mine), true, "the hub wrote what it asks since");
    await h.post(), at(3600000, "answers"), at(-3600000), await sleep(900);
    assert.equal(lives(mine), true, "an answer came since");
    at(-3600000, "answers"), await h.ends(mine);
    assert.equal(h.live().ended, "nobody");
  });

  test(`${name}: where no server can run, --start says so in one line with an exit code of its own, and leaves nothing`, async t => {
    const h = hub(t, root), taken = http.createServer();
    await new Promise(done => taken.listen(0, "127.0.0.1", done)), atEnd(t, () => taken.close());
    h.env.VERA_PORT = String(taken.address().port);
    const { code, said } = h.run("--start");
    assert.deepEqual([code, /^cannot serve: [^\n]*EADDRINUSE[^\n]*\n$/.test(said), h.files()], [3, true, ["spec.md", "start-page.json"]], said);
    delete h.env.VERA_PORT, fs.chmodSync(h.dir, 0o500), atEnd(t, () => fs.chmodSync(h.dir, 0o700));
    const closed = h.run("--start");
    assert.deepEqual([closed.code, /^cannot serve: [^\n]+\n$/.test(closed.said), h.files()], [3, true, ["spec.md", "start-page.json"]], closed.said);
  });

  test(`${name}: two starts at the same moment leave one server, and where ps cannot tell whose process it is, none is ended`, async t => {
    const h = hub(t, root);
    h.env.VERA_CYCLE_MS = "1"; // each looks for its id while the other writes it
    const codes = await Promise.all([1, 2].map(() => new Promise(done => { const k = spawn(process.execPath, [script(root), h.dir, "--start"], { env: h.env }); let said = ""; k.stdout.on("data", d => { said += d; }), k.on("close", code => done([code, said.split(" ").at(-1).trim()])); })));
    const pids = codes.map(c => c[1]), pid = await until("one of them to leave", () => { const left = [...new Set(pids)].filter(lives); return left.length === 1 && left[0]; });
    assert.deepEqual([codes.map(c => c[0]), h.read("start-page.pid")], [[0, 0], pid]);
    await until("the page to read the door of the one that stays", async () => (await h.post())[0] === 201);
    const kid = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore" }), stop = of => assert.deepEqual(h.blind("--stop"), { code: 0, said: `not ended: ps does not tell whose pid ${of} is. The server of this folder ends by itself at its next look, within 0.001 seconds\n` });
    atEnd(t, () => kid.kill("SIGKILL"));
    stop(pid), await h.ends(pid);
    assert.deepEqual([h.live().ended, h.live().port], ["stopped", undefined], "an open page reads that it ended");
    fs.writeFileSync(h.at("start-page.pid"), String(kid.pid));
    stop(kid.pid);
    assert.equal(lives(kid.pid), true);
  });

  test(`${name}: where ps cannot tell, --start keeps the server that knows the token of start-page.js, and starts one when none does`, async t => {
    for (const runtime of ["orca", "claude-app"]) {
      const h = hub(t, root, start("en", { runtime }));
      assert.equal(h.run("--start").code, 0);
      const { port, token } = h.live(), pid = h.read("start-page.pid"), { code, said } = h.blind("--start");
      assert.deepEqual([code, said.startsWith(`running: pid ${pid}`), h.live().port, h.live().token], [0, true, port, token], said);
    }
    const h = hub(t, root), kid = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)"], { stdio: "ignore" }), other = http.createServer((req, res) => res.writeHead(403).end('{"why":"token"}'));
    await new Promise(done => other.listen(0, "127.0.0.1", done)), atEnd(t, () => { kid.kill("SIGKILL"), other.close(); });
    for (const port of [undefined, other.address().port]) { // what a server left that was cut off, and its port has somebody else since
      fs.writeFileSync(h.at("start-page.pid"), String(kid.pid)), fs.writeFileSync(h.at("start-page.js"), `window.START_PAGE = ${JSON.stringify({ at: 1, port, token: "x" })};\n`);
      const { said } = await new Promise(done => { const k = spawn(process.execPath, [script(root), h.dir, "--start"], { env: { ...h.env, PATH: h.dir } }); let said = ""; k.stdout.on("data", d => { said += d; }), k.on("close", () => done({ said })); });
      assert.match(said, /^started: pid \d+\n$/);
      assert.deepEqual([h.run("--stop").code, lives(kid.pid)], [0, true]);
    }
  });

  test(`${name}: a folder named in other letter case is the same folder`, { skip: fs.existsSync(__filename.toUpperCase()) ? false : "this disk tells them apart" }, t => {
    const h = hub(t, root), upper = path.join(h.top, "밤 MODE"), run = command => { const r = spawnSync(process.execPath, [script(root), upper, command], { encoding: "utf8", env: h.env }); return r.stdout + r.stderr; };
    assert.equal(h.run("--start").code, 0);
    const pid = h.read("start-page.pid");
    assert.deepEqual([run("--start"), h.read("start-page.pid"), run("--stop"), lives(pid)], [`running: pid ${pid}\n`, pid, `stopped: pid ${pid}\n`, false]);
  });

  test(`${name}: on the Claude app the server serves the page too, to this machine's own pages alone, and an Orca hub's serves none`, async t => {
    const h = hub(t, root, start("en", { runtime: "claude-app" })), orca = hub(t, root), { said } = h.run("--start"), { port } = h.live(), own = { origin: `http://127.0.0.1:${port}` };
    assert.match(said, new RegExp(`^started: pid \\d+, http://127\\.0\\.0\\.1:${port}/\\n$`));
    assert.equal(h.run("--start").said, said.replace("started", "running"));
    fs.writeFileSync(h.at("start-page.html"), "<p>밤</p>"), fs.writeFileSync(path.join(h.top, "out.md"), "out"), fs.symlinkSync(path.join(h.top, "out.md"), h.at("in.md"));
    const get = async (path, headers) => { const [status, text, { "content-type": type }] = await h.send(path, undefined, { headers }); return [status, text, type]; };
    const html = [200, "<p>밤</p>", "text/html; charset=utf-8"], [status200, live, type] = await get("/start-page.js");
    assert.deepEqual([await get("/"), await get("/start-page.html"), await get("/spec.md"), status200, type], [html, html, [200, "# Night mode\n", "text/plain; charset=utf-8"], 200, "text/javascript; charset=utf-8"]);
    assert.match(live, /^window\.START_PAGE = /);
    for (const [path, status, headers] of [["/start-page.json", 404], ["/start-page.pid", 404], ["/in.md", 404], ["/%2e%2e/out.md", 404], ["/no.html", 404], ["/%", 400], ["/", 403, { "sec-fetch-site": "cross-site" }]]) assert.equal((await get(path, headers))[0], status, path);
    assert.deepEqual(await get("/favicon.ico"), [204, "", undefined], "a browser asks for it by itself, and a 404 is an error in its console");
    assert.deepEqual([await h.post(), (await h.post({}, { headers: own }))[0], h.saved().length], [[403, { why: "origin" }], 201, 1], "its page has this server's own address");
    assert.equal(orca.run("--start").code, 0);
    fs.writeFileSync(orca.at("start-page.html"), "x");
    const [status, , headers] = await orca.send("/answer", "{}");
    assert.deepEqual([(await orca.send("/"))[0], status, headers["access-control-allow-origin"], headers["cache-control"]], [404, 403, "null", "no-store"], "a page opened as a file may read why it was refused");
  });

  test(`${name}: an ended start leaves what was asked and answered, and the cleanup of a closed hub offers none of its files for deletion`, async t => {
    const h = hub(t, root), prune = (...args) => spawnSync(process.execPath, [path.join(path.dirname(script(root)), "prune.cjs"), h.dir, ...args], { encoding: "utf8" }).stdout;
    assert.equal(h.run("--start").code, 0);
    const [, { id }] = await h.post();
    h.run("--answered", id), h.run("--stop");
    assert.deepEqual([h.files(), h.saved(), h.live().answer.id, h.live().answer.handled], [["answers", "spec.md", "start-page.js", "start-page.json"], [`${id}.done.json`], id, true], "a page that is opened later still shows what was decided");
    fs.writeFileSync(h.at("state.js"), "window.HUB_STATE = {\n  closed: true\n};\n");
    for (const name of ["start-page.html", "start-page.json", "start-page.js", "start-page.pid", `answers/${id}.done.json`, "notes.txt"]) fs.writeFileSync(h.at(name), Buffer.alloc(2 << 20, 32)); // the pid is there after a crash
    assert.equal(prune().replace(/ of the folder's .*/, ""), "candidate: notes.txt: 2 MB in 1 file\ntotal: 1 candidate, 2 MB\n");
    assert.match(prune("--delete", "start-page.js"), /^refused: nothing was deleted: start-page\.js is not the name/);
  });

  test(`${name}: another command, or a folder that is none, is a wrong use`, t => {
    const h = hub(t, root), usage = { code: 2, said: "usage: node startserve.cjs <hub> --start | --stop | --feedback [--follow] | --answered <id>...\n" };
    for (const args of [[], ["--status"], ["--start", "x"], ["--feedback", "--wait"], ["--answered"]]) assert.deepEqual(h.run(...args), usage, args.join(" "));
    const r = spawnSync(process.execPath, [script(root), h.at("none"), "--start"], { encoding: "utf8" });
    assert.deepEqual({ code: r.status, said: r.stdout + r.stderr }, usage);
  });
}

test("Stable has none of it before a promotion", () => {
  const has = [fs.existsSync(script("")), require("../skills/hub/scripts/prune.cjs").ALSO.includes("start-page.json")];
  assert.deepEqual(has, has.map(() => stableHas(NAME)));
});

whileExperiment(NAME, "the patch applies to Stable alone, adds the script and the page and names their files to the cleanup, and the preview's guide says when a hub opens it", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/package-canary.cjs"), "--promotion", NAME], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([...r.stdout.matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]), ["SKILL.md", "pages/start-page.html", "references/handover.md", "references/start-page.md", "references/start.md", "scripts/prune.cjs", "scripts/startcrew.cjs", "scripts/startleft.cjs", "scripts/startserve.cjs", "scripts/startsteps.cjs", "scripts/statecheck.cjs", "templates/dashboard.html", "references/cleanup.md"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`start-page` .*A new hub opens it where it would ask in the terminal.*The script that builds the page and the question ticket belong to `closing-page`/m);
  const { features } = require("../tools/canary/profile.json");
  if (features.includes("closing-page")) assert.ok(features.indexOf("closing-page") < features.indexOf(NAME), "the script and the ticket that the page takes are a part of closing-page");
});
