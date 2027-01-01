"use strict";
// tools/sandbox-run.cjs: the mechanical steps of a sandbox run, each against folders the test builds: a small git repo
// with a remote as the plugin's clone, a folder as the sandbox, and a hub folder with a state.js in the template's
// shape. It starts no session, reaches no network, and answers nothing: the tool never does either, but for `seed`,
// which makes a pull request and a worker in the sandbox: of that, the tests run what needs neither, the refusals before
// anything is made, the fixtures re-targeted into a hub folder that the hub's own statecheck.cjs passes, and the cleanup
// by the seed's record.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const script = path.join(root, "tools", "sandbox-run.cjs");
const { CANDIDATES, KEPT, STATUSES, POINTS, fixtureOf, pairsOf, retarget, placeOf, reanchor, renamed, buildHub } = require(script);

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

// The line of a command the tool printed, and what it does when it is typed as it stands, in the folder `cwd`.
const printed = (out, command) => { const l = out.split("\n").filter((x) => /^ {2}node /.test(x) && x.includes(` ${command} `)); assert.ok(l.length, `no ${command} line:\n${out}`); return l[0].trim(); };
const type = (line, cwd, env = process.env) => spawnSync("/bin/sh", ["-c", line], { cwd, env, encoding: "utf8" });

// What stands under a printed cleanup for the day the checkout it names is gone.
const GONE = "If that checkout is gone, run it with the tool of another one, of this clone or of a separate one";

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

// What `wait --for closed` adds: the hub writes its final report and asks about the follow-ups after closed: true.
const NOT_DONE = "the hub is not done yet: the final report and its question about which follow-ups to file come after this";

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
    `  node '${script}' evidence --hub '${hub}' --commit ${p.pushed} --repo '${p.repo}'`,
    `  node '${script}' clean --sandbox '${s.dir}' --hub '${hub}' --frozen '${frozen}' --repo '${p.repo}'`])
    assert.ok(r.stdout.split("\n").includes(line), `prepare does not print: ${line}\n${r.stdout}`);
  assert.ok(!fs.existsSync(hub), "prepare makes no hub folder: the hub does");

  // The Canary run of the same commit takes the packaged plugin in its copy, and its own folder.
  const second = path.join(p.dir, "frozen-2"), c = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", "labels", "--dir", second, "--canary");
  assert.strictEqual(c.status, 0, c.stderr);
  for (const line of [`frozen copy: ${second}`, `hub folder: ${path.join(s.root, "_hub-canary", "labels")}`,
    `  claude --plugin-dir '${path.join(second, "canary")}'`, "  /vera-canary:hub labels"])
    assert.ok(c.stdout.split("\n").includes(line), `prepare --canary does not print: ${line}\n${c.stdout}`);
  assert.ok(c.stdout.includes(`--commit ${p.pushed} --canary`));
});

test("each run of one commit has a frozen copy of its own: the cleanup of one, followed as printed, leaves the copies of the others, and the last leaves nothing", (t) => {
  const p = plugin(t), s = sandbox(t), elsewhere = temp(t, "elsewhere"), tmp = temp(t, "tmp"), env = { ...process.env, TMPDIR: tmp };
  const prepare = (...more) => {
    const r = spawnSync(process.execPath, [script, "prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, ...more], { encoding: "utf8", env });
    return { r, out: r.stdout, copy: (/^frozen copy: (.+?)(?: \(it stood there already\))?$/m.exec(r.stdout) || [])[1], hub: (/^hub folder: (.+)$/m.exec(r.stdout) || [])[1] };
  };
  // Another channel, another name, and the same name for a sandbox that Orca keeps elsewhere.
  const kinds = [["--name", "bookmarks"], ["--name", "bookmarks", "--canary"], ["--name", "labels"], ["--name", "bookmarks", "--root", elsewhere]];
  const runs = kinds.map((k) => prepare(...k));
  for (const { r } of runs) assert.strictEqual(r.status, 0, r.stderr);
  // The same run prepared again takes the copy it has: none is left that no cleanup names.
  const again = prepare(...kinds[0]);
  assert.ok(again.out.includes(`frozen copy: ${runs[0].copy} (it stood there already)\n`), again.out);

  for (const { hub } of runs) write(path.join(hub, "state.js"), stateText({ closed: true }));
  runs.forEach(({ out }, i) => {
    const c = type(`${printed(out, "clean")} --yes`, s.dir);
    assert.strictEqual(c.status, 0, c.stdout + c.stderr);
    assert.deepStrictEqual(runs.map(({ copy, hub }) => [fs.existsSync(path.join(copy, ".claude-plugin/plugin.json")), fs.existsSync(hub)]), runs.map((_, j) => [j > i, j > i]), `after the cleanup of run ${i + 1}`);
  });
  assert.deepStrictEqual(fs.readdirSync(tmp), []);
  assert.strictEqual(git(p.repo, "worktree", "list", "--porcelain").split("\n\n").length, 1);
});

test("prepare takes no copy that stands already with --dir: the cleanup of the run it was made for would remove it under this one", (t) => {
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen");
  const prepare = (name) => run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", name, "--dir", frozen);
  assert.strictEqual(prepare("bookmarks").status, 0);
  fs.rmSync(path.join(s.dir, ".claude"), { recursive: true });
  const r = prepare("labels");
  assert.strictEqual(r.status, 2, r.stdout);
  assert.strictEqual(r.stderr, `refused: ${frozen} is a frozen copy already, and the cleanup of the run it was made for removes it: name a folder that is not there yet, or leave --dir out\n`);
  assert.ok(fs.existsSync(frozen) && !fs.existsSync(path.join(s.dir, ".claude")), "a refusal changed something");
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

test("prepare and name take no name that seed refuses for what stands under it: a hub folder of either channel, or a seed's record", (t) => {
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen");
  for (const taken of ["_hub/bookmarks/state.js", "_hub-canary/bookmarks/state.js", "_hub-seeds/bookmarks.json"]) {
    write(path.join(s.root, taken), "{}\n");
    const at = path.join(s.root, taken.replace("/state.js", ""));
    const seed = run("seed", "decided", "--repo", root, "--sandbox", s.dir, "--name", "bookmarks", "--from", "term_1");
    assert.ok(seed.stderr.startsWith(`refused: ${at} exists already`), seed.stderr);
    for (const more of [[], ["--canary"]]) {
      const r = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", "bookmarks", "--dir", frozen, ...more);
      assert.strictEqual(r.status, 2, `prepare ${more} takes a name that ${taken} has`);
      assert.strictEqual(r.stderr, `refused: ${at} exists already: take another name, or clean the earlier run up first\n`);
      assert.ok(!fs.existsSync(frozen) && !fs.existsSync(path.join(s.dir, ".claude")), "something was written");
    }
    assert.strictEqual(run("name", "--sandbox", s.dir).stdout, `${CANDIDATES[1]}\n`, `name prints a name that ${taken} has`);
    fs.rmSync(path.join(s.root, taken.split("/")[0]), { recursive: true });
  }
  // And each name of the list has the form seed asks of a command.
  assert.deepStrictEqual(CANDIDATES.filter((n) => !/^[a-z]{3,10}$/.test(n)), []);
});

test("prepare says that seed will not take a name for its form, a command or a branch, before the lines to type, and takes it for a run from the first message", (t) => {
  const p = plugin(t), s = sandbox(t);
  git(s.root, "init", "-q", "--bare", "remote.git"); git(s.dir, "remote", "add", "origin", path.join(s.root, "remote.git"));
  git(s.dir, "push", "-q", "origin", "main", "main:refs/heads/feat/notes-drafts");
  git(s.dir, "branch", "feat/notes-labels");
  const prepare = (name) => run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", name, "--dir", path.join(p.dir, name));
  for (const [name, why] of [["tags", "the sandbox has a command tags already"], ["labels", "the sandbox has a branch feat/notes-labels already"], ["drafts", "the sandbox has a branch feat/notes-drafts already"],
    ["attachments", "attachments is no command name: 3 to 10 lower-case letters, the width the sandbox's help gives a name"], ["bookmarks-2", "bookmarks-2 is no command name: 3 to 10 lower-case letters, the width the sandbox's help gives a name"]]) {
    const r = prepare(name);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(`\nnote: a run from the first message can use this name, \`seed\` refuses it: ${why}\n\nIn a terminal of the sandbox, type:\n`), `${name}:\n${r.stdout}`);
    // What it says is what seed says, word for word.
    assert.strictEqual(run("seed", "decided", "--repo", root, "--sandbox", s.dir, "--name", name, "--from", "term_1").stderr, `refused: ${why}\n`);
  }
  // One that would stand first in the list is refused only where the seed puts a command into it.
  const first = prepare("actions");
  assert.strictEqual(first.status, 0, first.stderr);
  assert.ok(first.stdout.includes("\nnote: a run from the first message and `seed decided` can use this name, the other points of `seed` refuse it: actions would be the first command of the list: take a name after add\n\nIn a terminal of the sandbox, type:\n"), first.stdout);
  assert.ok(!prepare("bookmarks").stdout.includes("note:"), "a name that seed takes has a note");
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
  assert.strictEqual(r.stderr, "", "a checkout with no upstream is not warned about");
  assert.ok(CANDIDATES.length >= 20 && CANDIDATES.every((n) => /^[a-z]+s$/.test(n)) && new Set(CANDIDATES).size === CANDIDATES.length, "the candidates are plural nouns, each once");
});

test("name warns when the checkout is behind its upstream as last fetched, and fetches nothing", (t) => {
  const s = sandbox(t), remote = path.join(s.root, "remote.git");
  git(s.root, "init", "-q", "--bare", remote);
  git(s.dir, "remote", "add", "origin", remote);
  git(s.dir, "push", "-q", "-u", "origin", "main");
  assert.strictEqual(run("name", "--sandbox", s.dir).stderr, "", "a checkout at its upstream is not warned about");
  // Another session merged a command named as the first candidate: the remote-tracking branch has it, this checkout does not.
  write(path.join(s.dir, "src/commands", `${CANDIDATES[0]}.js`), "module.exports = () => {};\n");
  git(s.dir, "add", "-A");
  git(s.dir, "commit", "-q", "-m", "Add a command");
  git(s.dir, "push", "-q", "origin", "main");
  git(s.dir, "reset", "-q", "--hard", "HEAD~1");
  const before = git(s.dir, "rev-parse", "HEAD", "origin/main");
  const r = run("name", "--sandbox", s.dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, `${CANDIDATES[0]}\n`, "the name is the one the checkout shows free");
  assert.match(r.stderr, /^sandbox-run: .*run-1 is 1 commit\(s\) behind its upstream as last fetched, and this tool fetches nothing: .*Update the checkout and ask again\.\n$/);
  assert.strictEqual(git(s.dir, "rev-parse", "HEAD", "origin/main"), before, "the tool moved a ref");
  // A detached HEAD has no upstream: nothing to compare, and no failure.
  git(s.dir, "checkout", "-q", "--detach");
  const detached = run("name", "--sandbox", s.dir);
  assert.strictEqual(detached.status, 0);
  assert.strictEqual(detached.stderr, "");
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
  not("handled:1", "0 answer(s) marked as handled under answers/");
  holds("item:N1:active", "N1 is active");
  not("item:N1:walk", "N1 is active");
  holds("item:P30:merged", "P30 is merged"); // an item of any lane has a status
  not("item:N9:walk", "no item N9 in state.js");
  not("pr", "no pull request"); // the pull request of another owner's lane is not the hub's
  not("closed", "closed: false");
  not("file:report.md", "report.md is not there");

  write(path.join(hub, "answers", "a1.json"), JSON.stringify({ id: "a1", kind: "decision", ref: "Q1", option: "By date" }));
  write(path.join(hub, "answers", "a0.done.json"), JSON.stringify({ id: "a0", kind: "level", ref: "medium" }));
  write(path.join(hub, "answers", "a3.gone.json"), JSON.stringify({ id: "a3", kind: "note", ref: "merge:N1", text: "Not yet." })); // a note that says no, set aside
  write(path.join(hub, "answers", "a0.read"), "");
  write(path.join(hub, "answers", "a2"), "half written");
  write(path.join(hub, "report.md"), "Done.\n");
  const lanes = structuredClone(STATE.lanes);
  Object.assign(lanes[1].items[0], { status: "merged", pr: 41 });
  write(path.join(hub, "state.js"), stateText({ closed: true, lanes, decisions: [{ ...STATE.decisions[0], status: "answered" }] }));
  holds("decisions:0", "0 open decision(s)");
  holds("answers:3", "3 answer(s) under answers/");
  not("answers:4", "3 answer(s) under answers/");
  holds("handled:1", "1 answer(s) marked as handled under answers/"); // only the one the hub marked
  not("handled:2", "1 answer(s) marked as handled under answers/");
  holds("item:N1:merged", "N1 is merged");
  holds("pr", "pull request #41");
  holds("closed", `closed: true (${NOT_DONE})`);
  holds("file:report.md", "report.md exists");
  holds("file:answers/a1.json", path.join("answers", "a1.json") + " exists");

  // A state.js caught in the middle of a write holds nothing, and is run as data only.
  const marker = path.join(s.root, "ran");
  write(path.join(hub, "state.js"), `require("node:fs").writeFileSync(${JSON.stringify(marker)}, ""); window.HUB_STATE = { closed: true };`);
  not("closed", "no state.js that runs");
  not("item:N1:merged", "no state.js that runs");
  assert.ok(!fs.existsSync(marker), "state.js reached this process");

  // The statuses of an item are the ones the state template names, and the walkthrough's and the merge's are among them.
  const template = fs.readFileSync(path.join(root, "skills/hub/templates/state.js"), "utf8");
  const named = template.slice(template.indexOf("// status: todo"), template.indexOf("// phases:"));
  assert.deepStrictEqual([...named.matchAll(/(?:status: |\| )([a-z]+)/g)].map((m) => m[1]), STATUSES);
  for (const status of STATUSES) assert.notStrictEqual(wait(`item:N1:${status}`).status, 2, status);
  const unknown = wait("item:N1:done");
  assert.strictEqual(unknown.status, 2);
  assert.strictEqual(unknown.stderr, `refused: done is no status of an item: ${STATUSES.join(", ")}\n`);
  // No condition counts the open tickets: state.js alone does not say how many there are.
  for (const bad of ["todo:1", "item:N1", "item::walk", "item:N 1:walk", "handled", "handled:x"]) assert.strictEqual(wait(bad).status, 2, bad);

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
  assert.strictEqual(out, `ok: closed: closed: true (${NOT_DONE})\n`);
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
  write(path.join(hub, "walkthroughs", "N1-w1.js"), "// a round\n");
  write(path.join(hub, "spec.md"), "# Spec\n");
  write(path.join(hub, "specs", "N1.md"), "# N1\n");
  write(path.join(hub, "state.good.js"), stateText());
  write(path.join(hub, "state.good.1.js"), stateText());
  write(path.join(hub, "state.goodness.js"), "// no copy of the hub's\n");
  write(path.join(hub, "notes.md"), "Not the hub's record.\n");
  // The answers of a real run, as its page and its sync stored them (the fields, the three names of a file and the marks
  // beside it), with the ids, the hashes and the developer's words replaced. Written out of order: the frame sorts by `at`.
  const id = (n) => `${String(n).repeat(8)}-0000-4000-8000-${String(n).repeat(12)}`;
  const answer = (n, name, fields, ...marks) => {
    write(path.join(hub, "answers", `${id(n)}${name}`), JSON.stringify({ id: id(n), at: Date.UTC(2026, 11, 28, 15, n), action: "answer", ...fields, level: "low" }));
    for (const mark of marks) write(path.join(hub, "answers", `${id(n)}.${mark}`), "");
  };
  answer(6, ".gone.json", { kind: "merge", ref: "N1", shownHash: "74a29608", pr: 41, head: "0284b7126b6632114df0322aa6c546cfa7ed06ea", round: "N1-w2" }, "read", "woke");
  answer(5, ".gone.json", { kind: "note", ref: "merge:N1", text: "Private words: not yet, one more test first.", shownHash: "2c8ac2be" }, "read", "woke");
  answer(4, ".done.json", { kind: "walk", ref: "N1", round: "N1-w1", head: "bc8677f", diff: "d1cbee1ca3a27243bc0776a3a06318a1204d3333" }, "read", "woke");
  answer(3, ".done.json", { kind: "decision", ref: "PLAN", shownHash: "ca3db87d", option: "Start with this plan", plan: "c29bd734" }, "read", "woke");
  answer(2, ".gone.json", { kind: "decision", ref: "Q2", shownHash: "0e5f635d", option: "By name" }, "closed"); // its to-do closed before the hub read it
  answer(1, ".done.json", { kind: "decision", ref: "Q1", shownHash: "cd3dbee8", option: "By date", talk: "talks/Q1.md", text: "The developer's own words." }, "read", "woke");
  answer(7, ".json", { kind: "blocked", ref: "N1", shownHash: "9e5f635d", text: "Private words." }, "woke");
  answer(8, ".json", { kind: "note", ref: "walk:N1", option: "no", text: "Private words.", round: "N1-w2", diff: "d1cbee1c" }, "read");
  // The start page's answer holds one to each question, and names no to-do.
  write(path.join(hub, "answers", `${id("c")}.done.json`), JSON.stringify({ id: id("c"), at: Date.UTC(2026, 11, 28, 14, 0), kind: "start", asked: "0e5f", answers: [{ id: "level", option: "Low", by: "self", text: "", level: "low" }, { id: "days", option: "30", by: "recommended", text: "Private words." }, { id: "mail", option: "Later", by: "bulk", text: "" }, { id: "built", open: true, text: "Private words." }, null] }));
  write(path.join(hub, "answers", "a9.json"), JSON.stringify({ id: "a9", kind: "merge", ref: "N1" })); // one of no time, and of no pull request
  write(path.join(hub, "answers", "a4.json"), "{");
  write(path.join(hub, "answers", "noticed"), JSON.stringify(["", [id(1)]]));

  const r = run("evidence", "--repo", p.repo, "--hub", hub, "--commit", p.pushed.slice(0, 12), "--out", out);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, [
    "### Sandbox run", "",
    `Ran on: ${p.pushed}`, "",
    "The hub folder's copies against `skills/hub/templates/` of that commit, byte for byte:",
    "- `dashboard.html`: same",
    "- `sync.cjs`: differs", "",
    "Answers the page stored, in the order they were sent:",
    "- 2026-12-28T14:00:00Z start: `level` \"Low\" by self; `days` \"30\" by recommended with own words; `mail` \"Later\" by bulk; `built` open with own words; not readable, handled",
    "- 2026-12-28T15:01:00Z decision `Q1`: option \"By date\" with own words, talk named (`talks/Q1.md`), handled",
    "- 2026-12-28T15:02:00Z decision `Q2`: option \"By name\", no talk named, set aside by the sync, the hub had not read it",
    "- 2026-12-28T15:03:00Z decision `PLAN`: option \"Start with this plan\", no talk named, handled",
    "- 2026-12-28T15:04:00Z walk `N1`: approval of round `N1-w1` at head `bc8677f`, no talk named, handled",
    "- 2026-12-28T15:05:00Z note `merge:N1`: own words, no talk named, set aside by the sync, the hub read it",
    "- 2026-12-28T15:06:00Z merge `N1`: approval of pull request #41 at head `0284b7126b6632114df0322aa6c546cfa7ed06ea`, no talk named, set aside by the sync, the hub read it",
    "- 2026-12-28T15:07:00Z blocked `N1`: own words, no talk named, still open, the hub had not read it",
    "- 2026-12-28T15:08:00Z note `walk:N1`: option \"no\" with own words, no talk named, still open, the hub read it",
    "- `answers/a4.json`: not readable as JSON",
    "- no time merge `N1`: approval of pull request without a number at head none, no talk named, still open, the hub had not read it",
    "Set aside: the sync retired the answer (`<id>.gone.json`) because its to-do closed, a later answer replaced it, or it was taken back, before the hub marked it as handled. The file does not say whether the hub acted on it.", "",
    "Pull requests: #41 (N1, merged)",
    "Closed: `state.js` says `closed: true`", "",
  ].join("\n"));
  assert.ok(!/Private|developer's own/.test(r.stdout), "the developer's words stay out of the frame");
  assert.match(r.stderr, /a copy differs from the commit's/);
  assert.match(r.stderr, /^sandbox-run: copied state\.js, live\.js, spec\.md, specs, answers, talks, walkthroughs, report\.md, state\.good\.1\.js, state\.good\.js to /);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ["answers", "live.js", "report.md", "spec.md", "specs", "state.good.1.js", "state.good.js", "state.js", "talks", "walkthroughs"]);
  assert.strictEqual(fs.readFileSync(path.join(out, "talks", "Q1.md"), "utf8"), "A talk.\n");
  assert.strictEqual(fs.readFileSync(path.join(out, "walkthroughs", "N1-w1.js"), "utf8"), "// a round\n");
  assert.strictEqual(fs.readFileSync(path.join(out, "specs", "N1.md"), "utf8"), "# N1\n");
  assert.ok(fs.existsSync(path.join(out, "answers", `${id(5)}.gone.json`)) && fs.existsSync(path.join(out, "answers", `${id(5)}.read`)), "the answers are copied with their marks");
  assert.ok(KEPT.includes("walk-feedback") && KEPT.includes("sync.log") && KEPT.includes("reviews") && KEPT.includes("decisions"));
  // The names of an answer's file are the ones the sync gives it: a rename there must reach the tool.
  const sync = fs.readFileSync(path.join(root, "skills/hub/templates/sync.cjs"), "utf8");
  for (const needle of ['retire(id, "done")', 'retire(id, "gone")', 'mark(a.id, "read")', '(<id>.gone.json)'])
    assert.ok(sync.includes(needle), `sync.cjs no longer holds: ${needle}`);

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

test("prepare prints a cleanup for a sandbox that is a linked worktree, and clean follows it before and after the workspace goes", (t) => {
  // An Orca workspace: a linked worktree of the sandbox's main clone, on a branch of its own, beside the hub folders.
  const p = plugin(t), s = sandbox(t), frozen = path.join(p.dir, "frozen"), workspace = path.join(s.root, "bookmarks-run");
  git(s.dir, "worktree", "add", "-q", "-b", "devmarpple/bookmarks-run", workspace);
  git(s.dir, "branch", "devmarpple/other-session");
  const r = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", workspace, "--name", "bookmarks", "--dir", frozen);
  assert.strictEqual(r.status, 0, r.stderr);
  const hub = path.join(s.root, "_hub", "bookmarks");
  const cleanup = `  node '${script}' clean --sandbox '${s.dir}' --hub '${hub}' --frozen '${frozen}' --repo '${p.repo}'`;
  for (const line of [`  cd '${workspace}'`, cleanup, `${cleanup} --branch 'devmarpple/bookmarks-run'`,
    `${workspace} is a linked worktree of ${s.dir}, so the cleanup names that clone: it works before and after the workspace is removed.`,
    "The second line also deletes the workspace's branch devmarpple/bookmarks-run: it is refused, and removes nothing, while a worktree still holds that branch."])
    assert.ok(r.stdout.split("\n").includes(line), `prepare does not print: ${line}\n${r.stdout}`);
  assert.ok(fs.existsSync(path.join(workspace, ".claude/settings.local.json")), "the settings are the workspace's, where the session starts");
  hubFolder(s.root, "bookmarks", { closed: true });

  const clean = (from, ...more) => run("clean", "--repo", p.repo, "--sandbox", from, "--hub", hub, "--frozen", frozen, ...more);
  const everything = () => [hub, frozen, workspace].every((d) => fs.existsSync(d)) && git(s.dir, "branch", "--format=%(refname:short)") === "devmarpple/bookmarks-run\ndevmarpple/other-session\nmain";
  const refused = (c, why) => { assert.strictEqual(c.status, 2, c.stdout); assert.match(c.stderr, why); assert.ok(everything(), "a refusal removed something"); };
  // While the workspace stands, its branch is refused from either side, and nothing else goes with it.
  refused(clean(workspace, "--branch", "devmarpple/bookmarks-run", "--yes"), /^refused: devmarpple\/bookmarks-run is the sandbox's current branch: remove this workspace first, then name the sandbox's main clone, --sandbox '.*run-1'\n$/);
  refused(clean(s.dir, "--branch", "devmarpple/bookmarks-run", "--yes"), /^refused: devmarpple\/bookmarks-run is checked out in the sandbox's worktree .*bookmarks-run: remove that worktree first\n$/);
  refused(clean(s.dir, "--branch", "devmarpple/bookmarks-run", "--yes", "--force-branch"), /is checked out in the sandbox's worktree/);
  refused(clean(s.dir, "--branch", "main", "--yes"), /^refused: main is the sandbox's current branch\n$/);
  // The first line prepare printed lists the workspace and its branch, and touches neither.
  const dry = clean(s.dir);
  assert.strictEqual(dry.status, 0, dry.stderr);
  assert.strictEqual(dry.stdout, [
    `would remove: the hub folder ${hub}`,
    `would remove: the frozen copy ${frozen} (git worktree remove --force)`,
    `left in the sandbox: worktree ${workspace}`,
    "left in the sandbox: branch devmarpple/bookmarks-run",
    "left in the sandbox: branch devmarpple/other-session",
    "Nothing was removed: pass --yes to remove it.", "",
  ].join("\n"));

  // Orca removes the workspace: its folder is gone, and the line that named it could not run any more.
  git(s.dir, "worktree", "remove", "--force", workspace);
  const gone = clean(workspace, "--yes");
  assert.strictEqual(gone.status, 2);
  assert.match(gone.stderr, /^refused: .*bookmarks-run is no folder: name a checkout or worktree of the sandbox repo; for a workspace that is removed, name the sandbox's main clone\n$/);
  assert.ok(fs.existsSync(hub) && fs.existsSync(frozen));
  const yes = clean(s.dir, "--branch", "devmarpple/bookmarks-run", "--yes");
  assert.strictEqual(yes.status, 0, yes.stdout + yes.stderr);
  assert.strictEqual(yes.stdout, [
    `removed: the hub folder ${hub}`,
    `removed: the frozen copy ${frozen} (git worktree remove --force)`,
    "removed: the sandbox's local branch devmarpple/bookmarks-run",
    "left in the sandbox: branch devmarpple/other-session", "",
  ].join("\n"));
  assert.ok(!fs.existsSync(hub) && !fs.existsSync(frozen) && fs.existsSync(s.dir));
  assert.strictEqual(git(s.dir, "branch", "--format=%(refname:short)"), "devmarpple/other-session\nmain");

  // A sandbox that is its own main clone, or a workspace on no branch, gets the one line, with no branch to delete.
  git(s.dir, "worktree", "add", "-q", "--detach", workspace);
  const detached = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", workspace, "--name", "labels", "--dir", path.join(p.dir, "frozen-2"));
  assert.strictEqual(detached.status, 0, detached.stderr);
  assert.ok(detached.stdout.includes(`clean --sandbox '${s.dir}' --hub '${path.join(s.root, "_hub", "labels")}'`) && !detached.stdout.includes("--branch"), detached.stdout);
  const plain = run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", s.dir, "--name", "drafts", "--dir", path.join(p.dir, "frozen-3"));
  assert.strictEqual(plain.status, 0, plain.stderr);
  assert.ok(plain.stdout.includes(`clean --sandbox '${s.dir}' --hub '${path.join(s.root, "_hub", "drafts")}' --frozen '${path.join(p.dir, "frozen-3")}' --repo '${p.repo}'\nThe cleanup runs from any folder`), plain.stdout);
});

test("the evidence and the cleanup that prepare prints run as printed, from any folder, and it says from where when it runs in the frozen copy itself", (t) => {
  // A clone that holds the tool, as Vera's own does: so the frozen copy holds it too, and a session stands in that copy.
  const p = plugin(t), s = sandbox(t), other = path.join(p.dir, "frozen-2"), env = { ...process.env, TMPDIR: temp(t, "tmp") };
  for (const file of ["tools/sandbox-run.cjs", "skills/hub/scripts/statefile.cjs"]) write(path.join(p.repo, file), fs.readFileSync(path.join(root, file), "utf8"));
  git(p.repo, "add", "-A"); git(p.repo, "commit", "-q", "-m", "Add the tool"); git(p.repo, "push", "-q", "origin", "main");
  const sha = git(p.repo, "rev-parse", "HEAD"), hub = hubFolder(s.root, "bookmarks", { closed: true });
  fs.renameSync(hub, `${hub}-later`);
  const prepare = (from, ...more) => spawnSync(process.execPath, [path.join(from, "tools/sandbox-run.cjs"), "prepare", "--commit", sha, "--sandbox", s.dir, "--name", "bookmarks", ...more], { encoding: "utf8", env });
  const own = prepare(p.repo), frozen = (/^frozen copy: (.+)$/m.exec(own.stdout) || [])[1];
  const given = prepare(root, "--dir", other, "--repo", p.repo), inside = prepare(frozen), linked = prepare(root, "--dir", path.join(p.dir, "frozen-3"), "--repo", frozen);
  for (const r of [own, given, inside, linked]) assert.strictEqual(r.status, 0, r.stderr);
  fs.renameSync(`${hub}-later`, hub);
  for (const [r, dir, cwds] of [[own, frozen, [frozen, s.dir, p.repo]], [given, other, [root, s.dir]], [inside, frozen, [p.repo]]]) for (const cwd of cwds) {
    const c = type(printed(r.stdout, "clean"), cwd);
    assert.strictEqual(c.status, 0, c.stderr);
    assert.ok(c.stdout.startsWith(`would remove: the hub folder ${hub}\nwould remove: the frozen copy ${dir} (git worktree remove --force)\n`), c.stdout);
    const e = type(`${printed(r.stdout, "evidence")} --out '${path.join(temp(t, "out"), "copy")}'`, cwd);
    assert.strictEqual(e.status, 0, e.stderr);
  }
  // The tool of a separate clone follows the lines too: each names the clone of the copy, by the main worktree, which stays.
  const separate = path.join(p.dir, "separate"); git(p.dir, "clone", "-q", "-b", "main", path.join(p.dir, "remote.git"), separate);
  for (const r of [own, given, inside, linked]) for (const command of ["clean", "evidence"]) assert.ok(printed(r.stdout, command).endsWith(` --repo '${p.repo}'`), printed(r.stdout, command));
  for (const line of [printed(inside.stdout, "clean"), printed(own.stdout, "clean").replace(path.join(p.repo, "tools"), path.join(separate, "tools"))]) {
    const c = type(line, separate);
    assert.strictEqual(c.status, 0, c.stderr);
    assert.ok(c.stdout.includes(`would remove: the frozen copy ${frozen} `), c.stdout);
  }
  // The refusal stands: the copy never removes itself, and what prepare prints says so, and where the line has to run.
  const self = spawnSync(process.execPath, [path.join(frozen, "tools/sandbox-run.cjs"), "clean", "--sandbox", s.dir, "--hub", hub, "--frozen", frozen, "--yes"], { encoding: "utf8" });
  assert.strictEqual(self.stderr, `refused: ${frozen} is the worktree this tool runs from\n`);
  assert.ok(fs.existsSync(hub) && fs.existsSync(frozen));
  const never = "never with the frozen copy's own tool, which refuses to remove the copy it runs from.";
  assert.ok(own.stdout.includes(`\nThe cleanup runs from any folder, with the tool of ${p.repo}. ${GONE}, ${never}\n`), own.stdout);
  assert.ok(inside.stdout.includes(`\nRun the cleanup at the root of another checkout of this repository, of this clone or of a separate one, ${never}\n`), inside.stdout);
  const yes = type(`${printed(own.stdout, "clean")} --yes`, frozen);
  assert.strictEqual(yes.status, 0, yes.stdout + yes.stderr);
  assert.ok(!fs.existsSync(hub) && !fs.existsSync(frozen) && fs.existsSync(other) && fs.existsSync(s.dir));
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
    ["name", "--sandbox", "x", "--yes"], ["wait", "--hub", "x", "--for", "pr", "extra"], ["seed"], ["seed", "decided"], ["seed", "--sandbox", "x", "--name", "tulips"],
    ["seed", "decided", "--sandbox", "x"], ["clean", "--sandbox", "x"], ["clean", "--sandbox", "x", "--seed", "tulips", "--frozen", "y"]]) {
    const r = run(...args);
    assert.strictEqual(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^usage: node tools\/sandbox-run\.cjs <subcommand> \[options\]\n {2}prepare /);
    assert.strictEqual(r.stdout, "");
  }
  const usage = run().stderr;
  for (const needle of ["answers:<n>         at least <n> answers under answers/: handled, set aside or still open, a note that says no included",
    "handled:<n>         at least <n> answers the hub marked as handled (<id>.done.json)", `item:<id>:<status>  the item's status in state.js: ${STATUSES.join(", ")}`,
    "closed              state.js says closed: true; the hub's last question (which follow-ups to file) comes after it"])
    assert.ok(usage.includes(needle), `the usage does not say: ${needle}`);
  // The answers are given on the page: the tool holds no request to the sync and starts no program but git.
  // `seed` and the cleanup of one are the exception, in one part of the file: they run Orca, gh and the hub's scripts.
  const whole = fs.readFileSync(script, "utf8"), from = whole.indexOf("// ---- seed:"), to = whole.indexOf("const COMMANDS = {");
  assert.ok(from > 0 && to > from);
  const text = whole.slice(0, from) + whole.slice(to), seeding = whole.slice(from, to);
  assert.ok(!/node:https?|fetch\(|\/answer|sync\.port|--answered/.test(whole), "the tool reaches for the hub's sync");
  assert.deepStrictEqual([...whole.matchAll(/execFileSync\("([^"]+)"/g)].map((m) => m[1]).filter((c) => c !== "git"), []);
  assert.ok(!/\bspawn|[^.]exec\(|execSync/.test(whole));
  assert.deepStrictEqual([...new Set([...seeding.matchAll(/\btool\(("[a-z]+"|process\.execPath)/g)].map((m) => m[1]))].sort(), ['"gh"', '"orca"', "process.execPath"]);
  // Nor does the rest reach the network or Orca: it fetches nothing, and says in one comment what it leaves out for that.
  assert.ok(!/"(fetch|pull|push|ls-remote|clone)"/.test(text), "the tool runs a git command that reaches a remote");
  assert.ok(!/orca [a-z]|"orca"/.test(text.slice(text.indexOf("const fs = require"))), "the tool runs Orca");
  assert.ok(text.includes("// Left out on purpose: commands for Orca (a workspace, a terminal, a tab) and a snapshot of a pull request's body."));
});

test("the guides name the tool, and say that the answers stay on the page", () => {
  const agents = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
  assert.ok(agents.includes("`sandbox-run.cjs` does the mechanical steps of a sandbox run"));
  const guide = fs.readFileSync(path.join(root, "tests", "AGENTS.md"), "utf8");
  const section = guide.slice(guide.indexOf("### Trying a change in a real hub"));
  for (const needle of ["`node tools/sandbox-run.cjs`", "It answers nothing and approves nothing: the answers are still given on the dashboard page",
    // When a run from a prepared point is enough, and when it is not.
    "`node tools/sandbox-run.cjs seed <point> --sandbox <workspace> --name <command> --from <terminal>`",
    "A seeded run is enough when the change takes effect after the point and touches none of these: how a hub starts or resumes",
    "The exception is a change to the resume: let the hub work in the seeded folder, end its session and resume it once more, and that second resume is what the run shows.",
    "and anything a hub does before the point: at `merge-waiting` that is also the worker's first round, its review, the developer's first approvals and what a hub checks before it opens a pull request",
    "a release always runs from the first message", "Say in the part that the run was seeded", "It refuses a name without a record."])
    assert.ok(section.includes(needle), `tests/AGENTS.md, "Trying a change in a real hub", does not say: ${needle}`);
});

test("the guide has a run before a merge start at the prepared point nearest to the change, and names the start for each moment", () => {
  const guide = fs.readFileSync(path.join(root, "tests", "AGENTS.md"), "utf8");
  const section = guide.slice(guide.indexOf("### Trying a change in a real hub"), guide.indexOf("#### The lines of the part"));
  for (const needle of ["A run before a merge starts at the prepared point nearest to what the change touches", "from the first message only when the change is on the way there"])
    assert.ok(section.includes(needle), `tests/AGENTS.md does not say: ${needle}`);
  // Every row names a point that exists, or says that the run starts at the first message; and every point has a row.
  const rows = section.slice(section.indexOf("| The moment the change takes effect |")).split("\n\n")[0].split("\n").slice(2).map((l) => l.split("|").map((c) => c.trim()));
  assert.ok(rows.length >= 10, `the guide's list of moments has ${rows.length} rows`);
  const named = rows.map(([, moment, start]) => {
    const points = [...start.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]);
    assert.ok(points.length || /^The first message\b/.test(start), `no point for: ${moment}`);
    for (const p of points) assert.ok(POINTS.includes(p), `${moment}: ${p} is no point`);
    return points;
  });
  assert.deepStrictEqual([...new Set(named.flat())].sort(), POINTS);
});

// ---- seed

const fixtureWalk = (fixture) => JSON.parse(fs.readFileSync(path.join(fixture.dir, "hub", "walkthroughs", `${fixture.captured.item}-w1.js`), "utf8").replace(/^window\.HUB_WALK = /, "").replace(/;\s*$/, ""));
// The values a seed would have found, for a fixture re-targeted without Orca, gh or a remote.
function values(point, hub) {
  return { name: "tulips", title: "Tulips", upper: "TULIPS", singular: "tulip", hub, hubWorktree: "/w/seed-tulips", oldName: "seed-tulips", oldNameMode: "fixed", owner: "someone", base: "a".repeat(40), date: "2027-01-02",
    runId: "run_0123456789ab", at: Date.parse("2027-01-02T03:04:05Z"), before: "tildes",
    ...(point === "decided" ? {} : { head: "b".repeat(40), diff: "c".repeat(40), dispatch: "ctx_0123456789ab", workerPath: "/w/feat-notes-tulips", tests: "1701" }),
    ...(point === "merge-waiting" ? { pr: 999, prUrl: "https://github.com/acme/sandbox/pull/999", lastMsgId: "msg_0123456789ab" } : {}),
    ...(point === "walk-waiting" ? { askId: "msg_0123456789ab", lastMsgId: "msg_0123456789ab" } : {}) };
}

test("seed refuses before it makes anything: a point or a name it does not know, no terminal for the Run, a name with a hub folder, a sandbox with no remote", (t) => {
  const { repo } = plugin(t), box = sandbox(t);
  const seed = (...args) => run("seed", ...args, "--repo", root);
  const base = ["--sandbox", box.dir, "--name", "tulips", "--from", "term_1"];
  assert.deepStrictEqual(POINTS, ["decided", "merge-waiting", "review-waiting", "walk-waiting"]);
  for (const [args, why] of [
    [["later", ...base], /^refused: later is no point: decided, merge-waiting, review-waiting, walk-waiting\n$/],
    [["decided", "--sandbox", box.dir, "--name", "Tulips-1", "--from", "term_1"], /^refused: Tulips-1 is no command name/],
    [["decided", "--sandbox", box.dir, "--name", "tulips"], /^refused: name the terminal the Run is made as, --from <terminal handle>/],
    [["decided", "--sandbox", path.join(box.root, "none"), "--name", "tulips", "--from", "term_1"], /^refused: .*is no folder/],
    [["merge-waiting", ...base], /^refused: git fetch origin failed in /],
  ]) {
    const r = seed(...args);
    assert.strictEqual(r.status, 2, args.join(" "));
    assert.match(r.stderr, why);
    assert.strictEqual(r.stdout, "");
  }
  // A copy with no plugin in it is not the copy under test.
  assert.match(run("seed", "decided", ...base, "--repo", repo).stderr, /^refused: .* holds no skills\/hub\/scripts: name the copy under test with --repo\n$/);
  // A name that a hub folder of either channel has, or an earlier seed's record.
  for (const taken of [path.join(box.root, "_hub", "tulips", "state.js"), path.join(box.root, "_hub-canary", "tulips", "state.js"), path.join(box.root, "_hub-seeds", "tulips.json")]) {
    write(taken, "{}\n");
    const r = seed("decided", ...base);
    assert.strictEqual(r.status, 2);
    assert.match(r.stderr, /^refused: .* exists already: take another name, or clean the earlier seed up first\n$/);
    fs.rmSync(path.join(box.root, path.relative(box.root, taken).split(path.sep)[0]), { recursive: true });
  }
  assert.deepStrictEqual(fs.readdirSync(box.root), ["run-1"]);
});

test("a fixture re-targets into a hub folder that the hub's statecheck.cjs passes, with none of the captured run's values left", (t) => {
  for (const point of POINTS) {
    const fixture = fixtureOf(point), cap = fixture.captured, hub = path.join(temp(t, point), "_hub", "tulips"), now = values(point, hub);
    const state = buildHub(fixture, hub, root, now, pairsOf(cap, now));
    // The templates are the copy's own, byte for byte, and state.js opens with the template's comment.
    const templates = path.join(root, "skills", "hub", "templates");
    for (const f of fs.readdirSync(templates).filter((f) => f !== "state.js")) assert.ok(fs.readFileSync(path.join(hub, f)).equals(fs.readFileSync(path.join(templates, f))), f);
    const head = fs.readFileSync(path.join(templates, "state.js"), "utf8").split("window.HUB_STATE")[0];
    assert.ok(fs.readFileSync(path.join(hub, "state.js"), "utf8").startsWith(`${head}window.HUB_STATE = {`));
    const checked = spawnSync(process.execPath, [path.join(root, "skills", "hub", "scripts", "statecheck.cjs"), hub, "--resume"], { encoding: "utf8" });
    assert.match(checked.stdout, /^ok: 1 item in 1 lane/, checked.stdout + checked.stderr);
    assert.ok(!/^(problem|warn):/m.test(checked.stdout), checked.stdout);
    assert.ok(fs.existsSync(path.join(hub, "state.good.js")));
    // No value of the captured run is left in what the hub reads.
    const own = ["state.js", "spec.md", "protocol.md", ...["specs", "reviews", "answers"].filter((d) => fs.existsSync(path.join(hub, d))).flatMap((d) => fs.readdirSync(path.join(hub, d)).map((f) => path.join(d, f)))];
    const left = [cap.name, cap.hub, cap.hubWorktree, cap.runId, cap.owner, "/home/dev", cap.head?.slice(0, 7), cap.base?.slice(0, 7), cap.diff, cap.dispatch, cap.lastMsgId, cap.askId, cap.before, cap.pr && `#${cap.pr}`, cap.workerPath, cap.branch, cap.title, cap.upper, cap.singular].filter(Boolean);
    for (const f of own) for (const value of left) assert.ok(!fs.readFileSync(path.join(hub, f), "utf8").includes(value), `${point}: ${f} still holds ${value}`);
    assert.deepStrictEqual([state.runId, state.hubWorktree, state.hubWorktreeOldName, state.baseSha, state.updatedAt.length, state.closed], [now.runId, now.hubWorktree, "seed-tulips", "aaaaaaa", 16, false]);
    assert.strictEqual(fs.readFileSync(path.join(hub, "protocol.md"), "utf8").includes(hub), true);
    // The log's newest line is the seed's own minute, on this machine's clock, and the lines before it keep their distance.
    const clock = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    assert.ok(state.log[0].startsWith(`${clock(new Date(now.at))} · `) && state.log.at(-1).startsWith(`${clock(new Date(now.at - { decided: 2, "review-waiting": 5, "walk-waiting": 9, "merge-waiting": 12 }[point] * 6e4))} · `), state.log.join("\n"));
    assert.strictEqual(state.updatedAt.slice(11), clock(new Date(now.at)));
    // The answers the hub handled are older than the state, in the order they were given.
    const inChat = !fs.existsSync(path.join(fixture.dir, "hub", "answers"));
    const answers = inChat ? [] : fs.readdirSync(path.join(hub, "answers")).filter((f) => f.endsWith(".done.json")).map((f) => JSON.parse(fs.readFileSync(path.join(hub, "answers", f), "utf8")));
    assert.ok(inChat !== answers.length > 0 && answers.every((a) => a.at < now.at && now.at - a.at < 36e5 && fs.existsSync(path.join(hub, "answers", `${a.id}.read`))));
    // From these two a trial reaches the walkthrough's to-do on the page, so nothing in them keeps an approval to the chat.
    if (["review-waiting", "walk-waiting"].includes(point)) for (const f of ["spec.md", "state.js"])
      assert.strictEqual(fs.readFileSync(path.join(hub, f), "utf8").match(/every approval (?:is given )?(.*?)[,.]/i)?.[1], "on the dashboard page or in the chat", `${point}: ${f}`);
    const item = state.lanes[0].items[0];
    if (point === "decided") {
      assert.deepStrictEqual([item.status, state.workers.length, state.decisions.some((d) => d.id === "PLAN"), state.decisions.filter((d) => d.status === "open").length], ["todo", 0, false, 0]);
      assert.deepStrictEqual(state.decisions.filter((d) => d.options).map((d) => [d.id, d.status, d.items]), [["Q1", "answered", ["N1"]]]);
      assert.deepStrictEqual(fs.readdirSync(path.join(hub, "specs")), []);
      continue;
    }
    // What a hub that resumes looks for before the pull request: a live worker on an unpushed commit, and either its ask
    // still to read, with nothing reviewed, or the reviewed round that waits, the ask to answer, and the saved verdict.
    if (point !== "merge-waiting") {
      const spec = fs.readFileSync(path.join(hub, "specs", "N1.md"), "utf8"), reviewed = point === "walk-waiting";
      assert.ok(spec.startsWith("# Task: ") && spec.endsWith(fs.readFileSync(path.join(hub, "protocol.md"), "utf8")));
      assert.deepStrictEqual([item.branch, item.pr, item.prUrl, item.walkApproved, item.walkDiff, item.reply, item.hold], ["feat/notes-tulips", ...Array(6).fill(undefined)]);
      assert.deepStrictEqual(state.workers.map((w) => [w.item, w.dispatch, w.path, w.worktree, w.tone === "done"]), [["N1", now.dispatch, now.workerPath, "feat-notes-tulips", false]]);
      assert.deepStrictEqual([item.status, item.askId, state.lastMsgId, item.walkthrough, item.reviewHead, item.reviewedDiff, item.reviewRound],
        reviewed ? ["walk", now.askId, now.lastMsgId, "N1-w1", now.head, now.diff, 1] : ["active", undefined, "", undefined, undefined, undefined, undefined]);
      const verdicts = fs.readdirSync(path.join(hub, "reviews")), walk = fixtureWalk(fixture);
      assert.deepStrictEqual([verdicts, verdicts.map((f) => fs.readFileSync(path.join(hub, "reviews", f), "utf8").split("\n")[0].trim())], reviewed ? [["N1-r1.md"], ["VERDICT: PASS"]] : [[], []]);
      assert.deepStrictEqual([walk.item, walk.round, walk.head, walk.branch, (walk.review || []).map((r) => [r.round, r.verdict, r.head])], ["N1", 1, cap.head.slice(0, 7), cap.branch, reviewed ? [[1, "PASS", cap.head]] : []]);
      assert.deepStrictEqual(state.decisions.filter((d) => d.options).map((d) => [d.id, d.status]), [["PLAN", "answered"]]);
      continue;
    }
    assert.deepStrictEqual([item.status, item.phases, item.pr, item.head, item.reviewHead, item.reviewedDiff, item.walkDiff, item.walkApproved, item.mergeAsked, item.branch],
      ["ready", 7, 999, "bbbbbbb", now.head, now.diff, now.diff, "N1-w1", "bbbbbbb", "feat/notes-tulips"]);
    assert.deepStrictEqual(state.workers.map((w) => [w.tone, w.dispatch, w.path, w.worktree]), [["support", now.dispatch, now.workerPath, "feat-notes-tulips"]]);
    assert.strictEqual(state.lastMsgId, now.lastMsgId);
    const walked = answers.find((a) => a.kind === "walk");
    assert.deepStrictEqual([walked.round, walked.head, walked.diff], ["N1-w1", "bbbbbbb", now.diff]);
    // A task spec is its task part and the protocol, as the hub writes one.
    const spec = fs.readFileSync(path.join(hub, "specs", "N1.md"), "utf8"), protocol = fs.readFileSync(path.join(hub, "protocol.md"), "utf8");
    assert.ok(spec.endsWith(protocol) && spec.startsWith("# Task: ") && spec.includes("after `tildes`"));
    assert.strictEqual(fs.readFileSync(path.join(hub, "reviews", "N1-r1.md"), "utf8").trim(), "VERDICT: PASS");
    // The count of the whole suite is the one the seed ran, where the captured worker's stood.
    assert.strictEqual(item.done, "The command notes tulips prints the number of RM in the notes that are not archived, and all 1701 tests pass.");
    assert.ok(!fs.readFileSync(path.join(hub, "state.js"), "utf8").includes(cap.tests));
    // The walkthrough is the seed's to write, once the commit is there: the folder holds none before.
    assert.deepStrictEqual(fs.readdirSync(path.join(hub, "walkthroughs")), []);
  }
});

test("the registered line goes where the alphabet puts it, and a walkthrough's lines follow the file", () => {
  const line = (n) => `  ${n}: require("../src/commands/${n}"),`;
  const list = ["const commands = {", line("add"), line("riels"), '  "title-x": require("../src/commands/title-x"),', line("tugriks"), "};"];
  assert.deepStrictEqual(placeOf(list, line("ringgits"), "ringgits", "sums"), { at: 3, before: "riels" });
  assert.deepStrictEqual(placeOf(list, line("ringgits"), "ringgits", "zebras"), { at: 5, before: "tugriks" });
  assert.throws(() => placeOf(list, line("ringgits"), "ringgits", "aaa"), /would be the first command of the list/);
  assert.throws(() => placeOf(list, line("ringgits"), "ringgits", "riels"), /already registers a command riels/);
  assert.throws(() => placeOf(["nothing"], line("ringgits"), "ringgits", "tulips"), /capture a new fixture/);
  // Code under the new name keeps the width of a column the old name stood in, as a line of the sandbox's help does.
  assert.strictEqual(renamed('/^  ringgits   Print/ and "ringgits" and ringgits  x', "ringgits", "tulips"), '/^  tulips     Print/ and "tulips" and tulips    x');
  assert.strictEqual(renamed("ringgits   Print", "ringgits", "umbrellas"), "umbrellas  Print");
  assert.strictEqual(renamed("/^  ringgits {3}Print/", "ringgits", "tulips"), "/^  tulips {5}Print/");
  assert.strictEqual(retarget("ringgits at 748f2b3 of 748f2b321d", [["748f2b321d", "FULL"], ["748f2b3", "SHORT"], ["ringgits", "tulips"]]), "tulips at SHORT of FULL");
  assert.deepStrictEqual(pairsOf({ name: "ab", head: "1234567890", pr: 7, at: 5 }, { name: "xy", head: "abcdefghij", pr: 8 }), [["1234567890", "abcdefghij"], ["1234567", "abcdefg"], ["pull/7", "pull/8"], ["ab", "xy"], ["#7", "#8"]]);
  assert.deepStrictEqual(pairsOf({ tests: "1596" }, { tests: "1701" }), [["1596 tests", "1701 tests"], ["1596 pass", "1701 pass"]]);
  // The captured file: the registration on line 3 between its neighbours, and a function further down. The new one has
  // two more commands above, and the registration elsewhere.
  const was = { "bin/x.js": ["{", line("riels"), line("tulips"), line("riyals"), "}", "function go() {", "  return 1;", "}"], "src/tulips.js": ["a", "b", "c"] };
  const is = { "bin/x.js": ["{", line("riels"), line("riyals"), line("rupees"), line("tildes"), line("tulips"), line("twowords"), "}", "function go() {", "  return 1;", "}"], "src/tulips.js": ["a", "b", "c"] };
  const walk = { flow: [{ file: "bin/x.js", line: 6 }, { file: "src/tulips.js", line: 2 }], edges: [{ steps: [{ file: "bin/x.js", line: 7 }] }], tests: [{ file: "src/tulips.js", line: 3 }],
    guide: [{ parts: [{ file: "bin/x.js", from: 2, to: 4, notes: [{ line: 3 }] }, { file: "bin/x.js", from: 6, to: 8, notes: [{ line: 7 }] }] }] };
  reanchor(walk, (f) => was[f], (f) => is[f], { file: "bin/x.js", was: 3, is: 6 });
  assert.deepStrictEqual(walk, { flow: [{ file: "bin/x.js", line: 9 }, { file: "src/tulips.js", line: 2 }], edges: [{ steps: [{ file: "bin/x.js", line: 10 }] }], tests: [{ file: "src/tulips.js", line: 3 }],
    guide: [{ parts: [{ file: "bin/x.js", from: 5, to: 7, notes: [{ line: 6 }] }, { file: "bin/x.js", from: 9, to: 11, notes: [{ line: 10 }] }] }] });
  assert.throws(() => reanchor({ flow: [{ file: "bin/x.js", line: 6 }] }, (f) => was[f], () => ["other"], null), /bin\/x\.js:6 of the fixture's walkthrough is no longer in the sandbox/);
});

// What a fixture's text may not hold: anything of the machine or the sessions of the run it was recorded from. `known`
// is what the seed re-targets (the values of fixture.json) and the ids of the fixture's own answers; an id beside those
// would reach the hub that resumes as the id of somebody's live session, message or worker.
// A bare user name looks like any other word. The machine a seed was recorded on knows its own user, unless that is an ordinary word;
// every other machine, CI included, has the words of the seeds that somebody read (fixtures/seed-words.txt), and asks for each new one.
const ME = os.userInfo().username, WORDS = path.join(__dirname, "fixtures", "seed-words.txt");
const wordsOf = (text) => (text.replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|(?<![a-z\d])(?=[a-f]*\d)[0-9a-f]{7,}(?![a-z\d])/g, " ").match(/\p{L}{2,}/gu) || []).map((w) => w.toLowerCase());
const unread = (text, read = new Set(wordsOf(fs.readFileSync(WORDS, "utf8")))) => [...new Set(wordsOf(text))].filter((w) => !read.has(w));
function leaks(text, known = [], me = ["runner", "root", "dev"].includes(ME) ? "" : ME) {
  const found = (what, re, but = () => false) => (text.match(re) || []).filter((m) => !but(m)).map((m) => `${what}: ${m}`);
  return [...found("a local path", /(?<![\w.>])\/(?:Users|private|var|tmp|Volumes|opt|root)\/[^\s"'`]*|\/home\/(?!dev\/)[^\s"'`]*|(?<![\w/])~\/[^\s"'`]*|\b[A-Z]:\\[^\s"'`]*/g),
    ...(me ? found("a user name", new RegExp(`(?<![\\w-])${me.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`, "g")) : []),
    ...found("a terminal handle", /\bterm_[\w-]+/g),
    ...found("an id of a session, a message or a worker", /\b(?:run|ctx|msg|task|disp|sess(?:ion)?)_[0-9a-f]{8,}\b|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g, (m) => known.includes(m)),
    ...found("a token", /\b(?:gh[a-z]_|github_pat_|sk-|xox[a-z]-)[\w-]{10,}/g),
    ...found("a mail address", /[\w.+-]+@[\w-]+\.[a-z]{2,}/gi)];
}

test("a fixture that keeps a path, a user name, a session id or a terminal handle of the recorded run is caught", () => {
  const answer = "0c7d3c52-5b0e-4a51-9d0e-6f1f2a3b4c5d";
  for (const [text, what] of [["cd /Users/somebody/orca", "a local path"], ["see /private/tmp/x", "a local path"], ["/home/somebody/x", "a local path"], ["~/.claude/projects", "a local path"],
    ["from term_0a1b2c3d-1111", "a terminal handle"], [`"hubSession": "${answer}"`, "an id of"], ["reply --id msg_0123456789ab", "an id of"], ["ctx_0123456789ab", "an id of"],
    [`gh${"p"}_0123456789abcdef`, "a token"], [`somebody${"@"}example.com`, "a mail address"], ["by jdoe42.", "a user name"]])
    assert.ok(leaks(text, [], "jdoe42")[0]?.startsWith(what), `${text}: ${leaks(text, [], "jdoe42")}`);
  // On a machine whose user is another one the name is a word nobody read.
  assert.deepStrictEqual([leaks("Recorded by jdoe42.", [], "").length, unread("Recorded by jdoe42.")], [0, ["jdoe"]]);
  // What the seed re-targets, the neutral home, a path of the repo and a placeholder are none.
  assert.deepStrictEqual(leaks(`/home/dev/orca/x run_0123456789ab ${answer} src/tmp/a.js <path>/tmp/x`, ["run_0123456789ab", answer]), []);
});

test("the fixtures are in English, name no machine, and say which run each was captured from", () => {
  const seeds = path.join(root, "tools", "sandbox-seeds");
  assert.deepStrictEqual(fs.readdirSync(seeds).sort(), POINTS);
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const point of POINTS) {
    const own = files(path.join(seeds, point)), answers = own.map((f) => path.basename(f)).filter((f) => f.endsWith(".done.json")).map((f) => f.slice(0, -10));
    for (const file of own) {
      const text = fs.readFileSync(file, "utf8"), name = path.relative(root, file);
      assert.ok(!/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(text), `${name} holds Hangul`);
      assert.deepStrictEqual(leaks(text, [...Object.values(fixtureOf(point).captured), ...answers]), [], name);
      assert.deepStrictEqual(unread(text), [], `${name} holds words that tests/fixtures/seed-words.txt does not: read each where it stands, and add it there when it names nobody`);
    }
  }
  for (const point of POINTS) assert.match(fixtureOf(point).from, /^The hub folder of (a|the) run/);
  assert.throws(() => fixtureOf("later"), /later has no fixture under/);
});

test("clean --seed removes what the seed's record names, and refuses a hub folder, a branch or a pull request no record names", (t) => {
  const box = sandbox(t), hub = path.join(box.root, "_hub", "tulips"), record = path.join(box.root, "_hub-seeds", "tulips.json");
  const clean = (...args) => run("clean", "--sandbox", box.dir, "--seed", "tulips", ...args);
  // A hub folder and a branch of that name that no seed made: nothing is touched, with --yes too.
  write(path.join(hub, "state.js"), stateText());
  git(box.dir, "branch", "feat/notes-tulips");
  for (const args of [[], ["--yes"]]) {
    const r = clean(...args);
    assert.strictEqual(r.status, 2);
    assert.match(r.stderr, /^refused: no seed tulips was made here: .*tulips\.json is not there, and this tool removes only what its record names\n$/);
    assert.strictEqual(r.stdout, "");
  }
  // A record that names another folder, or another branch than the seed's.
  for (const made of [{ name: "tulips", hub: path.join(box.root, "_hub", "other") }, { name: "other", hub }, { name: "tulips", hub, branch: "main" }]) {
    write(record, JSON.stringify(made));
    const r = clean("--yes");
    assert.strictEqual(r.status, 2, JSON.stringify(made));
    assert.match(r.stderr, /^refused: .*tulips\.json names (another seed|a branch that is not the seed's)\n$/);
  }
  assert.ok(fs.existsSync(path.join(hub, "state.js")) && git(box.dir, "branch", "--list", "feat/notes-tulips"));
  // The record of a seed: its hub folder, its local branch and the record go, and only with --yes. A live sync refuses.
  write(record, JSON.stringify({ point: "merge-waiting", name: "tulips", hub, branch: "feat/notes-tulips", repo: "acme/sandbox" }));
  write(path.join(hub, "sync.pid"), `${process.pid}\n`);
  assert.match(clean("--yes").stderr, /^refused: sync\.pid of .* names the live process/);
  fs.rmSync(path.join(hub, "sync.pid"));
  const listed = clean();
  assert.strictEqual(listed.status, 0, listed.stderr);
  assert.deepStrictEqual(listed.stdout.trim().split("\n"), ["would remove: the sandbox's local branch feat/notes-tulips", `would remove: the hub folder ${hub}`, `would remove: the record ${record}`, "Nothing was removed: pass --yes to remove it."]);
  assert.ok(fs.existsSync(hub) && fs.existsSync(record));
  const removed = clean("--yes");
  assert.strictEqual(removed.status, 0, removed.stdout + removed.stderr);
  assert.ok(!fs.existsSync(hub) && !fs.existsSync(record) && !git(box.dir, "branch", "--list", "feat/notes-tulips"));
  assert.strictEqual(git(box.dir, "symbolic-ref", "--short", "HEAD"), "main");
});

test("seed decided, beside a stand-in orca and gh: the Run is made as the terminal named, the record is written, and clean --seed takes all of it away", (t) => {
  const box = sandbox(t), bin = temp(t, "bin"), calls = path.join(bin, "calls.log");
  git(box.root, "init", "-q", "--bare", "remote.git");
  git(box.dir, "remote", "add", "origin", path.join(box.root, "remote.git"));
  git(box.dir, "push", "-q", "origin", "main");
  // Orca knows the sandbox as a repo and its checkout as a workspace, and makes a Run; gh names the repo and the account.
  const stand = (name, body) => { write(path.join(bin, name), `#!${process.execPath}\nconst a = process.argv.slice(2);\nrequire("fs").appendFileSync(${JSON.stringify(calls)}, "${name} " + a.join(" ") + "\\n");\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
  stand("orca", `const out = (r) => console.log(JSON.stringify({ ok: true, result: r }));
if (a[0] === "repo") out({ repos: [{ id: "repo-1", path: ${JSON.stringify(box.dir)} }] });
else if (a[0] === "worktree" && a[1] === "list") out({ worktrees: [{ path: ${JSON.stringify(box.dir)}, displayName: "run one", displayNameMode: "automatic" }] });
else if (a[1] === "run-create") out({ runId: "run_0a1b2c3d4e5f" });
else process.exit(1);`);
  stand("gh", `console.log(a[0] === "repo" ? "acme/sandbox" : a[0] === "api" ? "someone" : ""); if (!["repo", "api"].includes(a[0])) process.exit(1);`);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const r = spawnSync(process.execPath, [script, "seed", "decided", "--sandbox", box.dir, "--name", "tulips", "--from", "term_scratch"], { encoding: "utf8", env });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const hub = path.join(box.root, "_hub", "tulips"), record = path.join(box.root, "_hub-seeds", "tulips.json");
  assert.match(r.stdout, /statecheck ok: 1 item in 1 lane, 0 worker rows, 6 decisions\nseeded: decided at /);
  for (const needle of ["Close the terminal term_scratch first: it holds the Run", `  claude --plugin-dir '${root}'`, "  /vera:hub tulips", `clean --sandbox '${box.dir}' --seed tulips --root '${box.root}' --yes`])
    assert.ok(r.stdout.includes(needle), `seed does not print: ${needle}`);
  assert.ok(fs.readFileSync(calls, "utf8").includes("orca orchestration run-create --objective notes tulips --from term_scratch --json\n"));
  // No session, no worker and no pull request for this point: Orca made the Run and nothing else.
  assert.ok(!/worker-start|worktree create|pr create/.test(fs.readFileSync(calls, "utf8")));
  const made = JSON.parse(fs.readFileSync(record, "utf8"));
  assert.deepStrictEqual([made.point, made.name, made.hub, made.repo, made.runId, typeof made.done, made.branch, made.pr], ["decided", "tulips", hub, "acme/sandbox", "run_0a1b2c3d4e5f", "string", undefined, undefined]);
  const text = fs.readFileSync(path.join(hub, "state.js"), "utf8");
  for (const needle of ['"runId": "run_0a1b2c3d4e5f"', `"hubWorktree": ${JSON.stringify(box.dir)}`, '"hubWorktreeOldName": "run one"', '"hubWorktreeOldNameMode": "automatic"', '"owner": "someone"', `"baseSha": "${git(box.dir, "rev-parse", "--short=7", "origin/main")}"`])
    assert.ok(text.includes(needle), `state.js does not hold ${needle}`);
  assert.ok(fs.existsSync(path.join(hub, "state.good.js")));
  // A second seed of that name is refused, and the cleanup removes the folder and the record.
  assert.match(spawnSync(process.execPath, [script, "seed", "decided", "--sandbox", box.dir, "--name", "tulips", "--from", "term_scratch"], { encoding: "utf8", env }).stderr, /^refused: .* exists already/);
  const cleaned = spawnSync(process.execPath, [script, "clean", "--sandbox", box.dir, "--seed", "tulips", "--yes"], { encoding: "utf8", env });
  assert.strictEqual(cleaned.status, 0, cleaned.stdout + cleaned.stderr);
  assert.ok(!fs.existsSync(hub) && !fs.existsSync(record));
});

test("the cleanup that seed prints for an Orca workspace, or under a --root, runs as printed", (t) => {
  // The main clone stands in one folder, and Orca keeps the workspace in another: the hub folders are beside the workspace.
  for (const given of [false, true]) {
    const box = sandbox(t), orca = temp(t, "orca"), bin = temp(t, "bin"), workspace = path.join(orca, "run-2"), top = given ? temp(t, "given") : orca;
    git(box.root, "init", "-q", "--bare", "remote.git"); git(box.dir, "remote", "add", "origin", path.join(box.root, "remote.git")); git(box.dir, "push", "-q", "origin", "main");
    git(box.dir, "worktree", "add", "-q", "-b", "devmarpple/run-2", workspace);
    const stand = (name, body) => { write(path.join(bin, name), `#!${process.execPath}\nconst a = process.argv.slice(2);\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
    stand("orca", `console.log(JSON.stringify({ result: a[0] === "repo" ? { repos: [{ id: "repo-1", path: ${JSON.stringify(box.dir)} }] } : a[0] === "worktree" ? { worktrees: [{ path: ${JSON.stringify(workspace)}, displayName: "run two" }] } : { runId: "run_0a1b2c3d4e5f" } }));`);
    stand("gh", `console.log(a[0] === "repo" ? "acme/sandbox" : "someone");`);
    const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
    const r = spawnSync(process.execPath, [script, "seed", "decided", "--sandbox", workspace, "--name", "tulips", "--from", "term_scratch", ...(given ? ["--root", top] : [])], { encoding: "utf8", env });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    const made = [path.join(top, "_hub", "tulips"), path.join(top, "_hub-seeds", "tulips.json")];
    assert.ok(made.every((m) => fs.existsSync(m)));
    // The checkout that printed the line may be a frozen copy, and gone by then: what to do is said under it.
    assert.ok(r.stdout.endsWith(` --yes\nThe cleanup runs from any folder, with the tool of ${root}. ${GONE}.\n`), r.stdout);
    const c = type(printed(r.stdout, "clean"), root, env);
    assert.strictEqual(c.status, 0, c.stderr);
    assert.ok(made.every((m) => !fs.existsSync(m)) && fs.existsSync(workspace), c.stdout);
    // The terminal that typed the lines stands in the workspace: there the line still finds the tool, and says that nothing is left.
    assert.match(type(printed(r.stdout, "clean"), workspace, env).stderr, /^refused: no seed tulips was made here/);
  }
});

for (const point of ["walk-waiting", "review-waiting"]) test(`seed ${point}, beside a stand-in orca and gh: the commit stays unpushed, no pull request is made, and the worker's ask is ${point === "walk-waiting" ? "the one state.js names" : "left unread for the hub"}`, (t) => {
  const reviewed = point === "walk-waiting";
  const box = sandbox(t, ["riels", "tags"]), tool = temp(t, "tool"), bin = temp(t, "bin"), calls = path.join(bin, "calls.log"), tree = path.join(box.root, "feat-notes-tulips");
  // The tool with a small fixture of its own: one command, a walkthrough at the captured commit, and an item in `walk`.
  fs.mkdirSync(path.join(tool, "tools"));
  fs.copyFileSync(script, path.join(tool, "tools", "sandbox-run.cjs"));
  fs.symlinkSync(path.join(root, "skills"), path.join(tool, "skills"));
  const line = (n) => `  "${n}": require("../src/commands/${n}"),`, list = (...names) => ["module.exports = {", ...names.map(line), "};", ""].join("\n");
  const code = (n) => `exports.run = () => "${n}"; // ${n[0].toUpperCase()}${n.slice(1)} and ${n.toUpperCase()}, not ${n.slice(0, -1)}\n`, readme = (...names) => ["# Notes", ...names.map((n) => `\`notes ${n}\` prints it.`), "Last", ""].join("\n\n"), check = (n) => `require("node:test")("${n}", () => { if (require("../src/commands/${n}").run() !== "${n}") throw new Error("no"); });\n`;
  write(path.join(box.dir, "bin", "notes.js"), list("riels", "tags"));
  write(path.join(box.dir, "README.md"), readme("riels", "tags"));
  git(box.dir, "add", "-A"); git(box.dir, "commit", "-qm", "list");
  git(box.root, "init", "-q", "--bare", "remote.git"); git(box.dir, "remote", "add", "origin", path.join(box.root, "remote.git")); git(box.dir, "push", "-q", "origin", "main");
  git(box.dir, "switch", "-qc", "captured");
  for (const [file, text] of [["bin/notes.js", list("riels", "ringgits", "tags")], ["README.md", readme("riels", "ringgits", "tags")], ["src/commands/ringgits.js", code("ringgits")], ["tests/ringgits.test.js", check("ringgits")]]) write(path.join(box.dir, file), text);
  git(box.dir, "add", "-A"); git(box.dir, "commit", "-qm", "Add notes ringgits");
  const head = git(box.dir, "rev-parse", "HEAD"), base = git(box.dir, "rev-parse", "main"), seeds = path.join(tool, "tools", "sandbox-seeds");
  git(box.dir, "switch", "-q", "main");
  const captured = { name: "ringgits", title: "Ringgits", upper: "RINGGITS", singular: "ringgit", before: "riels", item: "N1", branch: "feat/notes-ringgits", base, head, diff: "c".repeat(40), ...(reviewed ? { askId: "msg_aaaaaaaaaaaa", lastMsgId: "msg_aaaaaaaaaaaa" } : {}), runId: "run_aaaaaaaaaaaa", dispatch: "ctx_aaaaaaaaaaaa",
    hub: "/home/dev/_hub/ringgits", hubWorktree: "/home/dev/hub-ringgits", workerPath: "/home/dev/feat-notes-ringgits", owner: "devmarpple", date: "2026-12-29", at: 1798534920000, tests: "1" };
  const item = { id: "N1", title: "notes ringgits", status: "active", phases: 4, base: "main", branch: captured.branch,
    ...(reviewed ? { status: "walk", phases: 5, head: head.slice(0, 7), reviewRound: 1, reviewHead: head, reviewedDiff: captured.diff, walkthrough: "N1-w1", askId: captured.askId } : {}) };
  const state = { title: "One command", baseBranch: "main", autonomy: "low", closed: false, runId: captured.runId, workers: [{ lane: "Command", item: "N1", dispatch: captured.dispatch, path: captured.workerPath, worktree: "feat-notes-ringgits", tone: "working" }],
    lanes: [{ name: "Command", countsAsPr: true, items: [item] }], decisions: [], log: ["18:02 · The walkthrough of N1 waits"] };
  const walk = { item: "N1", round: 1, title: "t", head: head.slice(0, 7), base: "main", kind: "behaviour", purpose: { spec: [{ id: "C1", title: "x", text: "x" }] },
    map: { layers: ["code"], nodes: [{ id: "cmd", label: "the command", layer: "code", file: "src/commands/ringgits.js", state: "new" }], links: [] },
    flow: [{ title: "It runs", file: "src/commands/ringgits.js", line: 1, code: code("ringgits").trim() }], guide: [{ title: "t", text: "x", parts: [{ file: "src/commands/ringgits.js", from: 1, to: 1 }] }],
    files: [["bin/notes.js", 1], ["src/commands/ringgits.js", 1], ["tests/ringgits.test.js", 1], ["README.md", 2]].map(([p, added]) => ({ path: p, added, removed: 0 })) };
  const own = path.join(seeds, point);
  write(path.join(seeds, "merge-waiting", "hub", "protocol.md"), "## Another run's protocol\n");
  write(path.join(seeds, "other", "hub", "protocol.md"), "## Hub protocol for {ringgits}\n");
  write(path.join(own, "fixture.json"), JSON.stringify({ point, from: "The hub folder of a run", protocol: "other", captured, worker: { agent: "claude", model: "haiku", effort: "low" },
    change: { added: ["src/commands/ringgits.js", "tests/ringgits.test.js"], registered: { file: "bin/notes.js", line: 3 }, inserted: { file: "README.md", line: 5, count: 2 }, subject: "Add notes ringgits" } }));
  write(path.join(own, "hub", "state.js"), `window.HUB_STATE = ${JSON.stringify(state)};\n`);
  write(path.join(own, "hub", "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify(walk)};\n`);
  write(path.join(own, "worker-brief.md"), "Ask for the review of notes ringgits.\n"); write(path.join(own, "task", "N1.md"), "# Task: N1\n");
  const stand = (name, body) => { write(path.join(bin, name), `#!${process.execPath}\nconst a = process.argv.slice(2);\nrequire("fs").appendFileSync(${JSON.stringify(calls)}, "${name} " + a.join(" ") + "\\n");\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
  stand("orca", `const out = (r) => console.log(JSON.stringify({ ok: true, result: r })), sub = a.slice(0, 2).join(" ");
if (a[0] === "repo") out({ repos: [{ id: "repo-1", path: ${JSON.stringify(box.dir)} }] });
else if (sub === "worktree list") out({ worktrees: [{ path: ${JSON.stringify(box.dir)}, displayName: "run one" }] });
else if (sub === "worktree create") { require("child_process").execFileSync("git", ["worktree", "add", "-q", "-b", a[a.indexOf("--branch") + 1], ${JSON.stringify(tree)}, "origin/main"], { cwd: ${JSON.stringify(box.dir)} }); out({ path: ${JSON.stringify(tree)} }); }
else if (sub === "orchestration run-create") out({ runId: "run_0a1b2c3d4e5f" });
else if (sub === "orchestration worker-start") out({ dispatchId: "ctx_0a1b2c3d4e5f" });
else if (sub === "orchestration inbox") out({ messages: [{ id: "msg_0a1b2c3d4e5f", type: "question", sequence: 1, payload: JSON.stringify({ dispatchId: "ctx_0a1b2c3d4e5f" }), body: "N1: ready for review" }] });
else if (sub !== "orchestration check") process.exit(1);`);
  stand("gh", `console.log(a[0] === "repo" ? "acme/sandbox" : "someone"); if (!["repo", "api"].includes(a[0])) process.exit(1);`);
  const ident = Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((w) => [[`GIT_${w}_NAME`, "Test"], [`GIT_${w}_EMAIL`, "test@example.com"]]));
  const seed = (name) => spawnSync(process.execPath, [path.join(tool, "tools", "sandbox-run.cjs"), "seed", point, "--sandbox", box.dir, "--name", name, "--from", "term_scratch"],
    // Without the variable of the test runner this test runs in: the seed starts `node --test` itself, and reads its count.
    { encoding: "utf8", env: { ...process.env, ...ident, NODE_TEST_CONTEXT: undefined, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
  // A name that would stand first in the list: refused before anything is made, in the words of prepare's note.
  const p = plugin(t), early = seed("actions"), why = "actions would be the first command of the list: take a name after riels";
  assert.deepStrictEqual([early.status, early.stderr], [2, `refused: ${why}\n`]);
  assert.deepStrictEqual(fs.readdirSync(box.root).sort(), ["remote.git", "run-1"], "a workspace, a record or a hub folder was made");
  assert.ok(!/worktree create|run-create/.test(fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "") && !git(box.dir, "branch", "--list", "feat/notes-actions"), "Orca made something");
  assert.ok(run("prepare", "--repo", p.repo, "--commit", p.pushed, "--sandbox", box.dir, "--name", "actions", "--dir", path.join(p.dir, "frozen")).stdout.includes(` refuse it: ${why}\n`));
  const r = seed("tulips");
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const hub = path.join(box.root, "_hub", "tulips"), said = fs.readFileSync(calls, "utf8"), text = fs.readFileSync(path.join(hub, "state.js"), "utf8");
  assert.ok(!/gh pr|checks/.test(said) && !git(box.dir, "ls-remote", "--heads", "origin", "feat/notes-tulips"), "the point is before the push");
  assert.strictEqual(git(tree, "log", "--format=%s", "origin/main..HEAD"), "Add notes tulips");
  // The change under the new name: each form of the word, the list's line and the README's, where the captured one stood.
  assert.deepStrictEqual(["src/commands/tulips.js", "README.md"].map((f) => fs.readFileSync(path.join(tree, f), "utf8")), [code("tulips"), readme("riels", "tulips", "tags")]);
  assert.strictEqual(fs.readFileSync(path.join(hub, "protocol.md"), "utf8"), "## Hub protocol for {tulips}\n");
  const seeded = JSON.parse(text.slice(text.indexOf("window.HUB_STATE = ") + 19).trim().slice(0, -1)), now = seeded.lanes[0].items[0], sha = git(tree, "rev-parse", "HEAD");
  const hash = execFileSync(process.execPath, [path.join(hub, "diffhash.cjs"), tree, "origin/main", "HEAD"], { encoding: "utf8" }).trim(), ask = "msg_0a1b2c3d4e5f";
  assert.deepStrictEqual([now.status, now.askId, seeded.lastMsgId, now.reviewHead, now.head, now.reviewedDiff], reviewed ? ["walk", ask, ask, sha, sha.slice(0, 7), hash] : ["active", undefined, "", undefined, undefined, undefined]);
  assert.deepStrictEqual([seeded.workers[0].dispatch, seeded.workers[0].path, now.pr], ["ctx_0a1b2c3d4e5f", tree, undefined]);
  // A hub that had handled the ask had read it, so the terminal that holds the Run does; one that had not finds it unread.
  assert.strictEqual(said.includes("orca orchestration check --run run_0a1b2c3d4e5f --terminal term_scratch\n"), reviewed);
  const made = JSON.parse(fs.readFileSync(path.join(box.root, "_hub-seeds", "tulips.json"), "utf8"));
  assert.deepStrictEqual([made.point, made.branch, made.workerPath, made.pr], [point, "feat/notes-tulips", tree, undefined]);
});
