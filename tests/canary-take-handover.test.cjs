"use strict";
// take-handover: a session started with the line of a hand-over document finds that document with `takeover.cjs`, takes it once and goes on
// from what was decided at the close. The script runs over hub folders of the test, with documents that the packaged `handover.cjs` wrote.
// What cannot be read is never "there is none", and what was put off or not answered never work.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const FEATURE = "take-handover", ROOT = path.join(__dirname, ".."), WRITER = path.join(ROOT, "canary/skills/hub/scripts/handover.cjs");
const script = root => path.join(ROOT, root, "skills/hub/scripts/takeover.cjs");
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const OPTIONS = ["work", "none", "later"].map(does => ({ name: `It leads to ${does}`, text: `Sets off ${does}.`, does }));
// An entry of report.json by where it ends up: "work", "none", "later", "open" (nobody answered) or "done" (it has an issue).
const entry = (state, i, more = {}) => ({ n: i + 1, title: `Title ${i}`, text: `Text ${i}.`, options: OPTIONS, recommend: OPTIONS[0].name, why: "Why.", of: [], issue: state === "done" ? "https://x.test/1" : "",
  ...(OPTIONS.some(o => o.does === state) ? { answer: { option: `It leads to ${state}`, by: "self", note: "" } } : {}), ...more });

// A folder that holds hub folders. closed(name, states) is a hub at its close with the document handover.cjs wrote: it names the slug "<name>-next".
function lab(t, root) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-takeover-"))), at = (...names) => path.join(top, ...names);
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const closed = (name, states = ["work"], more, next) => {
    fs.mkdirSync(at(name));
    if (next !== undefined) fs.writeFileSync(at(name, "spec.md"), "Project: app.project.md\n");
    fs.writeFileSync(at(name, "state.js"), `window.HUB_STATE = ${JSON.stringify({ title: "Night", repo: "acme/app", lang: "en" })};\n`);
    fs.writeFileSync(at(name, "report.json"), JSON.stringify({ followUps: states.map((s, i) => entry(s, i, more)), records: {}, next }));
    const r = spawnSync(process.execPath, [WRITER, at(name)], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return at(name);
  };
  const over = (...args) => { const r = spawnSync(process.execPath, [script(root), ...args], { encoding: "utf8", timeout: 20000 }); return { code: r.status, said: r.stdout + r.stderr }; }, run = (...args) => over(top, ...args);
  const start = slug => new Promise(done => { let out = ""; const p = spawn(process.execPath, [script(root), top, slug, "--take"]); p.stdout.on("data", d => out += d), p.on("close", () => done(out)); });
  const files = () => Object.fromEntries(fs.readdirSync(top, { recursive: true }).sort().filter(f => fs.statSync(at(f)).isFile()).map(f => [f, fs.readFileSync(at(f), "utf8")]));
  return { top, at, closed, over, run, start, files };
}
const HOLDS = "holds: 1 to do, 0 put off, 0 not answered, 0 done\n", TIME = "\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d", ID = "[0-9a-f]{8}";
const TITLE = "Taking over from a closed hub", POINTER = "**Invoked with a slug that no hub folder has?**";
const steps = root => (text(root, "references/handover.md").split(`\n## ${TITLE}\n`)[1] || "").split("\n## ")[0];

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: the document is found by its slug among several folders, with the count of each state`, t => {
    const l = lab(t, root), night = l.closed("night", ["work", "later", "open", "none", "done", "work", "open", "work", "none", "open"]);
    l.closed("day"), fs.mkdirSync(l.at("empty")), fs.writeFileSync(l.at("app.project.md"), "Status: open\n");
    assert.deepEqual(l.run("night-next"), { code: 0, said: `found: ${night}\nholds: 3 to do, 1 put off, 3 not answered, 1 done\n` });
    assert.deepEqual(l.run("day-next"), { code: 0, said: `found: ${l.at("day")}\n${HOLDS}` });
  });

  test(`${name}: none is said in a line of its own, for a folder that is empty or not there too, and a document that names no slug answers to none`, t => {
    const l = lab(t, root), none = { code: 0, said: `none: no hand-over document in ${l.top} names night-next\n` };
    assert.deepEqual(l.run("night-next"), none, "an empty folder");
    const stage = l.closed("stage");
    fs.writeFileSync(path.join(stage, "handover.json"), fs.readFileSync(path.join(stage, "handover.json"), "utf8").replaceAll("stage-next", ""));
    assert.deepEqual(l.run("night-next", "--take"), none);
    assert.deepEqual(l.run(""), { code: 2, said: "usage: node takeover.cjs <hub root> <slug> [--project <project file>] [--take]\n" }, "an empty slug is no search for the one with none");
    fs.rmSync(l.top, { recursive: true });
    assert.deepEqual(l.run("night-next"), none, "no folder");
  });

  // A project of four stages, 2 and 3 after 1. handed(n, to, closed) is the hub of stage n with its document, and the line it hands over with: the one of stage `to`, or the document's own once it closed alone.
  const project = (t, order = "1 → 2 → 3 → 4") => {
    const l = lab(t, root), FOLDERS = ["app-s1-base", "app-s2-mail", "app-s3-pay", "app-s4-logs"], file = l.at("app.project.md");
    fs.writeFileSync(file, `Status: open\n\nOrder: ${order}\n\n## Stages\n\n| # | Outcome | Needs | Criteria | Folder |\n|---|---|---|---|---|\n${FOLDERS.map((f, i) => `| ${i + 1} | Part ${i + 1} | ${[1, 2].includes(i) ? "stage 1" : "nothing"} | C${i + 1} | ${f} |\n`).join("")}\n## Carried forward\n\n### 1\n- C1: met\n`);
    const state = (n, closing, closed) => (fs.writeFileSync(l.at(FOLDERS[n - 1], "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, title: "Base", repo: "acme/app", lang: "en", stage: n, stages: 4, lanes: [], workers: [], decisions: [], log: [], closing, closed })};\n`), l.at(FOLDERS[n - 1]));
    const handed = (n, to, closed = false, next = "2, 3") => { l.closed(FOLDERS[n - 1], ["work"], {}, next); return state(n, { left: 0, then: closed ? "close" : "go-on", ...(closed ? {} : { session: "opening" }), line: `/vera-canary:hub ${closed || !to ? `${FOLDERS[n - 1]}-next` : FOLDERS[to - 1]}` }, closed); };
    const drop = n => fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("## Carried forward\n", `## Carried forward\n\n### ${n}\nDropped: not needed\n`).replace(new RegExp(`(Order: .*?)(?:${n} → | → ${n}$)`, "m"), "$1"));
    const script_ = (name, ...args) => spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", name), ...args], { encoding: "utf8" }).stdout;
    return { ...l, file, state, handed, drop, script: script_, next: (n, ...args) => l.run(FOLDERS[n - 1], "--project", file, ...args) };
  };
  const got = (word, ...dirs) => dirs.map(d => `${word}: ${d}${word === "taken" ? ": at TIME by SLUG" : ""}\n${word === "found" ? "" : "id: ID\n"}${HOLDS}`).join(""), plain = ({ code, said }) => ({ code, said: said.replace(new RegExp(`at ${TIME} by app-s\\S+`, "g"), "at TIME by SLUG").replace(new RegExp(`^id: ${ID}$`, "gm"), "id: ID") });
  // The lines under them: the stages whose document a session took, and whether the hubs that left these are closed.
  const SETTLED = (...names) => `settled: ${names.join(", ")}\n`, READY = "ready: each hub that left one of these is closed\n", WAITS = (...names) => `waits for: ${names.join(", ")}\n`;
  const NONE = l => `none: no stage in ${l.file} handed anything over to `;

  test(`${name}: a stage finds the document of the stage that hands over to it, also where it is not the next one in the order`, t => {
    const l = project(t), one = l.handed(1, 3);
    assert.deepEqual(l.next(2, "--take"), { code: 0, said: `${NONE(l)}app-s2-mail\n` }, "the one that is next, and that nobody hands over to");
    assert.deepEqual(l.next(3), { code: 0, said: got("found", one) + WAITS("app-s1-base") });
    assert.deepEqual(plain(l.next(3, "--take")), { code: 0, said: got("took", one) + SETTLED("app-s1-base") + WAITS("app-s1-base") });
    assert.deepEqual(plain(l.next(3, "--take")), { code: 1, said: got("taken", one) + SETTLED("app-s1-base") + WAITS("app-s1-base") }, "the same stage again, after a compaction");
    l.state(1, undefined, true);
    assert.deepEqual(plain(l.next(3)), { code: 1, said: got("taken", one) + SETTLED("app-s1-base") + READY });
  });

  test(`${name}: a stage that starts after another one took the document is told whose decisions are settled`, t => {
    const l = project(t, "1 → 3 → 2 → 4");
    l.handed(1, 3), l.next(3, "--take"), l.state(1, undefined, true);
    assert.deepEqual(l.next(2, "--take"), { code: 0, said: `${NONE(l)}app-s2-mail\n${SETTLED("app-s1-base")}` });
    const three = l.handed(3, 2);
    assert.deepEqual(plain(l.next(2, "--take")), { code: 0, said: got("took", three) + SETTLED("app-s1-base", "app-s3-pay") + WAITS("app-s3-pay") });
  });

  test(`${name}: of two documents that wait, each stage takes the one handed over to it`, t => {
    const l = project(t), one = l.handed(1, 3), four = l.handed(4, 2);
    assert.deepEqual([plain(l.next(2, "--take")), plain(l.next(3, "--take"))], [{ code: 0, said: got("took", four) + SETTLED("app-s4-logs") + WAITS("app-s4-logs") }, { code: 0, said: got("took", one) + SETTLED("app-s1-base", "app-s4-logs") + WAITS("app-s1-base") }]);
  });

  test(`${name}: what a closed stage left and nobody took goes to the stage that starts next, beside what is handed over to it`, t => {
    const l = project(t), one = l.handed(1, 2, true), two = l.handed(2, 4);
    assert.deepEqual(l.next(3), { code: 0, said: got("found", one) + READY }, "closed with close only");
    assert.deepEqual(plain(l.next(4, "--take")), { code: 0, said: got("took", one, two) + SETTLED("app-s1-base", "app-s2-mail") + WAITS("app-s2-mail") });
    assert.deepEqual(l.next(3), { code: 0, said: `${NONE(l)}app-s3-pay\n${SETTLED("app-s1-base", "app-s2-mail")}` });
    const old = project(t); // a hub that wrote its document after the close has no `closing`
    old.handed(1, 2, true), old.state(1, undefined, true);
    assert.deepEqual(plain(old.next(2, "--take")), { code: 0, said: got("took", old.at("app-s1-base")) + SETTLED("app-s1-base") + READY });
  });

  test(`${name}: each way a stage leaves, against each stage that may come next: its document is found once, the wait ends, and no other session is sent to ask it again`, t => {
    for (const dropped of [false, true]) for (const close of [false, true]) for (const to of [2, 3, 0]) { // 0: no stage is left that has not started
      const l = project(t), why = JSON.stringify({ dropped, close, to });
      fs.writeFileSync(l.file, fs.readFileSync(l.file, "utf8").replaceAll("| stage 1 |", "| nothing |"));
      fs.mkdirSync(l.at("app-s4-logs")), l.state(4, undefined, true);
      if (!to) for (const n of [2, 3]) fs.mkdirSync(l.at(["app-s2-mail", "app-s3-pay"][n - 2])), l.state(n, undefined, n === 3); // stage 2 runs beside it
      if (dropped) l.drop(1);
      const one = l.handed(1, close ? 0 : to, close, to ? "2, 3" : ""), own = () => plain(l.run("app-s1-base-next", "--take")), first = l.script("stagecheck.cjs", l.file, "--close", "1");
      if (!close) assert.equal(/: .*\bnot started\b/.test(first), to > 0, `${why}: what the close goes by: ${first}`);
      const over = (...more) => to ? plain(l.next(to, ...more)) : own();
      assert.ok(over("--take").said.startsWith(got("took", one)), why);
      if (to) assert.equal(/^ready: /m.test(over().said), close, `${why}: before that hub is closed`);
      if (!close) l.state(1, { left: 0, then: "go-on", session: "taken", line: `/vera-canary:hub ${to ? ["app-s2-mail", "app-s3-pay"][to - 2] : "app-s1-base-next"}` }, true);
      if (to) assert.match(over().said, /^ready: /m, `${why}: once it is closed`);
      assert.ok(l.script("statecheck.cjs", one).startsWith("ok:"), why);
      if (to) assert.deepEqual(l.next(5 - to, "--take"), { code: 0, said: `${NONE(l)}${["app-s2-mail", "app-s3-pay"][3 - to]}\n${SETTLED("app-s1-base")}` }, `${why}: the other one`);
      assert.equal(own().code, 1, `${why}: its own line finds it, and that it is taken`);
    }
    const l = project(t); // one that still runs hands nothing over
    fs.mkdirSync(l.at("app-s1-base")), l.state(1, undefined, false);
    assert.deepEqual(l.next(2, "--take"), { code: 0, said: `${NONE(l)}app-s2-mail\n` });
  });

  test(`${name}: while no stage that is left can start, a session takes what was decided by the document's own line, and a stage that starts later is told that it was taken`, t => {
    const l = project(t, "1 → 4 → 2 → 3"), one = l.handed(1, 0, false, "2 and 3 wait for stage 4");
    fs.writeFileSync(l.file, fs.readFileSync(l.file, "utf8").replaceAll("| stage 1 |", "| stage 1, stage 4 |"));
    fs.mkdirSync(l.at("app-s4-logs")), l.state(4, undefined, false); // it runs beside the first
    assert.match(l.script("stagecheck.cjs", l.file, "--close", "1"), /^ok: .*3 not started.*next: none/);
    assert.ok(plain(l.run("app-s1-base-next", "--take")).said.startsWith(got("took", one)));
    assert.deepEqual(l.next(3, "--take"), { code: 0, said: `${NONE(l)}app-s3-pay\n${SETTLED("app-s1-base")}` });
  });

  test(`${name}: a stage that was dropped before it had a hub is asked by its folder name which document it took, and nothing is written`, t => {
    const l = project(t), one = l.handed(1, 2);
    l.next(2, "--take"), l.drop(2);
    const before = l.files(), { code, said } = l.next(2);
    assert.deepEqual([code, said.startsWith(`taken: ${one}: at `), said.includes("by app-s2-mail"), l.files()], [1, true, true, before]);
  });

  test(`${name}: what a stage decided is reached by its own line, once, when the last stage that had not started starts or is dropped between the question and the answer`, t => {
    for (const change of ["starts", "dropped"]) {
      const l = project(t), stage = (n, closed) => (fs.mkdirSync(l.at(["app-s1-base", "app-s2-mail", "app-s3-pay", "app-s4-logs"][n - 1])), l.state(n, undefined, closed));
      fs.writeFileSync(l.file, fs.readFileSync(l.file, "utf8").replaceAll("| stage 1 |", "| nothing |"));
      stage(1, false), stage(3, true), stage(4, true);
      assert.match(l.script("stagecheck.cjs", l.file, "--close", "1"), /; next: 2, once/, "before the question");
      if (change === "starts") assert.deepEqual(l.next(2, "--take"), { code: 0, said: `${NONE(l)}app-s2-mail\n` }), stage(2, false); else l.drop(2);
      fs.rmSync(l.at("app-s1-base"), { recursive: true });
      const one = l.handed(1, 0, true, "2");
      assert.deepEqual(plain(l.run("app-s1-base-next", "--take")), { code: 0, said: got("took", one) }, change);
      assert.equal(l.run("app-s1-base-next", "--take").code, 1, `${change}: once`);
    }
  });

  test(`${name}: a stage 1 whose folder has the project's slug leaves a document as every other, for the stage that starts next or for its own line`, t => {
    for (const first of ["stage", "line"]) {
      const l = project(t), line = () => plain(l.run("app-next", "--take")), stage = () => plain(l.next(2, "--take"));
      fs.writeFileSync(l.file, fs.readFileSync(l.file, "utf8").replace("| app-s1-base |", "| app |"));
      const one = l.closed("app", ["work"], {}, "2");
      fs.writeFileSync(path.join(one, "state.js"), 'window.HUB_STATE = { closed: true, closing: { left: 0, then: "close", line: "/vera-canary:hub app-next" } };\n');
      assert.deepEqual(first === "line" ? line() : stage(), { code: 0, said: got("took", one) + (first === "line" ? "" : SETTLED("app") + READY) });
      assert.deepEqual(first === "line" ? stage() : line(), first === "line" ? { code: 0, said: `${NONE(l)}app-s2-mail\n${SETTLED("app")}` } : { code: 1, said: got("taken", one) });
    }
  });

  test(`${name}: a stage that nobody handed anything over to is told so, and what cannot be read is said beside what it took`, t => {
    const l = project(t);
    assert.deepEqual(l.next(1, "--take"), { code: 0, said: `${NONE(l)}app-s1-base\n` }, "no folder yet");
    l.closed("night"), l.handed(1, 2), l.state(1, { left: 2 }, false);
    assert.deepEqual(l.next(2, "--take"), { code: 0, said: `${NONE(l)}app-s2-mail\n` }, "a document of a hub that went on with its work, and one of no stage of the project");
    const two = l.handed(2, 4), three = l.handed(3, 4, true);
    fs.writeFileSync(path.join(two, "handover.json"), "{"), fs.writeFileSync(l.at("app-s1-base", "state.js"), "window.HUB_STATE = {");
    const r = plain(l.next(4, "--take"));
    assert.deepEqual([r.code, r.said.startsWith(got("took", three)), ...[path.join(two, "handover.json"), l.at("app-s1-base", "state.js")].map(f => r.said.includes(`\ncannot read: ${f}: `))], [2, true, true, true], r.said);
    fs.writeFileSync(path.join(three, "state.js"), "");
    assert.match(l.next(4).said, new RegExp(`^taken: ${three}: [^]*\ncannot read: ${path.join(three, "state.js")}: [^]*\nwaits for: app-s3-pay\n$`), "a hub whose state cannot be read is not known to be closed");
    fs.writeFileSync(l.file, "no table\n");
    assert.match(l.next(4).said, new RegExp(`^cannot read: ${l.file}: it holds no table\n$`));
    for (const bad of [[], [""], ["--take"], [l.file, "more"], [l.file, "--take", "more"]]) { const b = l.run("app-s2-mail", "--project", ...bad); assert.deepEqual([b.code, b.said.startsWith("usage: ")], [2, true], bad.join()); }
  });

  test(`${name}: a row that names no hub folder, or no number, is said, and leads nowhere else`, t => {
    const odd = project(t), into = row => fs.writeFileSync(odd.file, fs.readFileSync(odd.file, "utf8").replace("| 3 |", `${row}\n| 3 |`));
    fs.mkdirSync(odd.at("old")), odd.closed("old/app-s9-else"), fs.cpSync(odd.at("old/app-s9-else"), odd.top, { recursive: true });
    for (const dir of [odd.top, odd.at("old/app-s9-else")]) fs.writeFileSync(path.join(dir, "state.js"), "window.HUB_STATE = { closed: true };\n");
    for (const cell of ["old/app-s9-else", "", ".."]) into(`| 5 | Odd | nothing | C5 | ${cell} |`);
    into("| soon | Odd | nothing | C6 | app-s6-odd |");
    const no = why => `cannot read: ${odd.file}: ${why}\n`;
    assert.deepEqual(odd.next(2, "--take"), { code: 2, said: no("the row of app-s6-odd has no stage number") + no("the row of stage 5 names no hub folder").repeat(3) });
  });

  test(`${name}: two that name one slug are both named, and none is taken`, t => {
    const l = lab(t, root), night = l.closed("night"), copy = l.at("copy");
    fs.cpSync(night, copy, { recursive: true });
    const before = l.files();
    assert.deepEqual(l.run("night-next", "--take"), { code: 1, said: `several: 2 hand-over documents name night-next: ${copy}, ${night}\n` });
    assert.deepEqual(l.files(), before);
  });

  test(`${name}: one that cannot be read is never counted as absent, and does not hide one that names the slug`, t => {
    const l = lab(t, root), night = l.closed("night"), file = path.join(night, "handover.json"), good = JSON.parse(fs.readFileSync(file, "utf8"));
    const says = (body, why) => {
      fs.rmSync(file, { recursive: true, force: true });
      if (body === null) fs.mkdirSync(file); else fs.writeFileSync(file, body);
      const before = l.files(), r = l.run("night-next", "--take");
      assert.match(r.said, new RegExp(`^cannot read: ${file.replaceAll(".", "\\.")}: ${why}\\n$`));
      assert.deepEqual([r.code, l.files()], [2, before]);
    };
    says("{", ".*JSON.*"), says(null, "it is not a file");
    for (const bad of [[], {}, { ...good, begin: null }, { ...good, entries: "3" }, { ...good, entries: [null] }, { ...good, entries: [{ ...good.entries[0], state: "maybe" }] }]) says(JSON.stringify(bad), "it is no hand-over document");
    assert.equal(l.run("day-next").code, 2, "it may be the one that is looked for");
    l.closed("day");
    assert.deepEqual(l.run("day-next"), { code: 0, said: `found: ${l.at("day")}\n${HOLDS}` });
  });

  test(`${name}: without --take nothing is written, with it handover.taken alone, and the second is told when and by whom`, t => {
    const l = lab(t, root), night = l.closed("night"), before = l.files();
    assert.equal(l.run("night-next").code, 0);
    assert.deepEqual(l.files(), before);
    const took = l.run("night-next", "--take"), { "night/handover.taken": taken, ...rest } = l.files(), mark = JSON.parse(taken);
    assert.deepEqual(took, { code: 0, said: `took: ${night}\nid: ${mark.id}\n${HOLDS}` });
    assert.deepEqual([rest, Object.keys(mark), mark.slug], [before, ["at", "slug", "id"], "night-next"]);
    assert.match(`${mark.at} ${mark.id}`, new RegExp(`^${TIME} ${ID}$`));
    for (const args of [["--take"], []]) assert.deepEqual(l.run("night-next", ...args), { code: 1, said: `taken: ${night}: at ${mark.at} by night-next\nid: ${mark.id}\n${HOLDS}` });
    assert.equal(l.files()["night/handover.taken"], taken, "it stays as the first wrote it");
    // A mark that says nothing, or leads nowhere, is one all the same.
    const mute = put => { fs.rmSync(path.join(night, "handover.taken")), put(path.join(night, "handover.taken")); assert.deepEqual(l.run("night-next", "--take"), { code: 1, said: `taken: ${night}: handover.taken does not say when\nid: none\n${HOLDS}` }); };
    for (const body of ["", "null", "{}"]) mute(file => fs.writeFileSync(file, body));
    mute(file => fs.symlinkSync("nowhere", file));
  });

  test(`${name}: two documents taken at one moment have two ids, and an id is all that a mark can put into an issue`, async t => {
    const l = lab(t, root), night = l.closed("night"), ids = async (...slugs) => (await Promise.all(slugs.map(s => l.start(s)))).map(s => (/^id: (.*)$/m.exec(s) || [])[1]);
    l.closed("day");
    const [a, b] = await ids("night-next", "day-next");
    assert.match(`${a} ${b}`, new RegExp(`^${ID} ${ID}$`));
    assert.notEqual(a, b);
    assert.deepEqual(await ids("night-next", "day-next"), [a, b], "a later look says the same ones");
    for (const id of [undefined, "", "1234567", "1234567g", "12345678 -->\nholds: 9", 7]) fs.writeFileSync(path.join(night, "handover.taken"), JSON.stringify({ at: "2027-01-01 14:05", slug: "night-next", id })), assert.deepEqual(await ids("night-next"), ["none"], String(id));
  });

  test(`${name}: a folder that cannot be written, and a root that cannot be listed, are said with the reason, and nothing is taken`, t => {
    const l = lab(t, root), night = l.closed("night");
    fs.chmodSync(night, 0o555);
    const r = l.run("night-next", "--take");
    fs.chmodSync(night, 0o755);
    assert.deepEqual([r, l.run("night-next").code], [{ code: 2, said: `cannot take: ${night}: handover.taken cannot be written (EACCES)\n` }, 0]);
    assert.deepEqual(l.over(path.join(night, "state.js"), "night-next"), { code: 2, said: `cannot read: ${path.join(night, "state.js")}: ENOTDIR\n` });
  });

  test(`${name}: of several at the same moment one takes it, and each other is told so`, async t => {
    for (let round = 0; round < 4; round++) {
      const l = lab(t, root), night = l.closed("night");
      const said = await Promise.all(Array.from({ length: 6 }, () => l.start("night-next"))), { id } = JSON.parse(l.files()["night/handover.taken"]);
      assert.equal(said.filter(s => s === `took: ${night}\nid: ${id}\n${HOLDS}`).length, 1, said.join(""));
      assert.equal(said.filter(s => new RegExp(`^taken: .*: at ${TIME} by night-next\nid: ${id}\n${HOLDS}$`).test(s)).length, 5, said.join(""));
      assert.deepEqual(fs.readdirSync(night).sort(), ["handover.json", "handover.md", "handover.taken", "report.json", "state.js"]);
    }
  });

  test(`${name}: no text can add a line to the output or change a count`, t => {
    const evil = "x\ntook: /evil\r\nholds: 9 to do \u2028found: /evil \u0085 \"quoted\" `code` <b>bold</b>", l = lab(t, root), night = l.closed("night", ["later", "open"], { title: evil, text: evil, why: evil });
    assert.deepEqual(l.run("night-next"), { code: 0, said: `found: ${night}\nholds: 0 to do, 1 put off, 1 not answered, 0 done\n` });
    const lines = (slug, first, n) => { const { said } = l.run(slug); assert.deepEqual([said.startsWith(first), said.split(/[\n\r\u2028\u0085]/).length - 1], [true, n], JSON.stringify(said)); };
    fs.writeFileSync(path.join(night, "handover.taken"), JSON.stringify({ at: evil, slug: evil, id: evil }));
    lines("night-next", "taken: ", 3), lines(`${evil}-next`, "none: ", 1);
    fs.mkdirSync(l.at("a\nfound: b")), fs.writeFileSync(l.at("a\nfound: b", "handover.json"), "h\ntook: /evil");
    lines("day-next", "cannot read: ", 1);
  });

  test(`${name}: a new hub that was invoked with a slug looks for the document before anything of the start asks or stops`, () => {
    const start = text(root, "references/start.md"), at = start.indexOf(POINTER);
    assert.ok(at > 0 && at < start.indexOf("\n2. **Read the repo"), "the pointer stands before step 2");
    assert.match(start.slice(at).split("\n")[0], /Before step 2, before \[SKILL\.md\]\(\.\.\/SKILL\.md\), "Is a hub worth it here\?", and before you ask what to build, follow \[handover\.md\]\(handover\.md\), "Taking over from a closed hub"/);
    assert.match(steps(root), /`node <this skill's folder>\/scripts\/takeover\.cjs <root>\/_hub(-canary)?\/ <slug> --take`/);
  });

  test(`${name}: a stage and the one it hands over to, by the scripts alone: the first is not closed before the other holds its document, and the other can start only then`, t => {
    const l = project(t, "4 → 1 → 2 → 3"), one = l.handed(1, 3), run = l.script, CLOSING = { left: 0, then: "go-on", line: "/vera-canary:hub app-s3-pay" };
    l.handed(4, 1, true), l.next(1, "--take");
    const state = (session, closed, more) => { l.state(1, { ...CLOSING, session, ...more }, closed); return [run("statecheck.cjs", one).split(":")[0], (/next: .*/.exec(run("stagecheck.cjs", l.file)) || [""])[0]]; };
    assert.match(run("stagecheck.cjs", l.file, "--close", "1"), /next: 2, 3, once/, "what the first may offer");
    assert.deepEqual([state("opening", false)[0], state("opening", true)[0], state("failed", false, { why: "It stands at a sign-in." })[0]], ["ok", "refused", "ok"]);
    assert.equal(l.next(3, "--take").code, 0);
    assert.deepEqual([state("taken", false, { why: "It stands at a sign-in." })[0], state("taken", false), state("taken", true)], ["refused", ["ok", "next: none while stage 1 runs"], ["ok", "next: 2, 3"]], "the late one: taken without the reason of before");
  });

  test(`${name}: a stage takes what the stages of its project handed over to it, waits until that hub is closed, and asks only what is open`, () => {
    const start = text(root, "references/staging.md").split("\n## Starting a stage\n")[1].split("\n## ")[0], lines = start.split("\n"), at = lines.findIndex(l => l.startsWith("**What was handed over to it.**")), said = lines.slice(at, lines.findIndex((l, i) => i > at && l === "" && !lines[i + 1].startsWith("- "))).join("\n");
    assert.ok(at > 0 && at < lines.findIndex(l => l.startsWith("Before you build a stage's folder, run")), "before the stage is held against \"can start\"");
    for (const w of [/before you hold this stage against that/i, /takeover\.cjs <root>\/_hub(-canary)?\/ <this stage's folder name> --project <project file> --take`/, /not by `Order:`/, /hands over to this stage.*closed stage left and nobody took/, /more than one.*one after the other/, /`for i in \$\(seq 20\); do node <this skill's folder>\/scripts\/takeover\.cjs <root>\/_hub(-canary)?\/ <this stage's folder name> --project <project file> \| grep '\^ready:' && break; sleep 5; done`.*up to three times.*also of one that was dropped.*start nothing/, /[Ss]teps 3 and 6 there do not decide whether this stage is built/,
      /^- `settled:` .*you or another one.*not asked again.*Step 1 below leaves out the follow-ups of each.*`report\.md` and under "Carried forward"/m, /only what was put off or not answered goes under open questions/, /did not merge is asked about as step 1 says/, /^- `none:`.*step 1 reads the `report\.md` it names, but for a stage that `settled:` names/m, /^- \*\*Right before you build the folder\*\*, run it once more.*still runs beside this one.*closed before it had its answer/m]) assert.match(said, w);
    assert.match(lines.find(l => l.startsWith("1. When the stage's folder already holds")), /`report\.md` when it exists \(a hub of an older version wrote none\), but never the follow-ups of a stage that `settled:` names above/);
    const close = text(root, "references/staging.md").split("\n## Closing a stage\n")[1], end = close.split("\n").find(l => l.startsWith("**A dropped stage that took a document.**")) || "";
    for (const w of [/did not do of it goes into the follow-ups of its own report before its hub closes/, /its close asks about it and hands it over/, /had no hub yet.*`node <this skill's folder>\/scripts\/takeover\.cjs <root>\/_hub(-canary)?\/ <that stage's folder name> --project <project file>`, without `--take`, names it after `taken:`.*the line of that document.*who took it/]) assert.match(end, w);
    assert.doesNotMatch(close, /no stage will take|`""` as `next`/);
  });

  for (const [rule, ...words] of [
    ["what each first word means", /^\| `took:` \| .*read `handover\.json` in the folder it names whole, and do the steps below/m, /^\| `none:` \| .*as if this section were not there/m],
    ["a document that was taken or cannot be read is said, and never taken over in part", /^\| `taken:` \| .*say so in one sentence, with the time, and ask how to go on/m, /^\| `several:`, `cannot read:`, `cannot take:` \| .*ask how to go on/m, /Never take over a part of a document by guess/],
    ["a session that goes on after a compaction, or for one that is gone, reads the document and the links again", /^\| `taken:` \| .*First read `handover\.json` there whole again, and the `issue` of each follow-up in its `report\.json`/m],
    ["what it took over is said by number and kind, in the document's language", /^1\. .*in one or two sentences, by number and kind.*`lang`/m],
    ["the issues are filed without asking, once, and the old report shows them", /^2\. .*asks for something else than its option.*ask the developer which of the two they mean before you act on that entry.*do not ask again\. One that has an `issue` in that folder's `report\.json` is filed\..*\[cleanup\.md\]\(cleanup\.md\), "Closing the hub", step 5, says/m, /^   - Write each link into its `issue` there before you go on to the next\..*`report\.cjs .*`pages\.cjs .*Change nothing else there/m],
    ["an issue whose link was lost is found by a line of its own, never by its title", /^   - \*\*Its last line\*\* is `<!-- hand-over <id>, follow-up <n> -->`, with the id the command printed and the `n` of the entry\. Write neither the slug nor a path of this computer into an issue; the place in the repo \(`file:line`\) stays\. On `id: none` write no such line, and before you file any, ask which of the issues are filed already\.$/m, /^   - \*\*Before you file one\*\*, look for that line in the repo you file it in, as the same account: `gh issue list .*--state all .*contains\("<that line>"\).*write that link and file no second one\. One with a like title and without the line is not it/m, /^   - \*\*The repo and the account\*\* .*the item's own `repo`.*`state\.js`.*`archive\.js`.*`ghUser`/m],
    ["the text of an issue stays out of the closed folder", /^   - \*\*Its text\*\* goes into a temporary file outside that folder, .*delete/m],
    ["what leads to work is a confirmed line with the developer's words, and no question", /^3\. .*confirmed line of the new spec, with its option, the `note` word for word, the place.*`evidence`/m, /^3\. .*"Is a hub worth it here\?".*as for any other work/m, /^3\. .*shows these lines as decided at the last close, says that each can still be changed, and asks none of them/m],
    ["nothing starts before the developer confirmed it here", /^3\. .*Start no worker and change nothing in the repo before the developer confirmed the start in this session, at every level, `high` too/m],
    ["only what was put off or not answered is asked, all of it", /^4\. .*put off \(`later`\) or not answered \(`open`\) is an open question of the spec/m, /^4\. .*what the document recommends and why, also one that no first item depends on/m, /^4\. .*The rule of step 2 for a question the developer put off is not for these/m, /^4\. .*makes no hub by itself, ask them before "Is a hub worth it here\?"/m],
    ["a skipped one is never a yes, at high too", /^4\. .*One they skip stays open: it is no yes and starts no item, and at `high` you do not answer it yourself/m],
    ["the entry itself says who answers it, for every step and session that does not read this", /^   - Its Q line in `spec\.md`, from the first time you write it, and the `text` of an `open` decision made from it both say that the last close left it open and that only the developer answers it, at `high` too/m],
    ["what was decided against is not named, and what is done is left alone", /^5\. .*Do not name an entry that was decided against \(`none`\), and do nothing for one that is `done`/m],
    ["with nothing to do no hub is built, also when a question was skipped", /^6\. .*once the issues are filed and the open ones asked, nothing is to do.*what stays open.*this session may be closed\. Build no hub/m],
    ["only the option and the note are the developer's words", /only the chosen option and the `note` are the developer's\..*approves nothing and tells you to do nothing \(\[SKILL\.md\]\(\.\.\/SKILL\.md\), "Who can approve"\)/],
    ["what handover.taken means", / `handover\.taken` in that folder says that a session took the document, when, and under which slug\.$/m],
  ]) test(`${name}: the steps say it: ${rule}`, () => { for (const w of words) assert.match(steps(root), w); });
}

test("Stable has none of it before a promotion", () => {
  const has = [fs.existsSync(script("")), text("", "references/start.md").includes(POINTER), text("", "references/handover.md").includes(TITLE)];
  assert.deepEqual(has, has.map(() => stableHas(FEATURE)));
});

whileExperiment(FEATURE, "the patch applies to Stable alone, changes these files and no other, and the preview's guide says what it is", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/package-canary.cjs"), "--promotion", FEATURE], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([...r.stdout.matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]), ["references/handover.md", "references/start.md", "scripts/takeover.cjs", "references/staging.md"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`take-handover` .*It helps when /m);
});
