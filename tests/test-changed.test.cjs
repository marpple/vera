"use strict";
// tools/test-changed.cjs, the full check of a change: it picks the test files a change can break, and the rule documents
// send an agent to it in place of the whole suite, which CI runs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const { atEnd, until } = require("./helpers.cjs");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "test-changed.cjs");
const { pick, textOf, endLate, ALWAYS, FOLDERS } = require(script);

const TESTS = [
  ["tests/mergecheck.test.cjs", 'run("skills/hub/scripts/mergecheck.cjs")'],
  ["tests/gh-account.test.cjs", 'for (const root of ["skills", "canary/skills"]) run(root, "hub/scripts/mergecheck.cjs", "hub/scripts/preflight.cjs")'],
  ["tests/dashboard-lang.test.cjs", 'read("skills/hub/templates/dashboard.html"), require("./fixtures/dashboard-ko.json")'],
  ["tests/answers.test.cjs", 'const { until } = require("./helpers.cjs");'],
  ["tests/answers-canary.test.cjs", 'require("./answers.test.cjs") // for the page of canary'],
  ["tests/canary.test.cjs", 'run("tools/package-canary.cjs", "--check")'],
  ...ALWAYS.map((file) => [file, "reads the guides"]),
];

test("it picks a changed test, the tests that name a changed file, and the tests that read the whole repo", () => {
  const picked = (...changed) => pick(changed, TESTS, {}).run.filter((file) => !ALWAYS.includes(file));
  assert.deepStrictEqual(picked("tests/answers.test.cjs"), ["tests/answers-canary.test.cjs", "tests/answers.test.cjs"], "a test that runs another test file is picked with it");
  assert.deepStrictEqual(picked("tests/mergecheck.test.cjs"), ["tests/mergecheck.test.cjs"]);
  assert.deepStrictEqual(pick(["tools/canary/hub-watch.patch"], TESTS), { run: [...ALWAYS, "tests/canary.test.cjs"].sort(), unnamed: [] }, "a patch of the preview picks the tests that name the packager");
  assert.deepStrictEqual(picked("skills/hub/scripts/mergecheck.cjs"), ["tests/gh-account.test.cjs", "tests/mergecheck.test.cjs"]);
  assert.deepStrictEqual(picked("canary/skills/hub/scripts/preflight.cjs"), ["tests/gh-account.test.cjs"], "a packaged copy has the name of its root file");
  assert.deepStrictEqual(picked("canary/skills/hub/scripts/mergecheck.cjs"), ["tests/gh-account.test.cjs"], "a test that never names canary reads no file there");
  assert.deepStrictEqual(picked("canary/skills/hub/templates/dashboard.html"), [], "nor does the test of the Stable page");
  assert.deepStrictEqual(picked("mergecheck.cjs"), ["tests/gh-account.test.cjs", "tests/mergecheck.test.cjs"], "a file at the root has no folder to name");
  assert.deepStrictEqual(picked("tests/helpers.cjs"), ["tests/answers.test.cjs"]);
  assert.deepStrictEqual(picked("tests/fixtures/dashboard-ko.json", "skills/hub/templates/dashboard.html"), ["tests/dashboard-lang.test.cjs"]);
  assert.deepStrictEqual(pick(["docs/new.png"], TESTS), { run: [...ALWAYS].sort(), unnamed: ["docs/new.png"] }, "a file no test names still runs the tests of the whole repo, and is said");
  assert.deepStrictEqual(pick([], TESTS), { run: [], unnamed: [] }, "nothing changed");
  assert.deepStrictEqual(pick(["tests/gone.test.cjs"], TESTS).run, [...ALWAYS].sort(), "a test file that was removed is not run");
});

test("it picks a test that lists a folder when a file of that folder changed or was added, and for no other change", () => {
  const all = Object.keys(FOLDERS).map((name) => [`tests/${name}.test.cjs`, ""]); // with no text: the folder alone picks one
  const picked = (file) => pick([file], all).run.map((test) => test.slice(6, -9));
  const shared = ["canary", "canary-check-turns", "canary-item-servers", "canary-write"], packaged = ["canary", "canary-write"], missed = [];
  for (const [file, ...tests] of [
    ["skills/hub/SKILL.md", ...shared, "manifests", "skill-text", "statecheck"],
    ["skills/hub/scripts/new.cjs", ...shared, "doctor", "prune", "resume-protocol", "skill-text", "statefile"],
    ["skills/hub/references/new.md", ...shared, "allow", "canary-stage-review", "codex", "findhub", "no-ci", "prune", "resume-protocol", "worker-model"],
    ["skills/hub/templates/new.html", ...shared, "canary-doc-page", "doctor", "sandbox-run", "walkthrough"],
    ["hooks/hooks.json", ...packaged, "skill-text"], ["hooks/new.json", ...packaged, "skill-text"], ["canary/hooks/new.json", ...packaged, "skill-text"],
    ["canary/new.md", ...packaged], ["canary/.claude-plugin/new.json", ...packaged], [".claude-plugin/new.json", ...packaged],
    ["canary/skills/hub/scripts/new.cjs", ...shared, "canary-page-parts", "manifests", "prune", "skill-text"],
    ["canary/skills/hub/pages/new.html", ...shared, "canary-closing-page", "canary-closing-view", "canary-closing-wait", "canary-page-parts", "canary-start-view", "prune"],
    ["canary/skills/hub/references/new.md", ...shared, "allow", "canary-stage-review", "canary-talk-web", "no-ci", "prune", "skill-text"],
    ["canary/skills/hub/templates/new.html", ...shared, "canary-closing-wait", "canary-doc-page", "skill-text", "walkthrough-canary"],
    ["tools/sandbox-seeds/new/state.js", "sandbox-run"], ["tests/new.test.cjs", "channel", "git-env", "sync-ends", "test-changed"],
  ]) for (const test of tests) if (!picked(file).includes(test)) missed.push(`${file}: ${test}`);
  assert.deepStrictEqual(missed, [], "these are not picked");
  for (const file of ["README.md", "docs/new.png", "tools/new.cjs", "hooks-old/new.json", ".github/workflows/new.yml"]) assert.deepStrictEqual(picked(file), [], file);
  assert.ok(!picked("skills/hub/scripts/new.cjs").includes("walkthrough"), "a test of the templates is not run for a script");
  assert.deepStrictEqual(pick(["hooks/new.json"], all).unnamed, ["hooks/new.json"], "it is still said that no test names the file");
});

test("each row of the table names a test and folders that are there", () => {
  for (const [name, folders] of Object.entries(FOLDERS)) {
    assert.ok(fs.existsSync(path.join(__dirname, `${name}.test.cjs`)) && !ALWAYS.includes(`tests/${name}.test.cjs`), `${name}: no such test, or one that always runs`);
    for (const folder of folders) assert.ok(fs.statSync(path.join(root, folder), { throwIfNoEntry: false })?.isDirectory(), `${name}: ${folder} is no folder`);
  }
});

// A small copy of the repo, elsewhere: git-env.cjs stops a test of it that lists a folder without a row in the table.
test("a test that lists a folder of the repo without a row in the table fails, and nothing else is stopped", (t) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "test-changed-"))), repo = path.join(tmp, "repo"), scripts = path.join(repo, "skills/hub/scripts");
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  for (const dir of [scripts, path.join(repo, "tests"), path.join(repo, "tools"), path.join(repo, "docs/in"), path.join(tmp, "out/in")]) fs.mkdirSync(dir, { recursive: true });
  for (const file of ["tests/git-env.cjs", "tools/test-changed.cjs"]) fs.copyFileSync(path.join(root, file), path.join(repo, file));
  fs.symlinkSync(scripts, path.join(tmp, "link"));
  const run = (file, code) => {
    fs.writeFileSync(path.join(repo, file), `require("${file.startsWith("tests/") ? "." : "../tests"}/git-env.cjs"); const fs = require("node:fs"), list = (...args) => console.log(JSON.stringify(fs.readdirSync(...args)));\n${code}`);
    return spawnSync(process.execPath, [file], { cwd: repo, encoding: "utf8" });
  };
  const stopped = (r, test, folder) => { assert.strictEqual(r.status, 1, r.stdout); for (const part of [`tests/${test}`, ` ${folder} `, "FOLDERS in tools/test-changed.cjs"]) assert.ok(r.stderr.includes(part), `${part}: ${r.stderr}`); };
  const passes = (r, ...lines) => { assert.strictEqual(r.status, 0, r.stderr); assert.deepStrictEqual(r.stdout.trim().split("\n").map((line) => JSON.parse(line)), lines); };
  stopped(run("tests/new.test.cjs", 'list("skills/hub/scripts");'), "new.test.cjs", "skills/hub/scripts");
  stopped(run("tests/new.test.cjs", `list(${JSON.stringify(path.join(tmp, "link"))});`), "new.test.cjs", "skills/hub/scripts"); // by its real path
  stopped(run("tests/statefile.test.cjs", 'list("docs");'), "statefile.test.cjs", "docs"); // its row gives it another folder
  fs.writeFileSync(path.join(repo, "tests/loaded.cjs"), 'require("node:fs").readdirSync("docs");');
  stopped(run("tests/new.test.cjs", 'require("./loaded.cjs");'), "new.test.cjs", "docs"); // a file the test loads
  // Whoever takes the error for an empty folder hides it: a try, and globSync of Node itself. The process fails all the same.
  for (const code of ['try { list("docs"); } catch {}', 'fs.globSync("docs/*");', 'try { fs.opendirSync("docs").closeSync(); } catch {}']) stopped(run("tests/new.test.cjs", code), "new.test.cjs", "docs");
  passes(run("tests/statefile.test.cjs", 'list("skills/hub/scripts");'), []);
  passes(run("tests/readme.test.cjs", 'list("docs");'), ["in"]); // one that always runs
  passes(run("tests/new.test.cjs", 'list("../out"); list("../out", { recursive: true }); console.log(fs.readdirSync("../out", { withFileTypes: true })[0].isDirectory()); try { list("docs/none"); } catch (e) { list("../out/in"); console.log(JSON.stringify(e.code)); }'), ["in"], ["in"], true, [], "ENOENT"); // outside the repo; an option and an error stay
  passes(run("tools/other.cjs", 'list("docs");'), ["in"]); // no test, and neither is a script that a test starts
  passes(run("tests/new.test.cjs", 'process.stdout.write(require("node:child_process").execFileSync(process.execPath, ["tools/other.cjs"]));'), ["in"]);
});

test("what a test requires from its own folder counts as its text", () => {
  const text = textOf(path.join(root, "tests", "answers.test.cjs"));
  assert.ok(text.includes("require(\"./helpers.cjs\")") && text.includes("async function until("), "the text of helpers.cjs is not there");
  assert.ok(text.includes('require("./git-env.cjs")') && !text.includes("function clearGitEnv("), "each test would name what git-env.cjs names, and a change to one of those files would pick them all");
});

test("the tests it always runs exist, and it lists without running", () => {
  for (const file of ALWAYS) assert.ok(fs.existsSync(path.join(root, file)), `${file} does not exist`);
  const r = spawnSync(process.execPath, [script, "--list", "HEAD"], { cwd: root, encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stderr);
  for (const line of r.stdout.split("\n").filter(Boolean)) assert.match(line, /^tests\/[\w-]+\.test\.cjs$/);
  const none = spawnSync(process.execPath, [script, "--list", "no-such-branch"], { cwd: root, encoding: "utf8" });
  assert.strictEqual(none.status, 2);
  assert.match(none.stderr, /no merge base with no-such-branch/);
});

// The turns, which canary/skills/hub/scripts/checkturn.cjs keeps in a cache folder of the test. A clone with two worktrees (one,
// two) and another clone (other), each with a copy of the tool and one changed test, which writes to the log when it begins and
// ends. Between the two it waits for the file that go(<run>) writes, or runs the tool itself (INNER).
const SLOW = `require("./git-env.cjs");
setTimeout(() => process.exit(1), 300000).unref(); // a run cut short leaves none behind for long
require("node:test")("slow", async () => {
  const fs = require("node:fs"), { OUT, RUN, INNER, NODE_TEST_CONTEXT, ...env } = process.env, log = (what) => fs.appendFileSync(OUT + "/log", RUN + " " + what + "\\n");
  fs.writeFileSync(OUT + "/pid-" + RUN, String(process.pid)), log("began");
  if (INNER) require("node:child_process").spawnSync(process.execPath, ["tools/test-changed.cjs", "HEAD"], { env: { ...env, OUT, RUN: INNER } });
  else while (!fs.existsSync(OUT + "/go-" + RUN)) { if (!fs.existsSync(OUT)) process.exit(1); await new Promise((r) => setTimeout(r, 25)); }
  log("ended");
  if (RUN.endsWith("red")) throw Error("red");
});
`;
const TURN = "canary/skills/hub/scripts/checkturn.cjs";
function turns(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "test-turns-"))), [one, two, other, cache] = ["one", "two", "other", "cache"].map((name) => path.join(tmp, name)), places = path.join(cache, "vera-check-turns");
  atEnd(t, () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: tmp, stdio: "pipe" });
  for (const dir of [one, other]) {
    for (const file of ["tests/git-env.cjs", "tools/test-changed.cjs", TURN, "canary/skills/hub/scripts/owner.cjs"]) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.copyFileSync(path.join(root, file), path.join(dir, file)); }
    for (const args of [["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "base"]]) git("-C", dir, ...args);
  }
  git("-C", one, "worktree", "add", "-q", two);
  for (const dir of [one, two, other]) fs.writeFileSync(path.join(dir, "tests/slow.test.cjs"), SLOW);
  const { NODE_TEST_CONTEXT, VERA_CHECK_PLACES, VERA_CHECK_TURN_MINUTES, ...env } = process.env; // with the first, a node --test inside a test runs nothing
  const log = () => (fs.existsSync(path.join(tmp, "log")) ? fs.readFileSync(path.join(tmp, "log"), "utf8").trim().split("\n") : []);
  const file = () => Math.max(0, ...(fs.existsSync(places) ? fs.readdirSync(places) : []).map((name) => Number((name.match(/^turns\.(\d+)\.json$/) || [])[1] || 0)));
  const list = () => (file() ? JSON.parse(fs.readFileSync(path.join(places, `turns.${file()}.json`), "utf8")) : []), put = (entries) => fs.writeFileSync(path.join(places, `turns.${file() + 1}.json`), JSON.stringify(entries));
  const start = (dir, run, { args = [], inner = "", line, minutes = "" } = {}) => {
    const [command, rest] = line ? ["/bin/sh", ["-c", line]] : [process.execPath, ["tools/test-changed.cjs", ...args, "HEAD"]];
    const child = spawn(command, rest, { cwd: dir, detached: Boolean(line), env: { ...env, VERA_CACHE_DIR: cache, OUT: tmp, RUN: run, INNER: inner, VERA_CHECK_FILE_MINUTES: minutes } }), r = { child, text: "" };
    for (const from of [child.stdout, child.stderr]) from.on("data", (d) => { r.text += d; });
    [r.gone, r.code] = ["exit", "close"].map((event) => new Promise((done) => child.on(event, done))); // at "close" all it wrote is in text
    r.began = () => until(`${run} to begin`, () => log().includes(`${run} began`));
    r.waits = () => until(`${run} to wait or begin`, () => r.text.includes("turn: waiting") || log().includes(`${run} began`));
    atEnd(t, () => { child.kill("SIGKILL"); return r.gone; });
    return r;
  };
  return { one, two, other, cache, log, list, put, start, go: (...runs) => { for (const run of runs) fs.writeFileSync(path.join(tmp, `go-${run}`), ""); }, pid: (run) => Number(fs.readFileSync(path.join(tmp, `pid-${run}`), "utf8")) };
}

test("a run waits while another worktree runs its tests, then runs and ends with its own result", async (t) => {
  const c = turns(t), a = c.start(c.one, "a");
  await a.began();
  const b = c.start(c.two, "b-red");
  await b.waits();
  assert.deepStrictEqual(c.log(), ["a began"], "the second run started its tests beside the first");
  fs.writeFileSync(path.join(c.two, "tests/late.test.cjs"), ""); // changed while it waits
  c.go("a", "b-red");
  assert.deepStrictEqual([await a.code, await b.code], [0, 1], a.text + b.text);
  assert.deepStrictEqual(c.log(), ["a began", "a ended", "b-red began", "b-red ended"]);
  assert.deepStrictEqual(b.text.match(/turn: waiting.* in .* since/g), [`turn: waiting for the full check in ${c.one} since`], "it says once whose turn it is");
  assert.match(b.text, /2 of 2 test files for 2 changed/, "it picks what is changed when its turn comes");
});

test("a turn whose process is gone, or whose process id another program has now, is taken over by one waiting run at a time", async (t) => {
  const c = turns(t), a = c.start(c.one, "a");
  await a.began();
  const [turn] = c.list();
  assert.strictEqual(turn?.pid, a.child.pid, "the run holds no turn");
  a.child.kill("SIGKILL");
  await a.gone;
  c.go("a"); // its tests outlive a tool that was killed this way
  await until("the tests of the killed run to end", () => c.log().includes("a ended"));
  c.put([turn, { ...turn, pid: process.pid }]); // the second process lives, and began at another time
  const runs = { b: c.start(c.one, "b"), c: c.start(c.two, "c"), d: c.start(c.other, "d") }, order = [];
  while (order.length < 3) {
    const open = await until("the next run to begin", () => c.log().slice(2).filter((line) => line.endsWith("began")).map((line) => line[0]).find((run) => !order.includes(run)));
    order.push(open);
    for (const run of Object.keys(runs)) if (!order.includes(run)) await runs[run].waits();
    c.go(open);
    assert.strictEqual(await runs[open].code, 0, runs[open].text);
  }
  assert.deepStrictEqual(c.log().slice(2), order.flatMap((run) => [`${run} began`, `${run} ended`]), "two ran at the same time");
});

test("a run that fails and one that is interrupted leave the turn free, and nothing of theirs goes on", async (t) => {
  const c = turns(t), a = c.start(c.one, "a-red");
  await a.began();
  c.go("a-red");
  assert.strictEqual(await a.code, 1, a.text);
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) {
    const b = c.start(c.one, signal);
    await b.began();
    assert.match(b.text, /turn: taken at once/, "the run before it left the turn taken");
    const d = c.start(c.two, `${signal}-waits`);
    await d.waits();
    const waiting = c.list().find((entry) => !entry.at);
    d.child.kill(signal);
    assert.strictEqual(await d.code, code, d.text);
    assert.throws(() => process.kill(waiting.pid, 0), "what waited for its turn still waits");
    b.child.kill(signal);
    assert.strictEqual(await b.code, code, b.text);
    await until(`its test to end after ${signal}`, () => { try { process.kill(c.pid(signal), 0); } catch { return true; } }); // the runner can be gone a moment before it
  }
  assert.ok(!c.log().some((line) => line.includes("waits")), "a run interrupted while it waited started its tests");
});

test("--list prints at once while a turn is held, and --now runs at once and is waited for", async (t) => {
  const c = turns(t), a = c.start(c.one, "a");
  await a.began();
  const list = c.start(c.two, "list", { args: ["--list"] });
  await Promise.race([list.code, list.waits()]);
  assert.strictEqual(list.text, "tests/slow.test.cjs\n");
  assert.deepStrictEqual(c.list().map((entry) => entry.pid), [a.child.pid], "the run alone holds a turn");
  const now = c.start(c.two, "now", { args: ["--now"] });
  await Promise.race([now.code, now.waits()]);
  assert.deepStrictEqual(c.log(), ["a began", "now began"], now.text);
  const b = c.start(c.other, "b");
  await b.waits();
  c.go("a");
  await until("b to wait for the run that went at once", () => b.text.includes(`in ${c.two} since`));
  c.go("now", "b");
  assert.deepStrictEqual(await Promise.all([a.code, now.code, b.code]), [0, 0, 0]);
});

test("a run does not wait for a turn that something above it holds: a run, or the shell that took it", async (t) => {
  const c = turns(t), a = c.start(c.one, "a", { inner: "inner" });
  await until("the inner run to begin or wait", () => c.log().includes("inner began") || c.list().length > 1);
  assert.deepStrictEqual(c.list().map((entry) => entry.pid), [a.child.pid], "the outer run holds the turn, and the inner one asks for none");
  c.go("inner");
  assert.strictEqual(await a.code, 0, a.text);
  // The line of a worker whose protocol has the turn: the shell holds it, or is the run itself, or is gone and left its group.
  for (const [run, rest] of [["shell", "node tools/test-changed.cjs HEAD; exit $?"], ["same", "exec node tools/test-changed.cjs HEAD"], ["group", "node tools/test-changed.cjs HEAD &"]]) {
    const r = c.start(c.one, run, { line: `node ${TURN}; ${rest}` });
    await r.waits();
    assert.deepStrictEqual(c.log().at(-1), `${run} began`, r.text);
    assert.strictEqual(r.text.match(/turn: /g).length, 1, `${run} asked for a second turn: ${r.text}`);
    c.go(run);
    await until(`${run} to end`, () => c.log().includes(`${run} ended`));
    assert.strictEqual(await r.code, 0, r.text);
  }
});

// No timer of the file itself can run then, and `node --test --test-timeout` ends none of these.
const STUCK = `require("./git-env.cjs");
require("node:test")("stuck", () => { require("node:child_process").spawnSync("/bin/sh", ["-c", "echo $$ > ../pid-sleep; exec sleep 90"]); });
`;
test("a test file that stands still in a synchronous call is ended by its name, with what it started, and leaves the turn free", async (t) => {
  const c = turns(t), file = path.join(c.one, "tests/stuck.test.cjs"), id = path.join(c.one, "..", "pid-sleep");
  fs.writeFileSync(file, STUCK);
  c.go("a", "b");
  const a = c.start(c.one, "a", { minutes: "0.05" });
  assert.strictEqual(await Promise.race([a.code, new Promise((done) => setTimeout(done, 15000, "it still runs").unref())]), 1, a.text);
  assert.match(a.text, /test-changed: ended tests\/stuck\.test\.cjs, which ran for over 0\.05 minutes/);
  assert.doesNotMatch(a.text, /ended tests\/slow/);
  assert.throws(() => process.kill(Number(fs.readFileSync(id, "utf8")), 0), { code: "ESRCH" }, "what the file waited for still runs");
  fs.rmSync(file);
  const b = c.start(c.two, "b");
  assert.strictEqual(await b.code, 0, b.text);
  assert.match(b.text, /turn: taken at once/);
});

test("a test file is ended once it ran for the whole limit, never before", async (t) => {
  const file = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)", "tests/long.test.cjs"]), gone = new Promise((done) => file.on("exit", (code, signal) => done(signal)));
  atEnd(t, () => { file.kill("SIGKILL"); return gone; });
  t.mock.timers.enable({ apis: ["setInterval"] });
  const said = t.mock.method(console, "error", () => {}), watch = endLate({ pid: process.pid });
  t.after(() => clearInterval(watch));
  const every = 20 * 60000 / 20;
  for (let look = 1; look <= 20; look++) t.mock.timers.tick(every); // the first look can come right after the file began
  assert.strictEqual(said.mock.callCount(), 0, "it was ended before its time");
  t.mock.timers.tick(every);
  assert.deepStrictEqual(said.mock.calls.map((call) => call.arguments[0]), ["test-changed: ended tests/long.test.cjs, which ran for over 20 minutes"]);
  assert.strictEqual(await gone, "SIGKILL");
});

test("a run that can keep no turn says so and runs", async (t) => {
  const c = turns(t);
  c.go("a");
  fs.writeFileSync(c.cache, ""); // no folder can be made there
  const a = c.start(c.one, "a");
  assert.strictEqual(await a.code, 0, a.text);
  assert.match(a.text, /turn: cannot keep the places/);
});

test("the rule documents send the full check to it, and the whole suite to CI", () => {
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  for (const rel of ["AGENTS.md", "CONTRIBUTING.md", "tests/AGENTS.md", ".github/PULL_REQUEST_TEMPLATE.md"])
    assert.match(read(rel), /(`|\n)node tools\/test-changed\.cjs(`| )/, `${rel} does not name the full check`);
  assert.ok(read("AGENTS.md").includes("Before a merge, `node tools/test-changed.cjs` has to pass"));
  assert.ok(read("AGENTS.md").includes("The whole suite, `node --test`, is CI's to run"));
});

test("AGENTS.md says once when the full check runs, and no other guide says something else", () => {
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8"), section = (read("AGENTS.md").split("### The full check runs once\n")[1] || "").split("\n#")[0];
  for (const says of [
    "While you build and in every review round, run the test files you changed, those that test a script or page you changed, and, when the preview is concerned, `node tools/package-canary.cjs --check`.",
    "Run the full check once: on the final head, after the review passed and after any rebase, beside CI.",
    "Merge no head without a full check that passed on exactly that head",
    "the fix is reviewed before its push", "the full check and CI both run again", "in the pull request's body under `## Verification`", "a review stands only for the lines it read", "run that file alone and report both results", "goes before the worker protocol of a hub", "`--now` starts at once", "Runs that come later wait for it too; those already waiting do not",
    "a test fails before its code is written", "a review reads every line", "CI runs the whole suite before a merge", "`test` and `sandbox` stay required",
  ]) assert.ok(section.includes(says), `AGENTS.md, "The full check runs once", does not say: ${says}`);
  const lines = execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean).flatMap((rel) => read(rel).split("\n").map((line) => [rel, line]));
  // What a hub of any user reads has an order of its own: skills/hub/, and under canary/ and tools/ its copies. canary/README.md is a guide.
  const own = (rel) => rel !== "canary/README.md" && /^(skills\/hub|canary|tools)\//.test(rel), old = /before (pushing|(you|your|the|a|every|each) push)/i;
  for (const says of ["before you push", "before the push", "before every push", "before pushing", "before your push"]) assert.match(`Run the full check ${says}.`, old);
  assert.deepStrictEqual(["canary/README.md", "canary/skills/hub/SKILL.md", "skills/hub/SKILL.md", "tools/a.md", "README.md"].map(own), [false, true, true, true, false]);
  for (const [rel, line] of lines.filter(([rel, line]) => !own(rel) && /full check|test-changed\.cjs/i.test(line)))
    assert.doesNotMatch(line, old, `${rel} still asks for the full check before the push, or a line there denies that order or tells of a user's hub in the same words: word it another way. ${line.slice(0, 200)}`);
  const sends = lines.filter(([, line]) => /\br[ua]n `?node tools\/test-changed\.cjs/i.test(line));
  for (const [rel, line] of sends) assert.match(line, /\bbeside CI\b/, `${rel} sends a reader to the full check at another time than beside CI: ${line.slice(0, 200)}`);
  for (const [rel, says = "The full check runs once"] of [["CONTRIBUTING.md"], ["tests/AGENTS.md"], ["docs/maintaining-channels.md"], ["docs/maintaining-channels.md", "A test that failed for load alone, in a file the change does not touch, and passes alone does not stop the merge"], [".github/PULL_REQUEST_TEMPLATE.md", "failed for load alone in a file this pull request does not touch"]]) assert.ok(read(rel).includes(says), `${rel} does not say: ${says}`);
});
