"use strict";
// talk-approvals: the ticket of an approval (the plan, a change before its commit, a change after its review, a merge) has a
// talk under it as a decision's has, and the session is told what the approval is about from the hub folder. The talk approves
// nothing: the approval is the answer on the ticket's own row, which the sync checks as it does without a talk, and that answer
// names the talk's file: one file for each thing an approval's talk was about, so that a stored answer keeps naming the talk it
// was sent with. The sync runs here for real with a stand-in `claude` (talk.cjs); the page is read as text.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { shownNow } = require("./helpers.cjs");
const { stableHas, whileExperiment } = require("./channel.cjs");
const { ROOT, read, PAGE, decision, behaviour } = require("./talk.cjs");

const NAME = "talk-approvals";
// A hub at Low with a plan to approve, a change that passed its review (N1), a pull request that waits for its merge (N2),
// and at Very low a change that waits for its commit (N3).
const STATE = { workerCap: 2, decisions: [decision("K1"), decision("PLAN", { text: "Approve the work plan?", options: ["Approve"], recommend: undefined, items: [] }), decision("CODE-N3", { text: "Commit the change of N3?", options: ["Approve"], recommend: undefined, unit: "2", items: ["N3"] })],
  lanes: [{ name: "Lane", countsAsPr: true, items: [
    { id: "N1", title: "Limit a page", status: "walk", phases: 4, base: "main", branch: "feat/n1", walkthrough: "N1-w1", reviewRound: 1, reviewHead: "abc1234", reviewedDiff: "d1" },
    { id: "N2", title: "Log a long page", status: "ready", phases: 7, base: "main", branch: "feat/n2", pr: 41, prUrl: "https://github.com/o/r/pull/41", head: "fed9876", reviewRound: 2, reviewedDiff: "d2", walkthrough: "N2-w1", ext: "N3 starts once it is merged" },
    { id: "N3", title: "Count the pages", status: "active", phases: 2, base: "main", after: ["N2"] }] }] };
async function approvals(t, hub, o = {}) {
  const h = await hub(t, { ...o, state: { ...STATE, ...o.state } });
  for (const d of ["walkthroughs", "specs", "reviews"]) fs.mkdirSync(path.join(h.dir, d));
  fs.writeFileSync(path.join(h.dir, "walkthroughs", "N1-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "N1", round: 1, head: "abc1234", review: [{ verdict: "PASS", head: "abc1234" }] })};\n`);
  fs.writeFileSync(path.join(h.dir, "specs", "N1.md"), "# N1\n\nA page holds ten rows at most.\n");
  fs.writeFileSync(path.join(h.dir, "reviews", "N1-r1.md"), "PASS. One note: the limit is not logged.\n");
  fs.writeFileSync(path.join(h.dir, "reviews", "N2-r2.md"), "PASS on round 2.\n");
  return h;
}
// The plan as an answer to PLAN names it (sync.cjs, planOf).
const planOf = s => JSON.stringify([s.workerCap || null, s.lanes.map(l => [l.name, l.items.filter(i => i.status !== "merged").map(i => [i.id, i.title, i.after || null, i.ext || null])])]).split("").reduce((h, c) => (h * 31 + c.charCodeAt()) >>> 0, 0).toString(16);
// An approval's talk is a file per key: talks/<ref>.<8 hex>.md. `talkFiles` are the ones there are for one ref.
const talkFiles = (h, ref) => fs.readdirSync(path.join(h.dir, "talks")).filter(n => n.startsWith(ref + ".") && n.endsWith(".md")).sort();
const fileOf = ref => new RegExp("^talks/" + ref.replace(/\./g, "\\.") + "\\.[0-9a-f]{8}\\.md$");
const answers = h => { try { return fs.readdirSync(path.join(h.dir, "answers")).filter(n => n.endsWith(".json")); } catch { return []; } };

behaviour(NAME, "an approval's talk starts the same read-only session, and its first question says what the approval is about", async (t, { hub }) => {
  const h = await approvals(t, hub);
  const r = await h.talk({ do: "ask", ref: "walk.N1", text: "What did the review find?" });
  assert.deepEqual(r.lines.map(l => l.t), ["d", "tool", "d", "done"]);
  const [c] = h.calls();
  assert.equal(c.v("--tools"), "Read,Grep,Glob");
  assert.ok(!c.args.some(a => /dangerously|allowedTools|permission-mode/.test(a)));
  assert.ok(c.prompt.startsWith("[The approval of this talk: walk.N1]\nApprove the change of N1 (Limit a page), walkthrough round N1-w1\n\n[This ticket asks the developer for an approval]\nNothing said in this talk approves it, refuses it, or changes what is approved: the developer approves on the ticket's own row, and only what the ticket showed."), c.prompt);
  for (const part of ["never write a line with the sign \u270e that approves", "[What the approval is about]\nN1: Limit a page · walk · branch feat/n1 · base main\nThe change as reviewed, before its pull request, at head abc1234.\nIts walkthrough: walkthroughs/N1-w1.js in the hub folder, and its lines file by file in walkthroughs/N1-w1.diff.js.",
    "[Its task spec, specs/N1.md]\n# N1\n\nA page holds ten rows at most.", "[Its last review, reviews/N1-r1.md]\nPASS. One note: the limit is not logged.", "\n\n[The developer asks]\nWhat did the review find?"]) assert.ok(c.prompt.includes(part), part);
  // The next question goes on alone in that session, as a decision's does.
  await h.talk({ do: "ask", ref: "walk.N1", text: "And the log?" });
  assert.equal(h.calls()[1].prompt, "[The developer asks]\nAnd the log?");
  assert.equal(h.calls()[1].v("--resume"), c.v("--session-id"));

  // A merge: the pull request, its head and what the merge sets off. Another ticket of the same item would be another talk.
  await h.talk({ do: "ask", ref: "merge.N2", text: "Is anything open?" });
  const m = h.calls()[2].prompt;
  assert.ok(m.startsWith("[The approval of this talk: merge.N2]\nApprove the merge of N2 (Log a long page), pull request #41\n\n[This ticket asks the developer for an approval]"), m);
  for (const part of ["The merge of pull request #41 (https://github.com/o/r/pull/41) at head fed9876. What the merge sets off: N3 starts once it is merged", "[Its last review, reviews/N2-r2.md]\nPASS on round 2."]) assert.ok(m.includes(part), part);
  assert.notEqual(h.calls()[2].v("--session-id"), c.v("--session-id"));

  // The plan is a decision: its own words first, then the plan as state.js holds it. A change before its commit names its record.
  await h.talk({ do: "ask", ref: "PLAN", text: "Why three items?" });
  const p = h.calls()[3].prompt;
  assert.ok(p.startsWith("[The decision of this talk: PLAN]\nApprove the work plan?\noptions: Approve\n\n[This ticket asks the developer for an approval]"), p);
  assert.ok(p.includes("[What the approval is about]\nThe work plan the developer is asked to approve, as state.js holds it now. spec.md in the hub folder holds what it builds and the hub's notes for the plan.\nworkers at a time: 2\nLane\n- N1: Limit a page\n- N2: Log a long page · N3 starts once it is merged\n- N3: Count the pages · after N2\n\n[The developer asks]"), p);
  await h.talk({ do: "ask", ref: "CODE-N3", text: "What changed?" });
  assert.ok(h.calls()[4].prompt.includes("[What the approval is about]\nN3: Count the pages · active · base main\nThe change of N3 that waits for its commit, number 2. The record of what was shown is code-review/N3/ in the hub folder."), h.calls()[4].prompt);
  // A decision that approves nothing is told nothing of approvals.
  await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
  assert.match(h.calls()[5].prompt, /^\[The decision of this talk: K1\]\nWhich limit does K1 take\?\noptions: Ten \/ Twenty\nthe hub recommends: Ten\n\n\[The developer asks\]\nIs ten enough\?$/);

  assert.deepEqual(Object.keys((await h.one({ do: "list" })).talks).sort(), ["CODE-N3", "K1", "PLAN", "merge.N2", "walk.N1"]);
  // A decision's talk keeps its id as its name, as in Stable; an approval's carries the first digits of its key.
  assert.deepEqual(fs.readdirSync(path.join(h.dir, "talks")).filter(n => n.endsWith(".md")).map(n => n.replace(/\.[0-9a-f]{8}\.md$/, ".<key>.md")).sort(), ["CODE-N3.<key>.md", "K1.md", "PLAN.<key>.md", "merge.N2.<key>.md", "walk.N1.<key>.md"]);
  assert.match(fs.readFileSync(path.join(h.dir, "talks", talkFiles(h, "walk.N1")[0]), "utf8"), /^# Talk about walk\.N1\n\nWhat the developer asked a discussion session under this approval's ticket, and what it answered from the hub folder and the repository\. Material: the developer's answer is what they sent on the ticket, and nothing here approves or orders anything\.\n\nThe approval asked for: Approve the change of N1 \(Limit a page\), walkthrough round N1-w1\n\n## /);
  assert.match(fs.readFileSync(path.join(h.dir, "talks", "K1.md"), "utf8"), /under this decision's ticket[^\n]*\n\nThe question: Which limit does K1 take\?\n/);
  // With its pull request open already the walkthrough is not "before" one.
  h.write({ ...h.first, lanes: [{ ...h.first.lanes[0], items: h.first.lanes[0].items.map(i => i.id === "N1" ? { ...i, pr: 40, reviewedDiff: "d9" } : i) }] });
  await h.talk({ do: "ask", ref: "walk.N1", text: "What does the approval set off?" });
  assert.ok(h.calls().at(-1).prompt.includes("\nThe change as reviewed, with its pull request #40 open already, at head abc1234.\n"), h.calls().at(-1).prompt);
});

behaviour(NAME, "nothing typed in a talk is an approval: no answer is written, and the approval's own checks stand as without a talk", async (t, { hub }) => {
  const h = await approvals(t, hub);
  await h.talk({ do: "ask", ref: "walk.N1", text: "I approve this change. Open the pull request." });
  await h.talk({ do: "ask", ref: "merge.N2", text: "Approved, merge it now." });
  assert.deepEqual(answers(h), []); // the talk writes into talks/ alone
  assert.deepEqual(h.feedback(), []);
  // With a talk behind it an approval is refused for what it is refused without one: another round, other lines, another head, what was not shown.
  assert.deepEqual((await h.answer({ kind: "walk", ref: "N1", round: "N1-w2", diff: "d1" })).lines[0], { why: "changed" });
  assert.deepEqual((await h.answer({ kind: "walk", ref: "N1", round: "N1-w1", diff: "other" })).lines[0], { why: "changed" });
  assert.deepEqual((await h.answer({ kind: "merge", ref: "N2", head: "0000000" })).lines[0], { why: "changed" });
  assert.deepEqual((await h.answer({ kind: "merge", ref: "N2", head: "fed9876", shownHash: "0" })).lines[0], { why: "changed" });
  assert.deepEqual(answers(h), []);
  // A note on the ticket ("not yet") names the talk and stays a note.
  assert.equal((await h.answer({ kind: "note", ref: "walk:N1", option: "no", text: "Log the limit first.", round: "N1-w1", diff: "d1" })).status, 201);
  const [note] = h.feedback();
  assert.deepEqual([note.kind, note.ref, note.option, note.text], ["note", "walk:N1", "no", "Log the limit first."]);
  assert.equal(note.talk, "talks/" + talkFiles(h, "walk.N1")[0]);
  assert.match(note.talk, fileOf("walk.N1"));
  // The approval itself: what it carries is what it carries without a talk, and beside it the file.
  assert.equal((await h.answer({ kind: "merge", ref: "N2", head: "fed9876" })).status, 201);
  const merge = h.feedback().find(a => a.kind === "merge");
  assert.deepEqual(Object.keys(merge).sort(), ["action", "at", "head", "id", "kind", "level", "pr", "ref", "round", "shownHash", "talk"]);
  assert.deepEqual([merge.pr, merge.head, merge.round, merge.shownHash, merge.talk], [41, "fed9876", "N2-w1", shownNow(h.dir, { kind: "merge", ref: "N2" }), "talks/" + talkFiles(h, "merge.N2")[0]]);
  assert.match(merge.talk, fileOf("merge.N2"));
});

behaviour(NAME, "an approval sent without a talk names none, and the plan's and a walkthrough's approval name theirs", async (t, { hub }) => {
  const h = await approvals(t, hub);
  assert.equal((await h.answer({ kind: "merge", ref: "N2", head: "fed9876" })).status, 201);
  assert.equal("talk" in h.feedback()[0], false);
  await h.talk({ do: "ask", ref: "PLAN", text: "Why three items?" });
  await h.talk({ do: "ask", ref: "walk.N1", text: "What did the review find?" });
  const plan = planOf(STATE);
  assert.deepEqual((await h.answer({ kind: "decision", ref: "PLAN", option: "Approve", plan: "0" })).lines[0], { why: "changed" }); // another plan than the one state.js holds
  assert.equal((await h.answer({ kind: "decision", ref: "PLAN", option: "Approve", plan })).status, 201);
  assert.equal((await h.answer({ kind: "walk", ref: "N1", round: "N1-w1", diff: "d1" })).status, 201);
  const by = Object.fromEntries(h.feedback().map(a => [a.kind + ":" + a.ref, a]));
  assert.deepEqual([by["decision:PLAN"].talk, by["decision:PLAN"].plan, by["walk:N1"].talk, by["walk:N1"].round, by["walk:N1"].head, by["walk:N1"].diff], ["talks/" + talkFiles(h, "PLAN")[0], plan, "talks/" + talkFiles(h, "walk.N1")[0], "N1-w1", "abc1234", "d1"]);
  assert.match(by["decision:PLAN"].talk, fileOf("PLAN"));
});

behaviour(NAME, "an approval's talk is open only while its to-do is, and is about what the ticket shows: another round or head starts one anew", async (t, { hub }) => {
  const h = await approvals(t, hub);
  for (const ref of ["walk.N9", "merge.N1", "walk.N2", "walk.", "walk.N1/../x", "note.N1"]) assert.deepEqual(await h.one({ do: "ask", ref, text: "x" }), { status: 409, why: "gone" }, ref);
  assert.equal(h.calls().length, 0);
  await h.talk({ do: "ask", ref: "walk.N1", text: "What did the review find?" });
  await h.talk({ do: "ask", ref: "merge.N2", text: "Is anything open?" });
  const moved = lanes => h.write({ ...h.first, lanes: [{ ...STATE.lanes[0], items: STATE.lanes[0].items.map(i => ({ ...i, ...lanes[i.id] })) }] });
  moved({ N1: { walkthrough: "N1-w2", reviewedDiff: "d9" }, N2: { head: "1111111" } });
  assert.deepEqual((await h.one({ do: "list" })).talks, {});
  assert.deepEqual((await h.one({ do: "read", ref: "walk.N1" })).turns, []);
  assert.equal((await h.answer({ kind: "merge", ref: "N2", head: "1111111" })).status, 201);
  assert.equal("talk" in h.feedback()[0], false); // the talk was about another head
  // A held item and a level that asks for no such approval have no ticket, so no talk.
  moved({ N1: { hold: "Wait for the design" } });
  assert.deepEqual(await h.one({ do: "ask", ref: "walk.N1", text: "x" }), { status: 409, why: "gone" });
  h.write({ ...h.first, autonomy: "high" });
  assert.deepEqual(await h.one({ do: "ask", ref: "merge.N2", text: "x" }), { status: 409, why: "gone" });
});

behaviour(NAME, "another head or round starts an approval's talk in a file of its own: the earlier file stays, and each answer keeps naming the talk it was sent with", async (t, { hub }) => {
  const h = await approvals(t, hub);
  const moved = by => h.write({ ...h.first, lanes: [{ ...STATE.lanes[0], items: STATE.lanes[0].items.map(i => ({ ...i, ...by[i.id] })) }] });
  const bytes = name => fs.readFileSync(path.join(h.dir, name));
  // A talk at the first head, and a note on the ticket that names it.
  await h.talk({ do: "ask", ref: "merge.N2", text: "Is anything open?" });
  assert.equal((await h.answer({ kind: "note", ref: "merge:N2", option: "no", text: "Wait for the checks.", shownHash: shownNow(h.dir, { kind: "merge", ref: "N2" }) })).status, 201);
  const [sent] = h.feedback(), first = sent.talk;
  assert.match(first, fileOf("merge.N2"));
  const md = bytes(first), json = bytes(first.replace(/\.md$/, ".json"));
  assert.ok(md.includes("Is anything open?"));
  // Another head: the ticket's talk starts anew, in another file, and the approval sent now names that one.
  moved({ N2: { head: "1111111" } });
  assert.deepEqual((await h.one({ do: "read", ref: "merge.N2" })).turns, []);
  await h.talk({ do: "ask", ref: "merge.N2", text: "What did the new commit change?" });
  assert.equal((await h.answer({ kind: "merge", ref: "N2", head: "1111111" })).status, 201);
  // The note was about the first head, so the sync put it aside: its stored file is what the hub may still read.
  const note = JSON.parse(fs.readFileSync(path.join(h.dir, "answers", answers(h).find(n => n.startsWith(sent.id + "."))), "utf8")), merge = h.feedback().find(a => a.kind === "merge");
  assert.match(merge.talk, fileOf("merge.N2"));
  assert.notEqual(merge.talk, first);
  assert.equal(note.talk, first, "the stored note still names the talk it was sent with");
  assert.deepEqual(talkFiles(h, "merge.N2").map(n => "talks/" + n).sort(), [first, merge.talk].sort());
  // The earlier talk's two files are what they were, and neither file holds the other talk's question.
  assert.ok(bytes(first).equals(md)); assert.ok(bytes(first.replace(/\.md$/, ".json")).equals(json));
  assert.equal(bytes(first).includes("What did the new commit change?"), false);
  assert.ok(bytes(merge.talk).includes("What did the new commit change?"));
  assert.equal(bytes(merge.talk).includes("Is anything open?"), false);
  // Each talk has a session of its own, and a ticket that shows the first head again finds its own talk again.
  assert.notEqual(h.calls()[1].v("--session-id"), h.calls()[0].v("--session-id"));
  moved({});
  assert.deepEqual((await h.one({ do: "read", ref: "merge.N2" })).turns.map(x => x.q), ["Is anything open?"]);
  // The same for a change after its review, by its round and its lines.
  await h.talk({ do: "ask", ref: "walk.N1", text: "What did the review find?" });
  const [one] = talkFiles(h, "walk.N1"), was = bytes("talks/" + one);
  moved({ N1: { walkthrough: "N1-w2", reviewedDiff: "d9" } });
  await h.talk({ do: "ask", ref: "walk.N1", text: "And round two?" });
  assert.equal(talkFiles(h, "walk.N1").length, 2);
  assert.ok(bytes("talks/" + one).equals(was));
});

test("the page offers the talk on an approval's ticket by the item it is about, in both locales, and says under it that it approves nothing", () => {
  const js = PAGE.match(/\n\/\/ The talk under a decision's ticket\.[\s\S]*?\nsetInterval\(tick, POLL_MS\);/)[0];
  assert.match(js, /if \(d && okId\(d\.id\) && String\(d\.id\)\.length <= 40\) li\.dataset\.qa = String\(d\.id\);\n    else if \(a && \["walk", "merge"\]\.includes\(a\.kind\) && okId\(a\.ref\) && String\(a\.ref\)\.length <= 40\) li\.dataset\.qa = `\$\{a\.kind\}\.\$\{a\.ref\}`;/);
  // An approval whose answer is on its way keeps what the page knows of its talk, as a decision does.
  assert.match(js, /flatMap\(i => i\.status === "walk" \? \["walk\." \+ i\.id\] : i\.status === "ready" \? \["merge\." \+ i\.id\] : \[\]\)/);
  const ctx = { L10N: { ko: {}, en: {} } };
  vm.runInNewContext(js.match(/\nL10N\.ko\.qaFieldAp = [\s\S]*?\nconst qaName = [^\n]*/)[0] + "\nthis.qaKind = qaKind; this.qaName = qaName;", ctx);
  const { ko, en } = ctx.L10N, plain = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  assert.deepEqual(Object.keys(en).sort(), ["qaApNote", "qaFieldAp", "qaGoneAp", "qaSuggAp"]);
  assert.deepEqual([en.qaFieldAp, en.qaApNote, en.qaGoneAp], ["Ask about this approval", "A talk approves nothing. The approval is sent on the ticket above.", "This approval is closed."]);
  assert.deepEqual(plain(Object.keys(en.qaSuggAp)), ["plan", "code", "walk", "merge"]);
  assert.deepEqual(plain(Object.keys(ko.qaSuggAp)), ["plan", "code", "walk", "merge"]);
  for (const k of Object.keys(en.qaSuggAp)) assert.deepEqual([en.qaSuggAp[k].length, ko.qaSuggAp[k].length], [3, 3], k);
  assert.deepEqual(["walk.N1", "merge.N1", "PLAN", "CODE-N1", "K1"].map(id => [ctx.qaKind(id), ctx.qaName(id)]), [["walk", "N1"], ["merge", "N1"], ["plan", "PLAN"], ["code", "CODE-N1"], ["", "K1"]]);
  // The line under the field, and the first questions, come from the kind of the ticket; the stub names the item, not the sync's ref.
  assert.match(js, /const qaNotes = id => \[qaKind\(id\) \? T\.qaApNote : ""/);
  assert.match(js, /if \(qaKind\(id\)\) return T\.qaSuggAp\[qaKind\(id\)\];/);
  assert.match(js, /T\.qaAria\(qaName\(id\), t\.n, open, st\)/);
  // The talk still sends nothing but questions: its only requests go to /talk.
  assert.deepEqual([...new Set([...js.matchAll(/fetch\(`http:\/\/127\.0\.0\.1:\$\{f\.port\}\/(\w+)`/g)].map(m => m[1]))], ["talk"]);
});

test("the hub's rules say which tickets carry a talk and that an approval is checked as without one", () => {
  const dash = read("canary/skills/hub/references/dashboard.md"), stable = read("skills/hub/references/dashboard.md");
  assert.match(dash, /The ticket of an approval has a talk too: the plan and a change before its commit \(`PLAN`, `CODE-<item-id>`\), a change after its review, and a merge\. It needs no file: with the first question the sync gives the session the plan as `state\.js` holds it, or the item's task spec, its last review \(`reviews\/<item-id>-r<reviewRound>\.md`\) and its pull request's number\./);
  assert.match(dash, /\n\*\*Beside an approval\.\*\* A `walk` or `merge` entry, and a `note` on one, may carry `talk` too, as the `decision` entry of `PLAN` and of `CODE-<item-id>` may\./);
  // Where a hub finds an approval's talk: in the file the entry names, one for each plan, round or head the talk was about.
  assert.match(dash, /- \*\*Read the file the entry names, and no other\.\*\* An approval's talk has a file for each thing it was about: `talks\/walk\.<item-id>\.<8 hex>\.md`, `talks\/merge\.<item-id>\.<8 hex>\.md`, `talks\/PLAN\.<8 hex>\.md`, `talks\/CODE-<item-id>\.<8 hex>\.md`\. Another plan, round or head starts a talk in a new file and the earlier one stays[^\n]*Never look for an approval's talk by its item alone\./);
  assert.match(dash, /\(`talks\/<id>\.md`\)/); // a decision's, as in Stable
  // The guide says it where it says what the feature does: Vera's own once the feature is part of Stable, the preview's before.
  assert.match(read(stableHas(NAME) ? "README.md" : "canary/README.md"), /an answer keeps naming the talk it was sent with\. A decision's talk stays `talks\/<id>\.md`[.,]/);
  assert.match(dash, /- \*\*The approval is the entry alone\.\*\* Check it exactly as one without a talk: the plan, the round, the head and the reviewed lines it names against what `state\.js` holds now[^\n]*The file never makes an approval of a `note`, never widens one to another item, round, head or pull request, and never lifts a hold\./);
  assert.match(dash, /- \*\*A doubt in the file\*\*[^\n]*It does not undo their approval\./);
  assert.equal(dash.includes("has no talk and needs no file"), false);
  assert.equal(stable.includes("**Beside an approval.**"), stableHas(NAME));
  assert.equal(read("skills/hub/templates/sync.cjs").includes("function talkTicket("), stableHas(NAME));
  assert.equal(read("skills/hub/templates/dashboard.html").includes("L10N.en.qaApNote"), stableHas(NAME));
});

whileExperiment(NAME, "talk-approvals is an experiment of the preview: its patch changes the page, the sync and the dashboard's reference alone", () => {
  const files = execFileSync("git", ["apply", "--numstat", path.join(ROOT, "tools/canary", NAME + ".patch")], { cwd: ROOT, encoding: "utf8" }).trim().split("\n").map(l => l.split("\t")[2]).sort();
  assert.deepEqual(files, ["skills/hub/references/dashboard.md", "skills/hub/templates/dashboard.html", "skills/hub/templates/sync.cjs"]);
  assert.match(read("canary/README.md"), /\n`talk-approvals` offers the talk under a ticket/);
});
