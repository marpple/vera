// Keeps the files that run the repo itself in step with the rules AGENTS.md and CONTRIBUTING.md state:
// the issue forms, the pull request template, the main ruleset on record, and the three workflows.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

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
  assert.match(template, /\n### Canary sandbox run\nRan on: [^\n]+\n[^\n]+\n[^\n]+\nRun at release: <[^\n]+>\nA new experiment that is only seen [^\n]+\nRun at release: <why none of the five points applies, [^\n]+>\nA Canary release [^\n]+ under its own run[^\n]+\nStable ran: <#number, #number> on <[^\n]+>\nRan with: <[^\n]+>\n-->/);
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
    "**A red `main` can stand for several merges.**", "`gh run list --workflow ci --branch main --json conclusion,headSha,displayTitle`", "`git log --oneline <green>..<red>`"])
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

// The rule for a run of a real hub stands in two places (#735): AGENTS.md, "Check", says in one table when it runs and which
// line the pull request's part holds, and tests/AGENTS.md what each line must name.
const between = (text, from, to) => { const start = text.indexOf(from); return start < 0 ? "" : text.slice(start, text.indexOf(to, start + 1) < 0 ? undefined : text.indexOf(to, start + 1)); };
const checkSection = () => between(read("AGENTS.md"), "\n## Check\n", "\n## ");
const LINES = { "Ran on": "<full hash>", "Ran with": "#<number>, #<number>", "Run at release": "<reason>", "Each ran": "#<number>, #<number>",
  "Page tested": "#<number>, #<number>", "Stable ran": "#<number>, #<number> on <full hash>", "Experiments ran": "#<number>, #<number>", "Page test": "tests/<file>.test.cjs" };
const linesIn = (text) => [...text.matchAll(new RegExp(`\\b(${Object.keys(LINES).join("|")}):`, "g"))].map((m) => m[1]);

test("\"Check\" says in one table when a real hub runs and which line the part holds, with the five points under it", () => {
  const check = checkSection();
  const tables = check.match(/(?:^\|.*\n)+/gm) || [];
  assert.strictEqual(tables.length, 1, "\"Check\" holds one table");
  const [head, , ...rows] = tables[0].trim().split("\n").map((row) => row.split("|").slice(1, -1).map((cell) => cell.trim()));
  assert.deepStrictEqual(head, ["Kind of change", "When a real hub runs", "Line of the part"]);
  // In the order they are read: the first row that fits holds. Each with what its "when" has to say, and its lines.
  const kinds = [
    ["A release", ["Before the merge", "None is needed when it changes nothing but its version and every pull request since the last release of its channel ran before its merge or is a change the page decides alone"], ["Ran on", "Stable ran", "Each ran", "Page tested"]],
    ["A promotion from Canary", ["Before the merge", "None is needed when the preview already ran what it moves: it leaves the packaged preview byte for byte as it was, changes no file that is always risky, the tests of what it promotes run both copies (`copies` in `tests/channel.cjs`), and the `sandbox` check held every pull request that changed the promoted experiments for a run of the preview before its merge"], ["Ran on", "Ran with", "Experiments ran"]],
    ["One of the five points below, or a file the `sandbox` check lists as always risky", ["Before the merge"], ["Ran on", "Ran with"]],
    ["A new Canary experiment that is only seen (below)", ["May wait for the next Canary release"], ["Run at release"]],
    ["Any other new Canary experiment, and any other change to `tools/canary/profile.json`", ["Before the merge"], ["Ran on", "Ran with"]],
    ["A change the dashboard's script decides alone, with a test that draws the page on each side of it", ["Not at all, before the merge or at the release"], ["Page test"]],
    ["Any other change", ["At the next release of its channel"], ["Run at release"]],
  ];
  assert.deepStrictEqual(rows.map((row) => row[0]), kinds.map(([kind]) => kind), "the table has a row for each kind of change");
  kinds.forEach(([kind, when, lines], i) => {
    for (const needle of when) assert.ok(rows[i][1].includes(needle), `${kind}: the table does not say when: ${needle}`);
    assert.deepStrictEqual(linesIn(rows[i][2]), lines, `${kind}: the lines of the part`);
  });
  assert.match(rows[3][2], /^Always /, "an experiment that is only seen never waits in silence");
  for (const i of [5, 6]) assert.match(rows[i][2], /^None/, `${kinds[i][0]}: the body needs no part`);
  assert.ok(check.includes("The first row that fits holds"), "\"Check\" does not say which row holds when two fit");
  const under = check.slice(check.indexOf(tables[0]) + tables[0].length);
  assert.deepStrictEqual(under.match(/^ *\d+\. /gm).map((n) => n.trim()), ["1.", "2.", "3.", "4.", "5."], "the five points stand under the table");
});

test("what a line of the part must name stands once, in tests/AGENTS.md", () => {
  const agents = read("AGENTS.md");
  const outside = agents.split("\n").filter((line) => !line.startsWith("|"));
  for (const line of outside) assert.deepStrictEqual(linesIn(line), [], `AGENTS.md names a line of the part outside its table: ${line}`);
  for (const [name, form] of Object.entries(LINES)) assert.ok(!agents.includes(`${name}: ${form}`), `AGENTS.md says again what "${name}:" must name`);
  const guide = read("tests/AGENTS.md");
  const list = between(guide, "\n#### The lines of the part\n", "\n### ");
  assert.ok(between(guide, "\n### Trying a change in a real hub\n", "\n### ").includes(list) && list, "\"Trying a change in a real hub\" has no list of the lines");
  assert.deepStrictEqual([...list.matchAll(/^- \*\*`([^`]+)`\*\* /gm)].map((m) => m[1]).sort(), Object.entries(LINES).map(([name, form]) => `${name}: ${form}`).sort(), "the list has one point for each line");
  for (const [name, form] of Object.entries(LINES)) assert.strictEqual(guide.split(`${name}: ${form}`).length, 2, `tests/AGENTS.md states "${name}: ${form}" once`);
  const rest = guide.slice(guide.indexOf("\n## Manual Notes\n")).replace(list, "");
  assert.doesNotMatch(rest, new RegExp(`\`(${Object.keys(LINES).join("|")}):\`( line)? (names|says|holds)\\b`), "tests/AGENTS.md says outside the list what a line must name");
});

test("the template says what belongs in a body and what it leaves out", () => {
  const template = read(".github/PULL_REQUEST_TEMPLATE.md");
  const what = between(template, "\n## What\n", "\n## "), verification = between(template, "\n## Verification\n", "\n## ");
  assert.ok(what.includes("The change and the reason for it, with a table only when cases differ or when there are several fixes, a row for each."), "## What does not say what belongs there");
  assert.ok(verification.includes("The commands you ran and what they printed."), "## Verification does not say what belongs there");
  const [, out] = template.match(/<!-- Left out of the body: ([^>]+) -->/) || [];
  assert.ok(out, "the template does not say what a body leaves out");
  for (const needle of ["the story of the review rounds and what each found", "lists of mutations", "earlier versions of the change", "The review's record holds those."])
    assert.ok(out.includes(needle), `the template does not leave out: ${needle}`);
});

// When one pull request may hold several small fixes (#734). Three places state it, each on one line: the guide of an agent,
// the guide of a contributor, and the checklist that every pull request carries. A line that changes in one of them alone fails.
const SEVERAL = { "AGENTS.md": ["\n## Commits and pull requests\n", "- "], "CONTRIBUTING.md": ["\n## 4. Open the pull request\n", "- "],
  ".github/PULL_REQUEST_TEMPLATE.md": ["\n## Checklist\n", "- [ ] This pull request follows this rule: "] };
const severalRule = (rel) => {
  const [section, lead] = SEVERAL[rel], opens = `${lead}A pull request has one concern`;
  const lines = between(read(rel), section, "\n## ").split("\n").filter((line) => line.startsWith(opens));
  assert.strictEqual(lines.length, 1, `${rel}, "${section.trim()}", does not state once when a pull request may hold several small fixes`);
  return lines[0].slice(lead.length);
};

test("both guides and the template's checklist say in the same words when one pull request may hold several small fixes, and what stays alone", () => {
  const rules = Object.keys(SEVERAL).map((rel) => [rel, severalRule(rel)]);
  for (const [rel, rule] of rules) {
    for (const needle of ["it may hold several small fixes when all of these are true:",
      "they are of one area (the same script or the same part of a page)",
      "each is small and has its own issue, and the pull request closes each (`Closes #a`, `Closes #b`)",
      "small findings kept from reviews that passed may share one issue for their area",
      "`## What` has a row for each fix, and each fix has its own test",
      "A change stays alone in two cases, however small it is, a kept finding included:",
      "it changes one of the five points of `AGENTS.md`, \"Check\", so that its run and its revert stay its own",
      "it adds a behaviour, or is a release or a promotion"])
      assert.ok(rule.includes(needle), `${rel} does not say: ${needle}`);
    assert.strictEqual(rule, rules[0][1], `${rel} states the rule in other words than ${rules[0][0]}`);
  }
  // No other line of a guide asks for one concern without the fixes that may share a pull request.
  for (const rel of [...Object.keys(SEVERAL), "README.md", "SECURITY.md", ".github/AGENTS.md", "skills/AGENTS.md", "tests/AGENTS.md", "docs/maintaining-channels.md"])
    for (const line of read(rel).split("\n").filter((l) => /\bone concern\b/i.test(l))) assert.match(line, /several small fixes/, `${rel} asks for one concern and leaves the several small fixes out: ${line}`);
});

test("the guides say how a wrong fix is taken out of a pull request that held several", () => {
  for (const rel of Object.keys(SEVERAL))
    assert.ok(severalRule(rel).endsWith(" A fix that turns out wrong is taken out by a new pull request that removes that fix alone, not by a revert of the whole."), `${rel} does not say how a wrong fix is taken out again`);
});

test("the title, the commit and the body of a pull request with several fixes name each of them", () => {
  for (const rel of ["AGENTS.md", "CONTRIBUTING.md"])
    assert.ok(between(read(rel), SEVERAL[rel][0], "\n## ").includes("With several fixes, the title names the area and what the fixes have in common, and the body of the squash commit lists each fix."), `${rel} does not say what the title and the squash commit name`);
  assert.ok(read("AGENTS.md").includes("with a table when cases differ and a row for each fix when there are several"), "AGENTS.md does not ask for a row for each fix under ## What");
  assert.ok(between(read(".github/PULL_REQUEST_TEMPLATE.md"), "\n## Issue\n", "\n## ").includes("With several fixes, a line for each: Closes #12, then Closes #13."), "the template does not ask for a line for each issue");
});

test("the rule documents say when a change to the hub needs a sandbox run before the merge, and when the release runs it", () => {
  const agents = read("AGENTS.md");
  const check = checkSection();
  for (const needle of ["A pull request that changes a file under `skills/` or `hooks/` needs a run of a real hub in the sandbox repo", "In doubt, it runs before the merge.",
    "1. What counts as an approval or an answer, or how one reaches the hub or a worker.",
    "2. What the hub checks before, or does at, the opening or the merge of a pull request or a deploy step.",
    "3. How work is saved, moved or deleted (worktrees, branches, patches, `state.js`).",
    "4. What a worker or the hub may run without asking.",
    "5. How a hub goes on after a compaction, a resume, a handover or an upgrade, the hooks included.",
    "| At the next release of its channel, whose run covers it. That is the usual case | None, or `Run at release:` to say what that run has to reach |",
    "A change that a script decides alone, and whose tests run that script on each side of it", "unless one of the five points is what it decides", "The reviewer checks a pull request without a run against the five points",
    "every Canary file the pull request changes is, byte for byte, the root file it also changes", "or takes the same change as that root file: the same lines removed and added, in the same order", "The Stable part stands for those files.",
    "where the patch touches a line the pull request changes, or the preview's file changes in one more place, the Canary section stays",
    "A Canary release and a change to `tools/canary/profile.json` keep their own run, with two exceptions: a promotion that needs no run (above), and a new experiment that is only seen (the next two points).",
    "The run of a Canary release need not reach again what the Stable release's run reached of a pull request whose Canary files repeat the root files it also changed (the one case above): the part names both runs (the table), and every pull request since the last Canary release stands on one of its lines.",
    "report it under `### Canary sandbox run` with the same format and the same rule for when it runs", "A change to both runtimes needs both sections, including for releases; each is judged apart.",
    "the check cannot tell: the reviewer reads it, and such a change runs", "`### Sandbox run` part under `## Verification`",
    "A new Canary experiment that is only seen may wait for the next Canary release.", "The pull request then does nothing to the profile but add names, changes no file under `skills/` or `hooks/`, and changes nothing of the packaged preview but three files in `canary/skills/hub/`",
    "Such a pull request never waits in silence", "A change to what one of them shows, offers or sends runs before the merge.", "A change to those runs before the merge too.",
    "The `sandbox` check (`.github/workflows/sandbox.yml`) asks for a run of a release, a promotion, a new Canary experiment that is not only seen, and a change to the files its script lists as always risky; that list is a floor, not the whole rule.",
    "A passing `node --test` is not this step."])
    assert.ok(check.includes(needle), `AGENTS.md, "Check", does not say: ${needle}`);
  assert.ok(agents.includes("with `test` and `sandbox` green"), "AGENTS.md does not merge on the sandbox check");
  const contributing = read("CONTRIBUTING.md");
  assert.ok(contributing.includes("| 4. Pull request | Open it with the template filled | The `test` and `sandbox` checks pass |"));
  assert.ok(contributing.includes("The sandbox repo is private to the maintainers: without access, say so in that part, and a maintainer runs the hub and fills it in."));
  const guide = read("tests/AGENTS.md");
  const section = guide.slice(guide.indexOf("### Trying a change in a real hub"));
  for (const needle of ["When, and which line its body holds for it, the table in `AGENTS.md`, \"Check\", says.",
    "One hub may run several pull requests that are ready at the same time", "Do not hold a ready one back to gather more",
    "Start a run that is needed before the merge as soon as the review passed, if you asked for one", "Do not wait for CI", "CI may still be running",
    "rebase the branch or merge `main` into it only when GitHub reports a conflict", "what merges must be what its run saw",
    "**Rebase a stacked pull request once its parent merged**, also without a conflict", "git rebase --onto origin/main <last commit of the parent in this branch>",
    "Without access to the sandbox repo, a contributor says so in that part, and a maintainer runs the hub and fills it in.", "The check cannot see the run itself: what the part says is the evidence",
    "**A release.**", "names each pull request since the last release of that channel that had no run of its own", "What it could not reach it says plainly.", "A pull request that a page test showed is no such case either: the run has nothing to reach for it, and it has a line of its own.", "the release waits until a run reached what its line names", "the fix is a pull request of its own, and the release waits for it",
    "**Both channels from the same `main`.**", "Release Stable first", "its experiments, its command, its hook, its hub folder and the version its pages show",
    // What each line must name.
    "the pull requests since the last Canary release that the run of a Stable release stands for, and the commit that run names on its own `Ran on:` line", "never in place of it",
    "Every pull request since the last Canary release then stands once, on this line, on `Ran with:` when the preview's own run reached it, on `Each ran:` or on `Page tested:`; the check fails and names each one that stands nowhere.",
    "every Canary file it changed repeats the root file it also changed", "it changed neither the profile, a patch nor the packager", "also behind the marks of a list, a quote, bold or code", "it merged before that Stable release", "the check does not see whether a Stable hub ran there",
    "After a `Ran on:` line come the hub's steps and what it printed", "A part whose line stands in place of a run has no such steps to tell.", "A clean rebase keeps the changes of the two commits equal",
    "names the commit of this pull request that the copy under test held", "each pull request names its own commit", "Push that commit before you name it", "The check asks for a run of a release, a promotion, a new Canary experiment that is not only seen, and a change to a file on its always risky list: there, where the table asks for a run, it fails until the part names a commit whose changes under `skills/` and `hooks/` are the pull request's own.",
    "It passes any other change, also one to one of the five points, and its author and reviewer read it against them;", "so only a change made after the run needs a new run",
    "A release names its head, or a commit whose files in that channel are its head's except for the version", "A commit that differs in any other line is refused.",
    "laid onto that commit, the pull request's change alters nothing", "That the rest of the commit belongs to the pull requests named, the check takes from the line", "A defect goes to the pull request it belongs to before any of them merges", "A release has no such line: it names a run of its own files.",
    "For a new Canary experiment that is only seen the check fails until the part names a run or holds this line, which then says why none of the five points applies and what the release's run has to look at.", "Beside a `Ran on:` line the run decides.",
    "every pull request since the last release of that channel that ran before its merge", "names, in a release, the pull requests that a page test showed, apart from the ones that ran",
    "every pull request that changed the lines an experiment's patch adds or removes since the patch was added", "Its own rule holds a new experiment that is more than seen, and a change to a file that is always risky, for a run of the preview before the merge. It refuses the line for any other:", "so such a promotion runs, also where that pull request did name a run",
    "only when `templates/dashboard.html` is all the pull request changes of that channel, it adds no experiment, and the named test changed with it and draws the page with `tests/page.cjs`", "such a pull request writes no `Run at release:` line"])
    assert.ok(section.includes(needle), `tests/AGENTS.md, "Trying a change in a real hub", does not say: ${needle}`);
  // AGENTS.md is in none of these lists for a line: it names the lines in its table alone, and the tests above hold both.
  const [github, template, channels] = [".github/AGENTS.md", ".github/PULL_REQUEST_TEMPLATE.md", "docs/maintaining-channels.md"].map(read);
  for (const text of [check, contributing, section, github, template]) assert.ok(text.includes("### Canary sandbox run"), "missing the preview evidence heading");
  for (const text of [contributing, section, github, template]) assert.ok(text.includes("Run at release: <"), "missing the line that says what the release's run has to reach");
  for (const text of [check, contributing, github, template, channels]) {
    assert.match(text, /byte for byte, the root file|is the root file the pull request also changes/, "missing the case that needs no Canary part");
    assert.match(text, /takes the same change as (that root file|it)/, "missing the Canary file that takes its root file's change");
  }
  for (const text of [section, github, template, read("README.md"), read("canary/README.md")]) assert.match(text, /Each ran: <?#/, "missing the line of a release that needs no run of its own");
  for (const text of [contributing, section, github, template, channels]) assert.match(text, /Ran with: <?#/, "missing the line of a run that several pull requests share");
  for (const text of [contributing, section, github, template, channels, read("canary/README.md")]) assert.match(text, /Experiments ran: <?#/, "missing the line of a promotion that needs no run of its own");
  for (const text of [section, github, template, read("canary/README.md")]) assert.match(text, /Stable ran: <?#/, "missing the line of a Canary release that names the Stable run");
  assert.ok(channels.includes("A Canary release may leave to the Stable release's run the pull requests whose files both copies share"), "docs/maintaining-channels.md does not say what a Canary release's run may leave out");
  for (const text of [contributing, section, github, template]) assert.match(text, /Page test: <?`?tests\//, "missing the line of a change that the page's script decides alone");
  for (const text of [contributing, channels]) assert.ok(text.includes("tests/AGENTS.md#the-lines-of-the-part"), "a pointer does not lead to what a line must name");
  assert.ok(fs.existsSync(path.join(root, "tests/page.cjs")), "the helper the rule names is gone");
  for (const line of ["Page test: tests/<file>.test.cjs", "Each ran: #<number>, #<number>", "Run at release: <reason>", "Ran with: #<number>, #<number>", "Experiments ran: #<number>, #<number>", "Stable ran: #<number>, #<number> on <full 40-character hash>"]) assert.ok(read(".github/scripts/sandboxcheck.cjs").includes(line), `the check does not say how the line is written: ${line}`);
  assert.ok(read(".github/scripts/sandboxcheck.cjs").includes("Run at release: <reason>"), "the check does not say how the line is written");
  for (const rel of ["CONTRIBUTING.md", "docs/maintaining-channels.md"])
    assert.match(read(rel), /a release, a promotion,? (and|or) a change to one of the five points/i, `${rel} does not say what runs before the merge`);
  assert.strictEqual(read(".github/PULL_REQUEST_TEMPLATE.md").split("this is no release and no promotion and none of the five points in").length, 2, "the checklist of the template lets a release or a promotion wait for the release");
  for (const rel of ["README.md", "canary/README.md"])
    assert.ok(read(rel).includes("put off"), `${rel} does not say that a release runs what was put off`);
  for (const needle of ["and the `sandbox` job of `workflows/sandbox.yml`", "`workflows/sandbox.yml` runs on `pull_request`", "| `scripts/` |",
    "The check cannot see the run itself"])
    assert.ok(github.includes(needle), `.github/AGENTS.md does not say: ${needle}`);
});

// What GitHub folds in a diff (#732): the files the packager writes under canary/, by a build of its own, so that a new one
// is covered. The README beside them in a build is a copy of the one written by hand. Returns those files and every
// tracked one.
function foldable(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vera-attributes-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const build = path.join(tmp, "canary");
  execFileSync(process.execPath, [path.join(root, "tools/package-canary.cjs"), build], { stdio: "pipe" });
  const generated = fs.readdirSync(build, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(tmp, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")).filter((file) => file !== "canary/README.md");
  assert.ok(generated.includes("canary/skills/hub/SKILL.md") && generated.includes("canary/LICENSE"), "the build holds the preview");
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  assert.ok(tracked.includes("canary/README.md"), "the preview's README is tracked");
  return { generated, files: [...new Set([...tracked, ...generated])] };
}
// [file, attribute, value] as git itself reads them, without the attributes of this machine.
function attributes(files, ...which) {
  const out = execFileSync("git", ["-c", `core.attributesFile=${os.devNull}`, "check-attr", "--stdin", "-z", ...which],
    { cwd: root, encoding: "utf8", input: files.join("\0") + "\0", env: { ...process.env, GIT_ATTR_NOSYSTEM: "1" } }).split("\0").slice(0, -1);
  return Array.from({ length: out.length / 3 }, (_, i) => out.slice(i * 3, i * 3 + 3));
}

test("GitHub folds every file the packager writes, and no other", (t) => {
  const { generated, files } = foldable(t);
  const marked = attributes(files, "linguist-generated").filter(([, , value]) => !["unset", "unspecified"].includes(value)).map(([file]) => file);
  assert.deepStrictEqual(marked.sort(), generated.sort(), "git check-attr linguist-generated does not name the generated files alone");
});

// tools/canary/.gitattributes tells git which spaces of a patch are no mistake; it changes no byte either.
test("no file has an attribute that changes what git shows, merges or checks out", (t) => {
  const { generated, files } = foldable(t);
  const other = attributes(files, "-a").filter(([file, name]) => name !== "linguist-generated" && !(name === "whitespace" && !generated.includes(file)));
  assert.deepStrictEqual(other, [], "an attribute beside linguist-generated");
});

test("AGENTS.md says when a reviewer may skip the folded files, and to read them in every other case", () => {
  const section = between(read("AGENTS.md"), "\n## Issues, branches, and review\n", "\n## ");
  for (const needle of ["folded does not mean checked", "and the log of the `sandbox` check, for the head under review, holds a line that begins with `This pull request changes <n> file(s) of the packaged preview",
    "**In every other case, open the folded files and read them**, above all where a patch or the profile changed. With a changed patch the check can print the line all the same",
    // Where the check says nothing although files repeat, or the line does not reach a file.
    "for all the changed files of the preview together or not at all", "a `### Canary sandbox run` part in the body", "It never covers `canary/LICENSE`", "where the pull request changes the check itself"])
    assert.ok(section.includes(needle), `AGENTS.md, "Issues, branches, and review", does not say: ${needle}`);
  const review = between(read("CONTRIBUTING.md"), "\n## 5. Review\n", "\n## ");
  assert.match(review, /folded does not mean checked[^\n]*\(AGENTS\.md#issues-branches-and-review\)/, "CONTRIBUTING.md, \"Review\", does not lead to the rule");
  assert.ok(review.includes("except where the pull request changes neither `tools/canary/` nor `tools/package-canary.cjs` and the `sandbox` check says that they repeat the root files"), "CONTRIBUTING.md, \"Review\", leaves out a condition of the rule");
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

// In tests/ git-env.cjs gives each synchronous call its limit. Nothing loads that into a tool.
test("a tool's synchronous call that can wait for ever has a limit and SIGKILL (#1038)", () => {
  const open = (text) => [...text.matchAll(/\b(?:spawnSync|execFileSync|execSync)\(/g)].map((m) => {
    let end = m.index + m[0].length, deep = 1;
    for (; deep && end < text.length; end++) deep += "([{".includes(text[end]) ? 1 : ")]}".includes(text[end]) ? -1 : 0;
    return text.slice(m.index, end);
  }).filter((call) => (/\binput\b/.test(call) || !/^\w+\("(git|ps)"/.test(call) || !/[}\]]\s*\)$/.test(call) || /"(fetch|push)"/.test(text)) && !(/\btimeout: \w/.test(call) && /killSignal: "SIGKILL"/.test(call)));
  assert.deepStrictEqual(['spawnSync("git", ["apply", "-"], { input: diff })', 'execFileSync(bin, args, { cwd })', 'execFileSync("git", ["apply", "-"], handed)', 'execFileSync("git", ["log"])', 'spawnSync("git", args, { cwd })'].map((text) => open(text).length), [1, 1, 1, 0, 0], "it finds what hands over input, what starts any program, and options it cannot read");
  assert.deepStrictEqual(fs.readdirSync(path.join(root, "tools")).filter((f) => f.endsWith(".cjs")).flatMap((f) => open(read(`tools/${f}`)).map((call) => `tools/${f}: ${call}`)), []);
});
