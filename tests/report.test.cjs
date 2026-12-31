"use strict";
// Keeps true: report.cjs builds the final report from the hub's own records. It names every record the hub has said nothing about and writes
// no report.md until none is left; it keeps the hub's words and takes the facts anew; and it writes report.json and report.md alone.
require("./git-env.cjs");
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "report.cjs");
const js = (name, value) => `window.${name} = ${JSON.stringify(value, null, 1)};\n`;
const finding = (id, more = {}) => ({ id, round: 1, kind: "structure", file: "src/a.js", line: 12, to: 12, what: `what ${id}`, why: "why", suggests: "do it", outcome: "left", by: "script", now: { line: 14, to: 14 }, how: "", ...more });

// A closing hub with N1, which merged with a CI run, one review and one walkthrough. Every part can be changed.
function hub(t, { state = {}, n1 = {}, lanes = [], archive, findings = [], walk = {}, files = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "report-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  const item = { id: "N1", title: "Add the table", status: "merged", phases: 8, pr: 41, prUrl: "https://github.com/acme/app/pull/41", mergeSha: "0123456789abcdef", done: "The table is there.", reviewRound: 2, walkthrough: "N1-w1", ...n1 };
  put("state.js", js("HUB_STATE", { title: "Night notifications", lang: "en", lanes: [{ name: "Base", countsAsPr: true, items: [item] }, ...lanes], decisions: [], log: [], ...state }));
  if (archive) put("archive.js", js("HUB_ARCHIVE", archive));
  if (findings) put("reviews/N1.findings.json", JSON.stringify({ item: "N1", head: "a", rounds: 2, unread: [], findings }));
  put("walkthroughs/N1-w1.js", js("HUB_WALK", { item: "N1", round: 1, changes: [], unverified: [], followups: [], ...walk }));
  for (const [name, text] of Object.entries(files)) put(name, text);
  const run = () => {
    const r = spawnSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" });
    assert.strictEqual(r.stderr, "");
    return { status: r.status, out: r.stdout.trimEnd(), lines: r.stdout.trimEnd().split("\n") };
  };
  const json = () => JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8"));
  const md = () => fs.readFileSync(path.join(dir, "report.md"), "utf8");
  // What the hub does between two runs.
  const say = change => { const r = json(); change(r); put("report.json", JSON.stringify(r)); };
  // The answers a hub with nothing special gives, and words for every entry that has none.
  const fill = () => say(r => {
    r.lead ||= "Everything merged.";
    for (const k of ["noCi", "specChanges", "offBaseline", "kept"]) r[k] ||= [];
    for (const e of r.followUps) { e.title ||= `Title of ${e.of.join(" and ")}`; e.text ||= "What it does."; e.group ||= "more"; if (e.group === "bug") e.seen ??= false; }
    for (const e of r.care) e.text ||= `Nobody saw ${e.of.join(" and ")}.`;
    for (const d of r.alone) d.why ||= "It is easy to turn back.";
  });
  const done = () => { run(); fill(); const r = run(); assert.strictEqual(r.status, 0, r.out); return r; };
  return { dir, put, run, json, md, say, fill, done };
}
const exists = (h, name) => fs.existsSync(path.join(h.dir, name));
const part = (md, title) => { const at = md.indexOf(`## ${title}\n`); return at < 0 ? "" : md.slice(at).split("\n\n## ")[0]; };

test("every record that is open stands in the report, and none is written while one has no words", t => {
  const h = hub(t, {
    findings: [finding("r1.1"), finding("r1.2", { outcome: "fixed", how: "done" }), finding("r1.3", { outcome: "same", of: "r2.1" }), finding("r2.1", { kind: "existing" }), finding("r2.2", { kind: "unconfirmed" })],
    n1: { overruled: ["It needs a lock — one process writes"] },
    walk: { unverified: [{ what: "Safari", risk: "wide", check: "open it" }], followups: ["Move the old rows"] },
    state: { decisions: [{ id: "D1", by: "hub", status: "answered", text: "Split N1?", answer: "No.", items: ["N1"] }, { id: "HIGH-TOLD", by: "hub", status: "answered", text: "told", answer: "yes" },
      { id: "Q1", status: "answered", text: "Off at night?", answer: "Yes" }] },
  });
  const r = h.run();
  assert.strictEqual(r.status, 1);
  assert.deepStrictEqual(r.lines, [
    'missing: followUps: write "title" and "text" for N1 r1.1; N1 r2.1; N1 r2.2; N1 later.1',
    'missing: followUps: set "group" to bug, old, more or put, since no reviewer named the kind of N1 later.1',
    'missing: followUps: set "seen", true only for a bug that was seen to happen, else false: N1 r2.2',
    'missing: care: write "text", or move it to "settled" when it was verified since: N1 unverified.1',
    'missing: alone: write "why" for D1, from the log',
    "missing: lead: say what became of the feature, in one or two sentences",
    ...["noCi", "specChanges", "offBaseline", "kept"].map(k => `missing: ${k}: write the list, or [] when there is nothing`),
  ]);
  assert.ok(!exists(h, "report.md"));
  assert.deepStrictEqual(h.json().records["N1 r1.1"], { item: "N1", group: "more", place: "src/a.js:14", what: "what r1.1", why: "why", suggests: "do it" }, "the place it stands on now, and the reviewer's words");
  // One thing that is still missing holds the report back.
  h.fill();
  h.say(x => { x.care[0].text = " "; });
  assert.deepStrictEqual(h.run().lines, ['missing: care: write "text", or move it to "settled" when it was verified since: N1 unverified.1']);
  assert.ok(!exists(h, "report.md"));
  h.say(x => { x.care[0].text = "Safari was not tried."; });
  assert.strictEqual(h.run().out, "ok: report.md: 1 merged, 4 left to do");
  assert.deepStrictEqual(fs.readdirSync(h.dir).sort(), ["report.json", "report.md", "reviews", "state.js", "walkthroughs"], "it leaves no other file");
});

test("the report reads in its order, with the possible bugs first and one called a bug only when it was seen", t => {
  const h = hub(t, {
    n1: { done: "A | in the text." },
    findings: [finding("r1.1"), finding("r1.2", { kind: "existing" }), finding("r1.3", { kind: "unconfirmed" }), finding("r1.4", { kind: "late" }), finding("r1.5", { outcome: "fixed" })],
    walk: { afterApproval: true, changes: [{ what: "The limit is 5." }], verify: { command: "npm test", summary: "All 412 tests pass." } },
    state: { project: "Notifications", decisions: [{ id: "D1", by: "hub", status: "answered", text: "Split N1?", answer: "No.", items: ["N1"] }] },
    lanes: [{ name: "On hold", countsAsPr: false, items: [{ id: "N2", title: "Send a mail", status: "todo", ext: "On hold until May." }, { id: "P9", title: "Earlier work", status: "merged", pr: 9 }] }],
    files: { "handoff/n2.bundle": "x", "walkthroughs/N1-w2.js": js("HUB_WALK", { item: "N1", round: 2, changes: [{ what: "What you asked for." }], unverified: [], followups: [], verify: { command: "npm test", summary: "All 413 tests pass." } }) },
  });
  h.run();
  h.say(r => {
    Object.assign(r, { noCi: ["N1"], specChanges: ["Q1: it said 10 pm, now 11 pm."], offBaseline: ["N1: one level up, a migration."], next: "Stage 2 can start.", care: [{ of: [], text: "Try it once after the deploy." }] });
    r.followUps.find(e => e.of[0] === "N1 r1.4").seen = true;
    r.followUps.push({ of: [], group: "put", title: "Drop the old table", text: "After the deploy." });
  });
  h.fill();
  h.say(r => { r.kept = ["The branch n2, saved as old-n2.bundle."]; });
  assert.deepStrictEqual(h.run().lines, ["missing: kept: handoff/ holds n2.bundle; say of each what it is"], "a saved patch or bundle is named");
  h.say(r => { r.kept = ["n2.bundle: the work of N2 so far."]; });
  assert.strictEqual(h.run().out, "ok: report.md: 1 merged, 5 left to do");
  assert.strictEqual(h.md().replaceAll(require("node:url").pathToFileURL(h.dir).href, "file://<hub>"), `# Night notifications: final report

Everything merged.

## Merged pull requests

| Item | PR | Commit | What changed | Review | Walkthrough |
|---|---|---|---|---|---|
| N1 | [#41](https://github.com/acme/app/pull/41) (no CI ran) | 0123456 | A \\| in the text. | 2 rounds | [N1-w1](file://<hub>/walkthrough.html?w=N1-w1) |

## How each was checked

- N1: All 413 tests pass.

## Changed after the walkthrough was approved

- N1: The limit is 5.

## Not merged

- N2: Send a mail. On hold until May.

## What to know

- Try it once after the deploy.

## What is left

The reviews left 5 notes that did not block. 1 of them needs nothing more.

**Bugs**

1. Title of N1 r1.4: What it does. (N1, \`src/a.js:14\`)

**Suspected bugs, not confirmed**

2. Title of N1 r1.3: What it does. (N1, \`src/a.js:14\`)

**Problems from before this work**

3. Title of N1 r1.2: What it does. (N1, \`src/a.js:14\`)

**What would make it better**

4. Title of N1 r1.1: What it does. (N1, \`src/a.js:14\`)

**Put off**

5. Drop the old table: After the deploy.

## What you changed on the way

- Q1: it said 10 pm, now 11 pm.

## What the hub decided alone

- Split N1? No. It is easy to turn back.

## Workers started on another model or effort

- N1: one level up, a migration.

## What was kept

- n2.bundle: the work of N2 so far.

## The next stages

Stage 2 can start.

The hub is closed, and you can close this session.
`);
  assert.deepStrictEqual(h.json().followUps.map(e => [e.n, e.group]), [[1, "bug"], [2, "bug"], [3, "old"], [4, "more"], [5, "put"]], "the numbers the question about the issues goes by");
});

test("findings can share an entry, but none stands in two, none mixes kinds, and none goes without a reason", t => {
  const h = hub(t, { findings: [finding("r1.1"), finding("r1.2", { file: "src/b.js", kind: "tests" }), finding("r1.3", { kind: "existing" }), finding("r1.4")] });
  h.done();
  const [a, b] = ["N1 r1.1", "N1 r1.2"], entry = of => ({ of, title: "Two things", text: "One change." });
  h.say(r => { r.followUps = [entry([a, b, "N1 r1.3"]), entry(["N1 r1.4", b])]; });
  assert.deepStrictEqual(h.run().lines, ["missing: followUps 2: N1 r1.2 stands in followUps 1 already; take it out of one", "missing: N1 r1.1 + N1 r1.2 + N1 r1.3: they are of different kinds (more, old); give each kind an entry of its own"]);
  // One that is taken out comes back, until the hub says why nothing is left of it.
  h.say(r => { r.followUps = [entry([a, b]), entry(["N1 r1.3"])]; r.settled = [{ of: ["N1 r1.4"] }]; });
  assert.deepStrictEqual(h.run().lines, ['missing: settled: write "why" nothing is left of N1 r1.4']);
  h.say(r => { r.settled = []; });
  assert.deepStrictEqual(h.run().lines, ['missing: followUps: write "title" and "text" for N1 r1.4']);
  // The empty entry the script made for it gives way when the hub settles its record, or joins it to another entry.
  h.say(r => { r.settled = [{ of: ["N1 r1.4"], why: "N1's last round renamed it." }]; });
  assert.strictEqual(h.run().out, "ok: report.md: 1 merged, 2 left to do");
  assert.match(h.md(), /The reviews left 4 notes that did not block\. 1 of them needs nothing more\./);
  assert.match(h.md(), /2\. Two things: One change\. \(N1, `src\/a\.js:14`, `src\/b\.js:14`\)/);
  h.say(r => { r.settled = []; });
  h.run();
  h.say(r => { r.followUps.find(e => e.of.includes(a)).of.push("N1 r1.4"); });
  assert.strictEqual(h.run().out, "ok: report.md: 1 merged, 2 left to do");
  assert.deepStrictEqual(h.json().followUps.map(e => e.of), [["N1 r1.3"], [a, b, "N1 r1.4"]]);
  // An entry of its own that the hub began and did not write stays, and is asked for.
  h.say(r => { r.followUps.push({ of: [], group: "put", title: "", text: "" }); });
  assert.deepStrictEqual(h.run().lines, ['missing: followUps: write "title" and "text" for one of your own']);
});

test("a later run takes the facts anew and keeps every word of the hub", t => {
  const h = hub(t, { findings: [finding("r1.1"), finding("r1.2")], state: { decisions: [{ id: "D1", by: "hub", status: "answered", text: "Split N1?", answer: "No.", items: ["N1"] }] } });
  h.done();
  assert.match(h.md(), /- Split N1\? No\. It is easy to turn back\./);
  const before = [h.md(), JSON.stringify(h.json())];
  h.run();
  assert.deepStrictEqual([h.md(), JSON.stringify(h.json())], before, "a second run changes nothing");
  // An issue was filed and a leftover deleted; then a finding turned out to be fixed, and one more came.
  h.say(r => { r.followUps[0].issue = "https://github.com/acme/app/issues/50"; r.deleted = ["shots: 12 MB"]; });
  h.run();
  assert.match(h.md(), /1\. Title of N1 r1\.1: What it does\. \(N1, `src\/a\.js:14`\) → https:\/\/github\.com\/acme\/app\/issues\/50\n/);
  assert.match(h.md(), /## What was deleted from this folder\n\n- shots: 12 MB\n\nThe hub is closed, and you can close this session\.\n$/);
  h.put("reviews/N1.findings.json", JSON.stringify({ item: "N1", rounds: 2, unread: [], findings: [finding("r1.1", { now: { line: 30, to: 30 } }), finding("r1.2", { outcome: "fixed", how: "x" }), finding("r2.1")] }));
  assert.deepStrictEqual(h.run().lines, ['missing: followUps 2: N1 r1.2 is no open record; take it out of "of", and correct the words that were about it', 'missing: followUps: write "title" and "text" for N1 r2.1']);
  h.say(r => { r.followUps = r.followUps.filter(e => !e.of.includes("N1 r1.2")); });
  h.run(); h.fill(); h.run();
  assert.match(h.md(), /1\. Title of N1 r1\.1: What it does\. \(N1, `src\/a\.js:30`\) → https/, "the words stay, on the line it has now");
  assert.match(h.md(), /2\. Title of N1 r2\.1/);
});

test("an item without a record is read from its saved verdicts, and the hub is told to look at each finding", t => {
  const verdict = (n, ...lines) => ({ [`reviews/N1-r${n}.md`]: `VERDICT: PASS\n${lines.join("\n")}\n` }), line = (at, what) => `[non-blocking:unconfirmed] src/a.js:${at} — ${what} — why — do it`;
  const old = hub(t, { findings: null, n1: { reviewRound: 1 }, files: verdict(1, line(3, "it may stop")) });
  assert.strictEqual(old.run().lines.at(-1), "look: N1 r1.1 src/a.js:3 (nobody recorded what became of it)");
  old.fill();
  assert.strictEqual(old.run().out, "ok: report.md: 1 merged, 1 left to do", "with its words written, the hub has looked");
  // A round after the last record, one that cannot be read, and a finding the record lists for the hub.
  const h = hub(t, { findings: [finding("r1.1", { outcome: "look", now: null, how: "the code there changed since round 1" })], files: { ...verdict(1, line(3, "known")), ...verdict(2, line(4, "known too")), ...verdict(3, line(5, "new")), "reviews/N1-r4.md": "It is fine.\n" } });
  assert.deepStrictEqual(h.run().lines.filter(l => l.startsWith("look:")), ["look: N1 r3.1 src/a.js:5 (nobody recorded what became of it)", "look: N1 r1.1 src/a.js:12 (the code there changed since round 1)",
    "look: N1 r4 N1-r4.md is not in the verdict form (its findings cannot be read)"]);
  // A walkthrough that is broken does not hold the close up: the hub is told to read it.
  h.put("walkthroughs/N1-w2.js", "window.HUB_WALK = {");
  h.run();
  assert.match(h.json().records["N1 w2"].what, /^walkthroughs\/N1-w2\.js cannot be read \(/);
  assert.deepStrictEqual(h.json().care.map(e => e.of), [["N1 w2"]]);
});

test("what archive.cjs moved is read as well, and the stub in state.js wins", t => {
  const h = hub(t, { n1: { mergeSha: undefined, done: undefined, overruled: undefined, prUrl: undefined, walkthrough: "N1-w1" },
    archive: { items: { N1: { mergeSha: "fedcba9876", done: "Moved.", overruled: ["no — why"], walkthrough: "N1-w0", prUrl: "https://github.com/acme/app/pull/41" } }, decisions: [{ id: "D1", by: "hub", status: "answered", text: "Old?", answer: "Yes.", items: ["N1"] }], workers: [] } });
  h.done();
  assert.match(h.md(), /\| N1 \| \[#41\]\(https:\/\/github\.com\/acme\/app\/pull\/41\) \| fedcba9 \| Moved\. \| 2 rounds \| \[N1-w1\]\(file:/);
  assert.match(h.md(), /- Old\? Yes\. It is easy to turn back\./);
  assert.ok(h.md().includes('The review of N1 said: "no". The hub set it aside: why'));
});

test("a Korean hub gets a Korean report", t => {
  const h = hub(t, { state: { lang: "ko" }, findings: [finding("r1.1", { kind: "late" })] });
  h.done();
  for (const words of ["# Night notifications: 최종 보고서", "## 병합한 PR", "| 2회 |", "## 남은 일", "**버그 의심**", "리뷰에서 병합을 막지 않은 지적이 1건 나왔고, 그중 0건은 더 할 일이 없습니다."]) assert.ok(h.md().includes(words), words);
  assert.ok(h.md().endsWith("\n\n허브를 닫았습니다. 이 세션은 닫으셔도 됩니다.\n"));
  h.say(r => { r.followUps[0].seen = true; });
  h.run();
  const all = hub(t, { state: { lang: "ko" }, findings: [finding("r1.1", { outcome: "fixed" })], n1: { overruled: ["잠금이 필요합니다 — 쓰는 프로세스가 하나뿐입니다."] } });
  all.done();
  for (const words of ["지적이 1건 나왔고, 모두 더 할 일이 없습니다.", '- N1 리뷰의 지적을 받아들이지 않았습니다: "잠금이 필요합니다". 쓰는 프로세스가 하나뿐입니다.', "남은 일이 없습니다."]) assert.ok(all.md().includes(words), words);
  assert.ok(h.md().includes("**버그**") && !h.md().includes("**버그 의심**"));
});

test("a stage hub names the next stages, and a list names only what is there", t => {
  const h = hub(t, { state: { project: "Notifications" } });
  h.run(); h.fill();
  assert.deepStrictEqual(h.run().lines, ['missing: next: name the stages that can start now and what the others wait for, or "" after the last stage']);
  h.say(r => { r.next = ""; r.noCi = ["N7"]; });
  assert.deepStrictEqual(h.run().lines, ["missing: noCi: no merged item is called N7"]);
  h.say(r => { r.noCi = []; });
  assert.strictEqual(h.run().status, 0);
  assert.strictEqual(part(h.md(), "What is left"), "## What is left\n\nNothing is left to do.\n\nThe hub is closed, and you can close this session.\n");
});

test("it refuses with the reason and leaves the hub's words as they were", t => {
  const h = hub(t);
  h.done();
  const md = h.md();
  h.put("report.json", '{ "lead": "my words", }');
  let r = h.run();
  assert.strictEqual(r.status, 2);
  assert.match(r.out, /^cannot report: report\.json is not JSON \(.*\); correct it, your words are in it$/);
  assert.deepStrictEqual([fs.readFileSync(path.join(h.dir, "report.json"), "utf8"), h.md()], ['{ "lead": "my words", }', md]);
  fs.rmSync(path.join(h.dir, "report.json"));
  h.put("reviews/N1.findings.json", "{");
  assert.match(h.run().out, /^cannot report: reviews\/N1\.findings\.json cannot be read \(.*\); move it aside, and the saved verdicts are read in its place$/);
  h.put("state.js", "window.HUB_STATE = {");
  r = h.run();
  assert.deepStrictEqual([r.status, /^cannot report: state\.js does not run \(/.test(r.out), exists(h, "report.json")], [2, true, false]);
});

test("a value of another form is said and never dropped, and nothing is written then", t => {
  const h = hub(t);
  h.done();
  const good = h.json(), md = h.md();
  for (const [change, why] of [
    [{ followUps: ["Drop the old table"] }, '"followUps" has to be a list of { } entries'], [{ care: { text: "Safari" } }, '"care" has to be a list of { } entries'], [{ specChanges: [{ line: "Q1" }] }, '"specChanges" has to be a list of texts'],
    [{ kept: "the branch n2" }, '"kept" has to be a list of texts'], [{ deleted: "shots: 12 MB" }, '"deleted" has to be a list of texts'], [{ next: ["Stage 2"] }, '"next" has to be a text'], [{ followups: [] }, 'it knows no "followups"'],
    [{ settled: [{ of: "N1 r1.1", why: "x" }] }, 'settled 1: "of" has to be a list of records, such as ["N1 r1.1"]'], [{ followUps: [{ of: [], group: "bugs", title: "a", text: "b" }] }, 'followUps 1: "group" is one of bug, old, more, put'],
    [{ followUps: [{ of: [], group: "bug", seen: "yes" }] }, 'followUps 1: "seen" is true or false'], [{ followUps: [{ of: [], group: "put", title: "a", text: "b", issue: 50 }] }, 'followUps 1: "issue" has to be a text'],
  ]) {
    const text = JSON.stringify({ ...good, ...change });
    h.put("report.json", text);
    const r = h.run();
    assert.deepStrictEqual([r.status, r.out], [2, `cannot report: report.json: ${why}; correct it, your words are in it`]);
    assert.deepStrictEqual([fs.readFileSync(path.join(h.dir, "report.json"), "utf8"), h.md()], [text, md]);
  }
});

test("words never move to another record", t => {
  const walk = (...unverified) => js("HUB_WALK", { item: "N1", round: 1, changes: [], followups: [], unverified });
  const h = hub(t, { walk: { unverified: "Nobody tried Safari." } });
  h.done();
  assert.strictEqual(h.json().records["N1 unverified.1"].what, "Nobody tried Safari.", "a round of an older template holds one text");
  h.say(r => { r.care[0].text = "Try it in Safari."; });
  h.put("walkthroughs/N1-w1.js", walk({ what: "Nobody tried 1,000 users." }));
  assert.deepStrictEqual(h.run().lines, ['missing: care 1: N1 unverified.1 is another record now; take "N1 unverified.1, before: Nobody tried Safari." out of "of", and correct the words that were about it',
    'missing: care: write "text", or move it to "settled" when it was verified since: N1 unverified.1']);
  assert.strictEqual(h.run().lines[0], 'missing: care 1: N1 unverified.1, before: Nobody tried Safari. is no open record; take it out of "of", and correct the words that were about it', "it is asked for until the hub corrected it");
  h.say(r => { r.care = r.care.filter(e => !e.text); });
  h.run(); h.fill();
  assert.strictEqual(h.run().status, 0);
  assert.ok(!h.md().includes("Safari"));
});

test("a finding the hub set aside is told with its decisions, with its reason, and not as something that is left", t => {
  const h = hub(t, { findings: [finding("r1.1", { what: "it ends with 0 — always", kind: "unconfirmed" }), finding("r1.2")], n1: { overruled: ["it ends with 0 — always — it ends with 2", "It needs a lock"] } });
  assert.ok(h.run().lines.includes('missing: alone: write "why" for N1 overruled.2, from the log'), "one without a reason asks for it");
  assert.deepStrictEqual(Object.keys(h.json().records), ["N1 r1.2"], "a finding that did not block and was set aside is not asked for twice");
  h.fill();
  assert.strictEqual(h.run().out, "ok: report.md: 1 merged, 1 left to do");
  assert.ok(h.md().includes('## What the hub decided alone\n\n- The review of N1 said: "it ends with 0 — always". The hub set it aside: it ends with 2\n- The review of N1 said: "It needs a lock". The hub set it aside: It is easy to turn back.\n'));
  assert.match(h.md(), /The reviews left 2 notes that did not block\. 1 of them needs nothing more\./);
  assert.doesNotMatch(h.md(), /Suspected bugs/);
  h.say(r => { r.alone[0].why = "The CLI ends with 2, as I saw."; });
  h.run();
  assert.ok(h.md().includes("The hub set it aside: The CLI ends with 2, as I saw."), "the hub's own words win");
});

test("each decision the hub took alone keeps its own reason, and one that is recorded nowhere is said", t => {
  const by = d => ({ by: "hub", status: "answered", ...d }), d = [by({ answer: "Merged #41 with --admin." }), by({ answer: "Overruled the lock." }), by({ id: "D1", text: "Split N1?", answer: "No." })];
  const h = hub(t, { state: { decisions: d }, archive: { items: {}, workers: [], decisions: [d[2]] } });
  assert.ok(h.run().lines.includes('missing: alone: write "why" for D1; Merged #41 with --admin.; Overruled the lock., from the log'), "a decision in both files is one");
  h.say(r => { for (const x of r.alone) x.why = `Why ${x.answer}`; });
  h.fill();
  assert.strictEqual(h.run().status, 0);
  assert.strictEqual(part(h.md(), "What the hub decided alone").split("\n\nThe hub is closed")[0], "## What the hub decided alone\n\n- Split N1? No. Why No.\n- Merged #41 with --admin. Why Merged #41 with --admin.\n- Overruled the lock. Why Overruled the lock.");
  h.say(r => { r.alone.push({ id: "", text: "", answer: "Raised the ceiling.", why: "Two workers waited." }); });
  assert.deepStrictEqual(h.run().lines, ['missing: alone: no decision of yours in state.js reads like Raised the ceiling.; record it there first, or move its "why" and take it out']);
  assert.strictEqual(h.json().alone.at(-1).why, "Two workers waited.");
});

test("work that merged outside a lane of pull requests is in the report, and work that did not merge names its notes", t => {
  const lane = (...items) => ({ name: "On hold", countsAsPr: false, items });
  const h = hub(t, { state: { workers: [{ item: "N2", tone: "done" }] }, lanes: [lane({ id: "N2", title: "Parked, then merged", status: "merged", pr: 42, mergeSha: 1234567 }, { id: "R1", title: "A look at the cost", status: "merged" }, { id: "P9", title: "Of another owner", status: "merged", pr: 9 },
    { id: "N3", title: "Send a mail", status: "todo", pr: 43, ext: "On hold.", overruled: ["no — why"] })], files: { "reviews/N3-r1.md": "VERDICT: PASS\n[non-blocking:late] src/b.js:4 — it stops — why — go on\n" } });
  h.done();
  assert.deepStrictEqual(h.json().items.map(i => i.id), ["N1", "N2", "R1"]);
  assert.match(h.md(), /\| N2 \| #42 \| 1234567 \| Parked, then merged \|/);
  assert.match(h.md(), /- N3: Send a mail \(#43\)\. On hold\. Its reviews left 2 notes, in `reviews\/`\./);
  // A verdict or a walkthrough the state names and the folder lacks is said.
  const gone = hub(t, { findings: null, n1: { reviewRound: 2, walkthrough: "N1-w3" }, files: { "reviews/N1-r1.md": "VERDICT: PASS\n" } });
  gone.run();
  assert.deepStrictEqual(Object.values(gone.json().records).map(r => r.what), ["reviews/N1-r2.md is not there", "walkthroughs/N1-w3.js is not there"]);
});
