"use strict";
// references/worker-model.md: the hub chooses each worker's model and effort by itself, from what the agent offers
// when the hub runs. These tests keep the instructions free of model names, so a new model needs no new release,
// and keep the bounds of the choice in place.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const skillDir = path.join(__dirname, "..", "skills", "hub");
const read = f => fs.readFileSync(path.join(skillDir, f), "utf8");
const rule = read("references/worker-model.md");
const skill = read("SKILL.md");
const start = read("references/start.md"); // steps 2-6 of "Start or resume": the standing choices and the start command

test("no instruction or template names a model", () => {
  const files = ["../../README.md", "agents/openai.yaml", "SKILL.md", "templates/state.js", ...fs.readdirSync(path.join(skillDir, "references")).map(n => `references/${n}`)];
  // Model families and versioned names of the agents the hub starts. `--model <model>` and the word "model" are fine.
  const named = /\b(opus|sonnet|haiku|fable|mythos|gpt-[\w.]+|o\d\b)/i;
  for (const f of files) {
    const hit = read(f).split("\n").map((l, i) => [i + 1, l.match(named)]).filter(([, m]) => m);
    assert.deepStrictEqual(hit.map(([n, m]) => `${f}:${n} ${m[0]}`), [], "a model name in the instructions goes stale when a new model ships");
  }
});

test("the hub looks the models up each session and passes an alias or a listed slug", () => {
  assert.match(rule, /Look it up once in each hub session \(a new hub, and again on every resume\)/);
  assert.match(rule, /Never take a model name from memory, from this file, or from an older `state\.js`/);
  assert.match(rule, /\| Claude \| `claude --help`[^\n]*An alias, never a full model name/);
  assert.match(rule, /\| Codex \| `codex debug models`[^\n]*`visibility` is `list`[^\n]*previous generation or legacy/);
  assert.match(rule, /When the lookup fails, or the agent is another one, start the worker with neither `--model` nor `--effort`/);
  // Codex has no alias: the newest generation is read from the list, and an unknown name never lowers the baseline.
  assert.match(rule, /keep only the newest generation: the entries whose slug carries the highest version number in the list/);
  assert.match(rule, /A name whose place you do not know counts as the most capable/);
  assert.match(rule, /again whenever you no longer hold the result \(after a compaction\)/);
});

test("the hub decides alone and only the developer's own words override it", () => {
  assert.match(rule, /Do not ask the developer, and do not leave the choice to the worker/);
  assert.match(rule, /If the developer names a model or an effort, for the run or for one item, use what they named and record it as an `answered` decision/);
  // A hub started before this rule recorded a model as a kept default: that is not the developer naming one.
  assert.match(rule, /A model that an older hub's standing choices listed as a default and the developer only kept is not one they named/);
  assert.match(read("references/review.md"), /with the model and effort from \[worker-model\.md\]\(worker-model\.md\), "The reviewer"/);
  // Every reviewer, a subagent too, gets a model and effort, and steps down only after an item that stepped down.
  assert.match(rule, /Every reviewer \(\[review\.md\]\(review\.md\), "Who"\) gets a model and effort too[^\n]*when the item's current worker ran one step from it, in the same direction and on the axis that worker used\. So a reviewer steps down only for an item that stepped down\. This skill asks you to set both\. Log a choice that is not the baseline as you log a worker's\./);
  assert.match(rule, /- A subagent: pass them in your agent tool's model and effort fields\./);
  assert.match(rule, /Without a model field it runs on its agent type's model, and without an effort field at the session's effort: a step on that axis becomes no step\. Log that once\./);
  assert.match(rule, /Read "The reviewer" before you start a reviewer\./);
  assert.match(rule, /- An Orca worker: `--model` and `--effort` as for any worker/);
  // The standing-choices question tells the developer who chooses; it offers no model to pick.
  assert.match(start, /workers run the agent you run as \(`--agent claude`, or `--agent codex` when your own session is Codex\), and you choose each item's model and effort yourself \(\[worker-model\.md\]\(worker-model\.md\)\)\. Write the agent's name into the S line of the defaults, also when they keep it\. A running hub keeps the agent its record names, on a resume in the other agent too, and `claude` when the record names none/);
});

test("the choice stays within one step of the baseline, on one axis", () => {
  assert.match(rule, /\*\*Model\*\*: the family one below the most capable one the agent offers/);
  assert.match(rule, /\*\*Effort\*\*: `high`\./);
  assert.match(rule, /move at most one step from the baseline, on one axis only/);
  assert.match(rule, /Never move both, never two steps, and so never the lightest effort or `max`/);
  // Doubt never lowers the choice.
  assert.match(rule, /between the baseline and down, use the baseline\. When you cannot decide between the baseline and up, go up/);
  // Going down needs every condition; going up needs one.
  assert.match(rule, /\| Up \| Any of:/);
  assert.match(rule, /\| Down \| All of:/);
  assert.match(rule, /an item over the size target is split, not given a stronger model/);
});

test("the start commands carry the choice and state.js records it", () => {
  assert.match(start, /--agent <agent> --model <model> --effort <effort> --json/);
  assert.doesNotMatch(skill, /\[--model <model>\]/);
  assert.doesNotMatch(start, /\[--model <model>\]/);
  assert.match(skill, /The worker failed at the work itself: clean it up and start a new worker one step up, or set the item `blocked` when that section says so \(references\/worker-model\.md, "A replacement worker"\)/);
  assert.match(rule, /an item that ran a step down gets the baseline, and an item at the baseline goes up/);
  assert.match(rule, /An item that was already one step up, or whose replacement also fails at the work, gets no further worker: set it `blocked`/);
  assert.match(read("references/claude-app.md"), /\| `model` \| the alias you choose for this item \(\[worker-model\.md\]\(worker-model\.md\)\)/);
  assert.match(read("templates/state.js"), /model, effort, capped \(bookkeeping, not rendered\): what the hub started this worker with, after any cap/);
  assert.match(rule, /Orca refuses `--effort` without `--model`/);
});

test("a worker on the Claude app gets the chosen effort, capped at the hub's own", () => {
  // start_session has an effort field that takes a level at or below the calling session's (issue #187).
  const app = read("references/claude-app.md");
  assert.doesNotMatch(app, /The tool has no effort field/);
  assert.match(app, /\| `effort` \| the level you choose for this item \(\[worker-model\.md\]\(worker-model\.md\)\)/);
  assert.match(app, /capped at your own: the app takes only a level at or below the hub session's own effort, which `get_session` with `self` gives\. That file, "Starting and recording", says what to do when the cap lowers your choice/);
  assert.match(app, /Omit it with `model` when the lookup failed, and omit it when the tool has no `effort` field \(an older app\) or `get_session` gives no effort/);
  assert.match(rule, /On the Claude app, set `model` and `effort` in `start_session` \(\[claude-app\.md\]\(claude-app\.md\), "Starting a worker"\)/);
  // A hub at the baseline or above passes the choice; its one capped step, xhigh, moves to the model and is logged.
  assert.match(rule, /- The hub's own effort is `high` or more: pass your choice\. The one choice above it, `xhigh` from a hub at `high`, becomes `high` with the step taken on the model axis instead; log that move in the item's worker-start line\./);
  // The hub's effort can change during the run, so it is read before each start.
  assert.match(rule, /read it with `get_session` \(`self`\) before each start, since the developer may change it during the run/);
  // A hub below the baseline cannot express it on effort: it behaves as an app without the field, and says so for each worker.
  assert.match(rule, /- The hub's own effort is below `high` or unknown, or the tool has no `effort` field \(an older app\): effort cannot carry the baseline, so steps go on the model axis alone\. Pass the hub's own effort \(nothing, when it is unknown or without the field\)/);
  assert.match(rule, /Log "the hub's effort cap \(<level>\)" in the worker-start line, so the final report lists it\./);
  // The row says whether the worker started under the cap, so a later change of the hub's effort cannot turn the cap into a step.
  assert.match(rule, /and `capped: true` when it started under the second case above/);
  assert.match(rule, /in a row with `capped: true` the effort is the hub's cap, not a step, so they judge the worker's step by the model alone, whatever the hub's effort is now/);
  // A hub whose effort dropped during the run must not restart a failed item with the same settings.
  assert.match(rule, /A replacement started under the second case whose `model` and `effort` would equal the failed worker's takes its step on the model axis; with no family left to take, set the item `blocked` and tell the developer\./);
  assert.match(rule, /so never the lightest effort or `max` \(on the Claude app, a hub below `high` passes its own effort instead: "Starting and recording"\)/);
});
