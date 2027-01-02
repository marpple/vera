"use strict";
// Keeps true: a hub fills a free place under the ceiling at every point at which an item can start, not only after a merge or a
// report. The case behind it: a docs PR opened in a repo where no CI runs, two independent items waited for nothing else, and the
// hub left three of four places free until the docs worker's report, minutes later. The rule on what can start allowed both
// (references/splitting.md), and the sync named both as next; the Loop only looked after an approval, a merge, a worker_done or a
// park. Read in both channels, since the text is shared.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

for (const [channel, folder] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) {
  const read = f => fs.readFileSync(path.join(__dirname, "..", folder, f), "utf8");
  const line = (f, start) => read(f).split("\n").find(l => l.startsWith(start)) || "";
  const place = () => { const t = read("references/splitting.md"), from = t.indexOf("\n- **A free place.**"); return t.slice(from, t.indexOf("\n- **Backpressure.**", from)); };
  const sub = name => place().split("\n").find(l => l.startsWith(`  - **${name}**`)) || "";

  // The state of the case, as state.js held it: the docs PR open, its worker still at work on its report, two items behind it.
  test(`${channel}: the sync calls both items behind an open PR next, and the PR's opening changes nothing its wake waits for`, () => {
    const { capacity } = require(path.join(__dirname, "..", folder, "templates", "sync.cjs"));
    const item = (id, status, more = {}) => ({ id, title: id, status, base: "main", ...more }), lane = (...items) => ({ name: "Lane", countsAsPr: true, items });
    const state = docs => ({ workerCap: 4, workers: [{ item: "D1", tone: "active" }], lanes: [lane(item("D1", docs)), lane(item("S1", "todo", { after: ["D1"] })), lane(item("F1", "todo", { after: ["D1"] }))] });
    const of = docs => { const { free, next } = capacity(state(docs)); return [free, next.map(i => [i.id, ...i.done].join(" ")).join(", ")]; };
    assert.deepStrictEqual(of("pr"), [3, "S1, F1"], "three places free, and no code of the sync holds the two back");
    // The sync asks once for the same items behind the same merged and ready ones: an opened PR is neither, so no new wake comes for it.
    assert.deepStrictEqual(of("pr"), of("active"));
    assert.notDeepStrictEqual(of("ready"), of("pr"));
  });

  test(`${channel}: the Loop looks for an item that can start after every event and before every wait`, () => {
    const bullet = line("SKILL.md", "- After every event, a `pr-open` or `ci-green` status included, and before you end a turn to wait");
    assert.match(bullet, /\(\[references\/splitting\.md\]\(references\/splitting\.md\), "A free place"\), start items that can now start: read step 6 of/);
    // What held a start before still does.
    assert.match(bullet, /within the cap and the backpressure rule \(on the Claude app, only in a turn the developer started: references\/claude-app\.md, "Starting a worker"\)\.$/);
    assert.doesNotMatch(read("SKILL.md"), /\n- After an approval, a merge, a `worker_done`, or a park, start items/);
    assert.match(line("SKILL.md", "   - Start the sync"), /start what can start \("After every event" below\), and go to the loop\.$/, "a resume ends with the same look");
  });

  test(`${channel}: splitting.md says when to look, and names each event that can let an item start`, () => {
    const when = sub("When to look.");
    for (const words of ["After every event you handle", "a `pr-open` or `ci-green` status", "a report", "an approval", "a merge", "an answered decision", "a park or a drop", "a changed ceiling or level", "a worker you just started, a worker that ended",
      "count the places first: `node <this skill's folder>/scripts/startcheck.cjs <hub>` prints how many are free under the ceiling", "the last step of a resume and of the steps after a compaction", "before you end a turn to wait", "by step 6 of [start.md](start.md)", "until no place is free or none can start"]) assert.ok(when.includes(words), words);
  });

  test(`${channel}: a PR that opened with no check is decided at once, and only "No CI runs here" starts the item behind it`, () => {
    const opened = sub("A PR that just opened.");
    assert.match(opened, /With checks that run, the item behind it waits for them/, "waiting for CI is not a free place");
    assert.match(opened, /shows no check at `pr-open`[^\n]*read the table of \[no-ci\.md\]\(no-ci\.md\) now, not at the worker's report/);
    assert.match(opened, /Only \*\*No CI runs here\*\* lets the item start, and only on the `ok:` of `startcheck\.cjs` \("The reviewed head" above\)/);
    assert.match(opened, /For every other case do nothing of that file yet, and do not reopen the PR/);
    const early = read("references/no-ci.md").split("\n## Before the worker's report\n")[1] || "";
    assert.match(early, /5 minutes after its push/);
    assert.match(early, /\*\*No CI runs here\*\*, and `startcheck\.cjs` prints `ok:` for the item behind it \(\[splitting\.md\]\(splitting\.md\), "The reviewed head"\): it can start now/);
    assert.match(early, /The PR's own item stays `pr` until its worker's report/);
    assert.match(early, /Any other case: wait for the report, and do not reopen the PR for it\./);
  });

  // The case of the second run: the PR opened with a line pushed after the approval, the hub knew that its head was not the
  // reviewed one, and started both items behind it by the rule on what can start, which named only CI. The rule on the head
  // stood in the part about a PR that just opened, and in no-ci.md.
  test(`${channel}: every start, by any rule, waits for the ok of startcheck.cjs on the reviewed head`, () => {
    const text = read("references/splitting.md"), lines = text.split("\n"), at = lines.findIndex(l => l.startsWith("- An item **can start**"));
    const head = lines[at + 1];
    assert.match(head, /^- \*\*The reviewed head\.\*\* An item stacks only on a PR whose head holds the lines a review passed\./, "the rule stands right under the rule on what can start");
    assert.match(head, /Right before each start, at every level, from the loop, a resume or a wake, with green CI or with none \(\[no-ci\.md\]\(no-ci\.md\)\), run `node <this skill's folder>\/scripts\/startcheck\.cjs <hub> <item-id> <repo path>`/);
    assert.match(head, /Start the item only on an `ok:` it printed in this turn\./);
    assert.match(head, /`held:` and `cannot check:` leave the item in `todo`: write the reason into its `ext`, start nothing on that branch/);
    assert.match(head, /Your own reading of the head, of a message or of `state\.js` never stands in for it, and no flag passes over it\.$/);
    // Step 6, which every start goes through, and the Loop say it without the reference.
    const step6 = read("references/start.md").split("\n").filter(l => l.startsWith("   0. "));
    assert.strictEqual(step6.length, 1);
    assert.match(step6[0], /^   0\. Run `node <this skill's folder>\/scripts\/startcheck\.cjs <hub> <item-id> <repo path>`, and go on to 1 only on its `ok:`\./);
    assert.match(step6[0], /`held:` \(the PR it would stack on holds lines no review passed[^\n]*\) or `cannot check:`: the item stays `todo`, its `ext` says why, and nothing below is done for it\./);
    const loop = read("SKILL.md").split("\n"), bullet = loop.findIndex(l => l.startsWith("- After every event, a `pr-open` or `ci-green` status included"));
    assert.match(loop[bullet + 1], /^- At each of those moments, a worker's start and a worker's end included, count the places once `state\.js` holds the event: `node <this skill's folder>\/scripts\/startcheck\.cjs <hub>` prints how many are free, who holds the others, and which items come next\.$/);
    assert.match(loop[bullet + 2], /^- No item starts without the `ok:` of `node <this skill's folder>\/scripts\/startcheck\.cjs <hub> <item-id> <repo path>`, run right before its start \(start\.md, step 6, 0\)/);
    assert.match(loop[bullet + 2], /an item never stacks on a PR whose head holds lines no review passed, on a resume too, with CI or without\. `held:` and `cannot check:` leave it in `todo`\.$/);
    // The older words for the same condition are gone: one rule, one check.
    for (const f of ["references/splitting.md", "references/no-ci.md"]) assert.doesNotMatch(read(f), /PR's head (is|equal to) (the|its item's) `reviewHead`/, f);
    assert.ok(fs.existsSync(path.join(__dirname, "..", folder, "scripts", "startcheck.cjs")));
  });

  // The trials of that rule, in both channels: the hub asked for the `ok:` of several items at once and started them 39 to 80 s
  // later, and after a worker's end it counted before state.js held the end and not again. The script now holds what it can
  // (tests/startcheck.test.cjs); the order of the steps is the hub's, so the text names it.
  test(`${channel}: the count comes after the edit of state.js, and an ok is for one start within 60 s`, () => {
    const after = sub("Count after the edit."), one = sub("One `ok:`, one start, within 60 seconds.");
    for (const words of ["After a worker's start or end, write it into `state.js` first", "then count", "A line that ends with `count again`", "a `worker_done` that `state.js` does not hold yet",
      "After an end, go through the `next:` of that count at once, each item by step 6"]) assert.ok(after.includes(words), words);
    for (const words of ["holds the item's place for 60 s and says so", "keeps it in `starts.json`", "never ask for the `ok:` of several items and start them afterwards", "check one, start it by step 6, then check the next",
      "An `ok:` older than 60 s is none: run the check again before you set the item `active`", "a worker in the Run that `state.js` does not name: record that worker"]) assert.ok(one.includes(words), words);
    const step0 = read("references/start.md").split("\n").find(l => l.startsWith("   0. "));
    assert.match(step0, /Its `ok:` holds for 60 s and is for this item alone: when 2 would come later than that, run this again right before 2, and ask for the next item's `ok:` only after 4 of this one\.$/);
    assert.match(line("SKILL.md", "| `starts.json` |"), /`startcheck\.cjs`: its `ok:` lines \|$/);
    // The text and the script name the same time.
    assert.match(fs.readFileSync(path.join(__dirname, "..", folder, "scripts", "startcheck.cjs"), "utf8"), /const HOLD_MS = Number\(process\.env\.STARTCHECK_HOLD_MS\) \|\| 60000,/);
  });

  // #721: workerCap never goes down by itself, and startcheck.cjs holds what the machine does not carry later on (tests/startcheck.test.cjs). It
  // knows a number the developer named by workerCapBy alone, so each place that writes the one names the other.
  test(`${channel}: who set the ceiling stands beside it, and a start the machine holds is looked at again without a message`, () => {
    const text = read("references/splitting.md"), now = text.slice(text.indexOf("\n- **What the machine carries now.**"), text.indexOf("\n## Writing the plan"));
    assert.match(line("references/splitting.md", "  - Without a number from the developer"), /Write it as `workerCap`, with `workerCapBy: "machine"`, when you fill `state\.js` \(start\.md, step 5\)\.$/);
    assert.match(line("references/splitting.md", "  - A number the developer names"), /write it as `workerCap`, with `workerCapBy: "developer"`, and, in their words, as an S line of `spec\.md`/);
    assert.match(line("references/splitting.md", "  - A `workerCap` that `state.js` already holds"), /One without `workerCapBy` is from an older version: add nothing, and the machine holds no start of that hub\./);
    assert.match(read("references/start.md"), /`workerCap` and `workerCapBy` by \[splitting\.md\]\(splitting\.md\), "How many workers at once", never the template's number/);
    assert.match(read("references/start.md"), /the number of workers \(`workerCap`, with `workerCapBy: "developer"`\) is an approval of the plan with that change/);
    assert.match(read("templates/state.js"), /\n  workerCapBy: "machine", +\/\/ [^\n]*"developer"[^\n]*absent/);
    for (const words of ['With `workerCapBy: "machine"`', "a `machine:` part", "Write into the item's `ext` what it waits for, with the numbers of that line", "Nothing tells you when the machine has room again",
      "set `lookAgain` 30 minutes ahead, unless an earlier one stands", "With no worker of yours at work, one may always start"]) assert.ok(now.includes(words), words);
    assert.ok(text.indexOf("\n- **What the machine carries now.**") > text.indexOf("\n- **Holding back under the ceiling.**"));
    assert.match(read("scripts/startcheck.cjs"), /splitting\.md, "What the machine carries now"/, "the line of the script leads here");
  });

  test(`${channel}: a ceiling the machine set goes up by the line of the count alone, and a number taken back is the machine's again`, () => {
    const text = read("references/splitting.md"), now = text.slice(text.indexOf("\n- **What the machine carries now.**"), text.indexOf("\n## Writing the plan"));
    const up = now.split("\n").find(l => l.startsWith("  - A `ceiling:` part")) || "";
    for (const words of ["names a number above `workerCap`", "When one of `next:` waits for nothing but a place", "write that number as `workerCap`, keep `workerCapBy: \"machine\"`, log it, and start", "never goes down"]) assert.ok(up.includes(words), words);
    assert.doesNotMatch(text, /The ceiling is worked out once/);
    assert.match(read("scripts/startcheck.cjs"), /; ceiling: \$\{/, "the part the text names is the one the script prints");
    const back = line("references/splitting.md", "  - When the developer takes their number back");
    for (const words of ["\"decide it yourself\"", "\"as many as the computer carries\"", "write `workerCapBy: \"machine\"`", "the number `ceiling.cjs` prints without `--named`", "the number of workers at work when that is higher", "nobody is stopped for it",
      "The S line of `spec.md` then says, in their words, that the number was taken back"]) assert.ok(back.includes(words), words);
  });

  test(`${channel}: a new stage goes by who set the closed stage's number, and names one that nothing shows the origin of`, () => {
    const takes = line("references/staging.md", "   - That `workerCap` is not a setting to ask about"), lost = line("references/staging.md", "   - **A number nobody can place.**");
    assert.match(takes, /only when the developer named it: `workerCapBy` is `"developer"`, or it is absent \(an older version\) and an S line of that stage's `spec\.md` or the answer to its plan \(`plan`\) gives the number\./);
    for (const words of ["Without `workerCapBy`, an S line or such an answer", "one sentence of the plan message", "the number", "naming it again brings it back", "Ask nothing", "With `\"machine\"` say nothing"]) assert.ok(lost.includes(words), words);
  });

  test(`${channel}: an item starts once, and a free place is no reason to make work or pass over a rule`, () => {
    const once = sub("Once each."), never = sub("Never to fill a place.");
    assert.match(once, /An item starts only from `todo`/);
    assert.match(once, /after a resume or a compaction start none before the worker list is reconciled/);
    assert.match(once, /never start a second one/);
    for (const words of ["cut a new item", "split one", "before its condition holds", "an unmerged dependency", "a shared file", "the stack depth", "the ceiling", "backpressure", "an open decision", "`PLAN`",
      "a device", "the place stays free and each `ext` says why"]) assert.ok(never.includes(words), words);
    // The rules it names stand as they were.
    const text = read("references/splitting.md");
    for (const rule of ["- Keep stacks at most two deep", "- An item with two unmerged dependencies waits.", "- Two items that change the same file", "- **Backpressure.** Count the items waiting for the developer"]) assert.ok(text.includes("\n" + rule), rule);
    assert.match(line("references/splitting.md", "- An item **can start**"), /whose PR has green CI, or for which no CI runs \(\[no-ci\.md\]\(no-ci\.md\)\); it then stacks on that PR's branch\./);
  });

  test(`${channel}: a code item does not wait for the docs PR unless the repo or the document asks for it`, () => {
    const doc = line("references/splitting.md", "0. **Product doc**");
    assert.match(doc, /No code item waits for a docs PR by itself: its spec holds the `spec\.md` lines it implements\./);
    assert.match(doc, /name it in an item's `after` only when a rule of the repo wants the document merged first or the item changes that document\./);
  });
}
