"use strict";
// Keeps true: a hub fills a free place under the ceiling at every point at which an item can start, not only after a merge or a
// report. The case behind it: a docs PR opened in a repo where no CI runs, two independent items waited for nothing else, and the
// hub left three of four places free until the docs worker's report, minutes later. The rule on what can start allowed both
// (references/splitting.md), and the sync named both as next; the Loop only looked after an approval, a merge, a worker_done or a
// park. Read in both channels, since the text is shared.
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
    for (const words of ["After every event you handle", "a `pr-open` or `ci-green` status", "a report", "an approval", "a merge", "an answered decision", "a park or a drop", "a changed ceiling or level",
      "the last step of a resume and of the steps after a compaction", "before you end a turn to wait", "by step 6 of [start.md](start.md)", "until no place is free or none can start"]) assert.ok(when.includes(words), words);
  });

  test(`${channel}: a PR that opened with no check is decided at once, and only "No CI runs here" starts the item behind it`, () => {
    const opened = sub("A PR that just opened.");
    assert.match(opened, /With checks that run, the item behind it waits for them/, "waiting for CI is not a free place");
    assert.match(opened, /shows no check at `pr-open`[^\n]*read the table of \[no-ci\.md\]\(no-ci\.md\) now, not at the worker's report/);
    assert.match(opened, /Only \*\*No CI runs here\*\* lets the item start, and only when the PR's head is the `reviewHead` of its item/);
    assert.match(opened, /For every other case do nothing of that file yet, and do not reopen the PR/);
    const early = read("references/no-ci.md").split("\n## Before the worker's report\n")[1] || "";
    assert.match(early, /5 minutes after its push/);
    assert.match(early, /\*\*No CI runs here\*\*, with the PR's head equal to its item's `reviewHead`: the item behind it can start now/);
    assert.match(early, /The PR's own item stays `pr` until its worker's report/);
    assert.match(early, /Any other case: wait for the report, and do not reopen the PR for it\./);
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
