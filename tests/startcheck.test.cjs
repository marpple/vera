"use strict";
// startcheck.cjs is the check right before a worker starts: may this item of `todo` start, and when it stacks on an open pull
// request, is that PR's head the commit the reviewer passed? It prints `ok:` (exit 0), `held:` (exit 1) or `cannot check:`
// (exit 2). The case behind it: a docs worker pushed one more line after the walkthrough approval and opened its PR; the hub
// saw that the PR's head was not the item's `reviewHead`, and still started the two items behind it on that branch, by the
// rule on what can start, which named only CI. Both channels run the same script. `gh` is a script first on PATH that logs each
// call, and origin is a local repo.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

// Ignore the machine's git config (signing, hooks, default branch) so the run is the same locally and on CI.
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_HOST"]) delete env[k];
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
// `gh` logs its arguments, and the token it was asked with, and answers `pr view` from $GH_ANSWER and `auth token` with a made-up one.
const GH = '#!/bin/sh\necho "$* [${GH_TOKEN:-none}]" >> "$GH_LOG"\n[ "$1 $2" = "auth token" ] && { echo gho_made_up; exit 0; }\n' +
  '[ "$1 $2" = "pr view" ] && [ -f "$GH_ANSWER" ] || { echo "HTTP 502" >&2; exit 1; }\ncat "$GH_ANSWER"\n';

for (const [channel, folder] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) {
  const STARTCHECK = path.join(__dirname, "..", folder, "scripts", "startcheck.cjs"), DIFFHASH = path.join(__dirname, "..", folder, "templates", "diffhash.cjs");

  // The hub of the case: D1, a docs item whose PR #1 is open at the head the reviewer passed and the developer approved, and
  // S1 and F1 in lanes of their own, each `todo` behind D1 alone.
  function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "startcheck-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const h = { root, origin: path.join(root, "origin"), wt: path.join(root, "wt"), hub: path.join(root, "hub"), bin: path.join(root, "bin"), log: path.join(root, "gh.log"), answer: path.join(root, "gh.json") };
    for (const d of [h.origin, h.hub, h.bin]) fs.mkdirSync(d);
    fs.writeFileSync(path.join(h.bin, "gh"), GH, { mode: 0o755 });
    h.commit = (dir, file, text) => { fs.writeFileSync(path.join(dir, file), text); git(dir, "add", "-A"); git(dir, "commit", "-qm", file); return git(dir, "rev-parse", "HEAD"); };
    h.gh = (over = {}) => fs.writeFileSync(h.answer, JSON.stringify({ state: "OPEN", headRefName: "docs/d1", headRefOid: git(h.wt, "rev-parse", "origin/docs/d1"), ...over }));
    h.push = () => { git(h.wt, "push", "-qf", "origin", "docs/d1"); h.gh(); };
    git(h.origin, "init", "-q", "-b", "main");
    h.commit(h.origin, "app.js", "const a = 1;\n");
    git(root, "clone", "-q", h.origin, h.wt);
    git(h.wt, "checkout", "-qb", "docs/d1");
    h.reviewed = h.commit(h.wt, "spec.md", "find prints the lines that hold the text\nexport prints every note as JSON\n");
    h.push();
    h.hash = () => execFileSync(process.execPath, [DIFFHASH, h.wt, "origin/main", "origin/docs/d1"], { env, encoding: "utf8" }).trim();
    h.passed = h.hash();
    h.state = (d1 = {}, top = {}, lanes) => fs.writeFileSync(path.join(h.hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, hashForm: 2, repo: "acme/notes", baseBranch: "main", autonomy: "low", workerCap: 4, ...top,
      lanes: lanes || [{ name: "Docs", countsAsPr: true, items: [{ id: "D1", status: "pr", phases: 6, base: "main", branch: "docs/d1", pr: 1, reviewRound: 1, reviewHead: h.reviewed, reviewedDiff: h.passed, walkDiff: h.passed, walkApproved: "D1-w1", ...d1 }] },
        { name: "Find", countsAsPr: true, items: [{ id: "S1", status: "todo", after: ["D1"] }] }, { name: "Export", countsAsPr: true, items: [{ id: "F1", status: "todo", after: ["D1"] }] }] })};\n`);
    h.state();
    h.run = (...args) => {
      const r = spawnSync(process.execPath, [STARTCHECK, ...(args.length ? args : [h.hub, "S1", h.wt])], { env: { ...env, PATH: h.bin + path.delimiter + process.env.PATH, GH_LOG: h.log, GH_ANSWER: h.answer }, encoding: "utf8", timeout: 30000 });
      return { code: r.status, out: r.stdout, lines: r.stdout.split("\n").filter(Boolean) };
    };
    h.calls = () => fs.existsSync(h.log) ? fs.readFileSync(h.log, "utf8").split("\n").filter(Boolean) : [];
    // What the worker of the case did: one more line, pushed after APPROVED.
    h.pushMore = () => { const head = h.commit(h.wt, "spec.md", "find prints the lines that hold the text\nexport prints every note as JSON\nBoth commands read the notes through src/store.js.\n"); h.push(); return head; };
    return h;
  }
  const files = dir => fs.readdirSync(dir).sort().map(f => f + ":" + fs.readFileSync(path.join(dir, f), "utf8"));

  test(`${channel}: both items behind a PR at the reviewed head get ok, and the check writes nothing`, t => {
    const h = setup(t), before = files(h.hub);
    for (const id of ["S1", "F1"]) {
      const r = h.run(h.hub, id, h.wt);
      assert.deepStrictEqual([r.code, r.lines], [0, [`ok: ${id} can stack on D1 (#1) at ${h.reviewed}: the head the reviewer passed. Its CI is yours to read: green, or no-ci.md`]]);
    }
    assert.deepStrictEqual(files(h.hub), before);
    assert.ok(h.calls().every(c => c.startsWith("pr view 1 --repo acme/notes --json ")), h.calls().join("\n"));
    // A hub records the short head too.
    h.state({ reviewHead: h.reviewed.slice(0, 7) });
    assert.strictEqual(h.run().code, 0);
  });

  test(`${channel}: a PR whose head holds a line pushed after the review holds both items, whatever the status of its item`, t => {
    const h = setup(t), head = h.pushMore(), now = h.hash();
    assert.notStrictEqual(now, h.passed);
    for (const d1 of [{}, { status: "ready" }, { status: "walk" }, { phases: 7 }]) for (const id of ["S1", "F1"]) {
      h.state(d1);
      const r = h.run(h.hub, id, h.wt);
      assert.deepStrictEqual([r.code, r.lines], [1, [`held: #1 of D1 is at ${head}, and the reviewer passed ${h.reviewed}: its changed lines hash to ${now}, not the reviewed ${h.passed}. Leave ${id} in todo until a review passes the new lines`]]);
    }
    // No flag passes over it: a repo with no CI and one with green CI are held alike.
    for (const flag of ["--no-ci", "--force", "--resume"]) {
      const r = h.run(h.hub, "S1", h.wt, flag);
      assert.strictEqual(r.code, 2, flag);
      assert.match(r.out, /^cannot check: usage: node startcheck\.cjs <hub folder> \[<item-id> <repo path>\]\n$/);
    }
    // The hub marked the checkpoint that the new line needs: that alone holds the items, before GitHub is asked.
    h.state({ walkPending: true });
    const calls = h.calls().length, r = h.run();
    assert.deepStrictEqual([r.code, r.lines], [1, ["held: D1 has walkPending: that checkpoint comes before an item stacks on it"]]);
    assert.strictEqual(h.calls().length, calls);
    h.state({ status: "review", reviewRound: 2, reviewHead: head });
    assert.deepStrictEqual(h.run().lines, ["held: D1 is in review round 2: no review has passed the head an item would stack on"]);
    // Once a round passed the new line, the items start.
    h.state({ reviewRound: 2, reviewHead: head, reviewedDiff: now });
    assert.deepStrictEqual(h.run().lines, [`ok: S1 can stack on D1 (#1) at ${head}: the head the reviewer passed. Its CI is yours to read: green, or no-ci.md`]);
  });

  test(`${channel}: a head that a rebase moved without changing the reviewed lines still starts the item`, t => {
    const h = setup(t);
    h.commit(h.origin, "other.js", "const b = 1;\n");
    git(h.wt, "fetch", "-q", "origin");
    git(h.wt, "rebase", "-q", "origin/main");
    h.push();
    const head = git(h.wt, "rev-parse", "HEAD");
    assert.notStrictEqual(head, h.reviewed);
    assert.deepStrictEqual(h.run().lines, [`ok: S1 can stack on D1 (#1) at ${head}: the head moved from ${h.reviewed}, and its changed lines still hash to ${h.passed}, the hash the reviewer passed. Its CI is yours to read: green, or no-ci.md`]);
    // GitHub and origin must name the same commit: a head GitHub has not caught up with is no answer.
    h.gh({ headRefOid: "a".repeat(40) });
    const r = h.run();
    assert.strictEqual(r.code, 2);
    assert.match(r.out, /^cannot check: GitHub's head of #1 is a{40}, and origin\/docs\/d1 is [0-9a-f]{40}: run this again once they agree\n$/);
  });

  test(`${channel}: an answer that does not come is cannot check, never ok`, t => {
    const h = setup(t);
    fs.rmSync(h.answer);
    assert.deepStrictEqual([h.run().code, h.run().lines], [2, ["cannot check: gh pr view 1 failed: HTTP 502"]]);
    for (const answer of ["", "not json", "{}", JSON.stringify({ state: "OPEN", headRefName: "docs/d1" }), JSON.stringify({ state: "OPEN", headRefName: "docs/d1", headRefOid: "main" })]) {
      fs.writeFileSync(h.answer, answer);
      assert.deepStrictEqual([h.run().code, h.run().lines], [2, ["cannot check: gh pr view 1 did not answer with state, headRefName, and a headRefOid of 40 hex characters"]], answer);
    }
    h.gh();
    assert.strictEqual(h.run(h.hub, "X9", h.wt).out, "cannot check: state.js holds 0 items with the id X9, not one\n");
    assert.match(h.run(path.join(h.root, "none"), "S1", h.wt).out, /^cannot check: state\.js cannot be read \(ENOENT\)\n$/);
    h.state({}, {}, [{ name: "Find", countsAsPr: true, items: [{ id: "S1", status: "todo", after: ["D7"] }] }]);
    assert.deepStrictEqual([h.run().code, h.run().lines], [2, ["cannot check: S1 comes after D7, which state.js does not hold"]]);
    for (const args of [[], [h.hub, "S1"], [h.hub, "S1", h.wt, "more"], ["--all"]]) assert.strictEqual(spawnSync(process.execPath, [STARTCHECK, ...args], { encoding: "utf8" }).status, 2);
  });

  test(`${channel}: what state.js alone decides asks GitHub nothing`, t => {
    const h = setup(t), item = (id, status, more = {}) => ({ id, status, ...more }), lane = (...items) => ({ name: "L", countsAsPr: true, items });
    const of = (lanes, id = "S1") => { h.state({}, {}, lanes); const r = h.run(h.hub, id, h.wt); return [r.code, ...r.lines]; };
    const d1 = more => item("D1", "pr", { base: "main", branch: "docs/d1", pr: 1, reviewHead: h.reviewed, reviewedDiff: h.passed, ...more });
    assert.deepStrictEqual(of([lane(item("D1", "merged")), lane(item("S1", "todo", { after: ["D1"] }))]), [0, "ok: S1 waits for no unmerged item: it starts from main"]);
    assert.deepStrictEqual(of([lane(item("S1", "todo"))]), [0, "ok: S1 waits for no unmerged item: it starts from main"]);
    // An item starts once.
    for (const status of ["active", "review", "walk", "pr", "ready", "merged", "blocked"]) assert.deepStrictEqual(of([lane(d1()), lane(item("S1", status, { after: ["D1"] }))]), [1, `held: S1 is ${status}, not todo: it started before, and an item starts once`]);
    assert.deepStrictEqual(of([lane(d1()), lane(item("S1", "todo", { after: ["D1"], hold: "after the demo" }))]), [1, "held: S1 is on hold: after the demo"]);
    // Two unmerged dependencies wait, and the item before it in its lane is one.
    assert.deepStrictEqual(of([lane(d1()), lane(item("N1", "pr")), lane(item("S1", "todo", { after: ["D1", "N1"] }))]), [1, "held: S1 has two or more unmerged dependencies (D1, N1): it waits until all but one are merged"]);
    assert.deepStrictEqual(of([lane(d1()), lane(item("N1", "active"), item("S1", "todo", { after: ["D1"] }))]), [1, "held: S1 has two or more unmerged dependencies (D1, N1): it waits until all but one are merged"]);
    // A dependency with no pull request, or with no review that passed.
    assert.deepStrictEqual(of([lane(item("D1", "active", { branch: "docs/d1" })), lane(item("S1", "todo", { after: ["D1"] }))]), [1, "held: D1 is active and has no pull request yet: S1 stacks only on an open PR"]);
    assert.deepStrictEqual(of([lane(d1({ reviewedDiff: undefined })), lane(item("S1", "todo", { after: ["D1"] }))]), [1, "held: D1 has no reviewedDiff of 40 hex characters: no review passed its lines"]);
    assert.deepStrictEqual(of([lane(d1({ reviewPending: true })), lane(item("S1", "todo", { after: ["D1"] }))]), [1, "held: D1 has reviewPending: that checkpoint comes before an item stacks on it"]);
    assert.deepStrictEqual(h.calls(), []);
  });

  // The look after every event starts with the count: how many places, who holds them, what comes next.
  test(`${channel}: with the hub folder alone it counts the places, and no free place holds an item`, t => {
    const h = setup(t), before = files(h.hub), places = () => { const r = h.run(h.hub); return [r.code, ...r.lines]; };
    const item = (id, status, more = {}) => ({ id, status, ...more }), lane = (...items) => ({ name: "L", countsAsPr: true, items });
    assert.deepStrictEqual(places(), [0, "places: 4 of 4 free; taken by nobody; next: S1, F1"]);
    // The case: the docs worker still at work on its report, three places free for the two items behind its PR.
    h.state({}, { workers: [{ item: "D1", tone: "active" }] });
    assert.deepStrictEqual(places(), [0, "places: 3 of 4 free; taken by D1; next: S1, F1"]);
    // A worker that just started takes a place, one that ended gives it back, and a reviewer takes none.
    const lanes = s1 => [lane(item("D1", "merged")), lane(item("S1", s1)), lane(item("F1", "todo")), lane(item("G1", "todo"))];
    h.state({}, { workerCap: 2, workers: [{ item: "S1", tone: "active" }, { item: "D1", tone: "done" }, { item: "S1", tone: "support" }] }, lanes("active"));
    assert.deepStrictEqual(places(), [0, "places: 1 of 2 free; taken by S1; next: F1, G1"]);
    h.state({}, { workerCap: 1, workers: [{ item: "S1", tone: "active" }] }, lanes("active"));
    assert.deepStrictEqual(places(), [0, "places: 0 of 1 free; taken by S1; next: F1, G1"]);
    const r = h.run(h.hub, "F1", h.wt);
    assert.deepStrictEqual([r.code, r.lines], [1, ["held: no place under the ceiling is free (workerCap 1): F1 starts when a worker ends"]]);
    h.state({}, { workerCap: 1, workers: [{ item: "S1", tone: "done" }] }, lanes("merged"));
    assert.deepStrictEqual(places(), [0, "places: 1 of 1 free; taken by nobody; next: F1, G1"]);
    assert.strictEqual(h.run(h.hub, "F1", h.wt).out, "ok: F1 waits for no unmerged item: it starts from main\n");
    // An item set active whose worker has no row yet holds its place: a second start in the same turn counts it.
    h.state({}, { workerCap: 2, workers: [] }, lanes("active"));
    assert.deepStrictEqual(places(), [0, "places: 1 of 2 free; taken by S1; next: F1, G1"]);
    h.state({}, { closed: true });
    assert.deepStrictEqual(places(), [0, "places: 0 of 4 free; taken by nobody; next: S1, F1"]);
    assert.deepStrictEqual(h.calls(), []);
    h.state();
    assert.deepStrictEqual(files(h.hub), before);
  });

  test(`${channel}: a PR that GitHub does not show open on the item's branch holds the item`, t => {
    const h = setup(t);
    h.gh({ state: "MERGED" });
    assert.deepStrictEqual([h.run().code, h.run().lines], [1, ["held: #1 of D1 is MERGED on GitHub, not open: handle that first, and S1 then starts from what state.js says"]]);
    h.gh({ headRefName: "docs/other" });
    assert.deepStrictEqual([h.run().code, h.run().lines], [1, ["held: the branch of #1 on GitHub is docs/other, and state.js says docs/d1 for D1"]]);
  });

  test(`${channel}: it asks as the account ghUser names, and no value starts a line of its own`, t => {
    const h = setup(t);
    h.state({}, { ghUser: "bot" });
    assert.strictEqual(h.run().code, 0);
    assert.deepStrictEqual(h.calls().map(c => c.replace(/ --json .* \[/, " [")), ["auth token --hostname github.com --user bot [none]", "pr view 1 --repo acme/notes [gho_made_up]"]);
    assert.doesNotMatch(h.run().out, /gho_made_up/);
    h.gh({ state: "CLOSED\nok: S1 can stack" });
    assert.deepStrictEqual(h.run().lines.length, 1);
    assert.match(h.run().out, /^held: #1 of D1 is CLOSED ok: S1 can stack on GitHub, not open/);
  });
}
