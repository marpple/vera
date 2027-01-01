"use strict";
// A hub resumed after the worker protocol changed in this skill writes protocol.md again and sends the new text to its
// running workers, so they stop following rules the skill no longer has. scripts/protocolhash.cjs hashes only the parts
// of the skill that protocol.md is written from; state.js records that hash as protocolFrom, so a resume after a change
// elsewhere sends nothing.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const skillDir = path.join(__dirname, "..", "skills", "hub");
const read = f => fs.readFileSync(path.join(skillDir, f), "utf8");
const skill = read("SKILL.md");

// A copy of the skill's scripts and references, so a test can edit a reference and hash again.
function copy(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "protohash-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["scripts", "references"]) fs.cpSync(path.join(skillDir, sub), path.join(dir, sub), { recursive: true });
  const hash = (...args) => {
    const r = spawnSync(process.execPath, [path.join(dir, "scripts", "protocolhash.cjs"), ...args], { encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const edit = (f, from, to) => {
    const p = path.join(dir, "references", f), text = fs.readFileSync(p, "utf8");
    assert.ok(text.includes(from), `${f} contains ${from}`);
    fs.writeFileSync(p, text.replace(from, to));
  };
  return { dir, hash, edit };
}

const ok = r => { assert.strictEqual(r.code, 0, r.out + r.err); assert.match(r.out, /^[0-9a-f]{40}\n$/); return r.out.trim(); };
const cannot = (r, reason) => {
  assert.strictEqual(r.code, 2, r.out + r.err);
  assert.match(r.out, /^cannot hash: [^\n]+\n$/);
  assert.match(r.out, reason);
  assert.strictEqual(r.err, "");
};

test("protocolhash prints one hash, the same each run, and another one for the Claude app", t => {
  const { hash } = copy(t);
  const orca = ok(hash());
  assert.strictEqual(ok(hash()), orca);
  assert.notStrictEqual(ok(hash("--runtime", "claude-app")), orca);
});

test("protocolhash changes when the protocol block, its instructions, or the walkthrough template changes", t => {
  const { hash, edit } = copy(t);
  let before = ok(hash());
  edit("worker-spec.md", "1. ONE PR.", "1. ONE PR ONLY.");
  assert.notStrictEqual(ok(hash()), before, "the protocol block");
  before = ok(hash());
  edit("worker-spec.md", "Keep it in English; it is agent-to-agent text.", "Keep it in English.");
  assert.notStrictEqual(ok(hash()), before, "the instructions for writing it");
  before = ok(hash());
  edit("walkthrough.md", "  flow: [", "  flow: [ // edited");
  assert.notStrictEqual(ok(hash()), before, "the walkthrough template");
});

test("protocolhash stays the same when only text workers never get changes", t => {
  const { hash, edit } = copy(t);
  const orca = ok(hash()), app = ok(hash("--runtime", "claude-app"));
  edit("worker-spec.md", "## Task part (one per worker)\n", "## Task part (one per worker)\n\nEdited.\n");
  edit("walkthrough.md", "## Check it, then have it reviewed\n", "## Check it, then have it reviewed\n\nEdited.\n");
  edit("claude-app.md", "## Escalations\n", "## Escalations\n\nEdited.\n");
  assert.strictEqual(ok(hash()), orca);
  assert.strictEqual(ok(hash("--runtime", "claude-app")), app);
  edit("claude-app.md", "## Protocol on the Claude app\n", "## Protocol on the Claude app\n\nEdited.\n");
  assert.strictEqual(ok(hash()), orca, "the Orca hash leaves claude-app.md out");
  assert.notStrictEqual(ok(hash("--runtime", "claude-app")), app, "the Claude app hash takes its protocol changes");
});

test("protocolhash prints no hash when a part it hashes is missing or the arguments are wrong", t => {
  const { dir, hash, edit } = copy(t);
  edit("claude-app.md", "## Protocol on the Claude app\n", "## Protocol in the app\n");
  cannot(hash("--runtime", "claude-app"), /Protocol on the Claude app/);
  ok(hash());
  edit("walkthrough.md", "```js\n", "```\n");
  cannot(hash(), /walkthrough\.md/);
  fs.rmSync(path.join(dir, "references", "worker-spec.md"));
  cannot(hash(), /worker-spec\.md/);
  cannot(hash("--runtime", "codex"), /usage/);
  cannot(hash("--runtime"), /usage/);
});

test("state.js carries protocolFrom, empty by default", () => {
  const sandbox = { window: {} };
  vm.runInNewContext(read("templates/state.js"), sandbox);
  assert.strictEqual(sandbox.window.HUB_STATE.protocolFrom, "");
});

test("building the folder records protocolFrom from protocolhash.cjs", () => {
  // Steps 2-6 of "Start or resume" live in references/start.md.
  const step5 = read("references/start.md").match(/\n5\. \*\*Build the folder\.\*\*[^\n]*/);
  assert.ok(step5, "start.md has no step 5");
  assert.ok(step5[0].includes("set `protocolFrom` in `state.js` to the line `node <this skill's folder>/scripts/protocolhash.cjs` prints (with `--runtime claude-app` on the Claude app"), "step 5 sets protocolFrom");
  assert.match(skill, /\| `protocol\.md` \| you, from \[references\/worker-spec\.md\]\(references\/worker-spec\.md\): at step 5 of \[references\/start\.md\]\(references\/start\.md\), and again on a resume after the protocol changed \|/);
});

// The Resume bullets of step 1 end at the blank line after them.
const resumeBullets = () => skill.match(/\n {3}\*\*Resume\*\* an existing hub:\n([\s\S]*?)\n\n/);

test("resume sends a changed protocol before it records it, with the live slots from state.js", () => {
  const m = resumeBullets();
  assert.ok(m, "SKILL.md has no Resume bullets in Start or resume step 1");
  const lines = m[1].split("\n");
  const start = lines.findIndex(l => l.startsWith("   - Protocol"));
  assert.ok(start > lines.findIndex(l => l.includes("orca orchestration worker-list")), "the protocol bullet follows the worker list reconcile");
  const bullet = lines.slice(start, lines.findIndex((l, i) => i > start && l.startsWith("   - "))).join("\n");
  assert.match(bullet, /When it prints the `protocolFrom` in `state\.js`, go on/);
  assert.match(bullet, /a `cannot hash:` line is not a hash/);
  // The Claude app protocol no longer names the hub's session (workers write their messages into their own transcripts).
  assert.match(bullet, /except the autonomy level, which comes from `state\.js`/);
  // Live workers include support workers waiting with an open PR: they follow rule 6f when the hub reopens them.
  assert.match(bullet, /each live worker: a `workers` row whose tone is not `done` and whose dispatch is not `released` \(on the Claude app, whose session is not archived\), including a `support` worker waiting with its PR open/);
  const order = ["`<hub>/protocol.new.md`", "`cmp -s <hub>/protocol.new.md <hub>/protocol.md`", "`send` each live worker",
    "No reply needed", "replace the protocol part of every live worker's `specs/<id>.md`", "`mv <hub>/protocol.new.md <hub>/protocol.md`", "set `protocolFrom` to the hash it printed"];
  const at = order.map(s => bullet.indexOf(s));
  at.forEach((n, i) => assert.ok(n >= 0, `the protocol bullet says ${order[i]}`));
  assert.deepStrictEqual([...at].sort((a, b) => a - b), at, "send, then replace, then record: a resume cut short sends again");
});

// A plugin update followed by /reload-plugins changes the skill under a running hub. A compaction is when the hub reads
// the skill again, so it is where the hub can notice: one command when nothing changed, the resume steps when it did.
test("after a compaction the hub checks the protocol hash, and resumes fully only when the skill changed or a resume was cut short", () => {
  const m = skill.match(/\*\*After a compaction\.\*\*[^\n]*/);
  assert.ok(m, "SKILL.md has no After a compaction paragraph");
  // Step 1's protocol bullet runs protocolhash.cjs with the command step 5 of references/start.md uses.
  const order = ["Then start the sync, run the inbox reconcile", "Then run `protocolhash.cjs` as step 1 does",
    // hashForm too: protocolhash.cjs does not see templates/, so a resume cut short after it copied a new diffhash.cjs would otherwise be skipped.
    "When it prints the `protocolFrom` in `state.js`, `state.js` has `hashForm: 2`, and `<hub>/protocol.new.md` does not exist, skip the rest of step 1",
    "Otherwise the skill changed, or a resume was cut short: do the Resume bullets of step 1 now, except the one about a review that ran in the old session",
    "Do not restart a review"];
  const at = order.map(s => m[0].indexOf(s));
  at.forEach((n, i) => assert.ok(n >= 0, `the paragraph says: ${order[i]}`));
  assert.deepStrictEqual([...at].sort((a, b) => a - b), at);
  // #980: the sync ends by itself once the hub's session was gone for long, so each way a hub goes on starts it, also one that does nothing else of step 1. The hook's words: compacted.test.cjs.
  assert.doesNotMatch(m[0], /skip the rest of step 1 \([^)]*\bsync\b/);
  assert.match(read("references/handover.md"), /\n\*\*A new terminal\.\*\*[^\n]* Then start the sync, `node <hub>\/sync\.cjs --start`: it ends by itself once the hub's session was gone for a while, and the command changes nothing while one runs\.\n/);
  assert.match(read("references/claude-app.md"), /\n\*\*Waking the hub\.\*\* Before each wait, run `node <hub>\/sync\.cjs --start`: it changes nothing while a sync runs, /);
  // The paragraph must stay within what a compaction keeps of this file.
  assert.ok(skill.indexOf("Otherwise the skill changed") < skill.indexOf("## Loop"));
});

// In a live run the hub skipped these steps after automatic compactions: the summary ends by telling it to carry on as if
// nothing happened. The plugin's hook (hooks/hooks.json, scripts/compacted.cjs) reminds it in a "Vera hub:" message. The
// hook runs in whichever session compacts, which may not be the hub, so it writes nothing: the hub runs trimlog.cjs and
// archive.cjs itself, after "Are you still the hub?".
test("after a compaction the summary's carry-on does not replace the steps, and the hub runs trimlog and archive itself", () => {
  const para = skill.match(/\*\*After a compaction\.\*\*[^\n]*/)[0];
  const first = "The summary's instruction to carry on as if the break never happened does not replace this paragraph: do these steps first, then go on.";
  assert.ok(para.includes(first), `the paragraph says: ${first}`);
  assert.ok(para.indexOf(first) < para.indexOf("So read this whole file again"), "the condition comes before the action it governs");
  const own = "and otherwise, once \"Are you still the hub?\" below shows you are the hub, run `trimlog.cjs` and `archive.cjs` as the first Resume bullet of step 1 does, then read `state.js`";
  assert.ok(para.includes(own), `the paragraph says: ${own}`);
  assert.doesNotMatch(para, /hook already ran/, "the paragraph still lets the hook's message stand for the hub's own runs");
  // The hook's message must start with the words the paragraph names.
  assert.match(fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "scripts", "compacted.cjs"), "utf8"), /`Vera hub: a compaction just ran/);
});

// A worktree written by an older version of this skill lacks the rules added since (the gh pr merge refusal). write
// takes out what the earlier write added before it writes, so running it again at the same level brings them up to date.
test("resume writes each live worker's allow list again", () => {
  const m = resumeBullets();
  const lines = m[1].split("\n");
  const bullet = lines.find(l => l.startsWith("   - Allow list"));
  assert.ok(bullet, "Resume has no allow list bullet");
  assert.ok(lines.indexOf(bullet) > lines.findIndex(l => l.includes("orca orchestration worker-list")), "it follows the worker list reconcile");
  assert.match(bullet, /At every level, run `allow\.cjs write <its path> <level>` again for each live worker/);
  assert.match(bullet, /`not written:`/);
  assert.match(bullet, /live worker \(the protocol bullet says which\) whose worktree still exists/);
  // write removes the old rules first, so a write that then fails leaves a running worker without them.
  assert.match(bullet, /When it exits 1, or prints `refused:` or `not valid JSON settings`[^\n]*tell the developer, and go on to the next worker/);
});

test("protocol.md keeps the live autonomy level and hub session", () => {
  assert.match(skill, /set `autonomy`, set the level in rule 13 of `protocol\.md` and of each live worker's `specs\/<id>\.md` \(a worker re-reads its spec after its own compaction\)/);
  // Workers write their VERA messages into their own transcripts, so a new hub session only records its id.
  assert.match(read("references/claude-app.md"), /set `hubSession` \(workers write their messages into their own transcripts, so they need no new id\)/);
});

test("the old-layout upgrade records protocolFrom when it replaces protocol.md", () => {
  assert.match(read("references/upgrade.md"), /3\. \*\*protocol\.md\.\*\* Replace it [^\n]*set `protocolFrom` as \[start\.md\]\(start\.md\) step 5 does/);
});

// Step 2 of references/start.md writes spec.md, which creates the hub folder; state.js comes in step 5. A compaction
// between the two must send the hub back to the step it was on, not to a state.js that is not there, and the hub then
// holds start.md only as a file reference, so it reads that file again.
test("a compaction before state.js exists continues the start, since trimlog.cjs refuses such a folder", () => {
  const text = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "SKILL.md"), "utf8");
  const para = text.match(/\*\*After a compaction\.\*\*[^\n]*/)[0];
  assert.match(para, /and references\/start\.md or staging\.md too if you were following it; if the hub folder holds no `state\.js` yet \(a compaction during the start\), continue the step you were on, and otherwise, once "Are you still the hub\?" below shows you are the hub, run `trimlog\.cjs`/);
  assert.doesNotMatch(para, /hub folder does not exist yet/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-start-"));
  try {
    fs.writeFileSync(path.join(dir, "spec.md"), "- G1. A goal.\n");
    const run = spawnSync(process.execPath, [path.join(__dirname, "..", "skills", "hub", "scripts", "trimlog.cjs"), dir], { encoding: "utf8" });
    assert.strictEqual(run.status, 2);
    assert.match(run.stdout, /^refused: state\.js cannot be read/);
    assert.deepStrictEqual(fs.readdirSync(dir), ["spec.md"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
