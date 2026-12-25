#!/usr/bin/env node
"use strict";
// Runs the test files a change can break: the check before a push. CI runs the whole suite on every pull request, on a
// runner that runs nothing else; a whole `node --test` beside the runs of other sessions takes many minutes and fails in
// tests the change never touched.
//
//   node tools/test-changed.cjs [--list] [<base>]
//
// The change is what differs from the merge base with <base> (origin/main by default), committed or not, and each file
// git does not track yet. It picks:
// - each test file that changed;
// - each test that names a changed file by its base name: a test reads or runs the files it names, and a file of
//   canary/ has the name of the root file it was made from;
// - the tests that read the repo as a whole, since a file added, removed or renamed is theirs to see.
// --list prints the picked files and runs nothing. It exits as `node --test` does, and 0 when it picked nothing.
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

// What these read is every guide, every template and the size of the skill: they run in a second or two.
const ALWAYS = ["agents-md", "repo-setup", "readme", "size-budget", "template-copies"].map((name) => `tests/${name}.test.cjs`);

// tests: [[path, text]] of every test file. Returns { run: the picked paths in order, unnamed: the changed files that
// no test names }.
function pick(changed, tests) {
  const picked = new Set(), unnamed = [];
  const isTest = (file) => /^tests\/[^/]+\.test\.cjs$/.test(file);
  for (const file of changed) {
    if (isTest(file)) { picked.add(file); continue; }
    const name = path.posix.basename(file);
    const naming = tests.filter(([, text]) => text.includes(name)).map(([test]) => test);
    if (naming.length) for (const test of naming) picked.add(test);
    else unnamed.push(file);
  }
  if (changed.length) for (const test of ALWAYS) picked.add(test);
  const known = new Set(tests.map(([test]) => test));
  return { run: [...picked].filter((test) => known.has(test)).sort(), unnamed };
}

function main(argv) {
  const list = argv.includes("--list");
  const [base = "origin/main"] = argv.filter((a) => a !== "--list");
  const root = path.join(__dirname, "..");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n").filter(Boolean);
  let from;
  try { [from] = git("merge-base", base, "HEAD"); }
  catch { console.error(`test-changed: no merge base with ${base}. Fetch it, or name another base.`); return 2; }
  const changed = [...new Set([...git("diff", "--name-only", "--no-renames", from), ...git("ls-files", "--others", "--exclude-standard")])];
  const tests = fs.readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".test.cjs")).map((f) => [`tests/${f}`, fs.readFileSync(path.join(root, "tests", f), "utf8")]);
  const { run, unnamed } = pick(changed, tests);
  if (unnamed.length) console.error(`test-changed: no test names ${unnamed.join(", ")}`);
  if (!run.length) { console.error(`test-changed: nothing changed since ${base}`); return 0; }
  if (list) { console.log(run.join("\n")); return 0; }
  console.error(`test-changed: ${run.length} of ${tests.length} test files for ${changed.length} changed file(s)`);
  const r = spawnSync(process.execPath, ["--test", ...run], { cwd: root, stdio: "inherit" });
  return r.status === null ? 1 : r.status;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { pick, ALWAYS };
