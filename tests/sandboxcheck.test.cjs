// .github/scripts/sandboxcheck.cjs, the sandbox check: a pull request that changes a file under skills/ or hooks/
// passes only when its body names, under "### Sandbox run", a commit whose changes there are the pull request's own
// (AGENTS.md, "Check"). Each test builds a git repo in a temp folder and runs the script in it as the workflow does.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const script = path.join(__dirname, "..", ".github", "scripts", "sandboxcheck.cjs");
const made = [];
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

// A repo with a main branch and a pull request branch "pr" cut from it. Returns helpers bound to that repo.
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-sandboxcheck-"));
  made.push(dir);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const commit = (msg) => { git("add", "-A"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "test");
  git("config", "commit.gpgsign", "false");
  write("skills/hub/SKILL.md", "one\ntwo\nthree\nfour\nfive\nsix\nseven\n");
  write("hooks/hooks.json", "{}\n");
  write("tests/a.test.cjs", "// a\n");
  commit("base");
  git("checkout", "-q", "-b", "pr");
  const run = (body, base = git("rev-parse", "main"), head = git("rev-parse", "HEAD")) => {
    const r = spawnSync(process.execPath, [script], {
      cwd: dir, encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: os.tmpdir(), PR_BODY: body, BASE_SHA: base, HEAD_SHA: head },
    });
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
