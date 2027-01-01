"use strict";
// A hub in Codex works as one in Claude Code does (skills/hub/references/codex.md). Each rule here answers something
// measured on Codex 0.179.0: its question prompt is a deferred tool that its tool list does not show and that a setting
// allows outside Plan mode; exec returns after 30 s while the prompt still stands; spawn_agent hands a subagent the whole
// conversation by default; a subagent that ends starts no turn of a hub whose turn has ended; and what a command leaves
// behind with & ends with the command.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const codex = read("skills/hub/references/codex.md");
const section = name => { const m = codex.match(new RegExp(`\\n## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`)); assert.ok(m, `no section ${name}`); return m[1]; };

test("SKILL.md sends a hub in Codex to codex.md at the start and after every compaction", () => {
  const skill = read("skills/hub/SKILL.md");
  const runtime = skill.match(/\n## Runtime\n([\s\S]*?)(?=\n## )/)[1];
  assert.match(runtime, /\*\*In Codex\*\*, read \[references\/codex\.md\]\(references\/codex\.md\) now, and again after every compaction/);
  assert.match(skill, /\*\*On a runtime without AskUserQuestion\*\* \(in Codex, \[references\/codex\.md\]\(references\/codex\.md\), "Questions", comes first\)/);
  assert.match(read("skills/hub/references/review.md"), /in Codex, by \[codex\.md\]\(codex\.md\), "The reviewer", since its default hands the reviewer your conversation/);
});

test("in Codex every question is a prompt of its own that waits for the answer", () => {
  const q = section("Questions");
  assert.match(q, /ask with Codex's own prompt, `request_user_input`/);
  assert.match(q, /`request_user_input_async` is another tool: it only prints the question and returns at once, so do not ask with it\./);
  assert.match(q, /use it wherever the skill asks with AskUserQuestion, one question in each call, and the next one only after the answer\./);
  assert.match(q, /then the four subjects of \[start\.md\]\(start\.md\), step 3, in their order, each question in a prompt of its own whose `question` opens with the subject and its place\./);
  // The pragma must be the first line of the script, and the call one that exec accepts as JavaScript.
  const js = q.match(/```js\n(\/\/ @exec: [^\n]+)\n([\s\S]*?)```/);
  assert.deepStrictEqual(JSON.parse(js[1].slice("// @exec: ".length)), { yield_time_ms: 3600000 });
  assert.doesNotThrow(() => new (Object.getPrototypeOf(async function () {}).constructor)("tools", "text", js[2]));
  assert.match(js[2], /await tools\.message_user__request_user_input\(\{ questions: \[\{ id: "[a-z_]+", header: "[^"]{1,12}", question: /);
  assert.match(q, /An interrupted prompt \(`aborted by user`\) is no answer\./);
  // A hub got {"answers":{}} after 120 s, wrote "no answer, so the default" into its spec, and asked the next question (2026-12-23).
  assert.match(q, /closes by itself when the developer does not touch it for two minutes, and returns `\{"answers":\{\}\}`\. They were away: that is no answer, and no skipped one either, so no default of this skill applies to it/);
  assert.match(q, /Do not: record nothing and take no step that needs the answer\.[^\n]*ask that question in the message that ends your turn/);
  assert.match(q, /"None of the above" without a note is an unclear answer\./);
  // The setting is the developer's: changed only on their yes, and never through Plan mode.
  assert.match(q, /Never switch the session to Plan mode for it\./);
  assert.match(q, /Only on an explicit yes, run that command\./);
  assert.match(q, /`codex resume --last` in the same folder, which keeps this conversation/);
});

// Seen in the sandbox: Claude Code asked this in a prompt, and Codex only wrote it in the chat, as the step said "say so and stop".
// Seen in the sandbox: with `inherit = "core"` one hub read the handle out of another process itself, and another one stopped.
test("in Codex the terminal's handle comes from the preflight alone, and stands before every command", () => {
  const s = section("The terminal's handle");
  assert.match(s, /no_active_sender_terminal/);
  assert.match(s, /start every command of this hub with that export/);
  assert.match(s, /Take the handle from that line alone, never from a terminal list or another process/);
  assert.match(read("skills/hub/references/codex.md"), /with the export of "The terminal's handle" in front of its command/);
});

// Seen in the sandbox: a hub printed `r.answers`, got `undefined`, and asked the same question again.
test("the answer of Codex's prompt is printed whole", () => {
  assert.match(section("Questions"), /^text\(r\);$/m);
  assert.match(section("Questions"), /`r` is a string that holds JSON, not an object\. Print it whole/);
});

test("whether a small feature needs a hub is a question in both agents", () => {
  assert.match(read("skills/hub/SKILL.md"), /\*\*Say so and ask\*\* when it is one PR[^\n]*ask with AskUserQuestion: do the work directly in this session[^\n]*or run a hub anyway\. Start a hub only on that answer\./);
  assert.match(section("Questions"), /At the start that means whether a small feature needs a hub at all,/);
});

test("in Codex a reviewer starts without the hub's conversation, and its verdict reaches the hub", () => {
  const r = section("The reviewer");
  assert.match(r, /\| `fork_turns` \| `"none"`, always\./);
  assert.match(r, /\| `model`, `reasoning_effort` \| your choice by \[worker-model\.md\]\(worker-model\.md\), "The reviewer"/);
  assert.match(r, /orca orchestration send --to run:<runId> --type question --subject "<id>: review done"/);
  assert.match(r, /It comes a moment before the answer, so when the answer is not in your conversation yet, call `wait_agent` first\./);
  assert.match(r, /do not end your turn while a reviewer runs: call `wait_agent` with `timeout_ms: 3600000`/);
  assert.match(r, /When the developer has something to do, end your turn with the waiting line instead/);
});

test("no step of the skill starts a process with nohup or &, which Codex ends with the command", () => {
  const dir = path.join(root, "skills", "hub");
  for (const f of ["SKILL.md", ...fs.readdirSync(path.join(dir, "references")).map(n => `references/${n}`)]) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    assert.doesNotMatch(text, /`nohup [^`]+`|`[^`\n]*[^&>]&`/, f);
  }
  assert.match(section("Commands"), /Start nothing that way\. `sync\.cjs --start` and the scripts that open a page put their process in a session of its own/);
});

// Seen in the sandbox on Codex 0.180.0: the hub opened the plan's page and polled its result file inside the turn, so the
// turn never ended and nothing told the developer that the hub waited.
test("in Codex the hub waits for the developer by ending its turn, not with a command", () => {
  assert.match(section("Commands"), /Never run a command that waits for the developer, such as a loop that watches for their decision in a page\./);
  assert.match(read("skills/hub/references/approvals.md"), /3\. End your turn at once, with nothing running that watches for the decision/);
});

test("the README sets Codex up for the prompt and the hook", () => {
  const readme = read("README.md");
  assert.match(readme, /codex plugin add vera@mco\ncodex features enable default_mode_request_user_input\n```/);
  assert.match(readme, /trust Vera's hook when Codex asks to review hooks \(or run `\/hooks`\)/);
  assert.match(readme, /The plugin also runs a hook after every compaction, in Claude Code and in Codex:/);
});

// Seen on Codex 0.180.0 (#1022): a compaction drops the texts of the skill, and without the reminder of the trusted hook a hub did none of its
// steps, or a part of them. So no text promises them without it, and each place that speaks of the trust says what is lost without it.
const LOST = /may go on without its rules after a compaction, (those|the ones) on (your )?approvals included/;
for (const [channel, dir] of [["Stable", ""], ["the preview", "canary/"]]) {
  test(`${channel}: codex.md orders the steps after every compaction, and promises them only with the trusted hook`, () => {
    const part = read(`${dir}skills/hub/references/codex.md`).split("\n## After a compaction\n")[1];
    assert.doesNotMatch(part, /with or without the reminder/);
    assert.match(part, /Do the steps of "After a compaction" .* after every compaction/);
    assert.match(part, /compaction in Codex drops the text of SKILL\.md and of this file/);
    assert.match(part, /order may not reach you/);
    assert.match(part, /reminder of the plugin's hook does\./);
    assert.match(part, /runs the hook only once the developer has trusted it, and again after each update/);
    assert.match(part, /never give it for them or get round it/);
  });

  test(`${channel}: update.md says what the trust is for wherever the new session asks for it, and leaves it to the developer`, () => {
    const asks = read(`${dir}skills/hub/references/update.md`).split("\n").filter(l => /compaction hook again/.test(l));
    assert.ok(asks.length, "no line speaks of the trust");
    for (const l of asks) { assert.match(l, LOST); assert.match(l, /, and leave it to them/); }
  });
}

test("the README says what the trust in Vera's hook is for, at the install and at the update", () => {
  const readme = read("README.md"), line = start => readme.split("\n").find(l => l.startsWith(start)) || "";
  assert.match(line("The last line lets the hub ask"), LOST);
  assert.match(line("The last line lets the hub ask"), /Codex asks again after each update of Vera/);
  assert.match(line("After an update, Codex asks"), LOST);
  assert.match(line("The plugin also runs a hook after every compaction"), /In Codex it runs only once you have trusted it/);
  assert.doesNotMatch(readme, /The hub reads its instructions again after every compaction/); // it has to, and in Codex may not
});

test("the preview's README says what the trust is for, and the skill guide says what the hub has to read", () => {
  const trust = read("canary/README.md").split("\n").find(l => /trust Vera Canary's hook/.test(l)) || "";
  assert.match(trust, LOST);
  assert.match(trust, /after each update/);
  assert.doesNotMatch(read("skills/AGENTS.md"), /The hub reads it whole at the start and after every compaction/);
});
