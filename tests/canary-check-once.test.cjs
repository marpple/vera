"use strict";
// check-once: a worker runs the full check once for each commit, started at that commit and beside the independent review. Until then it runs
// what its change concerns. The hub needs both results: a review that passed goes no further before the walkthrough's `verify` holds the result of
// the full check (`summary` when it passed, `failed` when not), and walkcheck refuses one that does not name this commit in `at`.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "check-once";
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
// Rule 5 of the protocol as a worker gets it.
const rule5 = root => (text(root, "references/worker-spec.md").match(/^5\. VERIFICATION IS REQUIRED\..*(?:\n   .*)*/m) || [""])[0];
const section = (body, title) => (body.split(`\n## ${title}\n`)[1] || "").split(/\n## /)[0];

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: before the commit a worker runs what its change concerns, and the full check once at the commit`, () => {
    const five = rule5(root), protocol = text(root, "references/worker-spec.md");
    assert.match(five, /on the final head, before every push\. All pass\./, "the check before a push stays");
    assert.match(five, /ONCE\. The full check, the commands of this rule that run the whole suite, runs once for each commit you ask a review for or push, and never on uncommitted work\./);
    assert.match(five, /before each commit, rule 14's included, run only what the change concerns/);
    assert.match(five, /When you cannot tell what a change reaches \([^)]+\), run more of them\./);
    assert.match(five, /Make the failure injections of rule 4 before that commit too: while the full check runs, change nothing in the worktree\./, "an injection under a running check would break it");
    assert.match(protocol, /^ {3}a\. When the checks your change concerns pass, commit locally, start the full check on that commit \(rule 5, ONCE\), and do NOT push yet\./m);
    assert.ok(five.indexOf("ONCE.") < five.indexOf("TURNS."), "what runs comes before how it takes its turn");
    // Very-low commits one unit at a time: none of its asks orders the full check, and the last commit starts it.
    const fourteen = protocol.slice(protocol.indexOf("\n14. REVIEW BEFORE EACH COMMIT."), protocol.indexOf("\n## Task part"));
    assert.doesNotMatch(fourteen, /rule 5's commands/);
    assert.match(fourteen, /When a unit is written and the checks it concerns pass in the worktree \(rule 5, ONCE\), leave all of it uncommitted/);
    assert.match(fourteen, /nothing is then left to commit: start the full check on the last commit and go on with the walkthrough\./);
  });

  test(`${name}: the worker asks for the review beside the full check, and writes down how it ended`, () => {
    const five = rule5(root), protocol = text(root, "references/worker-spec.md"), wait = "After the ask, wait for the end of the check first and for the reply then.";
    assert.match(five, /write the walkthrough and send the ask of rule 6b without waiting for its end, with `verify` empty until it has ended/);
    assert.ok(five.includes(wait), "a worker inside the wait for the reply would report the check late");
    assert.match(five, /Where your tool runs nothing in the background, send the ask first and run the check after it/);
    assert.match(five, /moved to the background still runs: wait for its end and start no second one\./);
    assert.match(five, /PASSED: load the walkthrough file again, write `verify` with `command`, `at` \(that commit\) and `summary`, whatever the item's kind, run walkcheck, send the `verified` status \(rule 7\), and wait for the reply\./);
    assert.match(five, /FAILED: run the tests that failed alone\. [^\n]*write `verify` with `command`, `at` and `failed` \(the lines that failed\) in place of `summary`, and send a status with no `--phase`, the subject "<item-id>: full check failed"/, "the file keeps the failure, so a hub that lost the message still finds it");
    assert.match(five, /Change nothing in the worktree before a reply to your ask that sends the work back\. Then fix the failure test-first together with what the reply asks, commit, empty `verify`, and ask again\./, "the reviewer reads this worktree");
    assert.match(five, /AFTER `APPROVED` you send no "ready for review" yourself \(rules 6d, 6f, 9, 11; rule 14's ask before each commit stays\)[^\n]*push once it has passed; when it fails, fix it, commit, and run it again\. Its result goes into the round of rule 6f, never into the approved one, except where rule 9 has you update that one in place\./, "no reply comes after the approval");
    assert.match(five, /At no time push a commit whose full check has not passed\./);
    // On the Claude app an ask ends the turn: the hub writes other words there, in place of a sentence that has to be in the rule.
    const app = (text(root, "references/claude-app.md").match(/^- Rule 5, ONCE: in place of "([^"]+)", write "([^"]+)"/m) || []);
    assert.equal(app[1], wait);
    assert.match(app[2], /the end of the check wakes you[^\n]*A reply that comes while the check still runs waits for its end, `PARKED` excepted/);
    assert.match(protocol, /walkcheck can name an untracked file that the check made: leave that file, ask all the same, and run walkcheck again once the check has ended\./);
    assert.match(protocol, /once the review and the full check have passed, the hub walks <the developer> through it/);
  });

  test(`${name}: the template has the worker write the result with its commit, for every kind of item`, () => {
    const walk = text(root, "references/walkthrough.md"), block = walk.split("```js")[1].split("```")[0];
    assert.match(block, /^ {2}verify: \{ command: "<exact commands>", at: "<the commit the full check ran on>", summary: "[^"]+" \}, \/\/ empty until the full check has ended \(rule 5, ONCE\)\. When it failed, failed: "<the lines that failed>" in place of summary$/m);
    assert.match(block, /Kind docs: purpose, files and verify only\./);
  });

  test(`${name}: a review that passed goes no further before the full check has passed at the same commit`, () => {
    const review = text(root, "references/review.md"), beside = section(review, "The full check beside the review"), pass = review.match(/^3\. \*\*PASS\*\*.*/m)[0];
    const state = head => (beside.match(new RegExp(`^- \\*\\*${head}.*`, "m")) || [""])[0];
    assert.match(pass, /^3\. \*\*PASS\*\*: first see that the full check has passed at this head too: "The full check beside the review"\. Then check that the head still equals `reviewHead`/);
    assert.match(beside, /a PASS alone opens nothing: no walkthrough for the developer, no `APPROVED`, at every level/);
    assert.match(state("`summary` is filled"), /The check has passed: run walkcheck again [^\n]*a round that passed still holds when the worker comes back at the same head, so start no new one\./);
    assert.match(state("`failed` is filled"), /While the review still runs, wait for its verdict, so that one reply carries both\. [^\n]*After a PASS, reply `REVIEW: the full check failed at <head>: [^\n]*with a held rebase as in step 4, and set the item `active`, phases 2 when no PR is open/);
    assert.match(state("Both are empty\\.\\*\\*"), /After a PASS, record the round \(step 2 below\) and set the item `review`[^\n]*The worker's `verified` or its "full check failed" wakes you: read on here\. After a resume or a compaction, an item in `review` whose last round in the walkthrough's `review` says PASS stands here/);
    assert.match(state("Both are empty, and the worker reported"), /That report is the result: go on\. When you cannot tell which commit it was about, reply `FIX-DOC: write verify for this head`/, "a worker that began under the old protocol reported before its ask");
    assert.match(review, /is a verdict that arrived, unless the walkthrough's `review` already says PASS for that round/, "a CHANGES whose findings were overruled stays a PASS after a resume");
    assert.match(text(root, "SKILL.md"), /^\| `status --phase` \|[^\n]*A `verified`, or a status "full check failed" \(it has no phase\), of an item whose review runs or has passed: review\.md, "The full check beside the review"\. \|$/m);
  });

  test(`${name}: no step opens the walkthrough or the pull request for the review alone`, () => {
    for (const [file, sentence] of [["SKILL.md", /the developer sees the walkthrough once the review and the full check have passed\./], ["references/walkthrough.md", /As soon as the review and the full check have passed \(/],
      ["references/walkthrough.md", /The developer sees the walkthrough only after the review and the full check have passed/], ["references/walkthrough.md", /While the worker's full check still runs \(`verify` is empty\), an untracked file may be the check's own: start the review/], ["references/dashboard.md", /set `walkthrough` the moment the review and the full check have passed/]]) assert.match(text(root, file), sentence);
    const levels = text(root, "SKILL.md").split("\n").filter(l => /^\| (Walkthrough|PR opening) \|/.test(l));
    assert.equal(levels.length, 2);
    for (const l of levels) assert.equal(l.match(/once the review and the full check pass/g).length, 2, l);
  });

  test(`${name}: the reviewer leaves the full check to the worker`, () => {
    const full = section(text(root, "references/reviewer.md"), "The full check");
    assert.match(full, /^\nLeave it to the worker, who runs it at this head, most often beside your review/);
    assert.match(full, /An empty `verify` in the walkthrough says only that it still runs: that is no finding\./);
    assert.match(full, /run that test again alone before you write a finding from it/, "two runs in one worktree can meet");
  });

  test(`${name}: walkcheck takes a walkthrough whose full check still runs, and refuses a result that does not name this commit`, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-once-")), origin = path.join(dir, "origin"), wt = path.join(dir, "wt"), file = path.join(dir, "N1-w1.js");
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
    const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
    const commit = (cwd, body, message) => { fs.writeFileSync(path.join(cwd, "app.js"), body); git(cwd, "add", "."); git(cwd, "commit", "-qm", message); return git(cwd, "rev-parse", "HEAD"); };
    fs.mkdirSync(origin), git(origin, "init", "-q", "-b", "main");
    const base = commit(origin, "const a = 1;\n", "base");
    git(dir, "clone", "-q", origin, wt);
    const head = commit(wt, "const a = 2;\n", "feature"), command = "npm test";
    const walkcheck = verify => {
      fs.writeFileSync(file, "window.HUB_WALK = " + JSON.stringify({ item: "N1", round: 1, title: "t", head: head.slice(0, 7), base: "main", kind: "behaviour", purpose: { spec: [{ id: "C1", title: "x", text: "x" }] },
        map: { layers: ["code"], nodes: [{ id: "app", label: "app", layer: "code", file: "app.js", state: "changed" }], links: [] }, flow: [{ title: "sets two", file: "app.js", line: 1, code: "const a = 2;" }],
        guide: [{ title: "t", text: "x", parts: [{ file: "app.js", from: 1, to: 1 }] }], files: [{ path: "app.js", added: 1, removed: 1 }], verify }) + ";\n");
      const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/templates/walkcheck.cjs"), file, wt, "origin/main"], { env, encoding: "utf8" });
      return { code: r.status, out: r.stdout + r.stderr };
    };
    const fine = { code: 0, out: "ok\n" };
    for (const running of [undefined, {}, { command, summary: "" }, { command, at: base }]) assert.deepEqual(walkcheck(running), fine, "the check still runs: " + JSON.stringify(running));
    for (const ended of [{ summary: "12 pass" }, { failed: "readme.test.js: no line for `notes x`" }]) {
      for (const at of [head, head.slice(0, 7)]) assert.deepEqual(walkcheck({ command, at, ...ended }), fine);
      for (const at of [undefined, base, base.slice(0, 7), "", 7, head.slice(0, 3)]) {
        const r = walkcheck({ command, at, ...ended });
        assert.equal(r.code, 1, JSON.stringify(at));
        assert.match(r.out, at === undefined ? /verify\.at is missing: the worktree's head is [0-9a-f]{7}\./ : /verify\.at .+ is another commit: the worktree's head is [0-9a-f]{7}\. Empty verify until the full check has ended at this commit/);
      }
    }
    const both = walkcheck({ command, at: head, summary: "12 pass", failed: "one" });
    assert.equal(both.code, 1);
    assert.match(both.out, /verify: it holds both summary and failed/);
  });
}

test("Stable has none of it until the feature is promoted", () => {
  const has = stableHas(FEATURE);
  assert.equal(/ONCE\./.test(rule5("")), has);
  assert.equal(/The full check beside the review/.test(text("", "references/review.md")), has);
  assert.equal(/verify\.at/.test(text("", "templates/walkcheck.cjs")), has);
});

whileExperiment(FEATURE, "the experiment's patch changes those files alone, and the preview's guide says what it does", () => {
  const files = [...fs.readFileSync(path.join(ROOT, "tools/canary/check-once.patch"), "utf8").matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, ["SKILL.md", "references/claude-app.md", "references/dashboard.md", "references/review.md", "references/reviewer.md", "references/walkthrough.md", "references/worker-spec.md", "templates/walkcheck.cjs"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`check-once` has a worker run the full check once for each commit, beside the independent review\./m);
});
