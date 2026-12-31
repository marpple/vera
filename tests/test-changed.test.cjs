"use strict";
// tools/test-changed.cjs, the check before a push: it picks the test files a change can break, and the rule documents
// send an agent to it in place of the whole suite, which CI runs.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "test-changed.cjs");
const { pick, textOf, ALWAYS } = require(script);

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
  const picked = (...changed) => pick(changed, TESTS).run.filter((file) => !ALWAYS.includes(file));
  assert.deepStrictEqual(picked("tests/answers.test.cjs"), ["tests/answers-canary.test.cjs", "tests/answers.test.cjs"], "a test that runs another test file is picked with it");
  assert.deepStrictEqual(picked("tests/mergecheck.test.cjs"), ["tests/mergecheck.test.cjs"]);
  assert.deepStrictEqual(pick(["tools/canary/hub-watch.patch"], TESTS), { run: [...ALWAYS, "tests/canary.test.cjs"].sort(), unnamed: [] }, "a patch of the preview picks the tests that name the packager");
  assert.deepStrictEqual(picked("skills/hub/scripts/mergecheck.cjs"), ["tests/gh-account.test.cjs", "tests/mergecheck.test.cjs"]);
  assert.deepStrictEqual(pick(["skills/hub/scripts/new.cjs"], [...TESTS, ["tests/folder.test.cjs", 'fs.readdirSync(path.join(root, "skills"))']]).run.includes("tests/folder.test.cjs"), true, "a test that enumerates every file in a named folder runs for a new file there");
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

test("what a test requires from its own folder counts as its text", () => {
  const text = textOf(path.join(root, "tests", "answers.test.cjs"));
  assert.ok(text.includes("require(\"./helpers.cjs\")") && text.includes("async function until("), "the text of helpers.cjs is not there");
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
