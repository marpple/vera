"use strict";
// Keeps true: a `doctor` invocation of the hub skill starts no hub and goes to references/doctor.md, and that reference
// keeps the rules that make a report safe to act on: every change needs the developer's yes, a target is read before a
// delete is offered, a hub whose sync runs is never touched, and the check runs again at the end. README.md documents
// the command. It reads the instruction text; tests/doctor.test.cjs runs the script.
require("./git-env.cjs");
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const skill = read("skills", "hub", "SKILL.md");
const ref = read("skills", "hub", "references", "doctor.md");
const section = (text, heading) => { const at = text.indexOf(`\n${heading}\n`); assert.ok(at >= 0, heading); const rest = text.slice(at + heading.length + 2); const end = rest.search(/\n#{1,3} /); return end < 0 ? rest : rest.slice(0, end); };

test("SKILL.md sends a doctor invocation to the reference before the steps of a start or a resume", () => {
  const start = section(skill, "## Start or resume");
  const at = start.indexOf("**`doctor` alone after the name** (`/vera:hub doctor`). No hub starts or resumes: follow [references/doctor.md](references/doctor.md) and nothing below. A slug or a feature that holds the word is none.");
  assert.ok(at >= 0, "the sentence: only `doctor` alone is the check, so a hub named hub-doctor still starts");
  assert.ok(at < start.indexOf("1. **Find the hub.**"), "it comes before step 1, which would look for a hub to resume");
  assert.strictEqual(skill.split("references/doctor.md").length - 1, 2, "no step of a hub run sends the hub to the reference");
});

test("the reference starts no hub, and names the script and the roots it is given", () => {
  assert.match(ref, /It starts and resumes no hub: run no preflight, no `findhub\.cjs`, build no `state\.js`/);
  assert.match(ref, /never apply step 4 to your own hub folder/);
  assert.match(ref, /It installs, repairs, moves and deletes nothing, so every change below is yours to make, and each one needs the developer's yes\./);
  const roots = section(ref, "## 1. Find the hub roots");
  assert.match(roots, /`orca worktree list --json`/);
  assert.match(roots, /\.vera\/workspaces\/<repo>\/_hub\//);
  assert.match(roots, /a hub in a root you did not pass is not checked/);
  assert.match(section(ref, "## 2. Run the check"), /`node <this skill's folder>\/scripts\/doctor\.cjs <root>\.\.\.`/);
  assert.match(section(ref, "## 2. Run the check"), /A `note:` that names `prune\.cjs` is always worth one: go on to step 3, whatever the first line says\./);
  assert.match(section(ref, "## 2. Run the check"), /Exit 1 means at least one `problem:` line, not that the run failed/);
});

test("every kind of line the script prints has a group in the reference", () => {
  const groups = section(ref, "## 3. Sort the lines");
  for (const name of ["One right answer", "The developer's call", "Something is broken", "Nothing to do now"]) assert.ok(groups.includes(`| ${name} |`), name);
  for (const kind of ["An install behind the latest version", "a plugin from another marketplace", "this copy behind an install that is current", "An open hub that was left", "an open hub whose items are all merged",
    "a hub prepared and not started", "a closed hub whose sync runs or whose workers' worktrees are still there", "only `state.good.js` left", "a folder or a file that is no hub",
    "cannot be read as data", "cannot be reached", "Copies of the templates", "an older layout", "a closed hub's folder over the size limit", "a folder over the size limit whose line names no command", "the sync of a hub that closed a moment ago", "a folder with a project's stages as Plannotator showed them", "what could not be looked up"]) assert.ok(groups.includes(kind), kind);
  // The words the script uses for each state: a line the reference has no place for would be dropped in silence.
  const src = read("skills", "hub", "scripts", "doctor.cjs");
  for (const said of ["is out:", "comes from another marketplace", "is installed on this machine", "every one of its", "no sync runs", "whose worktree is gone", "its sync still runs", "the hub closed a moment ago", "still there",
    "a saved copy is left", "has not started", "it is no hub folder", "this is neither", "cannot be listed", "cannot be reached", "it is a hub folder itself", "older version of this skill", "copied from this skill's templates", "it holds ${", "it holds approvals/ alone"]) assert.ok(src.includes(said), `doctor.cjs says: ${said}`);
});

test("nothing is deleted on the script's line alone", () => {
  const ask = section(ref, "## 4. Ask about each hub that is the developer's call");
  assert.match(ask, /Before you offer a choice that deletes, read the target yourself and say what it holds/);
  assert.match(ask, /A hub of an older layout kept its specs, reviews and patches beside the hub folders/);
  assert.match(ask, /"Leave it as it is" is always among the choices\./);
  assert.match(ask, /Deleting the folder is a choice only for `spec\.md` with `ready\.md`\./);
  assert.match(ask, /With `taken\.md`, or `spec\.md` alone, a session may still be at it: ask the developer whether that session is open before anything else/);
  assert.match(ask, /once the developer said that no session still runs this hub/);
  assert.match(ask, /its project then reads the stage as not started/);
  assert.match(ask, /\| Closed, its folder over the size limit \| Delete what the developer names of what the line's command lists, by the rules of step 6 of \[cleanup\.md\]\(cleanup\.md\), "Closing the hub", and with `prune\.cjs --delete` alone\./);
  assert.match(ask, /For a closed hub's large folder: what the line's command prints\./);
  assert.match(ask, /First find whose it is now: a later hub or the developer may have taken the folder/);
  assert.match(ask, /Deleting it is a choice only after you named each item that is not merged, and each patch or bundle under `handoff\/`/);
  for (const rule of [
    "- Never touch an open hub whose sync runs:",
    "- No running sync does not show that a hub's session is gone.",
    "- Never delete on the script's line alone, and never several folders with one command: one path you looked at per `rm -r`, never `rm -rf`, and never a path you built from a pattern. Inside a closed hub's folder that stays, nothing is deleted with `rm`, only with `prune.cjs --delete` and the names the developer gave.",
    "- A yes to one hub is not a yes to the next. A yes to \"delete what is finished\" does not cover a hub with an item that is not merged.",
    "- A hub folder is the only copy of its record:",
    "- You resume no hub in this session.",
  ]) assert.ok(ask.includes(rule), rule);
  assert.match(section(ref, "## 5. Run it again"), /Run the same command again and tell the developer what is left, and why each remaining line stays/);
});

test("the reference's links lead to sections that exist", () => {
  const refs = path.join(ROOT, "skills", "hub", "references");
  for (const [file, heading] of [["cleanup.md", "Closing the hub"], ["handover.md", "One hub session at a time"], ["staging.md", "The project file"], ["handover.md", "A handover that was cut short"], ["handover.md", "Launching the session"], ["update.md", "After the update"], ["claude-app.md", "Hub folder"], ["dashboard.md", "state.good.js"]]) {
    assert.ok(ref.includes(`[${file}](${file}), "${heading}"`), `${file}, "${heading}" is cited`);
    assert.match(fs.readFileSync(path.join(refs, file), "utf8"), new RegExp(`^#{2,4} .*${heading.replace(/[.]/g, "\\.")}`, "m"), `${file} has "${heading}"`);
  }
});

test("README documents the command, what it reports, and that it deletes only on a yes", () => {
  const readme = section(read("README.md"), "### Check your installs and hub folders");
  assert.match(readme, /`\/vera:hub doctor` \(`\$vera:hub doctor` in Codex\) checks the Vera of your machine and starts no hub\./);
  assert.match(readme, /it changes nothing on its own/);
  assert.match(readme, /deletes one only after you said yes to that folder\. It never touches a hub whose live sync runs\./);
  assert.match(readme, /`node <the skill's folder>\/scripts\/doctor\.cjs <hub root>\.\.\.`/);
  assert.match(read("skills", "AGENTS.md"), /\| `doctor\.md` \| the developer invokes the skill with `doctor`:.*No hub run reads it \|/);
  assert.match(read("skills", "AGENTS.md"), /`references\/doctor\.md` runs it and decides nothing from its lines alone\./);
});
