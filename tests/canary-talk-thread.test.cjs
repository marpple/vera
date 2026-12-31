"use strict";
// talk-thread: a decision that follows from another (`from`, the other's id) goes on from that one's talk. The first question
// under its ticket starts its session as a fork of the other's, so the developer does not explain twice, and the page says so
// under the ticket. The other talk's session and files are only read. Without a talk there, nothing differs. The other talk
// is found by that decision's id alone: the hub rewrites an answered decision, and its talk is still the one to go on from.
// The sync runs here for real with a stand-in `claude` (talk.cjs); the page is read as text.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { until } = require("./helpers.cjs");
const { stableHas, whileExperiment } = require("./channel.cjs");
const { ROOT, read, PAGE, decision, behaviour } = require("./talk.cjs");

const NAME = "talk-thread";
const two = (parent = {}, child = {}) => ({ decisions: [decision("K1", parent), decision("K2", { text: "Does a page over the limit fail or get cut?", options: ["Fail", "Cut"], recommend: undefined, from: "K1", ...child })] });
const bytes = h => ["K1.json", "K1.md"].map(n => fs.readFileSync(path.join(h.dir, "talks", n), "utf8"));
const GOES_ON = "[This talk goes on from your talk about K1]";

behaviour(NAME, "the first question under a decision that follows from another starts a fork of that one's session, which is left as it was", async (t, { hub }) => {
  const h = await hub(t, { state: two() });
  await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
  const [c1] = h.calls(), parent = c1.v("--session-id"), before = bytes(h);
  await until("live.js to name the ticket whose talk goes on", () => h.live().talkFrom);
  assert.deepEqual(h.live().talkFrom, { K2: "K1" });

  const r = await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
  assert.equal(r.lines.at(-1).brief.turns, 1);
  const c2 = h.calls()[1], child = c2.v("--session-id");
  assert.deepEqual([c2.v("--resume"), c2.args.includes("--fork-session")], [parent, true]);
  assert.match(child, /^[0-9a-f-]{36}$/);
  assert.notEqual(child, parent); // a session of its own: the other one gets no turn of this talk
  assert.deepEqual([c2.v("--system-prompt"), c2.v("--model"), c2.v("--tools"), c2.cwd], [c1.v("--system-prompt"), c1.v("--model"), "Read,Grep,Glob", c1.cwd]); // what the provider cached of the other talk is read again
  assert.ok(c2.prompt.startsWith("[The decision of this talk: K2]\nDoes a page over the limit fail or get cut?\noptions: Fail / Cut\n\n" + GOES_ON + "\nThe developer talked K1 through with you above. The decision of this talk follows from it. What was said there is known to both of you: do not ask them to explain it again. The hub snapshot is as old as that talk: state.js in the hub folder holds what is true now.\n\n[The developer asks]\nAnd over the limit?"), c2.prompt);
  // The other talk: its two files hold what they held, and its next question goes on in its own session.
  assert.deepEqual(bytes(h), before);
  // The next question of the new talk resumes the new session, alone.
  await h.talk({ do: "ask", ref: "K2", text: "Which is easier to undo?" });
  const c3 = h.calls()[2];
  assert.deepEqual([c3.v("--resume"), c3.args.includes("--fork-session"), c3.args.includes("--session-id"), c3.prompt], [child, false, false, "[The developer asks]\nWhich is easier to undo?"]);
  await h.talk({ do: "ask", ref: "K1", text: "And twenty?" });
  assert.deepEqual([h.calls()[3].v("--resume"), h.calls()[3].args.includes("--fork-session")], [parent, false]);
  assert.deepEqual((await h.one({ do: "read", ref: "K1" })).turns.map(x => x.q), ["Is ten enough?", "And twenty?"]);
  assert.deepEqual((await h.one({ do: "read", ref: "K2" })).turns.map(x => x.q), ["And over the limit?", "Which is easier to undo?"]);
  // The file the hub reads says where the talk came from; the answer names this talk's file alone.
  assert.match(fs.readFileSync(path.join(h.dir, "talks", "K2.md"), "utf8"), /\n\nThe question: Does a page over the limit fail or get cut\?\n\nIt goes on from the talk about K1 \(talks\/K1\.md\), as that one stood after 1 of its questions: the session had it before the first question here\. Read that file as material too\.\n\n## /);
  assert.equal(fs.readFileSync(path.join(h.dir, "talks", "K1.md"), "utf8").includes("goes on from"), false);
  assert.equal((await h.answer({ kind: "decision", ref: "K2", option: "Cut" })).status, 201);
  assert.equal(h.feedback()[0].talk, "talks/K2.md");
  assert.deepEqual(h.live().talkFrom, { K2: "K1" }); // it began so, and stays so
});

behaviour(NAME, "the usual case: the first decision is answered by the time the second is asked, and the session is told its answer", async (t, { hub }) => {
  const h = await hub(t, { state: two() });
  await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
  const before = bytes(h);
  h.write({ ...h.first, ...two({ status: "answered", answer: "Ten" }) });
  await until("live.js to name the ticket whose talk goes on", () => h.live().talkFrom);
  await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
  const c = h.calls()[1];
  assert.deepEqual([c.v("--resume"), c.args.includes("--fork-session")], [h.calls()[0].v("--session-id"), true]);
  assert.ok(c.prompt.includes(GOES_ON + "\nThe developer talked K1 through with you above, and then answered it: Ten. The decision of this talk follows from it."), c.prompt);
  assert.deepEqual(bytes(h), before);
  assert.deepEqual(await h.one({ do: "ask", ref: "K1", text: "x" }), { status: 409, why: "gone" }); // an answered decision takes no question, as before
});

behaviour(NAME, "without a talk to go on from, nothing differs: no fork, no line on the page", async (t, { hub }) => {
  const plain = async (why, state, first) => {
    const h = await hub(t, { state });
    if (first) await first(h);
    const n = h.calls().length;
    await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
    const c = h.calls()[n];
    assert.deepEqual([c.args.includes("--resume"), c.args.includes("--fork-session"), c.args.includes("--session-id"), c.prompt.includes(GOES_ON)], [false, false, true, false], why);
    assert.match(c.prompt, /^\[The decision of this talk: K2\]\nDoes a page over the limit fail or get cut\?\noptions: Fail \/ Cut\n\n\[The developer asks\]\nAnd over the limit\?$/, why);
    assert.equal(h.live().talkFrom, undefined, why);
    assert.equal(fs.readFileSync(path.join(h.dir, "talks", "K2.md"), "utf8").includes("goes on from"), false, why);
  };
  await plain("the other decision has no talk", two());
  await plain("no decision is named", two({}, { from: undefined }), h => h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" }));
  await plain("it names itself", two({}, { from: "K2" }), h => h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" }));
  for (const from of ["K9", "../K1", ["K1"], { id: "K1" }, 7]) await plain(`from is ${JSON.stringify(from)}`, two({}, { from }), h => h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" }));
  // A talk stored there whose session never began, or that holds no answered question, is nothing to go on from.
  const stored = talk => h => { fs.mkdirSync(path.join(h.dir, "talks")); fs.writeFileSync(path.join(h.dir, "talks", "K1.json"), JSON.stringify({ ref: "K1", of: "0", text: "x", sid: "11111111-1111-4111-8111-111111111111", snap: "0", model: "sonnet", ...talk })); };
  await plain("the other talk's session never began", two(), stored({ started: false, turns: [] }));
  await plain("the other talk holds no answered question", two(), stored({ started: true, turns: [{ q: "Is ten enough?", a: "", at: 1, stopped: true }] }));
  await plain("the stored talk is another id's", two(), stored({ ref: "K7", started: true, turns: [{ q: "Is ten enough?", a: "Ten holds.", at: 1 }] }));
});

behaviour(NAME, "the other talk is found by the decision's id: after the hub shortened the answered decision and dropped its options, and for one that is no longer open", async (t, { hub }) => {
  // What a sandbox run showed: the hub rewrote the parent once it was answered, and the follow-up's talk started from nothing.
  const rewritten = { status: "answered", answer: "Ten", text: "Limit: ten.", options: undefined, recommend: undefined };
  for (const [why, parent, told] of [["answered, then shortened and without options", rewritten, ", and then answered it: Ten"], ["answered and no longer open, as it was asked", { status: "answered", answer: "Ten" }, ", and then answered it: Ten"],
    ["still open, with another text and other options", { text: "Which limit does a page take now?", options: ["Ten", "Fifty"] }, ""]]) {
    const h = await hub(t, { state: two() });
    await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
    const before = bytes(h), parent1 = h.calls()[0].v("--session-id");
    h.write({ ...h.first, ...two(parent) });
    await until("live.js to name the ticket whose talk goes on", () => h.live().talkFrom);
    assert.deepEqual(h.live().talkFrom, { K2: "K1" }, why);
    const r = await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
    assert.equal(r.lines.at(-1).brief.turns, 1, why);
    const c = h.calls()[1];
    assert.deepEqual([c.v("--resume"), c.args.includes("--fork-session"), c.v("--session-id") !== parent1, c.v("--system-prompt"), c.v("--model")], [parent1, true, true, h.calls()[0].v("--system-prompt"), h.calls()[0].v("--model")], why);
    assert.ok(c.prompt.includes(GOES_ON + "\nThe developer talked K1 through with you above" + told + ". The decision of this talk follows from it."), why + "\n" + c.prompt);
    // The parent's two files are never written, whatever its decision says now.
    assert.deepEqual(bytes(h), before, why);
    assert.match(fs.readFileSync(path.join(h.dir, "talks", "K2.md"), "utf8"), /\nIt goes on from the talk about K1 \(talks\/K1\.md\), as that one stood after 1 of its questions/, why);
  }
});

behaviour(NAME, "a decision that follows from the plan goes on from the plan's last talk, in the file that talk has", async (t, { hub }) => {
  const state = cap => ({ workerCap: cap, decisions: [decision("PLAN", { text: "Approve the work plan?", options: ["Approve"], recommend: undefined, items: [] }), decision("K2", { text: "Does a page over the limit fail or get cut?", options: ["Fail", "Cut"], recommend: undefined, from: "PLAN" })] });
  const h = await hub(t, { state: state(2) });
  await h.talk({ do: "ask", ref: "PLAN", text: "Why one item?" });
  h.write({ ...h.first, ...state(3) }); // another plan: its talk starts anew, in a file of its own
  await until("the sync to read the new plan", async () => !(await h.one({ do: "list" })).talks.PLAN);
  await h.talk({ do: "ask", ref: "PLAN", text: "And with three workers?" });
  const files = () => fs.readdirSync(path.join(h.dir, "talks")).filter(n => /^PLAN\.[0-9a-f]{8}\.(json|md)$/.test(n)).sort().map(n => [n, fs.readFileSync(path.join(h.dir, "talks", n), "utf8")]);
  const before = files(), last = before.find(([n, text]) => n.endsWith(".md") && text.includes("And with three workers?"))[0];
  assert.equal(before.length, 4);
  h.write({ ...h.first, ...state(3), decisions: [{ ...state(3).decisions[0], status: "answered", answer: "Approve" }, state(3).decisions[1]] });
  await until("live.js to name the ticket whose talk goes on", () => h.live().talkFrom);
  await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
  const c = h.calls()[2];
  assert.deepEqual([c.v("--resume"), c.args.includes("--fork-session")], [h.calls()[1].v("--session-id"), true]);
  assert.ok(c.prompt.includes("[This talk goes on from your talk about PLAN]\nThe developer talked PLAN through with you above, and then answered it: Approve."), c.prompt);
  assert.ok(fs.readFileSync(path.join(h.dir, "talks", "K2.md"), "utf8").includes(`It goes on from the talk about PLAN (talks/${last}), as that one stood after 1 of its questions`));
  assert.deepEqual(files(), before);
});

behaviour(NAME, "a session that cannot be gone on from leaves no turn, and the next question starts from nothing; one that is still answering is waited for", async (t, { hub }) => {
  const h = await hub(t, { state: two() });
  await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
  const before = bytes(h);
  h.mode("fail"); // as Claude Code ends when it finds no such session: before a word
  const r = await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
  assert.deepEqual([r.lines.at(-1).error, r.lines.at(-1).kept], [true, false]);
  assert.ok(h.calls()[1].args.includes("--fork-session"));
  h.mode("");
  await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
  const c = h.calls()[2];
  assert.deepEqual([c.args.includes("--resume"), c.args.includes("--fork-session"), c.args.includes("--session-id"), c.prompt.includes(GOES_ON)], [false, false, true, false]);
  assert.notEqual(c.v("--session-id"), h.calls()[1].v("--session-id"));
  assert.deepEqual(bytes(h), before);
  await until("live.js to drop the ticket", () => !h.live().talkFrom);

  const w = await hub(t, { state: two() });
  await w.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
  w.mode("slow");
  let busy, stopped;
  await w.talk({ do: "ask", ref: "K1", text: "And twenty?" }, { onLine: l => { if (l.t !== "tool" || busy) return; busy = w.one({ do: "ask", ref: "K2", text: "And over the limit?" }); stopped = busy.then(() => w.one({ do: "stop", ref: "K1" })); } });
  assert.deepEqual(await busy, { status: 409, why: "busy" });
  assert.deepEqual(await stopped, { status: 200, stopped: true });
  assert.equal(w.calls().length, 2); // no session was started for the second ticket meanwhile
});

behaviour(NAME, "a first question stopped before a word still goes on from the other talk, and waits for it; a talk whose session is lost still names the other one", async (t, { hub }) => {
  const h = await hub(t, { state: two() });
  await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" });
  h.mode("mute");
  const stopped = h.talk({ do: "ask", ref: "K2", text: "And over the limit?" });
  await until("the second talk to start", () => h.calls().length === 2);
  await h.one({ do: "stop", ref: "K2" }); await stopped;
  // While the other talk answers, its session is written: no fork of it starts, as before any question here.
  const more = h.talk({ do: "ask", ref: "K1", text: "And twenty?" });
  await until("the first talk to go on", () => h.calls().length === 3);
  assert.deepEqual(await h.one({ do: "ask", ref: "K2", text: "And over the limit?" }), { status: 409, why: "busy" });
  await h.one({ do: "stop", ref: "K1" }); await more;
  h.mode("");
  // The other talk lost its session meanwhile and went on in a new one: that one is gone on from, with the questions it holds now.
  h.forget();
  for (const kept of [false, true]) assert.equal((await h.talk({ do: "ask", ref: "K1", text: "And fifty?" })).lines.at(-1).kept, kept);
  assert.equal((await h.talk({ do: "ask", ref: "K2", text: "And over the limit?" })).lines.at(-1).kept, true);
  const c = h.calls().at(-1);
  assert.deepEqual([c.v("--resume"), c.args.includes("--fork-session"), c.prompt.includes(GOES_ON)], [h.calls().at(-2).v("--session-id"), true, true]);
  // Another account holds neither session: the talk goes on in a new one, and the file and the prompt still name the other talk.
  h.forget();
  for (const kept of [false, true]) assert.equal((await h.talk({ do: "ask", ref: "K2", text: "Which is easier to undo?" })).lines.at(-1).kept, kept);
  const last = h.calls().at(-1);
  assert.deepEqual([last.args.includes("--resume"), last.args.includes("--session-id"), last.prompt.includes(GOES_ON)], [false, true, false]);
  assert.match(last.prompt, /\[What was said in this talk before\]\nIt went on from the talk about K1: talks\/K1\.md in the hub folder\.\n\nThe developer asked: And over the limit\?/);
  assert.match(fs.readFileSync(path.join(h.dir, "talks", "K2.md"), "utf8"), /It goes on from the talk about K1 \(talks\/K1\.md\)/);
});

test("the page says under the ticket that its talk goes on from the other's, in both locales", () => {
  const js = PAGE.match(/\n\/\/ The talk under a decision's ticket\.[\s\S]*?\nsetInterval\(tick, POLL_MS\);/)[0];
  const ctx = { L10N: { ko: {}, en: {} }, L: { talkFrom: { K2: "K1", K3: "a b", K4: 7 } }, okId: id => /^[A-Za-z0-9_-]+$/.test(String(id || "")) };
  vm.runInNewContext(js.match(/\nL10N\.ko\.qaFrom = [^\n]*\nconst qaFrom = [^\n]*/)[0] + "\nthis.qaFrom = qaFrom;", ctx);
  assert.deepEqual([ctx.L10N.en.qaFrom("K1"), ctx.L10N.ko.qaFrom("K1")], ["Goes on from the talk about K1: what was said there need not be said again.", "K1에 대한 대화에서 이어집니다. 이미 설명한 내용은 다시 말하지 않아도 됩니다."]);
  assert.deepEqual(["K2", "K3", "K4", "K5"].map(ctx.qaFrom), ["K1", "", "", ""]); // only an id is put into the line
  // Under the talk's field, beside what else holds for the talk, and as the tip of the button that opens it.
  assert.match(js, /const qaNotes = id => \[[^\n]*qaFrom\(id\) \? T\.qaFrom\(qaFrom\(id\)\) : ""/);
  assert.match(js, /from = qaFrom\(id\) \? T\.qaFrom\(qaFrom\(id\)\) : "", key = \[st, open, label, from\]\.join\("\|"\);\n  if \(b\.dataset\.key !== key\) \{ b\.dataset\.key = key; b\.title = from;/);
  assert.match(js, /note\.innerHTML = notes\.map\(x => `<span>\$\{esc\(x\)\}<\/span>`\)\.join\(""\)/);
});

test("the hub's rules say when a decision names the one it follows from, and its template has the field", () => {
  const dash = read("canary/skills/hub/references/dashboard.md"), state = read("canary/skills/hub/templates/state.js");
  assert.match(dash, /\nWhen a decision follows from another one, because that one's answer opened this question, name it in the new decision's `from` \(`from: "<id>"`, one id\)\. The talk under the new ticket then goes on from the talk the developer held under the first, so they do not explain twice; without a talk there, nothing differs\. That talk is found by the first decision's id alone: it is still found after the decision was answered, and after you shortened its `text` or dropped its `options`\. So keep the id of an answered decision as it was\. Leave `from` out when the two only share an item or a topic\.\n/);
  assert.match(dash, /\nA talk's file may say that it goes on from another talk, with that file's path: read that one too, by the same four points\. It is older, so where the two differ the later one holds\.\n/);
  assert.match(state, /\n    \/\/ from: the id of the decision this one follows from, when that one's answer opened this question: the talk under its ticket\n    \/\/   goes on from the talk under that one \(references\/dashboard\.md, "What you know about a decision"\)\. Leave it out otherwise\.\n/);
  vm.runInNewContext(state, { window: {} }); // the template still runs
  assert.equal(read("skills/hub/references/dashboard.md").includes("name it in the new decision's `from`"), stableHas(NAME));
  assert.equal(read("skills/hub/templates/state.js").includes("// from: the id of the decision"), stableHas(NAME));
  assert.equal(read("skills/hub/templates/sync.cjs").includes("--fork-session"), stableHas(NAME));
  assert.equal(read("skills/hub/templates/dashboard.html").includes("L10N.en.qaFrom"), stableHas(NAME));
});

whileExperiment(NAME, "talk-thread is an experiment of the preview: its patch changes the page, the sync, the state template and the dashboard's reference alone", () => {
  const files = execFileSync("git", ["apply", "--numstat", path.join(ROOT, "tools/canary", NAME + ".patch")], { cwd: ROOT, encoding: "utf8" }).trim().split("\n").map(l => l.split("\t")[2]).sort();
  assert.deepEqual(files, ["skills/hub/references/dashboard.md", "skills/hub/templates/dashboard.html", "skills/hub/templates/state.js", "skills/hub/templates/sync.cjs"]);
  assert.match(read("canary/README.md"), /\n`talk-thread` lets the talk under a decision go on from the talk/);
});
