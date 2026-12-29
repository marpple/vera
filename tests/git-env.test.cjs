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
const { execFileSync, spawnSync } = require("node:child_process");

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
