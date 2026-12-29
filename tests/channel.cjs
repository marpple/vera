"use strict";
// Not a test: what a test of a Canary experiment asks about the two channels, so that a promotion rewrites no test.
// `tools/canary/profile.json` names the experiments of the preview, which Stable lacks; PROMOTED names the ones that
// became part of Stable. A test says once what holds in each case:
//
//   assert.equal(STABLE.includes("bulkHtml"), stableHas("todo-bulk"));
//   whileExperiment("todo-bulk", "the patch changes the page alone", () => { ... });
//
// A promotion takes the name out of the profile and adds it to PROMOTED, and the tests follow. A name in neither list
// throws: without that, a mistyped name or a promotion that forgot the list would pass as "Stable has it".
// A test that runs a feature's scripts asks `copies(name)` which copies to run: the preview's alone while the feature is
// an experiment, and Stable's too once it is promoted, so that the promotion is shown by a test and not by a hub's run.
// The list stands here and not in `canary/README.md`: that file is written by hand for the preview's users, and a test that
// read names out of its prose would break with a reworded sentence.
const test = require("node:test");

const PROMOTED = ["doc-page", "walk-focus", "flow-summary", "hub-plan", "stage-review", "todo-tight", "todo-bulk", "card-talk", "talk-approvals", "talk-thread", "talk-web"];

// The three questions for one profile. `run` registers a test, as `node:test` does.
function channel(features, promoted = PROMOTED, run = test) {
  const both = features.filter(name => promoted.includes(name));
  if (both.length) throw Error(`tests/channel.cjs: ${both.join(", ")} is in tools/canary/profile.json and in PROMOTED. An experiment is in the profile alone, a promoted feature in PROMOTED alone.`);
  // True while the profile names the feature: the preview has it and Stable does not.
  const isExperiment = name => {
    if (features.includes(name)) return true;
    if (promoted.includes(name)) return false;
    throw Error(`tests/channel.cjs: "${name}" is neither in tools/canary/profile.json nor in PROMOTED. Add a promoted feature to PROMOTED; remove the tests of an experiment that was withdrawn.`);
  };
  return { isExperiment,
    // The copies of the templates and scripts that hold the feature, the preview's first: `root` is "canary/" or "".
    copies: name => [{ name: "the preview", root: "canary/" }, ...(isExperiment(name) ? [] : [{ name: "Stable", root: "" }])],
    // True once the feature is part of Stable.
    stableHas: name => !isExperiment(name),
    // A test of what only an experiment has: its patch file, its profile entry, its line in the preview's README.
    // After the promotion it is skipped, and says why.
    whileExperiment: (name, title, fn) => run(title, { skip: isExperiment(name) ? false : `${name} is part of Stable` }, fn) };
}

module.exports = { ...channel(require("../tools/canary/profile.json").features), channel, PROMOTED };
