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
// - each test file that changed, and each test that names it: one test file runs another for the preview;
// - each test that names a changed file: its base name and, for a file in a folder, the top folder of its path. A test
//   reads or runs the files it names, and reaches a file of canary/ or .github/ only by naming that folder. What a test
//   requires from this folder (helpers.cjs) counts as its own text;
// - for a change under tools/canary/, each test that names the packager, which builds the preview from that folder;
// - the tests that read the repo as a whole, since a file added, removed or renamed is theirs to see.
// For a file of either runtime this is a first pass. A test also reads files it never names, through a script that loads
// another one or through the packager: in one traced run on 2026-12-25 the tests read repo files 1,111 times, and this
// picked the reading test for 505 of them.
// --list prints the picked files and runs nothing. It exits as `node --test` does, and 0 when it picked nothing.
// Started by git (a hook, `git rebase --exec`), it reads this repo all the same, not the one git's variables name.
require("../tests/git-env.cjs");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

// What these read is every guide, every template and the size of the skill: they run in a second or two.
const ALWAYS = ["agents-md", "repo-setup", "readme", "size-budget", "template-copies"].map((name) => `tests/${name}.test.cjs`);

const PACKAGER = "tools/package-canary.cjs", PACKAGER_READS = "tools/canary/";

// tests: [[path, text]] of every test file. Returns { run: the picked paths in order, unnamed: the changed files that
// no test names }. tests/ is where the tests are, so it is no folder a test has to name.
function pick(changed, tests) {
  const picked = new Set(), unnamed = [];
  const isTest = (file) => /^tests\/[^/]+\.test\.cjs$/.test(file);
  const names = (text, file) => { const top = file.includes("/") ? file.split("/")[0] : ""; if (!top || top === "tests") return text.includes(path.posix.basename(file)); const folderRead = text.includes(`path.join(root, "${top}")`) && /readdirSync|walk\(/.test(text); return (text.includes(path.posix.basename(file)) && text.includes(top)) || folderRead; };
  for (const file of changed) {
    if (isTest(file)) picked.add(file);
    // The packager reads its folder: a patch there changes what each test that builds the preview gets.
    const read = file.startsWith(PACKAGER_READS) ? [file, PACKAGER] : [file];
    const naming = tests.filter(([test, text]) => test !== file && read.some((f) => names(text, f))).map(([test]) => test);
    for (const test of naming) picked.add(test);
    if (!naming.length && !isTest(file)) unnamed.push(file);
  }
  if (changed.length) for (const test of ALWAYS) picked.add(test);
  const known = new Set(tests.map(([test]) => test));
  return { run: [...picked].filter((test) => known.has(test)).sort(), unnamed };
}

// A test file's text with the text of what it requires from its own folder.
function textOf(file) {
  const text = fs.readFileSync(file, "utf8");
  const local = [...text.matchAll(/require\("(\.\/[\w./-]+)"\)/g)].map((m) => path.join(path.dirname(file), m[1])).filter((p) => fs.existsSync(p) && fs.statSync(p).isFile());
  return [text, ...local.map((p) => fs.readFileSync(p, "utf8"))].join("\n");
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
  const tests = fs.readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".test.cjs")).map((f) => [`tests/${f}`, textOf(path.join(root, "tests", f))]);
  const { run, unnamed } = pick(changed, tests);
  if (unnamed.length) console.error(`test-changed: no test names ${unnamed.join(", ")}`);
  if (!run.length) { console.error(`test-changed: nothing changed since ${base}`); return 0; }
  if (list) { console.log(run.join("\n")); return 0; }
  console.error(`test-changed: ${run.length} of ${tests.length} test files for ${changed.length} changed file(s)`);
  const r = spawnSync(process.execPath, ["--test", ...run], { cwd: root, stdio: "inherit" });
  return r.status === null ? 1 : r.status;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { pick, textOf, ALWAYS };
