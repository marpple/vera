// .github/scripts/sandboxcheck.cjs, the sandbox check: a pull request that changes a file under skills/ or hooks/
// passes only when its body names, under "### Sandbox run", a commit whose changes there are the pull request's own, or
// puts the run of a change that is not risky off (AGENTS.md, "Check"). Each test builds a git repo in a temp folder and runs the script in it as the workflow does.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const script = path.join(__dirname, "..", ".github", "scripts", "sandboxcheck.cjs");
const RISKY = require(script).RISKY || [];
// No git config of the machine reaches the fixtures or the script, as in the other tests that build repos.
const gitEnv = { GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const made = [];
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

// A repo with a main branch and a pull request branch "pr" cut from it. Returns helpers bound to that repo.
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-sandboxcheck-"));
  made.push(dir);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...gitEnv } }).trim();
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const commit = (msg) => { git("add", "-A"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "main");
  write("skills/hub/SKILL.md", "one\ntwo\nthree\nfour\nfive\nsix\nseven\n");
  write("hooks/hooks.json", "{}\n");
  write("tests/a.test.cjs", "// a\n");
  commit("base");
  git("checkout", "-q", "-b", "pr");
  // body: the PR body as PR_BODY, or { event } to hand the script an event file instead, as the workflow does.
  const run = (body, base = git("rev-parse", "main"), head = git("rev-parse", "HEAD")) => {
    const env = { PATH: process.env.PATH, HOME: os.tmpdir(), ...gitEnv, BASE_SHA: base, HEAD_SHA: head };
    if (body && typeof body === "object") {
      env.GITHUB_EVENT_PATH = path.join(dir, "..", `${path.basename(dir)}-event.json`);
      fs.writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify(body.event));
      made.push(env.GITHUB_EVENT_PATH);
    } else env.PR_BODY = body;
    const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return { dir, git, write, commit, run };
}

const body = (...lines) => ["## What", "", "A change.", "", "## Verification", "", ...lines, "", "## Checklist", "", "- [x] One concern."].join("\n");

test("a pull request that changes nothing under skills/ or hooks/ passes without a sandbox run", () => {
  const r = repo();
  r.write("tests/a.test.cjs", "// a changed\n");
  r.commit("tests only");
  const res = r.run(body("`node --test` → pass"));
  assert.strictEqual(res.code, 0, res.out);
  assert.match(res.out, /no sandbox run is needed/);
});

test("a change under skills/ or hooks/ fails without a Sandbox run part, and says what to add", () => {
  for (const rel of ["skills/hub/SKILL.md", "hooks/hooks.json"]) {
    const r = repo();
    r.write(rel, "changed\n");
    r.commit(`change ${rel}`);
    const res = r.run(body("`node --test` → pass"));
    assert.strictEqual(res.code, 1, res.out);
    assert.ok(res.out.includes(rel), `the output does not name ${rel}: ${res.out}`);
    assert.match(res.out, /### Sandbox run/);
    assert.match(res.out, /Ran on: /);
  }
});

test("a Sandbox run part inside an HTML comment, as the template leaves it, does not count", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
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
  const res = r.run(body("x"), "", "");
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /BASE_SHA/);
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

test("the body comes from the event file when PR_BODY is not set, and an empty body has no part", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  const head = r.commit("change");
  let res = r.run({ event: { pull_request: { body: null } } });
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /no "### Sandbox run" part/);
  res = r.run({ event: { pull_request: { body: body("### Sandbox run", `Ran on: ${head}`, "The hub merged it.") } } });
  assert.strictEqual(res.code, 0, res.out);
});

test("a part GitHub hides behind an unclosed comment does not count, and a level 4 heading inside the part does not end it", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
  const head = r.commit("change");
  let res = r.run(body("<!-- a note never closed", "### Sandbox run", `Ran on: ${head}`, "The hub merged it."));
  assert.strictEqual(res.code, 1, res.out);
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
  const res = r.run(body("### Sandbox run", "", `Ran on: ${ran}`, "The hub merged it."));
  assert.strictEqual(res.code, 0, res.out);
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
  r.git("update-index", "--add", "--cacheinfo", `100644,${blob},Skills/hub/SKILL.md`);
  r.git("commit", "-q", "-m", "change");
  const head = r.git("rev-parse", "HEAD");
  let res = r.run(body("`node --test` → pass"));
  assert.strictEqual(res.code, 1, res.out);
  assert.match(res.out, /Skills\/hub\/SKILL\.md/);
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
  res = r.run(body("### Sandbox run", `Ran on: ${head}`, "The hub merged it."), r.git("rev-parse", "main"), head);
  assert.strictEqual(res.code, 0, res.out);
});

test("a comment opened inside a line is text, a part inside a code block is not a part, and output in a code block says what the hub did", () => {
  const r = repo();
  r.write("skills/hub/SKILL.md", "changed\n");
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
  const env = { PATH: process.env.PATH, HOME: os.tmpdir(), ...gitEnv, BASE_SHA: r.git("rev-parse", "main"), HEAD_SHA: r.git("rev-parse", "HEAD"),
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

test("Canary runtime changes require visible Canary evidence, not a Stable run or the template", () => {
  for (const file of ["Canary/Skills/hub/a", "canary/hooks/hooks.json", "canary/.claude-plugin/plugin.json"]) {
    const r = repo();
    r.write(file, "preview");
    const head = r.commit("package");
    const missing = r.run(body(...evidence("Sandbox run", head), "<!--", ...evidence("Canary sandbox run", head), "-->"));
    assert.strictEqual(missing.code, 1, file);
    assert.match(missing.out, /### Canary sandbox run/);
    assert.strictEqual(r.run(body(...evidence("Canary sandbox run", head))).code, 0, file);
  }
});

test("shared changes need both runs; a later Canary edit invalidates only the Canary run", () => {
  const r = repo();
  r.write("skills/hub/a", "shared");
  r.write("canary/skills/hub/a", "shared");
  const first = r.commit("shared");
  const stable = evidence("Sandbox run", first);
  const preview = evidence("Canary sandbox run", first);
  assert.strictEqual(r.run(body(...preview)).code, 1);
  assert.strictEqual(r.run(body(...stable)).code, 1);
  assert.strictEqual(r.run(body(...stable, ...preview)).code, 0);
  r.write("canary/skills/hub/a", "changed");
  const next = r.commit("preview only");
  assert.strictEqual(r.run(body(...stable, ...preview)).code, 1);
  assert.strictEqual(r.run(body(...stable, ...evidence("Canary sandbox run", next))).code, 0);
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

test("a change that is not risky passes with a Run at release line, and each changed channel needs its own part", () => {
  const r = pages();
  const res = r.run(BOTH);
  assert.strictEqual(res.code, 0, res.out);
  assert.match(res.out, /put off to the next release: one page's look; the release's run opens it\./);
  assert.strictEqual(r.run(body(...evidence("Sandbox run", r.head), ...later("Canary sandbox run"))).code, 0, "a run and a line, one for each channel");
  fails(r.run(body(...later("Sandbox run"))), /no "### Canary sandbox run" part/);
  fails(r.run(body(...later("Canary sandbox run"))), /no "### Sandbox run" part/);
  for (const [file, heading] of [[PAGE, "Sandbox run"], [`canary/${PAGE}`, "Canary sandbox run"]]) {
    const one = repo();
    one.write(file, "page");
    one.commit(heading);
    assert.strictEqual(one.run(body(...later(heading))).code, 0, heading);
  }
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

test("every file on the always risky list exists and refuses the line, in its own channel only", () => {
  assert.ok(RISKY.length >= 17, "the script names no list of files that are always risky");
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
  for (const why of ["", "<!-- later -->", "...", "&nbsp;&#8203;", "\u3164", "<only its look changes>", asked, said, said.replace("why", "Why").replace("'", "\u2019"), `\`${asked}\`.`])
    fails(run(...later("Sandbox run", why)), /gives no reason[^]*without angle brackets/, why);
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
