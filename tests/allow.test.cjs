// allow.cjs writes the permission rules an autonomy level gives a Claude Code or Codex worker into
// that worker's worktree only, and removes them so the worktree is as it was.
require("./git-env.cjs");
require("./real-git.cjs");
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "allow.cjs");
const CHANNELS = { Stable: SCRIPT, Canary: path.join(__dirname, "..", "canary", "skills", "hub", "scripts", "allow.cjs") };

const roots = [];
test.after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });

// A temp root holding a fresh git repo (the worktree), an empty HOME, and an empty Claude config dir, removed after the
// file's last test.
function lab(script = SCRIPT) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "allow-"));
  roots.push(root);
  const wt = path.join(root, "wt");
  for (const d of ["home", "cfg", "wt"]) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, "gitconfig"), "");
  const env = { ...process.env, HOME: path.join(root, "home"), CLAUDE_CONFIG_DIR: path.join(root, "cfg"),
    GIT_CONFIG_GLOBAL: path.join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  spawnSync("git", ["init", "-q", wt], { env });
  const run = (...args) => {
    const r = spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const git = (...args) => spawnSync("git", ["-C", wt, ...args], { env, encoding: "utf8" }).stdout;
  return { root, wt, env, run, git, file: path.join(wt, ".claude", "settings.local.json") };
}

// Every file under dir with its bytes, skipping git's own object store and index.
function snapshot(dir, skip = () => false) {
  const out = {};
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (skip(p)) return;
    if (e.isDirectory()) walk(p); else out[path.relative(dir, p)] = fs.readFileSync(p, "hex");
  });
  walk(dir);
  return out;
}

// A model of Claude Code's documented Bash rule syntax (not its real matcher): `*` is any text, and a trailing " *" also matches the bare command.
// gh posts the body file's text and an attached file to GitHub, so one outside the worktree would publish whatever it holds.
test("a gh pr create that posts a file outside the worktree asks, and one inside still runs", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && ![...p.ask, ...p.deny].some((r) => matches(r, cmd));
  for (const cmd of ["gh pr create --title t --body-file ~/.aws/credentials", "gh pr create --body-file /etc/passwd --title t",
    "gh pr create -F ~/.ssh/id_rsa", "gh pr create --title t -F /tmp/x", "gh pr create --body-file=$HOME/.netrc",
    "gh pr create --body-file ../../secret.txt", "gh pr create -F docs/../../x", "gh pr create --body-file=/etc/hosts",
    "gh pr create --body-file $HOME/x",
    // gh takes the value of a short flag glued to it, behind other short flags too, and --attach posts a file as well.
    "gh pr create --title t -F/etc/hosts", "gh pr create -F/etc/hosts --title t", "gh pr create --title t -F$HOME/.netrc", "gh pr create --title t -dF /etc/hosts", "gh pr create -dF/etc/hosts --title t",
    "gh pr create --title t -fF ~/x", "gh pr create --title t -eF$HOME/x", "gh pr create --title t -wF=/etc/hosts", "gh pr create --title t -dF../x", "gh pr create --title t -dF docs/../../x",
    "gh pr create --title t --body-file pr-body.md --attach /tmp/shot.png", "gh pr create --attach=~/shot.png --title t", "gh pr create --title t --attach ../shot.png#before"]) assert.ok(!allowed(cmd), `runs without a prompt: ${cmd}`);
  for (const cmd of ["gh pr create --title t --body-file pr-body.md", "gh pr create -F docs/pr.md --base feat/a", "gh pr create --title t -Fdocs/pr.md", "gh pr create --title t -dF pr-body.md", "gh pr create --title t -d -F pr-body.md",
    "gh pr create --title t --body-file pr-body.md --attach docs/shot.png#after"]) assert.ok(allowed(cmd), `${cmd} is no longer pre-allowed`);
});

// Protocol rule 13 (worker-spec.md) gives workers this form. The rules match command text, so a title can trip them:
// `..` after --body-file or after any -F ("Pre-Flight checks..."), " -R" or "--repo", and " -F" or "--attach" with a path. Rule 13 keeps those out of the title.
// Only medium asks about them: at high every gh pr create runs.
test("the gh pr create form protocol rule 13 gives runs, and the titles it rules out ask", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && ![...p.ask, ...p.deny].some((r) => matches(r, cmd));
  const form = (title) => `gh pr create --base main --assignee me --title "${title}" --body-file pr-body.md`;
  for (const title of ["Add retries", "Refuse gh pr merge in a Claude worker's worktree", "Use $HOME and ~ in the docs", "Add a Pre-Flight check", "Support A-F/G-Z in the index", "Read the PDF /docs names", "Take add-F$1 as a name"])
    assert.ok(allowed(form(title)), `asks: a title of ${title}`);
  assert.ok(allowed("rm pr-body.md"), "rm of the body file asks");
  for (const title of ["Add Pre-Flight checks...", "Read the -R flag of gh", "Explain --repo in the guide", "Support -F/--form in the upload", "Explain --attach /path"])
    assert.ok(!allowed(form(title)), `a title of ${title} now runs: rule 13 need not rule it out`);
  assert.ok(!allowed('gh pr create --base main --body-file pr-body.md --title "Wait for CI..."'), "the body file before a title with .. now runs: say so in rule 13");
});

function matches(rule, cmd) {
  if (rule === "Bash") return true; // a bare tool name matches every use of the tool
  if (!rule.startsWith("Bash(")) return false; // another tool: never a command
  const body = rule.match(/^Bash\((.*)\)$/)[1];
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const re = body.endsWith(" *") && body.indexOf("*") === body.length - 1
    ? esc(body.slice(0, -2)) + "( .*)?"
    : body.split("*").map(esc).join(".*");
  return new RegExp(`^${re}$`).test(cmd);
}

// Every level lets a worker rm without a prompt, outside the worktree too, and refuses the same few literal targets: the
// root, the home folder, the working folder, its parent and .git, bare or as one operand among others.
const RM_DENY = ["/", "~", "~/", ".", "./", "..", "../", ".git", ".git/", "./.git", "./.git/", ".git/*", "./.git/*"].flatMap((p) => // each folder also with a slash after it
  [`Bash(rm ${p})`, `Bash(rm * ${p})`, `Bash(rm ${p} *)`, `Bash(rm * ${p} *)`]);
const RM_RUNS = ["rm notes.txt", "rm .gitignore", "rm -rf src/old", "rm /tmp/x.txt", "rm -rf /tmp/x", "rm ../other/file", "rm -r ~/x", "rm $DIR/x", "rm -rf -- /tmp/x"];
const RM_REFUSED = ["rm /", "rm -rf /", "rm -rf ~", "rm -r ..", "rm -rf .", "rm -rf .git", "rm -r .git/hooks", "rm -rf ./.git", "rm -r ./.git/hooks", "rm -rf -- .git", "rm -rf .git src", "rm -rf src .."];

// A worker edits the body of its own pull request by its own judgment (the developer, 2026-12-29, #572): for Claude Code the
// one form runs that names no pull request, so gh edits the one of the worktree's branch. Ask outranks allow, and no rule
// names another gh pr edit, so each of those still asks. Codex keeps asking: a prefix rule would let a title through too.
const EDIT_ALLOW = ["Bash(gh pr edit --body-file *)"];
const EDIT_ASK = ["Bash(gh pr edit --body-file * *)", ...["/", "~", "$", "-", '"', "'"].map((p) => `Bash(gh pr edit --body-file ${p}*)`), "Bash(gh pr edit --body-file *..*)"];
const EDIT_RUNS = ["gh pr edit --body-file pr-body.md", "gh pr edit --body-file notes/body.md"];
// The first two are what a worker ran in a real hub run of this change: Claude Code stopped at "Rule Bash(gh pr edit --body-file * *) … says to ask".
const EDIT_ASKS = ["gh pr edit --body-file pr-body.md 2>&1", "gh pr edit --body-file pr-body.md 2>&1 | tail -2", "gh pr edit 12 --body-file pr-body.md", "gh pr edit --body-file pr-body.md 12", "gh pr edit --body-file pr-body.md --title t",
  "gh pr edit --title t --body-file pr-body.md", "gh pr edit 12 --title t", "gh pr edit 12 --base main", "gh pr edit --base main", "gh pr edit --body-file pr-body.md --base main",
  "gh pr edit --body-file pr-body.md --add-label x", "gh pr edit 12 --add-reviewer u", "gh pr edit 12 --body text", "gh pr edit --body text", "gh pr edit -F pr-body.md",
  "gh pr edit --body-file=pr-body.md", "gh pr edit --body-file /tmp/x.md", "gh pr edit --body-file ~/x.md", "gh pr edit --body-file $TMPDIR/x.md", "gh pr edit --body-file ../x.md",
  "gh pr edit --body-file a/../../x.md", "gh pr edit --body-file -", "gh pr edit --body-file --title", 'gh pr edit --body-file "/tmp/x.md"', "gh pr edit --body-file '/tmp/x.md'",
  "gh pr edit --body-file pr-body.md https://github.com/o/r/pull/3", "gh pr edit --body-file pr-body.md -R o/r", "gh pr edit -R o/r --body-file pr-body.md",
  "gh pr close 12", "gh pr ready 12", "gh pr comment 12 --body-file pr-body.md", "gh pr review 12 --approve", "gh issue edit 3 --body-file pr-body.md"];

test("the edit of a worker's own pull request body runs at low, very-low and medium in its one form, and every other gh pr edit still asks", () => {
  for (const level of ["very-low", "low", "medium"]) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0, level);
    const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
    for (const r of EDIT_ALLOW) assert.ok(p.allow.includes(r), `${level}: allow lacks ${r}`);
    for (const r of EDIT_ASK) assert.ok(p.ask.includes(r), `${level}: ask lacks ${r}`);
    const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && ![...p.ask, ...p.deny].some((r) => matches(r, cmd));
    for (const cmd of EDIT_RUNS) assert.ok(allowed(cmd), `${level}: not pre-allowed: ${cmd}`);
    for (const cmd of [...EDIT_ASKS, "gh pr merge 12", "gh pr merge"]) assert.ok(!allowed(cmd), `${level}: runs without a prompt: ${cmd}`);
    if (level === "medium") for (const cmd of ["gh pr merge 12", "gh pr merge"]) assert.ok(p.deny.some((r) => matches(r, cmd)), `no longer denied: ${cmd}`);
  }
  // No Codex rule at any level names gh pr edit: there it asks as before (the real matcher: "the real Codex matcher gives ...").
  for (const level of ["very-low", "low", "medium", "high"]) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0, level);
    const text = fs.readFileSync(codexFiles(l.wt).rules, "utf8");
    assert.ok(!text.includes("edit"), `${level}: a Codex rule or its header names an edit`);
    for (const cmd of ["gh pr edit --body-file x", ...EDIT_RUNS, ...EDIT_ASKS.filter((c) => c.startsWith("gh pr edit"))]) assert.strictEqual(decide(codexRules(text), cmd), null, `${level}: ${cmd}`);
  }
  // High allows Bash by its bare name and asks about nothing, so it holds no rule for the edit; gh pr merge stays refused.
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  assert.deepStrictEqual([p.allow.includes("Bash"), p.ask, [...p.allow, ...p.deny].filter((r) => r.includes("gh pr edit"))], [true, [], []]);
  for (const cmd of ["gh pr merge 12", "gh pr merge"]) assert.ok(p.deny.some((r) => matches(r, cmd)), `high no longer denies: ${cmd}`);
});

test("low and very-low write the rm rules alone, and for Claude Code the body edit, kept out of git", () => {
  for (const level of ["low", "very-low"]) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0, level);
    assert.strictEqual(l.git("status", "--porcelain"), "", `${level}: the allow list shows in git status`);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(l.file, "utf8")), { permissions: { allow: ["Bash(rm *)", ...EDIT_ALLOW], ask: EDIT_ASK, deny: RM_DENY } }, level);
    const rules = codexRules(fs.readFileSync(codexFiles(l.wt).rules, "utf8"));
    const want = Object.fromEntries(Object.entries({ ...CODEX_WANT, ...CODEX_GAPS }).map(([cmd, d]) => [cmd, cmd.startsWith("rm ") ? d : null]));
    assert.deepStrictEqual(Object.fromEntries(Object.keys(want).map((cmd) => [cmd, decide(rules, cmd)])), want, level);
  }
});

test("medium and high write their rules kept out of git, and medium's change only with a change to medium itself", () => {
  const written = ["medium", "high"].map((level) => {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    assert.strictEqual(l.git("status", "--porcelain"), "", "the allow list shows in git status");
    return { level, settings: fs.readFileSync(l.file, "utf8"), rules: fs.readFileSync(codexFiles(l.wt).rules, "utf8") };
  });
  // The bytes medium writes into an empty worktree, since every level lets a worker rm. Medium decides what a worker may
  // run while the developer approves every merge: change these only with a change to medium itself.
  const sha = (text) => require("node:crypto").createHash("sha256").update(text).digest("hex");
  assert.strictEqual(sha(written[0].settings), "3fce301b6b209e518dc783a51e6577ccf7124cef5ae947580fdf6f06e55f5b17", "the medium Claude rules changed");
  assert.strictEqual(sha(written[0].rules), "20523022c7dadb1f0a376b0d50bb840cf7453b5b6f1cbc0074a014930f8f6186", "the medium Codex rules changed");
  assert.notStrictEqual(written[1].settings, written[0].settings, "high writes medium's Claude rules");
  assert.notStrictEqual(written[1].rules, written[0].rules, "high writes medium's Codex rules");
  const p = JSON.parse(written[0].settings).permissions;
  const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && ![...p.ask, ...p.deny].some((r) => matches(r, cmd));
  for (const cmd of ["git push", "git push -u origin HEAD", "git push --force-with-lease", "gh pr create --base main --title t",
    "rm src/old.js", "rm -f tests/a.test.cjs", "rm ../other/file", "rm -rf /tmp/x", "rm ~/x", "rm $DIR/x"]) assert.ok(allowed(cmd), `not pre-allowed: ${cmd}`);
  for (const cmd of ["git push --force", "git push -f origin x", "git push origin x --force", "git push origin +x",
    "git push -fu origin x", "git push -u origin --delete x", "git push -u origin :x", "git push -u origin x -d", "git push origin -f x", "git push origin --prune", "git push --mirror", "git push origin main",
    "git push origin HEAD:main", "git push -u origin main", "git push --force-with-lease origin main", "git push origin x -fu"]) assert.ok(!allowed(cmd), `runs without a prompt: ${cmd}`);
});

test("write merges into an existing file and remove restores its bytes", () => {
  const l = lab();
  fs.mkdirSync(path.dirname(l.file));
  const original = '{\n    "model": "opus",\n    "permissions": { "allow": ["Bash(gh pr create *)", "Bash(npm test)"] }\n}\n';
  fs.writeFileSync(l.file, original);
  fs.writeFileSync(path.join(l.wt, ".gitignore"), ".claude/settings.local.json\n");
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const merged = JSON.parse(fs.readFileSync(l.file, "utf8"));
  assert.strictEqual(merged.model, "opus");
  assert.ok(merged.permissions.allow.includes("Bash(npm test)"));
  assert.ok(merged.permissions.allow.includes("Bash(git push -u origin HEAD)"));
  assert.strictEqual(merged.permissions.allow.filter((r) => r === "Bash(gh pr create *)").length, 1);
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.strictEqual(fs.readFileSync(l.file, "utf8"), original);
  assert.strictEqual(l.run("check", l.wt).code, 0, "check reports a rule the original file held");
});

test("remove leaves nothing where there was nothing, and check says so", () => {
  for (const [level, rule] of [["medium", /allow Bash\(gh pr create \*\) in /], ["high", /allow Bash in /]]) {
    const l = lab();
    const before = snapshot(l.wt, (p) => p.endsWith(".git"));
    assert.strictEqual(l.run("check", l.wt).code, 0);
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    const found = l.run("check", l.wt);
    assert.notStrictEqual(found.code, 0, `${level}: check passed while the allow list exists`);
    assert.match(found.out, rule, level);
    assert.match(found.out, /vera-hub\.rules/, `${level}: check does not name the Codex rules`);
    assert.strictEqual(l.run("remove", l.wt).code, 0);
    assert.deepStrictEqual(snapshot(l.wt, (p) => p.endsWith(".git")), before, level);
    assert.strictEqual(l.run("check", l.wt).code, 0, level);
  }
});

// #143: the text said "a two-letter bundle" while the rules held f with only u, d, q, and v, so git push -f4 ran. The
// letters are every other one-letter flag of git push -h (git 2.50), read out of allow.cjs so that the rules, this
// test, and the sentence of allow-list.md that names them cannot drift apart.
const BUNDLED = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "scripts", "allow.cjs"), "utf8").match(/\nconst BUNDLED = (\[[^\]]*\]);/)[1]);
const BUNDLES = ["-ff", ...BUNDLED.flatMap((c) => [`-f${c}`, `-${c}f`])];

test("high refuses -f bundled with every other one-letter flag of git push, and allow-list.md names those letters", () => {
  assert.deepStrictEqual([...BUNDLED].sort(), ["4", "6", "d", "n", "o", "q", "u", "v"]);
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const deny = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions.deny;
  const held = [...new Set(deny.map((r) => (r.match(/^Bash\(git push (-[a-z0-9]{2}) \*\)$/) || [])[1]).filter(Boolean))];
  assert.deepStrictEqual(held.sort(), [...BUNDLES].sort(), "the rules hold other two-letter bundles than BUNDLED gives");
  const codex = fs.readFileSync(codexFiles(l.wt).rules, "utf8");
  const rules = codexRules(codex);
  for (const b of BUNDLES)
    for (const cmd of [`git push ${b} origin x`, `git push -u ${b} origin HEAD`, `git push origin ${b} x`, `git push -u origin HEAD ${b}`, `git push --force-with-lease ${b}`])
      assert.strictEqual(decide(rules, cmd), "forbidden", `the high Codex rules do not refuse: ${cmd}`);
  const text = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "references", "allow-list.md"), "utf8");
  const named = text.match(/a plain force push \(`-f` alone or in a two-letter bundle with one of ((?:`[a-z0-9]`, )+)in either order, or `-ff`, such as `-fu` or `-4f`; `--force`; a `\+<ref>`\)/);
  assert.ok(named, "allow-list.md no longer names the letters of the bundles");
  assert.deepStrictEqual(named[1].match(/[a-z0-9]/g), BUNDLED, "allow-list.md names other letters than allow.cjs holds");
  assert.match(text, /its force push rules hold the same two-letter bundles as the Claude rules, where `medium` holds only `u`, `d`, `q`, and `v`\./);
});

// At high the developer is not in the loop: a worker runs every command and edit without a prompt, and what would break
// the hub's own rules is refused, never asked, so it never waits for an answer. So is an rm of the literal targets every
// level refuses (RM_DENY): Claude Code's own checks still ask before an rm of a critical path, and no rule here can change that.
const HIGH_REFUSED = ["gh pr merge", "gh pr merge 12", "gh pr merge 12 --squash", "gh pr merge --admin 12",
  "git push origin main", "git push origin master", "git push -u origin main", "git push origin HEAD:main",
  "git push origin HEAD:refs/heads/master", "git push origin refs/heads/main", "git push --force-with-lease origin main",
  "git push origin main --force-with-lease", "git push origin :main", "git push origin --delete master", "git push --mirror",
  "git push origin --all", "git push --branches origin",
  "git push --force", "git push -f origin x", "git push origin x --force", "git push origin +x", "git push -u origin +HEAD:feat/x",
  // gh takes -R before pr; -f in a two-letter bundle is BUNDLED of allow.cjs, read below; git -C <path> push is a push all the same.
  "gh -R o/r pr merge", "gh -R o/r pr merge 12 --squash", "gh -Ro/r pr merge 12", "gh --repo o/r pr merge 12", "gh --repo=o/r pr merge",
  "git push -f4 origin x", "git push -f6 origin x", "git push -4f origin x", "git push origin x -fn", "git push -fo ci.skip origin x",
  ...BUNDLES.flatMap((f) => [`git -C ../wt push ${f} origin x`, `git -C ../wt push origin x ${f}`]),
  ...BUNDLES.flatMap((f) => [`git push ${f} origin x`, `git push origin x ${f}`, `git push origin ${f} x`]),
  "git -C ../wt push origin main", "git -C ../wt push origin HEAD:master", "git -C ../wt push -f", "git -C ../wt push --force origin x",
  "git -C ../wt push origin +x", "git -C ../wt push --mirror", "git -C ../wt push origin x -fu"];

test("high allows every command and edit, an rm outside the worktree included, and refuses only what breaks the hub's rules and the rm targets every level refuses", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  assert.deepStrictEqual(p.ask, [], "high asks about something: a prompt waits for a developer who is not there");
  for (const tool of ["Bash", "Edit", "Write", "Read", "NotebookEdit", "Glob", "Grep", "WebFetch", "WebSearch"])
    assert.ok(p.allow.includes(tool), `high does not allow every use of ${tool}`);
  // Without it Claude Code refuses a harmless rm for a dot that another command of its line passes (#758). It allows no command that Bash does not.
  assert.deepStrictEqual(p.allow.filter((r) => r.startsWith("Bash")), ["Bash", "Bash(rm *)"], "high allows rm by name beside Bash, as every other level does");
  assert.doesNotMatch(JSON.stringify(p), /\(\*\)/, "a (*) rule keeps a file tool inside the working directories");
  const denied = (cmd) => p.deny.some((r) => matches(r, cmd));
  const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && !denied(cmd);
  // Outside medium's list, and the forms medium asks about.
  for (const cmd of ["npm install", "npm test", "node --test", "git commit -m x", "git rebase origin/main", "curl -s https://example.com",
    "gh pr create --title t --body-file /tmp/body.md", "gh pr create --repo o/r --title t", 'gh pr create --title "Add Pre-Flight checks..." --body-file b.md',
    "rm pr-body.md", ...RM_RUNS]) assert.ok(allowed(cmd), `high does not run without a prompt: ${cmd}`);
  assert.deepStrictEqual(p.deny.filter((r) => r.startsWith("Bash(rm ")), RM_DENY, "high refuses another rm than every level does");
  // The protocol's own forms are never refused.
  for (const cmd of ["git push", "git push -u origin HEAD", "git push --force-with-lease", "git push origin feat/main-fix",
    "git push -u origin HEAD:feat/main", "gh pr create --base main --assignee me --title t --body-file pr-body.md",
    "gh pr create --base feat/a --title t", "gh pr create --title \"Refuse gh pr merge in a Claude worker's worktree\" --body-file pr-body.md",
    "git -C ../wt push -u origin HEAD", "git -C ../wt push", "git -C ../wt push --force-with-lease", "git -C ../domain push origin feat/domain"])
    assert.ok(allowed(cmd), `high refuses a form the protocol uses: ${cmd}`);
  for (const cmd of [...HIGH_REFUSED, ...RM_REFUSED]) assert.ok(denied(cmd), `high does not refuse: ${cmd}`);
});

test("a level change from medium to high and back gives each level its rules, and remove and check end clean", () => {
  const l = lab();
  const before = snapshot(l.wt, (p) => p.endsWith(".git"));
  const read = () => [fs.readFileSync(l.file, "utf8"), fs.readFileSync(codexFiles(l.wt).rules, "utf8")];
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const medium = read();
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const high = read();
  assert.notDeepStrictEqual(high, medium);
  assert.ok(!JSON.parse(high[0]).permissions.allow.includes("Bash(gh pr create *)"), "high kept a medium rule");
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  assert.deepStrictEqual(read(), medium, "back at medium, the rules differ from medium's");
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  assert.deepStrictEqual(read(), high);
  assert.notStrictEqual(l.run("check", l.wt).code, 0, "check passed while the high rules exist");
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.deepStrictEqual(snapshot(l.wt, (p) => p.endsWith(".git")), before);
  assert.strictEqual(l.run("check", l.wt).code, 0);
});

test("high keeps the developer's own rules and takes out only its own", () => {
  const l = lab();
  fs.mkdirSync(path.dirname(l.file));
  const original = '{\n  "permissions": { "allow": ["Bash(npm test)"], "ask": ["Bash(git push *)"], "deny": ["Read(./.env)"] }\n}\n';
  fs.writeFileSync(l.file, original);
  fs.writeFileSync(path.join(l.wt, ".gitignore"), ".claude/settings.local.json\n");
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  assert.deepStrictEqual(p.ask, ["Bash(git push *)"], "high dropped the developer's ask rule");
  assert.ok(p.deny.includes("Read(./.env)") && p.allow.includes("Bash(npm test)") && p.allow.includes("Bash"));
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.strictEqual(fs.readFileSync(l.file, "utf8"), original);
});

test("never a bypass mode, never a file outside the worktree", () => {
  for (const level of ["low", "medium", "high"]) {
    const l = lab();
    const outside = snapshot(l.root, (p) => p === l.wt);
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    const text = fs.existsSync(l.file) ? fs.readFileSync(l.file, "utf8") : "";
    assert.doesNotMatch(text, /bypassPermissions|defaultMode|dangerously|disableBypass/);
    assert.deepStrictEqual(snapshot(l.root, (p) => p === l.wt), outside);
    l.run("remove", l.wt);
    assert.deepStrictEqual(snapshot(l.root, (p) => p === l.wt), outside);
  }
});

test("skips the Claude rules when they would show in git and the repo owns .claude/.gitignore, and still writes the Codex rules", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  fs.mkdirSync(path.dirname(l.file));
  fs.writeFileSync(path.join(l.wt, ".claude", ".gitignore"), "cache/\n");
  const before = snapshot(l.wt, (p) => p.endsWith(".git"));
  const r = l.run("write", l.wt, "medium");
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /not written: .*\.claude/);
  assert.ok(!fs.existsSync(l.file), "wrote a file git would show");
  assert.strictEqual(fs.readFileSync(path.join(l.wt, ".claude", ".gitignore"), "utf8"), "cache/\n");
  assert.ok(fs.existsSync(c.rules) && fs.existsSync(c.ignore), "a Codex worker lost its rules over the Claude half");
  assert.strictEqual(l.git("status", "--porcelain"), "?? .claude/\n", "the Codex rules show in git status");
  assert.notStrictEqual(l.run("check", l.wt).code, 0, "check passed while the Codex rules exist");
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.deepStrictEqual(snapshot(l.wt, (p) => p.endsWith(".git")), before);
  assert.strictEqual(l.run("check", l.wt).code, 0);
});

test("exits 1 and writes nothing when the repo owns both .gitignore files", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  fs.mkdirSync(path.dirname(l.file));
  fs.writeFileSync(path.join(l.wt, ".claude", ".gitignore"), "cache/\n");
  fs.mkdirSync(c.dir);
  fs.writeFileSync(c.ignore, "cache/\n");
  const before = snapshot(l.wt);
  const r = l.run("write", l.wt, "high");
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /\.claude/);
  assert.match(r.out, /\.codex/);
  assert.deepStrictEqual(snapshot(l.wt), before);
});

test("skips a half whose file git tracks, so git add -A never commits the rules", () => {
  for (const half of ["claude", "codex"]) {
    const l = lab();
    const c = codexFiles(l.wt);
    const [mine, other] = half === "claude" ? [l.file, c.rules] : [c.rules, l.file];
    fs.mkdirSync(path.dirname(mine), { recursive: true });
    fs.writeFileSync(mine, half === "claude" ? "{}\n" : "# the repo's own rules\n");
    l.git("add", mine);
    l.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "track");
    const r = l.run("write", l.wt, "medium");
    assert.strictEqual(r.code, 0, half);
    assert.match(r.out, /not written: .*tracked/, half);
    assert.strictEqual(fs.readFileSync(mine, "utf8"), half === "claude" ? "{}\n" : "# the repo's own rules\n", `${half}: overwrote a tracked file`);
    assert.ok(fs.existsSync(other), `${half}: the other half was not written`);
    assert.strictEqual(l.git("status", "--porcelain"), "", `${half}: the written half shows in git status`);
    assert.strictEqual(l.run("remove", l.wt).code, 0);
    assert.strictEqual(fs.readFileSync(mine, "utf8"), half === "claude" ? "{}\n" : "# the repo's own rules\n", `${half}: remove changed a tracked file`);
    assert.ok(!fs.existsSync(other), `${half}: remove left the other half`);
    assert.strictEqual(l.run("check", l.wt).code, 0, half);
  }
});

test("skips the half with a dangling symlink at any path it writes, creates nothing at its target, and writes the other half", () => {
  for (const rel of [".claude", ".claude/settings.local.json", ".claude/.gitignore", ".codex", ".codex/rules",
    ".codex/rules/vera-hub.rules", ".codex/.gitignore"]) {
    const l = lab();
    const target = path.join(l.root, "away");
    const link = path.join(l.wt, rel);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(target, link);
    const r = l.run("write", l.wt, "medium");
    assert.strictEqual(r.code, 0, rel);
    assert.match(r.out, /not written: .*symlink/, rel);
    assert.ok(!fs.existsSync(target), `${rel}: wrote through a dangling symlink`);
    assert.ok(fs.existsSync(rel.startsWith(".claude") ? codexFiles(l.wt).rules : l.file), `${rel}: the other half was not written`);
    assert.strictEqual(l.run("remove", l.wt).code, 0, rel);
    assert.ok(!fs.existsSync(target), `${rel}: remove wrote through a dangling symlink`);
  }
});

test("exits 1 when both halves hold a symlink", () => {
  const l = lab();
  const away = path.join(l.root, "away");
  fs.mkdirSync(away);
  fs.symlinkSync(away, path.join(l.wt, ".claude"));
  fs.symlinkSync(away, path.join(l.wt, ".codex"));
  const r = l.run("write", l.wt, "medium");
  assert.strictEqual(r.code, 1);
  assert.deepStrictEqual(fs.readdirSync(away), [], "wrote through the symlink");
});

test("a symlinked .claude skips only the Claude half, and with no record check, remove and low still pass", () => {
  const l = lab();
  const shared = path.join(l.root, "shared");
  fs.mkdirSync(shared);
  fs.writeFileSync(path.join(shared, "settings.local.json"), "{ not json");
  fs.symlinkSync(shared, path.join(l.wt, ".claude"));
  for (const args of [["check", l.wt], ["remove", l.wt], ["write", l.wt, "low"]]) assert.strictEqual(l.run(...args).code, 0, args[0]);
  const r = l.run("write", l.wt, "medium");
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /not written: .*\.claude.*symlink/);
  assert.deepStrictEqual(fs.readdirSync(shared), ["settings.local.json"], "wrote through the symlink");
  assert.ok(fs.existsSync(codexFiles(l.wt).rules), "a Codex worker lost its rules over a symlinked .claude");
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.strictEqual(l.run("check", l.wt).code, 0);
  assert.strictEqual(fs.readFileSync(path.join(shared, "settings.local.json"), "utf8"), "{ not json");
});

test("remove refuses to write through a symlink that replaced a file it wrote", () => {
  const l = lab();
  const away = path.join(l.root, "away");
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  fs.writeFileSync(away, "theirs\n");
  fs.rmSync(l.file);
  fs.symlinkSync(away, l.file);
  const r = l.run("remove", l.wt);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /symlink/);
  assert.strictEqual(fs.readFileSync(away, "utf8"), "theirs\n");
  assert.notStrictEqual(l.run("check", l.wt).code, 0, "check passed while the record is left");
});

test("broken JSON skips only the Claude half, and with no record check passes", () => {
  const l = lab();
  fs.mkdirSync(path.dirname(l.file));
  fs.writeFileSync(l.file, "{ not json");
  for (const args of [["check", l.wt], ["remove", l.wt], ["write", l.wt, "low"]]) assert.strictEqual(l.run(...args).code, 0, args[0]);
  const r = l.run("write", l.wt, "high");
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /not written: not valid JSON/);
  assert.doesNotMatch(r.out, /\n\s+at /, "stack trace");
  assert.ok(fs.existsSync(codexFiles(l.wt).rules), "a Codex worker lost its rules over broken Claude settings");
  assert.strictEqual(fs.readFileSync(l.file, "utf8"), "{ not json");
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.strictEqual(l.run("check", l.wt).code, 0);
});

test("settings that are not an object, or a permission list that is not an array, skip only the Claude half", () => {
  for (const text of ["null\n", '{"permissions":{"allow":"Bash(ls)"}}\n', "[]\n", '{"permissions":[]}\n']) {
    const l = lab();
    fs.mkdirSync(path.dirname(l.file));
    fs.writeFileSync(l.file, text);
    const r = l.run("write", l.wt, "high");
    assert.strictEqual(r.code, 0, text);
    assert.match(r.out, /not written: not valid JSON settings/, text);
    assert.doesNotMatch(r.out, /\n\s+at /, `${text}: stack trace`);
    assert.strictEqual(fs.readFileSync(l.file, "utf8"), text);
    assert.ok(fs.existsSync(codexFiles(l.wt).rules), `${text}: the Codex half was not written`);
  }
});

test("settings changed into a shape that is not valid after a write stop remove, check, and a level change with a plain message", () => {
  for (const text of ["null\n", '{"permissions":{"allow":"x"}}\n']) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, "high").code, 0);
    fs.writeFileSync(l.file, text);
    for (const args of [["write", l.wt, "medium"], ["write", l.wt, "low"], ["remove", l.wt], ["check", l.wt]]) {
      const r = l.run(...args);
      assert.strictEqual(r.code, 1, `${text} ${args[0]} ${args[2] || ""}`);
      assert.match(r.out, /not valid JSON settings/, `${text} ${args[0]}`);
      assert.doesNotMatch(r.out, /\n\s+at /, `${text} ${args[0]}: stack trace`);
    }
    assert.strictEqual(fs.readFileSync(l.file, "utf8"), text);
  }
});

test("remove leaves a .gitignore it made when its text changed since, and says so", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  const ignore = path.join(l.wt, ".claude", ".gitignore");
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  fs.appendFileSync(ignore, "cache/\n");
  fs.appendFileSync(c.ignore, "cache/\n");
  const kept = [fs.readFileSync(ignore, "utf8"), fs.readFileSync(c.ignore, "utf8")];
  const r = l.run("remove", l.wt);
  assert.strictEqual(r.code, 0);
  assert.deepStrictEqual([fs.readFileSync(ignore, "utf8"), fs.readFileSync(c.ignore, "utf8")], kept);
  assert.match(r.out, /\.claude\/\.gitignore/);
  assert.match(r.out, /\.codex\/\.gitignore/);
  assert.ok(!fs.existsSync(l.file) && !fs.existsSync(c.rules), "remove left the rules");
});

test("refuses a path that is not a worktree, and broken JSON in a file it wrote, with a plain message", () => {
  const l = lab();
  const away = path.join(l.root, "away");
  fs.mkdirSync(away);
  const notRepo = l.run("write", away, "medium");
  assert.strictEqual(notRepo.code, 2);
  assert.doesNotMatch(notRepo.out, /\n\s+at /, "stack trace");
  assert.deepStrictEqual(fs.readdirSync(away), [], "left a directory in a path that is not a worktree");
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  fs.writeFileSync(l.file, "{ not json");
  for (const args of [["remove", l.wt], ["check", l.wt]]) {
    const r = l.run(...args);
    assert.strictEqual(r.code, 1, args[0]);
    assert.match(r.out, /not valid JSON/);
    assert.doesNotMatch(r.out, /\n\s+at /, "stack trace");
  }
  assert.strictEqual(fs.readFileSync(l.file, "utf8"), "{ not json");
});

// Exit 1 means "something it wrote is still there" to check and "wrote neither half" to write, so a crash must not exit 1.
test("without git, each command says so in one line and exits 2", () => {
  const l = lab();
  const empty = path.join(l.root, "nobin");
  fs.mkdirSync(empty);
  const env = { ...process.env, PATH: empty };
  for (const args of [["check", l.wt], ["remove", l.wt], ["write", l.wt, "medium"]]) {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8" });
    assert.strictEqual(r.status, 2, args[0]);
    assert.match(r.stderr, /^git did not run: .*\n$/, args[0]);
    assert.strictEqual(r.stdout, "", args[0]);
  }
});

test("at every level an rm runs, outside the worktree too, and one of a critical literal target is refused, never asked", () => {
  for (const level of ["very-low", "low", "medium", "high"]) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    const { allow, ask, deny } = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
    const hit = (list, cmd) => list.some((r) => matches(r, cmd));
    assert.deepStrictEqual([...RM_RUNS, ...RM_REFUSED].filter((cmd) => hit(ask, cmd)), [], `${level} asks about an rm`);
    for (const cmd of RM_RUNS) assert.ok(hit(allow, cmd) && !hit(deny, cmd), `${level} does not run without a prompt: ${cmd}`);
    for (const cmd of RM_REFUSED) assert.ok(hit(deny, cmd), `${level} does not refuse: ${cmd}`);
  }
});

test("a gh pr create to another repo asks, and --base still runs", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && ![...p.ask, ...p.deny].some((r) => matches(r, cmd));
  for (const cmd of ["gh pr create --repo o/r --title t", "gh pr create --title t --repo o/r", "gh pr create --repo=o/r",
    "gh pr create --title t --repo=o/r", "gh pr create -R o/r", "gh pr create --title t -R o/r",
    "gh pr create -Ro/r", "gh pr create --title t -Ro/r"]) assert.ok(!allowed(cmd), `runs without a prompt: ${cmd}`);
  for (const cmd of ["gh pr create --base feat/a --title t", "gh pr create --title t --body b"]) assert.ok(allowed(cmd), `${cmd} is no longer pre-allowed`);
});

const MERGE_DENY = ["Bash(gh pr merge)", "Bash(gh pr merge *)"];

test("a gh pr merge is denied in every form, and the gh commands a worker uses still run", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  for (const r of MERGE_DENY) assert.ok(p.deny.includes(r), `deny lacks ${r}`);
  const denied = (cmd) => p.deny.some((r) => matches(r, cmd));
  const allowed = (cmd) => p.allow.some((r) => matches(r, cmd)) && ![...p.ask, ...p.deny].some((r) => matches(r, cmd));
  for (const cmd of ["gh pr merge 12", "gh pr merge 12 --squash", "gh pr merge --admin 12", "gh pr merge"])
    assert.ok(denied(cmd), `not denied: ${cmd}`);
  assert.ok(allowed("gh pr create --base feat/a --title t"), "gh pr create --base is no longer pre-allowed");
  for (const cmd of ["gh pr view 12", "gh pr checks 12 --watch", "gh pr comment 12 --body-file r.md", "gh pr edit 12 --base main",
    "gh pr ready 12 --undo"])
    assert.ok(![...p.allow, ...p.ask, ...p.deny].some((r) => matches(r, cmd)), `a rule matches ${cmd}`);
});

test("the gh pr merge deny rules are written at medium and high and not at low", () => {
  for (const level of ["medium", "high"]) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    const { deny } = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
    for (const r of MERGE_DENY) assert.ok(deny.includes(r), `${level} lacks ${r}`);
  }
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "low").code, 0);
  const { allow, deny } = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
  assert.deepStrictEqual([...allow, ...deny].filter((r) => !r.startsWith("Bash(rm ") && !EDIT_ALLOW.includes(r)), [], "low wrote another rule than the rm ones and the body edit");
});

test("a worktree written before the gh pr merge deny rules still removes, checks and changes level cleanly", () => {
  // write at the same level is what a resumed hub runs: it must bring the rules up to date too.
  for (const next of [["remove"], ["write", "low"], ["write", "medium"], ["write", "high"]]) {
    const l = lab();
    const record = path.join(l.wt, ".git", "vera-hub-allow.json");
    const before = snapshot(l.wt, (p) => p.endsWith(".git"));
    assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
    // Rewrite file and record as the previous version made them: the same rules without the merge denies.
    const strip = (list) => list.filter((r) => !MERGE_DENY.includes(r));
    const settings = JSON.parse(fs.readFileSync(l.file, "utf8"));
    settings.permissions.deny = strip(settings.permissions.deny);
    const rec = JSON.parse(fs.readFileSync(record, "utf8"));
    rec.claude.added.deny = strip(rec.claude.added.deny);
    rec.claude.written = JSON.stringify(settings, null, 2) + "\n";
    fs.writeFileSync(l.file, rec.claude.written);
    fs.writeFileSync(record, JSON.stringify(rec, null, 2) + "\n");
    assert.notStrictEqual(l.run("check", l.wt).code, 0, "check passed while the old rules exist");
    const r = l.run(next[0], l.wt, ...next.slice(1));
    assert.strictEqual(r.code, 0, `${next.join(" ")}: ${r.out}`);
    if (next[0] === "write") {
      const { deny } = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions;
      for (const m of MERGE_DENY) assert.strictEqual(deny.includes(m), next[1] !== "low", `${next.join(" ")}: ${m}`);
      assert.strictEqual(l.run("remove", l.wt).code, 0);
    }
    assert.deepStrictEqual(snapshot(l.wt, (p) => p.endsWith(".git")), before, next.join(" "));
    assert.strictEqual(l.run("check", l.wt).code, 0, next.join(" "));
  }
});

// A model of Codex's prefix_rule matching (not its real matcher): each pattern position is a literal or a list of
// alternatives, a rule matches any command that starts with its pattern, and the most restrictive decision wins.
const RANK = { allow: 1, prompt: 2, forbidden: 3 };
const codexFiles = (wt) => ({ dir: path.join(wt, ".codex"), rules: path.join(wt, ".codex", "rules", "vera-hub.rules"),
  ignore: path.join(wt, ".codex", ".gitignore") });
function codexRules(text) {
  return [...text.matchAll(/prefix_rule\(([\s\S]*?)\n\)/g)].map(([, body]) => {
    const field = (k) => { const m = body.match(new RegExp(`^\\s*${k} = (.*),$`, "m")); return m ? JSON.parse(m[1]) : undefined; };
    return { pattern: field("pattern"), decision: field("decision"), match: field("match") || [], notMatch: field("not_match") || [] };
  });
}
const tokens = (e) => (Array.isArray(e) ? e : e.split(" "));
const hits = (rule, cmd) => tokens(cmd).length >= rule.pattern.length && rule.pattern.every((p, i) => [].concat(p).includes(tokens(cmd)[i]));
const decide = (rules, cmd) => rules.filter((r) => hits(r, cmd)).map((r) => r.decision).sort((a, b) => RANK[b] - RANK[a])[0] || null;

// The decision each command needs. A prefix allow covers whatever follows it, so the forms that reach main, widen the
// push, or force it through an allowed prefix need their own rule; -f with --force-with-lease drops the lease.
const CODEX_WANT = {
  "git push -u origin HEAD": "allow", "git push --force-with-lease": "allow",
  "gh pr create --title t": "allow", "gh pr create --base feat/a --title t": "allow", "gh pr create --title x --body y": "allow",
  "gh pr create --base feat/a --title x --body y": "allow",
  // No Codex rule names the body edit of protocol rule 6d, at any level, nor another gh pr edit: each asks as before.
  "gh pr edit --body-file pr-body.md": null, "gh pr edit --body-file x": null, "gh pr edit --body-file pr-body.md 12 --title t": null, "gh pr edit 12 --body-file pr-body.md": null, "gh pr edit 12 --title t": null, "gh pr edit --title t --body-file pr-body.md": null,
  "gh pr edit 12 --base main": null, "gh pr edit --base main": null, "gh pr edit --body text": null, "gh pr edit -F pr-body.md": null, "gh pr edit --body-file=pr-body.md": null,
  "gh pr close 12": null, "gh pr merge 12": "prompt", "gh pr merge 12 --squash": "prompt",
  "git push --force origin HEAD": "forbidden", "git push -f": "forbidden", "git push origin --force": "forbidden",
  "git push origin -f x": "forbidden", "git push -u origin HEAD --force": "forbidden", "git push -u origin HEAD -f": "forbidden",
  "git push -u origin HEAD -fu": "forbidden", "git push -u origin HEAD -uf": "forbidden", "git push -fu origin HEAD": "forbidden",
  "git push origin -uf HEAD:main": "forbidden", "git push --set-upstream origin HEAD --force": "forbidden",
  "git push --force-with-lease --force": "forbidden", "git push --force-with-lease -f": "forbidden",
  "git push --force-with-lease -fu": "forbidden",
  "gh pr create --repo o/r": "prompt", "gh pr create -R o/r": "prompt",
  "rm -rf .git": "forbidden", "rm -rf /": "forbidden", "rm -r ..": "forbidden", "rm -fr ~": "forbidden", "rm -Rf .git/": "forbidden",
  "rm -rf .": "forbidden", "rm -rf ./": "forbidden", "rm -rf *": "forbidden", "rm -rf ./.git": "forbidden", "rm -rf ./.git/": "forbidden",
  "rm -rf -- /": "forbidden", "rm -rf -- ~": "forbidden", "rm -rf -- ..": "forbidden", "rm -r -f /": "forbidden",
  "rm notes.txt": "allow", "rm -rf src": "allow", "rm -rf -- src": "allow",
  "git push origin HEAD:main": "prompt", "git push origin main": "prompt", "git push origin master": "prompt",
  "git push origin HEAD:master": "prompt", "git push -u origin main": "prompt", "git push -u origin refs/heads/main": "prompt",
  "git push origin +HEAD:main": "prompt", "git push origin :main": "prompt", "git push origin --delete main": "prompt",
  "git push origin HEAD:refs/heads/main": "prompt", "git push origin +HEAD:refs/heads/main": "prompt",
  "git push origin --force-with-lease HEAD:main": "prompt", "git push --set-upstream origin main": "prompt",
  "git push origin feat/a": null, "git push --set-upstream origin HEAD": null,
  "git push --force-with-lease origin x": "prompt", "git push --force-with-lease origin main": "prompt",
  "git push --force-with-lease origin HEAD:main": "prompt", "git push --force-with-lease origin +HEAD:main": "prompt",
  "git push --force-with-lease origin --force": "prompt", "git push --force-with-lease --mirror": "prompt",
  "git push --force-with-lease --all": "prompt", "git push --force-with-lease --delete": "prompt",
  "git push --force-with-lease -u origin HEAD:main": "prompt", "git push --force-with-lease --set-upstream origin main": "prompt",
  "git push --force-with-lease --no-verify origin +HEAD:main": "prompt", "git push --force-with-lease -q origin --delete main": "prompt",
  "git push --force-with-lease --repo=origin HEAD:main": "prompt", "git push --force-with-lease HEAD:main": "prompt",
  "git push --force-with-lease --force-if-includes origin main": "prompt", "git push --force-with-lease -v": "prompt",
  "git push --force-with-lease -o ci.skip": "prompt",
  "git push -u origin HEAD +HEAD:main": "prompt", "git push -u origin HEAD HEAD:main": "prompt",
  "git push -u origin HEAD +HEAD:master": "prompt", "git push -u origin HEAD main": "prompt",
  "git push -u origin HEAD :main": "prompt", "git push -u origin HEAD --delete main": "prompt",
  "git push -u origin HEAD -d main": "prompt", "git push -u origin HEAD --mirror": "prompt",
  "git push -u origin HEAD --all": "prompt", "git push -u origin HEAD --tags": "prompt", "git push -u origin HEAD --prune": "prompt",
  "git push -u origin HEAD HEAD:refs/heads/main": "prompt", "git push -u origin HEAD +HEAD:refs/heads/main": "prompt",
  "git push -u origin HEAD :refs/heads/master": "prompt", "git push -u origin HEAD --no-verify +HEAD:main": "prompt",
  "git push -u origin HEAD -o ci.skip --force": "prompt", "git push -u origin HEAD --force-with-lease": "prompt",
  "git push --set-upstream origin HEAD +HEAD:main": "prompt",
  // flags before the remote
  "git push -d origin feat/x": "prompt", "git push --delete origin feat/x": "prompt", "git push --mirror": "prompt",
  "git push --mirror origin": "prompt", "git push --all origin": "prompt", "git push --prune origin": "prompt",
  "git push --no-verify origin main": "prompt", "git push -q origin HEAD:main": "prompt",
  "git push --no-verify -u origin HEAD:main": "prompt", "git push --no-verify --force": "forbidden",
  "git push -v -f origin HEAD": "forbidden", "git push --quiet origin --delete feat/x": "prompt",
  "git push origin HEAD --force": "forbidden", "git push origin HEAD -f": "forbidden",
  "git push origin -u HEAD:main": "prompt", "git push origin -u main": "prompt", "git push origin --set-upstream main": "prompt",
  "git push origin +HEAD": "prompt", "git push -u origin HEAD +HEAD": "prompt",
  "git push origin --force-with-lease main": "prompt", "git push --force-with-lease origin HEAD": "prompt",
  "git push -u origin HEAD:refs/heads/main": "prompt",
  "rm -rf ./*": "forbidden", "rm -rf ../": "forbidden", "rm -rf ~/": "forbidden", "rm -rf -- .git": "forbidden", "rm -f -r .git": "forbidden",
  "rm -rf .git .": "forbidden", "rm .git": "forbidden", "rm -r -f -- /": "forbidden", "rm --recursive --force .git": "forbidden",
  "gh pr merge 1": "prompt", "gh pr merge 1 --admin": "prompt",
  // two flags before the remote, or a flag after it
  "git push -u -f origin HEAD": "forbidden", "git push -u --force origin HEAD": "forbidden",
  "git push --set-upstream --force origin HEAD": "forbidden", "git push --no-verify -u -f origin HEAD": "forbidden",
  "git push -u --delete origin feat/x": "prompt", "git push -u -d origin feat/x": "prompt", "git push -q --delete origin feat/x": "prompt",
  "git push --no-verify -d origin feat/x": "prompt", "git push --no-verify --mirror": "prompt", "git push -v --all origin": "prompt",
  "git push --no-verify --force-with-lease origin main": "prompt", "git push -q --force-with-lease": "prompt",
  "git push --force-if-includes --force-with-lease origin main": "prompt",
  "git push -u --no-verify origin HEAD:main": "prompt", "git push --no-verify --no-verify origin main": "prompt",
  "git push origin --no-verify HEAD:main": "prompt", "git push origin --no-verify main": "prompt", "git push origin -q HEAD:main": "prompt",
  "git push origin HEAD --delete feat/x": "prompt", "git push origin HEAD :main": "prompt", "git push origin HEAD +HEAD:main": "prompt",
  "git push -dq origin feat/x": "prompt", "git push -qd origin feat/x": "prompt", "git push -ud origin feat/x": "prompt",
  "git push -du origin feat/x": "prompt", "git push --porcelain origin main": "prompt", "git push --thin origin main": "prompt",
  "git push -u origin --force": "forbidden", "git push -u origin -f": "forbidden", "git push --set-upstream origin --force": "forbidden",
  "git push --no-verify origin --force": "forbidden", "git push origin -u --force": "forbidden", "git push origin -u -f HEAD": "forbidden",
  "git push origin --no-verify --force": "forbidden", "git push -q origin HEAD --force": "forbidden",
  "git push --no-verify origin HEAD -f": "forbidden",
  "git push --no-verify -u origin --force": "forbidden", "git push -u --no-verify origin -f": "forbidden",
  "git push --no-verify -u origin HEAD --force": "forbidden",
  "git push --no-verify origin HEAD --delete feat/x": "prompt", "git push --no-verify origin HEAD +HEAD:main": "prompt",
  "git push --no-verify -u origin HEAD": null, "git push --no-verify origin feat/a": null,
  "rm -rf .*": "forbidden", "rm -rf ./.*": "forbidden", "rm -rf /*": "forbidden", "rm -rf ~/*": "forbidden", "rm -rf ../*": "forbidden",
  "rm -r -f ./*": "forbidden", "rm -rf -- ./*": "forbidden",
};
// Forms no prefix rule can name: Codex cannot say "exactly this argument list", so they keep the decision of the prefix
// they start with. The rules file header names each kind; a change here means the header must change too.
const CODEX_GAPS = {
  "git push -u origin HEAD HEAD~3:main": "allow", "git push -u origin HEAD feat/a +HEAD:main": "allow",
  "git push -u origin HEAD :feat/other-worker": "allow", "git push -u origin HEAD +feat/other-worker": "allow",
  "git push -u origin HEAD --force-with-lease=main +HEAD:main": "allow",
  "gh pr create --title x --repo o/r": "allow", "gh pr create -Ro/r": "allow", "gh pr create --repo=o/r": "allow",
  "git -C . push --force": null, "git push upstream main": null, "rm -rf ../x": "allow", "rm -rf src ..": "allow",
  "git push -o ci.skip origin main": null, "rm -rf /tmp/x": "allow", "git push origin feat/x --force": null,
  "git push -fuq origin HEAD": null, "git push --force-with-lease -fuq": "allow",
  "rm -rfv .git": "allow", "git push origin main:main": null,
  "git push": null, "git push origin": null, "git push origin HEAD": null,
  "git push -q --no-verify -u origin main": null, "git push -4 origin main": null,
};

// At high nothing waits for the developer: what asks at medium is refused, except a PR in another repo, which runs.
const CODEX_WANT_HIGH = Object.fromEntries(Object.entries(CODEX_WANT).map(([cmd, want]) =>
  [cmd, cmd.startsWith("gh pr create") ? "allow" : want === "prompt" ? "forbidden" : want]));

test("medium and high also write Codex rules kept out of git, low leaves only the rm ones, and remove takes them out", () => {
  for (const level of ["medium", "high"]) {
    const l = lab();
    const c = codexFiles(l.wt);
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    assert.ok(fs.existsSync(c.rules) && fs.existsSync(c.ignore), `${level} wrote no Codex rules`);
    assert.strictEqual(l.git("check-ignore", c.rules, c.ignore).trim().split("\n").length, 2, "git does not ignore the Codex files");
    assert.strictEqual(l.git("status", "--porcelain"), "");
    assert.strictEqual(l.run("write", l.wt, "low").code, 0);
    assert.deepStrictEqual([...new Set(codexRules(fs.readFileSync(c.rules, "utf8")).map((r) => r.pattern[0]))], ["rm"], "low left another Codex rule than the rm ones");
    assert.strictEqual(l.run("remove", l.wt).code, 0);
    assert.ok(!fs.existsSync(c.dir), "remove left the Codex rules");
  }
});

test("the Codex rules give each command the decision the protocol needs", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const text = fs.readFileSync(codexFiles(l.wt).rules, "utf8");
  assert.match(text, /best-effort/);
  const rules = codexRules(text);
  assert.match(text, /anything appended after an allowed prefix also runs/);
  assert.match(text, /exactly this argument list/, "the header does not say why the allow rules cannot be narrower");
  for (const gap of ["git -C . push --force", "other than origin", "HEAD~3:main", "feat/a +HEAD:main",
    ":feat/x", "--force-with-lease=main", "git push -o ci.skip origin main", "expansions, later operands, arbitrary flags or path aliases",
    "All levels allow rm, including outside the worktree. Only some literal targets are refused.",
    "git push origin feat/x --force", "longer bundled short flags (-fuq)", "push.default",
    "more than two flags before the remote, or one not listed (git push -q --no-verify -u origin main, git push -4 origin main)"])
    assert.ok(text.includes(gap), `header does not name ${gap}`);
  const got = Object.fromEntries(Object.keys(CODEX_WANT).map((cmd) => [cmd, decide(rules, cmd)]));
  assert.deepStrictEqual(got, CODEX_WANT);
  const gaps = Object.fromEntries(Object.keys(CODEX_GAPS).map((cmd) => [cmd, decide(rules, cmd)]));
  assert.deepStrictEqual(gaps, CODEX_GAPS, "a named gap changed: update the header and the table");
});

test("at high the Codex rules refuse what medium asks about, keep its rm rules, and ask about nothing", () => {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const text = fs.readFileSync(codexFiles(l.wt).rules, "utf8");
  const rules = codexRules(text);
  assert.deepStrictEqual(rules.filter((r) => r.decision === "prompt").map((r) => r.pattern), [], "a rule at high still asks");
  assert.match(text, /At high the rules that ask at medium refuse instead and gh pr create may name another repo\./);
  assert.match(text, /\n# All levels allow rm, including outside the worktree\. Only some literal targets are refused\.\n/);
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  const rm = (list) => list.filter((r) => r.pattern[0] === "rm");
  assert.deepStrictEqual(rm(rules), rm(codexRules(fs.readFileSync(codexFiles(l.wt).rules, "utf8"))), "high has other rm rules than medium");
  assert.match(text, /\n# A command no rule names follows the session's own approval settings\.\n/);
  const got = Object.fromEntries(Object.keys(CODEX_WANT_HIGH).map((cmd) => [cmd, decide(rules, cmd)]));
  assert.deepStrictEqual(got, CODEX_WANT_HIGH);
  for (const cmd of ["gh pr merge 1", "git push origin main", "git push --force", "rm -rf /", "rm -rf .git", "rm -r .."])
    assert.strictEqual(decide(rules, cmd), "forbidden", cmd);
  for (const cmd of ["rm -rf /tmp/x", "git push -u origin HEAD", "git push --force-with-lease", "gh pr create --repo o/r --title t"])
    assert.strictEqual(decide(rules, cmd), "allow", cmd);
  const gaps = Object.fromEntries(Object.keys(CODEX_GAPS).map((cmd) => [cmd, decide(rules, cmd)]));
  assert.deepStrictEqual(gaps, CODEX_GAPS, "a named gap changed at high");
});

// Protocol rule 4 (worker-spec.md) sets production code aside with commands a worker runs at every level. What asks a Claude
// Code worker even at high is an edit under .git and an rm it cannot judge, so the recovery holds neither.
test("at high nothing asks about the recovery of protocol rule 4, and nothing refuses it", () => {
  const spec = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "references", "worker-spec.md"), "utf8");
  const recovery = spec.split("\n").find((line) => line.includes("Recovery, not an option"));
  const cmds = [...recovery.matchAll(/`((?:git|test|rm|mv) [^`]+)`/g)].flatMap((m) => [m[1], ...m[1].split(" && ")]);
  assert.ok(cmds.some((cmd) => cmd.includes("<files>")), "no command names the files");
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const p = JSON.parse(fs.readFileSync(l.file, "utf8")).permissions, rules = codexRules(fs.readFileSync(codexFiles(l.wt).rules, "utf8"));
  assert.ok(p.allow.includes("Bash"));
  for (const cmd of cmds) {
    assert.deepStrictEqual([...p.ask, ...p.deny].filter((r) => matches(r, cmd)), [], cmd);
    assert.strictEqual(decide(rules, cmd), null, cmd);
    assert.doesNotMatch(cmd, /\brm |\.git\b/, cmd);
  }
});

const hasCodex = spawnSync("codex", ["--version"], { encoding: "utf8" }).status === 0;
test("the real Codex matcher gives every command in both tables the same decision", { skip: !hasCodex && "codex is not on PATH" }, async () => {
  for (const [level, want] of [["medium", CODEX_WANT], ["high", CODEX_WANT_HIGH]]) await realCodex(level, want);
});

// The decision of the real matcher for one command, under the rules of the lab's worktree.
function codexSays(l, cmd) {
  const { spawn } = require("node:child_process");
  const home = path.join(l.root, "codex-home");
  fs.mkdirSync(home, { recursive: true });
  return new Promise((resolve, reject) => {
    const p = spawn("codex", ["execpolicy", "check", "--rules", codexFiles(l.wt).rules, "--", ...tokens(cmd)],
      { env: { ...process.env, CODEX_HOME: home } });
    let out = "";
    let err = ""; // Codex may print warnings here (PATH aliases); only stdout is the verdict
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    p.on("close", () => { try { resolve(JSON.parse(out).decision || null); } catch { reject(new Error(`${cmd}: ${out}${err}`)); } });
  });
}

async function realCodex(level, want) {
  const l = lab();
  assert.strictEqual(l.run("write", l.wt, level).code, 0);
  const all = { ...want, ...CODEX_GAPS };
  const cmds = Object.keys(all);
  const got = {};
  for (let i = 0; i < cmds.length; i += 8) await Promise.all(cmds.slice(i, i + 8).map(async (c) => { got[c] = await codexSays(l, c); }));
  assert.deepStrictEqual(got, all, level);
}

test("each Codex rule carries examples that hold, so Codex checks them when it loads the file", () => {
  for (const level of ["medium", "high"]) {
    const l = lab();
    assert.strictEqual(l.run("write", l.wt, level).code, 0);
    const rules = codexRules(fs.readFileSync(codexFiles(l.wt).rules, "utf8"));
    assert.ok(rules.length > 0, `${level}: no prefix_rule parsed`);
    for (const r of rules) {
      assert.ok(r.match.length > 0 && r.notMatch.length > 0, `${level}: rule ${JSON.stringify(r.pattern)} lacks examples`);
      for (const e of r.match) assert.ok(hits(r, e), `${level}: match example does not match: ${e}`);
      for (const e of r.notMatch) assert.ok(!hits(r, e), `${level}: not_match example matches: ${e}`);
    }
    assert.ok(rules.some((r) => r.decision === "forbidden" && r.notMatch.includes("git push --force-with-lease")),
      `${level}: no force rule shows that --force-with-lease is not caught`);
  }
});

test("skips the Codex rules when they would show in git and the repo owns .codex/.gitignore, and still writes the Claude rules", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  fs.mkdirSync(c.dir);
  fs.writeFileSync(c.ignore, "cache/\n");
  const before = snapshot(l.wt, (p) => p.endsWith(".git"));
  const r = l.run("write", l.wt, "medium");
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /not written: .*\.codex/);
  assert.ok(!fs.existsSync(c.rules), "wrote a file git would show");
  assert.ok(!fs.existsSync(c.rules.replace(/[^/]+$/, "")), "made .codex/rules for a skipped half");
  assert.strictEqual(fs.readFileSync(c.ignore, "utf8"), "cache/\n");
  assert.ok(fs.existsSync(l.file), "a Claude worker lost its allow list over the Codex half");
  assert.notStrictEqual(l.run("check", l.wt).code, 0, "check passed while the Claude rules exist");
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.deepStrictEqual(snapshot(l.wt, (p) => p.endsWith(".git")), before);
  assert.strictEqual(l.run("check", l.wt).code, 0);
});

test("remove puts back a vera-hub.rules that was there before, byte for byte", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  fs.mkdirSync(path.dirname(c.rules), { recursive: true });
  const original = "# kept by hand\nprefix_rule(pattern = [\"ls\"], decision = \"allow\")\n";
  fs.writeFileSync(c.rules, original);
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  assert.notStrictEqual(fs.readFileSync(c.rules, "utf8"), original);
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.strictEqual(fs.readFileSync(c.rules, "utf8"), original);
});

test("remove puts back a recorded vera-hub.rules even after .codex was deleted", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  fs.mkdirSync(path.dirname(c.rules), { recursive: true });
  fs.writeFileSync(c.rules, "# kept by hand\n");
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  fs.rmSync(c.dir, { recursive: true });
  const r = l.run("remove", l.wt);
  assert.strictEqual(r.code, 0, r.out);
  assert.strictEqual(fs.readFileSync(c.rules, "utf8"), "# kept by hand\n");
  assert.strictEqual(l.run("check", l.wt).code, 0);
});

test("write keeps its record as vera-hub-allow.json in the worktree's git dir, and remove deletes it", () => {
  const l = lab();
  const record = path.join(l.wt, ".git", "vera-hub-allow.json");
  assert.strictEqual(l.run("write", l.wt, "medium").code, 0);
  assert.ok(fs.existsSync(record), "no vera-hub-allow.json after write");
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.ok(!fs.existsSync(record), "remove left vera-hub-allow.json");
});

test("remove keeps a .codex the repo had, and check names the Codex files while they exist", () => {
  const l = lab();
  const c = codexFiles(l.wt);
  fs.mkdirSync(c.dir);
  fs.writeFileSync(path.join(c.dir, "config.toml"), "model = \"x\"\n");
  const before = snapshot(l.wt, (p) => p.endsWith(".git"));
  assert.strictEqual(l.run("write", l.wt, "high").code, 0);
  const found = l.run("check", l.wt);
  assert.notStrictEqual(found.code, 0);
  assert.match(found.out, /vera-hub\.rules/);
  assert.match(found.out, /\.codex\/\.gitignore/);
  assert.strictEqual(l.run("remove", l.wt).code, 0);
  assert.deepStrictEqual(snapshot(l.wt, (p) => p.endsWith(".git")), before);
  assert.strictEqual(l.run("check", l.wt).code, 0);
});

test("a symlinked .codex skips only the Codex half", () => {
  const l = lab();
  const away = path.join(l.root, "away");
  fs.mkdirSync(away);
  fs.symlinkSync(away, codexFiles(l.wt).dir);
  const r = l.run("write", l.wt, "medium");
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /not written: .*\.codex.*symlink/);
  assert.deepStrictEqual(fs.readdirSync(away), [], "wrote through the symlink");
  assert.ok(fs.existsSync(l.file), "a Claude worker lost its allow list over a symlinked .codex");
});

// A hub can run on another base branch than main (baseBranch in state.js), and the hub runs every merge there too.
const BASES = ["develop", "release/1.x"];
const rulesIn = (l) => ({ claude: JSON.parse(fs.readFileSync(l.file, "utf8")).permissions, codex: codexRules(fs.readFileSync(codexFiles(l.wt).rules, "utf8")) });
const bytesIn = (l) => [fs.readFileSync(l.file, "utf8"), fs.readFileSync(codexFiles(l.wt).rules, "utf8")];
const noGit = (l) => snapshot(l.wt, (p) => p.endsWith(".git"));
const onBase = (text, base) => text.replace(/\b(main|master)\b/g, base);

for (const [channel, script] of Object.entries(CHANNELS)) {
  const written = (...args) => {
    const l = lab(script), r = l.run("write", l.wt, ...args);
    assert.strictEqual(r.code, 0, `${args}: ${r.out}`);
    return Object.assign(l, { out: r.out });
  };

  test(`${channel}: high refuses a Claude Code worker's push to the hub's base branch in every form it refuses one to main`, () => {
    const plain = rulesIn(written("high")).claude;
    for (const base of BASES) {
      const l = written("high", base), { claude } = rulesIn(l);
      assert.deepStrictEqual([claude.allow, claude.ask], [plain.allow, plain.ask]);
      assert.deepStrictEqual(claude.deny.filter((r) => !plain.deny.includes(r)).sort(),
        plain.deny.filter((r) => /\bmain\b/.test(r)).map((r) => onBase(r, base)).sort(), `${base}: other forms than main has`);
      const denied = (cmd) => claude.deny.some((r) => matches(r, cmd));
      for (const cmd of HIGH_REFUSED) assert.ok(denied(cmd) && denied(onBase(cmd, base)), `high does not refuse: ${onBase(cmd, base)}`);
      for (const cmd of ["git push", "git push -u origin HEAD", "git push --force-with-lease", "git -C ../wt push -u origin HEAD", `git push origin ${base}-fix`,
        `git push -u origin HEAD:${base}-notes`, `git push origin fix/${base}`, "git push origin release/1yx", `gh pr create --base ${base} --title t`])
        assert.ok(!denied(cmd), `${base}: high refuses ${cmd}`);
      assert.match(l.out, new RegExp(`^wrote high rules to .*; they refuse a push to main, master, ${base.replace(".", "\\.")}\\n$`));
    }
  });

  test(`${channel}: high refuses a Codex worker's push to the hub's base branch in every form it refuses one to main`, async () => {
    const named = Object.entries({ ...CODEX_WANT_HIGH, ...CODEX_GAPS }).filter(([cmd]) => /\b(main|master)\b/.test(cmd));
    // feat/a stands in the examples of the rules: Codex loads no file with an example that does not hold.
    for (const base of [...BASES, "feat/a"]) {
      const l = written("high", base), { codex } = rulesIn(l), all = named.filter(([cmd]) => !cmd.includes(` ${base} `));
      const want = { ...Object.fromEntries(all.map(([cmd, d]) => [onBase(cmd, base), d])), "git push origin main": "forbidden",
        "git push -u origin HEAD": "allow", "git push --force-with-lease": "allow", [`git push origin ${base}-fix`]: null, [`git push -u origin ${base}-fix`]: null };
      assert.deepStrictEqual(Object.fromEntries(Object.keys(want).map((cmd) => [cmd, decide(codex, cmd)])), want, base);
      for (const r of codex) {
        for (const e of r.match) assert.ok(hits(r, e), `${base}: match example does not match: ${e}`);
        for (const e of r.notMatch) assert.ok(!hits(r, e), `${base}: not_match example matches: ${e}`);
      }
      if (hasCodex) for (const cmd of [`git push origin HEAD:${base}`, `git push -u origin HEAD HEAD:${base}`, `git push origin ${base}-fix`])
        assert.strictEqual(await codexSays(l, cmd), want[cmd] === undefined ? "forbidden" : want[cmd], `${base}: ${cmd}`);
    }
  });

  test(`${channel}: with no base branch, main or master, high writes the bytes it wrote before it knew one, and medium never reads it`, () => {
    const plain = bytesIn(written("high"));
    for (const base of ["main", "master"]) assert.deepStrictEqual(bytesIn(written("high", base)), plain, base);
    for (const base of ["develop", "a b"]) assert.deepStrictEqual(bytesIn(written("medium", base)), bytesIn(written("medium")), base);
    // Canary's experiments change its rules; Stable's change only with a change to high itself.
    const sha = (text) => require("node:crypto").createHash("sha256").update(text).digest("hex");
    if (channel === "Stable") assert.deepStrictEqual(plain.map(sha), ["def5e37c570026392217645dd490af313c2cf2a13201edf814ff19847c926db6",
      "89d1d9eb6d723d0712c749e611f14dfb3e78e78629a1d269fe2c785976f29d53"], "the rules of high changed");
  });

  // Each of these means itself in both rule languages and, inside a word, in a shell. The near name is what the base would
  // also match if the character were read as part of a pattern, or were dropped.
  for (const [base, near] of [["rel@2", "rel2"], ["a+b", "aab"], ["a=b", "ab"], ["a,b", "a"], ["a%b", "ab"], ["v1=2,3%4@5+6", "v1=2,3%4@556"]])
    test(`${channel}: a base branch named ${base} is guarded as main is, and a branch near it is not`, async () => {
      const l = written("high", base), { claude, codex } = rulesIn(l), denied = (cmd) => claude.deny.some((r) => matches(r, cmd));
      for (const cmd of ["git push origin main", "git push origin HEAD:main", "git push -u origin HEAD HEAD:refs/heads/main", "git push origin :main", "git push origin --delete main"].map((c) => onBase(c, base))) {
        assert.ok(denied(cmd), `Claude Code: ${cmd}`);
        assert.strictEqual(decide(codex, cmd), "forbidden", cmd);
        if (hasCodex) assert.strictEqual(await codexSays(l, cmd), "forbidden", `the real matcher: ${cmd}`);
      }
      for (const cmd of [`git push origin ${near}`, `git push origin HEAD:${near}`, `git push origin ${base}-fix`]) {
        assert.ok(!denied(cmd), `Claude Code refuses ${cmd}`);
        assert.strictEqual(decide(codex, cmd), null, cmd);
        if (hasCodex) assert.strictEqual(await codexSays(l, cmd), null, `the real matcher: ${cmd}`);
      }
      // The shell passes the name on as it is, and git reads no + inside it as the + that forces a push.
      const sh = (cmd) => spawnSync("sh", ["-c", cmd], { cwd: l.wt, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(l.root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" } });
      const commit = "git -c user.name=t -c user.email=t@t commit -q --allow-empty -m";
      assert.strictEqual(sh(`git init -q --bare ../r.git && git remote add origin ../r.git && ${commit} one && git push -q origin HEAD:refs/heads/${base}`).status, 0);
      assert.match(sh("git ls-remote origin").stdout.split("\t")[1], new RegExp(`^refs/heads/${base.replace("+", "\\+")}\n$`));
      sh(`${commit} two --amend`);
      assert.match(sh(`git push origin HEAD:${base}`).stderr, /rejected/, "a push to the name was forced");
      assert.strictEqual(sh(`git push -q origin +HEAD:${base}`).status, 0);
      assert.strictEqual(l.run("remove", l.wt).code, 0);
      assert.strictEqual(l.run("check", l.wt).code, 0);
    });

  test(`${channel}: a base branch given as origin/<name> or refs/heads/<name> is refused with a line that asks for the bare name`, () => {
    const l = written("medium"), before = snapshot(l.wt);
    for (const base of ["origin/develop", "refs/heads/develop", "refs/remotes/origin/develop", "origin/main"]) {
      const r = l.run("write", l.wt, "high", base);
      assert.strictEqual(r.code, 1, `${base}: ${r.out}`);
      assert.ok(r.out.startsWith(`refused: the base branch name "${base}" starts with origin/ or refs/: pass the bare branch name, such as develop; nothing changed in `), r.out);
      assert.deepStrictEqual(snapshot(l.wt), before, base);
    }
    assert.ok(rulesIn(written("high", "original/x")).claude.deny.includes("Bash(git push *:original/x)"));
  });

  test(`${channel}: a base branch name that could change what a rule means is refused, and nothing is written`, () => {
    const fresh = lab(script), old = written("medium");
    // HEAD and origin are words of the pushes every worker uses.
    for (const base of ["my branch", 'a"b', "a'b", "release/*", "$BASE", "", "a`b`", "a(b)", "a\\b", "a:b", "a\nb", "-u", "+x", "=x", "@", "%1", ",x", "a{b,c}", "HEAD", "origin"]) for (const l of [fresh, old]) {
      const before = snapshot(l.wt), r = l.run("write", l.wt, "high", base);
      assert.strictEqual(r.code, 1, `${JSON.stringify(base)}: ${r.out}`);
      assert.ok(r.out.startsWith(`refused: the base branch name ${JSON.stringify(base)} could change what a rule means: a name starts with a letter, a digit or _, `
        + "holds nothing else but . / - @ + = , and %, and is not HEAD or origin; nothing changed in "), r.out);
      assert.deepStrictEqual(snapshot(l.wt), before, JSON.stringify(base));
    }
  });

  test(`${channel}: another base branch or level leaves no rule of the last one, and remove and check end clean`, () => {
    const l = lab(script), before = noGit(l);
    const steps = [["high"], ["high", "develop"], ["high", "release/1.x"], ["medium"], ["high", "develop"], ["high", "main"], ["high", "develop"]];
    for (const step of steps) {
      assert.strictEqual(l.run("write", l.wt, ...step).code, 0, step.join(" "));
      assert.deepStrictEqual(bytesIn(l), bytesIn(written(...step)), `${step.join(" ")}: a rule is left over`);
    }
    const found = l.run("check", l.wt);
    assert.strictEqual(found.code, 1);
    assert.ok(found.out.includes(`left: deny Bash(git push *:develop) in `), found.out);
    // Without its record, the file is known by its text alone.
    const record = path.join(l.wt, ".git", "vera-hub-allow.json"), kept = fs.readFileSync(record);
    fs.rmSync(record);
    assert.match(l.run("check", l.wt).out, /left: file .*vera-hub\.rules/);
    fs.writeFileSync(record, kept);
    assert.strictEqual(l.run("remove", l.wt).code, 0);
    assert.deepStrictEqual(noGit(l), before);
    assert.strictEqual(l.run("check", l.wt).code, 0);
  });
}

// ---- explain: what a refused line was refused for (#758)
// A harmless rm was refused for a dot that a later command of its line passed, and the item waited hours for the developer. The hub asks
// `explain` and answers the worker itself only on the first of its three answers, so whatever is not certain has to get one of the others.
const WHOLE = "only the whole line matched", PROTECTED = "the rm itself is protected", UNKNOWN = "cannot tell";
const CODE = { [WHOLE]: 0, [PROTECTED]: 1, [UNKNOWN]: 2 };
const TAIL = '; body=$(echo hi . there) && echo "$body" . origin/main'; // the end of the line of #758, which a rule against `rm x . y` matches
const FOLDERS = "rm -r a/__pycache__ b/__pycache__";

function explainLab({ level = "high", script = SCRIPT, linked = false } = {}) {
  const l = lab(script);
  if (linked) {
    l.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x");
    l.git("worktree", "add", "-q", path.join(l.root, "linked"));
  }
  const wt = linked ? path.join(l.root, "linked") : l.wt;
  if (level) assert.strictEqual(l.run("write", wt, level).code, 0);
  const put = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value)); };
  let n = 0;
  const explain = (line) => { // each line in a file of its own, so that the cases of a test run beside each other
    const file = path.join(l.root, `line-${n++}.txt`);
    put(file, line + "\n");
    return new Promise((done) => execFile(process.execPath, [script, "explain", wt, file], { env: l.env }, (e, out, err) => done({ code: e ? e.code : 0, out: out + err })));
  };
  const is = async (answer, line, says = "") => {
    const r = await explain(line);
    assert.ok(r.out.startsWith(`${answer}: `) && r.code === CODE[answer] && r.out.includes(says) && r.out.trim().split("\n").length === 1, `${JSON.stringify(line)}: not "${answer}", ${says}: ${r.code} ${r.out}`);
  };
  return { ...l, wt, put, explain, is };
}
const each = (list, fn) => Promise.all(Array.from({ length: 6 }, async () => { while (list.length) await fn(list.shift()); })); // six at a time

for (const level of ["very-low", "low", "medium", "high"]) test(`explain gives each line of the table of #758 its answer at ${level}`, async () => {
  const l = explainLab({ level });
  for (const rest of ["; echo x . y", "; echo $HOME . y", " && echo x . y", "\necho one\necho x . y", TAIL]) await l.is(WHOLE, FOLDERS + rest, `Bash(rm * . *). Alone, "${FOLDERS}" matches none`);
  await l.is(PROTECTED, "rm nofile . nofile2", '"rm nofile . nofile2" alone matches Bash(rm * . *)');
  await l.is(UNKNOWN, FOLDERS, "no rule that allow.cjs wrote matches the whole line");
});

for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: explain calls every protected target protected, in each form, alone and beside other commands`, async () => {
  const l = explainLab({ script }), cases = [];
  for (const target of ["/", "~", "~/", ".", "./", "..", "../", ".git", ".git/", "./.git", "./.git/", ".git/hooks", "./.git/hooks", '"."', "'..'", '".git"'])
    for (const rm of [`rm ${target}`, `rm -rf ${target} src`, `rm -r src -- ${target}`]) for (const line of [rm, rm + TAIL, `rm -r a; ${rm}${TAIL}`]) cases.push(line);
  // A redirection with & ends no command: what follows it is still a target of the rm.
  for (const target of [".", "..", ".git"]) for (const to of ["&>/dev/null", "&> log", "&>>log"]) cases.push(`rm -r a ${to} ${target}${TAIL}`, `rm -r a; rm -r b ${to} ${target}${TAIL}`);
  // A backslash at the end of a comment joins no line: the rm below it is a command.
  for (const rm of ["rm -rf . y", "rm -rf $HOME . y"]) cases.push(`rm -r a; echo hi # foo\\\n${rm}${TAIL}`);
  await each(cases, (line) => l.is(PROTECTED, line));
});

for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: explain never gives the first answer for an rm it cannot read, or one whose target may be protected in another form`, async () => {
  const l = explainLab({ script }), cases = [];
  fs.symlinkSync(".git", path.join(l.wt, "link"));
  // What it does read: quotes with plain text, options, a path in the worktree, and beside the rm the few commands that run nothing else.
  await l.is(WHOLE, `rm -rf -- 'a b' "c" ./d ${l.wt}/e 2>/dev/null${TAIL}`);
  for (const rm of ["rm a", "rm -r -f a b", "rm -dfiRrv a", "rm -- a", "rm '-r' a"]) await l.is(WHOLE, rm + TAIL);
  for (const rest of ['x="a b"; echo "$x" $x c=$x . y', "ls a 2>&1 | head -n 3 | tail -1 | wc -l; cat . y", "printf '%s' $x . y", "x=$(basename $(dirname $y)); mkdir b; touch b/c && pwd || true; false . y"]) await l.is(WHOLE, `rm -r a; ${rest}`);
  for (const [says, ...rms] of [
    ["cannot be read", 'rm -r "$DIR"', "rm -r $DIR/x", "rm -r ${DIR}", "rm -r a/*", "rm -r a?", "rm -r [ab]", "rm -r {a,.}", "rm -r a(.)", "rm -r ~/x", "rm -r ~me", "rm -r $(cat list)", "rm -r `cat list`",
      "rm -r a\\ b", "rm -r a \\\n .x", 'rm -r "a\\"b"', "rm -r 'a", "rm -r a > b", "rm -r a #x", "rm -r =ls", "rm -rf"],
    ["cannot be read", "bash -c 'rm -rf .'", "sudo rm -rf .", "/bin/rm -rf .", "\\rm -rf .", "r\\m -rf .", "X=1 rm -r a", "{ rm -r a; }", "find a | xargs rm", "for f in a; do rm $f; done", "cat <<X\nit's\nX\nrm -r x '.'"],
    // A character outside the forms it reads can move the end of a command: a redirection with &, a backslash before a new line, a comment.
    ["cannot be read", ...["$DIR", "b/*", "/etc"].flatMap((t) => [`rm -r a &>/dev/null ${t}`, `rm -r a &> log ${t}`, `rm -r a &>>log ${t}`]), "echo hi # foo\\\nrm -rf $HOME y",
      "echo b\\\\\nrm -r c; sudo rm -rf .", "bash -c '# foo\\\nrm -rf .'", "RM -rf .", "x=r; y=m; $x$y -rf .", "x=1 $y -rf .", "rm -r a$(echo b) c", "echo b)", "echo $(rm -r c", ...["&", "<", ">", "(", "`", "#", "\\", "'", '"', "\r", "\u00a0", "$'x'", "$(("].flatMap((c) => [`rm -r a ${c} b`, `echo a${c}b`])],
    ["not plainly", "rm -r a/..", "rm -r a/../..", "rm -rf //", `rm -r ${l.wt}`, `rm -r ${l.root}`, "rm -r /tmp/x", `rm -r ${l.wt}/.git`, "rm -r .GIT", "rm -r sub/.git", "rm -r .claude", "rm -r link/", "rm -r link/hooks", 'rm -r ""'],
    // The rm of macOS ends its options at the first path: what follows is a path, whatever it starts with. Before it, only known options are read.
    ["cannot be read", "rm -r b; mkdir -- -x; rm -r a -x/../.git", "rm -r a -x/../..", "rm -r a -x", "rm -r a -f b", "rm -r a -- b", "rm -r -- -x", "rm -r -- -x/../.git", "rm -r -- -- b", "rm - a", "rm -rfx a", "rm -P a", "rm -x/../.git a", "rm --recursive a", "rm --no-preserve-root a", "rm -r --", "rm '-r' a '-x'"],
    // Any command but the few that run nothing else: it could move, push or delete, or run another rm.
    ["cannot be read", "cd .git && rm -r hooks", "pushd ..; rm -r x", "git push origin main", "gh pr merge 3", "git -C x push", "find . -delete", "git clean -fdx .", "git checkout .", "rmdir x", "unlink x", "node x.cjs", "sh x.sh"],
    // A name that a value makes, wherever it stands: after an assignment, a redirection, or a word that runs the next one.
    ["cannot be read", ...['Z="a b" ', "2>&1 ", "time ", "command ", "if true; then ", "eval ", "exec ", "! ", "builtin ", "nohup ", "env ", "X=1 time ", ">/dev/null time ", "echo x | xargs ", "echo $(", "Z=$("].map((p) => `x=r; y=m; ${p}$x$y -rf .git${p.endsWith("$(") ? ")" : ""}`),
      'x=r; y=m; bash -c "$x$y -rf .git"', "time $CLEAN .git", '"$CLEAN" .git', "$(echo r)m -rf .git", "$(echo $CLEAN) .git", "ec$x hi", "echo$x hi", "ls$(echo b) c", "ECHO hi", "/bin/echo hi"],
    // What a listed command could be made to run, and a value that is not the whole of an assignment.
    ["cannot be read", "PATH=.; ls", "path=.; ls", "printf -v PATH .; ls", "printf $x .; ls", "printf -v 'x[$(echo b)]' c", "x=a$y", "x=1 y=2", "x=1 echo hi", "2>&1"],
  ]) for (const rm of rms) for (const line of [`rm -r a; ${rm}${TAIL}`, `${rm}${TAIL}`]) cases.push([line, says]);
  await each(cases, async ([line, says]) => {
    if (line.startsWith("rm -r a; ")) return l.is(UNKNOWN, line, says);
    const r = await l.explain(line);
    assert.ok(!r.out.startsWith(WHOLE) && r.code !== 0, `${JSON.stringify(line)}: ${r.out}`);
  });
});

// printf stores a value in a variable with -v, with %n, and in zsh with every number it formats: zsh reads one as arithmetic, where PATH=5 assigns (#872).
for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: explain cannot tell of a printf that can set a variable, and still reads one that only prints`, async () => {
  const l = explainLab({ script }), cases = [];
  for (const [answer, ...forms] of [
    [UNKNOWN, ...["%n", "abc%n", "%5n", "%-n", "%05n", "%.3n", "% n", "%+n", "%#n", "%ln", "%hhn", "%1$n", "%*n", "%s%n", "%%%n", "%s 100% n"].map((f) => `'${f}' PATH PATH`)],
    [UNKNOWN, "%n PATH", "'%''n' PATH", '"%"n PATH', "'%'\"n\" PATH", `"%'n" PATH`, `"%'%n" PATH`, "a=%n PATH", "%n 5", "-- '%n' PATH", "2>/dev/null '%n' PATH", "-v PATH %s ."],
    // A format that a value or a substitution makes, whole or in part.
    [UNKNOWN, "$x PATH", '"$x" PATH', '"a$x" PATH', "a$x PATH", "''$x PATH", "a$(echo %n) PATH", "%s=$x PATH"],
    [UNKNOWN, ...["d", "i", "o", "u", "x", "X", "e", "E", "f", "F", "g", "G", "a", "5.1f", "s %d", "*s", ".*s"].map((f) => `'%${f}' 'PATH=5' 'PATH=5'`)],
    [UNKNOWN, "%d PATH=5", "%d PATH++", "%d y", "%d $y", '%d "$y"', "%d 5 $y", "%d $(echo PATH=5)", "%d 5 'PATH=5'"],
    [WHOLE, "a", "''", "'a b'", "a=b", "a=%s b", "'%s' $x", "'%s' \"$x\" $(echo b)", "%s a b", "'%s and %s' a b", "'%-5.2s|%c%b%q' a b c d", "'100%%'", "'%%n' PATH", "'%s' '%n' PATH", "'%s' 'PATH=5'", "'%s' 50%", "'%s' a 2>/dev/null"],
    [WHOLE, "%d 5", "'%d of %5.1f%%' 3 -4.5", "%x 255 2>/dev/null"],
  ]) for (const form of forms) cases.push([answer, `rm -r a; printf ${form}; ls . y`]);
  await each(cases, ([answer, line]) => l.is(answer, line));
});

// The shell reads the value of a number variable as arithmetic, where PATH=5 assigns and a name stands for the text it holds (#948).
for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: explain cannot tell of an assignment that can set another variable, and still reads a plain one`, async () => {
  const l = explainLab({ script }), cases = [];
  for (const [answer, ...forms] of [
    [UNKNOWN, ...["SECONDS", "HISTSIZE", "OPTIND", "COLUMNS", "RANDOM", "REPORTTIME", "x", "_x"].map((n) => `${n}='PATH=5'`)], // typeset -i makes any name a number
    [UNKNOWN, ...["'PATH = 5'", "PATH+''=5", "'PATH+=5'", "PATH++", "++PATH", "PATH--", "--PATH", "'PATH+''+'", 'PATH-"-"', '"PATH=$y"'].flatMap((v) => [`OPTIND=${v}`, `x=${v}`])],
    // A number variable takes digits alone: a value can hide the assignment in what it names, and the line can set that in more ways than one.
    [UNKNOWN, ...["$y", '"$y"', '"1 $y"', "$(echo PATH=5)", "y", "'1, y'", "'jobtexts[1]'", "1a"].map((v) => `OPTIND=${v}`), "y=$(echo PATH=5); OPTIND=y", "x=$(y=$z; OPTIND=y)", "echo PATH=5; OPTIND=_",
      "cdpath=$(echo PATH=5); SECONDS=CDPATH", "prompt=$(echo PATH=5); SECONDS=PS1", "echo ,PATH=5 | SECONDS='jobtexts[1]'", "echo ,PATH=5 | SECONDS=jobtexts"],
    // Those that no shell here lists: zsh holds them as text until it reads the number, or has them only once they are set, or a later bash has them.
    [UNKNOWN, ...["REPORTTIME", "REPORTMEMORY", "DIRSTACKSIZE", "TMOUT", "BAUD", "ERRNO", "ZLE_RPROMPT_INDENT", "SRANDOM", "BASHPID", "EPOCHSECONDS", "BASH_MONOSECONDS"].map((n) => `${n}=$y`)],
    [UNKNOWN, ...["path", "fpath", "module_path"].flatMap((n) => [`${n}=.`, `${n.toUpperCase()}=.`, `${n}=$y`])], // what decides the code a later name loads
    [WHOLE, "x=1", "x=", "x=$(echo hi)", "x=$y", 'x="a $y"', "x=a-b+c", 'NAME="a b"', "NAME=", "NAME=a-b", "OUT=$(echo hi)", 'OUT="$y/b"', "_x=$y", "y=$(echo hi); NAME=\"a y\"", "seconds=a"],
    [WHOLE, "COLUMNS=80", "COLUMNS='80'", "COLUMNS=", "my_path=b", "IFS=m", "cdpath=b", "ENV=b", "BASH_ENV=b"],
  ]) for (const form of forms) cases.push([answer, `rm -r a; ${form}; ls . y`]);
  await each(cases, ([answer, line]) => l.is(answer, line));
});

// Each shell here lists its number variables, zsh with its modules loaded (all but the sample one), so a later version that adds one fails here: its name goes into NUMBER.
const LISTS = { zsh: ["-fc", 'for m in $module_path[1]/**/*.so(N); do [[ $m == */example.so ]] || zmodload ${${m#$module_path[1]/}%.so}; done 2>/dev/null; for n t in "${(@kv)parameters}"; do print -r -- "$t $n"; done'], bash: ["--noprofile", "--norc", "-c", "declare -i"] };
for (const [shell, ask] of Object.entries(LISTS)) test(`explain knows every number variable that the ${shell} here lists`, { skip: !fs.existsSync(`/bin/${shell}`) }, async () => {
  const lines = spawnSync(`/bin/${shell}`, ask, { encoding: "utf8", timeout: 60000 }).stdout.split("\n").filter((t) => /^(integer|float|declare -)/.test(t) && !/readonly|^declare -\w*r/.test(t));
  const names = lines.map((t) => t.replace(/^declare -\w+ |^\S+ |=.*/g, ""));
  assert.ok(names.includes("OPTIND"), lines.join());
  for (const script of Object.values(CHANNELS)) { const l = explainLab({ script }); await each([...names], (n) => l.is(UNKNOWN, `rm -r a; ${n}=$(echo PATH=5); ls . y`)); }
});

// zsh appends the output of `echo hi >>&1` to a file named 1 (#948).
for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: explain cannot tell of output that goes to a file, and still reads output that goes nowhere`, async () => {
  const l = explainLab({ script }), cases = [];
  for (const [answer, ...forms] of [
    [UNKNOWN, ">>&1", "2>>&1", "12>>&1", ">>&1 b", ">>& 1", ">& 1", "&>1", "&>>1", ">&1a", ">&12", ">1", ">>1", ">|1", ">>|1", ">!1", ">|/dev/null", ">>>/dev/null", ">/dev/null1"],
    [WHOLE, ">&1", "2>&1", ">&2", "12>&1", ">/dev/null", "> /dev/null", "2>/dev/null", ">>/dev/null", ">> /dev/null", "2>>/dev/null", ">/dev/null 2>&1", "2>&1 b"],
  ]) for (const form of forms) cases.push([answer, `rm -r a; echo hi ${form}; ls . y`]);
  await each(cases, ([answer, line]) => l.is(answer, line));
});

test("explain never explains away a rule of the developer's own, wherever it stands", async () => {
  const l = explainLab({ linked: true }), line = FOLDERS + TAIL;
  const own = path.join(l.wt, ".claude", "settings.local.json"), mine = fs.readFileSync(own, "utf8");
  const user = path.join(l.root, "cfg", "settings.json");
  for (const file of [user, path.join(l.root, "home", ".claude", "settings.json"), path.join(l.wt, ".claude", "settings.json"), path.join(l.root, "wt", ".claude", "settings.local.json")]) {
    l.put(file, { permissions: { deny: ["Bash(rm -r a*)"] } });
    await l.is(UNKNOWN, line, "Bash(rm -r a*)");
    l.put(file, "{ not json");
    await l.is(UNKNOWN, line, "cannot be read");
    fs.rmSync(file);
    fs.mkdirSync(file); // there, and not to be read
    await l.is(UNKNOWN, line, "cannot be read");
    fs.rmdirSync(file);
    await l.is(WHOLE, line);
  }
  for (const kind of ["deny", "ask"]) for (const rule of ["Bash", "*", "Bash(*)", "Bash(rm:*)", "Bash(rm * . *)", "Bash(echo hi *)", "Bash(* origin/main)", "Edit", "Edit(a/**)", "Edit(/a/__pycache__/keep)", "Read(**/__pycache__/**)", "Edit([ab]/**)", " Bash (rm *)", "bash(rm *)", "edit(a/**)"]) {
    l.put(user, { permissions: { [kind]: [rule] } });
    await l.is(UNKNOWN, line, rule);
  }
  l.put(user, { permissions: { deny: ["Bash(npm publish *)", "Bash(echoes *)", "Read(./.env)", "Edit(~/.ssh/**)", "WebFetch"], allow: ["Bash(rm *)"] } });
  await l.is(WHOLE, line);
  const s = JSON.parse(mine); // the worktree's own file: a rule beside the ones write recorded is the developer's
  s.permissions.deny.push("Bash(rm -r b*)", "Bash(* b/__pycache__*)");
  l.put(own, s);
  await l.is(UNKNOWN, line, "Bash(* b/__pycache__*)");
});

test("explain cannot tell without the record of write, its rules or a readable line", async () => {
  const l = explainLab({ level: null }), line = FOLDERS + TAIL;
  await l.is(UNKNOWN, line, "no record");
  assert.strictEqual(l.run("write", l.wt, "low").code, 0);
  await l.is(WHOLE, line);
  for (const empty of ["", "echo x . y"]) await l.is(UNKNOWN, empty, "no rm");
  const passed = l.run("explain", l.wt, line); // the line itself as the argument is what a rule would refuse
  assert.ok(passed.out.startsWith(`${UNKNOWN}: no file holds the line`) && passed.code === 2, passed.out);
  assert.strictEqual(l.run("explain", l.wt).code, 2);
  l.put(l.file, { permissions: { deny: [] } });
  await l.is(UNKNOWN, line, "no rule that allow.cjs wrote");
  l.put(path.join(l.wt, ".git", "vera-hub-allow.json"), "{ not json");
  await l.is(UNKNOWN, line, "no record");
});

for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: explain starts no process with a part of the line, and writes nothing`, () => {
  const l = explainLab({ script }), log = path.join(l.root, "started.txt"), spy = path.join(l.root, "spy.cjs");
  fs.writeFileSync(spy, `const cp = require("node:child_process"), { appendFileSync } = require("node:fs");
for (const f of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) { const was = cp[f]; cp[f] = (...a) => { appendFileSync(${JSON.stringify(log)}, JSON.stringify([f, ...a]) + "\\n"); return was(...a); }; }`);
  const line = `${FOLDERS}; x=$(touch ZEBRA . ) && echo $(touch ZEBRA) . "$x"`, file = path.join(l.root, "line.txt");
  fs.mkdirSync(path.join(l.wt, "a", "__pycache__"), { recursive: true });
  fs.writeFileSync(path.join(l.wt, "a", "__pycache__", "x"), "");
  fs.writeFileSync(file, line);
  const before = snapshot(l.root);
  const r = spawnSync(process.execPath, ["--require", spy, script, "explain", l.wt, file], { cwd: l.wt, encoding: "utf8",
    env: { ...process.env, HOME: path.join(l.root, "home"), CLAUDE_CONFIG_DIR: path.join(l.root, "cfg") } });
  assert.ok(r.stdout.startsWith(`${WHOLE}: `), r.stdout + r.stderr);
  const started = fs.readFileSync(log, "utf8").trim().split("\n").map((s) => JSON.parse(s));
  fs.rmSync(log);
  assert.deepStrictEqual(snapshot(l.root), before);
  for (const [how, program, args] of started) assert.ok(how === "spawnSync" && program === "git" && args[2] === "rev-parse", JSON.stringify([how, program, args]));
  assert.ok(!/ZEBRA|__pycache__|touch/.test(JSON.stringify(started)));
});

for (const [channel, script] of Object.entries(CHANNELS)) test(`${channel}: the protocol keeps an rm alone, passes no dot as a worktree, and a refused line stops an item only where it cannot go on without it`, () => {
  const text = (...p) => fs.readFileSync(path.join(path.dirname(script), "..", ...p), "utf8");
  const spec = text("references", "worker-spec.md"), rule13 = spec.slice(spec.indexOf("\n13. AUTONOMY: "), spec.indexOf("\n14. "));
  // No command that a reference hands a worker passes `.` as its worktree: walkcheck.cjs and diffhash.cjs are the two that take one.
  const handed = ["worker-spec.md", "upgrade.md"].flatMap((f) => [...text("references", f).matchAll(/`(node <hub>\/(?:walkcheck|diffhash)\.cjs [^`]+)`/g)].map((m) => m[1]));
  assert.deepStrictEqual(handed, ["node <hub>/walkcheck.cjs <that file> <your worktree's absolute path> origin/<base>", "node <hub>/diffhash.cjs <your worktree's absolute path> origin/<base> HEAD",
    "node <hub>/diffhash.cjs --v1 <the worker's worktree, its absolute path> origin/<base> HEAD"]);
  for (const f of fs.readdirSync(path.join(path.dirname(script), "..", "references"))) assert.doesNotMatch(text("references", f), /\.cjs [^`\n]*(?<= )\.(?= )[^`\n]*`/, f);
  for (const part of ["An `rm` is a command of its own: no other command on its line, and each path written out, with no variable, glob or `~`.",
    "your worktree's absolute path, never `.`, also where an earlier copy of this protocol or a message says `.`.",
    "When Claude Code refuses a command, do not run it again, whole, in parts or in another form: `orca orchestration ask --question '<item-id>: REFUSED: <the whole line, word for word>; <the refusal, word for word>'`, in single quotes",
    "Stop on an uncertain target, a higher rule, a refusal or the stop list."]) assert.ok(rule13.includes(part), part);
  // What the hub does on each of the three answers, and what it never asks the script about.
  const allow = text("references", "allow-list.md"), part = allow.slice(allow.indexOf("**A refused line.**"));
  assert.match(text("SKILL.md").split("\n").find((l) => l.startsWith("| `question` from a worker")), /`REFUSED:`[^|]*\[allow-list\.md\]\(references\/allow-list\.md\), "A refused line"/);
  assert.match(part, /never for a line with `gh pr merge`, a push, or anything the stop list names/);
  assert.match(part, /with your file tool, never through a shell command[^\n]*`node <this skill's folder>\/scripts\/allow\.cjs explain <its path> <file>`/);
  assert.match(part, new RegExp(`\\n- \`${WHOLE}:\`: at every level, \`reply\` [^\\n]*one by one[^\\n]*the \`rm\` alone, with literal paths inside its worktree`));
  assert.match(part, new RegExp(`\\n- \`${PROTECTED}:\`, \`${UNKNOWN}:\`, or anything else: the refusal holds[^\\n]*never reply that the worker may run it because of this script`));
  // What High allows says that the final report lists this reply; the report takes the decisions the hub recorded as its own, and only one that went out.
  assert.match(part, new RegExp(`\\n- \`${WHOLE}:\`:[^\\n]*At \`high\`, once it is sent, record it as a decision you took alone \\(\\[SKILL\\.md\\]\\(\\.\\./SKILL\\.md\\), "Decisions you take alone"\\), so that the final report lists it`));
  assert.match(text("SKILL.md"), /\n\*\*Decisions you take alone\*\* \(High\): record [^\n]*list them in the final report/);
  // A deny rule holds whatever the developer answers, so an option to allow would promise what cannot happen.
  assert.match(part, /\n- It cannot:[^\n]*When a deny rule of the developer's refused the reply, offer no option to allow it, since it holds whatever they answer[^\n]*"Precedence"[^\n]*which rule it is[^\n]*change it, or give the worker the answer themselves/);
  // A refused reply is not sent again and stops no record; the item goes on without the line where it can, and only else does the developer decide.
  assert.match(part, /\n\*\*Your reply\.\*\* Write `state\.js` first, and send the reply as a command of its own[^\n]*stops no record[^\n]*When your own session refuses the reply that lets the commands run, do not send it again in any form/);
  assert.match(part, /\n- The item can go on without the line when nothing in its scope, tests or commits needs the deletion, and what the line deletes is the worker's own and git does not track it[^\n]*A tracked file[^\n]*takes the other branch/);
  // At very-low the worker commits with `git add -A` (rule 14) and the tree the developer read is built the same way, so an unignored leftover would go in.
  assert.match(part, /\n- The item can go on without the line[^\n]*At `very-low` git has to ignore it too[^\n]*`git add -A`[^\n]*change to `very-low`/);
  assert.match(spec, /`git add -A && git write-tree` must print `<tree>`/);
  // Going on hides nothing: the developer still hears what the hub's own session refused.
  assert.match(part, /\n- The item can go on without the line[^\n]*tell the developer at the next checkpoint what it refused and why/);
  assert.match(part, /\n- The item can go on without the line[^\n]*`reply` that the worker leaves the whole line undone[^\n]*out of its commits[^\n]*Log it[^\n]*what is left over[^\n]*block nothing[^\n]*allows nothing/);
  assert.match(part, /\n- It cannot: an `open` decision[^\n]*the developer's to answer at every level, `high` included[^\n]*the line, what the script said, and the reason the check gave[^\n]*allow the commands one by one, or leave the line undone[^\n]*lets you send that reply once/);
  assert.match(part, /\n- It cannot:[^\n]*When the refusal of the line itself holds, there is nothing to allow: the developer runs the line themselves or names another way/);
  // The worker does not stand still meanwhile, and runs nothing of the line.
  assert.match(rule13, /\n   When Claude Code refuses a command[^\n]*Until the reply, run nothing of that line and go on with every part of the task that needs none of it[^\n]*start the wait once nothing else is left[^\n]*leave the line undone[^\n]*out of your commits/);
  assert.match(part, /only for Claude Code's rules[^\n]*Codex/);
  assert.match(allow, /\*\*What a rule is compared with\.\*\*[^\n]*Claude Code 2\.1\.358[^\n]*default, auto and bypassPermissions mode[^\n]*With `Bash\(rm \*\)` beside it[^\n]*that line runs[^\n]*each protected target[^\n]*stays refused[^\n]*refused with both/);
  assert.match(allow, /by its bare name \(`Bash`, [^)]*\)[^\n]*and `Bash\(rm \*\)` beside them/);
  // In auto mode a narrow rule stands before the classifier, which the blanket Bash does not: no text may call the rule free of effect there.
  assert.match(allow, /\`Bash\(rm \*\)\` beside them, which allows nothing more outside auto mode[^\n]*/);
  assert.match(allow, /In auto mode the allow rules of \`high\` do not decide, except for \`rm\`:[^\n]*an \`rm\` that no deny rule and no critical path check stops can run without its judgement/);
  assert.match(rule13, /Claude Code can compare a refusal with the whole line too/);
});

// At very-low a worker commits with `git add -A` (protocol rule 14), so a file that a refused delete left over and git does not ignore goes into its next
// commit, whatever rule 13 says about keeping it out (#772). The hub's texts say so where it asks, where it replies and where the level changes.
for (const [channel, script] of Object.entries(CHANNELS)) {
  const ref = (name) => fs.readFileSync(path.join(path.dirname(script), "..", "references", name), "utf8");
  const leftover = () => ref("allow-list.md").split("\n").find((l) => l.startsWith("- **A leftover at `very-low`**")) || "";
  test(`${channel}: at very-low the option to leave a refused delete undone says that the file goes into the commit`, () => {
    assert.match(leftover(), /git does not ignore[^\n]*next commit[^\n]*`git add -A`/);
    assert.match(leftover(), /The option to leave the line undone says so: the file goes into that commit, where the developer sees it in the change they approve, unless they delete it themselves first\./);
    // Where the refusal itself holds there is nothing to allow, and the option stands there too.
    assert.match(leftover(), /Offer it also when the refusal of the line itself holds/);
    // No way round the refusal, and none round what git shows.
    assert.match(leftover(), /After that answer neither you nor the worker deletes or moves the file, and nobody adds it to `\.gitignore` or git's exclude file/);
  });
  test(`${channel}: at very-low the reply about a refused delete asks for nothing that protocol rule 14 makes impossible`, () => {
    const reply = leftover().slice(leftover().indexOf("`reply` that"));
    assert.match(reply, /^`reply` that the worker leaves the whole line undone and goes on, that while the level is `very-low` the file goes into its next commit, in place of what protocol rule 13 says, and that it names the file in the "review before commit" ask/);
    assert.doesNotMatch(leftover(), /out of (?:its|your|the worker's) commits/);
  });
  test(`${channel}: a reply that leaves a refused line undone names each path, and keeps it out of commits and patches`, () => {
    const lines = ref("allow-list.md").split("\n"), at = lines.findIndex((l) => l.startsWith("- **A leftover at `very-low`**"));
    assert.strictEqual(lines[at + 1], '- **Each path**: both replies name every file left over by its path from the top of the worktree. The worker passes it to its own run of walkcheck with `--left <path>` ([walkthrough.md](walkthrough.md), "Check it, then have it reviewed").');
    assert.match(ref("allow-list.md"), /\n- The item can go on without the line[^\n]*keeps what it would have deleted out of its commits and patches, and goes on/);
  });
  // A change of level does not cancel a decision of the developer: a real hub twice put their answer above a step that did, and never offered the commit.
  const atChange = () => { const l = ref("code-review.md").split("\n"), at = l.findIndex((x) => x.startsWith("  - **What a refused line left over**")); return l.slice(at, at + 4); };
  for (const [what, n, line] of [
    ["asks the developer again about a file they said stays out, with no commit before the answer", 1, "    - **The developer answered that it stays out of the pull request**: that answer holds until they change it. Ask them in the message that confirms the level, as an `open` decision: the file goes into the worker's next commit, where they see it in the change before they approve it, or they delete it or move it out of the worktree themselves. Until they answer, the worker goes on but makes no commit: that `send` says so, and you answer none of its asks with `COMMIT`. Then give it the answer, for the first option with the reply of [allow-list.md](allow-list.md), \"A leftover at `very-low`\", without its words on the line."],
    ["tells the developer of a file they gave no such answer for", 2, "    - **No such answer of theirs** (you let the worker leave the line undone, or they chose that). Tell the developer which file it is and that it now goes into the worker's next commit, where they see it in the change they approve, unless they delete it themselves first. In that `send`, give the worker the reply of [allow-list.md](allow-list.md), \"A leftover at `very-low`\"."],
    ["gives an open decision about a file the same options", 3, "    - A decision about a refused line that is still `open` gets its option in the words of \"A leftover at `very-low`\", and one about another file gets the two options of the first case."],
  ]) test(`${channel}: a change to very-low ${what}`, () => assert.strictEqual(atChange()[n], line));
  test(`${channel}: a change to very-low covers every file the hub passed, and leaves no other add and no exclude file`, () => {
    assert.match(atChange()[0], /^ {2}- \*\*What a refused line left over\*\* \([^\n]*?\), \*\*and every other untracked file you passed\*\* \(\[walkthrough\.md\]\(walkthrough\.md\), "Check it, then have it reviewed"\): the worker kept it out of its commits until now\./);
    assert.ok(atChange()[0].endsWith(" The tree the developer approves is made with a plain `git add -A`, so no commit at this level leaves it out: give the worker no other add, and write no exclude file for it."), atChange()[0]);
    assert.doesNotMatch(atChange().join("\n"), /earlier answer/);
  });
  test(`${channel}: a change to very-low says what happens with a leftover that git does not ignore`, () => {
    const lines = ref("code-review.md").split("\n"), at = lines.findIndex((l) => l.startsWith("- **To `very-low`** while workers run"));
    // Inside the item that SKILL.md sends the hub to at that change, and not beside it.
    const step = lines.slice(at + 1, at + 5).join("\n");
    assert.match(step, /^ {2}- \*\*What a refused line left over\*\*[^\n]*Before that `send`, look in `log`, in `<hub>\/log\.md` when it exists, and in the decisions [^\n]*`git -C <worktree path> status --porcelain --untracked-files=all -- <file>` prints/);
    assert.match(step, /Tell the developer[^\n]*goes into the worker's next commit, where they see it in the change they approve, unless they delete it themselves first/);
    assert.match(step, /In that `send`, give the worker the reply of \[allow-list\.md\]\(allow-list\.md\), "A leftover at `very-low`"/);
    assert.match(ref("allow-list.md"), /\n- The item can go on without the line[^\n]*At a change to `very-low`, \[code-review\.md\]\(code-review\.md\), "When the level changes, and cleanup", says what happens to what is left over/);
  });
}
