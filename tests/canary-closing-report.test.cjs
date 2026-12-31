"use strict";
// closing-page: `report.cjs` of the preview holds in report.json what the developer needs to decide each thing that is left, and what the closing
// page shows beside it. Each case runs a copy's script over a hub folder in a temp folder. What both channels share is in report.test.cjs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { copies, whileExperiment } = require("./channel.cjs");

const NAME = "closing-page", ROOT = path.join(__dirname, "..");
const js = (name, value) => `window.${name} = ${JSON.stringify(value)};\n`;
const finding = (id, kind) => ({ id, round: 1, kind, file: "src/a.js", line: 12, what: `what ${id}`, why: "why", suggests: "do it", outcome: "left" });
const DECIDED = { when: "On a slow line.", leave: "Two mails go out.", size: "One line.", evidence: "Round 1 of N1.", mark: "calc", undo: false, recommend: "Fix it right away", why: "It is small." };
const STANDARD = {
  en: [["File it as an issue", "work"], ["Fix it right away", "work"], ["Do not do it", "none"], ["Decide later", "later"]],
  ko: [["이슈로 등록", "work"], ["바로 고치기", "work"], ["하지 않음", "none"], ["나중에 정함", "later"]],
};
const OWN = [{ name: "Delete it in two weeks", text: "A new session asks again then.", does: "work" }, { name: "Leave it open", text: "The hand-over says so.", does: "later" }];

// A closing hub whose N1 left a possible bug (r1.1), something to make better (r1.2) and one thing nobody verified. The hub set r1.3 aside.
function hub(t, root, state = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "closing-report-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  const item = { id: "N1", title: "Add the table", status: "merged", pr: 41, reviewRound: 1, walkthrough: "N1-w1", overruled: ["what r1.3 — One process writes."] };
  put("state.js", js("HUB_STATE", { title: "Night", lang: "en", lanes: [{ name: "Base", items: [item, { id: "N2", title: "Send a mail", status: "todo" }] }], decisions: [], log: [], ...state }));
  put("reviews/N1.findings.json", JSON.stringify({ item: "N1", rounds: 1, findings: [finding("r1.1", "unconfirmed"), finding("r1.2", "tests"), finding("r1.3", "late")] }));
  put("walkthroughs/N1-w1.js", js("HUB_WALK", { unverified: ["Nobody tried Safari."], followups: [] }));
  const run = (from = root) => { const r = spawnSync(process.execPath, [path.join(ROOT, from, "skills/hub/scripts/report.cjs"), dir], { encoding: "utf8", env: { ...process.env, TZ: "Asia/Seoul" } }); assert.equal(r.stderr, ""); return { status: r.status, lines: r.stdout.trimEnd().split("\n") }; };
  const json = () => JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8"));
  const say = change => { const r = json(); change(r); put("report.json", JSON.stringify(r)); };
  const md = () => fs.existsSync(path.join(dir, "report.md")) ? fs.readFileSync(path.join(dir, "report.md"), "utf8") : "";
  const words = r => { r.lead = "It merged."; for (const k of ["noCi", "specChanges", "offBaseline", "kept"]) r[k] = []; for (const e of r.followUps) Object.assign(e, { title: `Title ${e.of}`, text: "What it does." }); };
  // Every answer the script asks for. `more` goes over the first follow-up, the possible bug.
  const fill = (more = {}) => say(r => {
    words(r);
    for (const e of r.followUps) Object.assign(e, DECIDED, { recommend: STANDARD[state.lang || "en"][1][0] });
    Object.assign(r.followUps[0], more);
    r.care[0] = { ...r.care[0], title: "Safari was not tried", text: "Open it there once." };
    Object.assign(r, { checks: [], stalls: [], span: { began: "2026-11-08 09:00", merged: "" } });
  });
  return { put, run, json, say, md, words, fill };
}
const about = (h, field) => h.run().lines.filter(l => l.startsWith("missing:") && l.includes(`"${field}"`));

for (const { name, root } of copies(NAME)) {
  test(`${name}: each field a decision needs is asked for by its name and its entry's, and no report is written before all are there`, t => {
    const h = hub(t, root);
    h.run();
    h.fill();
    assert.deepEqual(h.run(), { status: 0, lines: ["ok: report.md: 1 merged, 2 left to do"] });
    const whole = h.json(), written = h.md();
    for (const [field, none] of [["when", ""], ["leave", " "], ["size", ""], ["evidence", ""], ["mark", ""], ["undo", null], ["recommend", ""], ["why", undefined]]) {
      h.put("report.json", JSON.stringify(whole));
      h.say(r => { r.followUps[1][field] = none; r.lead = "Said anew."; });
      const r = h.run();
      assert.equal(r.status, 1, field);
      assert.equal(r.lines.length, 1, `${field}: one line`);
      assert.match(r.lines[0], new RegExp(`^missing: followUps: (write|set) "${field}".* for N1 r1\\.2$`));
      assert.deepEqual([h.json().lead, h.md()], ["Said anew.", written], `${field}: report.json is written and report.md is not`);
    }
    // One of the hub's own has no record: its title names it.
    h.put("report.json", JSON.stringify(whole));
    h.say(r => { r.followUps.push({ of: [], group: "put", ...DECIDED, title: "Drop the old table", text: "x", leave: "" }); });
    assert.match(h.run().lines.join(), /^missing: followUps: write "leave".* for "Drop the old table"$/);
  });

  for (const lang of ["en", "ko"]) test(`${name}: an entry without options of its own gets the four standard ones, in the language of the hub (${lang})`, t => {
    const h = hub(t, root, { lang }), options = () => h.json().followUps.map(e => e.options);
    h.run();
    const first = JSON.stringify(h.json());
    h.run();
    assert.equal(JSON.stringify(h.json()), first, "a second run changes nothing");
    for (const all of options()) {
      assert.deepEqual((all || []).map(o => [o.name, o.does]), STANDARD[lang]);
      assert.ok(all.every(o => o.text.length > 10 && /[가-힣]/.test(o.text) === (lang === "ko")), "each says what choosing it sets off");
    }
    // Standard ones that stand there in the other language are no words of the hub's.
    const [now, other] = [options()[0], lang === "en" ? "ko" : "en"], twin = hub(t, root, { lang: other });
    twin.run();
    twin.say(r => { r.followUps[0].options = now; });
    twin.run();
    assert.deepEqual(twin.json().followUps[0].options.map(o => o.name), STANDARD[other].map(o => o[0]));
  });

  test(`${name}: options the hub wrote stay over every run, and each thing they lack is said`, t => {
    const h = hub(t, root), said = () => h.run().lines;
    h.run();
    h.fill({ options: OWN, recommend: OWN[0].name });
    for (const run of [1, 2]) {
      assert.equal(h.run().status, 0, `run ${run}`);
      assert.deepEqual(h.json().followUps[0].options, OWN, `run ${run}`);
      assert.equal((h.json().followUps[1].options || []).length, 4, "and the other entry keeps the standard ones");
    }
    // A standard one with another text is the hub's own.
    const changed = h.json().followUps[1].options.map((o, i) => i ? o : { ...o, text: "With the logs of May." });
    h.say(r => { r.followUps[1].options = changed; });
    h.run();
    assert.deepEqual(h.json().followUps[1].options, changed);
    h.say(r => { r.followUps[0].recommend = "Fix it right away"; });
    assert.deepEqual(said(), ['missing: N1 r1.1: "recommend" is "Fix it right away", and its options are "Delete it in two weeks", "Leave it open"']);
    for (const [options, lacks] of [
      [[OWN[1]], "at least two"], [[OWN[0], { ...OWN[1], name: OWN[0].name }], "names that differ"], [[OWN[0], { ...OWN[1], does: "none" }], 'one that "does" later'],
      [[OWN[0], { ...OWN[1], text: "" }], 'a "name", a "text" and a "does" in each'],
    ]) {
      h.say(r => { Object.assign(r.followUps[0], { options, recommend: options[0].name }); });
      assert.deepEqual(said(), [`missing: N1 r1.1: "options" of its own need ${lacks}`]);
      assert.deepEqual(h.json().followUps[0].options, options, "and they stay as the hub wrote them");
    }
  });

  test(`${name}: the mark alone says whether it is a bug or a suspected one, and which are the developer's own to judge`, t => {
    const h = hub(t, root);
    h.run();
    for (const [mark, undo, bug, ask] of [["seen", false, true, false], ["calc", false, false, false], ["fact", false, false, false], ["none", false, false, true], ["seen", true, true, true], ["none", true, false, true]]) {
      h.fill({ mark, undo, seen: mark !== "seen" }); // an older "seen" that says the opposite
      assert.equal(h.run().status, 0);
      assert.deepEqual([h.md().includes("**Bugs**\n\n1. Title N1 r1.1"), h.md().includes("**Suspected bugs, not confirmed**\n\n1. Title N1 r1.1")], [bug, !bug], mark);
      assert.deepEqual(h.json().followUps.map(e => e.ask), [ask, false], `${mark}, undo ${undo}`);
      assert.ok(!("seen" in h.json().followUps[0]), "one truth");
    }
    h.say(r => { Object.assign(r.followUps[1], { undo: true, ask: false }); });
    h.run();
    assert.deepEqual(h.json().followUps.map(e => e.ask), [true, true], "the script writes it anew");
    assert.ok(h.md().includes('"what r1.3". The hub set it aside: One process writes.') && !JSON.stringify(h.json().followUps).includes("r1.3"), "what the hub set aside is not among what is left");
  });

  test(`${name}: a report.json of Stable's script is taken over, asks for what it lacks, and loses no word`, t => {
    const h = hub(t, root);
    h.run("");
    h.say(r => { h.words(r); r.care[0].text = "Safari."; r.followUps[0].seen = true; r.followUps[0].issue = "https://x/1"; r.followUps[1].text = ""; r.settled = []; });
    h.run("");
    const before = h.json(), r = h.run(), after = h.json();
    assert.equal(r.status, 1);
    assert.ok(r.lines.every(l => l.startsWith("missing: ")), r.lines.join("\n"));
    for (const field of ["mark", "undo", "when", "recommend"]) assert.match(about(h, field).join(), /for N1 r1\.1; N1 r1\.2$/, field);
    assert.match(about(h, "title").join("\n"), /^missing: care: .*N1 unverified\.1$/m);
    before.followUps.forEach((e, i) => { for (const [k, v] of Object.entries(e)) assert.deepEqual(after.followUps[i][k], v, `followUps ${i + 1}: ${k}`); });
    assert.deepEqual([after.lead, after.care[0].text], [before.lead, before.care[0].text]);
    // What the hub began to write on an entry without a title is a word as well: it does not go when its record does.
    const whole = h.json(), only = JSON.stringify({ item: "N1", rounds: 1, findings: [finding("r1.1", "unconfirmed")] });
    h.put("reviews/N1.findings.json", only);
    for (const word of [{ when: "In May." }, { mark: "fact" }, { undo: false }, { seen: true }, { options: OWN }]) {
      h.put("report.json", JSON.stringify({ ...whole, followUps: [whole.followUps[0], { of: ["N1 r1.2"], ...word }] }));
      h.run();
      const [key] = Object.keys(word);
      assert.deepEqual((h.json().followUps[1] || {})[key], word[key], key);
    }
  });

  for (const [lang, parts] of [
    ["en", ["## What was checked at the end\n\n- The whole suite: passed. 412 tests.\n- The links: failed. One is dead.\n\n## Not merged", "- N1: Safari was not tried: Open it there once.", "## What stood still\n\nThe run began at 2026-11-08 09:00, and the last merge was at 2026-11-09 14:20.\n\n- N2 (1 h 50 min): It waited at a prompt. For a login.\n- 25 min: The limit was used up. It went on by itself."]],
    ["ko", ["## 마지막에 확인한 것\n\n- The whole suite: 통과. 412 tests.\n- The links: 실패. One is dead.\n\n## 병합하지 않은 것", "- N1: Safari was not tried: Open it there once.", "## 멈춘 일\n\n2026-11-08 09:00에 시작해 2026-11-09 14:20에 마지막으로 병합했습니다.\n\n- N2 (1시간 50분): It waited at a prompt. For a login.\n- 25분: The limit was used up. It went on by itself."]],
  ]) test(`${name}: report.md holds the title of what to know, the checks, the stalls and the time of the run (${lang})`, t => {
    const h = hub(t, root, { lang });
    h.run();
    h.fill();
    h.say(r => {
      r.checks = [{ title: "The whole suite", text: "412 tests.", ok: true }, { title: "The links", text: "One is dead.", ok: false }];
      r.stalls = [{ item: "N2", title: "It waited at a prompt.", text: "For a login.", minutes: 110 }, { item: "", title: "The limit was used up.", text: "It went on by itself.", minutes: 25 }];
      r.span = { began: "2026-11-08 09:00", merged: "2026-11-09 14:20" };
    });
    assert.equal(h.run().status, 0);
    for (const part of parts) assert.ok(h.md().includes(part), `${part}\n\nin\n\n${h.md()}`);
    for (const word of ["Two mails go out.", "It is small.", STANDARD[lang][0][0]]) assert.ok(!h.md().includes(word), "what a decision needs is not in it");
    // It is written before the close, and a hub can wait for the developer after it: it never says that the hub is closed.
    assert.equal(h.md().trimEnd().split("\n").at(-1), lang === "en" ? "Once the hub is closed, you can close this session." : "허브가 닫히면 이 세션은 닫으셔도 됩니다.");
    // With nothing that stood still the report says so, and what nobody can tell has no line.
    h.say(r => { r.stalls = []; r.span.merged = ""; });
    h.run();
    assert.ok(h.md().includes(lang === "en" ? "still\n\nThe run began at 2026-11-08 09:00.\n\nNothing stood still.\n\n" : "멈춘 일\n\n2026-11-08 09:00에 시작했습니다.\n\n멈춘 일은 없습니다.\n\n"), h.md());
  });

  test(`${name}: the checks, the stalls and the time of the run are asked for, and never what nobody can know`, t => {
    const h = hub(t, root);
    h.run();
    h.fill();
    h.say(r => { delete r.checks; r.stalls = null; delete r.span; });
    assert.deepEqual(h.run().lines, ["missing: checks: write the list, or [] when there is nothing", "missing: stalls: write the list, or [] when there is nothing",
      'missing: span: write "began", when the run began, as "YYYY-MM-DD HH:MM", or "" when no record says it', 'missing: span: write "merged", when the last pull request merged, as "YYYY-MM-DD HH:MM", or "" when no record says it']);
    h.say(r => { Object.assign(r, { checks: [{ title: "The suite" }], stalls: [{ item: "N9", title: "It waited", text: "x", minutes: 3 }, {}], span: { began: "", merged: "" } }); });
    assert.deepEqual(h.run().lines, ['missing: checks: write "text", what came out, for "The suite"', 'missing: checks: set "ok", true when it passed, else false, for "The suite"',
      'missing: stalls: set "item" to its id, or "" for the whole run, for entry 2', 'missing: stalls: write "title", what stood still, for entry 2', 'missing: stalls: write "text", why and how it went on, for entry 2', 'missing: stalls: set "minutes", for how long, for entry 2',
      "missing: stalls: no item is called N9"]);
    // Without a pull request that merged there is no time to ask for.
    h.put("state.js", js("HUB_STATE", { title: "Night", lang: "en", lanes: [] }));
    h.say(r => { delete r.span; });
    assert.ok(h.run().lines.some(l => l.includes('"began"')) && !h.run().lines.some(l => l.includes('"merged"')));
    // One that merges after that run has a time, and what the script left open does not stand for it.
    h.put("state.js", js("HUB_STATE", { title: "Night", lang: "en", lanes: [{ id: "a", items: [{ id: "N1", title: "Add the table", status: "merged", pr: 41 }] }] }));
    assert.ok(h.run().lines.some(l => l.includes('"merged"')), "a merge after the first run is asked for");
  });

  test(`${name}: the run began when the dashboard says it did, and the hub is asked only where no record holds it`, t => {
    const h = hub(t, root);
    h.put("live.js", js("HUB_LIVE", { startedAt: "2026-11-08T00:05:30.000Z" }));
    h.run();
    h.say(r => { r.span = { merged: "" }; });
    assert.ok(!about(h, "began").length, "it is not asked for");
    assert.equal(h.json().span.began, "2026-11-08 09:05", "in local time");
    h.fill();
    assert.equal(h.run().status, 0);
    assert.ok(h.md().includes("The run began at 2026-11-08 09:05."), "the record wins over another time in report.json, so the report and the dashboard name one");
    // Without a time in it, or with a file that cannot be read, the hub's own time stands, and is asked for where there is none.
    for (const live of [js("HUB_LIVE", {}), js("HUB_LIVE", { startedAt: "1970-01-01T00:00:00.000Z" }), "window.HUB_LIVE = {"]) {
      h.put("live.js", live);
      h.fill();
      assert.deepEqual([h.run().status, h.json().span.began], [0, "2026-11-08 09:00"], live);
      h.say(r => { delete r.span.began; });
      assert.equal(about(h, "began").length, 1, live);
    }
  });

  test(`${name}: a value of another form in a new field is refused by its entry, and nothing is written`, t => {
    const h = hub(t, root);
    h.run();
    h.fill();
    h.run();
    const good = h.json(), md = h.md(), first = more => ({ followUps: [{ ...good.followUps[0], ...more }, good.followUps[1]] });
    for (const [change, why] of [
      [first({ when: ["May"] }), 'followUps 1: "when" has to be a text'], [first({ mark: "sure" }), 'followUps 1: "mark" is one of seen, calc, none, fact'], [first({ undo: "yes" }), 'followUps 1: "undo" is true or false'],
      [first({ options: ["Fix it"] }), 'followUps 1: "options" has to be a list of { name, text, does }, where "does" is one of work, none, later'], [first({ options: [{ ...OWN[0], does: "fix" }, OWN[1]] }), 'followUps 1: "options" has to be a list of { name, text, does }, where "does" is one of work, none, later'],
      [{ care: [{ of: [], title: 1, text: "x" }] }, 'care 1: "title" has to be a text'], [{ checks: ["The suite"] }, '"checks" has to be a list of { } entries'], [{ checks: [{ title: "a", text: "b", ok: "yes" }] }, 'checks 1: "ok" is true or false'],
      [{ stalls: [{ item: 2 }] }, 'stalls 1: "item" has to be a text'], [{ stalls: [{ item: "N1", minutes: "110" }] }, 'stalls 1: "minutes" is a whole number above 0'], [{ span: { began: "yesterday" } }, '"span" has to be { began, merged }, each a time as "YYYY-MM-DD HH:MM" or ""'],
    ]) {
      const text = JSON.stringify({ ...good, ...change });
      h.put("report.json", text);
      assert.deepEqual(h.run(), { status: 2, lines: [`cannot report: report.json: ${why}; correct it, your words are in it`] });
      assert.deepEqual([JSON.stringify(h.json()), h.md()], [text, md]);
    }
  });

  test(`${name}: the head of the script and the hub's instructions name each field`, () => {
    const read = file => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8"), head = read("scripts/report.cjs").split("\nconst ")[0];
    const step = read("references/cleanup.md").split("\n4. **The final report.**")[1].split("\n5. ")[0];
    for (const field of ["when", "leave", "size", "evidence", "mark", "undo", "options", "recommend", "why", "does", "checks", "ok", "stalls", "minutes", "span"]) {
      assert.match(head, new RegExp(`\\b${field}\\b`), `the head: ${field}`);
      assert.ok(step.includes(`\`${field}\``), `cleanup.md, step 4: ${field}`);
    }
    assert.match(step, /`fact` \(/, "each value of mark says when it fits");
    assert.doesNotMatch(step, /nothing but step 5/, "step 6 has a question of its own");
    assert.doesNotMatch(head + step, /`seen` to true|\bseen, for a bug/, "nothing asks for the old field");
  });
}

whileExperiment(NAME, "Stable's script asks for what it asked for before, and for nothing of the preview", t => {
  const h = hub(t, "");
  assert.deepEqual(h.run().lines, ['missing: followUps: write "title" and "text" for N1 r1.1; N1 r1.2', 'missing: followUps: set "seen", true only for a bug that was seen to happen, else false: N1 r1.1',
    'missing: care: write "text", or move it to "settled" when it was verified since: N1 unverified.1', "missing: lead: say what became of the feature, in one or two sentences",
    ...["noCi", "specChanges", "offBaseline", "kept"].map(k => `missing: ${k}: write the list, or [] when there is nothing`)]);
  assert.deepEqual(Object.keys(h.json().followUps[0]), ["n", "of", "group", "seen", "title", "text", "issue"]);
});
