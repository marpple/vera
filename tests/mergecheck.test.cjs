"use strict";
// mergecheck.cjs is the merge preflight as one command. It prints `ok:` only for a ready item whose pushed head, taken from
// git, is the head GitHub shows and holds the lines the reviewer passed; anything else is `refused:` (exit 1) or
// `cannot check:` (exit 2). After `ok:` come its `note:` lines, and only in a run made for the merge, with nothing to do
// first, a `merge:` line. `gh` is a script first on PATH that logs each call, and origin is a local repo.
require("./git-env.cjs");
require("./real-git.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { ROLLUPS, SHOW, COLOURED, livePrs, movedTag } = require("./helpers.cjs");

const MERGECHECK = path.join(__dirname, "..", "skills", "hub", "scripts", "mergecheck.cjs");
const DIFFHASH = path.join(__dirname, "..", "skills", "hub", "templates", "diffhash.cjs");
const CHECKSWAIT = path.join(__dirname, "..", "skills", "hub", "scripts", "checkswait.cjs");
const CODEREVIEW = path.join(__dirname, "..", "skills", "hub", "scripts", "codereview.cjs");
// Ignore the machine's git config (signing, hooks, default branch) so the run is the same locally and on CI.
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
const REAL_GIT = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
// `gh` answers `pr view` from $GH_ANSWER, and `pr list` and `repo view` from the files beside it: `pr list --base <b>` from
// $GH_ANSWER.list.<b> when there is one.
const GH = `#!/bin/sh\n${SHOW}` + 'echo "$*" >> "$GH_LOG"\nf="$GH_ANSWER"\ncase "$1 $2" in "repo view") f="$GH_ANSWER.repo";; "pr list") f="$GH_ANSWER.list"\n' +
  '  while [ $# -gt 1 ]; do [ "$1" = --base ] && [ -f "$GH_ANSWER.list.$2" ] && f="$GH_ANSWER.list.$2"; shift; done;; esac\n' +
  '[ -f "$f" ] || { echo "HTTP 502" >&2; exit 1; }\nshow cat "$f"\n';
const PASS = { __typename: "CheckRun", name: "test (18)", status: "COMPLETED", conclusion: "SUCCESS" };

// An "origin" whose main has app.js; a clone whose pushed branch `feature` changes it; a hub folder whose state.js holds N1
// as ready on that branch with the hash of its lines; and a gh that answers for PR 41 at that head. The hub folder's own
// diffhash.cjs always prints the reviewed hash: a script that ran it would call changed lines reviewed.
// All of it is built once for the file, and each test gets a copy of its own, whose clone names the copy's origin.
let built;
test.after(() => built && fs.rmSync(built.root, { recursive: true, force: true }));
function setup(t) {
  built = built || build(lab(fs.mkdtempSync(path.join(os.tmpdir(), "mergecheck-built-"))));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mergecheck-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(built.root, root, { recursive: true, verbatimSymlinks: true });
  const config = path.join(root, "wt", ".git", "config"), text = fs.readFileSync(config, "utf8");
  assert.ok(text.includes(`url = ${built.origin}\n`), text);
  fs.writeFileSync(config, text.replace(built.origin, path.join(root, "origin")));
  return Object.assign(lab(root), { first: built.first, reviewed: built.reviewed });
}
// The paths of such a folder and what a test does with it.
function lab(root) {
  const h = { root, origin: path.join(root, "origin"), wt: path.join(root, "wt"), hub: path.join(root, "hub"), bin: path.join(root, "bin"),
    log: path.join(root, "gh.log"), answer: path.join(root, "gh.json") };
  h.commit = (dir, file, text) => { fs.writeFileSync(path.join(dir, file), text); git(dir, "add", "-A"); git(dir, "commit", "-qm", file); return git(dir, "rev-parse", "HEAD"); };
  // GitHub's answer is written from this clone's origin/feature: a push from it moves both, a push from another clone neither.
  h.gh = (over = {}) => fs.writeFileSync(h.answer, JSON.stringify({ state: "OPEN", baseRefName: "main", headRefName: "feature",
    headRefOid: git(h.wt, "rev-parse", "origin/feature"), mergeStateStatus: "CLEAN", reviewDecision: "", statusCheckRollup: [PASS], ...over }));
  h.list = (prs = [], base) => fs.writeFileSync(`${h.answer}.list${base ? `.${base}` : ""}`, JSON.stringify(prs));
  h.repo = (over = {}) => fs.writeFileSync(`${h.answer}.repo`, JSON.stringify({ nameWithOwner: "acme/app", url: "https://github.com/acme/app", squashMergeAllowed: true,
    mergeCommitAllowed: true, rebaseMergeAllowed: false, ...over }));
  h.push = dir => { git(dir, "push", "-qf", "origin", "feature"); h.gh(); };
  h.hash = () => execFileSync(process.execPath, [DIFFHASH, h.wt, "origin/main", "origin/feature"], { env, encoding: "utf8" }).trim();
  // `head` is a commit that was never the branch's: the script must not read it.
  h.state = (item = {}, top = {}, more = []) => fs.writeFileSync(path.join(h.hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, hashForm: 2, repo: "acme/app", autonomy: "low", ...top,
    lanes: [{ items: [{ id: "N0", status: "merged", branch: "feature-0", pr: 40 }, { id: "N1", status: "ready", base: "main", branch: "feature", pr: 41, head: "0000000",
      reviewedDiff: h.reviewed, mergeApproved: h.reviewed, walkDiff: h.reviewed, walkthrough: "N1-w1", walkApproved: "N1-w1", ...item }, ...more] }] })};\n`);
  h.env = {};
  // Each run is bounded: a script that never ends fails its own test, not the suite.
  h.run = (...args) => {
    const r = spawnSync(process.execPath, [MERGECHECK, ...(args.length ? args : [h.hub, "N1", h.wt])],
      { env: { ...env, PATH: h.bin + path.delimiter + process.env.PATH, GH_LOG: h.log, GH_ANSWER: h.answer, ...h.env }, encoding: "utf8", timeout: 30000 });
    return { code: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.split("\n").filter(Boolean) };
  };
  h.merge = (...flags) => h.run(h.hub, "N1", h.wt, "--for-merge", ...flags);
  h.S = () => git(h.wt, "rev-parse", "origin/feature");
  h.calls = () => fs.existsSync(h.log) ? fs.readFileSync(h.log, "utf8").split("\n").filter(Boolean) : [];
  h.fake = (name, body) => fs.writeFileSync(path.join(h.bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  // A git older than 2.38 has no merge-tree --write-tree: from here on this one answers every other command.
  h.oldGit = () => h.fake("git", `case " $* " in *" merge-tree "*) echo "usage: git merge-tree <base-tree> <branch1> <branch2>" >&2; exit 129;; esac\nexec "${REAL_GIT}" "$@"`);
  // The developer's approval as codereview.cjs records it: here the branch's commits accepted as they are.
  h.accept = () => execFileSync(process.execPath, [CODEREVIEW, "accept", h.hub, "N1", h.wt, "origin/main"], { env, encoding: "utf8" });
  return h;
}
function build(h) {
  for (const d of [h.origin, h.hub, h.bin]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(h.bin, "gh"), GH, { mode: 0o755 });
  h.list();
  h.repo();
  git(h.origin, "init", "-q", "-b", "main");
  h.commit(h.origin, "app.js", "const a = 1;\nmodule.exports = a;\n");
  git(h.root, "clone", "-q", h.origin, h.wt);
  git(h.wt, "checkout", "-qb", "feature");
  h.first = h.commit(h.wt, "app.js", "const a = 2;\nmodule.exports = a;\n");
  h.push(h.wt);
  h.reviewed = h.hash();
  fs.writeFileSync(path.join(h.hub, "diffhash.cjs"), `console.log("${h.reviewed}");\n`);
  h.state();
  return h;
}

const ok = r => { assert.strictEqual(r.code, 0, r.out + r.err); assert.match(r.out, /^ok: N1 \(#41\) at [0-9a-f]{40}: .+\n$/); return r; };
// Exit 1, every line a refusal, and one line for each reason asked for.
const refused = (r, ...reasons) => {
  assert.strictEqual(r.code, 1, r.out + r.err);
  assert.ok(r.lines.every(l => l.startsWith("refused: ")), r.out);
  for (const re of reasons) assert.strictEqual(r.lines.filter(l => re.test(l)).length, 1, `${re} in: ${r.out}`);
  return r;
};
// Exit 0, the ok line, and after it exactly these lines.
const okWith = (r, ...rest) => {
  assert.strictEqual(r.code, 0, r.out + r.err);
  assert.match(r.lines[0], /^ok: N1 \(#41\) at [0-9a-f]{40}: /);
  assert.deepStrictEqual(r.lines.slice(1), rest);
  return r;
};
const cannot = (r, re) => { assert.strictEqual(r.code, 2, r.out + r.err); assert.match(r.out, /^cannot check: .+\n$/); assert.match(r.out, re); };

test("a ready item whose pushed head holds the reviewed lines gets ok with that head and no command", t => {
  const h = setup(t), S = git(h.wt, "rev-parse", "origin/feature"), r = h.run();
  assert.deepStrictEqual([r.out, r.code], [`ok: N1 (#41) at ${S}: the changed lines hash to ${h.reviewed}, the hash the reviewer passed\n`, 0], r.err);
  assert.deepStrictEqual(h.calls(), ["pr view 41 --repo acme/app --json state,baseRefName,headRefName,headRefOid,mergeStateStatus,reviewDecision,statusCheckRollup",
    "pr list --repo acme/app --base feature --state open --json number,headRefName"]);
});

test("S comes from git: a head on GitHub that is not origin/<branch> refuses", t => {
  const h = setup(t), other = path.join(h.root, "other");
  // Another clone pushes a commit: this clone's origin/feature, GitHub's answer, and the item's head all still name the reviewed one.
  git(h.root, "clone", "-q", "-b", "feature", h.origin, other);
  const pushed = h.commit(other, "app.js", "const a = 3;\nmodule.exports = a;\n");
  h.push(other);
  h.state({ head: h.first });
  refused(h.run(), new RegExp(`GitHub's head of #41 is ${h.first}, and origin/feature is ${pushed}`));
});

test("lines changed after the review refuse with both hashes, and a clean rebase onto a moved main does not", t => {
  const h = setup(t);
  h.commit(h.origin, "other.js", "exports.o = 1;\n"); // main moves
  git(h.wt, "pull", "-q", "--rebase", "origin", "main");
  h.push(h.wt);
  assert.notStrictEqual(git(h.wt, "rev-parse", "origin/feature"), h.first, "the rebase made a new head");
  ok(h.run());
  h.commit(h.wt, "app.js", "const a = 3;\nmodule.exports = a;\n");
  h.push(h.wt);
  const now = h.hash();
  h.state({ walkDiff: now }); // the hash to compare is reviewedDiff, whatever walkDiff holds
  refused(h.run(), new RegExp(`hash to ${now}, and the reviewer passed ${h.reviewed}`));
  h.oldGit(); // the refusal ends the run before merge-tree: a git without it does not turn the answer into cannot check
  assert.strictEqual(refused(h.run(), new RegExp(`hash to ${now}`)).lines.length, 1);
});

test("an item that is not ready, has reviewPending or walkPending, has no walkApproved, or is stacked refuses before git or gh is asked", t => {
  const h = setup(t), noRepo = path.join(h.root, "no-repo"); // git cannot answer there: a refusal shows it was not asked
  for (const [item, top, re] of [
    [{ status: "pr" }, {}, /N1 is pr, not ready/], [{ reviewPending: true }, {}, /reviewPending/], [{ walkPending: true }, {}, /walkPending/],
    [{ walkApproved: undefined }, {}, /no walkApproved/], [{ base: "feature-0" }, {}, /stacked on N0: its base is feature-0, not main/],
    [{ base: "develop" }, {}, /its base is develop, not main/], [{}, { baseBranch: "develop" }, /its base is main, not develop/], [{ base: "develop" }, { baseBranch: ["develop"] }, /its base is develop, not main/],
    [{ reviewedDiff: "0f1e2d3" }, {}, /reviewedDiff/], [{ pr: undefined }, {}, /no pr number/], [{ branch: "" }, {}, /no branch/],
    [{}, { hashForm: undefined }, /the hashes are in the old form: resume first/],
  ]) {
    h.state(item, top);
    const r = refused(h.run(h.hub, "N1", noRepo), re);
    assert.strictEqual(r.lines.length, 1, r.out);
    assert.strictEqual(/stacked/.test(r.out), item.base === "feature-0", `only a base that an item owns is called stacked: ${r.out}`);
  }
  h.state({ status: "walk", walkPending: true, walkApproved: undefined });
  assert.strictEqual(refused(h.run(h.hub, "N1", noRepo), /not ready/, /walkPending/, /walkApproved/).lines.length, 3, "one line per reason");
  assert.deepStrictEqual(h.calls(), [], "gh was never asked");
});

test("a conflict with the base names the files", t => {
  const h = setup(t);
  h.commit(h.origin, "app.js", "const a = 9;\nmodule.exports = a;\n");
  h.commit(h.origin, "read me.md", "main\n");
  refused(h.run(), /conflicts with origin\/main in: app\.js$/);
});

// `git merge-tree` reads these: without renames, a file that the pull request moved and main changed is a conflict,
// merge.directoryRenames says whether a file that main adds to a folder the pull request moved is one, and with a union merge, as the
// default or by an attributes file of the user, no line is. A driver of the user that is named text replaces git's own where
// merge.default asks for text by name.
test("git's merge settings change no answer, for a clean pull request and for conflicting ones", t => {
  const long = (name, n) => Array.from({ length: 30 }, (_, i) => `${name} ${i}${i === n ? " changed" : ""}\n`).join("");
  const settings = [["diff.renames", "false"], ["merge.renames", "false"], ["merge.directoryRenames", "false"], ["merge.directoryRenames", "true"],
    ["merge.directoryRenames", "conflict"], ["diff.renameLimit", "1"], ["merge.renameLimit", "1"], ["merge.default", "union"], ["merge.text.driver", "true"], ["core.attributesFile", "union"]], wrong = [];
  for (const [main, re] of [[{ "lib/one.txt": long("one", 3), "lib/two.txt": long("two", 3) }, /^ok: /], [{ "lib/three.txt": "three\n" }, /^refused: [0-9a-f]{40} conflicts with origin\/main in: docs\/three\.txt$/m],
    [{ "lib/one.txt": long("one", 15).replace("changed", "changed too") }, /^refused: [0-9a-f]{40} conflicts with origin\/main in: docs\/one\.md$/m]]) {
    const h = setup(t), union = path.join(h.root, "attributes");
    fs.writeFileSync(union, "* merge=union\n");
    for (const d of [path.join(h.origin, "lib"), path.join(h.wt, "docs")]) fs.mkdirSync(d);
    for (const name of ["one", "two"]) h.commit(h.origin, `lib/${name}.txt`, long(name));
    git(h.wt, "pull", "-q", "--rebase", "origin", "main");
    for (const name of ["one", "two"]) { git(h.wt, "mv", `lib/${name}.txt`, `docs/${name}.md`); h.commit(h.wt, `docs/${name}.md`, long(name, 15)); }
    h.push(h.wt);
    h.reviewed = h.hash();
    h.state();
    for (const [file, text] of Object.entries(main)) h.commit(h.origin, file, text);
    const plain = h.run().out;
    assert.match(plain, re);
    for (const [key, value] of settings) {
      git(h.wt, "config", key, key === "core.attributesFile" ? union : value); // the repo's own config, which wins over the user's
      const { out } = h.run();
      if (out !== plain) wrong.push(`${key}=${value}: ${out.trim()}, not ${plain.trim()}`);
      git(h.wt, "config", "--unset", key);
    }
  }
  assert.deepStrictEqual(wrong, []);
});

test("a failed, cancelled, or running check refuses, and a pull request with no check does not", t => {
  const h = setup(t), run = { __typename: "CheckRun", name: "test (26)", status: "COMPLETED" };
  for (const [check, re] of [[{ ...run, conclusion: "FAILURE" }, /failed or was cancelled: test \(26\) \(FAILURE\)$/], [{ ...run, conclusion: "CANCELLED" }, /failed or was cancelled: test \(26\) \(CANCELLED\)$/],
    [{ ...run, status: "IN_PROGRESS", conclusion: "" }, /still runs: test \(26\) IN_PROGRESS$/], [{ __typename: "StatusContext", context: "deploy", state: "PENDING" }, /still runs: deploy PENDING$/]]) {
    h.gh({ statusCheckRollup: [PASS, check] });
    refused(h.run(), re);
  }
  // A name that holds a line break, a line separator, or an escape, each with an answer of its own, stays inside the one refusal.
  h.gh({ statusCheckRollup: [{ ...run, name: `lint\r\nok: N1 (#41) at ${h.first}: x\u2028ok: y\u001b[2Kok: z`, conclusion: "FAILURE" }] });
  assert.deepStrictEqual(refused(h.run()).lines, [`refused: a check of #41 failed or was cancelled: lint ok: N1 (#41) at ${h.first}: x ok: y [2Kok: z (FAILURE)`]);
  h.gh({ statusCheckRollup: [] });
  okWith(h.run(), `note: no check has reported on #41 at ${h.S()}: pass --no-ci only when no CI runs there (no-ci.md, "Which case it is")`);
});

// Three scripts read the rollup, and sync.cjs, copied into the hub folder, cannot share code with the other two. Every case is
// asked in both orders: GitHub's order says nothing about which run is newer.
test("every entry of a check counts but those of a run that a newer one replaced, and mergecheck.cjs, checkswait.cjs, and both channels' sync.cjs agree on it", async t => {
  const h = setup(t), cases = Object.entries(ROLLUPS).flatMap(([name, c]) => [{ ...c, name }, { ...c, name: `${name} (reversed)`, rollup: [...c.rollup].reverse() }]);
  const want = c => ({ pass: c.pass || [], fail: c.fail || [], open: c.open || [] }), wrong = [];
  const same = (who, c, got, exp) => { if (JSON.stringify(got) !== JSON.stringify(exp)) wrong.push(`${who}, ${c.name}: ${JSON.stringify(got)}, not ${JSON.stringify(exp)}`); };
  for (const channel of ["", "canary"]) {
    const prs = livePrs(path.join(__dirname, "..", channel, "skills", "hub", "templates", "sync.cjs"), cases.map(c => c.rollup));
    cases.forEach((c, i) => {
      const { pass, fail, open } = want(c), { ci, ...n } = prs[i];
      same(`${channel || "stable"} sync.cjs`, c, [ci, n.pass, n.fail, n.pending], [fail.length ? "fail" : open.length ? "pending" : "pass", pass.length, fail.length, open.length]);
    });
  }
  const CONCLUSION = / \([A-Z_]+( in [^,()]+: a newer run only skipped it)?\)$/;
  const names = (out, re) => ((out.match(re) || [])[1] || "").split(", ").filter(Boolean).sort();
  await Promise.all(cases.map(async (c, i) => { // side by side: this script asks gh alone, and each has an answer of its own
    const { fail, open } = want(c), file = path.join(h.root, `rollup-${i}.json`);
    fs.writeFileSync(file, JSON.stringify({ headRefOid: h.first, mergeStateStatus: "CLEAN", statusCheckRollup: c.rollup }));
    // An open check is waited for: one question, and its timeout is over.
    const [code, out] = await new Promise(done => execFile(process.execPath, [CHECKSWAIT, h.wt, "41", "--timeout-ms", open.length ? "1" : "20000"], { timeout: 30000,
      env: { ...env, PATH: h.bin + path.delimiter + process.env.PATH, GH_LOG: h.log, GH_ANSWER: file, VERA_CHECKSWAIT_INTERVAL_MS: "5" } }, (e, stdout) => done([e ? e.code : 0, stdout])));
    const failed = names(out, /^failed: (.*); at /).map(n => n.replace(CONCLUSION, "")), waits = names(out, /not concluded: (.*)/).map(n => n.replace(/ [A-Z_]+$/, ""));
    same("checkswait.cjs", c, [code, failed, waits], [open.length ? 3 : fail.length ? 1 : 0, open.length ? [] : fail, open]);
  }));
  for (const c of cases) {
    const { fail, open } = want(c), code = fail.length || open.length ? 1 : 0;
    h.gh({ statusCheckRollup: c.rollup });
    const m = h.run();
    same("mergecheck.cjs", c, [m.code, /^ok: /.test(m.out), names(m.out, /failed or was cancelled: (.*)/).map(n => n.replace(CONCLUSION, "")), names(m.out, /still runs: (.*)/).map(n => n.replace(/ [A-Z_]+$/, ""))], [code, !code, fail, open]);
  }
  assert.deepStrictEqual(wrong, []);
});

// `gh pr checks` keeps the newest run of a check alone: without the number the hub would run the skipped one again, for good.
test("a check that a newer run only skipped is named with the run that counts, by mergecheck.cjs and checkswait.cjs", t => {
  const h = setup(t), past = "a newer run only skipped it";
  const job = (run, conclusion, at) => ({ ...PASS, conclusion, startedAt: `2026-12-01T00:0${at}:00Z`, ...(run ? { detailsUrl: `https://github.com/acme/app/actions/runs/${run}/job/7` } : {}) });
  for (const [rollup, said] of [[[job(111, "CANCELLED", 1), job(222, "SKIPPED", 2)], `CANCELLED in run 111: ${past}`],
    [[job(333, "SKIPPED", 3), job(111, "FAILURE", 1), job(222, "SKIPPED", 2)], `FAILURE in run 111: ${past}`],
    [[job(0, "FAILURE", 1), job(0, "SKIPPED", 2)], `FAILURE in an older run: ${past}`],
    [[job(111, "SKIPPED", 1), job(222, "CANCELLED", 2)], "CANCELLED"], // the newest one: the link of gh pr checks is right
    [[job(111, "FAILURE", 3), job(222, "SKIPPED", 2)], "FAILURE"]]) { // the older run once it was run again
    h.gh({ statusCheckRollup: rollup });
    assert.deepStrictEqual(refused(h.run()).lines, [`refused: a check of #41 failed or was cancelled: test (18) (${said})`]);
    const r = spawnSync(process.execPath, [CHECKSWAIT, h.wt, "41"], { encoding: "utf8", env: { ...env, PATH: h.bin + path.delimiter + process.env.PATH, GH_LOG: h.log, GH_ANSWER: h.answer } });
    assert.deepStrictEqual([r.status, r.stdout], [1, `failed: test (18) (${said}); at ${h.first}, CLEAN\n`]);
  }
});

test("a base or branch on GitHub that differs from state.js refuses, and so does a merged or closed PR", t => {
  const h = setup(t);
  for (const [over, re] of [[{ baseRefName: "develop" }, /base of #41 on GitHub is develop, and state\.js says main/],
    [{ headRefName: "other" }, /branch of #41 on GitHub is other, and state\.js says feature/],
    [{ state: "MERGED" }, /#41 is MERGED on GitHub, not open/], [{ state: "CLOSED" }, /#41 is CLOSED on GitHub, not open/]]) {
    h.gh(over);
    refused(h.run(), re);
  }
  // Merged for real: main holds the branch's head, so there is no changed line left to hash. The answer is still the refusal.
  git(h.origin, "merge", "-q", "--ff-only", "feature");
  h.gh({ state: "MERGED" });
  assert.deepStrictEqual(refused(h.run()).lines, ["refused: #41 is MERGED on GitHub, not open"]);
  git(h.origin, "branch", "-q", "-D", "feature"); // as GitHub does after a merge: the fetch does not stop at a branch that is gone
  assert.deepStrictEqual(refused(h.run()).lines, ["refused: #41 is MERGED on GitHub, not open"]);
});

// A clone that fetches one branch: neither `git fetch origin` nor `git fetch origin <branch>` makes origin/<branch> of another one.
// And one that leaves a branch out: `git fetch origin` never moves that one's origin/<branch>.
test("a clone that does not fetch every branch gets the item's branch and its base too, and reads both anew in each run", t => {
  const h = setup(t), clones = [["--single-branch"], ["--single-branch", "-b", "feature"], ["--depth", "1"]].map((how, i) => {
    const dir = path.join(h.root, `narrow-${i}`);
    git(h.root, "clone", "-q", ...how, `file://${h.origin}`, dir);
    return [how.join(" "), () => h.run(h.hub, "N1", dir)];
  });
  const less = path.join(h.root, "less");
  git(h.root, "clone", "-q", h.origin, less);
  git(less, "config", "--add", "remote.origin.fetch", "^refs/heads/main");
  clones.push(["^refs/heads/main", () => h.run(h.hub, "N1", less)]);
  for (const [how, run] of clones) { const r = run(); assert.match(r.out, new RegExp(`^ok: N1 \\(#41\\) at ${h.first}: `), `${how}: ${r.out}`); }
  h.commit(h.origin, "app.js", "const a = 9;\nmodule.exports = a;\n");
  for (const [how, run] of clones) { const r = run(); assert.match(r.out, /^refused: .* conflicts with origin\/main in: app\.js$/m, `${how}: ${r.out}`); }
});

// A branch another developer deleted on GitHub, whose name is now the folder of a new one: `git fetch origin` fails in every run
// until somebody prunes, and says nothing about the item's own branch.
test("a stale origin/<branch> of another branch does not stop the check, and one in the way of the item's own says how to prune it", t => {
  const h = setup(t);
  git(h.origin, "branch", "team", "main");
  git(h.wt, "fetch", "-q", "origin");
  git(h.origin, "branch", "-D", "team");
  git(h.origin, "branch", "team/a", "main");
  assert.notStrictEqual(spawnSync("git", ["fetch", "-q", "origin"], { cwd: h.wt, env }).status, 0, "the plain fetch fails");
  ok(h.run());
  movedTag(h, git);
  ok(h.run());
  // What it reads is what origin holds now, the item's branch and its base alike.
  const other = path.join(h.root, "other");
  git(h.root, "clone", "-q", "-b", "feature", h.origin, other);
  const pushed = h.commit(other, "app.js", "const a = 3;\nmodule.exports = a;\n");
  git(other, "push", "-q", "origin", "feature");
  h.gh({ headRefOid: pushed });
  refused(h.run(), new RegExp(`the changed lines at ${pushed} hash to `));
  git(other, "reset", "-q", "--hard", h.first);
  git(other, "push", "-qf", "origin", "feature");
  h.gh({ headRefOid: h.first });
  h.commit(h.origin, "app.js", "const a = 9;\nmodule.exports = a;\n");
  refused(h.run(), /conflicts with origin\/main in: app\.js$/);
  // The item's own branch is the one the stale ref is in the way of: git's advice is in the reason, whole.
  git(h.origin, "branch", "-m", "feature", "team/b");
  h.state({ branch: "team/b" });
  h.gh({ headRefName: "team/b", headRefOid: h.first });
  cannot(h.run(), /^cannot check: git fetch origin failed: .*git remote prune origin/);
  git(h.wt, "remote", "set-url", "origin", path.join(h.root, "none")); // a remote that is gone fails as before
  cannot(h.run(), /^cannot check: git fetch origin failed: .*none/);
});

test("a walkDiff that differs from the hash refuses when no later round records the change, and is a note when one does", t => {
  const h = setup(t), walkDiff = "1".repeat(40);
  h.state({ walkDiff });
  refused(h.run(), new RegExp(`walkDiff is ${walkDiff}: .*walkthrough approval N1-w1, and no later round records`));
  h.state({ walkDiff, walkthrough: undefined }); // no round named at all: none records the change either
  refused(h.run(), new RegExp(`walkDiff is ${walkDiff}: .*walkthrough approval N1-w1, and no later round records`));
  h.state({ walkDiff, walkthrough: "N1-w2" });
  const r = ok(h.run());
  assert.match(r.out, /the hash the reviewer passed; the code changed after the walkthrough approval N1-w1/);
  assert.strictEqual(r.lines.length, 1, "the note is part of the ok line: no other first word");
  h.state({ walkDiff: "" }); // an upgraded item that never had one
  assert.doesNotMatch(ok(h.run()).out, /walkthrough approval/);
});

test("gh failing, a missing ref, or a state.js that does not run is cannot check with exit 2, never ok", t => {
  const h = setup(t), stateFile = path.join(h.hub, "state.js");
  for (const [prepare, re, ...args] of [
    [() => fs.rmSync(h.answer), /gh pr view 41 failed: HTTP 502/],
    [() => fs.writeFileSync(h.answer, "Not Found"), /gh pr view 41 did not answer with/],
    [() => h.gh({ statusCheckRollup: undefined }), /gh pr view 41 did not answer with/],
    [() => { h.gh(); h.state({ branch: "gone" }); }, /git rev-parse origin\/gone failed/],
    [() => { h.gh({ baseRefName: "trunk" }); h.state({ base: "trunk" }, { baseBranch: "trunk" }); }, /diffhash\.cjs failed: cannot hash: origin\/trunk is not a commit/],
    [() => { h.gh(); h.state(); }, /state\.js holds 0 items with the id N9/, h.hub, "N9", h.wt],
    [() => fs.writeFileSync(`${h.answer}.list`, "{}"), /gh pr list --base feature did not answer with number and headRefName/],
    [() => { h.list(); fs.rmSync(`${h.answer}.repo`); }, /gh repo view failed: HTTP 502/, h.hub, "N1", h.wt, "--for-merge", "--method", "squash"],
    [() => fs.writeFileSync(`${h.answer}.repo`, "{}"), /gh repo view did not answer with nameWithOwner/, h.hub, "N1", h.wt, "--for-merge", "--method", "squash"],
    [() => {}, /usage: /, h.hub, "N1", h.wt, "--for-merge"],
    [() => {}, /usage: /, h.hub, "N1", h.wt, "--for-merge", "--method", "fast-forward"],
    [() => {}, /git fetch origin failed/, h.hub, "N1", h.hub],
    [() => {}, /usage: /, h.hub, "N1"],
    [h.oldGit, /merge-tree --write-tree \(it needs git 2\.38 or newer\) failed: usage: git merge-tree/],
    [() => fs.writeFileSync(stateFile, "window.HUB_STATE = {;\n"), /state\.js does not run/],
    [() => fs.writeFileSync(stateFile, "window.HUB_STATE = { lanes: [{ items: [{ id: 'N1', pr: 0 / 0 }] }] };\n"), /state\.js holds a value that JSON does not keep/],
    [() => fs.rmSync(stateFile), /state\.js cannot be read \(ENOENT\)/],
  ]) {
    prepare();
    cannot(h.run(...args), re);
  }
});

// This script and the sync of both channels, each as gh's active account; gh-account.test.cjs asks them as a named one.
test("gh's answers are read also when a variable makes gh colour them", t => {
  const h = setup(t), line = `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${h.S()}`;
  for (const env of COLOURED) {
    h.env = env;
    okWith(h.merge("--method", "squash"), line);
    for (const channel of ["", "canary"]) assert.strictEqual(livePrs(path.join(__dirname, "..", channel, "skills", "hub", "templates", "sync.cjs"), [[PASS]], env)[0].ci, "pass");
  }
});

test("at very-low a commit nobody approved refuses, and a base update made by GitHub does not", t => {
  const h = setup(t), github = path.join(h.root, "github");
  h.state({}, { autonomy: "very-low" });
  // The repo path is the hub's checkout, not the worker's: it is on main, and only S names the commits GitHub would merge.
  git(h.wt, "checkout", "-q", "main");
  refused(h.run(), new RegExp(`^refused: at very-low, codereview\\.cjs check says unapproved: ${h.first} app\\.js$`));
  git(h.wt, "checkout", "-q", "feature");
  h.accept();
  git(h.wt, "checkout", "-q", "main");
  ok(h.run());
  // GitHub's "Update branch": a merge of the moved main that nobody wrote, on origin only. The PR's own lines, and their hash, stay.
  h.commit(h.origin, "other.js", "exports.o = 1;\n");
  git(h.root, "clone", "-q", "-b", "feature", h.origin, github);
  git(github, "merge", "-q", "--no-ff", "-m", "Merge branch 'main' into feature", "origin/main");
  git(github, "push", "-q", "origin", "feature");
  git(h.wt, "fetch", "-q", "origin");
  h.gh();
  assert.notStrictEqual(h.S(), h.first, "GitHub's merge is the new head");
  ok(h.run());
  // A check that fails in another way says nothing about the commits: a record it cannot read makes it print failed: with exit 1.
  fs.writeFileSync(path.join(h.hub, "code-review", "N1", "record.json"), '{ "units": 5 }\n');
  cannot(h.run(), /^cannot check: codereview\.cjs check failed: failed: /);
});

// As merging.md's stack recipe records them: every branch built on the item's, directly or not, with or without a PR.
test("an item or an open PR built on its branch, directly or not, is named in a note, and a run for the merge waits for their heads", t => {
  const h = setup(t), S = h.S(), head = n => String(n).repeat(40);
  h.state({}, {}, [{ id: "N2", status: "pr", base: "feature", branch: "feature-2", pr: 42 }, { id: "N3", status: "merged", base: "feature", branch: "feature-3", pr: 43 },
    { id: "N5", status: "todo", base: "feature" }, { id: "N6", status: "active", base: "feature-2", branch: "feature-6" }]);
  h.list([{ number: 42, headRefName: "feature-2" }, { number: 44, headRefName: "feature-4" }], "feature");
  h.list([{ number: 45, headRefName: "feature-5" }], "feature-4");
  const stack = [["N2 (#42)", "feature-2", "feature", 2], ["#44", "feature-4", "feature", 4], ["N6", "feature-6", "feature-2", 6], ["#45", "feature-5", "feature-4", 5]];
  const wait = ([who, branch, on]) => `note: ${who} on ${branch} is built on ${on}: record its head and pass it with --child ${branch}=<head> (merging.md, "Merging the bottom of a stack")`;
  const kept = ([who, branch, on, n]) => `note: ${who} on ${branch} is built on ${on}: its head is recorded as ${head(n)}`;
  const child = ([, branch, , n]) => ["--child", `${branch}=${head(n)}`];
  okWith(h.run(), ...stack.map(wait));
  assert.deepStrictEqual(h.calls().filter(c => c.startsWith("pr list")).map(c => c.match(/--base (\S+)/)[1]), ["feature", "feature-2", "feature-4", "feature-6", "feature-5"]);
  // the children alone do not let the line out while a grandchild's head is missing
  okWith(h.merge("--method", "squash", ...child(stack[0]), ...child(stack[1])), kept(stack[0]), kept(stack[1]), wait(stack[2]), wait(stack[3]));
  okWith(h.merge("--method", "squash", ...stack.flatMap(child)), ...stack.map(kept), `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${S}`);
});

// worker-model.md, "A replacement worker": such an item is `todo`, its rows are all `done`, and `branch` still names the old worker's.
test("an item that waits for a new worker holds no merge back, and what is built on its old branch still does", t => {
  const h = setup(t), S = h.S(), old = { id: "N2", status: "todo", base: "feature", branch: "feature-2" }, done = { item: "N2", tone: "done" };
  const line = `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${S}`;
  const waits = "note: N2 on feature-2 is built on feature: no worker is on it, and a new one starts over from the base, so its head is not needed";
  const ask = (who, branch, on) => `note: ${who} on ${branch} is built on ${on}: record its head and pass it with --child ${branch}=<head> (merging.md, "Merging the bottom of a stack")`;
  const merge = (...flags) => h.merge("--method", "squash", ...flags), child = (branch, n) => ["--child", `${branch}=${String(n).repeat(40)}`];
  h.state({}, { workers: [done, { ...done }, { item: "N9", tone: "active" }] }, [old]);
  okWith(merge(), waits, line);

  // a live item and an open PR on the old branch are still found, and each still needs its head
  h.state({}, { workers: [done, { item: "N3", tone: "active" }] }, [old, { id: "N3", status: "active", base: "feature-2", branch: "feature-3" }]);
  h.list([{ number: 44, headRefName: "feature-4" }], "feature-2");
  okWith(merge(), waits, ask("N3", "feature-3", "feature-2"), ask("#44", "feature-4", "feature-2"));
  const kept = (who, branch, n) => `note: ${who} on ${branch} is built on feature-2: its head is recorded as ${String(n).repeat(40)}`;
  okWith(merge(...child("feature-3", 3), ...child("feature-4", 4)), waits, kept("N3", "feature-3", 3), kept("#44", "feature-4", 4), line);
  h.list([], "feature-2");

  // not waiting: a live row, a row with no tone, no row at all, another status, or the old pull request still open
  for (const [workers, item] of [[[done, { item: "N2", tone: "active" }]], [[done, { item: "N2" }]], [[]], [undefined], [[done], { status: "active" }], [[done], { status: "pr" }]]) {
    h.state({}, { workers }, [{ ...old, ...item }]);
    okWith(merge(), ask("N2", "feature-2", "feature"));
  }
  h.state({}, { workers: [done] }, [old]);
  h.list([{ number: 42, headRefName: "feature-2" }], "feature");
  okWith(merge(), ask("N2", "feature-2", "feature"));
  h.list([], "feature");

  // an item that never had a worker has no branch: nothing is built there
  h.state({}, { workers: [] }, [{ id: "N5", status: "todo", base: "feature" }]);
  okWith(merge(), line);
});

// The old branch of such an item is not idle while something else is on it, wherever that is based and in whatever order it is found.
{
  const old = { id: "N2", status: "todo", base: "feature", branch: "feature-2" }, done = { item: "N2", tone: "done" };
  const sibling = { id: "N5", status: "active", base: "feature", branch: "feature-3" };
  const merge = h => h.merge("--method", "squash", "--child", `feature-3=${"3".repeat(40)}`);
  const held = r => {
    assert.strictEqual(r.code, 0, r.out + r.err);
    assert.strictEqual(r.lines.filter(l => l.startsWith("note: ") && l.includes("pass it with --child feature-2=<head>")).length, 1, r.out);
    assert.ok(!r.lines.some(l => l.startsWith("merge: ")), r.out);
  };
  for (const base of ["feature", "feature-3", "main"]) test(`a live item on the branch of one that waits for a new worker needs its head: based on ${base}`, t => {
    const h = setup(t), live = { id: "N3", status: "active", base, branch: "feature-2" };
    for (const both of [[old, live], [live, old]]) {
      h.state({}, { workers: [done, { item: "N3", tone: "active" }] }, [...both, sibling]);
      held(merge(h));
    }
  });
  test("the old pull request of an item that waits for a new worker, open on a sibling's branch, needs its head", t => {
    const h = setup(t);
    h.state({}, { workers: [done] }, [old, sibling]);
    h.list([{ number: 42, headRefName: "feature-2" }], "feature-3");
    held(merge(h));
    // one whose head is the parent's own branch changes nothing
    h.list([{ number: 41, headRefName: "feature" }], "feature-3");
    assert.match(merge(h).out, /\nmerge: gh pr merge 41 [^\n]+\n$/);
  });
}

test("the merge line uses the method asked for, refuses one the repo does not allow, and has --admin only when the hub passed it", t => {
  const h = setup(t), line = m => `merge: gh pr merge 41 --repo acme/app --${m} --match-head-commit ${h.S()}`;
  okWith(h.merge("--method", "merge"), line("merge"));
  okWith(h.merge("--method", "squash"), line("squash"));
  okWith(h.merge("--method", "squash", "--admin"), `${line("squash")} --admin`);
  refused(h.merge("--method", "rebase"), /^refused: acme\/app does not allow --rebase merges$/);
  h.repo({ squashMergeAllowed: false, rebaseMergeAllowed: true });
  okWith(h.merge("--method", "rebase"), line("rebase"));
  refused(h.merge("--method", "squash"), /^refused: acme\/app does not allow --squash merges$/);
  assert.ok(h.calls().includes("repo view acme/app --json nameWithOwner,url,squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed"), h.calls().join("\n"));
});

// gh names a repo without its host, and `--repo OWNER/NAME` asks github.com where gh knows more than one host. The hub
// runs the line as it is printed, so the line names the host, also where state.js names no repo and gh took it from the clone.
test("the merge line and the update step name the host of a repo that is not on github.com", t => {
  const h = setup(t), S = h.S(), at = "ghe.example.com/team/app";
  h.repo({ nameWithOwner: "team/app", url: "https://ghe.example.com/team/app" });
  for (const repo of [at, undefined]) {
    h.state({}, { repo });
    okWith(h.merge("--method", "squash"), `merge: gh pr merge 41 --repo ${at} --squash --match-head-commit ${S}`);
    refused(h.merge("--method", "rebase"), /^refused: ghe\.example\.com\/team\/app does not allow --rebase merges$/);
  }
  h.gh({ mergeStateStatus: "BEHIND" });
  okWith(h.merge("--method", "squash"), `note: #41 is behind main: run gh pr update-branch 41 --repo ${at}, wait for green CI, and run this again for its new head`);
  // An answer without the address says nothing about the host: no line is printed from a guess.
  h.gh();
  h.repo({ nameWithOwner: "team/app", url: undefined });
  cannot(h.merge("--method", "squash"), /^cannot check: gh repo view did not answer with nameWithOwner, url, and squashMergeAllowed\n$/);
});

// The developer approved the merge, the lines changed, and a new review passed: the old approval is not one for them.
test("a run for the merge refuses an item on hold, and below high one without an approval of the reviewed lines", t => {
  const h = setup(t);
  const line = `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${h.S()}`;
  okWith(h.merge("--method", "squash"), line);
  h.state({ mergeApproved: "b".repeat(40) });
  refused(h.merge("--method", "squash"), /^refused: mergeApproved of N1 is for other lines than the reviewed ones: the approval came before they changed, so ask again$/);
  okWith(h.run()); // the run before the question asks for nothing yet
  // Taken back, the field is gone. At high there is none: the passing preflight is the approval, and only a hold stops it.
  h.state({ mergeApproved: undefined });
  refused(h.merge("--method", "squash"), /^refused: N1 has no mergeApproved: the developer has not approved this merge, or took it back$/);
  h.state({ mergeApproved: undefined }, { autonomy: "high" });
  okWith(h.merge("--method", "squash"), line);
  for (const autonomy of ["low", "high"]) {
    h.state({ hold: "until the demo on Friday" }, { autonomy });
    refused(h.merge("--method", "squash"), /^refused: N1 is on hold: until the demo on Friday$/);
  }
});

test("a run without --for-merge prints no command", t => {
  const h = setup(t);
  for (const flags of [[], ["--method", "squash", "--admin"]]) {
    ok(h.run(h.hub, "N1", h.wt, ...flags));
    h.gh({ mergeStateStatus: "BEHIND" });
    okWith(h.run(h.hub, "N1", h.wt, ...flags), "note: #41 is behind main: it needs a base update before the merge");
    h.gh();
  }
  assert.ok(!h.calls().some(c => c.startsWith("repo view")), "nothing asks for the merge methods");
});

test("BEHIND prints the update step and no merge line; a review or a state that blocks, or children without heads, print none; UNKNOWN is cannot check", t => {
  const h = setup(t), merge = (...f) => h.merge("--method", "squash", ...f), S = h.S();
  h.gh({ mergeStateStatus: "BEHIND" });
  okWith(merge("--admin"), "note: #41 is behind main: run gh pr update-branch 41 --repo acme/app, wait for green CI, and run this again for its new head");
  const blocked = "note: GitHub cannot merge #41 as it is: mergeStateStatus is BLOCKED", review = d => `note: #41 has no approving review on GitHub: reviewDecision is ${d}`;
  h.gh({ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" });
  okWith(merge(), blocked, review("REVIEW_REQUIRED"));
  // --admin is a bypass the hub decided: a missing review no longer holds the line back, and the notes still say why.
  okWith(merge("--admin"), blocked, review("REVIEW_REQUIRED"), `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${S} --admin`);
  h.gh({ reviewDecision: "CHANGES_REQUESTED" });
  okWith(merge(), review("CHANGES_REQUESTED"));
  for (const state of ["DRAFT", "DIRTY"]) {
    h.gh({ mergeStateStatus: state });
    okWith(merge("--admin"), `note: GitHub cannot merge #41 as it is: mergeStateStatus is ${state}`); // no bypass makes a draft or a conflict mergeable
  }
  h.gh({ mergeStateStatus: "UNKNOWN" });
  cannot(merge(), /^cannot check: GitHub has not worked out yet whether #41 can merge \(mergeStateStatus UNKNOWN\): run this again in a minute\n$/);
  cannot(h.run(), /mergeStateStatus UNKNOWN/);
});

// No check may mean no CI, or CI that has not started: only the hub's --no-ci lets the merge line out, and nothing says "passed".
test("a pull request with no check gets a merge line only when the hub says that no CI runs there", t => {
  const h = setup(t), S = h.S(), merge = (...f) => h.merge("--method", "squash", ...f), line = `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${S}`;
  const none = `note: no CI ran on #41 at ${S}: the merge question says so (no-ci.md, "No CI runs here")`;
  h.gh({ statusCheckRollup: [] });
  for (const flags of [[], ["--admin"]]) okWith(merge(...flags), `note: no check has reported on #41 at ${S}: pass --no-ci only when no CI runs there (no-ci.md, "Which case it is")`);
  okWith(h.run(h.hub, "N1", h.wt, "--no-ci"), none);
  okWith(merge("--no-ci"), none, line);
  // GitHub can list a required check that nothing runs as EXPECTED: it holds the merge as an empty rollup does.
  h.gh({ statusCheckRollup: [{ __typename: "StatusContext", context: "test", state: "EXPECTED" }] });
  refused(merge(), /still runs: test EXPECTED$/);
  okWith(merge("--no-ci"), none, line);
  // An updated branch waits for no CI where none runs.
  h.gh({ statusCheckRollup: [], mergeStateStatus: "BEHIND" });
  okWith(merge("--no-ci"), none, "note: #41 is behind main: run gh pr update-branch 41 --repo acme/app, go on by no-ci.md, \"No CI runs here\", and run this again for its new head");
  // A required check that never reports: GitHub holds the merge, and --no-ci is no bypass.
  h.gh({ statusCheckRollup: [], mergeStateStatus: "BLOCKED" });
  okWith(merge("--no-ci"), none, "note: GitHub cannot merge #41 as it is: mergeStateStatus is BLOCKED");
  // A check that reported after the hub decided counts.
  h.gh({ statusCheckRollup: [{ ...PASS, conclusion: "FAILURE" }] });
  refused(merge("--no-ci"), /failed or was cancelled: test \(18\) \(FAILURE\)$/);
});
// A base whose merge queue runs a required check: nothing reports it on the pull request, GitHub says BLOCKED, and the merge
// goes through the queue with no bypass (no-ci.md, "A required check that never reports").
test("--queue lets the merge line out for a blocked pull request without --admin, and is no bypass", t => {
  const h = setup(t), S = h.S(), merge = (...f) => h.merge("--method", "squash", ...f), line = `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${S}`;
  const blocked = "note: GitHub cannot merge #41 as it is: mergeStateStatus is BLOCKED", waits = { __typename: "StatusContext", context: "e2e", state: "EXPECTED" };
  h.gh({ mergeStateStatus: "BLOCKED" });
  okWith(merge(), blocked);
  okWith(merge("--queue"), blocked, line);
  // The queue is the developer's answer to a question, and at high none is asked.
  h.state({}, { autonomy: "high" });
  okWith(merge("--queue"), blocked);
  h.state();
  // No flag lets a line out while a check has not reported: one that GitHub only expects, alone or beside one that passed.
  for (const rollup of [[waits], [PASS, waits]]) {
    h.gh({ mergeStateStatus: "BLOCKED", statusCheckRollup: rollup });
    for (const flags of [[], ["--queue"], ["--admin"]]) refused(merge(...flags), /^refused: a check of #41 still runs: e2e EXPECTED$/);
  }
  // A check that failed, a review that blocks and any other state hold as in every run.
  h.gh({ mergeStateStatus: "BLOCKED", statusCheckRollup: [{ ...PASS, conclusion: "FAILURE" }] });
  refused(merge("--queue"), /^refused: a check of #41 failed or was cancelled: test \(18\) \(FAILURE\)$/);
  h.gh({ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" });
  okWith(merge("--queue"), blocked, "note: #41 has no approving review on GitHub: reviewDecision is REVIEW_REQUIRED");
  h.gh({ mergeStateStatus: "DIRTY" });
  okWith(merge("--queue"), "note: GitHub cannot merge #41 as it is: mergeStateStatus is DIRTY");
  // It is the other way than --admin, and only a run for the merge takes it.
  cannot(merge("--queue", "--admin"), /^cannot check: usage: /);
  cannot(h.run(h.hub, "N1", h.wt, "--queue"), /^cannot check: usage: /);
});

// Each fake ignores SIGTERM, so only a SIGKILL ends it at the timeout; without one, h.run's own bound ends the run red. The
// timeout leaves room for the real git calls before the hanging one on a busy machine. The first start of a new script is the slow
// one there, so the fake git starts once before its time counts: the script asks it for the clone's config before the fetch.
test("a git or gh call that hangs ends at the timeout with cannot check", t => {
  const h = setup(t);
  h.env.MERGECHECK_TIMEOUT_MS = "3000";
  h.fake("gh", "trap '' TERM\nexec sleep 60");
  cannot(h.run(), /^cannot check: gh pr view 41 failed: no answer within 3000 ms\n$/);
  h.fake("git", `case " $* " in *" fetch "*) trap '' TERM; exec sleep 60;; esac\nexec "${REAL_GIT}" "$@"`);
  execFileSync(path.join(h.bin, "git"), ["--version"]);
  cannot(h.run(), /^cannot check: git fetch origin failed: no answer within 3000 ms\n$/);
});

// Read from a fetch that answers: one that hangs can be killed at the timeout before its shell has written anything.
test("git runs with GIT_TERMINAL_PROMPT=0, whatever the hub's own environment holds", t => {
  const h = setup(t), prompt = path.join(h.root, "prompt");
  h.env.GIT_TERMINAL_PROMPT = "1";
  h.fake("git", `case " $* " in *" fetch "*) echo "$GIT_TERMINAL_PROMPT" > "${prompt}";; esac\nexec "${REAL_GIT}" "$@"`);
  okWith(h.run());
  assert.strictEqual(fs.readFileSync(prompt, "utf8"), "0\n");
});

test("it runs no merge and writes nothing in the hub folder but codereview.cjs's object store, at very-low and at another level", t => {
  const h = setup(t), store = path.join(h.hub, "code-review", "N1", "objects"), main = git(h.origin, "rev-parse", "main");
  // every file of the hub folder, but the store of the git objects that codereview.cjs check writes again at each check
  const snap = (dir = h.hub) => fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name)).flatMap(e => {
    const f = path.join(dir, e.name);
    return f === store ? [] : e.isDirectory() ? snap(f) : [[path.relative(h.hub, f), fs.readFileSync(f, "utf8"), fs.statSync(f).mtimeMs]];
  });
  h.accept();
  for (const autonomy of ["very-low", "low"]) {
    h.state({}, { autonomy });
    h.gh();
    const before = snap();
    assert.ok(before.some(([f]) => f === path.join("code-review", "N1", "record.json")), "the record is compared too");
    okWith(h.merge("--method", "squash"), `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${h.S()}`);
    h.gh({ state: "CLOSED" });
    refused(h.merge("--method", "squash"), /CLOSED/);
    fs.rmSync(h.answer);
    cannot(h.run(), /gh pr view/);
    assert.deepStrictEqual(snap(), before);
  }
  assert.ok(fs.existsSync(store), "codereview.cjs check ran at very-low");
  assert.deepStrictEqual(h.calls().filter(c => !/^(pr view|pr list|repo view) /.test(c)), [], "gh only answered questions");
  assert.strictEqual(git(h.origin, "rev-parse", "main"), main, "nothing was merged");
});

// The base is the hub's baseBranch, in a repo that has no main at all: the fetch, the hash and the merge ask about that branch.
test("in a repo with no main it checks the item against the hub's base branch, a conflict with it included", t => {
  const h = setup(t);
  git(h.origin, "branch", "-m", "main", "develop");
  git(h.wt, "fetch", "-q", "--prune", "origin");
  assert.throws(() => git(h.wt, "rev-parse", "--verify", "-q", "origin/main"), "the clone has no origin/main left");
  h.state({ base: "develop" }, { baseBranch: "develop" });
  h.gh({ baseRefName: "develop" });
  okWith(h.merge("--method", "squash"), `merge: gh pr merge 41 --repo acme/app --squash --match-head-commit ${h.S()}`);
  h.commit(h.origin, "app.js", "const a = 9;\nmodule.exports = a;\n");
  refused(h.run(), /^refused: [0-9a-f]{40} conflicts with origin\/develop in: app\.js$/);
});

// #672: no instruction named the script, and a hub compared the answers of six commands itself. Each case is a line the
// script prints here, and the place of merging.md's preflight that says what the hub does with it. A reason the script
// gains gets a case here and a sentence there: the counts at the end are red until it has.
test("merging.md has the hub run the script before it asks and before it merges, and says what to do with every line it prints", t => {
  const h = setup(t), merge = (...f) => h.merge("--method", "squash", ...f);
  const reset = () => { h.state(); h.gh(); h.list(); h.list([], "feature"); h.repo(); };
  const HASH = "- Hash differs from `reviewedDiff`", FIELD = "- A reason that names a field of `state.js`", HELD = "- The item is on hold", GONE = "- The PR is not open on GitHub",
    NONE = "- No check has reported on the PR", FAILED = "- A run of a check that a newer run replaced does not count.", PAST = "- A check the line names with its run", STATE = "- GitHub cannot merge the PR as it is", BUILT = "- An item or an open PR is built on the item's branch", CANNOT = "**`cannot check:`**";
  const state = (re, where, item, top, more) => [re, where, () => { h.state(item, top, more); return h.run(); }];
  const github = (re, where, over, run = h.run) => [re, where, () => { h.gh(over); return run(); }];
  const check = (over = {}) => ({ statusCheckRollup: [{ ...PASS, ...over }] });
  const cases = [
    [/^ok: N1 \(#41\) at [0-9a-f]{40}: the changed lines hash to [0-9a-f]{40}, the hash the reviewer passed$/, "**`ok:`**", h.run],
    [/^merge: gh pr merge 41 --repo acme\/app --squash --match-head-commit [0-9a-f]{40}$/, "**`merge:`**", merge],
    state(/^refused: N1 is pr, not ready$/, FIELD, { status: "pr" }),
    state(/^refused: N1 has reviewPending: that checkpoint comes first$/, FIELD, { reviewPending: true }),
    state(/^refused: N1 has walkPending: that checkpoint comes first$/, FIELD, { walkPending: true }),
    state(/^refused: N1 has no walkApproved: /, FIELD, { walkApproved: undefined }),
    state(/^refused: N1 has no reviewedDiff of 40 hex characters: /, FIELD, { reviewedDiff: undefined }),
    state(/^refused: N1 is stacked on N0: its base is feature-0, not main$/, FIELD, { base: "feature-0" }),
    state(/^refused: its base is develop, not main$/, FIELD, { base: "develop" }),
    state(/^refused: N1 has no pr number$/, FIELD, { pr: undefined }),
    state(/^refused: N1 has no branch$/, FIELD, { branch: undefined }),
    state(/^refused: the hashes are in the old form: resume first$/, FIELD, {}, { hashForm: 1 }),
    state(/^refused: N1 is on hold: wait until tomorrow$/, HELD, { hold: "wait until tomorrow" }),
    [/^refused: N1 has no mergeApproved: /, HELD, () => { h.state({ mergeApproved: undefined }); return merge(); }],
    [/^refused: mergeApproved of N1 is for other lines than the reviewed ones: /, HELD, () => { h.state({ mergeApproved: "b".repeat(40) }); return merge(); }],
    github(/^refused: #41 is MERGED on GitHub, not open$/, GONE, { state: "MERGED" }),
    github(/^refused: the base of #41 on GitHub is develop, and state\.js says main$/, GONE, { baseRefName: "develop" }),
    github(/^refused: the branch of #41 on GitHub is other, and state\.js says feature$/, GONE, { headRefName: "other" }),
    github(/^refused: GitHub's head of #41 is a{40}, and origin\/feature is [0-9a-f]{40}: run this again once they agree$/, "- GitHub's head of the PR is not S", { headRefOid: "a".repeat(40) }),
    github(/^refused: a check of #41 failed or was cancelled: test \(18\) \(CANCELLED\)$/, FAILED, check({ conclusion: "CANCELLED" })),
    github(/^refused: a check of #41 failed or was cancelled: test \(18\) \(CANCELLED in run 111: a newer run only skipped it\)$/, PAST, { statusCheckRollup: [["CANCELLED", 1], ["SKIPPED", 2]].map(([conclusion, n]) =>
      ({ ...PASS, conclusion, startedAt: `2026-12-01T00:0${n}:00Z`, detailsUrl: `https://github.com/acme/app/actions/runs/${n}11/job/7` })) }),
    github(/^refused: a check of #41 still runs: test \(18\) IN_PROGRESS$/, "- A check still runs", check({ status: "IN_PROGRESS", conclusion: "" })),
    [/^refused: acme\/app does not allow --rebase merges$/, "- The repo does not allow the method", () => h.merge("--method", "rebase")],
    [/^refused: at very-low, codereview\.cjs check says unapproved: /, "- At `very-low`, a commit nobody approved", () => { h.state({}, { autonomy: "very-low" }); return h.run(); }],
    github(/^note: no check has reported on #41 at /, NONE, { statusCheckRollup: [] }),
    github(/^note: no CI ran on #41 at /, NONE, { statusCheckRollup: [] }, () => h.run(h.hub, "N1", h.wt, "--no-ci")),
    github(/^note: GitHub cannot merge #41 as it is: mergeStateStatus is BLOCKED$/, STATE, { mergeStateStatus: "BLOCKED" }),
    github(/^note: #41 is behind main: it needs a base update before the merge$/, "- `mergeStateStatus: BEHIND`", { mergeStateStatus: "BEHIND" }),
    github(/^note: #41 is behind main: run gh pr update-branch 41 --repo acme\/app, /, "- `mergeStateStatus: BEHIND`", { mergeStateStatus: "BEHIND" }, merge),
    github(/^note: #41 has no approving review on GitHub: reviewDecision is REVIEW_REQUIRED$/, "- `reviewDecision` is not `APPROVED`", { reviewDecision: "REVIEW_REQUIRED" }),
    [/^note: #42 on feature-2 is built on feature: record its head and pass it with --child feature-2=<head> /, BUILT, () => { h.list([{ number: 42, headRefName: "feature-2" }], "feature"); return h.run(); }],
    state(/^note: N2 on feature-2 is built on feature: no worker is on it, /, BUILT, {}, { workers: [{ item: "N2", tone: "done" }] }, [{ id: "N2", status: "todo", base: "feature", branch: "feature-2" }]),
    github(/^cannot check: GitHub has not worked out yet whether #41 can merge \(mergeStateStatus UNKNOWN\): /, CANNOT, { mergeStateStatus: "UNKNOWN" }),
    [/^cannot check: usage: /, CANNOT, () => h.run(h.hub, "N1")],
    state(/^refused: the changed lines hash to [0-9a-f]{40}, and walkDiff is c{40}: [^\n]*no later round records the change$/, HASH, { walkDiff: "c".repeat(40) }),
    // The two that move a branch come last: every case after them would see the move.
    [/^refused: [0-9a-f]{40} conflicts with origin\/main in: app\.js$/, "- A conflict with the base", () => { h.commit(h.origin, "app.js", "const a = 9;\nmodule.exports = a;\n"); return h.run(); }],
    [/^refused: the changed lines at [0-9a-f]{40} hash to [0-9a-f]{40}, and the reviewer passed [0-9a-f]{40}: the code changed after the review$/, HASH, () => { h.commit(h.wt, "app.js", "const a = 3;\nmodule.exports = a;\n"); h.push(h.wt); return h.run(); }],
  ];
  for (const [re, , run] of cases) {
    reset();
    const r = run();
    assert.ok(r.lines.some(l => re.test(l)), `${re} in: ${r.out}${r.err}`);
  }
  const src = fs.readFileSync(MERGECHECK, "utf8"), count = re => (src.match(re) || []).length;
  assert.deepStrictEqual([count(/\bno\.push\(/g), count(/say\(1, "refused", (?!no\))/g), count(/\bnote\(/g)], [19, 2, 6],
    "the script gained or lost a reason: give it a case above and a sentence in merging.md, then change these counts");

  const section = (text, heading) => (text.split(`\n## ${heading}\n`)[1] || "").split("\n## ")[0];
  // What the hub does with each line, in the words of its place: a place that keeps its first words and loses its step is red too.
  const STEPS = {
    "**`ok:`**": ["Take it from this line, never from a worker's message or the item's `head`.", "Each `note:` line after it is a fact that your message says"],
    "**`merge:`**": ["Run it as it is printed (\"Merging a PR with nothing stacked on it\"), with nothing before it but the prefix of [start.md](start.md), \"Another gh account\", where the hub uses one, and run `gh pr merge` in no other form.",
      "A run with `--for-merge` that prints `ok:` and no `merge:` line merges nothing yet: one of its notes says what comes first.",
      "When that step is done and the same note still stands, the item is `blocked`, with the note as its reason. `BEHIND` is the exception: it goes by the steps and the bound of its own bullet."],
    "**`refused:`**": ["the item is neither asked for nor merged as it is"],
    [HASH]: ["It gets a new walkthrough round and a review first ([walkthrough.md](walkthrough.md), \"Changes after the approval\").", "The same holds when the lines differ from `walkDiff` and no later round records the change."],
    "- A conflict with the base": ["name the conflicting files and send the rebase to the PR's worker."],
    [FAILED]: ["re-run it with `gh run rerun <run-id>`, the number after `/runs/` in the check's link (`gh pr checks <n>`)",
      "The line names each check with its conclusion, `test (CANCELLED)`. `ACTION_REQUIRED` waits for a person ([no-ci.md](no-ci.md), \"Waits for an approval\"). Any other conclusion, on a line that names no run, is red CI: `send` the worker the check's name, to fix by protocol rule 6d.",
      "You merge nothing past a check that failed, required or not"],
    [PAST]: ["`lint (CANCELLED in run 111: a newer run only skipped it)`: that older run counts, and `gh pr checks` shows the skipped one in its place.",
      "Re-run the run the line names, `gh run rerun 111`, once for this head, and log it. Wait until `gh run view 111 --json attempt,status` shows the new attempt as `completed`, also after a compaction. That attempt is then the newest run, in `gh pr checks` too: run the preflight again and go on by its line.",
      "The item is `blocked`, with the line as its reason, when that line still names a run, or when it gives no number (`in an older run`)."],
    "- A check still runs": ["the line names each with its status, `test IN_PROGRESS`.", "Every check it names is `EXPECTED`: [no-ci.md](no-ci.md) comes first",
      "start `checkswait.cjs` as the `BEHIND` bullet below starts it, without `--after`, and go on by its line as steps 2 to 8 there say, the bound counted from that log line.",
      "Nothing was updated here, so on `behind:` run the preflight again in place of step 4.",
      "A check that stays `EXPECTED` beside ones that reported ends that wait in `blocked`: no flag passes over it, and a PR that the developer wants merged as it is, they merge on GitHub."],
    "- GitHub's head of the PR is not S": ["Run it again a minute later, five times at most; then the item is `blocked`, with the line as its reason."],
    [FIELD]: ["the item is not `ready`, has `reviewPending` or `walkPending`, has no `walkApproved` or `reviewedDiff`, is stacked or on another base, has no `pr` or `branch`, or the hashes are in the old form",
      "Do that step. A stacked item waits until its parent merged (\"Merging the bottom of a stack\"). Never write a field to make this check pass."],
    [HELD]: ["nothing merges.", "A hold waits for the developer (\"Taken back\"); an approval that is missing, taken back, or older than the lines is asked for again (\"Approval\")."],
    [GONE]: ["go by [dashboard.md](dashboard.md), \"What GitHub says of a merge\".", "find out which of the two is wrong, and correct that one, before anything else."],
    "- The repo does not allow the method": ["choose again by \"Merge method\"."],
    "- At `very-low`, a commit nobody approved": ["[code-review.md](code-review.md), \"Every commit approved\"."],
    "**`note:`**": ["Say each in the message that asks.", "a note holds the `merge:` line back where its bullet says so, and `BEHIND` always does"],
    [NONE]: ["[no-ci.md](no-ci.md), \"Which case it is\", comes first.", "run the script again with `--no-ci`", "Without `--no-ci` it holds the line back."],
    [STATE]: ["read [no-ci.md](no-ci.md), \"A required check that never reports\", and name such a check in the message.",
      "in a run with `--for-merge`, run it again a minute later, and when the note still stands the item is `blocked`, with the note as its reason.", "The note holds the line back, except `BLOCKED` in a run with `--admin` or, below `high`, with `--queue`."],
    "- `mergeStateStatus: BEHIND`": ["run `gh pr update-branch <n>`", "Then, in this order:"],
    "- `reviewDecision` is not `APPROVED`": ["name the reviewer to ask.", "It holds the line back in a run without `--admin`.",
      "With `--admin` below `high`, a review that your bypass question did not show is asked again before you run the line (\"Approval\")."],
    [BUILT]: ["The run with `--for-merge` prints its `merge:` line only once each of those branches has its `--child <branch>=<head>`.", "A child that no worker is on needs none, as its note says."],
    [CANNOT]: ["says nothing about the item, so nothing is asked and nothing merges on it.", "A reason that starts with `usage:` is your own command: correct it.",
      "A run that your command tool cut off with no line counts as a `cannot check:`.", "run it again a minute later, five times at most.",
      "When it still cannot check, set the item `blocked`, with the line as its reason. The commands it would have run are no way around it."],
  };
  for (const [re, where] of cases) assert.ok(STEPS[where], `${re} has no place with a step: ${where}`);
  for (const root of ["skills", "canary/skills"]) {
    const read = file => fs.readFileSync(path.join(__dirname, "..", root, "hub", "references", file), "utf8");
    const says = (part, ...sentences) => { for (const s of sentences) assert.ok(part.includes(s), `${root} does not say: ${s}`); };
    const text = read("merging.md"), pre = section(text, "Preflight before asking for approval");
    assert.match(pre, /\nnode <this skill's folder>\/scripts\/mergecheck\.cjs <hub> <item-id> <repo path> +# before you ask\n/, root);
    assert.match(pre, /\nnode <this skill's folder>\/scripts\/mergecheck\.cjs <hub> <item-id> <repo path> --for-merge --method <method> +# before you merge\n/, root);
    // The answers a hub compared itself: none of those commands is left in the preflight.
    for (const old of ["gh pr view <n> --json", "rev-parse origin/<head-branch>", "<the changed-lines hash at S, review.md>", "merge-tree"]) assert.ok(!pre.includes(old), `${root} still has: ${old}`);
    says(pre, "Never make its comparisons by hand in its place, at any level: a merge without an `ok:` of this script for its head is a merge without the hash comparison.",
      "**Which run.** Below `high`, run it without `--for-merge` before you ask, and with `--for-merge` once the approval is recorded (\"Approval\")", "At `high` the run with `--for-merge` is the only one (\"At High\").",
      "The script decides none of its four other flags, so pass each only where its rule allows it: `--no-ci` where [no-ci.md](no-ci.md) says that no CI runs here; `--admin` for an item whose bypass the developer approved (\"Approval\") or, at `high`, that \"At High\" allows; `--queue`, in place of `--admin`, where the question named the base's merge queue and the developer approved it, an answer you record as you record a bypass ([no-ci.md](no-ci.md), \"A required check that never reports\"); `--child <branch>=<head>` for each branch built on the item's (\"Merging the bottom of a stack\").");
    for (const [where, steps] of Object.entries(STEPS)) {
      const place = pre.split("\n").find(l => l.startsWith(where));
      assert.ok(place, `${root}: the preflight has no place that starts with ${where}`);
      says(place, ...steps);
    }
    // The merge itself is that line, for a PR alone and for the bottom of a stack, and a bypass at high goes through the flag,
    // for the commit and the review whose rules the hub read.
    says(section(text, "Merging a PR with nothing stacked on it"), "run the `merge:` line of its run with `--for-merge`, `gh pr merge <n> --repo <repo> --<method> --match-head-commit <S>`. The line ends in `--admin` only when you passed `--admin` to that run,");
    const stack = section(text, "Merging the bottom of a stack");
    assert.match(stack, /\n1\. Record the head SHA of every branch built on A[^\n]*The notes of A's preflight name each of them\.[^\n]*pass each to A's run with `--for-merge` as `--child <branch>=<head>`\.\n/, root);
    says(stack, "\n2. `gh pr merge A --repo <repo> --<method> --match-head-commit <old-A>`, as the `merge:` line of that run prints it,");
    says(section(text, "Merge method"), "pass it to the preflight as `--method <method>`: it refuses one the repo does not allow.");
    says(section(text, "At High"), "The preflight then prints `ok:` with no `merge:` line, and the only notes that hold the line back are that review and `mergeStateStatus: BLOCKED`. Before it, check the rest yourself", "as if both were required. Once the checks below hold, run the preflight again with `--admin`: its `merge:` line then ends in `--admin`. Run that line only when this run's `ok:` names the S you checked and its review note still says `REVIEW_REQUIRED`: for another S or another review, the checks below start over.");
    says(read("no-ci.md"), "or the merge preflight notes that no check has reported or refuses for checks that are all `EXPECTED`.", "The preflight's run for that merge takes `--queue` in place of `--admin`.");
  }
});
