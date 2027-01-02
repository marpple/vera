"use strict";
// check-reach: the checks of an item come from the repository's own rules, apart from what the hub adds and what is left to CI. A worker picks what
// its change needs beyond them by what the change reaches, never by its number of lines, and its report names the three apart with the reasons.
// The hub holds that report against rule 5: a required check that did not run is no passed check.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "check-reach";
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const rule5 = root => (text(root, "references/worker-spec.md").match(/^5\. VERIFICATION IS REQUIRED\..*(?:\n   .*)*/m) || [""])[0];
const part = (body, head) => (body.match(new RegExp(`^ {3}${head} .*`, "m")) || [""])[0];

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: the hub fills rule 5 from the repository, and narrows nothing by itself`, () => {
    const before = text(root, "references/worker-spec.md").split("```markdown")[0];
    assert.match(before, /\*\*The checks of rule 5\*\* come from the repository\. Before you fill the rule, read what it asks for: `AGENTS\.md`\/`CLAUDE\.md`, CONTRIBUTING, a PR workflow skill, the scripts of its package file, its CI workflows\./);
    const required = before.match(/^- \*\*Required\*\*: .*/m)[0];
    assert.match(required, /^- \*\*Required\*\*: what those ask for on a commit before its push, and beside it always the whole suite, with the repository's type check, lint and build\./);
    assert.match(required, /stands in for the whole suite only when both hold: a rule of the repository says so for a push, and CI runs the whole suite on the pull request\. That such a script exists is no rule, and a rule that asks for something else, such as a lint, says nothing of the suite\. You never narrow it yourself\.$/);
    assert.match(before, /^- \*\*Added\*\*: [^\n]*each with its reason/m);
    assert.match(before, /^- \*\*Left to CI\*\*: a suite that a rule of the repository leaves to CI, with that rule, and only when CI runs it on a pull request\. Where no CI runs, nothing is left to it/m);
  });

  test(`${name}: a worker picks by what the change reaches, and drops no required check`, () => {
    const five = rule5(root), reach = part(five, "REACH\\.");
    assert.match(five, /^ {3}REQUIRED by the repository: <command → the rule that asks for it>\. ADDED by the hub: <command → why, or "none">\. LEFT TO CI: <suite → the rule that says so, or "none">\. The required and the added commands together are the full check of this protocol, and one that picks the tests itself counts with what it picks\.$/m);
    assert.match(reach, /follows from what it reaches, never from its number of lines/);
    for (const what of ["what calls or imports them", "sign-in, sessions and permissions", "the order of steps that run at the same time", "code or configuration that many files share", "the database and what is stored", "money", "a browser or a device"]) assert.ok(reach.includes(what), what);
    assert.match(reach, /Once you fixed a failure, run the tests around it as well, and not that one alone\./);
    assert.match(reach, /Nothing here takes away a command of the full check, and you leave nothing to CI that LEFT TO CI does not name\.$/);
    assert.ok(five.indexOf("REACH.") < five.indexOf("ONCE."), "which checks comes before when they run");
  });

  test(`${name}: the report names required, added and left checks apart, and the hub holds it against the rule`, () => {
    assert.match(part(rule5(root), "REPORT\\."), /names three things apart: the full check, required and added commands apart, with their commit and result; what you ran beyond it, each with what the change reaches that asked for it; and what was left to CI, with the rule, or "nothing"\.$/);
    assert.match(text(root, "references/worker-spec.md").split("## Evidence required\n")[1].split("\n")[0], /Checks added for this item, part of its full check: <command → why, or "none">\.$/);
    const states = text(root, "references/review.md").split("\n## The full check beside the review\n")[1].split("\n## ")[0], missing = states.match(/^- \*\*`summary` is filled, and a command of rule 5 did not run\.\*\*.*/m)[0];
    assert.match(states, /^- \*\*`summary` is filled\.\*\* First hold it against rule 5 of the item's spec \(the next bullet\)\. The check has passed:/m);
    assert.match(missing, /A required or an added command that neither `verify\.command` nor the `verified` report names at this head, or a suite left to CI that the rule does not name, is no passed check\. While the review still runs, wait for its verdict\./);
    assert.match(missing, /After a PASS, reply `FIX-DOC: <command> did not run at <head>: run it there, write verify again`, and leave the item `review`/, "a REVIEW would have the worker write a test and commit");
    assert.match(missing, /leaves out a reason, or one of its three parts, holds nothing up/);
  });

  test(`${name}: where no CI runs for a pull request, what was left to CI runs before the merge`, () => {
    const none = text(root, "references/no-ci.md").split("\n## No CI runs here\n")[1].split("\n## ")[0];
    assert.match(none, /^- \*\*What rule 5 leaves to CI\*\* has run nowhere here\. Before the item is `ready`, `send` the worker to run at S each suite that its rule 5 names under LEFT TO CI, and the whole suite where a picked part stood in for it, and to report them\. Your own run at `high`, below, holds them too\.[^\n]*at `high` the item is `blocked`, with that as its reason\.$/m);
  });
}

test("Stable has none of it until the feature is promoted", () => {
  assert.equal(/REACH\.|The checks of rule 5/.test(text("", "references/worker-spec.md")), stableHas(FEATURE));
  assert.equal(/a command of rule 5 did not run/.test(text("", "references/review.md")), stableHas(FEATURE));
});

whileExperiment(FEATURE, "the experiment's patch changes those files alone, and the preview's guide says what it does", () => {
  const files = [...fs.readFileSync(path.join(ROOT, "tools/canary/check-reach.patch"), "utf8").matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, ["references/no-ci.md", "references/review.md", "references/worker-spec.md"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`check-reach` has a worker choose its checks by what the change reaches\./m);
});
