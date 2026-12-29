"use strict";
// `channel.cjs`, which tells a test of a Canary experiment whether Stable has the feature yet: an experiment of the
// profile and a promoted feature get opposite answers, a name in neither list or in both throws, and a test of what
// only an experiment has is skipped after the promotion. The repo's own lists are held against the patch files.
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

test("the repo's lists: each experiment of the profile has its patch, and no promoted feature has one left", () => {
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/canary/profile.json"), "utf8"));
  const patch = name => fs.existsSync(path.join(ROOT, "tools/canary", name + ".patch"));
  assert.equal(new Set(own.PROMOTED).size, own.PROMOTED.length, "a name twice in PROMOTED");
  for (const name of features) assert.equal(own.isExperiment(name), true, name), assert.ok(patch(name), `${name} has no patch`);
  for (const name of own.PROMOTED) assert.equal(own.stableHas(name), true, name), assert.ok(!patch(name), `${name} is promoted and still has a patch`);
});
