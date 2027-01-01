"use strict";
// closing-page: `handover.cjs` of the preview turns a finished report.json with its answers into handover.json and handover.md. Each case runs
// a copy's script over a hub folder in a temp folder. What nobody decided must never read as decided.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { copies, stableHas } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, ".."), SCRIPT = "skills/hub/scripts/handover.cjs";
const option = (name, does) => ({ name, text: `Sets off ${name}.`, does });
const OPTIONS = {
  en: [option("File it as an issue", "work"), option("Fix it right away", "work"), option("Do not do it", "none"), option("Decide later", "later")],
  ko: [option("이슈로 등록", "work"), option("바로 고치기", "work"), option("하지 않음", "none"), option("나중에 정함", "later")],
};
const OWN = [option("Delete it in two weeks", "work"), option("Leave it", "none"), option("Ask again in June", "later")];
// An entry of report.json. `pick` is the place of the option that was chosen, null when nobody answered.
const entry = (n, pick, more = {}, options = OPTIONS.en) => ({ n, group: "bug", title: `Title ${n}`, text: `Text ${n}.`, when: `When ${n}.`, leave: `Leave ${n}.`, size: "One line.", evidence: "Round 1.", mark: "calc", undo: false, ask: false,
  options, recommend: options[0].name, why: `Why ${n}.`, issue: "", of: [`N1 r1.${n}`], ...(pick === null ? {} : { answer: { option: options[pick].name, by: "self", note: "" } }), ...more });

function hub(t, root, { lang = "en", entries = [], spec = "# Night\n", beside = [], ...more } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-handover-"))), dir = path.join(top, "night");
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  for (const name of ["night", ...beside]) fs.mkdirSync(path.join(top, name));
  const put = (name, text) => fs.writeFileSync(path.join(dir, name), text), read = name => fs.readFileSync(path.join(dir, name), "utf8");
  const report = change => put("report.json", JSON.stringify({ feature: "Old", followUps: change, records: Object.fromEntries(change.map(e => [`N1 r1.${e.n}`, { item: "N1", place: `src/a.js:${e.n}`, what: `What ${e.n}` }])), ...more }));
  put("state.js", `window.HUB_STATE = ${JSON.stringify({ title: "Night", repo: "acme/app", lang })};\n`);
  put("spec.md", spec);
  report(entries);
  const run = (...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, root, SCRIPT), ...(args.length ? args : [dir])], { encoding: "utf8", timeout: 20000 }); return { status: r.status, said: r.stdout + r.stderr }; };
  const files = () => Object.fromEntries(fs.readdirSync(dir).sort().map(name => [name, read(name)]));
  // What the run wrote: the data, the Markdown, and the Markdown's parts by their headings.
  const written = () => {
    const r = run(), there = files();
    assert.deepEqual([r.status, Object.keys(there)], [0, ["handover.json", "handover.md", "report.json", "spec.md", "state.js"]], r.said);
    const [head, ...parts] = there["handover.md"].split(/^## /m);
    return { said: r.said, data: JSON.parse(there["handover.json"]), md: there["handover.md"], head, heads: parts.map(p => p.split("\n")[0]), part: name => parts.find(p => p.startsWith(name)) || "" };
  };
  return { top, put, report, run, files, written };
}

test("the script is in the preview, and in Stable only after a promotion", () => {
  assert.deepEqual(["canary/", ""].map(root => fs.existsSync(path.join(ROOT, root, SCRIPT))), [true, stableHas(NAME)]);
});

for (const { name, root } of copies(NAME)) {
  for (const [lang, heads, work, by] of [
    ["en", ["Delete it in two weeks (1)", "File it as an issue (2)", "Do not do it (1)", "Not decided, put off: Ask again in June (1)", "Not decided, put off: Decide later (1)", "Not decided, nobody answered (1)", "Done, it has an issue (1)"], "Left to do: 3", "It follows the hub's recommendation."],
    ["ko", ["Delete it in two weeks (1건)", "이슈로 등록 (2건)", "하지 않음 (1건)", "미결, 나중으로 미룸: Ask again in June (1건)", "미결, 나중으로 미룸: 나중에 정함 (1건)", "미결, 답이 없음 (1건)", "끝남, 이슈가 있음 (1건)"], "이어서 할 일: 3건", "허브의 추천을 따른 답입니다."],
  ]) test(`${name}: each entry stands by what was chosen, and what nobody decided in parts that say so (${lang})`, t => {
    const O = OPTIONS[lang], recommended = { answer: { option: O[0].name, by: "recommended", note: "" } };
    const h = hub(t, root, { lang, entries: [entry(1, 0, {}, OWN), entry(2, 3, {}, O), entry(3, 0, { answer: { option: O[0].name, by: "self", note: "Before May." } }, O), entry(4, null, {}, O), entry(5, 2, {}, O), entry(6, null, recommended, [{ ...O[0], text: "With the logs." }, ...O.slice(1)]), entry(7, 0, { issue: "https://x.test/7" }, O), entry(8, 2, {}, OWN)] });
    const { data, md, head, heads: got, part } = h.written();
    assert.deepEqual(got, heads);
    assert.ok(head.startsWith(lang === "en" ? `# Night: hand-over (${data.date})\n` : `# Night: 인계 (${data.date})\n`), head);
    for (const line of ["acme/app", "[report.md](report.md)", "`/vera-canary:hub night-next`", "`$vera-canary:hub night-next`", work]) assert.ok(head.includes(line), `${line} in\n${head}`);
    for (const line of ["**3. Title 3**: Text 3.", "`src/a.js:3`", "Before May.", "**6. Title 6**: Text 6.", by, O[0].text, "With the logs."]) assert.ok(part(heads[1]).includes(line), `${line} in\n${part(heads[1])}`);
    assert.equal(md.split(by).length, 2, "only the one that follows the recommendation says so");
    for (const [k, n] of [[3, 8], [4, 2], [5, 4]]) {
      assert.match(part(heads[k]), lang === "en" ? /Nothing is decided here/ : /아직 정한 것이 없습니다/);
      assert.ok(part(heads[k]).includes(`**${n}. Title ${n}**`));
      for (const word of [O[0].name, O[1].name, O[2].name, "Sets off", by]) assert.ok(!part(heads[k]).includes(word), `${word} in\n${part(heads[k])}`);
    }
    assert.ok(part(heads[6]).includes("https://x.test/7"));
    // The data tells the same, with what the next session needs to do it or to ask it.
    assert.deepEqual(data.entries.map(e => e.state), ["work", "later", "work", "open", "none", "work", "done", "later"]);
    assert.deepEqual(data.entries.map(e => e.answer && e.answer.by), ["self", "self", "self", null, "self", "recommended", "self", "self"]);
    assert.deepEqual(data.entries[2].answer, { option: O[0].name, text: O[0].text, does: "work", by: "self", note: "Before May." });
    assert.deepEqual(data.entries[2].found, [{ id: "N1 r1.3", item: "N1", place: "src/a.js:3", what: "What 3" }]);
    for (const key of ["n", "group", "title", "text", "when", "leave", "size", "evidence", "mark", "undo", "ask", "options", "recommend", "why", "issue"]) assert.deepEqual(data.entries[3][key], entry(4, null, {}, O)[key], key);
    assert.deepEqual([data.feature, data.repo, data.lang, data.from, data.report], ["Night", "acme/app", lang, "night", "report.md"]);
    assert.match(data.date, /^\d{4}-\d\d-\d\d$/);
  });

  test(`${name}: the number that leads to work is exact, and 0 when all are "none" or "later"`, t => {
    const h = hub(t, root), count = (...entries) => { h.report(entries); return h.written().data.work; };
    assert.equal(count(entry(1, 2), entry(2, 3), entry(3, 1, {}, OWN)), 0);
    assert.equal(count(entry(1, null), entry(2, null)), 0, "no answer is no yes");
    assert.equal(count(entry(1, 0, { issue: "https://x.test/1" }), entry(2, 2)), 0, "one with an issue is done");
    assert.equal(count(entry(1, 0), entry(2, 1), entry(3, 3), entry(4, null), entry(5, 0, {}, OWN)), 3);
  });

  test(`${name}: a hub with nothing left says so`, t => {
    for (const [lang, words] of [["en", "Nothing is left."], ["ko", "남은 일이 없습니다."]]) {
      const { data, md, heads } = hub(t, root, { lang }).written();
      assert.deepEqual([data.work, data.entries, heads, md.includes(words)], [0, [], [], true]);
    }
  });

  test(`${name}: the name for the next hub is one that no folder there has`, t => {
    const begin = beside => hub(t, root, { beside }).written().data.begin;
    assert.deepEqual(begin([]), { slug: "night-next", claude: "/vera-canary:hub night-next", codex: "$vera-canary:hub night-next" });
    assert.equal(begin(["night-next", "night-next-2"]).slug, "night-next-3");
  });

  test(`${name}: the document of a stage has a line of its own, as every hub's, whatever it says of the stages that can start`, t => {
    for (const [lang, next, ...words] of [["en", "Stage 2 can start now.", "Stage 2 can start now.", "a stage that starts takes this by itself"], ["en", "", "No stage follows."], ["ko", " ", "이어지는 단계가 없습니다."], ["ko", "2단계", "2단계", "단계를 시작하면 그 세션이 이 문서를 이어받습니다."]]) {
      const h = hub(t, root, { lang, next, spec: "Project: night.project.md · stage 1 of 2\n", entries: [entry(1, 0)] }), { data, head } = h.written();
      assert.deepEqual([data.begin, data.work], [{ slug: "night-next", claude: "/vera-canary:hub night-next", codex: "$vera-canary:hub night-next", next: next.trim() }, 1]);
      for (const w of [...words, "`/vera-canary:hub night-next`"]) assert.ok(head.includes(w), `${w}: ${head}`);
      assert.equal(/takes this by itself|이어받습니다/.test(head), words.length > 1, head);
    }
    const h = hub(t, root, { spec: "Project: night.project.md · stage 1 of 2\n" });
    assert.match(h.run().said, /^cannot hand over: report\.json does not say which stages can start next\n$/);
  });

  test(`${name}: what does not fit is refused by its reason, and no file changes`, t => {
    const h = hub(t, root, { entries: [entry(1, 0)] }), bad = more => () => h.report([entry(1, 0), entry(2, 0, more)]), answer = more => bad({ answer: { option: "Decide later", by: "self", note: "", ...more } });
    h.written();
    for (const [change, why] of [
      [answer({ option: "Burn it" }), 'follow-up 2: the answer is "Burn it", and its options are "File it as an issue", "Fix it right away", "Do not do it", "Decide later"'],
      [answer({ by: "hub" }), 'follow-up 2: "by" is self or recommended, not "hub"'], [answer({ by: undefined }), 'follow-up 2: "by" is self or recommended, not ""'],
      [answer({ note: 3 }), 'follow-up 2: "answer" has to be { option, by, note }'], [bad({ answer: "yes" }), 'follow-up 2: "answer" has to be { option, by, note }'],
      [bad({ title: " " }), "follow-up 2 has no title"], [bad({ options: [{ ...OPTIONS.en[0], does: "maybe" }] }), 'follow-up 2: the option "File it as an issue" does not say what it leads to: work, none or later'],
      [() => h.put("report.json", "{"), /^report\.json cannot be read \(.+\)$/], [() => h.put("report.json", "[]"), 'report.json holds no list of "followUps"'], [() => h.put("report.json", '{"followUps":[1]}'), 'report.json holds no list of "followUps"'],
      [() => fs.rmSync(path.join(h.top, "night/report.json")), "there is no report.json: report.cjs writes it first"], [() => { h.report([]); h.put("state.js", "window."); }, /^state\.js cannot be read \(.+\)$/],
    ]) {
      change();
      const before = h.files(), r = h.run(), [, said] = /^cannot hand over: (.*)\n$/.exec(r.said) || [, r.said];
      if (why instanceof RegExp) assert.match(said, why); else assert.equal(said, why);
      assert.deepEqual([r.status, h.files()], [2, before], said);
    }
    assert.match(h.run("--help").said, /^cannot hand over: usage: handover\.cjs <hub folder>\n$/);
  });

  test(`${name}: a second run with the same data writes nothing, on another day too, and a new answer changes its entry alone`, t => {
    const h = hub(t, root, { entries: [entry(1, 0), entry(2, null)] }), { data } = h.written();
    for (const file of ["handover.json", "handover.md"]) h.put(file, h.files()[file].replaceAll(data.date, "2026-11-09"));
    const before = h.files(), stamp = () => ["handover.json", "handover.md"].map(f => fs.statSync(path.join(h.top, "night", f)).ino), ino = stamp();
    assert.equal(h.run().status, 0);
    assert.deepEqual([h.files(), stamp()], [before, ino]);
    h.report([entry(1, 0), entry(2, 1)]);
    const now = h.written().data;
    assert.deepEqual([now.entries[0], now.entries[1].state, now.date], [data.entries[0], "work", data.date]);
  });

  test(`${name}: a text opens no heading, no link and no HTML, and stays as it was in the data`, t => {
    const evil = "a\r# Head\n\n## Two\n[x](https://evil.test/1) ![y](evil.md) <b>bold</b> <!-- gone --> <https://evil.test/2> www.evil.test ftp://evil.test/4 me@evil.test";
    const h = hub(t, root, { entries: [entry(1, 0, { title: `T ${evil}`, text: evil, answer: { option: "Fix it right away", by: "self", note: evil } }), entry(2, 0, { title: "One ` tick", text: "`[x](https://evil.test/3)`, and `a[0](b)`" }), entry(3, 0, { text: "Run `f<T>(x)` twice." }), entry(4, null, { issue: "# Big" }), entry(5, null, { issue: evil })] });
    const { data, md } = h.written(), bare = md.replace("[report.md](report.md)", "").replace(/`[^`\n]*`/g, "");
    assert.equal(md.match(/^\s*(?:[-*]\s+)?#/gm).length, 4, "the title and the three parts");
    assert.doesNotMatch(bare, /\]\(|<[a-z!\/]|https?:|ftp:|www\.|@/i);
    assert.doesNotMatch(md, /\r/);
    assert.ok(md.includes("Run `f<T>(x)` twice."), "code that is written as code stays");
    assert.deepEqual([data.entries[0].text, data.entries[0].answer.note], [evil, evil]);
  });

  test(`${name}: once a session took the document, a run says so and changes no file, also with another answer`, t => {
    const h = hub(t, root, { entries: [entry(1, 0)] });
    h.written(), h.put("handover.taken", "{}\n"), h.report([entry(1, 2)]);
    const before = h.files(), r = h.run();
    assert.deepEqual([r.status, h.files()], [2, before]);
    assert.match(r.said, /^cannot hand over: a session took this document .*handover\.taken.*say it there\n$/);
  });

  test(`${name}: report.cjs keeps an answer when it runs again`, t => {
    const h = hub(t, root, { entries: [entry(1, 0, { of: [] })] });
    fs.writeFileSync(path.join(h.top, "night/report.json"), JSON.stringify({ followUps: [entry(1, 0, { of: [] })] }));
    spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts/report.cjs"), path.join(h.top, "night")]);
    const kept = JSON.parse(h.files()["report.json"]);
    assert.ok("lead" in kept, "it wrote the report anew");
    assert.deepEqual(kept.followUps[0].answer, entry(1, 0).answer);
  });
}
