// Keeps the handover rules true: the session that discussed a feature prepares the hub and a fresh session runs it, what that
// session needs is on disk, one session takes the hub, a cut-short handover can go on, and the tree follows the hub's workspace.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const hub = path.join(__dirname, "..", "skills", "hub");
const read = f => fs.readFileSync(path.join(hub, f), "utf8");
const handover = () => read("references/handover.md");
const section = (text, title) => {
  const at = text.indexOf(`\n## ${title}\n`);
  assert.ok(at >= 0, `no "## ${title}" section`);
  return text.slice(at + 1).split("\n## ")[0];
};
const skillStep1 = () => read("SKILL.md").split("\n").find(l => l.startsWith("1. **Find the hub.**"));

test("a new hub is handed over after the spec is confirmed and before anything runs", () => {
  const start = read("references/start.md");
  const at = start.indexOf("**Hand over here.**");
  assert.ok(at > start.indexOf("\n3. **Confirm the spec"), "the handover comes after step 3");
  assert.ok(at < start.indexOf("\n4. **Plan items**"), "the handover comes before step 4");
  assert.match(start.slice(at).split("\n")[0], /\[handover\.md\]\(handover\.md\)/);
  assert.match(handover(), /It makes no plan, no Run, and no `state\.js`, and starts no sync and no worker/);
  assert.match(read("SKILL.md"), /a fresh session then runs the hub \(references\/handover\.md\)/);
});

test("a start that is taken up again asks only the subjects that spec.md does not answer", () => {
  assert.match(section(handover(), "A handover that was cut short"), /go on here with step 3 of \[start\.md\]\(start\.md\), telling them what `spec\.md` does not say: ask by its subjects, without what `spec\.md` already answers\./);
  assert.match(section(handover(), "Taking the hub"), /Do not repeat steps 2 and 3: the developer confirmed the spec\./);
});

test("a fresh session, a resume, a taken handover, and a later stage do not hand over", () => {
  const who = section(handover(), "Who hands over");
  assert.match(who, /^\| A new hub, and this conversation held anything before the developer invoked this skill[^|]*\| Prepare it, then hand it over/m);
  assert.match(who, /^\| A new hub, and the invocation is the first message of this session \| Stay/m);
  assert.match(who, /^\| You took a handover, or you resumed a hub that has a `state\.js` \| Stay/m);
  assert.match(who, /^\| A later stage of a project \| Stay/m);
  assert.match(who, /^\| The developer wants the hub in this session \| Stay/m);
  // The first row that fits decides, so every reason to stay stands above the row that hands over.
  assert.match(who, /The first row that fits decides/);
  assert.ok(who.lastIndexOf("| Stay") < who.indexOf("| Prepare it, then hand it over"));
});

test("spec.md carries the standing choices and the notes for the plan, kept true while the hub runs", () => {
  const step2 = read("references/start.md").split("\n").find(l => l.startsWith("2. **Read the repo"));
  assert.match(step2, /standing choices \(S1…/);
  assert.match(step2, /notes for the plan \(H1…/);
  assert.match(read("references/start.md"), /the hub runs in a fresh session that you open/);
  assert.match(section(handover(), "Preparing the hub"), /Read `spec\.md` as someone who saw none of this conversation/);
  assert.match(read("SKILL.md"), /^\| `spec\.md` \|[^\n]*notes for the plan/m);
});

test("the launch runs where the hub can, is checked, and ends in a line the developer can type", () => {
  const launch = section(handover(), "Launching the session");
  assert.match(launch, /`orca agent launch --agent <agent> --worktree path:<workspace> --focus --prompt '<invocation>' --json`/);
  assert.match(launch, /`\$vera:hub <slug>`/);
  assert.match(launch, /\[claude-app\.md\]\(claude-app\.md\), "Handing the hub over"/);
  assert.match(launch, /A launch that reports success is not a hub/);
  assert.match(launch, /give the developer the exact line to type/);
  const app = section(read("references/claude-app.md"), "Handing the hub over");
  assert.match(app, /`mcp__ccd_session__start_session`/);
  assert.match(app, /^\| `use_worktree` \| `false`/m);
});

test("one session takes the hub: the take command succeeds once and fails for everyone after", () => {
  const take = section(handover(), "Taking the hub").match(/`(mv <hub>\/ready\.md <hub>\/taken\.md)`/);
  assert.ok(take, "no take command");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-handover-"));
  try {
    fs.writeFileSync(path.join(dir, "ready.md"), "x\n");
    const run = () => spawnSync("sh", ["-c", take[1].replaceAll("<hub>", `'${dir}'`)], { encoding: "utf8" }).status;
    assert.strictEqual(run(), 0);
    assert.notStrictEqual(run(), 0);
    assert.deepStrictEqual(fs.readdirSync(dir), ["taken.md"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a handover that was cut short goes on from the files", () => {
  const cut = section(handover(), "A handover that was cut short");
  assert.match(cut, /^\| `spec\.md` and `ready\.md` \|/m);
  assert.match(cut, /^\| `spec\.md` and `taken\.md` \|[^\n]*ask the developer/m);
  // A later stage whose start ended early still has its deploy waits to confirm, so it goes back to staging.md.
  assert.match(cut, /^\| `spec\.md` alone, its first line `Project:` \|[^\n]*still open[^\n]*"Starting a stage", from its step 2/m);
  // "Starting a stage" would write over a spec that another session prepared and the developer confirmed.
  assert.match(read("references/staging.md"), /^1\. When the stage's folder already holds a `spec\.md`, do not write it again/m);
  assert.match(cut, /^\| `spec\.md` alone otherwise \|/m);
  // findhub.cjs prints such a folder (a `spec.md` and neither state file) as `prepared:`.
  assert.match(skillStep1(), /count each `prepared:` line too, and ask about it even when it is the only one/);
  assert.match(skillStep1(), /\[references\/handover\.md\]\(references\/handover\.md\)/);
});

test("a session that is not the hub any more changes nothing, and checks it before run-use", () => {
  const one = section(handover(), "One hub session at a time");
  assert.match(one, /`orca orchestration run-current --json`/);
  assert.match(one, /write nothing in the hub folder/);
  assert.match(one, /Other work the developer asks for in that session is not affected/);
  const para = read("SKILL.md").match(/\*\*Are you still the hub\?\*\*[^\n]*/);
  assert.ok(para, "SKILL.md does not ask");
  assert.match(para[0], /Once `state\.js` exists/);
  assert.match(para[0], /after a compaction, before the steps of the paragraph above/);
  // A real hub that knew the rule still recorded an approval first, so the check is also a line of the command it runs.
  assert.match(read("SKILL.md"), /\*\*When the answer comes\*\*[^\n]*first line of the command[^\n]*`orca orchestration run-current --json \| grep -q '<runId>' \|\| \{ echo 'not the hub: change nothing'; exit 1; \}`/);
  // #533: the check passes in a terminal the Run does not name, and only a session it shows as the hub binds the Run again.
  assert.match(para[0], /When it prints it, your terminal may still be a new one: "A new terminal" there\.$/);
  const fresh = handover().match(/\n\*\*A new terminal\.\*\*[^\n]*/);
  assert.ok(fresh, "handover.md does not say what a new terminal needs");
  assert.match(fresh[0], /So when the check shows you are the hub, run `orca orchestration run-show --id <runId> --full --json \| grep -q "\$ORCA_TERMINAL_HANDLE" \|\| orca orchestration run-use --id <runId>`/);
  assert.match(fresh[0], /never run it in a session the check does not show as the hub/);
  // An open question holds the turn, so another session can take the hub before the answer comes.
  assert.match(para[0], /or as the answer to a question you had open, before you act on it/);
  assert.match(para[0], /"One hub session at a time"/);
  // On the Claude app an id that is not hubSession stops the session after a compaction: it never takes the hub back there.
  assert.match(section(read("references/claude-app.md"), "Resume"), /skip step 1\. An id from `get_session` that is not `hubSession` means that another session resumed the hub: stop/);
  const skill = read("SKILL.md");
  // Past the first 15,000 characters a compaction may drop it (tests/skill-text.test.cjs, the compaction paragraph).
  assert.ok(skill.indexOf(para[0]) + para[0].length < 15000);
});

test("a resume from another workspace moves the tree, and gives the old parent its name back first", () => {
  const move = section(handover(), "When the hub's workspace changes");
  assert.match(move, /`orca worktree current --json`/);
  const order = ["1. Give the old parent back", "2. Record and rename the new parent", "3. Re-parent"].map(s => move.indexOf(s));
  assert.ok(order.every(i => i >= 0), `a step is missing: ${order}`);
  assert.deepStrictEqual([...order].sort((a, b) => a - b), order);
  assert.match(move, /a worker's worktree/);
  // cleanup.md's step also closes the hub, which a move must not do.
  assert.match(move, /do not set `closed`/);
  const sidebar = read("SKILL.md").split("\n").find(l => l.startsWith("   - Sidebar, after the worker list"));
  assert.match(sidebar, /"When the hub's workspace changes"/);
});

test("stage 1 is handed over like any new hub, and a later stage starts in a new session of its own", () => {
  const s = read("references/staging.md");
  assert.match(s, /Stage 1 starts in the session that cut the project, once the developer confirms the stages: that session prepares it and hands it over \(\[handover\.md\]\(handover\.md\)\)/);
  assert.match(s, /Notes for the plan H go by the stage's row too/);
  assert.match(s, /Start every later stage only in a new session: the developer opens it, or you open it for them when they ask/);
});

// #537: a hub that stopped on a usage limit went on in a session Orca opened again. A worker it reopened never got its task, its
// reviewers failed on the limited model, and the skill's folder was another account's. The rules are in one place, which the
// paragraph about a new terminal leads to.
test("after a usage limit the hub finds this skill's folder again, checks a send that reopened a worker, and starts a stopped reviewer again", () => {
  const text = handover(), limit = section(text, "After a usage limit");
  assert.match(text, /\n\*\*A new terminal\.\*\*[^\n]*\n\n[^\n]*what arrived while the session was closed waits there\. Then "After a usage limit" below\.\n/);
  assert.match(limit, /The stop loses nothing/);
  assert.match(limit, /Take the folder from this session: the hook's message names `SKILL\.md` in it, and so does the invocation of the skill\. Run no script of this skill by a path from before the stop\./);
  assert.match(limit, /`delivery` `reopened` and the warning `turn_start_unobserved`[^\n]*Do not send again at once\. Write a `lookAgain` two minutes on/);
  assert.match(limit, /A session at an empty prompt with no turn since the send, or an `escalation` with `stopReason: needs-input` for that dispatch: it never got it\. Send the same text once more/);
  assert.match(limit, /It did not fail at the work\. A worker keeps its model and gets no replacement/);
  assert.match(limit, /start its round again with the same `reviewRound`, on the model that \[worker-model\.md\]\(worker-model\.md\), "The reviewer", gives for a limited one/);
  const model = read("references/worker-model.md");
  assert.match(model, /\n- A reviewer whose model reached a usage limit[^\n]*the nearest family that is not limited: one up when the agent offers it, else one down, at the same effort\. This is no step/);
  assert.match(model, /With no family within one step, start none: write a `lookAgain` for the time the error gives for the reset, or 30 minutes on when it gives none/);
});
