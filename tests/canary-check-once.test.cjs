"use strict";
// check-once: a worker runs the full check once for each commit, started at that commit and beside the independent review. Until then it runs
// what its change concerns. The hub needs both results: a review that passed goes no further before the walkthrough holds the result of the full
// check at the same commit (`verify.summary`, with the commit in `verify.at`), and walkcheck refuses the result of another commit.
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
// Rule 5 and rule 6a of the protocol as a worker gets them.
const rule5 = root => (text(root, "references/worker-spec.md").match(/^5\. VERIFICATION IS REQUIRED\..*(?:\n   .*)*/m) || [""])[0];
const rule6a = root => (text(root, "references/worker-spec.md").match(/^   a\. .*/m) || [""])[0];
const section = (body, title) => (body.split(`\n## ${title}\n`)[1] || "").split(/\n## /)[0];

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: before the commit a worker runs what its change concerns, and the full check once at the commit`, () => {
    const five = rule5(root);
    assert.match(five, /on the final head, before every push\. All pass\./, "the check before a push stays");
    assert.match(five, /ONCE\. The full check, the commands of this rule that run the whole suite, runs once for each commit you ask a review for or push, and never on uncommitted work\./);
    assert.match(five, /before each commit, rule 14's included, run only what the change concerns/);
    assert.match(five, /When you cannot tell what a change reaches \([^)]+\), run more of them\./);
    assert.match(five, /Make the failure injections of rule 4 before that commit too/, "an injection under a running check would break it");
    assert.match(five, /while the full check runs, change nothing in the worktree/);
    assert.match(rule6a(root), /^ {3}a\. When the checks your change concerns pass, commit locally, start the full check on that commit \(rule 5, ONCE\), and do NOT push yet\./);
    assert.ok(five.indexOf("ONCE.") < five.indexOf("TURNS."), "what runs comes before how it takes its turn");
  });

  test(`${name}: the worker asks for the review beside the full check, and says how it ended`, () => {
    const five = rule5(root);
    assert.match(five, /write the walkthrough and send the ask of rule 6b without waiting for its end, with `verify\.summary` empty until it has passed/);
    assert.match(five, /After the ask, wait for the end of the check first and for the reply then\./, "a worker inside the wait for the reply would report the check late");
    assert.match(five, /Where your tool runs nothing in the background, send the ask first and run the check after it/);
    assert.match(five, /still runs: wait for its end and start no second one/);
    assert.match(five, /PASSED: load the walkthrough file again, write `verify` with that commit in `at`, run walkcheck, send the `verified` status/);
    assert.match(five, /FAILED: run the tests that failed alone/);
    assert.match(five, /`--phase green --subject "<item-id>: full check failed"`/);
    assert.match(five, /Change nothing before the reply to your ask/, "the reviewer reads this worktree");
    assert.match(text(root, "references/claude-app.md"), /^- Rule 5, ONCE: [^\n]*the end of the check wakes you/m, "on the Claude app an ask ends the turn");
  });

  test(`${name}: a review that passed goes no further before the full check has passed at the same commit`, () => {
    const review = text(root, "references/review.md"), beside = section(review, "The full check beside the review"), pass = review.match(/^3\. \*\*PASS\*\*.*/m)[0];
    assert.match(pass, /^3\. \*\*PASS\*\*: first see that the full check has passed at this head too: "The full check beside the review"\. Then check that the head still equals `reviewHead`/);
    assert.match(beside, /a PASS alone opens nothing: no walkthrough for the developer, no `APPROVED`, at every level/);
    assert.match(beside, /`verify\.summary` is empty[^\n]*leave the item `review`/);
    assert.match(beside, /After a resume or a compaction/);
    assert.match(beside, /"full check failed"[^\n]*`REVIEW: /);
    assert.match(beside, /While the review still runs, wait for its verdict, so that one reply carries both/);
    assert.match(text(root, "SKILL.md"), /^\| `status --phase` \|[^\n]*A `verified` or a "full check failed" on an item in `review`: review\.md, "The full check beside the review"\./m);
  });

  test(`${name}: the reviewer leaves the full check to the worker`, () => {
    const full = section(text(root, "references/reviewer.md"), "The full check");
    assert.match(full, /^\nLeave it to the worker, who runs it at this head, most often beside your review/);
    assert.match(full, /An empty `verify\.summary` in the walkthrough says only that it still runs: that is no finding\./);
    assert.match(full, /run that test again alone before you write a finding from it/, "two runs in one worktree can meet");
  });

  test(`${name}: walkcheck takes a walkthrough whose full check still runs, and refuses the result of another commit`, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-once-")), origin = path.join(dir, "origin"), wt = path.join(dir, "wt"), file = path.join(dir, "N1-w1.js");
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
    const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
    const commit = (cwd, body, message) => { fs.writeFileSync(path.join(cwd, "app.js"), body); git(cwd, "add", "."); git(cwd, "commit", "-qm", message); return git(cwd, "rev-parse", "HEAD"); };
    fs.mkdirSync(origin), git(origin, "init", "-q", "-b", "main");
    const base = commit(origin, "const a = 1;\n", "base");
    git(dir, "clone", "-q", origin, wt);
    const head = commit(wt, "const a = 2;\n", "feature");
    const walkcheck = verify => {
      fs.writeFileSync(file, "window.HUB_WALK = " + JSON.stringify({ item: "N1", round: 1, title: "t", head: head.slice(0, 7), base: "main", kind: "behaviour", purpose: { spec: [{ id: "C1", title: "x", text: "x" }] },
        map: { layers: ["code"], nodes: [{ id: "app", label: "app", layer: "code", file: "app.js", state: "changed" }], links: [] }, flow: [{ title: "sets two", file: "app.js", line: 1, code: "const a = 2;" }],
        guide: [{ title: "t", text: "x", parts: [{ file: "app.js", from: 1, to: 1 }] }], files: [{ path: "app.js", added: 1, removed: 1 }], ...(verify && { verify }) }) + ";\n");
      const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/templates/walkcheck.cjs"), file, wt, "origin/main"], { env, encoding: "utf8" });
      return { code: r.status, out: r.stdout + r.stderr };
    };
    const fine = { code: 0, out: "ok\n" }, command = "npm test";
    assert.deepEqual(walkcheck(), fine);
    assert.deepEqual(walkcheck({ command, summary: "" }), fine, "the check still runs");
    assert.deepEqual(walkcheck({ command, summary: "12 pass", at: head }), fine);
    assert.deepEqual(walkcheck({ command, summary: "12 pass", at: head.slice(0, 7) }), fine);
    assert.deepEqual(walkcheck({ command, summary: "12 pass" }), fine, "a worker that began before the rule names no commit");
    for (const at of [base, base.slice(0, 7), "", 7, head.slice(0, 3)]) {
      const r = walkcheck({ command, summary: "12 pass", at });
      assert.equal(r.code, 1, JSON.stringify(at));
      assert.match(r.out, /verify\.at .* is not the worktree's head [0-9a-f]{7}: that result is of another commit\. Empty verify\.summary until the full check has passed at this one/);
    }
    assert.deepEqual(walkcheck({ command, summary: "", at: base }), fine, "no result, so none of another commit");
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
  assert.deepEqual(files, ["SKILL.md", "references/claude-app.md", "references/review.md", "references/reviewer.md", "references/walkthrough.md", "references/worker-spec.md", "templates/walkcheck.cjs"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`check-once` has a worker run the full check once for each commit, beside the independent review\./m);
});
