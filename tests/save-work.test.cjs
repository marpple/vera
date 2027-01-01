"use strict";
// The commands the instructions give to save, set aside, and bring back uncommitted work, taken out of the text and run in a
// temp repo. They run right before the original is deleted, so they give back the identical tree whatever the user's git
// settings say, and when the patch cannot be written they leave the original where it is.
require("./git-env.cjs");
require("./real-git.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { GIT_SETTINGS, gitLab } = require("./helpers.cjs");

const refs = (skill) => (f) => fs.readFileSync(path.join(__dirname, "..", skill, "references", f), "utf8");
const commands = (text) => [...text.matchAll(/`((?:git|test|mv|node) [^`]+)`/g)].map((m) => m[1]);
// What each place gives. Where it gives several commands, a test runs each of them whether or not the one before failed:
// only an && inside a command holds anything back.
function given(skill) {
  const spec = refs(skill)("worker-spec.md");
  const rule = (n) => spec.match(new RegExp(`^${n}\\. [\\s\\S]*?(?=^(?:${n + 1}\\. |\`\`\`))`, "m"))[0];
  const cleanup = refs(skill)("cleanup.md").match(/^3\. \*\*Uncommitted work\.\*\* [\s\S]*?(?=^4\. )/m)[0];
  const [two, four, fourteen, three] = [rule(2), rule(4), rule(14), cleanup].map(commands);
  return {
    text: { two: rule(2), four: rule(4), fourteen: rule(14).split("then ask about the part that stays")[0], cleanup, task: spec.split("\n").find((l) => l.startsWith("<If continuing a split:>")) },
    handoff: two.filter((c) => !c.startsWith("git apply")), apply: two.find((c) => c.startsWith("git apply")),
    aside: four.find((c) => c.includes("<files>")), back: four.find((c) => /^git (apply|stash pop)/.test(c)),
    split: fourteen.filter((c) => c.includes("--cached --binary") || c.startsWith("git apply -R")),
    status: three[0], leftover: three.find((c) => c.includes("--cached --binary")), older: three.find((c) => c.startsWith("mv ")),
    inside: three.find((c) => c.includes("/scripts/nested.cjs ")),
    loose: three.find((c) => c.includes(" rev-list ")), keep: three.find((c) => c.includes(" branch ")),
    stashed: three.find((c) => c.includes("/autostash")), merging: three.find((c) => c.endsWith(" MERGE_AUTOSTASH")), unstash: three.find((c) => c.includes("-autostash-<n>")),
  };
}
const { text, ...cmd } = given("skills/hub");
// Runs a command of the text with its <slots> filled in.
const runIn = (lab, files = "app.txt book.nb end.txt gone.txt logo.bin run.sh src", dir = lab.wt, branch = "feat-a", skill = "skills/hub") => (command) => {
  const slots = { path: dir, files, patch: `${lab.hub}/handoff/feat-next.patch`, aside: `${lab.hub}/handoff/${branch}-aside-1.patch`,
    hub: lab.hub, "branch-slug": branch, branch, n: 1, "skill folder": path.join(__dirname, "..", skill) };
  return lab.sh(command.replace(/^node /, `"${process.execPath}" `).replace(/<([^<>]+)>/g, (slot, name) => slots[name] || assert.fail(`${command}: no value for ${slot}`)), dir);
};
const clear = (lab) => lab.sh("git reset -q --hard HEAD && git clean -fdxq");
const back = (lab, run) => run(cmd.back);
const next = (lab, run) => { clear(lab); run(cmd.apply); }; // the next worker starts in a clean worktree
// The settings of GIT_SETTINGS under which `save` does not leave the tree of HEAD, or `restore` does not give back the one before.
function lost(t, save, restore) {
  const lab = gitLab(t), run = runIn(lab), head = lab.tree();
  return Object.keys(GIT_SETTINGS).filter((name) => {
    lab.use("no setting");
    clear(lab);
    for (const f of fs.readdirSync(path.join(lab.hub, "handoff"))) fs.rmSync(path.join(lab.hub, "handoff", f));
    lab.work();
    const before = lab.tree();
    lab.use(name);
    save(lab, run);
    const cleared = lab.tree() === head;
    restore(lab, run);
    return !cleared || lab.tree() !== before;
  });
}

test("the hand-off patch of rule 2 gives back the identical tree under any git setting", (t) => {
  assert.deepStrictEqual(lost(t, (lab, run) => { lab.sh("git add -A"); cmd.handoff.forEach(run); }, next), []);
});

test("the hand-off of rule 2 saves what nobody staged, and a patch an older hub's worker wrote still applies", (t) => {
  const lab = gitLab(t), run = runIn(lab);
  lab.work();
  const before = lab.tree();
  cmd.handoff.forEach(run);
  assert.strictEqual(lab.sh("git status --porcelain").out, "", "the worktree is clear");
  run(cmd.apply);
  assert.strictEqual(lab.tree(), before);
  lab.sh(`git add -A && git diff --cached --binary HEAD > ${lab.hub}/handoff/feat-next.patch && git reset -q --hard HEAD`);
  assert.strictEqual(run(cmd.apply).code, 0);
  assert.strictEqual(lab.tree(), before, "the old command's patch");
});

// The developer said that this file stays: rule 2's own `git add -A` would move it into the patch and its reset would delete it (#988). Rule 2 names no
// folder for the save, and its add takes the whole worktree from any: so does this one, and it finds the file by its path from the top.
for (const [channel, skill] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) for (const folder of ["", "src"])
  test(`${channel}: with the add that walkthrough.md gives, the hand-off of rule 2 leaves a file that stays where it is, run from ${folder || "the top"}`, (t) => {
    const [, add] = refs(skill)("walkthrough.md").match(/`(git add -A [^`]+)` where protocol rule 2 has `git add -A`/) || assert.fail("walkthrough.md gives no such add");
    const lab = gitLab(t), stays = "src/notes [1].txt", [save] = given(skill).handoff;
    lab.work();
    const before = lab.tree();
    lab.write({ [stays]: "a person's\n" });
    assert.strictEqual(runIn(lab, "", path.join(lab.wt, folder))(save.replace("git add -A", add.replace("<path>", stays))).code, 0);
    assert.strictEqual(lab.sh("git status --porcelain --untracked-files=all").out, `?? "${stays}"\n`, "it is still there, and alone");
    fs.rmSync(path.join(lab.wt, stays));
    runIn(lab)(cmd.apply);
    assert.strictEqual(lab.tree(), before, "the patch holds the rest and not the file");
  });

test("the split of rule 14 takes out what remains and gives it back under any git setting", (t) => {
  assert.deepStrictEqual(lost(t, (lab, run) => { lab.sh("git reset -q && git add -A"); cmd.split.forEach(run); }, next), []);
});

// From a subfolder git apply skips each path outside it and exits 0: the apply runs where rule 14 says, and else where the worker is.
for (const [channel, skill] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]])
  test(`${channel}: the split of rule 14 by a worker in a subfolder takes what remains out of the index and the worktree`, (t) => {
    const { text: { fourteen }, split: [save, apply] } = given(skill), lab = gitLab(t), before = lab.tree(), sub = path.join(lab.wt, "src");
    lab.work();
    lab.sh("git add -A");
    assert.strictEqual(runIn(lab, "", sub)(save).code, 0);
    assert.strictEqual(runIn(lab, "", fourteen.includes("then at the root of your worktree `git apply -R ") ? lab.wt : sub)(apply).code, 0);
    assert.deepStrictEqual([lab.sh("git diff-index --cached --name-only HEAD").out, lab.tree()], ["", before]);
  });

test("the recovery of rule 4 gives back a changed and a new file under any git setting", (t) => {
  assert.deepStrictEqual(lost(t, (lab, run) => run(cmd.aside), back), []);
});

test("the recovery of rule 4 leaves the other files, another worktree, and the developer's stash alone", (t) => {
  const lab = gitLab(t), two = path.join(lab.root, "two");
  lab.write({ "end.txt": "the developer's\n" });
  lab.sh(`git stash push -q && git worktree add -q -b feat-b ${two}`);
  lab.write({ "app.txt": "a\n", "other.txt": "staged\n" });
  lab.sh("git add other.txt");
  lab.write({ "app.txt": "b\n" }, two);
  const [a, b] = [runIn(lab, "app.txt"), runIn(lab, "app.txt", two, "feat-b")], before = [lab.tree(), lab.tree(two)];
  for (const run of [a, b]) run(cmd.aside);
  assert.strictEqual(lab.sh("git status --porcelain").out, "M  other.txt\n", "only the named file is set aside");
  for (const run of [a, b]) run(cmd.back);
  assert.deepStrictEqual([lab.tree(), lab.tree(two)], before, "each worktree has its own work back");
  assert.strictEqual(lab.sh("git stash list").out.split("\n").filter(Boolean).length, 1, "the developer's stash is still there");
});

const SAVES = [["rule 2", cmd.handoff, next], ["rule 4", [cmd.aside], back], ["rule 14", cmd.split, next]];
test("work stays where it is when its patch cannot be written", (t) => {
  assert.deepStrictEqual(SAVES.filter(([, steps]) => {
    const lab = gitLab(t);
    lab.work();
    const before = lab.tree();
    fs.rmdirSync(path.join(lab.hub, "handoff"));
    lab.sh("git add -A");
    steps.forEach(runIn(lab));
    return lab.tree() !== before;
  }).map(([name]) => name), []);
});

test("a second run of a save does not empty the patch of the first", (t) => {
  assert.deepStrictEqual(SAVES.filter(([, steps, restore]) => {
    const lab = gitLab(t), run = runIn(lab, "app.txt");
    lab.work();
    const before = lab.tree();
    for (let i = 0; i < 2; i++) { lab.sh("git add -A"); steps.forEach(run); }
    restore(lab, run);
    return lab.tree() !== before;
  }).map(([name]) => name), []);
});

test("a save has the new commit of a submodule in its patch and leaves the files in the submodule alone", (t) => {
  const bad = [];
  for (const [name, steps] of [...SAVES, ["cleanup", [cmd.leftover]]]) {
    const lab = gitLab(t), commit = lab.vendor(), run = runIn(lab, "app.txt vendor");
    for (const setting of Object.keys(GIT_SETTINGS)) {
      lab.use("no setting");
      lab.sh(`rm -f ${lab.hub}/handoff/* && git -C vendor checkout -qf ${commit}`);
      lab.write({ "app.txt": "changed\n", "vendor/file.txt": "not committed\n" });
      lab.sh("git add -A");
      lab.use(setting);
      steps.forEach(run);
      if (!lab.sh(`cat ${lab.hub}/handoff/*`).out.includes(`\n+Subproject commit ${commit}\n`)) bad.push(`${name}, ${setting}: not in the patch`);
      if (fs.readFileSync(path.join(lab.wt, "vendor/file.txt"), "utf8") !== "not committed\n") bad.push(`${name}, ${setting}: the file is lost`);
    }
  }
  assert.deepStrictEqual(bad, []);
});

const OWN = { ".claude/settings.local.json": "{}\n", ".codex/rules/vera-hub.rules": "x\n" }; // the allow list files
test("the cleanup finds a new file and a moved submodule that the user's settings hide, and no allow list file", (t) => {
  const lab = gitLab(t), run = runIn(lab);
  lab.write(OWN);
  assert.deepStrictEqual(run(cmd.status), { code: 0, out: "", err: "" }, "only the allow list files are left: nothing to save");
  assert.match(refs("skills/hub")("cleanup.md"), /only after step 3 saved the changes\. In a repo without submodules it is also right when step 3's status command printed nothing and `git -C <path> status --porcelain --untracked-files=all` lists only the two allow list files\./);
  lab.write({ "src/new.txt": "new\n" });
  lab.use("status.showUntrackedFiles=no");
  assert.strictEqual(run(cmd.status).out, "?? src/new.txt\n");
  lab.vendor();
  lab.use("submodule.<name>.ignore=all");
  assert.strictEqual(run(cmd.status).out, " M vendor\n?? src/new.txt\n");
});

test("a second cleanup of a branch keeps the leftover patch of the first", (t) => {
  const lab = gitLab(t), run = runIn(lab), patch = path.join(lab.hub, "handoff/feat-next.patch");
  const read = (f) => fs.readFileSync(f, "utf8");
  lab.write({ "src/parked.txt": "the parked work\n" });
  run(cmd.leftover);
  const first = read(patch);
  clear(lab);
  lab.write({ "stray.txt": "stray\n" });
  run(cmd.leftover);
  assert.strictEqual(read(patch), first, "the save alone never writes over it");
  for (let i = 0; i < 2; i++) { run(cmd.older); run(cmd.leftover); } // the second time the number is taken
  assert.strictEqual(read(path.join(lab.hub, "handoff/feat-a-leftover-1.patch")), first);
  assert.match(read(patch), /stray\.txt/, "the newest has the name other steps look for");
});

test("the cleanup stops before it deletes files inside a submodule or a nested repo, under any git setting", (t) => {
  const lab = gitLab(t), run = runIn(lab), nested = gitLab(t), wrong = [];
  const stops = () => /^.M /m.test(run(cmd.status).out) || (!!cmd.inside && ((r) => r.out !== "" || r.code !== 0)(run(cmd.inside)));
  lab.vendor();
  lab.sh("git -C vendor checkout -q file.txt && git commit -qam moved && git -C vendor push -q origin HEAD:refs/heads/moved");
  lab.write({ "app.txt": "changed\n" });
  assert.strictEqual(run(cmd.leftover).code, 0);
  for (const work of ["", "echo x > vendor/new.txt", "echo x > vendor/inner/new.txt", "echo x > vendor/inner/file.txt", "git -C vendor/inner commit -qm x --allow-empty"]) {
    lab.sh(work);
    for (const name of Object.keys(GIT_SETTINGS)) { lab.use(name); if (stops() !== !!work) wrong.push(`${name}: ${work}`); }
    lab.use("no setting");
    lab.sh("git submodule --quiet foreach --recursive 'git checkout -q . && git clean -fdq'");
  }
  assert.deepStrictEqual(wrong, []);
  nested.write({ "nested/a.txt": "a\n" });
  nested.sh("git init -q && git add -A && git commit -qm a", path.join(nested.wt, "nested"));
  assert.strictEqual(runIn(nested)(cmd.leftover).code, 0);
  assert.match(fs.readFileSync(path.join(nested.hub, "handoff/feat-next.patch"), "utf8"), /^\+Subproject commit /m);
  assert.match(text.cleanup, /Also when there was nothing to save, run `node <skill folder>\/scripts\/nested\.cjs <path>`[^\n]* Stop before step 4[^.]* `Subproject commit`[^.]* `M` in the second column/);
});

// Step 3 of the cleanup as the text gives it, in the worktree dir: what the hub does next. A command the text does not give is not run.
function stepThree(lab, dir, skill) {
  const c = given(skill), run = runIn(lab, "", dir, "feat-a", skill), dirty = run(c.status).out !== "";
  const inside = dirty && run(c.leftover).code !== 0 ? null : run(c.inside);
  if (!inside || inside.code !== 0 || inside.out !== "" || /^.M /m.test(run(c.status).out)) return "stop";
  for (let n = 1, loose; c.loose && ((loose = run(c.loose)).code !== 0 || loose.out !== ""); n++)
    if (loose.code !== 0 || run(c.keep.replace("<commit>", loose.out.split("\n")[0]).replace("<n>", n)).code !== 0) return "stop";
  // The hub reads the files the first command names, those of them that are there, and takes what the second one prints.
  const files = c.stashed ? run(c.stashed).out.split("\n").filter((f) => f && fs.existsSync(f)) : [];
  const aside = [...files.map((f) => fs.readFileSync(f, "utf8")), c.merging ? run(c.merging).out : ""].map((s) => s.trim()).filter(Boolean);
  for (const commit of aside) if (run(c.unstash.replace("<commit>", commit)).code !== 0) return "stop";
  return dirty ? "go on, with --force" : "go on";
}
const CHANNELS = ["skills/hub", "canary/skills/hub"];
// A linked worktree of the lab's repo on the branch feat-a, as a worker has it.
const linked = (lab) => { const dir = path.join(lab.root, "linked"); lab.sh(`git worktree add -q -b feat-a ${dir}`); return dir; };
const heads = (lab, commit) => lab.sh(`git for-each-ref --format='%(refname:short)' --contains ${commit} refs/heads`).out.split("\n").filter(Boolean);

// A worktree that a rebase onto main stopped: at its first conflict; after that one's resolution was committed; or, "continued", at the second conflict.
function stopped(t, how) {
  const lab = gitLab(t), dir = linked(lab), both = (word, where) => {
    for (const f of ["app.txt", "other.txt"]) { lab.write({ [f]: `${word}\n` }, where); lab.sh(`git commit -qam "${word} ${f}"`, where); }
  };
  both("feature", dir);
  both("main", lab.wt);
  assert.notStrictEqual(lab.sh("git rebase main", dir).code, 0, "the rebase stops");
  if (how === "first") return { lab, dir, head: lab.sh("git rev-parse HEAD", dir).out.trim() };
  lab.write({ "app.txt": "resolved\n" }, dir);
  lab.sh("git add app.txt && git -c core.editor=true commit -q", dir);
  if (how === "continued") assert.notStrictEqual(lab.sh("git rebase --continue", dir).code, 0, "it stops again");
  const head = lab.sh("git rev-parse HEAD", dir).out.trim();
  assert.strictEqual(lab.sh(`git show ${head}:app.txt`).out, "resolved\n");
  assert.deepStrictEqual(heads(lab, head), [], "the resolution is on no branch");
  return { lab, dir, head };
}

for (const skill of CHANNELS) {
  for (const [how, name, next] of [["continued", "at its second conflict", "go on, with --force"], ["committed", "after its resolution was committed", "go on"]])
    test(`the cleanup of a worktree a rebase stopped ${name} keeps the resolution on a branch (${skill})`, (t) => {
      const { lab, dir, head } = stopped(t, how);
      assert.strictEqual(stepThree(lab, dir, skill), next);
      assert.strictEqual(lab.sh(`git worktree remove ${next === "go on" ? "" : "--force"} ${dir}`).code, 0);
      lab.sh("git branch -D feat-a"); // step 5 for a merged pull request
      assert.deepStrictEqual(heads(lab, head), ["feat-a-detached-1"]);
      lab.sh("git checkout -q --detach && git commit -q --allow-empty -m later");
      assert.strictEqual(stepThree(lab, lab.wt, skill), "stop", "a name that is taken is refused");
      assert.strictEqual(lab.sh("git rev-parse feat-a-detached-1").out.trim(), head, "and keeps its commits");
    });

  // With rebase.autoStash (or merge.autoStash) git sets the uncommitted work aside in a commit that only a file in the git folder of
  // the worktree names: no status, patch, ref or stash list shows it, and removing the worktree deletes that file.
  for (const [how, start] of [["a rebase", "git -c rebase.autoStash=true rebase main"], ["a rebase of the apply backend", "git -c rebase.autoStash=true rebase --apply main"], ["a merge", "git -c merge.autoStash=true merge main"]])
    test(`the cleanup of a worktree ${how} stopped keeps the work git had set aside (${skill})`, (t) => {
      const lab = gitLab(t), dir = linked(lab), change = (word, where) => { lab.write({ "app.txt": `${word}\n` }, where); lab.sh(`git commit -qam ${word}`, where); };
      change("feature", dir);
      change("main", lab.wt);
      lab.write({ "other.txt": "not committed\n" }, dir);
      assert.notStrictEqual(lab.sh(start, dir).code, 0, "it stops at the conflict");
      assert.strictEqual(fs.readFileSync(path.join(dir, "other.txt"), "utf8"), "other\n", "git set the work aside");
      assert.strictEqual(stepThree(lab, dir, skill), "go on, with --force");
      assert.strictEqual(lab.sh(`git worktree remove --force ${dir}`).code, 0);
      lab.sh("git branch -D feat-a"); // step 5 for a merged pull request
      assert.strictEqual(lab.sh("git show feat-a-autostash-1:other.txt").out, "not committed\n");
      // As the text says, for the developer who wants it back.
      assert.strictEqual(lab.sh(given(skill).text.cleanup.match(/`(git stash apply [^`]+)`/)[1].replace("<branch>", "feat-a").replace("<n>", "1")).code, 0);
      assert.strictEqual(fs.readFileSync(path.join(lab.wt, "other.txt"), "utf8"), "not committed\n");
      // A name that is taken is refused, and keeps its commit.
      const kept = lab.sh("git rev-parse feat-a-autostash-1").out;
      lab.sh("git checkout -q . && git worktree prune");
      const again = path.join(lab.root, "linked");
      lab.sh(`git worktree add -q -b feat-a ${again} main~1`);
      change("again", again);
      lab.write({ "other.txt": "later\n" }, again);
      assert.notStrictEqual(lab.sh(start, again).code, 0);
      assert.strictEqual(stepThree(lab, again, skill), "stop");
      assert.strictEqual(lab.sh("git rev-parse feat-a-autostash-1").out, kept);
    });

  test(`the cleanup of a rebase that keeps merges keeps the side branch it already rebased (${skill})`, (t) => {
    const lab = gitLab(t), dir = linked(lab), change = (f, word, where) => { lab.write({ [f]: `${word}\n` }, where); lab.sh(`git commit -qam "${word} ${f}"`, where); };
    lab.sh("git checkout -q -b side", dir);
    change("app.txt", "side", dir);
    lab.sh("git checkout -q feat-a", dir);
    change("other.txt", "feature", dir);
    lab.sh("git merge -q -m merge side && git branch -D side", dir);
    for (const f of ["app.txt", "other.txt"]) change(f, "main", lab.wt);
    assert.notStrictEqual(lab.sh("git rebase --rebase-merges main", dir).code, 0, "it stops in the side branch");
    lab.write({ "app.txt": "resolved\n" }, dir);
    assert.notStrictEqual(lab.sh("git add app.txt && git -c core.editor=true rebase --continue", dir).code, 0, "and again after it");
    const done = lab.sh("git for-each-ref --format='%(objectname)' refs/rewritten", dir).out.split("\n").filter(Boolean);
    assert.ok(done.some((c) => lab.sh(`git show ${c}:app.txt`).out === "resolved\n"), "a ref of the worktree holds the resolution");
    assert.strictEqual(stepThree(lab, dir, skill), "go on, with --force");
    assert.strictEqual(lab.sh(`git worktree remove --force ${dir}`).code, 0);
    assert.deepStrictEqual(done.filter((c) => !heads(lab, c).length), []);
  });

  test(`the cleanup keeps no branch for a worktree whose commits are all on one (${skill})`, (t) => {
    const { lab, dir } = stopped(t, "first");
    assert.strictEqual(stepThree(lab, dir, skill), "go on, with --force", "stopped before it committed anything");
    lab.sh("git rebase --abort", dir);
    assert.strictEqual(stepThree(lab, dir, skill), "go on", "on its branch");
    assert.deepStrictEqual(heads(lab, "main~2"), ["feat-a", "main"]);
  });

  test(`the cleanup goes on past a gitlink .gitmodules does not name, and stops for what only a nested repo holds (${skill})`, (t) => {
    const lab = gitLab(t), wrong = [], nested = path.join(lab.wt, "nested"), submodule = "git -c protocol.file.allow=always submodule --quiet update --init --recursive vendor";
    assert.strictEqual(stepThree(lab, linked(lab), skill), "go on", "a plain repo");
    lab.vendor(); // comes after the stray gitlink in the index
    lab.write({ "a.txt": "a\n" }, nested);
    lab.sh("git init -q -b main && git add -A && git commit -qm a", nested);
    lab.sh("git add nested && git commit -qm stray");
    assert.match(lab.sh("git ls-files -s nested vendor").out, /^160000 .*\tnested\n160000 .*\tvendor\n$/);
    lab.sh("git checkout -q --detach && git commit -q --allow-empty -m release && git tag v0 && git checkout -q main", path.join(lab.root, "lib")); // on no branch
    const merged = "git update-ref refs/remotes/origin/main HEAD"; // the branch, merged with a merge commit or fast-forward, and fetched
    const clone = `git clone -q ${nested} nested`, own = "git -C nested commit -q --allow-empty -m own && git commit -qam own";
    const side = (dir) => `git -C vendor worktree add -q --detach "$PWD/${dir}" && git -C ${dir} -c protocol.file.allow=always submodule --quiet update --init`;
    for (const [name, work, next] of [
      ["both folders empty", "true", "go on"],
      ["no folder, in a sparse checkout", "git update-index --skip-worktree nested && rmdir nested", "go on"],
      ["a clean nested repo whose commits are on its remote", clone, "go on"],
      ["a new file in the nested repo", `${clone} && echo x > nested/new.txt`, "stop"],
      ["a commit only the nested repo holds, recorded in the branch", `${clone} && ${own}`, "stop"],
      ["a stash in the nested repo", `${clone} && echo x > nested/a.txt && git -C nested stash -q`, "stop"],
      ["a nested repo git cannot read", "echo 'gitdir: gone' > nested/.git", "stop"],
      ["a file in the folder of the gitlink, which is no repo", "echo x > nested/new.txt", "stop"],
      ["a clean submodule", submodule, "go on"],
      ["a commit only the submodule holds, recorded in the branch", `${submodule} && git -C vendor commit -q --allow-empty -m own && git commit -qam own`, "stop"],
      ["a commit only the submodule of the submodule holds, recorded in both", `${submodule} && git -C vendor/inner commit -q --allow-empty -m own && git -C vendor commit -qam own && git -C vendor push -q origin HEAD:refs/heads/own-${skill.length} && git commit -qam own`, "stop"],
      ["the same, and its pull request is merged", `${submodule} && git -C vendor commit -q --allow-empty -m own && git commit -qam own && ${merged}`, "stop"],
      ["a repo with no remote that became a gitlink, merged", `rmdir nested && git init -q nested && ${own} && ${merged}`, "stop"],
      ["a commit the branch records and git submodule update moved away from", `${submodule} && git -C vendor commit -q --allow-empty -m own && git commit -qam own && git -C vendor checkout -q --detach HEAD~1 && git commit -qam back`, "stop"],
      ["a commit in a submodule that was deinitialised after it", `${submodule} && git -C vendor commit -q --allow-empty -m own && git submodule --quiet deinit -f vendor`, "stop"],
      ["a commit in a submodule that was removed after it", `${submodule} && git -C vendor commit -q --allow-empty -m own && git rm -qf vendor && git commit -qm removed`, "stop"],
      ["a commit in a submodule whose name holds a slash", `git clone -q ${lab.root}/inner more && git -C more commit -q --allow-empty -m own && git submodule --quiet add --name libs/more ./more && git submodule --quiet absorbgitdirs more && git commit -qm more`, "stop"],
      ["a repo whose git folder is elsewhere in the worktree", `rmdir nested && echo store >> "$(git rev-parse --git-common-dir)/info/exclude" && git init -q --separate-git-dir "$PWD/store" nested && ${own}`, "stop"],
      ["a repo whose .git is a link into the worktree", `${clone} && ${own} && mv nested/.git store && ln -s ../store nested/.git`, "stop"],
      ["a submodule without a reflog", `${submodule} && rm -r "$(git -C vendor rev-parse --absolute-git-dir)/logs"`, "stop"],
      ["a clean submodule in a linked worktree of a submodule", `${submodule} && ${side("side")} && git add -A && git commit -qm side`, "go on"],
      ["a stash in a submodule in a linked worktree of a submodule", `${submodule} && ${side("side")} && echo x > side/inner/deep.txt && git -C side/inner stash -qu && git add -A && git commit -qm side`, "stop"],
      ["the same with a commit, and the linked worktree is elsewhere", `${submodule} && ${side("../stays")} && git -C ../stays/inner commit -q --allow-empty -m own`, "stop"],
      ["a clean submodule that was removed", `${submodule} && git rm -qf vendor && git commit -qm removed`, "go on"],
      ["a stash in the submodule", `${submodule} && echo x > vendor/file.txt && git -C vendor stash -q`, "stop"],
      ["a submodule at a commit that is on no remote branch any more, which a tag may name", `${submodule} && git -C vendor tag v1 && git -C vendor for-each-ref --format='delete %(refname)' refs/remotes | git -C vendor update-ref --no-deref --stdin`, "stop"],
      ["a linked worktree of a repo that stays", `git init -q ../stays && git -C ../stays commit -q --allow-empty -m a && git -C ../stays worktree add -q -b own "$PWD/nested" && git commit -qam own`, "go on"],
      ["a changed file in the submodule after the stray gitlink", `${submodule} && echo x > vendor/file.txt`, "stop"],
      ["a new file in a submodule of that submodule", `${submodule} && echo x > vendor/inner/new.txt`, "stop"],
      ["a file in the folder of a submodule of that submodule, not initialised", `${submodule.replace(" --recursive", "")} && echo x > vendor/inner/new.txt`, "stop"],
    ]) {
      lab.use("no setting");
      lab.sh("git worktree remove --force ../linked; git branch -D feat-a; rm -f ../hub/handoff/*; rm -rf ../stays");
      const dir = linked(lab), made = lab.sh(work, dir);
      assert.strictEqual(made.code, 0, `${name}: ${made.err}`);
      lab.use("status.showUntrackedFiles=no");
      const did = stepThree(lab, dir, skill);
      if (did !== next) wrong.push(`${name}: ${did}`);
    }
    assert.deepStrictEqual(wrong, []);
  });

  test(`the cleanup stops for a file in the folder of a submodule that is not initialised (${skill})`, (t) => {
    const lab = gitLab(t);
    lab.vendor();
    const dir = linked(lab);
    assert.strictEqual(stepThree(lab, dir, skill), "go on", "its folder is empty");
    lab.write({ "vendor/new.txt": "x\n" }, dir);
    assert.strictEqual(stepThree(lab, dir, skill), "stop");
    const { inside } = given(skill), run = runIn(lab, "", dir, "feat-a", skill), gone = run(inside.replace("<path>", "gone"));
    assert.strictEqual(run(inside).out, "left: vendor: no repo, but it holds new.txt\n", "not what git says of the worktree around it");
    assert.match(`${gone.code} ${gone.err}`, /^2 cannot check: /, "a worktree it cannot read is no worktree with nothing left");
  });

  test(`the cleanup finds a commit only a nested repo holds, however the path of the worktree is spelled (${skill})`, (t) => {
    const lab = gitLab(t), wrong = [], nested = path.join(lab.wt, "nested");
    lab.vendor();
    lab.sh("git init -q -b main nested && git -C nested -c protocol.file.allow=always submodule --quiet add --name deep ../../inner in/deep && git -C nested commit -qm a && git add nested && git commit -qm stray");
    for (const [name, made, spelled] of [
      ["upper and lower case", "CaseDir", (dir) => dir.replace("CaseDir", "casedir")],
      ["a composed name of a decomposed folder", "jose\u0301", (dir) => dir.normalize("NFC")],
      ["a composed Hangul name", "한글".normalize("NFD"), (dir) => dir.normalize("NFC")],
      ["the data volume of macOS", "plain", (dir) => `/System/Volumes/Data${dir}`],
      ["a link", "target", (dir) => { fs.symlinkSync(path.dirname(dir), path.join(lab.root, "link")); return path.join(lab.root, "link/wt"); }],
    ]) {
      const dir = path.join(lab.root, made, "wt"), other = spelled(dir);
      fs.mkdirSync(path.dirname(dir));
      const at = lab.sh(`rm -f ../hub/handoff/*; git worktree prune; git branch -D feat-a; git worktree add -q -b feat-a "${dir}" && cd "${dir}" && git clone -q ${nested} nested && git -C nested -c protocol.file.allow=always submodule --quiet update --init`);
      assert.strictEqual(at.code, 0, at.err);
      assert.notStrictEqual(other, dir);
      const did = [stepThree(lab, other, skill)];
      lab.sh("git -C nested/in/deep commit -q --allow-empty -m own && git -C nested commit -qam own && git commit -qam own", dir);
      did.push(stepThree(lab, other, skill), runIn(lab, "", other, "feat-a", skill)(given(skill).inside).out);
      const line = (repo) => `left: ${repo}: 1 commit(s) on no remote branch\n`;
      if (JSON.stringify(did) !== JSON.stringify(["go on", "stop", line("nested") + line("nested/deep")])) wrong.push([name, ...did]);
      fs.rmSync(path.dirname(dir), { recursive: true });
    }
    assert.deepStrictEqual(wrong, []);
  });

  test(`the cleanup says that a submodule it stops for is a shallow clone (${skill})`, (t) => {
    const lab = gitLab(t);
    lab.vendor();
    lab.sh("git commit -q --allow-empty -m later", path.join(lab.root, "lib"));
    lab.sh(`git config submodule.vendor.url file://${lab.root}/lib`);
    const dir = linked(lab), made = lab.sh("git -c protocol.file.allow=always submodule --quiet update --init --depth 1", dir);
    assert.strictEqual(made.code, 0, made.err);
    assert.strictEqual(stepThree(lab, dir, skill), "stop");
    assert.strictEqual(runIn(lab, "", dir, "feat-a", skill)(given(skill).inside).out, "left: vendor: 1 commit(s) on no remote branch (a shallow clone)\n");
  });

  test(`the cleanup stops when git cannot look into a folder of a submodule (${skill})`, (t) => {
    const lab = gitLab(t), dir = linked(lab), closed = path.join(dir, "vendor/closed");
    lab.vendor();
    lab.sh("git merge -q main && git -c protocol.file.allow=always submodule --quiet update --init", dir);
    assert.strictEqual(stepThree(lab, dir, skill), "go on");
    fs.mkdirSync(closed, { mode: 0 });
    const did = stepThree(lab, dir, skill), { out } = runIn(lab, "", dir, "feat-a", skill)(given(skill).inside);
    fs.chmodSync(closed, 0o755); // so that the lab can be removed
    assert.strictEqual(did, "stop");
    assert.match(out, /^left: vendor: cannot check: warning: could not open directory 'closed\/'/);
  });

  test(`the cleanup says when a clean worktree with a submodule is removed with --force (${skill})`, (t) => {
    const lab = gitLab(t);
    lab.vendor();
    const dir = linked(lab);
    lab.sh("git -c protocol.file.allow=always submodule --quiet update --init", dir);
    assert.strictEqual(stepThree(lab, dir, skill), "go on");
    const refused = lab.sh(`git worktree remove ${dir}`).err.trim().replace("fatal: ", "");
    const four = refs(skill)("cleanup.md").match(/^4\. \*\*Worktree\.\*\* [\s\S]*?(?=^5\. )/m)[0];
    assert.ok(four.includes(`\`${refused}\``), `step 4 names git's refusal: ${refused}`);
    assert.strictEqual(lab.sh(`git worktree remove --force ${dir}`).code, 0);
  });
}

test("the leftover patch of the cleanup gives back the identical tree under any git setting", (t) => {
  assert.deepStrictEqual(lost(t, (lab, run) => { run(cmd.leftover); clear(lab); }, next), []);
});

test("the cleanup saves the work without the allow list files, ignored or not, and never with -f", (t) => {
  for (const ignore of ["", "**/.claude/settings.local.json\n", ".claude/\n", ".codex/\n", ".claude/\n.codex/\n.env\n"]) {
    const lab = gitLab(t), run = runIn(lab);
    lab.write({ "git/ignore": ignore }, lab.root);
    lab.work();
    const before = lab.tree();
    lab.write({ ...OWN, ...(ignore.includes(".env") ? { ".env": "secret\n" } : {}) });
    const r = run(cmd.leftover);
    assert.strictEqual(r.code, 0, `ignored: ${JSON.stringify(ignore)}: ${r.err}`);
    next(lab, run);
    assert.strictEqual(lab.tree(), before, `ignored: ${JSON.stringify(ignore)}`);
  }
  for (const c of commands(text.cleanup)) assert.doesNotMatch(c, / (-f|--force)\b/);
  assert.match(text.cleanup, /[Nn]ever add `-f`/);
});

test("each patch has the name other steps look for", () => {
  assert.match(text.two, /`<hub>\/handoff\/<next-branch-slug>\.patch`/);
  assert.match(text.four, /`<hub>\/handoff\/<branch-slug>-aside-<n>\.patch` as `<aside>`, a new n each time/);
  assert.match(text.cleanup, /`<hub>\/handoff\/<branch-slug>-leftover\.patch`/);
});

test("every place that brings a patch back gives the command of rule 2, at the root, where git apply skips nothing", () => {
  assert.ok(text.task.includes(`\`${cmd.apply.replace("<patch>", "<hub>/handoff/<branch-slug>.patch")}\``), text.task);
  assert.ok(commands(text.cleanup).includes(cmd.apply), "cleanup.md, step 3");
  for (const where of ["two", "four", "fourteen", "cleanup"]) assert.match(text[where], /at the root of (its|your|a) worktree/, where);
});

test("a worker that stashed under the old rule 4 takes back its own entry", () => {
  assert.match(text.four, /stashed before this rule reached you: `git stash pop stash@\{<n>\}`, the entry `git stash list` shows for your branch/);
});

test("Canary gives the same commands", () => {
  const { text: _, ...canary } = given("canary/skills/hub");
  assert.deepStrictEqual(canary, cmd);
});
