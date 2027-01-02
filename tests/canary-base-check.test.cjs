"use strict";
// base-check: before a worker changes code for a check that failed, or starts it again, it looks whether the base branch fails there too. Red there as
// well: nothing is pushed for it, and the hub puts the base first. And a result stands only for the same commit, command and environment.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "base-check";
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const rule = (root, n) => (text(root, "references/worker-spec.md").match(new RegExp(`^${n}\\. [A-Z].*(?:\\n {3}.*)*`, "m")) || [""])[0];
const has = root => text(root, "references/review.md").split("\n## A failure the base has too\n")[1].split("\n## ")[0];
const part = (body, head) => (body.match(new RegExp(`^ +${head}\\. .*`, "m")) || [""])[0];

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: a red check is held against the base, test by test, before any fix or second run`, () => {
    const six = rule(root, 6), red = part(six, "RED CHECK");
    assert.match(six, /Then `gh pr checks <n> --watch`\. Take a check that failed by RED CHECK below: fix what is yours and push \(`git push`\) until green\. A CI fix changes approved code: do f\./);
    assert.doesNotMatch(six, /--watch`; fix and push/, "the order to fix whatever is red is gone");
    assert.match(red, /^ {6}RED CHECK\. Before you change code for a check that failed, or start it again, find out whose failure it is\./);
    assert.match(red, /`gh run view <run-id> --log-failed`/);
    assert.match(red, /`gh run list --branch <base> --workflow "<the workflow's name>" --status completed --limit 10 --json databaseId,conclusion,headSha,url`/);
    assert.match(red, /Of the runs whose `headSha` is a commit of the base \(`git merge-base --is-ancestor <headSha> origin\/<base>`\), take the newest that was not cancelled/, "a fork's branch of the same name is no base");
    assert.match(red, /The same job means the same operating system and version too\. Compare the failed tests by name, one by one; the step stands for them only where the log names no test\.$/);
  });

  test(`${name}: what the base shows decides what the worker does`, () => {
    const six = rule(root, 6);
    assert.match(part(six, "THE BASE'S"), /not yours, unless your task's Scope is to repair it\. Change no code for it, push nothing for it, and do not start it again\. When no failure of your own is left, send worker_done `--outcome succeeded` with "CI: red on the base too: <check>, <tests>, <the link of the base's run>" in place of green CI, in every rule that waits for green CI, and no `ci-green`\./);
    assert.match(part(six, "REPAIRED"), /change no code for it\. With a PR based on <hub base branch>, rebase as rule 9 says for a base that moved, without waiting for the hub's word\. With a stacked PR rebase nothing by yourself/);
    const yours = part(six, "YOURS");
    assert.match(yours, /^ {6}YOURS\. Every other failure, also one beside a failure of the base, and each one when the base has no run of this job: it comes from your change until something shows otherwise\. Fix it test-first\./);
    assert.match(yours, /start it again once: `gh run rerun <run-id> --failed`\. A check that passed the second time is reported with both runs and their links, never as passed alone\.$/);
  });

  test(`${name}: a full check that failed says of each test how the base stands, and a result ends with its commit`, () => {
    const five = rule(root, 5), base = part(five, "BASE");
    assert.match(base, /Look there before you write `failed` \(rule 6d, RED CHECK\), and write behind each test "yours", or "red on the base too: <link>"\./);
    assert.match(base, /Before `APPROVED` the reply to your ask says how to go on\. After it, when only failures of the base are left, this goes before what AFTER `APPROVED` says: fix nothing, push nothing, and send worker_done `--outcome succeeded` with "full check: red on the base too: <tests>, <link>"\.$/);
    assert.match(five, /^ {3}AFTER `APPROVED` [^\n]*wait for its end, take a test that failed by BASE first, and push once it has passed;/m);
    assert.match(part(five, "STANDS"), /^ {3}STANDS\. A result stands for you and for the reviewer while the commit, with the base it stands on, the command and the environment [^\n]*A new commit or a rebase ends it, also when the diff stays the same\. A run the hub makes itself before a merge is its own\.$/, "the hub's own run where no CI runs stays");
  });

  test(`${name}: a worker that waits for the base has no open ask, and pushes nothing`, () => {
    assert.match(rule(root, 6), /^ {6}`BASE RED: <tests>` → [^\n]*Change nothing and push nothing, send worker_done `--outcome succeeded` with "waits for the base: <tests>", and end your turn\. The hub sends you a rebase \(rule 9\) once the base is green/m);
    const only = has(root).match(/^3\. \*\*Only the base's are left\.\*\*.*/m)[0];
    assert.match(only, /After a PASS record `reviewedDiff` as step 3 of "After the verdict" says, then `reply --id <askId>` with `BASE RED: <tests>`, and clear `askId`\./);
    assert.match(only, /The item is not `blocked`, since the developer has nothing to do for it: with a PR its status is `pr`, without one `active`, its `waiting` names the check/, "the page draws a to-do for each blocked item");
    assert.match(only, /Write `lookAgain` 30 minutes ahead, [^\n]*On the Claude app nothing wakes you at that time: add a row to `needs`, with `chat: true`/, "nothing else wakes the hub when somebody else repairs the base");
    assert.match(only, /set the worker's tone to `support`, so that its place is free for the repair, and count the places again/);
  });

  test(`${name}: the hub checks the claim itself, and the base is repaired before anything merges`, () => {
    const review = text(root, "references/review.md"), step = n => has(root).match(new RegExp(`^${n}\\. .*`, "m"))[0];
    assert.match(step(1), /It is the worker's word\. Open the run yourself[^\n]*each test the worker names fails there, in the same job\. For the item whose Scope is to repair such a test, a failure of it is always the item's own\./, "or the repair would wait for itself");
    assert.match(step(1), /A report that adds "repaired since", of a test that the base's newest run passes: nothing waits, go on with step 5 for this item\.$/, "a stacked pull request would be sent back and forth");
    assert.match(step(2), /The item that repairs the base never waits for it: add every other failure of the base to its Scope, with the same reply or `send` to its worker, and do no step 3 for it\.$/);
    assert.match(step(2), /^2\. \*\*What is the item's own goes back first\*\*: a test that does not fail on the base, and the findings of a review that said CHANGES\.[^\n]*Add one line to it, "<tests> fail on the base too: leave them"\./);
    assert.match(step(4), /one item repairs all that is red on the base, however many checks it is, because two would each stay red for what the other repairs\./);
    assert.match(step(4), /At `high` plan it before every other item, within the limits a new item has\. At every other level ask the developer, as a decision/);
    assert.match(step(5), /`send` each item that waited the rebase of protocol rule 9; one with a `pendingRebase` gets that command in its place, [^\n]*Clear its `waiting` and the row in `needs`; a later report whose checks all passed ends the wait as well\. One with a PR: [^\n]*its worker's tone stays `support`, [^\n]*One without: status and its worker's tone `active`, [^\n]*a round that passed still counts while the changed-lines hash equals `reviewedDiff`: write the new head as `reviewHead`, and start no new one\.$/);
    // The places where a hub meets such a report lead there.
    assert.match(review, /^- \*\*`failed` is filled\.\*\*[^\n]*When it says "red on the base too" behind a test, go by "A failure the base has too" first\. After a PASS, reply/m);
    assert.match(text(root, "references/merging.md"), /You merge nothing past a check that failed, required or not/, "the bar before a merge stays");
    assert.match(text(root, "references/merging.md"), /to fix by protocol rule 6d\. When it answers that the base fails there too, go by \[review\.md\]\(review\.md\), "A failure the base has too"\./);
    const rows = text(root, "SKILL.md").split("\n").filter(l => l.startsWith("| `worker_done` succeeded"));
    assert.match(rows[0], /^\| `worker_done` succeeded that says "red on the base too" or "waits for the base" \| \[references\/review\.md\]\(references\/review\.md\), "A failure the base has too" \(this row, not the next two\)\. \|$/);
    assert.equal(rows.length, 3);
  });
}

test("Stable has none of it until the feature is promoted", () => {
  for (const [file, words] of [["references/worker-spec.md", /RED CHECK|STANDS\./], ["references/review.md", /A failure the base has too/], ["references/merging.md", /the base fails there too/], ["SKILL.md", /red on the base too/]]) assert.equal(words.test(text("", file)), stableHas(FEATURE), file);
});

whileExperiment(FEATURE, "the experiment's patch changes those files alone, and the preview's guide says what it does", () => {
  const files = [...fs.readFileSync(path.join(ROOT, "tools/canary/base-check.patch"), "utf8").matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, ["SKILL.md", "references/merging.md", "references/review.md", "references/worker-spec.md"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`base-check` has a worker look at the base branch before it reacts to a check that failed\./m);
});
