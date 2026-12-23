"use strict";
// The commands the instructions give to save, set aside, and bring back uncommitted work, taken out of the text and run in a
// temp repo. They run right before the original is deleted, so they give back the identical tree whatever the user's git
// settings say, and when the patch cannot be written they leave the original where it is.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { GIT_SETTINGS, gitLab } = require("./helpers.cjs");

const refs = (skill) => (f) => fs.readFileSync(path.join(__dirname, "..", skill, "references", f), "utf8");
const commands = (text) => [...text.matchAll(/`((?:git|test|mv) [^`]+)`/g)].map((m) => m[1]);
// What each place gives. Where it gives several commands, a test runs each of them whether or not the one before failed:
// only an && inside a command holds anything back.
function given(skill) {
  const spec = refs(skill)("worker-spec.md");
  const rule = (n) => spec.match(new RegExp(`^${n}\\. [\\s\\S]*?(?=^(?:${n + 1}\\. |\`\`\`))`, "m"))[0];
  const cleanup = refs(skill)("cleanup.md").match(/^3\. \*\*Uncommitted work\.\*\* [\s\S]*?(?=^4\. )/m)[0];
  const [two, four, fourteen, three] = [rule(2), rule(4), rule(14), cleanup].map(commands);
  return {
    text: { two: rule(2), four: rule(4), cleanup, task: spec.split("\n").find((l) => l.startsWith("<If continuing a split:>")) },
    handoff: two.filter((c) => !c.startsWith("git apply")), apply: two.find((c) => c.startsWith("git apply")),
    aside: four.find((c) => c.includes("<files>")), back: four.find((c) => /^git (apply|stash pop)/.test(c)),
    split: fourteen.filter((c) => c.includes("--cached --binary") || c.startsWith("git apply -R")),
    status: three[0], leftover: three.find((c) => c.includes("--cached --binary")), older: three.find((c) => c.startsWith("mv ")),
    inside: three.find((c) => c.includes(" submodule ")),
  };
}
const { text, ...cmd } = given("skills/hub");
// Runs a command of the text with its <slots> filled in.
const runIn = (lab, files = "app.txt book.nb end.txt gone.txt logo.bin run.sh src", dir = lab.wt, branch = "feat-a") => (command) => {
  const slots = { path: dir, files, patch: `${lab.hub}/handoff/feat-next.patch`, aside: `${lab.hub}/handoff/${branch}-aside-1.patch`,
    hub: lab.hub, "branch-slug": branch, n: 1 };
  return lab.sh(command.replace(/<([^<>]+)>/g, (slot, name) => slots[name] || assert.fail(`${command}: no value for ${slot}`)), dir);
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

test("the split of rule 14 takes out what remains and gives it back under any git setting", (t) => {
  assert.deepStrictEqual(lost(t, (lab, run) => { lab.sh("git reset -q && git add -A"); cmd.split.forEach(run); }, next), []);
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
  assert.match(refs("skills/hub")("cleanup.md"), /only after step 3 saved the changes\. In a repo without submodules it is also right when step 3 printed nothing and `git -C <path> status --porcelain --untracked-files=all` lists only the two allow list files\./);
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
  lab.sh("git -C vendor checkout -q file.txt && git commit -qam moved");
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
  assert.match(text.cleanup, /Also when there was nothing to save[^.]* `git -C <path> submodule [^\n]* Stop before step 4[^.]* `Subproject commit`[^.]* `M` in the second column/);
});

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
  for (const where of ["two", "four", "cleanup"]) assert.match(text[where], /at the root of (its|your|a) worktree/, where);
});

test("a worker that stashed under the old rule 4 takes back its own entry", () => {
  assert.match(text.four, /stashed before this rule reached you: `git stash pop stash@\{<n>\}`, the entry `git stash list` shows for your branch/);
});

test("Canary gives the same commands", () => {
  const { text: _, ...canary } = given("canary/skills/hub");
  assert.deepStrictEqual(canary, cmd);
});
