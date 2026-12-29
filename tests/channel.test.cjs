"use strict";
// `channel.cjs`, which tells a test of a Canary experiment whether Stable has the feature yet: an experiment of the
// profile and a promoted feature get opposite answers, a name in neither list or in both throws, and a test of what
// only an experiment has is skipped after the promotion. The repo's own lists are held against the patch files.
// `copies` names the copies a behaviour test runs, and the tests of the talk (`talk.cjs`) start a hub through it alone.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const own = require("./channel.cjs");

const ROOT = path.join(__dirname, "..");

test("an experiment is the preview's alone, a promoted feature is Stable's too, and any other name throws", () => {
  const ran = [], c = own.channel(["new-card"], ["old-card"], (title, options, fn) => ran.push([title, options.skip, fn]));
  assert.deepEqual(["new-card", "old-card"].map(c.isExperiment), [true, false]);
  assert.deepEqual(["new-card", "old-card"].map(c.stableHas), [false, true]);
  for (const ask of [c.isExperiment, c.stableHas, name => c.whileExperiment(name, "a test", () => {})])
    for (const name of ["new-cart", "", undefined]) assert.throws(() => ask(name), /is neither in tools\/canary\/profile\.json nor in PROMOTED/, String(name));
  assert.deepEqual(ran, [], "an unknown name registers no test");
  assert.throws(() => own.channel(["new-card", "old-card"], ["old-card"]), /old-card is in tools\/canary\/profile\.json and in PROMOTED/);
});

test("a test of what only an experiment has runs while the profile names it, and is skipped with the reason after", () => {
  const ran = [], fn = () => {}, c = own.channel(["new-card"], ["old-card"], (...args) => ran.push(args));
  c.whileExperiment("new-card", "the patch", fn);
  c.whileExperiment("old-card", "the patch", fn);
  assert.deepEqual(ran, [["the patch", { skip: false }, fn], ["the patch", { skip: "old-card is part of Stable" }, fn]]);
});

test("a behaviour test runs the preview's copy while the feature is an experiment, and Stable's too once it is promoted", () => {
  const c = own.channel(["new-card"], ["old-card"], () => {});
  assert.deepEqual(c.copies("new-card"), [{ name: "the preview", root: "canary/" }]);
  assert.deepEqual(c.copies("old-card"), [{ name: "the preview", root: "canary/" }, { name: "Stable", root: "" }]);
  assert.throws(() => c.copies("new-cart"), /is neither in tools\/canary\/profile\.json nor in PROMOTED/);
  for (const name of own.PROMOTED) assert.equal(own.copies(name).length, 2, name);
});

test("a test of the talk starts a hub and opens the page through `behaviour` alone, which runs each copy the feature has", async () => {
  const talk = require("./talk.cjs"), rel = file => path.relative(ROOT, file).split(path.sep).join("/");
  for (const [feature, syncs] of [["old-card", ["canary/skills/hub/templates/sync.cjs", "skills/hub/templates/sync.cjs"]], ["new-card", ["canary/skills/hub/templates/sync.cjs"]]]) {
    const ran = [], seen = [], c = own.channel(["new-card"], ["old-card"], () => {});
    talk.behaviour(feature, "what it does", (t, copy) => { seen.push([t, rel(copy.sync), copy.page === talk.read(copy.root, "skills/hub/templates/dashboard.html"), typeof copy.hub, typeof copy.open]); }, { copies: c.copies, run: (...args) => ran.push(args) });
    assert.equal(ran.length, 1, "one test for the feature");
    const [title, options, body] = ran[0], subs = [];
    assert.deepEqual([title, options], ["what it does", { concurrency: syncs.length }]);
    await body({ test: (name, fn) => { subs.push(name); return Promise.resolve(fn(name)); } });
    assert.deepEqual(subs, syncs.length === 2 ? ["the preview", "Stable"] : ["the preview"], feature);
    assert.deepEqual(seen, syncs.map((sync, k) => [subs[k], sync, true, "function", "function"]), feature);
  }
  // A copy that fails fails the test: the subtest's rejection is the test's.
  const ran = [];
  talk.behaviour("old-card", "it", (t, copy) => { if (!copy.root) throw Error("Stable differs"); }, { copies: own.channel([], ["old-card"], () => {}).copies, run: (...args) => ran.push(args) });
  await assert.rejects(ran[0][2]({ test: async (name, fn) => fn(name) }), /Stable differs/);
  // Nothing else of the helper starts a sync or gives the one copy's path, and no test of the talk starts one by itself.
  for (const name of ["hub", "open", "SYNC"]) assert.equal(name in talk, false, `talk.cjs gives ${name} to a test, which then runs one copy`);
  const files = fs.readdirSync(__dirname).filter(name => name.endsWith(".test.cjs") && /require\("\.\/talk\.cjs"\)/.test(fs.readFileSync(path.join(__dirname, name), "utf8")) && name !== "channel.test.cjs");
  assert.ok(files.length >= 4, files.join());
  for (const name of files) {
    const text = fs.readFileSync(path.join(__dirname, name), "utf8");
    assert.doesNotMatch(text, /\bspawn\(|\bcopyOf\b/, `${name} starts a sync of its own`);
    // Each test from its first line to the next: one that starts a hub or opens the page is a behaviour test.
    for (const part of text.split(/^(?=test\(|behaviour\(|whileExperiment\()/m).slice(1)) {
      const uses = /\bhub\(|\bapprovals\(|await open\(/.test(part);
      if (uses) assert.match(part, /^behaviour\((NAME|"[a-z-]+"), /, `${name}: ${part.slice(0, 80)}`);
      else assert.doesNotMatch(part, /^behaviour\(/, `${name}: a test that starts nothing is no behaviour test: ${part.slice(0, 80)}`);
    }
  }
});

test("the repo's lists: each experiment of the profile has its patch, and no promoted feature has one left", () => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8"));
  const patch = name => fs.existsSync(path.join(ROOT, "tools/canary", name + ".patch"));
  assert.equal(new Set(own.PROMOTED).size, own.PROMOTED.length, "a name twice in PROMOTED");
  for (const name of features) assert.equal(own.isExperiment(name), true, name), assert.ok(patch(name), `${name} has no patch`);
  for (const name of own.PROMOTED) assert.equal(own.stableHas(name), true, name), assert.ok(!patch(name), `${name} is promoted and still has a patch`);
});
