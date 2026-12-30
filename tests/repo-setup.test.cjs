// Keeps the files that run the repo itself in step with the rules AGENTS.md and CONTRIBUTING.md state:
// the issue forms, the pull request template, the main ruleset on record, and the three workflows.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("the files AGENTS.md sends a contributor to exist", () => {
  const agents = read("AGENTS.md");
  for (const rel of ["CONTRIBUTING.md", "SECURITY.md", ".github/ISSUE_TEMPLATE/", ".github/PULL_REQUEST_TEMPLATE.md", ".github/rulesets/main.json", ".github/workflows/release.yml", ".github/workflows/sandbox.yml"]) {
    assert.ok(agents.includes("`" + rel + "`"), `AGENTS.md does not name ${rel}`);
    assert.ok(fs.existsSync(path.join(root, rel)), `${rel} does not exist`);
  }
});

test("issues start from a form, and a vulnerability is sent to a private report", () => {
  const config = read(".github/ISSUE_TEMPLATE/config.yml");
  assert.match(config, /^blank_issues_enabled: false$/m);
  assert.ok(config.includes("https://github.com/marpple/vera/security/advisories/new"));
  assert.ok(read("SECURITY.md").includes("https://github.com/marpple/vera/security/advisories/new"));
  for (const form of ["bug.yml", "feature.yml"]) {
    const text = read(`.github/ISSUE_TEMPLATE/${form}`);
    assert.match(text, /^name: \S/m, `${form} has no name`);
    assert.match(text, /^description: \S/m, `${form} has no description`);
    assert.match(text, /required: true/, `${form} requires nothing`);
  }
});

test("the pull request template asks for what AGENTS.md says a body holds", () => {
  const template = read(".github/PULL_REQUEST_TEMPLATE.md");
  assert.ok(template.includes("SECURITY.md#reviewing-a-public-contribution"));
  assert.match(read("SECURITY.md"), /^## Reviewing a public contribution$/m);
  for (const needle of ["## What", "## Issue", "## Verification", "## Checklist", "Closes #", "`node tools/test-changed.cjs`"]) {
    assert.ok(template.includes(needle), `the template lacks ${needle}`);
  }
  // The sandbox part sits in a comment, so a body left as the template is does not pass the sandbox check.
  assert.match(template, /<!-- A release, a promotion, and a change to one of the five points in AGENTS\.md, "Check", add this part[^]*?\n### Sandbox run\nRan on: [^\n]+\n[^\n]+\n[^\n]+\nRan with: <[^\n]+>\nAny other change to skills\/ or hooks\/ runs at the next release and needs no part, except for a new Canary experiment \(below\)\.[^\n]+\nRun at release: <[^\n]+>\n[^\n]+\nEach ran: <[^\n]+>\n[^\n]+\nExperiments ran: <[^\n]+>\n[^\n]+\nPage test: <[^\n]+>\n[^\n]+\nPage tested: <[^\n]+>\n-->/);
  assert.match(template, /\n### Canary sandbox run\nRan on: [^\n]+\n[^\n]+\n[^\n]+\nRun at release: <[^\n]+>\nA new experiment that is only seen [^\n]+\nRun at release: <why none of the five points applies, [^\n]+>\n-->/);
  assert.match(template, /unless every changed Canary file is, byte for byte, the root file this pull request also changes, or takes the same change as that root file/);
  assert.ok(template.includes("- [ ] Where this pull request changes `skills/` or `hooks/`, a real hub ran it in the sandbox repo and `### Sandbox run` names that commit, or this is no release and no promotion and none of the five points in `AGENTS.md`, \"Check\", applies, so its run waits for the release."),
    "the checklist does not ask for the sandbox run");
});

test("the main ruleset on record is the one AGENTS.md describes", () => {
  const ruleset = JSON.parse(read(".github/rulesets/main.json"));
  assert.strictEqual(ruleset.enforcement, "active");
  assert.deepStrictEqual(ruleset.bypass_actors, [], "nobody bypasses the main ruleset");
  const rule = (type) => ruleset.rules.find((r) => r.type === type);
  for (const type of ["deletion", "non_fast_forward", "required_linear_history"]) assert.ok(rule(type), `no ${type} rule`);
  const pr = rule("pull_request").parameters;
  assert.strictEqual(pr.required_approving_review_count, 0, "a pull request is required; an approval is not");
  assert.ok(read("AGENTS.md").includes("An approval is not required to merge"));
  assert.strictEqual(pr.required_review_thread_resolution, true);
  assert.deepStrictEqual(pr.allowed_merge_methods, ["squash"]);
  const checks = rule("required_status_checks").parameters;
  // A merge does not wait for the newest main: CI runs on main after it, and AGENTS.md says what a red main stops.
  assert.strictEqual(checks.strict_required_status_checks_policy, false);
  assert.ok(read("AGENTS.md").includes("The branch need not hold the newest `main`, except for a release: CI runs again on `main` after a merge, and a red `main` is fixed before the next merge and before any release."));
  assert.match(read(".github/workflows/ci.yml"), /^on:\n  pull_request:\n  push:\n    branches: \[main\]$/m, "ci.yml runs on main after a merge");
  const agents = read("AGENTS.md");
  const ci = read(".github/workflows/ci.yml");
  // The suite runs on macOS alone, in a matrix. The one job the ruleset names passes only when every job of the matrix did:
  // it runs whatever became of them, and reads their result.
  const [suite, gate] = ci.slice(ci.indexOf("\njobs:\n")).split("\n  test:\n");
  assert.match(suite, /^  suite:\n/m);
  assert.deepStrictEqual([...suite.matchAll(/runs-on: (.+)/g)].map((m) => m[1]), ["macos-latest"], "the suite runs on macOS and on no other system");
  assert.match(suite, /^        node: \["26"\]\n        half: \[1, 2\]\n    steps:$/m, "the suite is two jobs, both on Node 26");
  assert.ok(suite.includes("- run: node --test --test-timeout=600000 --test-shard=${{ matrix.half }}/2\n"), "each job of the suite runs its half of the files");
  // A run that hangs ends by itself (#428): a test after ten minutes, the job after 30. Not with --test-force-exit, which loses results.
  assert.doesNotMatch(ci, /^\s*- run:.*--test-force-exit/m);
  assert.match(suite, /^    timeout-minutes: 30$/m, "a job of the suite that does not end is ended");
  for (const line of ["    name: test", "    if: always()", "    needs: suite", '      - run: test "$SUITE" = success', "          SUITE: ${{ needs.suite.result }}"]) assert.ok(gate.split("\n").includes(line), `the test job has no line: ${line}`);
  assert.deepStrictEqual(checks.required_status_checks.map((c) => c.context), ["test", "sandbox"], "the required checks are test and sandbox");
  for (const name of ["test", "sandbox"]) assert.ok(agents.includes("`" + name + "`"), `AGENTS.md does not name ${name}`);
});

// GitHub lets one run of a group go on and one wait, and a new run takes the place of the one that waits (#724). The two
// expressions are read here for the events that start ci.yml: they are JavaScript too, but for a missing field, which is
// empty there and needs ?. here.
test("main keeps one running and the newest waiting run of ci, and a new push to a pull request ends the run before it", () => {
  const [, block] = read(".github/workflows/ci.yml").match(/^concurrency:\n((?:  .+\n)+)/m);
  const keys = Object.fromEntries([...block.matchAll(/^  ([\w-]+): (.+)$/gm)].map((m) => [m[1], m[2]]));
  assert.deepStrictEqual(Object.keys(keys), ["group", "cancel-in-progress"], "another key, such as queue: max, lets more than one run wait");
  const value = (key, github) => keys[key].replace(/\$\{\{ (.+?) \}\}/g, (_, expr) => new Function("github", `return ${expr.replace(/\.(?=\w)/g, "?.")}`)(github));
  const push = (sha) => ({ event_name: "push", ref: "refs/heads/main", sha, event: {} });
  const pull = (number, sha) => ({ event_name: "pull_request", ref: `refs/pull/${number}/merge`, sha, event: { pull_request: { number } } });
  assert.strictEqual(value("group", push("a1")), value("group", push("b2")), "all runs on main share one group");
  assert.strictEqual(value("cancel-in-progress", push("b2")), "false", "a later merge does not end a run on main that started");
  assert.strictEqual(value("group", pull(7, "a1")), value("group", pull(7, "b2")), "all runs of one pull request share one group");
  assert.strictEqual(value("cancel-in-progress", pull(7, "b2")), "true", "a new push to a pull request ends the run before it");
  assert.strictEqual(new Set([push("a1"), pull(7, "a1"), pull(8, "a1")].map((event) => value("group", event))).size, 3, "main and each pull request have a group of their own");
  const agents = read("AGENTS.md");
  for (const needle of ["**`main` has at most one running and one waiting run of `ci`.**", "A run that started goes on to its end", "A release needs a green run of the newest `main` on Node 26",
    "**A red `main` can stand for several merges.**", "`gh run list --workflow ci --branch main`", "`git log --oneline <green>..<red>`"])
    assert.ok(agents.includes(needle), `AGENTS.md does not say: ${needle}`);
  for (const rel of ["CONTRIBUTING.md", ".github/AGENTS.md"])
    assert.ok(read(rel).includes("of the runs that wait on `main` only the newest stays"), `${rel} does not say which run waits on main`);
});

test("workflow actions name a full commit and its release", () => {
  for (const file of fs.readdirSync(path.join(root, ".github/workflows")).filter((f) => /\.ya?ml$/.test(f))) {
    const workflow = read(`.github/workflows/${file}`);
    for (const line of workflow.split("\n")) {
      // Match step and job uses in the repo's block style. Local paths follow the checkout.
      if (!/^\s*(?:-\s+)?uses\s*:/.test(line)) continue;
      assert.match(line, /^\s*(?:-\s+)?uses:\s+(?:\.\/\S+|[^\s@]+@[0-9a-f]{40}\s+# v\d\S*)\s*$/,
        `${file} needs a full action commit and version comment: ${line}`);
    }
  }
});

// The sandbox check holds a change to the hub until a real hub ran it (#137). It runs on pull_request with a read-only
// token: GitHub blocks pull_request_target in public repositories unless an Actions policy allows it.
test("the sandbox check runs on every push and body edit, with read rights only, and reads the body from the event file", () => {
  const wf = read(".github/workflows/sandbox.yml");
  assert.match(wf, /^on:\n  pull_request:\n    types: \[opened, edited, synchronize, reopened\]$/m, "sandbox.yml runs on pull_request, and again when the body is edited");
  assert.doesNotMatch(wf, /pull_request_target:/, "GitHub blocks pull_request_target in a public repository without an Actions policy");
  assert.match(wf, /^permissions:\n  contents: read$/m);
  assert.match(wf, /^    name: sandbox$/m, "the job keeps the name the main ruleset requires");
  assert.match(wf, /^    timeout-minutes: 10$/m);
  // The checkout is GitHub's test merge; its first parent is the base branch's tip.
  assert.match(wf, /- run: BASE_SHA="\$\(git rev-parse HEAD\^1\)" node \.github\/scripts\/sandboxcheck\.cjs\n/);
  assert.match(wf, /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.doesNotMatch(wf, /github\.event\.pull_request\.(body|title|head\.ref)/, "the body, title, or branch name reaches the workflow's text; the script reads the body from the event file");
  assert.doesNotMatch(wf, /^\s+ref:/m, "sandbox.yml checks out something other than GitHub's test merge");
  assert.match(wf, /persist-credentials: false/);
  // One group per head, so a late event for an older head cannot cancel the run for the newest one.
  assert.match(wf, /^concurrency:\n  group: sandbox-\$\{\{ github\.event\.pull_request\.number \}\}-\$\{\{ github\.event\.pull_request\.head\.sha \}\}\n  cancel-in-progress: true$/m);
  // Another workflow with a job named sandbox would report a check of the same name, which the ruleset would take.
  for (const file of fs.readdirSync(path.join(root, ".github/workflows")).filter((f) => f !== "sandbox.yml"))
    assert.doesNotMatch(read(`.github/workflows/${file}`), /^\s+(name:\s*["']?sandbox["']?|["']?sandbox["']?\s*:)\s*(#.*)?$/m, `${file} names a job sandbox`);
});

test("the rule documents say when a change to the hub needs a sandbox run before the merge, and when the release runs it", () => {
  const agents = read("AGENTS.md");
  const check = agents.slice(agents.indexOf("\n## Check\n"), agents.indexOf("\n## ", agents.indexOf("\n## Check\n") + 1));
  for (const needle of ["A pull request that changes a file under `skills/` or `hooks/` needs a run of a real hub in the sandbox repo",
    "before it merges when it is a release, a promotion from Canary, or changes one of these five points. In doubt, it runs.",
    "1. What counts as an approval or an answer, or how one reaches the hub or a worker.",
    "2. What the hub checks before, or does at, the opening or the merge of a pull request or a deploy step.",
    "3. How work is saved, moved or deleted (worktrees, branches, patches, `state.js`).",
    "4. What a worker or the hub may run without asking.",
    "5. How a hub goes on after a compaction, a resume, a handover or an upgrade, the hooks included.",
    "Any other change runs at the next release of its channel. That is the usual case, and it needs nothing in the body, except for a new Canary experiment (below)",
    "A change that a script decides alone, and whose tests run that script on each side of it", "unless one of the five points is what it decides",
    "`Run at release: <reason>`", "The reviewer checks a pull request without a run against the five points", "names each pull request since the last release of its channel that had no run of its own",
    "A release whose every pull request since the last release of its channel ran before its merge needs no run of its own", "`Each ran: #<number>, #<number>`",
    "every Canary file the pull request changes is, byte for byte, the root file it also changes", "or takes the same change as that root file: the same lines removed and added, in the same order", "The Stable part stands for those files.",
    "where the patch touches a line the pull request changes, or the preview's file changes in one more place, the Canary section stays",
    "`Ran with: #<number>, #<number>`", "laid onto that commit, the pull request's change alters nothing", "That the rest of the commit belongs to the pull requests named, the check takes from the line.",
    "A defect the run finds is put to the pull request it belongs to before any of them merges", "A Canary release and a change to `tools/canary/profile.json` keep their own run, with two exceptions: a promotion that names the runs of its experiments (above), and the next two points.",
    "A promotion needs no run of its own when the preview already ran what it moves.",
    "A change that the dashboard's script decides alone, with a test that draws the page on each side of it, needs no run at all, before the merge or at the release",
    "Such a pull request writes no `Run at release:` line, and the release's part does not name it among those its run has to reach.",
    "`Page test: tests/<file>.test.cjs`", "`Page tested: #<number>, #<number>`", "a release whose pull requests all ran or are such changes needs no run of its own",
    "the reviewer reads it, and such a change runs", "It leaves the packaged preview as it was, changes no file that is always risky, and the tests of what it promotes run both copies (`copies` in `tests/channel.cjs`).",
    "`Experiments ran: #<number>, #<number>`", "passes only where its own rule held each of them for a run of the preview before its merge", "is promoted with a run",
    "A new Canary experiment that is only seen may wait for the next Canary release.", "Such a pull request never waits in silence", "A change to what one of them shows, offers or sends runs before the merge.", "A change to those runs before the merge too.",
    "A run before the merge starts as soon as the review passed, if you asked for one, without waiting for CI.", "a `### Sandbox run` part: a line `Ran on: <full hash>`", "The `sandbox` check (`.github/workflows/sandbox.yml`) asks for a run of a release, a promotion, a new Canary experiment that is not only seen, and a change to the files its script lists as always risky; that list is a floor, not the whole rule.",
    "There it fails until the part names a commit whose changes under `skills/` and `hooks/` are the pull request's own",
    "so a change pushed after the run needs a new run", "A passing `node --test` is not this step.",
    "Without access to the sandbox repo, a contributor says so in that part, and a maintainer runs the hub and fills it in."])
    assert.ok(check.includes(needle), `AGENTS.md, "Check", does not say: ${needle}`);
  assert.ok(agents.includes("with `test` and `sandbox` green"), "AGENTS.md does not merge on the sandbox check");
  const contributing = read("CONTRIBUTING.md");
  assert.ok(contributing.includes("| 4. Pull request | Open it with the template filled | The `test` and `sandbox` checks pass |"));
  assert.ok(contributing.includes("The sandbox repo is private to the maintainers: without access, say so in that part, and a maintainer runs the hub and fills it in."));
  const guide = read("tests/AGENTS.md");
  const section = guide.slice(guide.indexOf("### Trying a change in a real hub"));
  for (const needle of ["a pull request that changes a file under `skills/` or `hooks/` runs a real hub: before it merges when it is a release, a promotion or risky, else at the next release",
    "For a pull request that is no release and no promotion, when none of the five points applies, the run waits for the next release and the body needs no part. A new Canary experiment is the exception: one that is only seen holds the line below, and any other runs before the merge.",
    "the Stable part stands for them and no Canary section is needed", "`Each ran: #<number>, #<number>`",
    "Its first line is `Ran on: <full hash>`", "each pull request names its own commit", "`Ran with: #<number>, #<number>`", "or takes the same change as that root file", "Push that commit before you name it",
    "One hub may run several pull requests that are ready at the same time", "Do not hold a ready one back to gather more",
    "Start a run that is needed before the merge as soon as the review passed, if you asked for one", "Do not wait for CI", "CI may still be running",
    "rebase the branch or merge `main` into it only when GitHub reports a conflict", "what merges must be what its run saw",
    "**Rebase a stacked pull request once its parent merged**, also without a conflict", "git rebase --onto origin/main <last commit of the parent in this branch>",
    "**A release.**", "`Run at release: <reason>`", "What it could not reach it says plainly.", "the fix is a pull request of its own, and the release waits for it"])
    assert.ok(section.includes(needle), `tests/AGENTS.md, "Trying a change in a real hub", does not say: ${needle}`);
  for (const text of [check, contributing, section, read(".github/AGENTS.md"), read(".github/PULL_REQUEST_TEMPLATE.md")])
    assert.ok(text.includes("### Canary sandbox run") && text.includes("Run at release: <"), "missing the preview evidence heading or the line that says what the release's run has to reach");
  for (const text of [check, contributing, section, read(".github/AGENTS.md"), read(".github/PULL_REQUEST_TEMPLATE.md"), read("docs/maintaining-channels.md")])
    assert.match(text, /byte for byte, the root file|is the root file the pull request also changes/, "missing the case that needs no Canary part");
  for (const text of [check, section, read(".github/AGENTS.md"), read(".github/PULL_REQUEST_TEMPLATE.md"), read("README.md"), read("canary/README.md")])
    assert.match(text, /Each ran: <?#/, "missing the line of a release that needs no run of its own");
  for (const text of [check, contributing, section, read(".github/AGENTS.md"), read(".github/PULL_REQUEST_TEMPLATE.md"), read("docs/maintaining-channels.md")]) {
    assert.match(text, /takes the same change as (that root file|it)/, "missing the Canary file that takes its root file's change");
    assert.match(text, /Ran with: <?#/, "missing the line of a run that several pull requests share");
  }
  for (const text of [check, contributing, section, read(".github/AGENTS.md"), read(".github/PULL_REQUEST_TEMPLATE.md"), read("docs/maintaining-channels.md"), read("canary/README.md")])
    assert.match(text, /Experiments ran: <?#/, "missing the line of a promotion that needs no run of its own");
  for (const text of [check, contributing, section, read(".github/AGENTS.md"), read(".github/PULL_REQUEST_TEMPLATE.md")])
    assert.match(text, /Page test: <?`?tests\//, "missing the line of a change that the page's script decides alone");
  assert.ok(fs.existsSync(path.join(root, "tests/page.cjs")), "the helper the rule names is gone");
  for (const line of ["Page test: tests/<file>.test.cjs", "Each ran: #<number>, #<number>", "Run at release: <reason>", "Ran with: #<number>, #<number>", "Experiments ran: #<number>, #<number>"]) assert.ok(read(".github/scripts/sandboxcheck.cjs").includes(line), `the check does not say how the line is written: ${line}`);
  assert.ok(read(".github/scripts/sandboxcheck.cjs").includes("Run at release: <reason>"), "the check does not say how the line is written");
  for (const rel of ["CONTRIBUTING.md", "docs/maintaining-channels.md"])
    assert.match(read(rel), /a release, a promotion,? (and|or) a change to one of the five points/i, `${rel} does not say what runs before the merge`);
  assert.strictEqual(read(".github/PULL_REQUEST_TEMPLATE.md").split("this is no release and no promotion and none of the five points in").length, 2, "the checklist of the template lets a release or a promotion wait for the release");
  for (const rel of ["README.md", "canary/README.md"])
    assert.ok(read(rel).includes("put off"), `${rel} does not say that a release runs what was put off`);
  const github = read(".github/AGENTS.md");
  for (const needle of ["and the `sandbox` job of `workflows/sandbox.yml`", "`workflows/sandbox.yml` runs on `pull_request`", "| `scripts/` |",
    "The check cannot see the run itself"])
    assert.ok(github.includes(needle), `.github/AGENTS.md does not say: ${needle}`);
});

test("the files a contributor reads and fills are in English", () => {
  const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
  const files = ["AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", ".github/AGENTS.md", "skills/AGENTS.md", "tests/AGENTS.md", ".github/PULL_REQUEST_TEMPLATE.md", ".github/CODEOWNERS",
    ...fs.readdirSync(path.join(root, ".github/ISSUE_TEMPLATE")).map((n) => `.github/ISSUE_TEMPLATE/${n}`)];
  for (const rel of files) {
    const line = read(rel).split("\n").find((l) => HANGUL.test(l));
    assert.strictEqual(line, undefined, `Hangul in ${rel}: ${line}`);
  }
  assert.match(read("CONTRIBUTING.md"), /in English/, "CONTRIBUTING.md does not say which language to write in");
  const agents = read("AGENTS.md");
  const start = agents.indexOf("\n## Language\n");
  assert.ok(start >= 0, "AGENTS.md has no Language section");
  const section = agents.slice(start, agents.indexOf("\n## ", start + 1));
  for (const needle of ["English", "Every file in the repo", "Commit subjects", "pull request titles and bodies", "issues", "review comments", "release notes", "answer them in theirs"]) {
    assert.ok(section.includes(needle), `the Language section of AGENTS.md does not mention: ${needle}`);
  }
});

test("CI reads the repo only, and the release workflow runs when the version file changes", () => {
  assert.match(read(".github/workflows/ci.yml"), /^permissions:\n  contents: read$/m);
  const release = read(".github/workflows/release.yml");
  assert.match(release, /^permissions:\n  contents: write$/m);
  assert.ok(release.includes('paths: [".claude-plugin/plugin.json"]'));
  assert.ok(release.includes("gh release create"));
  assert.ok(release.includes("already exists"), "the release workflow skips a version that is already tagged");
});

test("public workflows use no private inputs and leave no checkout credentials", () => {
  for (const file of fs.readdirSync(path.join(root, ".github/workflows")).filter((f) => /\.ya?ml$/.test(f))) {
    const workflow = read(`.github/workflows/${file}`);
    assert.doesNotMatch(workflow, /\b(?:secrets|vars|id-token|self-hosted)\b|\bpull_request_target\s*:/i, file);
    assert.deepEqual(workflow.match(/^\s*permissions:.*$/gm)?.map(s => s.trim()), ["permissions:"], file);
    const grant = file === "release.yml" ? "write" : "read";
    assert.equal(workflow.match(/^permissions:\n((?:[ \t]+[^\n]+\n)+)/m)?.[1], `  contents: ${grant}\n`, file);
    // Require the current step layout so an unfamiliar spelling gets a review.
    const checkouts = workflow.split(/^      - /m).filter(step => /actions\/checkout@/i.test(step));
    assert.equal(checkouts.length, 1, file);
    assert.match(checkouts[0], /^uses: actions\/checkout@/, file);
    assert.match(checkouts[0], /^        with:\n(?:          [^\n]+\n)*?          persist-credentials: false$/m, file);
    assert.doesNotMatch(workflow, /^\s*runs-on:(?! (?:macos|ubuntu)-latest$)/m, file);
  }
});
