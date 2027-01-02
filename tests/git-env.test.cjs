"use strict";
// Keeps true: a test run that inherits git's variables (from a hook, `git rebase --exec`, an alias) writes only to the
// repos the tests build. git-env.cjs takes the variables out of the process that loads it, every test file loads it
// before anything else, and tools/test-changed.cjs loads it before it asks git what changed.
// The repo the variables name here is a decoy in a temp folder, and only the child processes get them: a failure of
// what this file checks writes to the decoy, never to this repo.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const { atEnd, until } = require("./helpers.cjs");
const { endOwn, held } = require("./own.cjs");

const root = path.join(__dirname, "..");
const LOAD = 'require("./git-env.cjs");';

// What a test does in its temp folder: a repo, a commit, a branch and a setting. `guarded` loads git-env.cjs first.
const PROBE = `"use strict";
const [guard, dir] = process.argv.slice(2);
if (guard) require(guard);
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" });
git("init", "-q", "-b", "main");
require("node:fs").writeFileSync(require("node:path").join(dir, "a.txt"), "a\\n");
git("add", "-A");
git("commit", "-q", "-m", "fixture");
git("branch", "fixture-branch");
git("config", "merge.ours.driver", "true");
`;

function decoy(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "git-env-")));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repo = path.join(tmp, "decoy"), fixture = path.join(tmp, "fixture"), probe = path.join(tmp, "probe.cjs");
  for (const dir of [repo, fixture]) fs.mkdirSync(dir);
  fs.writeFileSync(probe, PROBE);
  const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git(repo, "init", "-q", "-b", "main");
  const state = () => ({ refs: git(repo, "for-each-ref"), config: fs.readFileSync(path.join(repo, ".git", "config"), "utf8"), files: fs.readdirSync(path.join(repo, ".git")).sort() });
  // Git's variables as git sets them for a command it runs, for the child alone.
  const env = (more) => ({ ...process.env, GIT_DIR: path.join(repo, ".git"), ...more });
  return { repo, fixture, probe, git, state, env };
}

test("every test file loads git-env.cjs before anything else", () => {
  const files = fs.readdirSync(__dirname).filter((name) => name.endsWith(".test.cjs"));
  assert.ok(files.length > 50, "the test files are read");
  const late = files.filter((name) => {
    const lines = fs.readFileSync(path.join(__dirname, name), "utf8").split("\n");
    return lines.find((line) => line.includes("require(")) !== LOAD;
  });
  assert.deepStrictEqual(late, [], `the first require of a test file is the line ${LOAD}`);
});

test("git-env.cjs clears the names git lists as bound to one repo, and no other", () => {
  const names = execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).split("\n").filter(Boolean);
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX"]) assert.ok(names.includes(name), `git lists ${name}`);
  const { clearGitEnv } = require("./git-env.cjs");
  const env = { ...Object.fromEntries(names.map((name) => [name, "x"])), GIT_CONFIG_GLOBAL: "/dev/null", GIT_EDITOR: "true", PATH: process.env.PATH };
  assert.deepStrictEqual(clearGitEnv(env).sort(), [...names].sort());
  assert.deepStrictEqual(Object.keys(env).sort(), ["GIT_CONFIG_GLOBAL", "GIT_EDITOR", "PATH"]);
  assert.deepStrictEqual(names.filter((name) => name in process.env), [], "this process holds none of them");
});

test("a process that loads git-env.cjs leaves the repo of an inherited GIT_DIR alone", (t) => {
  const d = decoy(t), before = d.state();
  const all = d.env({ GIT_WORK_TREE: d.repo, GIT_INDEX_FILE: path.join(d.repo, ".git", "index"), GIT_PREFIX: "" });
  const r = spawnSync(process.execPath, [d.probe, path.join(__dirname, "git-env.cjs"), d.fixture], { env: all, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepStrictEqual(d.state(), before, "the decoy has no new ref, setting or file");
  assert.match(d.git(d.fixture, "for-each-ref", "--format=%(refname)"), /^refs\/heads\/fixture-branch\nrefs\/heads\/main\n$/, "the commit and the branch are in the fixture");
  assert.equal(d.git(d.fixture, "config", "--local", "merge.ours.driver").trim(), "true");
});

// The same process without the load: what this file guards against is real, and the check above can see it.
test("without git-env.cjs the same process writes to the repo of the inherited GIT_DIR", (t) => {
  const d = decoy(t), before = d.state();
  const r = spawnSync(process.execPath, [d.probe, "", d.fixture], { env: d.env(), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const after = d.state();
  assert.match(after.refs, /refs\/heads\/fixture-branch\n[^\n]*refs\/heads\/main\n$/, "the fixture's branches landed in the decoy");
  assert.notEqual(after.config, before.config);
  assert.ok(!fs.existsSync(path.join(d.fixture, ".git")), "the fixture got no repo of its own");
});

test("test-changed.cjs reads this repo under an inherited GIT_DIR", (t) => {
  const d = decoy(t), before = d.state();
  const args = [path.join(root, "tools", "test-changed.cjs"), "--list", "HEAD"];
  const plain = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  const under = spawnSync(process.execPath, args, { cwd: root, env: d.env({ GIT_WORK_TREE: d.repo }), encoding: "utf8" });
  assert.equal(under.status, 0, under.stderr); // the decoy has no commit: read there, HEAD has no merge base
  assert.equal(under.stdout, plain.stdout);
  assert.deepStrictEqual(d.state(), before);
});

// A git that never ends (#1038), for a test file in a copy of tests/: each way to call it, also where the caller goes on without a look.
// Each file leads a process group, as a run typed in a terminal does: what it may end is looked for in its own group alone.
const SPAWN = { spawn: 'spawnSync("git", ["apply", "-"], { input: "x" });', plain: 'spawnSync("git", ["apply", "-"]);',
  caught: 'try { execFileSync("git", ["apply", "-"], { input: "x" }); } catch {}', shell: 'assert.throws(() => execSync("exec git apply -", { input: "x" }));',
  own: 'spawnSync("git", ["apply", "-"], { input: "x", timeout: 900 });', // SIGTERM, which a limit sends by default, would not end it
  // What is left below the killed program: a git, and a shell with its git.
  script: 'spawnSync(process.execPath, ["-e", "require(\\"child_process\\").spawnSync(\\"git\\", [\\"apply\\", \\"-\\"])"]);',
  below: `spawnSync("sh", ["-c", "sh -c 'git apply -; true'; true"], { input: "x" });`,
  // Three that are not of the call: an orphan from right before it, in the same second where the computer is quick enough; a program that
  // begins during it below a shell that lives; and an orphan that begins during it in a process group of its own.
  others: `while (Date.now() % 1000 > 100); const began = Math.floor(Date.now() / 1000); execFileSync("sh", ["-c", "sleep 31 >/dev/null 2>&1 & echo $! > $IDS.before"]);
    spawn("sh", ["-c", "while ! ls $IDS | grep -q . && [ $((n += 1)) -lt 600 ]; do sleep 0.05; done; node $IDS.away.cjs; sleep 31 & echo $! > $IDS.during; wait"], { stdio: "ignore" }).unref();
    if (Date.now() < began * 1000 + 700) console.log("in one second");
    spawnSync("sh", ["-c", "git apply -; true"]);`,
  // A run whose shell is gone hangs on process 1 itself, and here the clock takes it for younger than the call.
  alone: `const now = Date.now; Date.now = () => now() - 60000; spawnSync("sh", ["-c", "git apply -; true"]);`,
  // Killed for its output and not for its time: what it left goes too, and the file passes, as it did.
  full: `try { execSync("git apply - & while ! ls $IDS | grep -q . && [ $((n += 1)) -lt 600 ]; do sleep 0.05; done; yes", { maxBuffer: 99 }); } catch {}`,
  silent: 'process.env.PATH = process.env.BIN + "/no-ps:" + process.env.PATH; spawnSync("sh", ["-c", "git apply -; true"]);' };
// Whole files: a call in a hook, where node drops a test that is registered, and one where the process is ending already.
const FILES = { pattern: 'test("calls git", () => { try { spawnSync("git", ["apply", "-"]); } catch {} });', // node skips the registered test
  longer: 'test("calls git", () => { for (const more of [["--longer"], []]) try { spawnSync("git", ["apply", "-", ...more]); } catch {} });',
  after: 'test("calls git", (t) => { t.after(() => { try { spawnSync("git", ["apply", "-"]); } catch {} }); });',
  each: 'require("node:test").beforeEach(() => { spawnSync("git", ["apply", "-"]); }); test("calls git", () => {});',
  ending: 'process.on("exit", () => { try { spawnSync("git", ["apply", "-"]); } catch {} }); test("calls git", () => {});' };
test("within one second the younger process is the one a short way above the other, also where the ids began again", () => {
  const { younger } = require("./git-env.cjs");
  assert.deepStrictEqual([[120, 100], [90, 100], [100, 100], [105, 99990], [99990, 105]].map((ids) => younger?.(...ids)), [true, false, false, true, false]);
});
test("a synchronous call that does not end is killed with what it left, and fails its file by the command's name", async (t) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "call-limit-"))), bin = path.join(tmp, "bin"), noted = [];
  const read = (file) => Number(fs.readFileSync(file, "utf8")), lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  atEnd(t, () => fs.rmSync(tmp, { recursive: true, force: true }));
  atEnd(t, () => endOwn(noted)); // the groups too, where a case fails before the others are done
  for (const dir of ["tests", "bin/no-ps"]) fs.mkdirSync(path.join(tmp, dir), { recursive: true });
  for (const file of ["git-env.cjs", "own.cjs"]) fs.copyFileSync(path.join(__dirname, file), path.join(tmp, "tests", file));
  fs.writeFileSync(path.join(bin, "git"), '#!/bin/sh\ntrap "" TERM\n: > "$IDS/$$"\nexec sleep 30\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "no-ps/ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  await Promise.all(Object.entries({ ...SPAWN, ...FILES }).map(async ([name, call]) => {
    const file = path.join(tmp, "tests", name + ".test.cjs"), ids = path.join(tmp, name);
    fs.mkdirSync(ids);
    fs.writeFileSync(file, LOAD + '\nconst { spawn, spawnSync, execFileSync, execSync } = require("node:child_process"), assert = require("node:assert"), test = require("node:test");\nprocess.env.PATH = process.env.BIN + ":" + process.env.PATH;\n' + (FILES[name] || 'test("calls git", () => { ' + call + " });") + "\n");
    fs.writeFileSync(`${ids}.away.cjs`, 'const kid = require("node:child_process").spawn("sleep", ["31"], { detached: true, stdio: "ignore" }); kid.unref(); require("node:fs").writeFileSync(process.env.IDS + ".away", String(kid.pid));');
    const kid = spawn(process.execPath, name === "alone" ? ["-e", "require('child_process').spawn(process.execPath, ['--test', process.argv[1]], { stdio: 'inherit' }).unref()", file] : name === "pattern" ? ["--test-name-pattern", "calls git", file] : [file], { detached: true, env: { ...env, IDS: ids, BIN: bin, VERA_TEST_CALL_MS: { own: "60000", others: "3000" }[name] || "900" } }), group = noted[noted.push(held(kid)) - 1];
    let said = "";
    for (const from of [kid.stdout, kid.stderr]) from.on("data", (d) => { said += d; });
    const late = setTimeout(() => endOwn([group]), 15000), code = await new Promise((done) => kid.on("close", (c, signal) => done(c ?? signal)));
    clearTimeout(late);
    const gits = fs.readdirSync(ids).map(Number), rest = name === "others" ? ["before", "during", "away"].map((when) => read(`${ids}.${when}`)) : name === "silent" ? gits : [];
    noted.push(...rest.map((pid) => ({ pid, at: Date.now(), words: "sleep 3" })));
    assert.strictEqual(code, ["full", "alone"].includes(name) ? 0 : 1, `${name}: the file did not end as it should: ${code} ${said}`);
    if (name !== "full") assert.match(["ending", "pattern"].includes(name) ? "a call that did not end " + said : said.split("failing tests:")[1] || "", /a call that did not end[^]*did not end within (0\.9|3) s and was killed: .*git\W+apply\W+-/, `${name}: the list of failures does not name it: ${said}`);
    assert.deepStrictEqual(rest.map(lives), rest.map(() => true), `${name}: it ended what is not of the call`);
    if (name === "longer") assert.strictEqual(said.split("failing tests:")[1].split("✖ a call that did not end").length - 1, 2, "the list does not name both commands");
    if (name === "each") assert.match(said, /✖ calls git/, "the test of the hook is shown as passed");
    if (said.includes("in one second")) assert.match(said, /; may still run, not ended since it can be older than the call: \d+ .*sleep 31/);
    if (name === "silent") return assert.match(said, /; what it had started may still run: .*\bps\b/);
    await until(`${name}: the git that did not end to be gone`, () => !gits.some(lives), 8000); // it would live for 30 s
    if (["script", "below", "others", "alone"].includes(name)) assert.match(said, /; ended with it: .*sleep 30/, `${name}: it does not name the program that did not end`);
  }));
});
