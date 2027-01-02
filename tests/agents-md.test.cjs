"use strict";
// AGENTS.md is the contributors' guide that both Claude Code (through CLAUDE.md) and Codex read. These tests keep the
// paths it names real, so it does not send an agent to a file that moved.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const agents = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");

test("CLAUDE.md only imports AGENTS.md", () => {
  assert.strictEqual(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8"), "@AGENTS.md\n");
});

test("every repo path AGENTS.md names exists", () => {
  const paths = [...agents.matchAll(/`([^`\s]+)`/g)].map(m => m[1])
    .filter(p => /^(\.claude-plugin|skills|tests|README\.md)(\/|$)/.test(p));
  assert.ok(paths.length >= 5, `AGENTS.md names repo paths: ${paths.join(", ")}`);
  for (const p of paths) assert.ok(fs.existsSync(path.join(root, p)), `AGENTS.md names ${p}, which does not exist`);
});

// The one Node version of ci.yml.
function ciNode() {
  const nodes = [...fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8").match(/node: \[([^\]]+)\]/)[1].matchAll(/"(\d+)"/g)].map(m => m[1]);
  assert.strictEqual(nodes.length, 1, `ci.yml runs one Node version, not ${nodes.join(" and ")}`);
  return nodes[0];
}

test("AGENTS.md names the check command, and every guide names the Node version CI runs", () => {
  const ci = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
  const runs = [...ci.matchAll(/- run: (.+)/g)].map(m => m[1].trim());
  assert.deepStrictEqual(runs, ["node --test --test-timeout=600000 --test-shard=${{ matrix.half }}/2", 'test "$SUITE" = success'], "ci.yml runs one command on the repo, in halves, and one that reads how the halves ended; AGENTS.md says which");
  assert.ok(agents.includes("`node --test`"), "AGENTS.md names node --test");
  assert.ok(ci.includes("node-version: ${{ matrix.node }}"), "ci.yml sets up the Node of its matrix");
  const newest = ciNode();
  for (const [file, says] of [
    ["AGENTS.md", `on macOS, where the developers work, with Node ${newest} alone, in two halves`],
    ["CONTRIBUTING.md", `on macOS with Node ${newest} alone, in two halves`],
    ["tests/AGENTS.md", `Every test must pass on Node ${newest}, on macOS`],
    [".github/AGENTS.md", `on macOS with Node ${newest} alone, in two halves`],
  ]) assert.ok(fs.readFileSync(path.join(root, file), "utf8").includes(says), `${file} does not say: ${says}`);
});

// The oldest Node is written once, as MIN_NODE in preflight.cjs, with the rule that moves it. These are the places that
// repeat it: when the number moves, this test fails until each of them follows. CI does not run that version (#724), so
// the guides say so and ci.yml is none of the places.
test("every place that names the oldest supported Node names the one preflight.cjs enforces", () => {
  const read = (...rel) => fs.readFileSync(path.join(root, ...rel), "utf8");
  const preflight = read("skills", "hub", "scripts", "preflight.cjs");
  const [, min] = preflight.match(/^const MIN_NODE = (\d+);$/m) || [];
  assert.ok(min, "preflight.cjs holds the oldest Node as MIN_NODE");
  assert.ok(preflight.includes("if (major >= MIN_NODE) found.node = process.version;"), "preflight.cjs refuses a node older than MIN_NODE");
  assert.ok(preflight.includes("https://github.com/nodejs/Release"), "preflight.cjs says where the number comes from");
  const places = [
    ["README.md", `- \`node\` ${min} or newer`],
    ["AGENTS.md", `CI does not run Node ${min}, the oldest version Vera supports`],
    ["CONTRIBUTING.md", `CI does not run Node ${min}, the oldest version Vera supports`],
    ["skills/AGENTS.md", `run on Node ${min}, the oldest the preflight allows.`],
    ["skills/AGENTS.md", `- Node ${min} or newer, \`git\``],
    ["tests/AGENTS.md", `CI does not run Node ${min}, the oldest version Vera supports`],
    ["tests/AGENTS.md", `- Node ${min} or newer and \`git\``],
    [".github/AGENTS.md", `CI does not run Node ${min}, the oldest version Vera supports`],
  ];
  for (const [file, says] of places) assert.ok(read(...file.split("/")).includes(says), `${file} does not say: ${says}`);
  // No guide names a version that is neither the oldest supported one nor CI's.
  const known = [min, ciNode()];
  for (const file of new Set(places.map(p => p[0]))) {
    for (const m of read(...file.split("/")).matchAll(/\bNode (\d+)\b|`node` (\d+) or newer/g)) assert.ok(known.includes(m[1] || m[2]), `${file} names Node ${m[1] || m[2]}, which is neither the oldest supported one nor CI's: ${known.join(", ")}`);
  }
});

// The directory guides: skills/AGENTS.md and tests/AGENTS.md describe every file in their folder.
const guides = ["skills", "tests", ".github"];

test("each directory guide points to its parent and is named in the root AGENTS.md", () => {
  for (const dir of guides) {
    const text = fs.readFileSync(path.join(root, dir, "AGENTS.md"), "utf8");
    const parent = text.match(/^\*\*Parent context:\*\* `([^`]+)`$/m);
    assert.ok(parent, `${dir}/AGENTS.md has no visible Parent context line`);
    assert.strictEqual(path.resolve(root, dir, parent[1]), path.join(root, "AGENTS.md"), `${dir}/AGENTS.md names a parent that is not the root guide`);
    assert.ok(agents.includes("`" + dir + "/AGENTS.md`"), `the root AGENTS.md does not name ${dir}/AGENTS.md`);
    assert.ok(!/<!--/.test(text), `${dir}/AGENTS.md hides text in an HTML comment`);
    assert.match(text, /^## Manual Notes$/m, `${dir}/AGENTS.md has no Manual Notes heading`);
  }
});

test("a directory guide names every file in its folder, and only files that exist", () => {
  const listed = (text, dir) => [...text.matchAll(/^\| `([^`|]+)` \|/gm)].map((m) => m[1]).filter((n) => !n.endsWith("/"));
  const tests = fs.readFileSync(path.join(root, "tests", "AGENTS.md"), "utf8");
  const testFiles = fs.readdirSync(path.join(root, "tests")).filter((n) => n.endsWith(".cjs")).sort();
  assert.deepStrictEqual(listed(tests).sort(), testFiles, "tests/AGENTS.md lists the test files");

  const skills = fs.readFileSync(path.join(root, "skills", "AGENTS.md"), "utf8");
  const hub = path.join(root, "skills", "hub");
  const own = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
  const expected = [...own(hub).map((n) => `hub/${n}`), ...own(path.join(hub, "agents")).map((n) => `hub/agents/${n}`),
    ...["references", "scripts", "templates"].flatMap((d) => fs.readdirSync(path.join(hub, d))),
    ...fs.readdirSync(path.join(root, "skills", "statusline"), { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile()).map(entry => path.relative(path.join(root, "skills"), path.join(entry.parentPath, entry.name)))].sort();
  assert.deepStrictEqual(listed(skills).sort(), expected, "skills/AGENTS.md lists every file of each skill");

  const scripts = path.join(hub, "scripts"), [, row = ""] = skills.match(/^\| `statefile\.cjs` \| Required by (.*?), never run/m) || [];
  assert.deepStrictEqual([...row.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort(), fs.readdirSync(scripts).filter((n) => fs.readFileSync(path.join(scripts, n), "utf8").includes('require("./statefile.cjs")')).sort(), "the row of statefile.cjs names every script that requires it");
});

test("no guide is shipped inside the hub skill", () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const found = walk(path.join(root, "skills", "hub")).filter((f) => path.basename(f) === "AGENTS.md");
  assert.deepStrictEqual(found, [], "an AGENTS.md inside skills/hub would be installed and copied as part of the skill");
});
