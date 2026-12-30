"use strict";
// references/worker-model.md: the hub chooses each worker's model and effort by itself, from what the agent offers
// when the hub runs. These tests keep the instructions free of model names, so a new model needs no new release,
// and keep the bounds of the choice in place. They also hold what a new worker of an item starts without: every approval
// and review of the old worker's code, shown on each channel's dashboard.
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
  assert.match(skill, /the worker failed at the work itself \(one step up, or `blocked`\): clean it up and start a new worker by references\/worker-model\.md, "A replacement worker"/);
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

// "A replacement worker": what the hub takes from an item that gets another worker.
const replacement = rule.slice(rule.indexOf("\n## A replacement worker\n"), rule.indexOf("\n## The reviewer\n"));
const TO_TODO = /Once the old worker's row is `done` \(it stays\), set the item `todo` in one edit, with an `ext` that says a new worker starts it again\./;
const removed = () => {
  const [, names] = replacement.match(/remove these fields: ((?:`\w+`(?:,? and |, )?)+)\./) || assert.fail("the section names no fields to remove");
  return [...names.matchAll(/`(\w+)`/g)].map(m => m[1]);
};

// A hub kept the first worker's review and approval for a new session that went on from its commit: "the code did not change" (#300).
test("a new session is a new worker, also when it could go on from the old worker's commit", () => {
  assert.match(replacement, /\nA new session is a new worker, also when the old worker's session only ended and its commit still stands in its worktree\. Never start one there to go on from that commit \(no `worker-start --retry-of`\), and never keep the review or the approval because the changed lines are the same\.\n/);
  // One that failed to start on the Claude app wrote nothing: the item keeps its spec and its branch name.
  assert.match(replacement, /\nA session on the Claude app that never ran is no worker, and the one after it is the item's first \(\[claude-app\.md\]\(claude-app\.md\)\)\.\n/);
  assert.match(read("references/claude-app.md"), /The failed one wrote nothing, so this is no replacement worker/);
});

test("the result of a send to an ended session says whether the worker is the same one, and a fresh session gets no go-ahead", () => {
  const point = name => replacement.split("\n").find(l => l.startsWith(`- **${name}`)) || assert.fail(`the section has no point "${name}"`);
  assert.match(replacement, /\nAn ended session alone needs no new worker: `send` to it first\./);
  // Orca gives the text of the send to the session it starts: APPROVED would have it push the old worker's commit.
  assert.match(replacement, /when the message is a go-ahead \(`APPROVED`, a rebase, a fix to push\), end it with "If this conversation does not hold your earlier work on <item-id>, change and push nothing, and end your turn\."/);
  assert.match(point("`follow_up` or `reopened`**"), /the same one\. Its review and approval hold as before\.$/);
  assert.match(point("`started_fresh`**"), /: a new one, whatever it was given\..*Stop it at once \(`worker-stop`, by the new `dispatchId`\), and look whether it pushed or opened a pull request\.$/);
  // A refusal of Orca can name `worker-start` in the old workspace, which is the session this rule forbids.
  assert.match(point("No worker answers**"), /a refusal that says Orca has no worker to continue or that the workspace was removed, .*go on as for `started_fresh`, with nothing to stop\. Any other refusal \(.*\) says nothing about the worker: clear its cause and send again\. Never run a `worker-start` that a refusal names: a new worker starts only as below\.$/);
  assert.match(point("No open pull request.**"), /Tell the developer that the work starts over from the base, .*Then clean up and start a new worker as below\.$/);
  // An approved pull request that only waits for its merge is not blocked for a worker it does not need.
  assert.match(point("An open pull request.**"), /do not do that by yourself\. Leave a `ready` item as it is: its merge needs no worker\. Set any other item `blocked`, and ask the developer whether to start over or to finish that branch themselves\.$/);
  // The hub's text leads there: where it reads the result of a send, where a worker stopped without its report, and after a usage limit.
  const row = name => skill.split("\n").find(l => l.startsWith(name)) || assert.fail(`no ${name} in SKILL.md`);
  assert.match(row("- `send` to a worker that already sent `worker_done`"), /`started_fresh` is a new worker \(worker-model\.md\)\./);
  assert.match(row("| `escalation` with `stopReason`"), /Cannot continue, or its session is gone: `orca orchestration worker-stop`, then as `worker_done` failed below\. \|$/);
  assert.match(row("| `worker_done` failed"), /`send` the fix to the same worker \(it reopens in its worktree\).*start a new worker by references\/worker-model\.md, "A replacement worker"/);
  assert.match(read("references/handover.md"), /`send` continues it, unless its result says `started_fresh` \(\[worker-model\.md\]\(worker-model\.md\), "A replacement worker"\)\./);
});

test("no approval and no review of the old worker's code counts for a new worker's", () => {
  assert.match(replacement, /Whatever the reason for a new worker, no approval and no review of the old worker's code counts for the new code\./);
  // Each of these says that something of the old worker's code passed, was approved, or waits for an answer.
  assert.deepStrictEqual(removed().sort(), ["askId", "done", "head", "mergeApproved", "mergeAsked", "overruled", "pendingRebase", "pr", "prUrl", "reply", "reviewHead",
    "reviewPending", "reviewedDiff", "sinceWalk", "waiting", "walkApproved", "walkDiff", "walkPending", "walkthrough"]);
  assert.match(replacement, /set its `phases` to 0/);
  assert.match(replacement, /an open `CODE-<item-id>` decision to `answered`/);
  assert.match(replacement, /- \*\*`hold` stays\*\*: it is the developer's word, and it still stops the item\./);
  // statecheck.cjs takes a field that goes while the item has a live worker for a slip.
  assert.match(replacement, /Once the old worker's row is `done` \(it stays\)/);
});

// startcheck.cjs holds an item that is not `todo`, and a worker that failed leaves its item `active`, `review`, `walk` or `pr`.
test("the item goes back to todo once the old worker's row is done, before step 6 starts the new one", () => {
  assert.match(replacement, TO_TODO);
  assert.match(replacement, /Then start it by step 6 of \[start\.md\]\(start\.md\), as any other item: `startcheck\.cjs` holds one that is not `todo`\. The edit that sets it `active` \(step 6, 2\) sets its `branch` to the new worker's\./);
  // The removal list leaves `branch` out, and mergecheck.cjs reads it: a waiting item stacked on the PR it merges is named as built there.
  assert.ok(!removed().includes("branch"));
  assert.match(replacement, /Until that edit, `branch` still names the old worker's branch: leave it there, the new worker has none yet\./);
  // Step 6 says it before its first command, so the hub does not meet the `held:` first.
  const before = start.slice(start.indexOf("6. **Start items that can start**"), start.indexOf("   0. Run `node <this skill's folder>/scripts/startcheck.cjs <hub> <item-id>"));
  assert.match(before, /An item that had a worker before is set `todo` first, by \[worker-model\.md\]\(worker-model\.md\), "A replacement worker"\./);
});

test("a new worker's rounds go on from the old one's, and its spec says where they start", () => {
  assert.match(replacement, /Keep `reviewRound`, so the next review is the round after it/);
  assert.match(replacement, /first walkthrough round is one above the highest `<id>-w<n>\.js` in `<hub>\/walkthroughs\/`/);
  assert.match(replacement, /"This item had another worker before you\. Your first walkthrough round is <n>, not 1 \(protocol rule 6a\)/);
  // The number goes on, but nothing of the new code passed an earlier round: the reviewer reads all of it.
  assert.match(replacement, /The brief has no "Round 2 or later" part, `verdict\.cjs record` gets no `--from`/);
  assert.match(replacement, /CHANGES verdicts in a row are counted from it/);
  // The hub reads the first section when it starts the worker, often a compaction before the review.
  assert.match(rule.slice(rule.indexOf("\n## The reviewer\n")), /The first review of a new worker's code follows the last point of "A replacement worker" above/);
});

test("the old worker's open pull request is closed, and the new worker opens its own from another branch", () => {
  assert.match(replacement, /opens its own after its `APPROVED` \(protocol rule 6d\)/);
  assert.match(replacement, /`gh pr close <n> --comment "<reason>"`/);
  assert.match(replacement, /give the new worker a branch name that is not taken/);
  assert.match(replacement, /For a parked item that is taken up again, first tell the developer that the work starts over from the base and that the old branch is kept\./);
});

test("the steps that start a replacement point to what it starts without", () => {
  const row = skill.split("\n").find(l => l.startsWith("| `worker_done` failed |"));
  assert.match(row, /"A replacement worker"[^|]*no approval or review of the old code counts/);
  const step6 = start.slice(start.indexOf("6. **Start items that can start**"), start.indexOf("## The work plan"));
  assert.match(step6, /When the item had a worker before, first read \[worker-model\.md\]\(worker-model\.md\), "A replacement worker"/);
});

const stateOf = (item, workers = []) => ({ v: 2, runId: "run_1", title: "Notify", owner: "Dev", lang: "en", autonomy: "low", updatedAt: "2026-12-24 04:00", baseSha: "a1b2c3d", needs: [], summary: [], refs: [], ask: "", decisions: [], log: [], workers, lanes: [{ name: "Base", countsAsPr: true, items: [item] }] });

// The to-do rows a channel's dashboard draws for one item, as text. The page script runs with a small document stub.
async function todos(channel, item) {
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] }, at = new Date().toISOString();
  const S = stateOf(item);
  // walkReady: the rounds whose Approve button the sync serves (sync.cjs).
  const live = { at, stateAt: at, workers: {}, prs: {}, answers: [], walkReady: item.status === "walk" && !item.pr && !item.walkApproved ? [item.id] : [], walk: { port: 4321, token: "a".repeat(32) } };
  const ctx = { console, queueMicrotask, setInterval() {}, addEventListener() {}, matchMedia: () => ({ matches: true }) };
  ctx.window = ctx;
  ctx.document = { title: "", documentElement: { style: {} }, querySelector: () => null, getElementById: () => app, createElement: () => ({ remove() {} }), addEventListener() {},
    head: { appendChild(el) {
      const [key, v] = { "state.js": ["HUB_STATE", S], "live.js": ["HUB_LIVE", live] }[el.src.split("?")[0]] || [];
      queueMicrotask(() => { if (!key) return el.onerror(); ctx[key] = structuredClone(v); el.onload(); });
    } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(skillDir, "..", "..", channel, "skills", "hub", "templates", "dashboard.html"), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
  assert.match(app.innerHTML, /Save a search/, "the page drew the item");
  return ((app.innerHTML.match(/<ol class="todo">([\s\S]*?)<\/ol>/) || [])[1] || "").split(/<li[ >]/).slice(1).map(l => l.replace(/<svg class="si [^>]*role="img"><title>([^<]*)<\/title>[\s\S]*?<\/svg>/g, "$1").replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/^[^<]*>|<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

const old = { id: "N1", title: "Save a search", base: "main", branch: "feat/n1", status: "ready", phases: 7, pr: 41, prUrl: "https://github.com/o/r/pull/41", head: "aaaaaaa", reviewRound: 1, reviewHead: "aaaaaaa",
  reviewedDiff: "1".repeat(40), walkDiff: "1".repeat(40), walkthrough: "N1-w1", walkApproved: "N1-w1", mergeApproved: "1".repeat(40) };
// The item after its new worker's review passed: review.md, step 3, PASS, where the item's walkDiff decides whether the developer is asked.
const passed = i => ({ ...i, reviewRound: 2, reviewHead: "bbbbbbb", reviewedDiff: "2".repeat(40), ...(i.walkDiff ? { status: "active", phases: 5 } : { status: "walk", phases: 4, walkthrough: "N1-w2" }) });

test("after a new worker's review passes at low, each channel's dashboard asks for its walkthrough and for no merge", async () => {
  const taken = { ...old, status: "active", phases: 0, branch: "feat/n1-again" };
  for (const k of removed()) delete taken[k];
  assert.deepStrictEqual(taken, { id: "N1", title: "Save a search", base: "main", branch: "feat/n1-again", status: "active", phases: 0, reviewRound: 1 });
  const review = read("references/review.md");
  assert.match(review, /- No `walkDiff` yet \(the developer has not approved this item's code\): [^\n]*phases 4 [^\n]*set the item `walk`/);
  assert.match(review, /- `walkDiff` set: [^\n]*no PR yet → `active`, phases 5/);
  for (const channel of [".", "canary"]) {
    const rows = await todos(channel, passed(taken));
    assert.strictEqual(rows.length, 1, `${channel}: ${rows}`);
    assert.match(rows[0], /Walkthrough.*Save a search/, channel);
    assert.match(rows[0], /Approve · open the PR/, channel);
    assert.doesNotMatch(rows[0], /[Mm]erge/, channel);
    // With the old approval left in place nobody is asked: the bug this rule ends.
    assert.deepStrictEqual(await todos(channel, passed({ ...old, status: "active", pr: undefined })), [], channel);
  }
});

// A replacement by the text, cut off at each place. "cleanup" and "todo" are the steps of this section, and the others have
// start.md's numbers. The text's edit sets the item `todo` and clears it, and without it step 6, 0 holds the item. A resume that
// finds the worker running adds the row by itself ("Reconcile the worker list", SKILL.md) and reads neither step 6 nor this section.
for (const [cut, name] of [["cleanup", "the cleanup"], ["todo", "the edit that clears the item"], ["2", "the edit that sets it active"], ["3", "worker-start, before its row is written"]]) {
  test(`a replacement cut off after ${name} leaves the new worker no old approval, no old answer, and no field to put back`, async t => {
    for (const channel of [".", "canary"]) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-cut-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      const S = { ...stateOf({ ...old, status: "active", askId: "msg_1", reply: "APPROVED: open the PR", done: "The old code works" }, [{ item: "N1", tone: "support", dispatch: "ctx_1", path: "/w/n1" }]), workerCap: 1 }, item = S.lanes[0].items[0];
      const check = (...args) => {
        fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify(S, null, 1)};\n`);
        const r = spawnSync(process.execPath, [path.join(skillDir, "..", "..", channel, "skills", "hub", "scripts", "statecheck.cjs"), dir, ...args], { encoding: "utf8" });
        assert.match(r.stdout, /^ok: /, channel);
        assert.doesNotMatch(r.stdout, /is now empty/, channel);
        return r.stdout;
      };
      check();
      let reply;
      for (const step of ["cleanup", "todo", "0", "2", "3", "4"]) {
        if (step === "cleanup") S.workers[0].tone = "done";
        if (step === "todo" && TO_TODO.test(replacement)) { for (const k of removed()) delete item[k]; Object.assign(item, { status: "todo", phases: 0, ext: "A new worker starts it again" }); }
        if (step === "0") {
          const r = spawnSync(process.execPath, [path.join(skillDir, "..", "..", channel, "skills", "hub", "scripts", "startcheck.cjs"), dir, "N1", dir], { encoding: "utf8" });
          assert.match(r.stdout, /^ok: N1 waits for no unmerged item: it starts from main\./, channel);
        }
        if (step === "2") Object.assign(item, { status: "active", branch: "feat/n1-again", ext: "Its worker is starting" });
        if (step === "4") S.workers.push({ item: "N1", tone: "active", dispatch: "ctx_2", path: "/w/n1-2" });
        const said = check();
        if (step === "todo") assert.strictEqual(said, "ok: 1 item in 1 lane, 1 worker row, 0 decisions\n", channel);
        if (step === cut) { check("--resume"); reply = item.reply; }
      }
      assert.deepStrictEqual(item, { id: "N1", title: "Save a search", base: "main", branch: "feat/n1-again", status: "active", phases: 0, reviewRound: 1, ext: "Its worker is starting" }, channel);
      assert.match((await todos(channel, passed(item))).join("\n"), /^[^\n]*Walkthrough[^\n]*$/, channel);
      // Only the first cut leaves the old answer for a resume to find, and the next test keeps it from a worker that is gone.
      assert.strictEqual(reply, cut === "cleanup" ? "APPROVED: open the PR" : undefined, channel);
    }
  });
}

test("a resume sends nothing for a worker that is cleaned up: no old answer, no held rebase, and no old verdict", () => {
  for (const channel of [".", "canary"]) {
    const page = fs.readFileSync(path.join(skillDir, "..", "..", channel, "skills", "hub", "references", "dashboard.md"), "utf8");
    const marks = page.slice(page.indexOf("**Cut off between 2 and 3.**"), page.indexOf("\n## archive.js")).split("\n").filter(l => l.startsWith("- "));
    const at = start => { const i = marks.findIndex(l => l.startsWith(start)); assert.ok(i >= 0, `${channel}: ${start}`); return i; };
    // An unanswered "ready for review" ask of the old worker leaves askId beside the held rebase and the saved verdict: each
    // of the three marks alone would have the hub send one of them. So the rule comes before all of them and names them.
    const gone = at("- **No worker of the item is left** (its rows are all `done`, or its worktree is gone): send nothing");
    assert.match(marks[gone], /act on no saved verdict, and skip the marks of `reply`, `pendingRebase`, and `askId` below/, channel);
    assert.match(marks[gone], /go before the item's next worker starts \(\[worker-model\.md\]\(worker-model\.md\), "A replacement worker"\)/, channel);
    for (const mark of ["- **`reply` sends the work back**", "- **`reply` is set**", "- **`pendingRebase` is set on an item in `review`", "- **`askId` is set, with no `reply`**"]) assert.ok(gone < at(mark), `${channel}: ${mark}`);
  }
  for (const k of ["reply", "pendingRebase", "askId"]) assert.ok(removed().includes(k), k);
});

test("a replaced item whose parent merged while its rebase was held starts from the hub's base branch, and its merge is asked for", async () => {
  // merging.md, "A held rebase": base stays the parent's branch until the rebase goes out, and here it never does.
  assert.match(read("references/merging.md"), /Write the full command with its SHAs into the item's `pendingRebase` now, so it survives a compaction, and leave `base` as it is\./);
  assert.match(start, /--base-branch origin\/<base>/);
  const item = { ...old, status: "review", base: "feat/a", pendingRebase: "git fetch origin && git rebase --onto origin/main " + "a".repeat(40) + " feat/n1" };
  if (/When the item's parent has merged, set its `base` to `<baseBranch>` in the edit that sets it `active`, and in the spec: a rebase that was held had left the parent's branch there\./.test(replacement)) item.base = "main";
  for (const k of removed()) delete item[k];
  assert.deepStrictEqual([item.base, item.pendingRebase], ["main", undefined]);
  const ready = { ...item, status: "ready", phases: 7, pr: 42, prUrl: "https://github.com/o/r/pull/42", walkthrough: "N1-w2", walkApproved: "N1-w2", walkDiff: "2".repeat(40), reviewedDiff: "2".repeat(40) };
  for (const channel of [".", "canary"]) {
    assert.match((await todos(channel, ready)).join("\n"), /^[^\n]*[Mm]erge[^\n]*Save a search[^\n]*$/, channel);
    assert.deepStrictEqual(await todos(channel, { ...ready, base: "feat/a" }), [], `${channel}: with the merged parent as its base nobody is asked`);
  }
});
