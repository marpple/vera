"use strict";
// closing-page: how a hub closes once the developer answered. The answers go into a hand-over document, a new session takes it where they chose to go on, and only then the hub closes.
// These cases run statecheck.cjs over each form of `closing` with and without the mark of that session, run prune.cjs over a closed hub's document, and read the steps in the packaged references.
// How the answer comes in: canary-closing-answer.test.cjs. The document: canary-handover.test.cjs. The session that takes it: canary-take-handover.test.cjs. A late one: canary-hub-watch.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { copies } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), LINE = "/vera-canary:hub night-next", WHY = "The new session stands at a sign-in.";
const ON = { left: 0, then: "go-on" }, OPENING = { ...ON, session: "opening", line: LINE }, TAKEN = { ...OPENING, session: "taken" }, FAILED = { ...OPENING, session: "failed", why: WHY }, CLOSE = { left: 0, then: "close" };

for (const { name, root } of copies(NAME)) {
  const at = (...names) => path.join(ROOT, root, "skills/hub", ...names), text = file => fs.readFileSync(at(file), "utf8"), run = (script, ...args) => { const r = spawnSync(process.execPath, [at("scripts", script), ...args], { encoding: "utf8", timeout: 30000 }); return [r.status, r.stdout]; };
  const has = (where, ...parts) => { let from = 0; for (const part of parts) { const i = where.indexOf(part, from); assert.ok(i >= 0, `${part}: not there, or not in this order`); from = i + part.length; } };
  // A hub folder at its close. `taken`: a session took its document.
  const hub = (t, closing, { closed = false, taken = false, ...top } = {}) => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-hand-over-")));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, lang: "en", title: "Night", lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "T", status: "merged", phases: 8, base: "main" }] }], workers: [], decisions: [], log: [], closing, closed, ...top })};\n`);
    if (taken) fs.writeFileSync(path.join(dir, "handover.taken"), "{}\n");
    return dir;
  };

  test(`${name}: statecheck.cjs takes each state of the hand-over, and refuses a hub that is closed before a session took what it hands over`, t => {
    const check = (...args) => run("statecheck.cjs", hub(t, ...args));
    for (const [why, ...args] of [["go on, nothing opened yet", ON], ["the session is being opened", OPENING], ["it did not take it", FAILED], ["it took it, and the hub is still open", TAKEN, { taken: true }], ["it took it", TAKEN, { taken: true, closed: true }], ["it is taken while the hub still waits for it", OPENING, { taken: true }],
      ["close only", CLOSE], ["close only, with the line to type", { ...CLOSE, line: LINE }, { closed: true }], ["nothing to decide", { left: 0 }, { closed: true }]]) assert.match(check(...args)[1], /^ok:/, why);
    const early = 'not "taken", which it is before the hub closes';
    for (const [why, said, ...args] of [["closed before a session was opened", early, ON, { closed: true }], ["closed while it is being opened", early, OPENING, { closed: true }], ["closed after it failed", early, FAILED, { closed: true }], ["closed while it is being opened, though it is taken: state.js has to say so", early, OPENING, { closed: true, taken: true }],
      ["said to be taken, and nobody took it", "handover.taken", TAKEN], ["closed so", "handover.taken", TAKEN, { closed: true }], ["another way out", '"then"', { left: 0, then: "later" }], ["another state", '"session"', { ...OPENING, session: "gone" }], ["a session beside close", '"session"', { ...OPENING, then: "close" }], ["a session and no way out", '"session"', { left: 0, session: "opening", line: LINE }],
      ["no line to type", '"line"', { ...ON, session: "opening" }], ["an empty line", '"line"', { ...CLOSE, line: " " }], ["it failed, and nobody says why", '"why"', { ...FAILED, why: "" }], ["a reason while it is being opened", '"why"', { ...OPENING, why: WHY }], ["decisions still wait", '"left"', { ...ON, left: 2 }],
      ["it took it late, and the reason of before still stands", '"why"', { ...FAILED, session: "taken" }, { taken: true }], ["a line, and no way out", '"line"', { left: 0, line: LINE }], ["a field no step writes", '"sesion"', { ...ON, sesion: "opening" }], ["such a field while decisions wait", '"when"', { left: 2, when: "now" }]]) {
      const [code, out] = check(...args);
      assert.deepEqual([code, out.includes("problem: closing: "), out.includes(said)], [2, true, true], `${why}: ${out}`);
    }
  });

  test(`${name}: prune.cjs offers none of the three files of a hand-over`, t => {
    const dir = hub(t, TAKEN, { closed: true });
    fs.writeFileSync(path.join(dir, "report.json"), '{"followUps":[]}');
    assert.equal(run("handover.cjs", dir)[0], 0);
    fs.writeFileSync(path.join(dir, "handover.taken"), "{}\n");
    for (const f of ["handover.json", "handover.md", "handover.taken"]) assert.ok(fs.existsSync(path.join(dir, f)), f), fs.appendFileSync(path.join(dir, f), " ".repeat(2 << 20)); // it names no small file
    assert.deepEqual([run("prune.cjs", dir)[1].match(/^candidate:.*/m), run("prune.cjs", dir)[1].startsWith("ok:")], [null, true]);
  });

  test(`${name}: on the Claude app, where no message wakes the hub, its wait ends once a session took the hand-over late`, t => {
    const wait = (closing, taken) => { const dir = hub(t, closing, { taken, runtime: "claude-app" }); fs.copyFileSync(at("templates/sync.cjs"), path.join(dir, "sync.cjs")); return spawnSync(process.execPath, [path.join(dir, "sync.cjs"), "--wait", "--now"], { encoding: "utf8", timeout: 30000, env: { ...process.env, VERA_TRANSCRIPTS: path.join(dir, "none"), VERA_UPDATE_CHECK: "0" } }).stdout; };
    assert.deepEqual([wait(FAILED, false), wait(TAKEN, true), wait(OPENING, true)], ["", "", ""]);
    assert.match(wait(FAILED, true), /^\d{4}-\S+Z the hand-over of this hub, which a new session took \(close as references\/cleanup\.md, "It did not take it", says\)\n$/);
  });

  const close = () => text("references/cleanup.md").split("\n## Closing the hub\n")[1], bullet = lead => { const from = close().split(`\n   - **${lead}**`)[1]; assert.ok(from, lead); return from.split(/\n {3}- |\n\d\. /)[0]; };
  test(`${name}: after the answer the hub writes the document, opens the session, waits until it took it, and only then closes`, () => {
    has(close(), "\n   - **When the answer comes**", "\n   - **The hand-over.**", "\n   - **It did not take it.**", "\n   - **What does not wait.**", "\n   - **After a compaction or a resume**", "\n3. ");
    has(bullet("When the answer comes"), "with the script, as step 5 says", 'write it into `log` and set `closing: { left: 0, then: "<go-on or close>" }` in one edit', "mark a page's answer", "**The hand-over** below", "only then go on with step 3");
    const over = bullet("The hand-over.");
    has(over, "`--feedback`", "`node <skill folder>/scripts/handover.cjs <hub>`", "An answer they change before a session took it", "Never run it again once `<hub>/handover.taken` is there", "goes into the report", "the new session holds the document", "say it there", 'With `then: "close"`', "step 3", "in one sentence where `<hub>/handover.md` is and the line to type", 'With `then: "go-on"`', '`session: "opening"`', "in one edit before the launch", "open the session once", '"Launching the session"', "`for i in $(seq 20); do [ -e <hub>/handover.taken ] && break; sleep 5; done; ls <hub>`", "three times", '`session: "taken"`', "step 3");
    const not = bullet("It did not take it.");
    has(not, "the hub stays open", '"Launching the session"', '`session: "failed"`', "`why`", "what the closing page shows", "in one sentence what went wrong and the line to type", "`high` too", "try again or to close only", "on the page or in the chat", "no entry in `decisions` and no row in `needs`", "older version", "**Try again:**", "look for `<hub>/handover.taken` first", '`session: "opening"` without `why`', "after a word in the chat too", "run `--feedback` and mark every `handover` it lists", "open no second one", "writes no second document", "**Close only:**", '`then: "close"`', "the same way", "takes it later still counts", "with `then: \"go-on\"`", "`session: \"taken\"` without `why`", "with `\"close\"` change nothing in `closing`", "step 3");
  });

  test(`${name}: a cut between any two of these steps opens no second session and writes no second document`, () => {
    const cut = bullet("After a compaction or a resume");
    has(cut, "At 0", "launch nothing that may be open already", "look for `<hub>/handover.taken`", "step 3", '`session: "taken"` without `why` where `then` is `"go-on"`', "No `then`", "ask that alone");
    for (const [state, does] of [["`then` and no `session`", "**The hand-over**"], ['`session: "opening"`', "never launch again"], ['`session: "failed"`', "the question of **It did not take it**"]]) has(cut, state, does);
  });

  test(`${name}: the question asks both in one, and leaves out whether a session goes on where nothing leads to work`, () => {
    const ask = close().split("\n5. ")[1].split("\n6. ")[0], how = ask.split("\n").find(l => l.startsWith("   - **How it goes on**")) || "";
    has(how, "the same question", "a new session goes on with it at once (`go-on`)", "the hub only closes (`close`)", "Leave it out where what you recommend leads to no work", "ask it then only if their answer does", "`close`", "On the page they choose it in the window", "offers `go-on` only where an answer leads to work");
    const page = close().split("\n").find(l => l.startsWith("   - **The page of the close.**"));
    has(page, "the button at its foot only opens a window", "what the new session gets", "only a closing button of that window sends", "all of it at once", "how the hub closes"); assert.doesNotMatch(close(), /page does not ask|one press of its own button/);
    has(ask, "**This hub files none of them**", "the session that takes the document", "With `close` nothing is filed before that");
    assert.doesNotMatch(ask, /Do not ask in a stage hub/);
    has(bullet("What does not wait."), "Nothing to decide", "with `closing: { left: 0 }` in the edit that sets `closed: true`", "`cannot build:`", "write no `closing`", "`handover.cjs`");
    assert.doesNotMatch(bullet("What does not wait."), /stage hub/, "a stage asks as every hub does");
  });

  test(`${name}: no sentence of the pages, of the report or of the steps says that the hub that closes files the issues`, () => {
    const files = ["pages/closing.html", "templates/dashboard.html", "templates/state.js", "templates/sync.cjs", "scripts/report.cjs", ...["cleanup", "handover", "staging", "walkthrough", "dashboard", "claude-app", "doctor"].map(f => `references/${f}.md`)];
    for (const file of [...files.map(f => [f, text(f)]), ["README.md", fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8")]]) assert.doesNotMatch(file[1], /\bIt files the issues and closes|\b[Tt]he hub files (?:an|the) issues?|issues? it files\b|link of an issue it filed|File an issue for each answer|허브가 이슈를 등록|이슈는 허브가/, file[0]);
    for (const [file, ...lines] of [["pages/closing.html", "It writes them into a hand-over document and closes.", "issues too, waits there until a new session takes it.", "허브가 인계 문서에 적고 닫습니다.", "이슈 등록도 다른 일도 새 세션이 그 문서를 맡은 뒤에 시작합니다."], ["templates/dashboard.html", "It writes them into a hand-over document and closes.", "허브가 인계 문서에 적고 닫습니다."]]) for (const line of lines) assert.ok(text(file).includes(line), `${file}: ${line}`);
  });

  test(`${name}: a stage asks at its close, hands over to a stage that can start, and goes on as every hub does where none can or none is left`, () => {
    const stage = text("references/staging.md").split("\n## Closing a stage\n")[1].split("\n## ")[0], on = stage.split("\n").find(l => l.startsWith("**Going on with the next stage.**")) || "";
    has(stage, "as every hub does", "while `closing` still waits", "**Going on with the next stage.**");
    has(on, "`stagecheck.cjs <project file> --close <n>`", "before the question");
    const case_ = lead => stage.split("\n").find(l => l.startsWith(`- **${lead}`)) || "";
    has(case_("`next:` names stages."), "`go-on` hands over to the first of them", "the developer names", "`/vera-canary:hub <project-slug>-s<n>-<stage-slug>`", "as `line`", "is the developer's word to open it", "Right before each launch, a retry included, run `stagecheck.cjs <project file> --close <n>` again", "only while that stage is `not started` and can start", "the document's own line", "as the point on `close` says");
    has(case_("No stage can start, or none is left."), "whatever still runs", "the project is dropped", "as in every hub", "`go-on` included", "the document's own line", "bring `next` up to date before the document is written", "the point on `close`", "The run before the question decides that this point holds", "When a stage can start since then", "still use the document's own line", "write the stage into `next`", "tell the developer that it can start now", "in the question and at the close", "in one sentence what the stages that are left wait for", "does what was decided and nothing of a stage", "tell the developer so", "`settled:`");
    has(case_("With `close`"), "the document's own line", "after a `go-on` that failed", "Before `handover.cjs` writes the document", "`next` in `report.json`", '`""` when no stage is `not started`', "Do both again", "failed or fell back to this line", "while `<hub>/handover.taken` is not there", "Only while one is", "in one sentence", "a stage that starts later takes the document by itself", "without one");
    has(case_("The answer comes after the close"), "the page could not be built", "another stage started meanwhile", "asked these itself", "write no document", "say it there");
    assert.doesNotMatch(stage, /`""` as `next`|no `line`/);
    assert.doesNotMatch(stage, /only `close`|counts as `close`|`waits`/, "no state of the stages takes the choice away");
  });

  test(`${name}: the form of \`closing\` is written down where the page's author and the hub look`, () => {
    const form = text("references/dashboard.md").split("\n").find(l => l.startsWith("**The close in `state.js`.**")) || "";
    has(form, "`left`", "`then`", '`"go-on"`', '`"close"`', "`session`", '`"opening"`', '`"taken"`', '`"failed"`', "`line`", "`why`");
    assert.match(text("templates/state.js"), /^ {2}\/\/ closing: \{ left: 3 \}: .*then, session, line, why.*dashboard\.md/m);
    has(text("references/walkthrough.md").split("\n").find(l => l.startsWith("| `close` |")), '`then` is `"go-on"`', '`"close"`', "**Close only**", "**Close and go on**");
    has(text("references/walkthrough.md").split("\n").find(l => l.startsWith("| `handover` |")) || "", "`again`", "`close`", "once", '`"failed"`', '"It did not take it"', "as on the same words in the chat", "With `stale`", "do nothing of it");
    has(text("references/cleanup.md").split("\n").find(l => l.startsWith('     - `session: "failed"`')), "a `handover` that `--feedback` lists");
    has(text("references/claude-app.md").split("\n").find(l => l.startsWith("- **A hub that waits at its close.**")), "`go-on`", "`start_session`", "**Try again**", "`why`", "in the chat");
  });
}
