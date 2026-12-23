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
const commands = (text) => [...text.matchAll(/`((?:git|test) [^`]+)`/g)].map((m) => m[1]);
// What each place gives. Where it gives several commands, a test runs each of them whether or not the one before failed:
// only an && inside a command holds anything back.
function given(skill) {
  const spec = refs(skill)("worker-spec.md");
  const rule = (n) => spec.match(new RegExp(`^${n}\\. [\\s\\S]*?(?=^(?:${n + 1}\\. |\`\`\`))`, "m"))[0];
  const cleanup = refs(skill)("cleanup.md").split("\n").find((l) => l.startsWith("3. **Uncommitted work.**"));
  const [two, four, fourteen, three] = [rule(2), rule(4), rule(14), cleanup].map(commands);
  return {
    text: { two: rule(2), four: rule(4), cleanup, task: spec.split("\n").find((l) => l.startsWith("<If continuing a split:>")) },
    handoff: two.filter((c) => !c.startsWith("git apply")), apply: two.find((c) => c.startsWith("git apply")),
    aside: four.find((c) => c.includes("<files>")), back: four.find((c) => /^git (apply|stash pop)/.test(c)),
    split: fourteen.filter((c) => c.includes("--cached --binary") || c.startsWith("git apply -R")),
    status: three[0], leftover: three[1],
  };
}
const { text, ...cmd } = given("skills/hub");
// Runs a command of the text with its <slots> filled in.
const runIn = (lab, files = "app.txt book.nb src/new.txt", dir = lab.wt, branch = "feat-a") => (command) => {
  const slots = { path: dir, files, patch: `${lab.hub}/handoff/feat-next.patch`, aside: `${lab.hub}/handoff/${branch}-aside-1.patch` };
  return lab.sh(command.replace(/<([^<>]+)>/g, (slot, name) => slots[name] || assert.fail(`${command}: no value for ${slot}`)), dir);
};
const clear = (lab) => lab.sh("git reset -q --hard HEAD && git clean -fdxq");
const back = (lab, run) => run(cmd.back);
const next = (lab, run) => { clear(lab); run(cmd.apply); }; // the next worker starts in a clean worktree
// The settings of GIT_SETTINGS under which `save` clears nothing, or `restore` does not give back the tree the work had.
function lost(t, save, restore) {
  const lab = gitLab(t), run = runIn(lab);
  return Object.keys(GIT_SETTINGS).filter((name) => {
    lab.use("no setting");
    clear(lab);
    for (const f of fs.readdirSync(path.join(lab.hub, "handoff"))) fs.rmSync(path.join(lab.hub, "handoff", f));
    lab.work();
    const before = lab.tree();
    lab.use(name);
    save(lab, run);
    const cleared = lab.tree() !== before;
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

test("the cleanup finds a new file that git status does not show under the user's settings", (t) => {
  const lab = gitLab(t);
  lab.write({ "src/new.txt": "new\n" });
  lab.use("status.showUntrackedFiles=no");
  assert.strictEqual(runIn(lab)(cmd.status).out, "?? src/new.txt\n");
});

test("the leftover patch of the cleanup gives back the identical tree under any git setting", (t) => {
  assert.deepStrictEqual(lost(t, (lab, run) => { run(cmd.leftover); clear(lab); }, next), []);
});

test("the cleanup saves the work without the allow list files, ignored or not, and never with -f", (t) => {
  const own = { ".claude/settings.local.json": "{}\n", ".codex/rules/vera-hub.rules": "x\n" };
  for (const ignore of ["", "**/.claude/settings.local.json\n", ".claude/\n", ".codex/\n", ".claude/\n.codex/\n.env\n"]) {
    const lab = gitLab(t), run = runIn(lab);
    lab.write({ "git/ignore": ignore }, lab.root);
    lab.work();
    const before = lab.tree();
    lab.write({ ...own, ...(ignore.includes(".env") ? { ".env": "secret\n" } : {}) });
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
