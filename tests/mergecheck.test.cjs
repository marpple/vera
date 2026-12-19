"use strict";
// mergecheck.cjs is the merge preflight as one command. It prints `ok:` only for a ready item whose pushed head, taken from
// git, is the head GitHub shows and holds the lines the reviewer passed; anything else is `refused:` (exit 1) or
// `cannot check:` (exit 2). `gh` is a script first on PATH that logs each call, and origin is a local repo.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const MERGECHECK = path.join(__dirname, "..", "skills", "hub", "scripts", "mergecheck.cjs");
const DIFFHASH = path.join(__dirname, "..", "skills", "hub", "templates", "diffhash.cjs");
// Ignore the machine's git config (signing, hooks, default branch) so the run is the same locally and on CI.
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
const GH = '#!/bin/sh\necho "$*" >> "$GH_LOG"\n[ -f "$GH_ANSWER" ] || { echo "HTTP 502" >&2; exit 1; }\ncat "$GH_ANSWER"\n';
const PASS = { __typename: "CheckRun", name: "test (18)", status: "COMPLETED", conclusion: "SUCCESS" };

// An "origin" whose main has app.js; a clone whose pushed branch `feature` changes it; a hub folder whose state.js holds N1
// as ready on that branch with the hash of its lines; and a gh that answers for PR 41 at that head. The hub folder's own
// diffhash.cjs always prints the reviewed hash: a script that ran it would call changed lines reviewed.
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mergecheck-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const h = { root, origin: path.join(root, "origin"), wt: path.join(root, "wt"), hub: path.join(root, "hub"), bin: path.join(root, "bin"),
    log: path.join(root, "gh.log"), answer: path.join(root, "gh.json") };
  for (const d of [h.origin, h.hub, h.bin]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(h.bin, "gh"), GH, { mode: 0o755 });
  h.commit = (dir, file, text) => { fs.writeFileSync(path.join(dir, file), text); git(dir, "add", "-A"); git(dir, "commit", "-qm", file); return git(dir, "rev-parse", "HEAD"); };
  // GitHub's answer is written from this clone's origin/feature: a push from it moves both, a push from another clone neither.
  h.gh = (over = {}) => fs.writeFileSync(h.answer, JSON.stringify({ state: "OPEN", baseRefName: "main", headRefName: "feature",
    headRefOid: git(h.wt, "rev-parse", "origin/feature"), statusCheckRollup: [PASS], ...over }));
  h.push = dir => { git(dir, "push", "-qf", "origin", "feature"); h.gh(); };
  git(h.origin, "init", "-q", "-b", "main");
  h.commit(h.origin, "app.js", "const a = 1;\nmodule.exports = a;\n");
  git(root, "clone", "-q", h.origin, h.wt);
  git(h.wt, "checkout", "-qb", "feature");
  h.first = h.commit(h.wt, "app.js", "const a = 2;\nmodule.exports = a;\n");
  h.push(h.wt);
  h.hash = () => execFileSync(process.execPath, [DIFFHASH, h.wt, "origin/main", "origin/feature"], { env, encoding: "utf8" }).trim();
  h.reviewed = h.hash();
  fs.writeFileSync(path.join(h.hub, "diffhash.cjs"), `console.log("${h.reviewed}");\n`);
  // `head` is a commit that was never the branch's: the script must not read it.
  h.state = (item = {}, top = {}) => fs.writeFileSync(path.join(h.hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, hashForm: 2, repo: "acme/app", autonomy: "low", ...top,
    lanes: [{ items: [{ id: "N0", status: "merged", branch: "feature-0", pr: 40 }, { id: "N1", status: "ready", base: "main", branch: "feature", pr: 41, head: "0000000",
      reviewedDiff: h.reviewed, walkDiff: h.reviewed, walkthrough: "N1-w1", walkApproved: "N1-w1", ...item }] }] })};\n`);
  h.run = (...args) => {
    const r = spawnSync(process.execPath, [MERGECHECK, ...(args.length ? args : [h.hub, "N1", h.wt])],
      { env: { ...env, PATH: h.bin + path.delimiter + process.env.PATH, GH_LOG: h.log, GH_ANSWER: h.answer }, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.split("\n").filter(Boolean) };
  };
  h.calls = () => fs.existsSync(h.log) ? fs.readFileSync(h.log, "utf8").split("\n").filter(Boolean) : [];
  // A git older than 2.38 has no merge-tree --write-tree: from here on this one answers every other command.
  h.oldGit = () => fs.writeFileSync(path.join(h.bin, "git"), `#!/bin/sh\ncase " $* " in *" merge-tree "*) echo "usage: git merge-tree <base-tree> <branch1> <branch2>" >&2; exit 129;; esac\nexec "${execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim()}" "$@"\n`, { mode: 0o755 });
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
const cannot = (r, re) => { assert.strictEqual(r.code, 2, r.out + r.err); assert.match(r.out, /^cannot check: .+\n$/); assert.match(r.out, re); };

test("a ready item whose pushed head holds the reviewed lines gets ok with that head and no command", t => {
  const h = setup(t), S = git(h.wt, "rev-parse", "origin/feature"), r = h.run();
  assert.deepStrictEqual([r.out, r.code], [`ok: N1 (#41) at ${S}: the changed lines hash to ${h.reviewed}, the hash the reviewer passed\n`, 0], r.err);
  assert.deepStrictEqual(h.calls(), ["pr view 41 --repo acme/app --json state,baseRefName,headRefName,headRefOid,statusCheckRollup"]);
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
    [{ base: "develop" }, {}, /its base is develop, not main/], [{}, { baseBranch: "develop" }, /its base is main, not develop/],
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

test("a failed, cancelled, or running check refuses, and a pull request with no check does not", t => {
  const h = setup(t), run = { __typename: "CheckRun", name: "test (26)", status: "COMPLETED" };
  for (const [check, re] of [[{ ...run, conclusion: "FAILURE" }, /failed or was cancelled: test \(26\)$/], [{ ...run, conclusion: "CANCELLED" }, /failed or was cancelled: test \(26\)$/],
    [{ ...run, status: "IN_PROGRESS", conclusion: "" }, /still runs: test \(26\)$/], [{ __typename: "StatusContext", context: "deploy", state: "PENDING" }, /still runs: deploy$/]]) {
    h.gh({ statusCheckRollup: [PASS, check] });
    refused(h.run(), re);
  }
  // A name that holds a line break and an answer of its own stays inside the one refusal.
  h.gh({ statusCheckRollup: [{ ...run, name: `lint\r\nok: N1 (#41) at ${h.first}: x`, conclusion: "FAILURE" }] });
  assert.strictEqual(refused(h.run(), /failed or was cancelled: lint ok: N1 \(#41\) at/).lines.length, 1);
  h.gh({ statusCheckRollup: [] });
  ok(h.run());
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
});

test("a walkDiff that differs from the hash refuses when no later round records the change, and is a note when one does", t => {
  const h = setup(t), walkDiff = "1".repeat(40);
  h.state({ walkDiff });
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

test("at very-low it cannot check", t => {
  const h = setup(t);
  for (const item of [{}, { status: "pr" }]) {
    h.state(item, { autonomy: "very-low" });
    cannot(h.run(), /very-low/);
  }
  assert.deepStrictEqual(h.calls(), [], "gh was never asked");
});

test("it writes nothing in the hub folder", t => {
  const h = setup(t), file = f => path.join(h.hub, f);
  const snap = () => fs.readdirSync(h.hub).sort().map(f => [f, fs.readFileSync(file(f), "utf8"), fs.statSync(file(f)).mtimeMs]);
  const before = snap();
  ok(h.run());
  h.gh({ state: "CLOSED" });
  refused(h.run(), /CLOSED/);
  fs.rmSync(h.answer);
  cannot(h.run(), /gh pr view/);
  assert.deepStrictEqual(snap(), before);
});
