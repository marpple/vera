"use strict";
// tools/test-changed.cjs, the check before a push: it picks the test files a change can break, and the rule documents
// send an agent to it in place of the whole suite, which CI runs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "test-changed.cjs");
const { pick, textOf, ALWAYS, FOLDERS } = require(script);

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

test("the rule documents send the check before a push to it, and the whole suite to CI", () => {
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  for (const rel of ["AGENTS.md", "CONTRIBUTING.md", "tests/AGENTS.md", ".github/PULL_REQUEST_TEMPLATE.md"])
    assert.match(read(rel), /(`|\n)node tools\/test-changed\.cjs(`| )/, `${rel} does not name the check before a push`);
  assert.ok(read("AGENTS.md").includes("Before you push, run `node tools/test-changed.cjs`"));
  assert.ok(read("AGENTS.md").includes("The whole suite, `node --test`, is CI's to run"));
});
