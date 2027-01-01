// .github/scripts/sandboxcheck.cjs, the sandbox check: a pull request that changes a file under skills/ or hooks/
// needs a run before its merge when it is a release, a promotion or changes what is always risky: then it passes only when
// its body names, under "### Sandbox run", a commit whose changes there are the pull request's own. Any other change runs
// at the next release, with or without a part (AGENTS.md, "Check"). Each test has a git repo of its own in a temp folder, most of them a copy of one that is built once,
// and calls the script's main for it in this process; the tests that say `start` run the script as the workflow does.
require("./git-env.cjs");
require("./real-git.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const script = path.join(__dirname, "..", ".github", "scripts", "sandboxcheck.cjs");
const { main, RISKY = [] } = require(script);
// A file whose change always runs before the merge: the tests of how a part is read change it, since a change that is not
// risky passes without a part.
const ALLOW = "skills/hub/scripts/allow.cjs";
// No git config of the machine reaches the fixtures or the script, as in the other tests that build repos.
const gitEnv = { GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const made = [];
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

const scriptEnv = { PATH: process.env.PATH, HOME: os.tmpdir(), ...gitEnv };
const temp = (name = "vera-sandboxcheck-") => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), name)); made.push(dir); return dir; };

// A git for the script that keeps what git said of commits named by their full hash: that cannot change, in this repo or in
// a copy of it. What it says of a name (main, HEAD) can, so that is asked each time, and so is any failure but git's own
// "no" (exit 1): a commit that is not there can be fetched. Whether a commit is there, and the tree merge-tree writes, are
// one repo's own.
const FULL = /^(--merge-base=)?[0-9a-f]{40}(\^|\^\{commit\}|\.\.[0-9a-f]{40}|:.*)?$/;
const LASTING = ["diff", "log", "ls-tree", "merge-base", "rev-list", "show"], OWN = ["cat-file", "merge-tree"];
const said = new Map();
const keeping = (dir) => (args, options) => {
  const key = JSON.stringify([args, options.encoding, OWN.includes(args[0]) && dir]), known = said.get(key);
  if (known) { if (known.error) throw known.error; return known.out; }
  const named = args.slice(1, args.includes("--") ? args.indexOf("--") : args.length).filter((arg) => !arg.startsWith("-") || arg.startsWith("--merge-base="));
  const keep = (answer) => { if ([...LASTING, ...OWN].includes(args[0]) && named.every((arg) => FULL.test(arg))) said.set(key, answer); };
  try {
    const out = execFileSync("git", args, { ...options, cwd: dir, env: scriptEnv });
    keep({ out });
    return out;
  } catch (error) {
    if (error.status === 1) keep({ error });
    throw error;
  }
};

// Helpers bound to the repo in a folder.
function bound(dir) {
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...gitEnv } }).trim();
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  // Files by name: a text, [text, mode], or null for a file to delete.
  const put = (files) => {
    for (const [file, now] of Object.entries(files)) {
      const [text, mode] = [].concat(now);
      if (text === null) fs.rmSync(path.join(dir, file)); else write(file, text);
      if (mode) fs.chmodSync(path.join(dir, file), mode);
    }
  };
  // The commit a branch or HEAD is at now, read from git's own files; git is asked where they do not say (a packed branch).
  const at = (name) => {
    const ref = name === "HEAD" ? fs.readFileSync(path.join(dir, ".git", "HEAD"), "utf8").trim() : `ref: refs/heads/${name}`;
    try { return ref.startsWith("ref: ") ? fs.readFileSync(path.join(dir, ".git", ref.slice(5)), "utf8").trim() : ref; } catch { return git("rev-parse", name); }
  };
  const commit = (msg) => { git("add", "-A"); git("commit", "-q", "-m", msg); return at("HEAD"); };
  const ask = keeping(dir);
  // What the check answers for a body: its exit code and what it prints.
  const run = (text, base = at("main"), head = at("HEAD")) => {
    const lines = [], code = main({ BASE_SHA: base, HEAD_SHA: head, PR_BODY: text }, (line) => lines.push(`${line}\n`), ask);
    return { code, out: lines.join("") };
  };
  // The same from the script started in the repo. text: the body as PR_BODY, or { event } to hand the script an event file
  // instead, as the workflow does.
  const start = (text, base = at("main"), head = at("HEAD")) => {
    const env = { ...scriptEnv, BASE_SHA: base, HEAD_SHA: head };
    if (text && typeof text === "object") {
      env.GITHUB_EVENT_PATH = path.join(dir, "..", `${path.basename(dir)}-event.json`);
      fs.writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify(text.event));
      made.push(env.GITHUB_EVENT_PATH);
    } else env.PR_BODY = text;
    const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return { dir, git, write, put, commit, at, run, start };
}

// The repo that make(r, ...args) makes of a copy of `from`, made once for each args. Every call gives a copy of its own, so
// no case sees what another changed; the hashes make returns hold in each copy.
const once = (make, from = () => repo()) => {
  const built = new Map();
  return (...args) => {
    const key = JSON.stringify(args), dir = temp();
    if (!built.has(key)) { const r = from(); built.set(key, { dir: r.dir, hashes: make(r, ...args) }); }
    fs.cpSync(built.get(key).dir, dir, { recursive: true, verbatimSymlinks: true });
    return { ...bound(dir), ...built.get(key).hashes };
  };
};

// A repo with a main branch and a pull request branch "pr" cut from it.
const repo = once((r) => {
  r.git("init", "-q", "-b", "main", "--template=");
  r.git("config", "maintenance.auto", "false");
  r.write("skills/hub/SKILL.md", "one\ntwo\nthree\nfour\nfive\nsix\nseven\n");
  r.write("hooks/hooks.json", "{}\n");
  r.write("tests/a.test.cjs", "// a\n");
  r.commit("base");
  r.git("checkout", "-q", "-b", "pr");
}, () => bound(temp()));

const body = (...lines) => ["## What", "", "A change.", "", "## Verification", "", ...lines, "", "## Checklist", "", "- [x] One concern."].join("\n");

test("a pull request that changes nothing under skills/ or hooks/ passes without a sandbox run", () => {
  const r = repo();
  r.write("tests/a.test.cjs", "// a changed\n");
  r.commit("tests only");
  const res = r.start(body("`node --test` → pass"));
  assert.strictEqual(res.code, 0, res.out);
  assert.match(res.out, /no sandbox run is needed/);
});

test("a change that is not risky passes without a part, and its run waits for the release", () => {
  for (const rel of ["skills/hub/SKILL.md", "skills/hub/scripts/preflight.cjs", "canary/skills/hub/templates/dashboard.html", "canary/.claude-plugin/plugin.json"]) {
    const r = repo();
    r.write(rel, "changed\n");
    r.commit(`change ${rel}`);
    for (const text of [body("`node --test` → pass"), ""]) {
      const res = r.run(text);
      assert.strictEqual(res.code, 0, res.out);
      assert.ok(res.out.includes(rel), `the output does not name ${rel}: ${res.out}`);
      assert.match(res.out, /its body names no run: the run waits for the next release of this channel\. Run it before the merge all the same when one of the five points/);
    }
  }
});

test("a change to what is always risky fails without a Sandbox run part, and says what to add", () => {
  for (const rel of [ALLOW, "hooks/hooks.json"]) {
    const r = repo();
    r.write(rel, "changed\n");
    r.commit(`change ${rel}`);
    const res = r.run(body("`node --test` → pass"));
    assert.strictEqual(res.code, 1, res.out);
    assert.ok(res.out.includes(rel), `the output does not name ${rel}: ${res.out}`);
    assert.match(res.out, /It needs a run before the merge: it changes what is always risky/);
    assert.match(res.out, /### Sandbox run/);
    assert.match(res.out, /Ran on: /);
  }
});

test("a Sandbox run part inside an HTML comment, as the template leaves it, does not count", () => {
  const r = repo();
  r.write(ALLOW, "changed\n");
  const head = r.commit("change");
  const res = r.run(body("<!--", "### Sandbox run", `Ran on: ${head}`, "What the hub did.", "-->"));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /### Sandbox run/);
});

test("the part must name a full commit hash and say what the hub did", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  const head = r.commit("change");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${head.slice(0, 7)}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /full 40-character/);
  res = r.run(body("### Sandbox run", "", `Ran on: ${head}`));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /what the hub did/);
});

test("the part that names the head passes, with CRLF line ends and the hash in backticks too", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const head = r.commit("change");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${head}`, "The hub opened the PR and merged it."));
  assert.strictEqual(res.code, 0, res.out);
  assert.ok(res.out.includes(head), res.out);
  res = r.run(body("### Sandbox run", "", `Ran on: \`${head}\``, "The hub merged it.").replace(/\n/g, "\r\n"));
  assert.strictEqual(res.code, 0, res.out);
});

test("a clean rebase onto a newer main keeps the run valid", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const ran = r.commit("change");
  r.git("checkout", "-q", "main");
  r.write("skills/hub/SKILL.md", "ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n");
  r.write("skills/hub/references/new.md", "new\n");
  r.commit("main moves");
  r.git("checkout", "-q", "pr");
  r.git("rebase", "-q", "main");
  assert.notStrictEqual(r.git("rev-parse", "HEAD"), ran);
  const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("a change under skills/ pushed after the run needs a new run", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const ran = r.commit("change");
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nFIVE\nsix\nseven\n");
  const head = r.commit("a fix after the run");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /differ/);
  assert.match(res.out, /run the hub again/);
  // By a name as by a hash: a branch that moved is judged where it is now, and not as it was when git was asked of it before.
  for (const [to, code] of [[ran, 0], [head, 1]]) {
    r.git("branch", "-f", "moves", to);
    assert.strictEqual(r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."), r.at("main"), "moves").code, code, "a branch that moved");
  }
  // A second line naming the new head is enough; the stale one stays as history.
  res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, `Ran on: ${head}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("a change outside skills/ and hooks/ after the run keeps the run valid", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  const ran = r.commit("change");
  r.write("tests/a.test.cjs", "// a test for it\n");
  r.commit("a test after the run");
  const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("a commit that cannot be found, or that is on main, does not count", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  r.commit("change");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${"a".repeat(40)}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /not found/);
  res = r.run(body("### Sandbox run", "", `Ran on: ${r.git("rev-parse", "main")}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /differ/);
});

test("the check refuses to judge without the base and the head", () => {
  const r = repo();
  const res = r.start(body("x"), "", "");
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /BASE_SHA/);
  const said = [];
  assert.strictEqual(main({ GITHUB_ACTIONS: "true" }, (line) => said.push(line)), 1);
  assert.match(said.join("\n"), /^::error title=sandbox::BASE_SHA/, "in GitHub Actions the failure is marked for its page");
});

test("a line moved after the run, or a change of spaces only, needs a new run", () => {
  for (const [ran, after] of [
    ["one\ntwo\nNEW step\nthree\nfour\nfive\nsix\nseven\n", "one\ntwo\nthree\nfour\nfive\nNEW step\nsix\nseven\n"],
    ["one\ntwo\nnever merge it\nfour\nfive\nsix\nseven\n", "one\ntwo\nnevermerge it\nfour\nfive\nsix\nseven\n"],
  ]) {
    const r = repo();
    r.write("skills/hub/SKILL.md", ran);
    const named = r.commit("the change the hub ran");
    r.write("skills/hub/SKILL.md", after);
    r.commit("after the run");
    const res = r.run(body("### Sandbox run", "", `Ran on: ${named}`, "The hub merged it."));
    assert.strictEqual(res.code, 1, res.out);
    assert.match(res.out, /differ/);
  }
});

test("a merge of main into the pull request, and a rebase over an edit next to the change, keep the run valid", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const ran = r.commit("change");
  r.git("checkout", "-q", "main");
  // Within the three lines of context a patch carries, but not next to the change, so git merges it.
  r.write("skills/hub/SKILL.md", "ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n");
  r.commit("main edits a line near the change");
  r.git("checkout", "-q", "pr");
  r.git("merge", "-q", "--no-edit", "main");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
  r.git("reset", "-q", "--hard", ran);
  r.git("rebase", "-q", "main");
  res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("a run whose change conflicts with the pull request's base, or that shares no history with it, does not count", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const ran = r.commit("change");
  r.git("checkout", "-q", "main");
  r.write("skills/hub/SKILL.md", "one\ntwo\nthree, said otherwise\nfour\nfive\nsix\nseven\n");
  r.commit("main rewrites the same line");
  r.git("checkout", "-q", "pr");
  r.git("rebase", "-q", "-X", "theirs", "main");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /conflict/);
  r.git("checkout", "-q", "--orphan", "lone");
  r.git("rm", "-q", "-r", "-f", ".");
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const lone = r.commit("no shared history");
  r.git("checkout", "-q", "pr");
  res = r.run(body("### Sandbox run", "", `Ran on: ${lone}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /shares no history/);
  assert.doesNotMatch(res.out, /at .*\.cjs:\d+/, "the script threw instead of saying why");
});

// A pull request stacked on a parent that merged as squash commits, and the run of the commit it had before. Each step
// changes lines of one file by their word. "parents" and "own" are the commits the hub ran, "squash" is what main got,
// and "head" is what the pull request changes on top of it now. Its own line is next to the parent's, so git cannot lay
// the run's commits over main without a conflict.
function stacked({ root = "", parents = [{ three: "THREE" }], squash = parents, own = [{ four: "FOUR" }], head = Object.assign({}, ...own), release = false }) {
  const r = repo();
  const file = `${root}skills/hub/SKILL.md`;
  let now = {};
  const step = (change, msg) => {
    now = { ...now, ...change };
    r.write(file, ["one", "two", "three", "four", "five", "six", "seven"].map((word) => `${now[word] ?? word}\n`).join(""));
    return r.commit(msg);
  };
  r.git("checkout", "-q", "main");
  if (root) step({}, "the preview's file");
  r.git("checkout", "-q", "-B", "pr");
  const ends = parents.map((change) => step(change, "the parent's commit"));
  if (release) r.write("skills/hub/VERSION", "1.2.3");
  const ran = own.map((change) => step(change, "its own commit")).pop();
  r.git("checkout", "-q", "main");
  now = {};
  for (const change of squash) step(change, "main");
  r.git("checkout", "-q", "-B", "pr");
  if (release) r.write("skills/hub/VERSION", "1.2.3");
  step(head, "its own change, rebased");
  return { ends, ran, res: r.run(body(`### ${root ? "Canary sandbox run" : "Sandbox run"}`, "", `Ran on: ${ran}`, "The hub merged it.")) };
}

test("a run of a stacked pull request stays valid once its parent merged as a squash commit", () => {
  for (const [name, how] of Object.entries({
    "one parent": {},
    "one parent, in the preview": { root: "canary/" },
    "a parent of two commits": { parents: [{ three: "half done" }, { three: "THREE" }], squash: [{ three: "THREE" }] },
    "a chain of two parents": { parents: [{ two: "TWO" }, { three: "THREE" }] },
    "a parent that changed another line before its merge": { squash: [{ three: "THREE", seven: "SEVEN" }] },
  })) {
    const { ends, res } = stacked(how);
    assert.strictEqual(res.code, 0, `${name}: ${res.out}`);
    // The reader sees which commits were left out of the comparison.
    assert.ok(res.out.includes(`once its commits up to ${ends.at(-1)} are taken off, which the base branch already holds: passed.`), `${name}: ${res.out}`);
  }
});

test("a run of a stacked pull request does not count when its own change differs, or when the base lacks what its parent brought", () => {
  for (const [name, reason, how] of [
    ["a line changed after the run", /differ/, { head: { four: "FOUR", six: "SIX" } }],
    ["a space changed after the run", /differ/, { head: { four: "FOUR " } }],
    ["a parent that never merged", /differ/, { squash: [] }],
    ["a parent that main reverted", /differ/, { squash: [{ three: "THREE" }, { three: "three" }] }],
    ["a parent that merged with another text", /conflict/, { squash: [{ three: "THREE, said otherwise" }] }],
    ["a parent that main took back in part", /conflict/, { parents: [{ two: "TWO", three: "THREE" }], squash: [{ two: "TWO", three: "THREE" }, { two: "two" }] }],
    // The hub ran without the parent's sixth line, which the head holds again: the commits up to the first own one are on main too.
    ["an own commit dropped after the run, which took a parent's line back", /differ/, { parents: [{ two: "TWO", six: "SIX" }], own: [{ six: "six" }, { three: "THREE" }], head: { three: "THREE" } }],
    ["a release, which names a run of its head's files", /a release names a run/, { squash: [{ three: "THREE", seven: "SEVEN" }], release: true }],
  ]) {
    const { res } = stacked(how);
    assert.strictEqual(res.code, 1, `${name}: ${res.out}`);
    assert.match(res.out, reason, name);
  }
});

test("a release names a run of its head's files: the same version change on an older base does not count", () => {
  const r = repo();
  r.git("checkout", "-q", "main");
  r.write("skills/hub/VERSION", "0.1.0\n");
  r.commit("a version on main");
  r.git("checkout", "-q", "-B", "pr");
  r.write("skills/hub/VERSION", "0.2.0\n");
  const ran = r.commit("release 0.2.0");
  let res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub ran the release branch."));
  assert.strictEqual(res.code, 0, res.out);
  r.git("checkout", "-q", "main");
  r.write("skills/hub/references/merging.md", "a rule that changed on main\n");
  r.commit("main moves under skills/");
  r.git("checkout", "-q", "pr");
  r.git("rebase", "-q", "main");
  res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub ran the release branch."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /a release names a run/);
  res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, `Ran on: ${r.git("rev-parse", "HEAD")}`, "The hub ran it again."));
  assert.strictEqual(res.code, 0, res.out);
});

// The run of the last pull request before a release ran every line of the release but the version's. The files of each
// channel that hold its version, as a release leaves them: the packager writes the preview's into its manifest and pages.
const CODEX = "canary/.codex-plugin/plugin.json", forCodex = (version, hooks = {}) => JSON.stringify({ name: "vera-canary", version, hooks }, null, 2) + "\n";
const versioned = (root, v) => ({
  [`${root}skills/hub/VERSION`]: `${v}\n`,
  [`${root}skills/hub/templates/sync.cjs`]: `// the sync\nconst OWN_VERSION = "${v}";\nconst other = "1.0.0";\n`,
  ...(root && { "canary/.claude-plugin/plugin.json": `{\n  "name": "vera-canary",\n  "version": "${v}",\n  "description": "The preview"\n}\n`,
    [CODEX]: forCodex(v),
    ...Object.fromEntries(["dashboard", "walkthrough", "doc"].map((page) => [`canary/skills/hub/templates/${page}.html`, `<body>\n<div id="vc"><a><span>PREVIEW ${v}</span></a></div>\n<p>1.0.0</p>\n`])) }),
});

test("a release may name a run on a commit that differs from its head only in the version, in each channel", () => {
  for (const [root, heading] of [["", "Sandbox run"], ["canary/", "Canary sandbox run"]]) {
    const r = repo();
    r.git("checkout", "-q", "main");
    r.put(versioned(root, "1.0.0"));
    r.write(`${root}skills/hub/SKILL.md`, "the last pull request before the release\n");
    const ran = r.commit("Change the skill (#12)");
    r.git("checkout", "-q", "-B", "pr");
    const release = versioned(root, "1.1.0"), run = () => r.run(body(...evidence(heading, ran)));
    r.put(release);
    r.commit("Release 1.1.0");
    const res = run();
    assert.strictEqual(res.code, 0, `${heading}: ${res.out}`);
    assert.match(res.out, new RegExp(`on ${ran}, holds the same files there but for the version: passed`), heading);
    // One more line, in each file that holds the version and in one that holds none.
    const more = { ...Object.fromEntries(Object.entries(release).map(([file, text]) => [file, text.replace(/1\.0\.0|$/, "1.1.0")])), [`${root}skills/hub/SKILL.md`]: "changed with the release\n" };
    for (const [file, text] of Object.entries(more)) {
      r.write(file, text);
      r.commit("One more line");
      fails(run(), /a release names a run of the files its head holds in this channel, and these differ in more than the version\./, `${heading}, ${file}`);
      r.git("reset", "-q", "--hard", "HEAD~1");
    }
    r.git("update-index", "--chmod=+x", `${root}skills/hub/VERSION`);
    r.git("commit", "-q", "-m", "A mode");
    fails(run(), /differ in more than the version/, `${heading}, a mode`);
  }
});

test("the body comes from the event file when PR_BODY is not set, and an empty body has no part", () => {
  const r = repo();
  r.write(ALLOW, "changed\n");
  const head = r.commit("change");
  let res = r.start({ event: { pull_request: { body: null } } });
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /no "### Sandbox run" part/);
  res = r.start({ event: { pull_request: { body: body("### Sandbox run", `Ran on: ${head}`, "The hub merged it.") } } });
  assert.strictEqual(res.code, 0, res.out);
});

test("a part GitHub hides behind an unclosed comment does not count, and a level 4 heading inside the part does not end it", () => {
  const r = repo();
  r.write(ALLOW, "changed\n");
  const head = r.commit("change");
  let res = r.run(body("<!-- a note never closed", "### Sandbox run", `Ran on: ${head}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.strictEqual(r.run(body("<!-- a note never closed", "", "### Sandbox run", `Ran on: ${head}`, "The hub merged it.")).code, 1, "a blank line does not end a comment that opens a line");
  res = r.run(body("### Sandbox run", `Ran on: ${head}`, "#### What the hub printed", "merged #12"));
  assert.strictEqual(res.code, 0, res.out);
});

test("a commit the clone lacks is fetched from origin before it is judged", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  r.commit("change");
  const origin = fs.mkdtempSync(path.join(os.tmpdir(), "vera-sandboxcheck-origin-"));
  made.push(origin);
  execFileSync("git", ["clone", "-q", "--bare", r.dir, origin], { env: { ...process.env, ...gitEnv } });
  // The run's commit lives only on origin: another clone pushes it, and this one never fetched it.
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "vera-sandboxcheck-other-"));
  made.push(other);
  execFileSync("git", ["clone", "-q", "-b", "pr", origin, other], { env: { ...process.env, ...gitEnv } });
  const og = (...args) => execFileSync("git", args, { cwd: other, encoding: "utf8", env: { ...process.env, ...gitEnv } }).trim();
  og("commit", "-q", "--allow-empty", "-m", "the commit the hub ran, pushed elsewhere");
  const ran = og("rev-parse", "HEAD");
  og("push", "-q", "origin", "HEAD:refs/heads/run");
  r.git("remote", "add", "origin", origin);
  assert.throws(() => r.git("cat-file", "-e", ran));
  const named = body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it.");
  assert.strictEqual(bound(other).run(named, r.at("main"), r.at("HEAD")).code, 0, "the clone that made the commit holds it");
  const res = r.run(named);
  assert.strictEqual(res.code, 0, res.out);
  assert.strictEqual(r.git("cat-file", "-t", ran), "commit", "it was fetched, whatever was known of it from the other clone");
});

test("a clean rebase over main's rename of the file, or over the same delete or add on main, keeps the run valid", () => {
  const cases = {
    "main renames the file the change edits": (r) => {
      r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
      const ran = r.commit("change");
      r.git("checkout", "-q", "main");
      r.git("mv", "skills/hub/SKILL.md", "skills/hub/GUIDE.md");
      r.commit("main renames it");
      return ran;
    },
    "both delete the same file": (r) => {
      r.git("rm", "-q", "hooks/hooks.json");
      const ran = r.commit("change deletes it");
      r.git("checkout", "-q", "main");
      r.git("rm", "-q", "hooks/hooks.json");
      r.commit("main deletes it too");
      return ran;
    },
    "both add the same file": (r) => {
      r.write("skills/hub/references/new.md", "the same text\n");
      r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
      const ran = r.commit("change adds it");
      r.git("checkout", "-q", "main");
      r.write("skills/hub/references/new.md", "the same text\n");
      r.commit("main adds it too");
      return ran;
    },
  };
  for (const [name, make] of Object.entries(cases)) {
    const r = repo();
    const ran = make(r);
    r.git("checkout", "-q", "pr");
    r.git("rebase", "-q", "main");
    const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
    assert.strictEqual(res.code, 0, `${name}: ${res.out}`);
  }
});

test("a mode, a link target, or a binary file changed after the run needs a new run", () => {
  const cases = {
    "mode": (r) => { fs.chmodSync(path.join(r.dir, "skills/hub/run.cjs"), 0o755); },
    "link": (r) => { fs.unlinkSync(path.join(r.dir, "skills/hub/latest")); fs.symlinkSync("run.cjs", path.join(r.dir, "skills/hub/latest")); },
    "binary": (r) => { fs.writeFileSync(path.join(r.dir, "skills/hub/icon.bin"), Buffer.from([0, 1, 2, 4])); },
  };
  for (const [name, change] of Object.entries(cases)) {
    const r = repo();
    r.write("skills/hub/run.cjs", "// run\n");
    fs.symlinkSync("VERSION", path.join(r.dir, "skills/hub/latest"));
    fs.writeFileSync(path.join(r.dir, "skills/hub/icon.bin"), Buffer.from([0, 1, 2, 3]));
    const ran = r.commit("change");
    change(r);
    r.commit(`the ${name} after the run`);
    const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
    assert.strictEqual(res.code, 1, `${name}: ${res.out}`);
    assert.match(res.out, /differ/, name);
  }
});

test("a run on a newer main than the head's fork point keeps the run valid", () => {
  const r = repo();
  r.git("checkout", "-q", "main");
  r.write("skills/hub/references/other.md", "main moves\n");
  r.commit("main moves");
  r.git("checkout", "-q", "-b", "ran-copy");
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  const ran = r.commit("the change, rebased onto the newer main before the run");
  r.git("checkout", "-q", "pr");
  r.write("skills/hub/SKILL.md", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\n");
  r.commit("the same change, still on the older main");
  const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("a folder named Skills counts as skills, a head the clone lacks is fetched, and a hash named twice is judged once", () => {
  const r = repo();
  // Through the index, since a case-insensitive file system would write Skills/ into the skills/ folder.
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: r.dir, encoding: "utf8", input: "a folder a case-insensitive checkout merges into skills/\n", env: { ...process.env, ...gitEnv } }).trim();
  r.git("update-index", "--add", "--cacheinfo", `100644,${blob},Skills/hub/Scripts/allow.cjs`);
  r.git("commit", "-q", "-m", "change");
  const head = r.git("rev-parse", "HEAD");
  let res = r.run(body("`node --test` → pass"));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /Skills\/hub\/Scripts\/allow\.cjs/);
  res = r.run(body("### Sandbox run", `Ran on: ${"b".repeat(40)}`, `Ran on: ${"b".repeat(40)}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.strictEqual(res.out.split("b".repeat(40)).length - 1, 1, `the hash is judged twice: ${res.out}`);
  // The head lives only on origin: the event names it, and this clone never fetched it.
  const origin = fs.mkdtempSync(path.join(os.tmpdir(), "vera-sandboxcheck-origin-"));
  made.push(origin);
  execFileSync("git", ["clone", "-q", "--bare", r.dir, origin], { env: { ...process.env, ...gitEnv } });
  r.git("remote", "add", "origin", origin);
  r.git("reset", "-q", "--hard", "main");
  r.git("reflog", "expire", "--expire=now", "--all");
  r.git("gc", "-q", "--prune=now");
  assert.throws(() => r.git("cat-file", "-e", head));
  res = r.start(body("### Sandbox run", `Ran on: ${head}`, "The hub merged it."), r.git("rev-parse", "main"), head);
  assert.strictEqual(res.code, 0, res.out);
});

test("a comment opened inside a line is text, a part inside a code block is not a part, and output in a code block says what the hub did", () => {
  const r = repo();
  r.write(ALLOW, "changed\n");
  const head = r.commit("change");
  let res = r.run(body("The template's `<!--` marks stay.", "", "### Sandbox run", `Ran on: ${head}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
  res = r.run(body("```", "### Sandbox run", `Ran on: ${head}`, "The hub merged it.", "```"));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /no "### Sandbox run" part/);
  res = r.run(body("### Sandbox run", `Ran on: ${head}`, "```text", "## merged #12", "```"));
  assert.strictEqual(res.code, 0, res.out);
});

test("an event file that cannot be read fails the check with a message, not a stack trace", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  r.commit("change");
  const env = { ...scriptEnv, BASE_SHA: r.git("rev-parse", "main"), HEAD_SHA: r.git("rev-parse", "HEAD"),
    GITHUB_EVENT_PATH: path.join(r.dir, "no-such-event.json") };
  const res = spawnSync(process.execPath, [script], { cwd: r.dir, encoding: "utf8", env });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /The body cannot be read: the event file .* cannot be read/);
  assert.strictEqual(res.stderr, "");
});

test("a heading indented up to three spaces or closed with hashes starts the part, and a comment opened inside a line hides what follows up to a blank line", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  const head = r.commit("change");
  for (const heading of ["  ### Sandbox run", "### Sandbox run ###"]) {
    const res = r.run(body(heading, `Ran on: ${head}`, "The hub merged it."));
    assert.strictEqual(res.code, 0, `${heading}: ${res.out}`);
  }
  let res = r.run(body("### Sandbox run", "A note <!--", `Ran on: ${head}`, "-->", "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /names no commit/);
  res = r.run(body("### Sandbox run", "A note <!--", "", `Ran on: ${head}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("a conflict outside skills/ and hooks/ does not stop a run whose change there still matches", () => {
  const r = repo();
  r.write("skills/hub/a.md", "one\ntwo\nthree\nfour\nfive\n");
  r.git("checkout", "-q", "main");
  r.write("skills/hub/a.md", "one\ntwo\nthree\nfour\nfive\n");
  r.commit("a file under skills/");
  r.git("checkout", "-q", "-B", "pr");
  r.git("mv", "skills/hub/a.md", "docs-a.md");
  r.write("docs-a.md", "one\ntwo\nTHREE moved out\nfour\nfive\n");
  const ran = r.commit("the change moves the file out of skills/ and edits it");
  r.git("checkout", "-q", "main");
  r.write("skills/hub/a.md", "one\ntwo\nthree, said on main\nfour\nfive\n");
  r.commit("main edits the same line");
  r.git("checkout", "-q", "pr");
  assert.throws(() => r.git("rebase", "-q", "main"), "the rebase was meant to conflict in docs-a.md");
  r.write("docs-a.md", "one\ntwo\nTHREE moved out\nfour\nfive\n");
  r.git("add", "docs-a.md");
  r.git("-c", "core.editor=true", "rebase", "--continue");
  const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
});

test("when more than ten commits are named, the output says that only ten were judged", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  r.commit("change");
  const named = Array.from({ length: 11 }, (_, i) => `Ran on: ${(i + 10).toString(16).repeat(40).slice(0, 40)}`);
  const res = r.run(body("### Sandbox run", ...named, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /Only the first 10 of the 11 commits named were judged\./);
});

const evidence = (heading, hash) => [`### ${heading}`, `Ran on: ${hash}`, "The hub resumed. No workers started."];

test("risky Canary runtime changes require visible Canary evidence, not a Stable run or the template", () => {
  // The last one keeps the preview's hooks out of Codex: a change to it asks for a real run (#985). That it names no hook, tests/canary.test.cjs holds.
  for (const file of ["Canary/Skills/hub/Scripts/allow.cjs", "canary/hooks/hooks.json", "canary/.codex-plugin/plugin.json"]) {
    const r = repo();
    r.write(file, "preview");
    const head = r.commit("package");
    const missing = r.run(body(...evidence("Sandbox run", head), "<!--", ...evidence("Canary sandbox run", head), "-->"));
    assert.strictEqual(missing.code, 1, file);
    assert.match(missing.out, /### Canary sandbox run/);
    assert.strictEqual(r.run(body(...evidence("Canary sandbox run", head))).code, 0, file);
  }
});

// The packager copies a shared script as it is: the run of the Stable part ran the same bytes.
test("the Stable run stands for Canary files that are the root files the pull request changes, and for no other", () => {
  const r = repo();
  r.write(ALLOW, "shared");
  r.write(`canary/${ALLOW}`, "shared");
  r.write("skills/hub/gone", "");
  r.write("canary/skills/hub/gone", "");
  const first = r.commit("shared");
  const stable = evidence("Sandbox run", first);
  const preview = evidence("Canary sandbox run", first);
  const stood = r.run(body(...stable));
  assert.strictEqual(stood.code, 0, stood.out);
  assert.match(stood.out, /changes 2 file\(s\) of the packaged preview, each the same as the root file it changes: "### Sandbox run" stands for them\.\n/);
  assert.strictEqual(r.run(body(...stable, ...preview)).code, 0, "a part of its own is judged as before");
  assert.strictEqual(r.run(body(...stable, "### Canary sandbox run", "Not run.")).code, 1, "a part that is there names a run");
  const none = r.run(body("Tests passed."));
  assert.strictEqual(none.code, 1, none.out);
  assert.match(none.out, /"### Sandbox run" stands for them once it passes\./);
  assert.strictEqual((none.out.match(/::error|It needs a run before the merge/g) || []).length, 1, "one failure, for Stable");
  assert.strictEqual(r.run(body(...preview)).code, 1, "the Canary run does not stand for Stable");
  // Both copies deleted are the same too.
  r.git("rm", "-q", "skills/hub/gone", "canary/skills/hub/gone");
  const gone = r.commit("both gone");
  assert.strictEqual(r.run(body(...evidence("Sandbox run", gone))).code, 0);
  // A Canary file that differs from the root's needs its own run, and the Stable run still holds.
  r.write(`canary/${ALLOW}`, "changed");
  const next = r.commit("preview only");
  const differs = r.run(body(...evidence("Sandbox run", gone)));
  assert.strictEqual(differs.code, 1, differs.out);
  assert.match(differs.out, /no "### Canary sandbox run" part/);
  assert.strictEqual(r.run(body(...evidence("Sandbox run", gone), ...preview)).code, 1, "the Canary run came before the edit");
  assert.strictEqual(r.run(body(...evidence("Sandbox run", gone), ...evidence("Canary sandbox run", next))).code, 0);
});

test("a Canary file the root already held, a file of the preview alone, and a promotion keep the Canary part", () => {
  const unchanged = repo();
  unchanged.git("checkout", "-q", "main");
  unchanged.write(ALLOW, "shared");
  unchanged.commit("the root file is on main");
  unchanged.git("checkout", "-q", "-B", "pr");
  unchanged.write(`canary/${ALLOW}`, "shared");
  unchanged.commit("the copy alone");
  assert.match(unchanged.run(body("Tests passed.")).out, /no "### Canary sandbox run" part/);
  for (const [name, change] of [["a file of the preview alone", (r) => r.write("canary/hooks/only.cjs", "x")], ["a promotion", (r) => r.write("tools/canary/profile.json", "{}")]]) {
    const r = repo();
    r.write(ALLOW, "shared");
    r.write(`canary/${ALLOW}`, "shared");
    change(r);
    const res = r.run(body(...evidence("Sandbox run", r.commit(name))));
    assert.strictEqual(res.code, 1, name);
    assert.match(res.out, /no "### Canary sandbox run" part/, name);
  }
});

// The packager lays an experiment's patch over the root file: the preview's copy differs from the root's on the patch's
// lines, and a shared change lands in both. `lines` are the words of the root file; the preview's holds two lines more.
const WORDS = ["one", "two", "three", "four", "five", "six", "seven"];
const shared = (change = {}, preview = {}) => {
  const text = (now) => WORDS.map((word) => `${now[word] ?? word}\n`).join("");
  return { [ALLOW]: text(change), [`canary/${ALLOW}`]: text({ two: "two\nthe experiment's line", six: "six, as the experiment has it", ...change, ...preview }) };
};
const onMain = once((r) => {
  r.git("checkout", "-q", "main");
  r.put(shared());
  r.commit("both copies on main");
  r.git("checkout", "-q", "-B", "pr");
});
// A pull request from a main that holds both copies: `change` are the words it changes in both, `preview` in the preview's alone.
const copies = (change, preview, also = () => {}) => {
  const r = onMain();
  r.put(shared(change, preview));
  also(r);
  return { ...r, head: r.commit("a shared change") };
};

test("the Stable run stands for a Canary file that an experiment patches on other lines, when it takes the same change as its root file", () => {
  for (const [name, change] of [["a line changed", { four: "FOUR" }], ["a line added and one taken out", { one: "one\nnew", four: "" }], ["two places", { one: "ONE", four: "FOUR" }]]) {
    const r = copies(change);
    const res = r.run(body(...evidence("Sandbox run", r.head)));
    assert.strictEqual(res.code, 0, `${name}: ${res.out}`);
    assert.match(res.out, /changes 1 file\(s\) of the packaged preview, each the same as the root file it changes or changed by the same lines as that file: "### Sandbox run" stands for them\.\n/, name);
    const none = r.run(body("Tests passed."));
    fails(none, /"### Sandbox run" stands for them once it passes\./, `${name}, without the Stable part`);
    assert.strictEqual((none.out.match(/::error|It needs a run before the merge/g) || []).length, 1, "one failure, for Stable");
    assert.strictEqual(r.run(body(...evidence("Sandbox run", r.head), ...evidence("Canary sandbox run", r.head))).code, 0, "a part of its own is judged as before");
    fails(r.run(body(...evidence("Sandbox run", r.head), "### Canary sandbox run", "Not run.")), /names no commit/, "a part that is there names a run");
  }
  // Beside a file that is the root's byte for byte.
  const both = copies({ four: "FOUR" }, {}, (r) => { r.write("skills/hub/scripts/prune.cjs", "shared"); r.write("canary/skills/hub/scripts/prune.cjs", "shared"); });
  assert.strictEqual(both.run(body(...evidence("Sandbox run", both.head))).code, 0);
});

test("a Canary file whose change differs from its root file's, or whose changed lines an experiment's patch touches, keeps the Canary part", () => {
  for (const [name, change, preview, also] of [
    ["another word in the preview", { four: "FOUR" }, { four: "FOUR, said otherwise" }],
    ["a space more in the preview", { four: "FOUR" }, { four: "FOUR " }],
    ["one more place in the preview", { four: "FOUR" }, { seven: "SEVEN" }],
    ["one place less in the preview", { one: "ONE", four: "FOUR" }, { four: "four" }],
    ["a line the patch changed, which the pull request changes", { six: "SIX" }, { six: "SIX" }],
    ["a line beside the patch's new line, taken out with it", { two: "" }, { two: "" }],
    ["the same lines at another place", { three: "moved", five: "five" }, { three: "three", five: "moved" }],
    ["a mode", { four: "FOUR" }, {}, (r) => fs.chmodSync(path.join(r.dir, `canary/${ALLOW}`), 0o755)],
    ["a file of the preview alone beside it", { four: "FOUR" }, {}, (r) => r.write("canary/hooks/only.cjs", "x")],
    ["a promotion", { four: "FOUR" }, {}, (r) => r.write("tools/canary/profile.json", "{}")],
  ]) {
    const r = copies(change, preview, also);
    fails(r.run(body(...evidence("Sandbox run", r.head))), /no "### Canary sandbox run" part/, name);
    assert.strictEqual(r.run(body(...evidence("Sandbox run", r.head), ...evidence("Canary sandbox run", r.head))).code, 0, `${name}, with its own run`);
  }
  // The same change to the preview's copy alone: the root file ran in no hub with it.
  const alone = copies({ four: "FOUR" }, {}, (r) => r.write(ALLOW, shared()[ALLOW]));
  fails(alone.run(body("Tests passed.")), /no "### Canary sandbox run" part/, "the root file unchanged");
});

// AGENTS.md lets a reviewer skip the files of the preview that GitHub folds by a line of this check (#732): the line it
// quotes is the one the check prints, and where it prints none, the reviewer reads them.
test("the check prints the line AGENTS.md quotes where the preview repeats the root files, and only there", () => {
  const rule = fs.readFileSync(path.join(__dirname, "..", "AGENTS.md"), "utf8").split("\n").find((line) => line.includes("folded does not mean checked"));
  assert.ok(rule, "AGENTS.md has no rule for the folded files");
  // What the rule quotes of the output: the code with a space in it.
  const quoted = rule.split("`").filter((text, i) => i % 2 && text.includes(" ")).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("<n>", "\\d+"));
  assert.strictEqual(quoted.length, 2, `the rule quotes the line's beginning and how it may go on: ${rule}`);
  const [begins, goesOn] = quoted, line = new RegExp(`^${begins}`, "m");
  const change = { four: "FOUR" }, own = (r) => body(...evidence("Sandbox run", r.head));
  const same = (r) => { r.write("skills/hub/scripts/prune.cjs", "shared"); r.write("canary/skills/hub/scripts/prune.cjs", "shared"); };
  const alike = repo();
  same(alike);
  assert.match(alike.run(body(...evidence("Sandbox run", alike.commit("a shared script")))).out, new RegExp(`^${begins}: `, "m"), "the root files byte for byte");
  const lines = copies(change);
  assert.match(lines.run(own(lines)).out, new RegExp(`^${begins} ${goesOn}: `, "m"), "changed by the same lines");
  // Files that repeat, and no line: the rule names each of these cases.
  for (const [name, preview, also] of [["one file that does not repeat", {}, (r) => { same(r); r.write("canary/hooks/only.cjs", "x"); }],
    ["an experiment's lines that moved", { two: "two", three: "three\nthe experiment's line" }], ["a changed profile", {}, (r) => r.write("tools/canary/profile.json", "{}")]]) {
    const r = copies(change, preview, also);
    assert.doesNotMatch(r.run(own(r)).out, line, name);
  }
  assert.doesNotMatch(lines.run(body(...evidence("Sandbox run", lines.head), ...evidence("Canary sandbox run", lines.head))).out, line, "a part of its own in the body");
  // The packager copies the licence too, which is no part of what runs: the check does not count it.
  const licence = copies(change, {}, (r) => { r.write("LICENSE", "new"); r.write("canary/LICENSE", "other"); });
  assert.match(licence.run(own(licence)).out, /changes 1 file\(s\) of the packaged preview/, "canary/LICENSE is not counted");
  // With a changed patch the check prints the line although the preview's diff says something of its own: of the packager's
  // inputs it reads the profile alone. So the rule does not go by the line there.
  const patch = (r) => r.write("tools/canary/view-settings.patch", "changed");
  for (const [name, now, preview] of [["an experiment's line that lands behind a new return", { two: "two\nreturn" }, { two: "two\nreturn\nthe experiment's line" }],
    ["an experiment's lines dropped", change, { two: "two", six: "six" }]]) {
    const r = copies(now, preview, patch);
    assert.match(r.run(own(r)).out, line, name);
  }
  assert.ok(rule.includes("A reviewer may skip them only where the pull request changes neither a file under `tools/canary/` nor `tools/package-canary.cjs`, and "), "the rule lets a reviewer skip the files by the line alone, also where a patch changed");
});

// Three pull requests stacked on one another, #1 under #2 under #3, each one line of the same file, and one hub that ran
// the tip. Returns the head of each and a run of the check for the one asked, whose base is main unless `on` names another.
const inWords = (now) => WORDS.map((word) => `${now[word] ?? word}\n`).join("");
const threeStacked = once((r, root, file) => {
  r.git("checkout", "-q", "main");
  if (root) { r.write(file, inWords({})); r.commit("the preview's file on main"); }
  r.git("checkout", "-q", "-B", "pr");
  return { heads: [{ one: "ONE" }, { one: "ONE", four: "FOUR" }, { one: "ONE", four: "FOUR", seven: "SEVEN" }].map((now, k) => { r.write(file, inWords(now)); return r.commit(`#${k + 1}`); }) };
});
const stack = (root = "") => {
  const file = `${root}skills/hub/SKILL.md`, r = threeStacked(root, file);
  const heading = root ? "Canary sandbox run" : "Sandbox run";
  return { ...r, file, text: inWords, tip: r.heads[2], heading, check: (head, ...lines) => r.run(body(`### ${heading}`, ...lines, "One hub ran the three together."), r.git("rev-parse", "main"), head) };
};

test("a run of several pull requests together stands for each one whose changes the commit holds, when the part names the others", () => {
  for (const root of ["", "canary/"]) {
    const s = stack(root);
    for (const [k, others] of [[0, "#2, #3"], [1, "#1 and #3"]]) {
      const res = s.check(s.heads[k], `Ran on: ${s.tip}`, `Ran with: ${others}`);
      assert.strictEqual(res.code, 0, `${root}#${k + 1}: ${res.out}`);
      assert.ok(res.out.includes(`on ${s.tip}, holds every change this pull request makes there, beside changes its "Ran with:" line gives to ${others.replace(" and", ",")}: passed.`), res.out);
      assert.match(res.out, /The check compared this pull request's changes alone: a reader checks that the rest of that commit is theirs/);
    }
    // The tip's own run needs no line, and one changes nothing.
    assert.match(s.check(s.tip, `Ran on: ${s.tip}`).out, /holds the same changes there: passed/);
    assert.match(s.check(s.tip, `Ran on: ${s.tip}`, "Ran with: #1, #2").out, /holds the same changes there: passed/);
    // Once #1 merged as a squash commit, #2 is rebased onto main, and its run is still the tip's.
    s.git("checkout", "-q", "main");
    s.write(s.file, s.text({ one: "ONE" }));
    s.commit("#1 (#1)");
    s.git("checkout", "-q", "-B", "pr");
    s.write(s.file, s.text({ one: "ONE", four: "FOUR" }));
    const rebased = s.commit("#2, rebased");
    assert.strictEqual(s.check(rebased, `Ran on: ${s.tip}`, "Ran with: #1, #3").code, 0, `${root}#2 after the merge of #1`);
  }
});

test("a pull request stacked on another's branch keeps its run when the commit under it changed, and the one that changed needs a new run", () => {
  const s = stack();
  // #1 gets a fix after the run, on another line, and #2 is rebased onto it: its own change is as the hub ran it.
  s.git("checkout", "-q", "-B", "parent", s.heads[0]);
  s.write(s.file, s.text({ one: "ONE", six: "SIX" }));
  const parent = s.commit("#1, fixed after the run");
  s.git("checkout", "-q", "-B", "pr");
  s.write(s.file, s.text({ one: "ONE", six: "SIX", four: "FOUR" }));
  const child = s.commit("#2 on the fixed #1");
  const part = (...lines) => body("### Sandbox run", ...lines, "One hub ran the three together.");
  const res = s.run(part(`Ran on: ${s.tip}`, "Ran with: #1, #3"), parent, child);
  assert.strictEqual(res.code, 0, res.out);
  fails(s.run(part(`Ran on: ${s.tip}`), parent, child), /name them under it on a line Ran with/, "without the line");
  fails(s.run(part(`Ran on: ${s.tip}`, "Ran with: #2, #3"), s.git("rev-parse", "main"), parent), /"Ran with:" line does not help: that commit does not hold every change of this pull request as its head has it/, "the pull request that changed");
});

test("a commit that holds more than the pull request does not count without the line, nor one that lacks a change of it or holds it otherwise", () => {
  const s = stack();
  const silent = s.check(s.heads[0], `Ran on: ${s.tip}`);
  fails(silent, /its changes in this channel differ from this pull request's\./, "no line");
  assert.match(silent.out, /That commit holds every change of this pull request, and more: where the rest belongs to other pull requests the hub ran together, name them under it on a line Ran with: #<number>, #<number>\./);
  for (const [name, why, lines] of [
    ["a line that names no pull request", /name them under it on a line Ran with/, ["Ran with: the two above it"]],
    ["numbers without the mark", /name them under it on a line Ran with/, ["Ran with: 2, 3"]],
    ["the line in a code block", /name them under it on a line Ran with/, ["```", "Ran with: #2, #3", "```"]],
    ["the line indented", /name them under it on a line Ran with/, ["    Ran with: #2, #3"]],
  ]) fails(s.check(s.heads[0], `Ran on: ${s.tip}`, ...lines), why, name);
  fails(s.run(body("### Sandbox run", `Ran on: ${s.tip}`, "Ran with: #2, #3"), s.git("rev-parse", "main"), s.heads[0]), /says nothing of what the hub did/, "the two lines alone");
  // A change of #1 made after the run: one more line, another word, a line taken back.
  for (const [name, now] of [["one more line", { one: "ONE", two: "TWO" }], ["another word", { one: "ONE, said otherwise" }], ["a space", { one: "ONE " }]]) {
    s.git("checkout", "-q", "-B", "pr", s.heads[0]);
    s.write(s.file, s.text(now));
    fails(s.check(s.commit(name), `Ran on: ${s.tip}`, "Ran with: #2, #3"), /"Ran with:" line does not help/, name);
  }
  // A commit above it rewrote its line, or took it back: the hub did not run the line as the pull request has it.
  for (const [name, now] of [["rewritten above", { one: "ONE, as #2 has it", four: "FOUR" }], ["taken back above", { four: "FOUR" }]]) {
    s.git("checkout", "-q", "-B", "pr", s.heads[0]);
    s.write(s.file, s.text(now));
    fails(s.check(s.heads[0], `Ran on: ${s.commit(name)}`, "Ran with: #2"), /"Ran with:" line does not help/, name);
  }
  // main itself holds none of it, and a commit of another history is no run of this repo's.
  fails(s.check(s.heads[0], `Ran on: ${s.git("rev-parse", "main")}`, "Ran with: #2"), /"Ran with:" line does not help/, "main");
  s.git("checkout", "-q", "--orphan", "lone");
  s.write(s.file, s.text({ one: "ONE", four: "FOUR" }));
  fails(s.check(s.heads[0], `Ran on: ${s.commit("no shared history")}`, "Ran with: #2"), /shares no history/, "another history");
});

test("a release names a run of its own files, with or without a Ran with line", () => {
  const s = stack();
  s.git("checkout", "-q", "-B", "pr", s.heads[0]);
  s.write("skills/hub/VERSION", "1.2.3");
  const release = s.commit("a release");
  fails(s.check(release, `Ran on: ${s.tip}`, "Ran with: #2, #3"), /a release names a run of the files its head holds/, "a release");
});

test("Canary releases check the actual packaged files, including changes from main", () => {
  const r = repo();
  r.write("canary/skills/hub/VERSION", "1.2.3");
  const ran = r.commit("release");
  r.git("checkout", "-q", "main");
  r.write("canary/hooks/a", "new");
  r.commit("hook");
  r.git("checkout", "-q", "pr");
  r.git("merge", "-q", "main");
  const stale = r.run(body(...evidence("Canary sandbox run", ran)));
  assert.strictEqual(stale.code, 1);
  assert.match(stale.out, /a release names a run/);
  assert.strictEqual(r.run(body(...evidence("Canary sandbox run", r.git("rev-parse", "HEAD")))).code, 0);
});

test("Canary documentation and tooling alone do not require a sandbox", () => {
  const r = repo();
  r.write("canary/README.md", "instructions");
  r.write("tools/package-canary.cjs", "// packaging");
  r.commit("tooling");
  assert.strictEqual(r.run(body("Tests passed.")).code, 0);
});

const PAGE = "skills/hub/templates/dashboard.html";
const later = (heading, why = "one page's look; the release's run opens it.") => [`### ${heading}`, `Run at release: ${why}`];
const BOTH = body(...later("Sandbox run"), ...later("Canary sandbox run"));
const fails = (res, why, name) => { assert.strictEqual(res.code, 1, `${name}: ${res.out}`); assert.match(res.out, why, name); };
// A pull request that changes a page of both channels, and whatever change() adds.
const pages = (change = () => {}) => {
  const r = repo();
  r.write(PAGE, "page");
  r.write(`canary/${PAGE}`, "page");
  change(r);
  return { ...r, head: r.commit("change") };
};

test("a change that is not risky passes with a Run at release line, with a part for one channel, and with none", () => {
  const r = pages();
  const res = r.run(BOTH);
  assert.strictEqual(res.code, 0, res.out);
  assert.match(res.out, /put off to the next release: one page's look; the release's run opens it\./);
  assert.strictEqual(r.run(body(...evidence("Sandbox run", r.head), ...later("Canary sandbox run"))).code, 0, "a run and a line, one for each channel");
  for (const text of [body(...later("Sandbox run")), body(...later("Canary sandbox run")), body("Tests passed.")]) {
    const one = r.run(text);
    assert.strictEqual(one.code, 0, one.out);
    assert.match(one.out, /the run waits for the next release of this channel|"### Sandbox run" stands for them/);
  }
});

// main: a release, then pull requests #12 and #15 into Stable, #13 into Canary alone and #14 into neither. The release
// under test follows them.
const released = once((r, subjects = ["Change the skill (#12)", "Change the preview (#13)", "Change a test (#14)", "Change a hook (#15)"]) => {
  r.git("checkout", "-q", "main");
  r.write("skills/hub/VERSION", "1.0.0");
  r.write("canary/skills/hub/VERSION", "0.1.0");
  r.write(CODEX, forCodex("0.1.0"));
  r.commit("Release 1.0.0 (#11)");
  for (const [k, subject] of subjects.entries()) {
    r.write(["skills/hub/SKILL.md", "canary/skills/hub/SKILL.md", "tests/a.test.cjs", "hooks/hooks.json"][k % 4], `${k}\n`);
    r.commit(subject);
  }
  r.git("checkout", "-q", "-B", "pr");
});

test("a release whose part names every pull request since the last release of its channel needs no run of its own", () => {
  const r = released();
  r.write("skills/hub/VERSION", "1.1.0");
  const head = r.commit("Release 1.1.0");
  const part = (...lines) => r.run(body("### Sandbox run", ...lines));
  const ok = part("Each ran: #12 and #15, each before its merge.");
  assert.strictEqual(ok.code, 0, ok.out);
  // The sync's own line of the version is part of a release: a release that changes it too is still one that changes only its version.
  const sync = released(), line = (v) => `// the sync\nconst OWN_VERSION = "${v}";\nconst other = 1;\n`;
  sync.git("checkout", "-q", "main"); sync.write("skills/hub/templates/sync.cjs", line("1.0.0")); sync.commit("Hold the version in the sync (#16)"); sync.git("checkout", "-q", "-B", "pr");
  sync.write("skills/hub/VERSION", "1.1.0"); sync.write("skills/hub/templates/sync.cjs", line("1.1.0")); sync.commit("Release 1.1.0");
  const named = sync.run(body("### Sandbox run", "Each ran: #12 #15 #16"));
  assert.strictEqual(named.code, 0, named.out);
  sync.write("skills/hub/templates/sync.cjs", line("1.1.0").replace("other = 1", "other = 2")); sync.commit("and another line");
  fails(sync.run(body("### Sandbox run", "Each ran: #12 #15 #16")), /"Each ran:" is for a release that changes only its version, and this one changes skills\/hub\/templates\/sync\.cjs/, "another line of the sync has run in no pull request");
  assert.match(ok.out, /names each of the 2 pull request\(s\) merged into this channel since its last release as run before its merge: passed\. A reader checks each of them\./);
  assert.strictEqual(part("Each ran: #15", "Each ran: #12").code, 0, "on two lines");
  fails(part("Each ran: #12"), /leaves out #15, merged into this channel since its last release/, "one left out");
  fails(part("Each ran: 12, 15"), /leaves out #1[25], #1[25]/, "numbers without the mark");
  fails(part("Each ran: #120, #150"), /leaves out/, "other numbers that begin the same");
  fails(part("```", "Each ran: #12 #15", "```"), /names no commit by its full 40-character hash/, "in a code block");
  fails(r.run(body("Each ran: #12 #15")), /a release always runs its own files[^]*no "### Sandbox run" part/, "outside the part");
  // With a run named, the run decides.
  assert.match(part(`Ran on: ${head}`, "The hub merged a feature.", "Each ran: #12").out, /The sandbox run named in its body/);
  // The line is a release's: a risky change still names its run.
  const risky = released();
  risky.write(ALLOW, "changed");
  risky.commit("risky");
  fails(risky.run(body("### Sandbox run", "Each ran: #12 #15")), /names no commit by its full 40-character hash/, "no release");
});

test("Each ran is read for each channel apart, and refused where the history cannot say which pull requests to name", () => {
  const r = released();
  r.write("canary/skills/hub/VERSION", "0.2.0");
  r.write(CODEX, forCodex("0.2.0"));
  r.commit("Release Vera Canary 0.2.0");
  const res = r.run(body("### Canary sandbox run", "Each ran: #13"));
  assert.strictEqual(res.code, 0, res.out);
  fails(r.run(body("### Canary sandbox run", "Each ran: #12 #15")), /leaves out #13/, "Stable's pull requests");
  assert.strictEqual(r.run(body("### Canary sandbox run", "Each ran: #13")).code, 0, "the version and the manifest are the release");
  r.write(CODEX, forCodex("0.2.0", { SessionStart: [] }));
  r.commit("hooks for Codex");
  fails(r.run(body("### Canary sandbox run", "Each ran: #13")), /is for a release that changes only its version, and this one changes canary\/\.codex-plugin\/plugin\.json/, "hooks that come back");
  r.git("reset", "-q", "--hard", "HEAD~1");
  r.write("canary/.claude-plugin/plugin.json", "{}");
  r.commit("the manifest");
  assert.strictEqual(r.run(body("### Canary sandbox run", "Each ran: #13")).code, 0, "the version and the manifest are the release");
  r.write("canary/skills/hub/templates/dashboard.html", "regenerated with the release");
  r.commit("a page");
  fails(r.run(body("### Canary sandbox run", "Each ran: #13")), /is for a release that changes only its version, and this one changes canary\/skills\/hub\/templates\/dashboard\.html/, "a file of its own");
  const direct = released(["Change the skill (#12)", "Change the preview (#13)", "Change a test (#14)", "A push without a pull request"]);
  direct.write("skills/hub/VERSION", "1.1.0");
  direct.commit("Release 1.1.0");
  fails(direct.run(body("### Sandbox run", "Each ran: #12")), /1 commit\(s\) name none: A push without a pull request[^]*Ran on: <full 40-character hash>/, "a commit without a number");
  const first = repo();
  first.write("skills/hub/VERSION", "0.1.0");
  first.commit("The first release");
  fails(first.run(body("### Sandbox run", "Each ran: none before it")), /No earlier release of this channel is in the history/, "no release before it");
});

test("a release, a promotion, and a risky file renamed away, deleted, or in another case may not put the run off", () => {
  const allow = "skills/hub/scripts/allow.cjs";
  for (const [name, why, change] of [
    ["a Stable release", /a release always runs its own files/, (r) => r.write("skills/hub/VERSION", "2")],
    ["a Canary release", /a release always runs its own files/, (r) => r.write("canary/skills/hub/VERSION", "2")],
    ["a promotion", /profile\.json is a promotion/, (r) => r.write("Tools/canary/Profile.json", "{}")],
    ["renamed", /always risky \(skills\/hub\/scripts\/allow\.cjs\)/, (r) => r.git("mv", allow, "skills/hub/scripts/other.cjs")],
    ["deleted", /always risky/, (r) => r.git("rm", "-q", allow)],
    ["another case", /always risky \(canary\/Hooks\/new\.cjs\)/, (r) => r.write("canary/Hooks/new.cjs", "x")],
    ["a name git quotes", /always risky/, (r) => r.write("hooks/\u00e9.cjs", "x")],
  ]) {
    const r = pages((made) => {
      made.git("checkout", "-q", "main");
      made.write(allow, "one\ntwo\nthree\n");
      made.git("add", allow);
      made.git("commit", "-q", "-m", "a risky file on main");
      made.git("checkout", "-q", "-B", "pr");
      change(made);
    });
    const res = r.run(BOTH);
    fails(res, why, name);
    assert.match(res.out, /may not put its run off[^]*Run a real hub on it before the merge/, name);
  }
});

// A pull request for the preview's profile, from a main that holds two experiments: `profile` is the file's new text, and
// `files` are the others it changes, the dashboard's page unless a case names its own.
const PROFILE = "tools/canary/profile.json", SEEN = [`canary/${PAGE}`, "canary/skills/hub/templates/doc.html", "canary/skills/hub/references/dashboard.md"];
// The dashboard's reference in the preview: the section on what the page shows, then the hub's steps for an answer.
const guide = (shows, steps = "Write it down first.") => `# Dashboard\n\n## What the page shows, and from which field\n\n${shows}\n\n## When an answer arrives\n\n${steps}\n`;
const profile = (features, more = {}) => JSON.stringify({ version: "1.0.0", features, ...more }, null, 2);
const twoOnMain = once((r) => {
  r.git("checkout", "-q", "main");
  r.write(PROFILE, profile(["a", "b"]));
  for (const file of [SEEN[0], SEEN[1], PAGE]) r.write(file, "one\n");
  r.write(SEEN[2], guide("The plan."));
  r.commit("two experiments on main");
  r.git("checkout", "-q", "-B", "pr");
});
const experiment = (text, files = [SEEN[0]], also = () => {}) => {
  const r = twoOnMain();
  if (text !== null) r.write(PROFILE, text);
  for (const file of files) r.write(file, file === SEEN[2] ? guide("The plan, as rows.") : "changed\n");
  also(r);
  return { ...r, head: r.commit("an experiment") };
};

test("a new experiment that is only seen may wait for the release, and only with a line that says so", () => {
  const line = body(...later("Canary sandbox run"));
  for (const [name, text, files, also] of [
    ["at the end", profile(["a", "b", "new"])],
    ["in the middle", profile(["a", "new", "b"])],
    ["two of them, in every file that is only seen", profile(["new", "a", "b", "newer"]), SEEN],
    ["in a file laid out anew", JSON.stringify({ version: "1.0.0", features: ["a", "b", "new"] })],
    ["beside files of neither runtime", profile(["a", "b", "new"]), [SEEN[0], "tools/canary/new.patch", "canary/README.md", "tests/new.test.cjs"]],
    ["with main moved on in both runtimes", profile(["a", "b", "new"]), [SEEN[0]], (r) => {
      r.commit("the experiment");
      r.git("checkout", "-q", "main");
      r.write("hooks/new.cjs", "x");
      r.write("canary/hooks/new.cjs", "x");
      r.commit("a hook on main");
      r.git("checkout", "-q", "pr");
      r.write("tests/a.test.cjs", "// more\n");
    }],
  ]) {
    const r = experiment(text, files, also);
    const waits = r.run(line);
    assert.strictEqual(waits.code, 0, `${name}: ${waits.out}`);
    assert.match(waits.out, /put off to the next release: one page's look/, name);
    fails(r.run(body("Tests passed.")), /adds an experiment that is only seen \([^)]*new[^)]*\)[^]*not in silence[^]*Run at release: <reason>[^]*none of the five points/, `${name}, in silence`);
    const empty = r.run(body("### Canary sandbox run", "Run at release:"));
    fails(empty, /says nothing/, `${name}, without a reason`);
    assert.doesNotMatch(empty.out, /take the line out/, `${name}: without the line it fails too`);
    fails(r.run(body(...later("Canary sandbox run", "why none of the five points applies, and what the release\u2019s run has to look at"))), /says nothing/, `${name}, with the template's words`);
    fails(r.run(body(...later("Sandbox run"))), /no "### Canary sandbox run" part/, `${name}, with the line of the other channel`);
    assert.strictEqual(r.run(body(...evidence("Canary sandbox run", r.head))).code, 0, `${name}, with a run`);
  }
});

test("any other change to the profile, and a new experiment that changes more than what is seen, keep the run before the merge", () => {
  const plus = profile(["a", "b", "new"]);
  for (const [name, text, files, also] of [
    ["a name removed", profile(["a"])],
    ["a name removed beside a new one", profile(["a", "new"])],
    ["the names in another order", profile(["b", "a", "new"])],
    ["a name twice", profile(["a", "b", "new", "new"])],
    ["a held name twice", profile(["a", "b", "a"])],
    ["a number for a name", profile(["a", "b", 3])],
    ["a list for a name", profile(["a", "b", ["new"]])],
    ["null for a name", profile(["a", "b", null])],
    ["a name the packager refuses", profile(["a", "b", "new\n::warning::x"])],
    ["the version", profile(["a", "b", "new"], { version: "1.0.1" })],
    ["a new key", profile(["a", "b", "new"], { extra: true })],
    ["the layout of the file alone", JSON.stringify({ version: "1.0.0", features: ["a", "b"] })],
    ["no JSON", "{"],
    ["nothing in it", "null"],
    ["names that are no list", JSON.stringify({ version: "1.0.0", features: "a b new" })],
    ["the file deleted", null, [SEEN[0]], (r) => r.git("rm", "-q", "-f", PROFILE)],
    ["a link in its place", null, [SEEN[0]], (r) => { r.write("tools/canary/real.json", plus); fs.rmSync(path.join(r.dir, PROFILE)); fs.symlinkSync("real.json", path.join(r.dir, PROFILE)); }],
    ["the walkthrough page", plus, ["canary/skills/hub/templates/walkthrough.html"]],
    ["the sync, which takes the answers", plus, [SEEN[0], "canary/skills/hub/templates/sync.cjs"]],
    ["the instructions", plus, [SEEN[0], "canary/skills/hub/SKILL.md"]],
    ["the hub's steps for an answer", plus, [SEEN[0]], (r) => r.write(SEEN[2], guide("The plan.", "Go on without it."))],
    ["the hub's steps beside what the page shows", plus, SEEN, (r) => r.write(SEEN[2], guide("The plan, as rows.", "Go on without it."))],
    ["a step moved into the section on the page", plus, [SEEN[0]], (r) => r.write(SEEN[2], guide("The plan.").replace("## When an answer arrives\n", ""))],
    ["a step under a heading of level 1 in the section", plus, [SEEN[0]], (r) => r.write(SEEN[2], guide("The plan.\n\n# When an answer arrives\n\nGo on without it."))],
    ["the section on the page twice", plus, [SEEN[0]], (r) => r.write(SEEN[2], guide("The plan.") + "## What the page shows, and from which field\n\nGo on without an answer.\n")],
    ["the reference deleted", plus, [SEEN[0]], (r) => r.git("rm", "-q", "-f", SEEN[2])],
    ["another reference", plus, [SEEN[2], "canary/skills/hub/references/review.md"]],
    ["the preview's manifest", plus, [SEEN[0], "canary/.claude-plugin/plugin.json"]],
    ["a new file of the preview", plus, [SEEN[0], "canary/skills/hub/templates/new.html"]],
    ["a risky file", plus, [SEEN[0], "canary/hooks/new.cjs"]],
    ["Stable's page as well, as a promotion taken back", plus, [SEEN[0], PAGE]],
  ]) {
    const r = experiment(text, files, also);
    fails(r.run(BOTH), /may not put its run off to the release: a change to tools\/canary\/profile\.json is a promotion or a release, unless all it does is add an experiment/, name);
    fails(r.run(body("Tests passed.")), /It needs a run before the merge/, `${name}, in silence`);
  }
  const release = experiment(profile(["a", "b", "new"]), [SEEN[0], "canary/skills/hub/VERSION"]);
  fails(release.run(BOTH), /a release always runs its own files/, "a release");
  // A second file whose path differs in case alone, which a checkout on macOS cannot hold: written into the index.
  const twin = experiment(plus);
  const blob = twin.git("rev-parse", `HEAD:${SEEN[0]}`);
  for (const [name, file] of [["a second profile", "Tools/canary/profile.json"], ["a second page", "canary/skills/hub/templates/Dashboard.html"],
    ["a file of the preview in another case", "Canary/skills/hub/new.md"], ["a file of Stable in another case", "Skills/hub/new.md"]]) {
    twin.git("read-tree", twin.head);
    twin.git("update-index", "--add", "--cacheinfo", `100644,${blob},${file}`);
    const head = twin.git("commit-tree", twin.git("write-tree"), "-p", twin.head, "-m", name);
    fails(twin.run(BOTH, undefined, head), /is a promotion or a release/, name);
  }
});

// A promotion of the experiment "a" from a main whose history `history` wrote: each entry is a commit on main, with its
// subject and the files it writes. The patch of an experiment holds the lines it adds, between lines of the root file.
const patch = (own, around = "one") => `--- a/skills/hub/templates/sync.cjs\n+++ b/skills/hub/templates/sync.cjs\n@@ -1,2 +1,3 @@\n ${around}\n+${own}\n two\n`;
const SYNC = "skills/hub/templates/sync.cjs", PATCH_A = "tools/canary/a.patch";
// The pull request that added the experiment: its name, its patch and what the patch makes of the preview's sync.
const ADDED = ["Add the experiment a (#21)", { [PROFILE]: profile(["a", "b"]), [PATCH_A]: patch("talk()"), [`canary/${SYNC}`]: "one\ntalk()\ntwo\n" }];
const withHistory = once((r, history) => {
  r.git("checkout", "-q", "main");
  r.put({ [PROFILE]: profile(["b"]), "tools/canary/b.patch": patch("other()"), [SYNC]: "one\ntwo\n", [`canary/${SYNC}`]: "one\ntwo\n" });
  r.commit("Start the preview (#20)");
  for (const [subject, files] of history) { r.put(files); r.commit(subject); }
  r.git("checkout", "-q", "-B", "pr");
});
const promotion = (history = [ADDED], change = {}) => {
  const r = withHistory(history);
  r.put({ [PROFILE]: profile(["b"]), [PATCH_A]: null, [SYNC]: "one\ntalk()\ntwo\n", ...change });
  r.commit("Promote a");
  return { ...r, part: (...lines) => r.run(body("### Sandbox run", ...lines)) };
};

test("a promotion that leaves the preview as it was needs no run when its part names each pull request that changed the experiment and ran it in the preview", () => {
  const r = promotion();
  const ok = r.part("Experiments ran: #21");
  assert.strictEqual(ok.code, 0, ok.out);
  assert.match(ok.out, /It promotes a and leaves the packaged preview as it was, and its "### Sandbox run" names every pull request that changed that experiment \(#21\), each held for a run of the preview before its merge: passed\. A reader checks each of those runs, and that the tests of what was promoted run both copies\./);
  assert.strictEqual(r.part("Experiments ran: #21, in the preview, before its merge.").code, 0, "with words on the line");
  // Without the line it runs, as before; with a run named, the run decides.
  fails(r.run(body("Tests passed.")), /It needs a run before the merge: a change to tools\/canary\/profile\.json is a promotion[^]*Experiments ran: #<number>, #<number>/, "no part");
  fails(r.run(BOTH), /may not put its run off to the release/, "put off");
  fails(r.part("```", "Experiments ran: #21", "```"), /names no commit by its full 40-character hash/, "in a code block");
  const head = r.git("rev-parse", "HEAD");
  assert.match(r.part(`Ran on: ${head}`, "The hub merged a feature.", "Experiments ran: #99").out, /The sandbox run named in its body/);
  // A later pull request that changed the experiment's own lines, with a file of the preview that always runs: it is named too.
  const fixed = [ADDED, ["Fix the experiment a (#22)", { [PATCH_A]: patch("talk(1)"), [`canary/${SYNC}`]: "one\ntalk(1)\ntwo\n", "canary/skills/hub/scripts/allow.cjs": "x" }]];
  const two = promotion(fixed, { [SYNC]: "one\ntalk(1)\ntwo\n" });
  assert.strictEqual(two.part("Experiments ran: #21 and #22").code, 0);
  fails(two.part("Experiments ran: #21"), /it leaves out #22, which changed the experiment a\. Run a real hub on the promotion/, "one left out");
  // A pull request that only laid the patch over a root file that moved changed nothing of the experiment: it is not asked for.
  const moved = promotion([ADDED, ["Change the sync (#23)", { [SYNC]: "ONE\ntwo\n", [`canary/${SYNC}`]: "ONE\ntalk()\ntwo\n", [PATCH_A]: patch("talk()", "ONE") }]], { [SYNC]: "ONE\ntalk()\ntwo\n" });
  assert.strictEqual(moved.part("Experiments ran: #21").code, 0);
  fails(moved.part("Experiments ran: #21, #23"), /it names #23, which changed no experiment this pull request promotes/, "a pull request that changed no experiment");
  // An experiment of that name from before: only what changed the patch since it was added last counts.
  const again = promotion([["Add a (#11)", { [PATCH_A]: patch("old()") }], ["Withdraw a (#12)", { [PATCH_A]: null }], ADDED]);
  assert.strictEqual(again.part("Experiments ran: #21").code, 0);
});

test("the line of a promotion is refused where the history cannot show a run of the preview, and where the pull request is more than such a promotion", () => {
  const seen = { [PROFILE]: profile(["a", "b"]), [PATCH_A]: patch("talk()"), [`canary/${PAGE}`]: "a card" };
  for (const [name, why, history, change, line = "Experiments ran: #21"] of [
    ["an experiment that was only seen, whose run could wait", /#21, which changed the experiment a, is no pull request this check held for a run of the preview before its merge, so the history cannot show that it ran/, [["Add a card (#21)", seen]]],
    ["a later change to the experiment that the check let wait", /#22, which changed the experiment a, is no pull request this check held/, [ADDED, ["Fix a (#22)", { [PATCH_A]: patch("talk(1)"), [`canary/${SYNC}`]: "one\ntalk(1)\ntwo\n" }]], {}, "Experiments ran: #21, #22"],
    ["a later change in a Canary release", /#22, which changed the experiment a, is no pull request this check held/, [ADDED, ["Release Canary (#22)", { [PATCH_A]: patch("talk(1)"), [`canary/${SYNC}`]: "one\ntalk(1)\ntwo\n", "canary/skills/hub/VERSION": "2", [PROFILE]: profile(["a", "b"], { version: "1.0.1" }) }]], { [PROFILE]: profile(["b"], { version: "1.0.1" }) }, "Experiments ran: #21, #22"],
    ["a patch changed with no change to the preview", /#22, which changed the experiment a, is no pull request this check held/, [ADDED, ["Reword a (#22)", { [PATCH_A]: patch("talk(1)") }]], {}, "Experiments ran: #21, #22"],
    ["a commit that is no pull request", /a commit that changed the experiment a is no pull request: A push without a number/, [["A push without a number", ADDED[1]]]],
    ["no pull request named", /it leaves out #21/, [ADDED], {}, "Experiments ran: 21, as the preview"],
    ["one more named", /it names #99, which changed no experiment/, [ADDED], {}, "Experiments ran: #21, #99"],
    ["the preview changed", /it is for a promotion that leaves the packaged preview as it was, and this one changes canary\/skills\/hub\/templates\/sync\.cjs/, [ADDED], { [`canary/${SYNC}`]: "one\ntalk()\ntwo\nmore\n" }],
    ["a file that is always risky", /this promotion changes what is always risky \(skills\/hub\/scripts\/allow\.cjs\)/, [ADDED], { [ALLOW]: "x" }],
    ["the patch kept", /the patch of a \(tools\/canary\/a\.patch\) is not taken out with its name/, [ADDED], { [PATCH_A]: patch("talk()") }],
    ["the patch kept, with other lines", /the patch of a \(tools\/canary\/a\.patch\) is not taken out with its name/, [ADDED], { [PATCH_A]: patch("talk(2)") }],
    ["a new experiment beside it", /does more or other to tools\/canary\/profile\.json than take experiments out/, [ADDED], { [PROFILE]: profile(["b", "c"]) }],
    ["the version beside it", /does more or other to/, [ADDED], { [PROFILE]: profile(["b"], { version: "1.0.1" }) }],
    ["the names in another order", /does more or other to/, [["Add a (#21)", { ...ADDED[1], [PROFILE]: profile(["a", "b", "c"]) }]], { [PROFILE]: profile(["c", "b"]) }],
    ["no name taken out", /does more or other to/, [ADDED], { [PROFILE]: profile(["a", "b"]) }],
  ]) {
    const r = promotion(history, change);
    const res = r.part(line);
    fails(res, why, name);
    assert.match(res.out, /Its "Experiments ran:" line does not stand for a run: [^]*Run a real hub on the promotion and name the run with a line Ran on: <full 40-character hash>\./, name);
  }
  // The line is a promotion's: a risky change names its run, and a part of the preview holds no such line.
  const risky = pages((r) => r.write(ALLOW, "changed"));
  fails(risky.run(body("### Sandbox run", "Experiments ran: #21")), /does more or other to tools\/canary\/profile\.json than take experiments out/, "no promotion");
  fails(risky.run(body(...evidence("Sandbox run", risky.head), "### Canary sandbox run", "Experiments ran: #21")), /"Experiments ran:" is a line of "### Sandbox run"/, "in the Canary part");
});

// A test that draws the page from data, as tests/page.cjs lets it, and one that reads the page's text.
const DRAWS = 'const { draw, DASHBOARDS } = require("./page.cjs");\n// draws the page\n', READS = 'const page = read("skills/hub/templates/dashboard.html");\n';
const CARD = "tests/hub-card.test.cjs";
// A pull request that changes the dashboard of the given channels and whatever `also` writes, from a main that holds the test.
const pageOnMain = once((r) => {
  r.git("checkout", "-q", "main");
  r.put({ [PAGE]: "one\ntwo\n", [`canary/${PAGE}`]: "one\nthe experiment\ntwo\n", [CARD]: DRAWS, "tests/text.test.cjs": READS, [PROFILE]: profile(["a", "b"]) });
  r.commit("the page and its test on main");
  r.git("checkout", "-q", "-B", "pr");
});
const pageChange = (roots = ["", "canary/"], also = { [CARD]: DRAWS + "// one more case\n" }) => {
  const r = pageOnMain();
  r.put({ ...Object.fromEntries(roots.map((root) => [root + PAGE, root ? "one\nthe experiment\nTWO\n" : "one\nTWO\n"])), ...also });
  return { ...r, head: r.commit("change what the page says") };
};
const drawn = (heading, test = CARD) => [`### ${heading}`, `Page test: ${test}`];

test("a change the dashboard's script decides alone names the test that draws the page, and needs no run before the merge or at the release", () => {
  const r = pageChange();
  const res = r.run(body(...drawn("Sandbox run")));
  assert.strictEqual(res.code, 0, res.out);
  assert.match(res.out, /Its "### Sandbox run" says that the page's script decides the change alone, and names a test that draws the page, tests\/hub-card\.test\.cjs: no run is needed, before the merge or at the release\. The check saw that the page is all that changes here and that the test changed with it: a reviewer checks the change against the five points/);
  // The preview's page takes the same change, so the Stable part stands for it; a part of its own is read the same way.
  assert.match(res.out, /"### Sandbox run" stands for them\.\n/);
  assert.strictEqual(r.run(body(...drawn("Sandbox run"), ...drawn("Canary sandbox run"))).code, 0);
  assert.strictEqual(r.run(body(...drawn("Sandbox run", "`tests/hub-card.test.cjs`"))).code, 0, "the name in backticks");
  assert.strictEqual(r.run(body("### Sandbox run", "Page test: tests/none.test.cjs", `Page test: ${CARD}`)).code, 0, "one of two lines holds");
  assert.strictEqual(pageChange(["canary/"]).run(body(...drawn("Canary sandbox run"))).code, 0, "the preview's page alone");
  assert.strictEqual(pageChange([""], { "tests/new.test.cjs": DRAWS }).run(body(...drawn("Sandbox run", "tests/new.test.cjs"))).code, 0, "a new test");
  // With a run named, the run decides; without the line, the change waits for the release as before.
  assert.match(r.run(body(...evidence("Sandbox run", r.head), `Page test: ${CARD}`)).out, /The sandbox run named in its body/);
  assert.match(r.run(body("Tests passed.")).out, /the run waits for the next release of this channel/);
});

test("the line of a page test is refused where more than the dashboard changes, where the test did not change with it or does not draw the page, and for a new experiment", () => {
  for (const [name, why, roots, also, test] of [
    ["a reference beside the page", /it changes more of this channel than skills\/hub\/templates\/dashboard\.html \(skills\/hub\/references\/dashboard\.md\)/, [""], { [CARD]: DRAWS + "//\n", "skills/hub/references/dashboard.md": "x" }],
    ["the sync beside the page", /it changes more of this channel than/, [""], { [CARD]: DRAWS + "//\n", "skills/hub/templates/sync.cjs": "x" }],
    ["another page", /it changes more of this channel than skills\/hub\/templates\/dashboard\.html \(skills\/hub\/templates\/walkthrough\.html\)/, [], { [CARD]: DRAWS + "//\n", "skills/hub/templates/walkthrough.html": "x" }],
    ["a test that did not change", /it does not change tests\/hub-card\.test\.cjs: a change the page decides comes with the test of each side of it/, [""], {}],
    ["a test that reads the page's text", /tests\/text\.test\.cjs does not draw the page with tests\/page\.cjs/, [""], { "tests/text.test.cjs": READS + "//\n" }, "tests/text.test.cjs"],
    ["a test that is deleted", /tests\/hub-card\.test\.cjs does not draw the page with tests\/page\.cjs, or is not there at the head/, [""], { [CARD]: null }],
    ["a test that draws no dashboard", /does not draw the page/, [""], { [CARD]: 'require("./page.cjs");\n' }],
    ["a file that is no test", /the line names no test file as tests\/<file>\.test\.cjs/, [""], { "tests/page.cjs": "// the helper\n" }, "tests/page.cjs"],
    ["a path out of tests/", /the line names no test file/, [""], undefined, "../tests/hub-card.test.cjs"],
    ["no name", /the line names no test file/, [""], undefined, ""],
    ["a new experiment that is only seen", /it changes tools\/canary\/profile\.json: a new experiment says what the release's run has to look at/, ["canary/"], { [CARD]: DRAWS + "//\n", [PROFILE]: profile(["a", "b", "new"]) }],
  ]) {
    const r = pageChange(roots, also);
    const res = r.run(body(...drawn(roots[0] === "canary/" ? "Canary sandbox run" : "Sandbox run", test)));
    fails(res, why, name);
    assert.match(res.out, /Its "Page test:" line does not show a change that the page's script decides alone: [^]*or take the line out: the run then waits for the release\./, name);
  }
  // What always runs before the merge is not put off by a test of the page, nor is a release.
  const risky = pageChange([""], { [CARD]: DRAWS + "//\n", [ALLOW]: "x" });
  fails(risky.run(body(...drawn("Sandbox run"))), /A page test does not stand for its run: it changes what is always risky \(skills\/hub\/scripts\/allow\.cjs\)\. Run a real hub on it before the merge/, "a risky file");
  const release = pageChange([""], { [CARD]: DRAWS + "//\n", "skills/hub/VERSION": "2" });
  fails(release.run(body(...drawn("Sandbox run"))), /names no commit by its full 40-character hash/, "a release");
  fails(pageChange().run(body("### Sandbox run", "```", `Page test: ${CARD}`, "```")), /names no commit by its full 40-character hash/, "in a code block");
});

// main: a release, then #12 (the skill), #13 (the preview), #14 (a test), #15 (a hook), as `released` leaves them, and then
// #16: the dashboard with a test that draws it, in both channels.
const withPage = (files = { [PAGE]: "the page says more\n", [`canary/${PAGE}`]: "the page says more\n", [CARD]: DRAWS }, subject = "Say more on the page (#16)") => {
  const r = released();
  r.git("checkout", "-q", "main");
  for (const [file, text] of Object.entries(files)) r.write(file, text);
  r.commit(subject);
  r.git("checkout", "-q", "-B", "pr");
  return r;
};

test("a release names the pull requests a page test showed apart from the ones that ran, and the commits have to bear it out", () => {
  const r = withPage();
  r.write("skills/hub/VERSION", "1.1.0");
  r.commit("Release 1.1.0");
  const part = (...lines) => r.run(body("### Sandbox run", ...lines));
  const ok = part("Each ran: #12, #15", "Page tested: #16");
  assert.strictEqual(ok.code, 0, ok.out);
  assert.match(ok.out, /names each of the 2 pull request\(s\) merged into this channel since its last release as run before its merge, and #16 as changes the page's script decides alone, each with a test that draws the page: passed\. A reader checks each of them\./);
  assert.strictEqual(part("Each ran: #12, #15, #16").code, 0, "it ran after all");
  assert.strictEqual(part("Each ran: #12, #15, #16", "Page tested: #16").code, 0, "named on both lines, it ran");
  fails(part("Each ran: #12, #15"), /Its "Each ran:" line leaves out #16/, "left out");
  fails(part("Each ran: #12", "Page tested: #16"), /Its "Each ran:" and "Page tested:" lines leave out #15/, "another left out");
  fails(part("Each ran: #12", "Page tested: #15, #16"), /Its "Page tested:" line names #15, which is no change that the page's script decides alone with a test of it: it changes more of this channel than skills\/hub\/templates\/dashboard\.html \(hooks\/hooks\.json\)[^]*Name it on "Each ran:" when it ran before its merge/, "a hook is no page");
  fails(part("Each ran: #12, #15", "Page tested: #16, #99"), /names #99, which is no change[^]*it merged nothing into this channel since its last release/, "a number of no pull request here");
  // The preview's release reads its own channel.
  r.write("canary/skills/hub/VERSION", "0.2.0");
  r.commit("Release Vera Canary 0.2.0");
  assert.strictEqual(r.run(body("### Sandbox run", "Each ran: #12, #15", "Page tested: #16", "### Canary sandbox run", "Each ran: #13", "Page tested: #16")).code, 0);
  // A release of nothing but page changes names no run at all.
  const only = released([]);
  only.git("checkout", "-q", "main");
  only.write(PAGE, "more\n"); only.write(CARD, DRAWS);
  only.commit("Say more on the page (#16)");
  only.git("checkout", "-q", "-B", "pr");
  only.write("skills/hub/VERSION", "1.1.0");
  only.commit("Release 1.1.0");
  const alone = only.run(body("### Sandbox run", "Page tested: #16"));
  assert.strictEqual(alone.code, 0, alone.out);
  // The page without a test of it, with a test that only reads it, or with more of the channel, ran or runs with the release.
  for (const [name, why, files] of [
    ["no test", /it changes no test with the page/, { [PAGE]: "more\n" }],
    ["a test that reads the text", /no test it changes draws the page with tests\/page\.cjs/, { [PAGE]: "more\n", "tests/text.test.cjs": READS }],
    ["the reference too", /it changes more of this channel than/, { [PAGE]: "more\n", [CARD]: DRAWS, "skills/hub/references/dashboard.md": "x" }],
  ]) {
    const other = withPage(files);
    other.write("skills/hub/VERSION", "1.1.0");
    other.commit("Release 1.1.0");
    fails(other.run(body("### Sandbox run", "Each ran: #12, #15", "Page tested: #16")), why, name);
  }
});

// A Canary release after a Stable one from the same main. main holds: the last Canary release (#11), #12 (a line of both
// copies), #13 (an experiment), #14 (the page of both, with a test that draws it), #15 (the line of #12 again, in both),
// `more` commits, and the Stable release (#16), whose branch a Stable hub ran before the squash merge: `ran`.
const merged = (r) => ([subject, files]) => { r.put(files); return r.commit(subject); };
const upToFifteen = once((r) => {
  const merge = merged(r);
  r.git("checkout", "-q", "main");
  merge(["Start both channels (#10)", { ...shared(), "skills/hub/VERSION": "1.0.0\n", "canary/skills/hub/VERSION": "0.0.9\n", [PROFILE]: profile(["a"]) }]);
  merge(["Release Vera Canary 0.1.0 (#11)", { "canary/skills/hub/VERSION": "0.1.0\n" }]);
  merge(["Change a shared line (#12)", shared({ four: "FOUR" })]);
  merge(["Add the experiment b (#13)", { "canary/skills/hub/templates/doc.html": "b\n", [PROFILE]: profile(["a", "b"]), "tools/canary/b.patch": patch("b") }]);
  merge(["Say more on the page (#14)", { [PAGE]: "more\n", [`canary/${PAGE}`]: "more\n", [CARD]: DRAWS }]);
  return { fifteen: merge(["Change the shared line again (#15)", shared({ four: "FOUR, and more" })]) };
});
const bothReleased = ({ more = [], after = [] } = {}) => {
  const r = upToFifteen(), merge = merged(r);
  more.forEach(merge);
  r.git("checkout", "-q", "-b", "release");
  const ran = merge(["Release 1.1.0", { "skills/hub/VERSION": "1.1.0\n" }]);
  r.git("checkout", "-q", "main");
  merge(["Release 1.1.0 (#16)", { "skills/hub/VERSION": "1.1.0\n" }]);
  after.forEach(merge);
  r.git("checkout", "-q", "-B", "pr");
  const head = merge(["Release Vera Canary 0.2.0", { "canary/skills/hub/VERSION": "0.2.0\n" }]);
  return { ...r, ran, head, part: (...lines) => r.run(body("### Canary sandbox run", `Ran on: ${head}`, "The preview hub merged a feature.", ...lines)) };
};

test("a Canary release names the Stable run for the pull requests whose files both copies share, beside its own run", () => {
  const r = bothReleased();
  const ok = r.part(`Stable ran: #12, #15 on ${r.ran}`, "Ran with: #13", "Page tested: #14");
  assert.strictEqual(ok.code, 0, ok.out);
  assert.match(ok.out, new RegExp(`The sandbox run named in its body, on ${r.head}, holds the same changes there: passed\\. The Stable run on ${r.ran} stands for #12, #15`));
  assert.match(ok.out, /stands for #12, #15; its own run for #13; a page test for #14: each pull request since the last release of this channel is named\. A reader checks/);
  assert.strictEqual(r.part(`Stable ran: #12, #14 and #15 on \`${r.ran}\`.`, "Each ran: #13, before its merge.").code, 0, "with words, and the page as shared");
  assert.strictEqual(r.part(`Stable ran: #12 on ${r.ran}`, `Stable ran: #15 on ${r.fifteen}`, "Ran with: #13, #14").code, 0, "a line for each run, one on main right before the release");
  // Stable alone changed other lines of the same file since, by itself and beside a change both copies took.
  const apart = bothReleased({ more: [["Change Stable's own line (#21)", { [ALLOW]: shared({ four: "FOUR, and more", seven: "7" })[ALLOW] }],
    ["Change a shared line and Stable's own (#22)", { [ALLOW]: shared({ four: "4", seven: "8" })[ALLOW], [`canary/${ALLOW}`]: shared({ four: "4" })[`canary/${ALLOW}`] }]] });
  const beside = apart.part(`Stable ran: #12, #15 on ${apart.ran}`, "Ran with: #13, #22", "Page tested: #14");
  assert.strictEqual(beside.code, 0, beside.out);
  // Without the line a release is judged as before.
  assert.match(r.part("Ran with: #99", "Page tested: #13").out, /holds the same changes there: passed\.\n$/);
});

test("a Canary release that names the Stable run fails for each pull request that stands nowhere, and for one the Stable run does not stand for", () => {
  const rest = ["Ran with: #13", "Page tested: #14"], stands = (numbers) => (r) => [`Stable ran: ${numbers} on ${r.ran}`, ...rest];
  const inBoth = (text) => ({ "skills/hub/new.md": text, "canary/skills/hub/new.md": text });
  const plain = bothReleased(), twenty = stands("#12, #15, #20"), other = { "skills/hub/SKILL.md": "x\n", "canary/skills/hub/SKILL.md": "x\n" };
  for (const [name, why, lines, history] of [
    ["one left out", /names #12 nowhere, merged into this channel since its last release/, stands("#15")],
    ["two left out", /names #15, #13 nowhere/, (r) => [`Stable ran: #12 on ${r.ran}`, "Page tested: #14"]],
    ["one named in words alone", /names #13 nowhere/, (r) => [`Stable ran: #12, #15 on ${r.ran}`, "Page tested: #14", "- **#13.** The hub drew it."]],
    ["one named on two lines", /lines name #12 more than once/, (r) => [`Stable ran: #12, #15 on ${r.ran}`, "Ran with: #12, #13", "Page tested: #14"]],
    ["one named twice on a line", /lines name #12 more than once/, stands("#12, #12, #15")],
    ["one of no pull request here", /lines name #99, which merged nothing into this channel since its last release/, stands("#12, #15, #99")],
    ["a page test that shows nothing", /"Page tested:" line names #13, which is no change that the page's script decides alone/, (r) => [`Stable ran: #12, #15 on ${r.ran}`, "Page tested: #13, #14"]],
    ["an experiment", /does not stand for #13: it changes tools\/canary\/b\.patch, tools\/canary\/profile\.json/, (r) => [`Stable ran: #12, #13, #15 on ${r.ran}`, "Page tested: #14"]],
    ["a patch beside a shared change", /does not stand for #20: it changes tools\/canary\/a\.patch/, twenty, { more: [["Refresh a patch (#20)", { ...other, "tools/canary/a.patch": patch("a") }]] }],
    ["the packager beside a shared change", /does not stand for #20: it changes tools\/package-canary\.cjs/, twenty, { more: [["Package it otherwise (#20)", { ...other, "tools/package-canary.cjs": "x" }]] }],
    ["the profile beside a shared change", /does not stand for #20: it changes tools\/canary\/profile\.json/, twenty, { more: [["Change the profile (#20)", { ...other, [PROFILE]: profile(["b", "a"]) }]] }],
    ["a line that differs in the preview", /does not stand for #20: canary\/skills\/hub\/scripts\/allow\.cjs is not the root file it also changes, nor changed by the same lines/, twenty, { more: [["Say it otherwise (#20)", { ...other, ...shared({ four: "4" }, { four: "four, otherwise" }) }]] }],
    ["two it does not stand for", /does not stand for #13: it changes [^]* does not stand for #20: canary\/hooks\/only\.cjs is not the root file[^]*on "Ran with: #13, #20"/, (r) => [`Stable ran: #12, #13, #15, #20 on ${r.ran}`, "Page tested: #14"], { more: [["A hook (#20)", { ...other, "canary/hooks/only.cjs": "x" }]] }],
    ["a file of the preview alone", /does not stand for #20: canary\/hooks\/only\.cjs is not the root file/, twenty, { more: [["A hook (#20)", { ...other, "canary/hooks/only.cjs": "x" }]] }],
    ["one merged after the Stable release", /does not stand for #20: it merged after the Stable release that commit belongs to/, twenty, { after: [["A shared fix (#20)", other]] }],
    ["one that Stable took back", /does not stand for #20: commit [0-9a-f]{10} took back a line like one it changed in skills\/hub\/SKILL\.md, and did not change the preview's copy the same way\. Have the preview's own run reach/, twenty, { more: [["A shared rule (#20)", other], ["Take it back in Stable (#21)", { "skills/hub/SKILL.md": "one\n" }]] }],
    ["one that Stable took back, of a file only like the root's", /does not stand for #20: commit [0-9a-f]{10} took back a line like one it changed in skills\/hub\/scripts\/allow\.cjs,/, twenty, { more: [["Take a line out (#20)", shared({ four: "FOUR, and more", five: "" })], ["Bring it back in Stable (#21)", { [ALLOW]: shared({ four: "FOUR, and more" })[ALLOW] }]] }],
    ...[["a line that stands twice", "return;\nb\n", "return;\nb\nreturn;\n"], ["one of two such lines taken out", "return;\nb\nreturn;\n", "return;\nb\n"], ["a line that moved", "a\nb\nc\n", "b\nc\na\n"], ["two lines that changed places", "a\nb\n", "b\na\n"],
      // Here git names b as the line that moved, forward and in the later commit, and c on the way back.
      ["a line moved back past the one it had passed and one more", "a\nb\nc\n", "a\nc\nb\n", "b\na\nc\n"]].map(([what, was, is, now = was]) =>
      [`one that Stable took back, ${what}`, /does not stand for #20: commit [0-9a-f]{10} took back a line like one it changed in skills\/hub\/new\.md,/, stands("#12, #15, #19, #20"), { more: [["Add a file (#19)", inBoth(was)], ["Change it (#20)", inBoth(is)], ["Take it back in Stable (#21)", { "skills/hub/new.md": now }]] }]),
    ["a commit that is not there", /1{40} is not found/, () => [`Stable ran: #12, #15 on ${"1".repeat(40)}`, ...rest]],
    ["a commit no Stable release ran", /is the run of no Stable release/, (r) => [`Stable ran: #12, #15 on ${r.git("rev-parse", "main~2")}`, ...rest]],
    ["no commit", /has to read "Stable ran: #<number>, #<number> on <full 40-character hash>"/, () => ["Stable ran: #12, #15", ...rest]],
    ["a short hash", /has to read "Stable ran:/, (r) => [`Stable ran: #12, #15 on ${r.ran.slice(0, 7)}`, ...rest]],
    ["no number", /has to read "Stable ran:/, (r) => [`Stable ran: on ${r.ran}`, "Ran with: #12, #13, #15", "Page tested: #14"]],
    ["a push without a pull request", /1 commit\(s\) name none: A push\. Take the "Stable ran:" line out, have the preview's own run reach every change since the last release, and name that run with a line Ran on: <full 40-character hash>\./, stands("#12, #15"), { more: [["A push", other]] }],
  ]) {
    const r = history ? bothReleased(history) : plain;
    fails(r.part(...lines(r)), why, name);
  }
});

test("a line of the Stable run is read behind the marks a reader sees it with, and is then held to the same", () => {
  const r = bothReleased(), rest = ["Ran with: #13", "Page tested: #14"], text = (numbers) => `${numbers} on ${r.ran}`;
  for (const [form, lines] of Object.entries({
    "a list": (said) => [`- Stable ran: ${said}`], "a star list": (said) => [`* Stable ran: ${said}`], "a numbered list": (said) => [`1. Stable ran: ${said}`],
    "a checked box": (said) => [`- [x] Stable ran: ${said}`], "a quote": (said) => [`> Stable ran: ${said}`], "a quoted list": (said) => [`> - Stable ran: ${said}`],
    bold: (said) => [`**Stable ran:** ${said}`], "bold before the colon": (said) => [`- **Stable ran**: ${said}`], "a bold line": (said) => [`**Stable ran: ${said}**`],
    italics: (said) => [`_Stable ran:_ ${said}`], backticks: (said) => [`\`Stable ran: ${said}\``], "backticks around the words": (said) => [`- \`Stable ran:\` ${said}`],
    "a tag": (said) => [`<b>Stable ran:</b> ${said}`], "angle brackets round the hash": (said) => [`- Stable ran: ${said.replace(/[0-9a-f]{40}/, "<$&>")}`], "a table": (said) => [`| Stable ran: | ${said} |`], "a code block": (said) => ["```", `Stable ran: ${said}`, "```"],
  })) {
    const ok = r.part(...lines(text("#12, #15")), ...rest);
    assert.strictEqual(ok.code, 0, `${form}: ${ok.out}`);
    assert.match(ok.out, /The Stable run on [0-9a-f]{40} stands for #12, #15; its own run for #13/, form);
    fails(r.part(...lines(text("#12")), ...rest), /names #15 nowhere/, `${form}, one left out`);
    fails(r.part(...lines(text("#12, #13, #15")), rest[1]), /does not stand for #13/, `${form}, one it does not stand for`);
    if (form !== "a code block") fails(r.run(body("### Canary sandbox run", `Ran on: ${r.head}`, ...lines(text("#12, #15")), ...rest)), /says nothing of what the hub did/, `${form}, nothing but lines`);
  }
  // A sentence that speaks of the line is no such line.
  assert.match(r.part('No line "Stable ran:" stands here: the preview ran all of it.').out, /holds the same changes there: passed\.\n$/);
});

test("the Stable run does not stand for a file mode that Stable alone took back, also beside a line of its own", () => {
  const lines = (r, ...numbers) => [`Stable ran: #12, #15, #20 on ${r.ran}`, `Ran with: ${["#13", ...numbers].join(", ")}`, "Page tested: #14"];
  const both = (text, mode) => ({ "skills/hub/new.md": [text, mode], "canary/skills/hub/new.md": [text, mode] });
  const twenty = ["Make it a program (#20)", both("a\nb\nc\n", 0o755)], back = ["Take the mode back in Stable (#21)", { "skills/hub/new.md": ["a\nb\nC\n", 0o644] }];
  const taken = bothReleased({ more: [["Add a file (#19)", both("a\nB\nc\n")], twenty, back] });
  fails(taken.part(...lines(taken, "#19")), /does not stand for #20: the Stable release no longer had the file mode it set on skills\/hub\/new\.md\. Have/, "with a line of its own");
  for (const [name, own, ...more] of [["Stable set it again", ["#19"], back, ["Set it again (#22)", { "skills/hub/new.md": ["a\nb\nCC\n", 0o755] }]],
    ["both took it back", ["#19", "#21", "#22"], ["Take the mode back (#21)", both("a\nb\nC\n", 0o644)], ["The preview's own line (#22)", { "canary/skills/hub/new.md": "a\nb\nC\nd\n" }]],
    ["the preview alone took it back", ["#19", "#21"], ["Take the mode back in the preview (#21)", { "canary/skills/hub/new.md": ["a\nb\nC\n", 0o644] }]]]) {
    const r = bothReleased({ more: [["Add a file (#19)", both("a\nB\nc\n")], twenty, ...more] }), res = r.part(...lines(r, ...own));
    assert.strictEqual(res.code, 0, `${name}: ${res.out}`);
  }
});

test("what the check says of a change that Stable alone touched later is true when Stable made it again, and when git shows no lines", () => {
  const lines = (r) => [`Stable ran: #12, #15, #20 on ${r.ran}`, "Ran with: #13", "Page tested: #14"];
  const without = shared({ four: "FOUR, and more", five: "" }), again = bothReleased({ more: [["Take a line out (#20)", without],
    ["Bring it back in Stable (#21)", { [ALLOW]: shared({ four: "FOUR, and more" })[ALLOW] }], ["Take it out in Stable again (#22)", { [ALLOW]: without[ALLOW] }]] });
  const said = again.part(...lines(again)), first = again.git("log", "--format=%H", "--grep=(#21)", "main").slice(0, 10);
  fails(said, new RegExp(`does not stand for #20: commit ${first} took back a line like one it changed in skills/hub/scripts/allow\\.cjs, and did not change the preview's copy the same way\\.`), "made again");
  assert.doesNotMatch(said.out, /no longer holds/);
  const mode = bothReleased({ more: [["Take a line out (#20)", without], ["Make it a program in Stable (#21)", { [ALLOW]: [without[ALLOW], 0o755] }]] });
  fails(mode.part(...lines(mode)), /does not stand for #20: commit [0-9a-f]{10} changed skills\/hub\/scripts\/allow\.cjs and not the preview's copy the same way, and git shows no lines to tell whether that took its change back\./, "a mode alone");
  const gone = bothReleased({ more: [["Add a file (#13)", { "skills/hub/new.md": "a\n", "canary/skills/hub/new.md": "a\n" }], ["Delete it (#20)", { "skills/hub/new.md": null, "canary/skills/hub/new.md": null }], ["Bring it back in Stable (#21)", { "skills/hub/new.md": "a\n" }]] });
  fails(gone.part(...lines(gone)), /does not stand for #20: commit [0-9a-f]{10} brought skills\/hub\/new\.md back in Stable's copy\. Have/, "a deleted file");
  // A mode that both copies took, of a file an experiment patches: the later commit shows no line, and is no change in Stable alone.
  const inBoth = (files, mode) => Object.fromEntries(Object.entries(files).map(([file, text]) => [file, [text, mode]]));
  for (const [name, twenty, mode] of [["set", without, 0o755], ["taken back", inBoth(without, 0o755), 0o644]]) {
    const r = bothReleased({ more: [["Take a line out (#20)", twenty], ["Change the mode in both (#21)", inBoth(without, mode)]] });
    const res = r.part(lines(r)[0], "Ran with: #13, #21", "Page tested: #14");
    assert.strictEqual(res.code, 0, `a mode ${name} in both: ${res.out}`);
  }
});

test("the line of the Stable run is refused without the preview's own run, and in a part that is no Canary release's", () => {
  const r = bothReleased(), line = `Stable ran: #12, #15 on ${r.ran}`, rest = ["Ran with: #13", "Page tested: #14"];
  const canary = (...lines) => r.run(body("### Canary sandbox run", ...lines));
  fails(canary("The preview hub merged a feature.", line, ...rest), /"Stable ran:" stands beside the preview's own run, never in its place/, "no run of its own");
  fails(canary("Each ran: #13", line, "Page tested: #14"), /"Stable ran:" stands beside the preview's own run/, "Each ran in place of the run");
  fails(canary(`Ran on: ${r.head}`, line, ...rest), /says nothing of what the hub did/, "nothing said of the run");
  fails(canary(`Ran on: ${r.head}`, line, "Each ran: #13", "Page tested: #14"), /says nothing of what the hub did/, "nothing but lines");
  const stable = released();
  stable.write("skills/hub/VERSION", "1.1.0\n");
  const head = stable.commit("Release 1.1.0");
  fails(stable.run(body(...evidence("Sandbox run", head), `Stable ran: #12 on ${head}`)), /"Stable ran:" is a line of a Canary release/, "a Stable release");
  const change = pages();
  fails(change.run(body(...evidence("Canary sandbox run", change.head), `Stable ran: #12 on ${change.head}`)), /"Stable ran:" is a line of a Canary release/, "no release");
  const first = repo();
  first.write("canary/skills/hub/VERSION", "0.1.0\n");
  const only = first.commit("The first release");
  fails(first.run(body(...evidence("Canary sandbox run", only), `Stable ran: #12 on ${only}`)), /No earlier release of this channel is in the history[^]*Take the "Stable ran:" line out, have the preview's own run reach every change since the last release, and name that run with a line Ran on: <full 40-character hash>\./, "no release before it");
});

test("every file on the always risky list exists and refuses the line, in its own channel only", () => {
  assert.ok(RISKY.length >= 18, "the script names no list of files that are always risky");
  const r = pages();
  for (const file of RISKY.flatMap((entry) => [entry, `canary/${entry}`])) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", file)), `${file} is on the list and does not exist`);
    r.git("checkout", "-q", "-B", "pr", r.head);
    r.write(path.extname(file) ? file : `${file}/new.cjs`, "changed");
    r.commit(file);
    const res = r.run(BOTH);
    fails(res, /always risky/, file);
    assert.ok(res.out.includes(`always risky (${file}`), res.out);
    assert.match(res.out, /put off to the next release/, `${file} refused the other channel's line too`);
  }
});

test("the line needs a reason of its own, where a reader sees it, and never counts beside a Ran on line", () => {
  const r = pages();
  const [, asked] = fs.readFileSync(path.join(__dirname, "..", ".github", "PULL_REQUEST_TEMPLATE.md"), "utf8").match(/^Run at release: (.+)$/m) || [];
  assert.ok(asked, "the template has no Run at release line");
  const run = (...lines) => r.run(body(...lines, ...later("Canary sandbox run")));
  const said = asked.replace(/[<>]/g, "");
  for (const why of ["", "<!-- later -->", "...", "&nbsp;&#8203;", "\u3164", "<only its look changes>", asked, said, said.replace("what", "What").replace("'", "\u2019"), `\`${asked}\`.`])
    fails(run(...later("Sandbox run", why)), /says nothing[^]*without angle brackets/, why);
  const [heading, line] = later("Sandbox run");
  for (const lines of [["<!--", line, "-->"], ["```", line, "```"], [`    ${line}`], []]) fails(run(heading, ...lines), /"Run at release: <reason>"/, lines.join(" / "));
  const held = run(...evidence("Sandbox run", r.head), line);
  assert.strictEqual(held.code, 0, held.out);
  assert.match(held.out, /The sandbox run named in its body/);
  fails(run(heading, `Ran on: ${r.head}`, line), /says nothing of what the hub did/);
  r.write(PAGE, "changed after the run");
  r.commit("after the run");
  for (const named of [r.head, r.head.slice(0, 7), "<full hash>"]) fails(run(...evidence("Sandbox run", named), line), /With a "Ran on:" line the run decides/, named);
});
