"use strict";
// tools/sandbox-run.cjs: the mechanical steps of a sandbox run, each against folders the test builds: a small git repo
// with a remote as the plugin's clone, a folder as the sandbox, and a hub folder with a state.js in the template's
// shape. It starts no session, reaches no network, and answers nothing: the tool never does either.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "sandbox-run.cjs");
const { CANDIDATES, KEPT } = require(script);

function temp(t, name) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `sandbox-run-${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args],
  { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

const TEMPLATES = { "dashboard.html": "<p>page</p>\n", "sync.cjs": "// sync\n", "state.js": "window.HUB_STATE = {};\n" };
// A clone with both plugins and their templates, one pushed commit and one that no remote holds.
function plugin(t) {
  const dir = temp(t, "plugin"), repo = path.join(dir, "vera"), remote = path.join(dir, "remote.git");
  git(dir, "init", "-q", "--bare", remote);
  git(dir, "init", "-q", "-b", "main", repo);
  for (const at of ["", "canary/"]) {
    write(path.join(repo, at, ".claude-plugin/plugin.json"), "{}\n");
    for (const [file, text] of Object.entries(TEMPLATES)) write(path.join(repo, at, "skills/hub/templates", file), at + text);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "Add the plugins");
  git(repo, "remote", "add", "origin", remote);
  git(repo, "push", "-q", "origin", "main");
  const pushed = git(repo, "rev-parse", "HEAD");
  write(path.join(repo, "skills/hub/templates/sync.cjs"), "// sync, changed\n");
  git(repo, "commit", "-q", "-am", "Change the sync");
  return { dir, repo, pushed, local: git(repo, "rev-parse", "HEAD") };
}

// A sandbox checkout under a root of its own, with the commands named.
function sandbox(t, commands = ["add", "list", "tags"]) {
  const rootDir = temp(t, "root"), dir = path.join(rootDir, "run-1");
  git(rootDir, "init", "-q", "-b", "main", dir);
  for (const c of commands) write(path.join(dir, "src/commands", `${c}.js`), "module.exports = () => {};\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Add the commands");
  return { root: rootDir, dir };
}

const STATE = {
  title: "Bookmarks for notes", owner: "Alex", v: 2, autonomy: "low", closed: false, repo: "acme/sandbox", workers: [],
  lanes: [
    { name: "Earlier (another owner, merged)", countsAsPr: false, items: [{ id: "P30", title: "Tidy", status: "merged", phases: 8, pr: 30 }] },
    { name: "Base lane", countsAsPr: true, items: [{ id: "N1", title: "Add bookmarks", status: "active", phases: 2 }] },
  ],
  decisions: [
    { id: "Q1", status: "open", text: "Sort by date?", options: ["By date", "By name"], items: ["N1"] },
    { id: "P2", status: "answered", text: "Who merges?", answer: "The hub" },
  ],
  log: [],
};
const stateText = (more = {}) => `/* Hub dashboard state. */\nwindow.HUB_STATE = ${JSON.stringify({ ...STATE, ...more }, null, 1)};\n`;
function hubFolder(rootDir, slug, more, hubs = "_hub") {
  const dir = path.join(rootDir, hubs, slug);
  write(path.join(dir, "state.js"), stateText(more));
  return dir;
}

test("prepare freezes the pushed commit, turns both installs off and prints the lines to type", (t) => {
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen");
  write(path.join(s.dir, ".claude/settings.local.json"), JSON.stringify({ permissions: { allow: ["Bash(ls:*)"] }, enabledPlugins: { "other@mco": true, "vera@mco": true } }));
  const r = run("prepare", "--repo", p.repo, "--commit", p.pushed.slice(0, 10), "--sandbox", s.dir, "--name", "bookmarks", "--dir", frozen);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(git(frozen, "rev-parse", "HEAD"), p.pushed);
  assert.throws(() => git(frozen, "symbolic-ref", "-q", "HEAD"), "the frozen copy stands detached");
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(s.dir, ".claude/settings.local.json"), "utf8")),
    { permissions: { allow: ["Bash(ls:*)"] }, enabledPlugins: { "other@mco": true, "vera@mco": false, "vera-canary@mco": false } });
  const hub = path.join(s.root, "_hub", "bookmarks");
  for (const line of [`commit: ${p.pushed}`, `hub folder: ${hub}`, `  cd '${s.dir}'`, `  claude --plugin-dir '${frozen}'`, "  /vera:hub bookmarks",
    `  node tools/sandbox-run.cjs evidence --hub '${hub}' --commit ${p.pushed}`,
    `  node tools/sandbox-run.cjs clean --sandbox '${s.dir}' --hub '${hub}' --frozen '${frozen}'`])
    assert.ok(r.stdout.split("\n").includes(line), `prepare does not print: ${line}\n${r.stdout}`);
  assert.ok(!fs.existsSync(hub), "prepare makes no hub folder: the hub does");

  // The Canary run of the same commit takes the copy that stands there, the packaged plugin in it, and its own folder.
  const c = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", "labels", "--dir", frozen, "--canary");
  assert.strictEqual(c.status, 0, c.stderr);
  for (const line of [`frozen copy: ${frozen} (it stood there already)`, `hub folder: ${path.join(s.root, "_hub-canary", "labels")}`,
    `  claude --plugin-dir '${path.join(frozen, "canary")}'`, "  /vera-canary:hub labels"])
    assert.ok(c.stdout.split("\n").includes(line), `prepare --canary does not print: ${line}\n${c.stdout}`);
  assert.ok(c.stdout.includes(`--commit ${p.pushed} --canary`));
});

test("prepare writes the settings file where there is none, and takes --root for a checkout elsewhere", (t) => {
  const p = plugin(t), s = sandbox(t), elsewhere = temp(t, "elsewhere");
  const r = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", "drafts", "--dir", path.join(p.dir, "frozen"), "--root", elsewhere);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(s.dir, ".claude/settings.local.json"), "utf8")), { enabledPlugins: { "vera@mco": false, "vera-canary@mco": false } });
  assert.ok(r.stdout.includes(`hub folder: ${path.join(elsewhere, "_hub", "drafts")}\n`));
});

test("prepare refuses before it changes anything", (t) => {
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen");
  const settings = path.join(s.dir, ".claude/settings.local.json");
  const prepare = (...more) => run("prepare", "--repo", p.repo, "--sandbox", s.dir, "--dir", frozen, ...more);
  const refused = (r, why) => { assert.strictEqual(r.status, 2, r.stdout); assert.match(r.stderr, why); assert.ok(!fs.existsSync(frozen) && !fs.existsSync(settings), "something was written"); };
  refused(prepare("--commit", p.local, "--name", "bookmarks"), /^refused: no remote branch holds [0-9a-f]{40}: push it first/);
  refused(prepare("--commit", "0123456789abcdef", "--name", "bookmarks"), /^refused: the clone holds no commit 0123456789abcdef/);
  refused(prepare("--commit", "main", "--name", "bookmarks"), /^refused: main is no commit hash/);
  refused(prepare("--commit", p.pushed, "--name", "Book marks"), /^refused: Book marks is no slug/);
  hubFolder(s.root, "bookmarks");
  refused(prepare("--commit", p.pushed, "--name", "bookmarks"), /^refused: .*_hub[\\/]bookmarks exists already/);
  hubFolder(s.root, "labels", {}, "_hub-canary");
  refused(prepare("--commit", p.pushed, "--name", "labels", "--canary"), /^refused: .*_hub-canary[\\/]labels exists already/);
  write(settings, "{ not json");
  const r = prepare("--commit", p.pushed, "--name", "drafts");
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /^refused: .*settings\.local\.json is no JSON object/);
  assert.ok(!fs.existsSync(frozen));
  assert.strictEqual(fs.readFileSync(settings, "utf8"), "{ not json");
  // A folder that is no worktree of the clone is never taken as the frozen copy.
  fs.rmSync(settings);
  fs.mkdirSync(frozen);
  const taken = prepare("--commit", p.pushed, "--name", "drafts");
  assert.strictEqual(taken.status, 2);
  assert.match(taken.stderr, /^refused: .*frozen exists already and is no worktree/);
});

test("name prints the first name the sandbox has no command, branch or hub folder for", (t) => {
  const s = sandbox(t, ["add", "list", CANDIDATES[0]]);
  git(s.dir, "branch", `devmarpple/${CANDIDATES[1]}-n1`);
  hubFolder(s.root, CANDIDATES[2], {}, "_hub-canary");
  const r = run("name", "--sandbox", s.dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, `${CANDIDATES[3]}\n`);
  const like = run("name", "--sandbox", s.dir, "--like", "list");
  assert.strictEqual(like.stdout, `${CANDIDATES[3]}\nmodel it on: src/commands/list.js\n`);
  const unknown = run("name", "--sandbox", s.dir, "--like", "nothing");
  assert.strictEqual(unknown.status, 2);
  assert.match(unknown.stderr, /^refused: the sandbox has no command nothing/);
  const none = run("name", "--sandbox", s.root);
  assert.strictEqual(none.status, 2);
  assert.match(none.stderr, /^refused: .*commands cannot be read/);
  assert.ok(CANDIDATES.length >= 20 && CANDIDATES.every((n) => /^[a-z]+s$/.test(n)) && new Set(CANDIDATES).size === CANDIDATES.length, "the candidates are plural nouns, each once");
});

test("wait holds each condition against the hub folder and times out with what it saw", (t) => {
  const s = sandbox(t), hub = hubFolder(s.root, "bookmarks");
  const wait = (condition, ...more) => run("wait", "--hub", hub, "--for", condition, "--timeout", "0", ...more);
  const holds = (condition, out) => { const r = wait(condition); assert.strictEqual(r.status, 0, `${condition}: ${r.stdout}${r.stderr}`); assert.strictEqual(r.stdout, `ok: ${condition}: ${out}\n`); };
  const not = (condition, out) => { const r = wait(condition); assert.strictEqual(r.status, 1, `${condition}: ${r.stdout}${r.stderr}`); assert.strictEqual(r.stdout, `timeout: ${condition} did not hold within 0 s: ${out}\n`); };

  holds("decisions:1", "1 open decision(s)");
  not("decisions:2", "1 open decision(s)");
  not("decisions:0", "1 open decision(s)");
  not("answers:1", "0 answer(s) under answers/");
  not("pr", "no pull request"); // the pull request of another owner's lane is not the hub's
  not("closed", "closed: false");
  not("file:report.md", "report.md is not there");

  write(path.join(hub, "answers", "a1.json"), JSON.stringify({ id: "a1", kind: "decision", ref: "Q1", option: "By date" }));
  write(path.join(hub, "answers", "a0.done.json"), JSON.stringify({ id: "a0", kind: "level", ref: "medium" }));
  write(path.join(hub, "answers", "a2"), "half written");
  write(path.join(hub, "report.md"), "Done.\n");
  const lanes = structuredClone(STATE.lanes);
  Object.assign(lanes[1].items[0], { status: "merged", pr: 41 });
  write(path.join(hub, "state.js"), stateText({ closed: true, lanes, decisions: [{ ...STATE.decisions[0], status: "answered" }] }));
  holds("decisions:0", "0 open decision(s)");
  holds("answers:2", "2 answer(s) under answers/");
  not("answers:3", "2 answer(s) under answers/");
  holds("pr", "pull request #41");
  holds("closed", "closed: true");
  holds("file:report.md", "report.md exists");
  holds("file:answers/a1.json", path.join("answers", "a1.json") + " exists");

  // A state.js caught in the middle of a write holds nothing, and is run as data only.
  const marker = path.join(s.root, "ran");
  write(path.join(hub, "state.js"), `require("node:fs").writeFileSync(${JSON.stringify(marker)}, ""); window.HUB_STATE = { closed: true };`);
  not("closed", "no state.js that runs");
  assert.ok(!fs.existsSync(marker), "state.js reached this process");

  for (const bad of ["decisions", "answers:x", "merged", "file:../state.js", "file:/etc/hosts"]) assert.strictEqual(wait(bad).status, 2, bad);
  assert.strictEqual(run("wait", "--hub", hub, "--for", "closed", "--timeout", "soon").status, 2);
});

test("wait returns once the hub folder changes", async (t) => {
  const s = sandbox(t), hub = hubFolder(s.root, "bookmarks");
  const { spawn } = require("node:child_process");
  const child = spawn(process.execPath, [script, "wait", "--hub", hub, "--for", "closed", "--timeout", "60", "--every", "0.1"], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  const done = new Promise((resolve) => child.on("close", resolve));
  setTimeout(() => write(path.join(hub, "state.js"), stateText({ closed: true })), 300);
  assert.strictEqual(await done, 0);
  assert.strictEqual(out, "ok: closed: closed: true\n");
});

test("evidence copies what the folder holds and prints the frame of the part", (t) => {
  const p = plugin(t), s = sandbox(t), out = path.join(p.dir, "evidence");
  const lanes = structuredClone(STATE.lanes);
  Object.assign(lanes[1].items[0], { status: "merged", pr: 41 });
  const hub = hubFolder(s.root, "bookmarks", { closed: true, lanes });
  write(path.join(hub, "dashboard.html"), TEMPLATES["dashboard.html"]);
  write(path.join(hub, "sync.cjs"), "// sync, changed\n"); // the copy of the commit no remote holds
  write(path.join(hub, "live.js"), "window.HUB_LIVE = {};\n");
  write(path.join(hub, "report.md"), "Done.\n");
  write(path.join(hub, "talks", "Q1.md"), "A talk.\n");
  write(path.join(hub, "walkthroughs", "N1-w1.js"), "// not copied\n");
  write(path.join(hub, "answers", "a1.done.json"), JSON.stringify({ id: "a1", kind: "decision", ref: "Q1", option: "By date", talk: "talks/Q1.md", text: "The developer's own words." }));
  write(path.join(hub, "answers", "a2.json"), JSON.stringify({ id: "a2", kind: "merge", ref: "N1", pr: 41 }));
  write(path.join(hub, "answers", "a3.json"), JSON.stringify({ id: "a3", kind: "blocked", ref: "N1", text: "Private words." }));
  write(path.join(hub, "answers", "a4.json"), "{");

  const r = run("evidence", "--repo", p.repo, "--hub", hub, "--commit", p.pushed.slice(0, 12), "--out", out);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, [
    "### Sandbox run", "",
    `Ran on: ${p.pushed}`, "",
    "The hub folder's copies against `skills/hub/templates/` of that commit, byte for byte:",
    "- `dashboard.html`: same",
    "- `sync.cjs`: differs", "",
    "Answers the page stored:",
    "- decision `Q1`: option \"By date\", talk named (`talks/Q1.md`), handled",
    "- merge `N1`: no option, no talk named, not handled yet",
    "- blocked `N1`: own words, no talk named, not handled yet",
    "- `answers/a4.json`: not readable as JSON", "",
    "Pull requests: #41 (N1, merged)",
    "Closed: `state.js` says `closed: true`", "",
  ].join("\n"));
  assert.ok(!/Private|developer's own/.test(r.stdout), "the developer's words stay out of the frame");
  assert.match(r.stderr, /a copy differs from the commit's/);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ["answers", "live.js", "report.md", "state.js", "talks"]);
  assert.strictEqual(fs.readFileSync(path.join(out, "talks", "Q1.md"), "utf8"), "A talk.\n");
  assert.ok(KEPT.includes("walk-feedback") && KEPT.includes("sync.log") && KEPT.includes("reviews") && KEPT.includes("decisions"));

  // The commit the copy came from compares the same, and is named as not pushed. A folder with files in it is not written into.
  const again = run("evidence", "--repo", p.repo, "--hub", hub, "--commit", p.local, "--out", out);
  assert.strictEqual(again.status, 2);
  assert.match(again.stderr, /^refused: .*evidence exists already and is not empty/);
  const local = run("evidence", "--repo", p.repo, "--hub", hub, "--commit", p.local, "--out", path.join(p.dir, "evidence-2"));
  assert.ok(local.stdout.includes("- `dashboard.html`: same\n- `sync.cjs`: same\n"), local.stdout);
  assert.match(local.stderr, /no remote branch holds [0-9a-f]{40}: push it before the part names it/);
  assert.ok(!/differs from the commit/.test(local.stderr));

  // The preview's part: its heading, its templates, and a template the hub folder lacks.
  const canary = run("evidence", "--repo", p.repo, "--hub", hub, "--commit", p.pushed, "--canary", "--out", path.join(p.dir, "evidence-3"));
  assert.ok(canary.stdout.startsWith(`### Canary sandbox run\n\nRan on: ${p.pushed}\n`), canary.stdout);
  assert.ok(canary.stdout.includes("against `canary/skills/hub/templates/` of that commit, byte for byte:\n- `dashboard.html`: differs\n- `sync.cjs`: differs\n"));
  fs.rmSync(path.join(hub, "sync.cjs"));
  fs.rmSync(path.join(hub, "answers"), { recursive: true });
  const bare = run("evidence", "--repo", p.repo, "--hub", hub, "--commit", p.pushed, "--out", path.join(p.dir, "evidence-4"));
  assert.ok(bare.stdout.includes("- `sync.cjs`: not in the hub folder\n\nAnswers the page stored: none\n"), bare.stdout);

  const none = run("evidence", "--repo", p.repo, "--hub", s.dir, "--commit", p.pushed);
  assert.strictEqual(none.status, 2);
  assert.match(none.stderr, /^refused: .* is no hub folder: it holds no state\.js/);
});

test("clean lists what it would remove, and removes it only with --yes", (t) => {
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen");
  git(p.repo, "worktree", "add", "-q", "--detach", frozen, p.pushed);
  const hub = hubFolder(s.root, "bookmarks", { closed: true });
  const other = hubFolder(s.root, "labels");
  git(s.dir, "branch", "devmarpple/bookmarks-n1");
  git(s.dir, "branch", "devmarpple/other-session");
  const args = ["clean", "--repo", p.repo, "--sandbox", s.dir, "--hub", hub, "--frozen", frozen, "--branch", "devmarpple/bookmarks-n1"];

  const dry = run(...args);
  assert.strictEqual(dry.status, 0, dry.stderr);
  assert.strictEqual(dry.stdout, [
    `would remove: the hub folder ${hub}`,
    `would remove: the frozen copy ${frozen} (git worktree remove --force)`,
    "would remove: the sandbox's local branch devmarpple/bookmarks-n1",
    "left in the sandbox: branch devmarpple/other-session",
    "Nothing was removed: pass --yes to remove it.", "",
  ].join("\n"));
  assert.ok(fs.existsSync(hub) && fs.existsSync(frozen));

  const yes = run(...args, "--yes");
  assert.strictEqual(yes.status, 0, yes.stdout + yes.stderr);
  assert.match(yes.stdout, /^removed: the hub folder .*\nremoved: the frozen copy .*\nremoved: the sandbox's local branch devmarpple\/bookmarks-n1\nleft in the sandbox: branch devmarpple\/other-session\n$/);
  assert.ok(!fs.existsSync(hub) && !fs.existsSync(frozen), "the hub folder and the frozen copy are gone");
  assert.ok(fs.existsSync(other) && fs.existsSync(path.join(s.root, "_hub")), "another hub folder and their parent stay");
  assert.strictEqual(git(s.dir, "branch", "--format=%(refname:short)"), "devmarpple/other-session\nmain");
  assert.ok(!git(p.repo, "worktree", "list").includes(frozen));

  // Run again, there is nothing left, and it says so.
  const again = run(...args, "--yes");
  assert.strictEqual(again.status, 0);
  assert.match(again.stdout, /^nothing to remove\nnote: .*bookmarks is gone already\nnote: .*frozen is gone already\nnote: the sandbox has no local branch devmarpple\/bookmarks-n1\n/);
});

test("clean refuses a path that is not the hub folder or the frozen copy, a live sync and an unmerged branch", (t) => {
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen"), onBranch = path.join(p.dir, "on-branch");
  git(p.repo, "worktree", "add", "-q", "--detach", frozen, p.pushed);
  git(p.repo, "worktree", "add", "-q", "-b", "work", onBranch, p.pushed);
  const hub = hubFolder(s.root, "bookmarks");
  const stray = path.join(s.root, "notes", "bookmarks");
  write(path.join(stray, "state.js"), stateText());
  const everything = () => [hub, stray, frozen, onBranch, p.repo, s.dir, path.join(s.root, "_hub")].every((d) => fs.existsSync(d));
  const clean = (o, ...more) => run("clean", "--repo", p.repo, "--sandbox", s.dir, "--hub", o.hub || hub, "--frozen", o.frozen || frozen, "--yes", ...more);
  const refused = (r, why) => { assert.strictEqual(r.status, 2, r.stdout); assert.match(r.stderr, why); assert.ok(everything(), "a refusal removed something"); };

  refused(clean({ hub: path.join(s.root, "_hub") }), /^refused: .*_hub is not right under _hub or _hub-canary/);
  refused(clean({ hub: s.root }), /^refused: .* is not right under _hub or _hub-canary/);
  refused(clean({ hub: stray }), /^refused: .*bookmarks is not right under _hub or _hub-canary/);
  fs.mkdirSync(path.join(s.root, "_hub", "empty"));
  refused(clean({ hub: path.join(s.root, "_hub", "empty") }), /^refused: .*empty is no hub folder: it holds no state\.js/);
  fs.symlinkSync(hub, path.join(s.root, "_hub", "link"));
  refused(clean({ hub: path.join(s.root, "_hub", "link") }), /^refused: .*link is no folder/);
  refused(clean({ frozen: p.repo }), /^refused: .*vera is no frozen copy: it is the clone's main worktree/);
  refused(clean({ frozen: onBranch }), /^refused: .*on-branch is no frozen copy: it is a worktree on a branch/);
  refused(clean({ frozen: s.dir }), /^refused: .*run-1 is no worktree of /);
  refused(clean({ frozen: p.dir }), /^refused: .* is no worktree of /);

  // The pid of this test is a live process: the hub's sync may still run.
  write(path.join(hub, "sync.pid"), `${process.pid}\n`);
  refused(clean({}), new RegExp(`^refused: sync\\.pid of .*bookmarks names the live process ${process.pid}: close the hub first`));
  refused(run("clean", "--repo", p.repo, "--sandbox", s.dir, "--hub", hub, "--frozen", frozen), /names the live process/);

  // A branch a squash merge left behind is held by nothing: it goes only when asked.
  write(path.join(s.dir, "src/commands/bookmarks.js"), "module.exports = () => {};\n");
  git(s.dir, "checkout", "-q", "-b", "devmarpple/bookmarks-n1");
  git(s.dir, "add", "-A");
  git(s.dir, "commit", "-q", "-m", "Add bookmarks");
  refused(clean({}, "--even-live", "--branch", "devmarpple/bookmarks-n1"), /^refused: devmarpple\/bookmarks-n1 is the sandbox's current branch/);
  git(s.dir, "checkout", "-q", "main");
  refused(clean({}, "--even-live", "--branch", "main"), /^refused: main is the sandbox's current branch/);
  refused(clean({}, "--even-live", "--branch", "devmarpple/bookmarks-n1"), /^refused: neither HEAD nor origin\/main of the sandbox holds devmarpple\/bookmarks-n1/);

  const r = clean({}, "--even-live", "--branch", "devmarpple/bookmarks-n1", "--force-branch");
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("removed: the sandbox's local branch devmarpple/bookmarks-n1 (not merged)\n"));
  assert.ok(r.stdout.includes(`note: sync.pid names the live process ${process.pid}; this tool does not stop it\n`));
  assert.ok(r.stdout.includes("note: state.js of the hub folder does not say closed: true\n"));
  assert.ok(!fs.existsSync(hub) && !fs.existsSync(frozen) && fs.existsSync(stray) && fs.existsSync(onBranch));
  assert.strictEqual(git(s.dir, "branch", "--format=%(refname:short)"), "main");
});

test("the usage is printed for an unknown subcommand, a missing option and an unknown one, and nothing in the tool answers", () => {
  for (const args of [[], ["start"], ["prepare"], ["prepare", "--commit"], ["name"], ["wait", "--hub", "x"], ["evidence", "--hub", "x"], ["clean", "--hub", "x"],
    ["name", "--sandbox", "x", "--yes"], ["wait", "--hub", "x", "--for", "pr", "extra"]]) {
    const r = run(...args);
    assert.strictEqual(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^usage: node tools\/sandbox-run\.cjs <subcommand> \[options\]\n {2}prepare /);
    assert.strictEqual(r.stdout, "");
  }
  // The answers are given on the page: the tool holds no request to the sync and starts no program but git.
  const text = fs.readFileSync(script, "utf8");
  assert.ok(!/node:https?|fetch\(|\/answer|sync\.port|--answered/.test(text), "the tool reaches for the hub's sync");
  assert.deepStrictEqual([...text.matchAll(/execFileSync\("([^"]+)"/g)].map((m) => m[1]).filter((c) => c !== "git"), []);
  assert.ok(!/\bspawn|[^.]exec\(|execSync/.test(text));
});

test("the guides name the tool, and say that the answers stay on the page", () => {
  const agents = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
  assert.ok(agents.includes("`sandbox-run.cjs` does the mechanical steps of a sandbox run"));
  const guide = fs.readFileSync(path.join(root, "tests", "AGENTS.md"), "utf8");
  const section = guide.slice(guide.indexOf("### Trying a change in a real hub"));
  for (const needle of ["`node tools/sandbox-run.cjs`", "It answers nothing and approves nothing: the answers are still given on the dashboard page"])
    assert.ok(section.includes(needle), `tests/AGENTS.md, "Trying a change in a real hub", does not say: ${needle}`);
});
