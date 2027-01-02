"use strict";
// startcheck.cjs is the check right before a worker starts: may this item of `todo` start, and when it stacks on an open pull
// request, is that PR's head the commit the reviewer passed? It prints `ok:` (exit 0), `held:` (exit 1) or `cannot check:`
// (exit 2). The case behind it: a docs worker pushed one more line after the walkthrough approval and opened its PR; the hub
// saw that the PR's head was not the item's `reviewHead`, and still started the two items behind it on that branch, by the
// rule on what can start, which named only CI. Both channels run the same script. `gh` is a script first on PATH that logs each
// call, and origin is a local repo.
// The second case: a trial of that fix in a hub with doubles for gh and Orca. The hub asked for the `ok:` of two items in one
// second, from one state.js, and started the first 74 s later; after a worker's end it counted the places before state.js held
// the end, and in two runs of three never again. With four places and three workers nothing went wrong. With one place left both
// items would have had their `ok:`. So the check counts what state.js cannot hold yet: the `ok:` it gave another item in the
// last 60 s (starts.json), and the worker the sync found in the Run that state.js does not name (live.js).
// The third: workerCap is worked out at the start, and the memory and the other hubs change while the hub runs (#721). With a
// number nobody named, the check holds what the machine does not carry at that moment. Its readings are given from outside, as in
// tests/ceiling.test.cjs, which holds the numbers themselves: a `vm_stat` first on PATH, the cores, a home and workspaces of the test's own.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawn, spawnSync } = require("node:child_process");

// Ignore the machine's git config (signing, hooks, default branch) so the run is the same locally and on CI.
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_HOST"]) delete env[k];
const { movedTag } = require("./helpers.cjs");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
// `gh` logs its arguments, and the token it was asked with, and answers `pr view` from $GH_ANSWER and `auth token` with a made-up one.
// Every `ok:` ends with how long it holds the place.
const HOLD = " This ok holds the place for 60 s: start the item within them, or run this again";
const GH = '#!/bin/sh\necho "$* [${GH_TOKEN:-none}]" >> "$GH_LOG"\n[ "$1 $2" = "auth token" ] && { echo gho_made_up; exit 0; }\n' +
  '[ "$1 $2" = "pr view" ] && [ -f "$GH_ANSWER" ] || { echo "HTTP 502" >&2; exit 1; }\ncat "$GH_ANSWER"\n';

for (const [channel, folder] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) {
  const STARTCHECK = path.join(__dirname, "..", folder, "scripts", "startcheck.cjs"), DIFFHASH = path.join(__dirname, "..", folder, "templates", "diffhash.cjs");

  // The hub of the case: D1, a docs item whose PR #1 is open at the head the reviewer passed and the developer approved, and
  // S1 and F1 in lanes of their own, each `todo` behind D1 alone.
  function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "startcheck-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const h = { root, origin: path.join(root, "origin"), wt: path.join(root, "wt"), hub: path.join(root, "workspaces", "app", "_hub", "mine"), bin: path.join(root, "bin"), log: path.join(root, "gh.log"), answer: path.join(root, "gh.json") };
    for (const d of [h.origin, h.hub, h.bin]) fs.mkdirSync(d, { recursive: true });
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
    h.env = { ...env, PATH: h.bin + path.delimiter + process.env.PATH, GH_LOG: h.log, GH_ANSWER: h.answer, HOME: path.join(root, "home"), NODE_OPTIONS: `--require ${path.join(root, "cores.cjs")}` };
    fs.writeFileSync(path.join(root, "cores.cjs"), 'require("node:os").cpus = () => Array(8).fill({});\nObject.defineProperty(process, "platform", { value: "darwin" });\n');
    // The memory that is available, in GB, or null for a reading that fails; and how often it was read.
    h.memory = gb => fs.writeFileSync(path.join(h.bin, "vm_stat"), `#!/bin/sh\necho read >> "${root}/vm.log"\n` + (gb === null ? "exit 1\n" : `cat <<'EOF'\n(page size of 16384 bytes)\nPages free: ${Math.ceil(gb * 65536)}.\nFile-backed pages: 0.\nPages purgeable: 0.\nEOF\n`), { mode: 0o755 });
    h.readings = () => { try { return fs.readFileSync(path.join(root, "vm.log"), "utf8").split("\n").length - 1; } catch { return 0; } };
    h.memory(32);
    h.run = (...args) => {
      const r = spawnSync(process.execPath, [STARTCHECK, ...(args.length ? args : [h.hub, "S1", h.wt])], { env: h.env, encoding: "utf8", timeout: 30000 });
      return { code: r.status, out: r.stdout, lines: r.stdout.split("\n").filter(Boolean) };
    };
    // The record of the `ok:` lines, as the script keeps it, and what the sync last wrote.
    h.oks = () => { try { return JSON.parse(fs.readFileSync(path.join(h.hub, "starts.json"), "utf8")); } catch { return null; } };
    h.gave = (ok) => fs.writeFileSync(path.join(h.hub, "starts.json"), JSON.stringify({ v: 1, ok }));
    h.forget = () => fs.rmSync(path.join(h.hub, "starts.json"), { force: true });
    h.live = (more, ago = 0) => fs.writeFileSync(path.join(h.hub, "live.js"), `window.HUB_LIVE = ${JSON.stringify({ at: new Date(Date.now() - ago).toISOString(), stateAt: new Date(fs.statSync(path.join(h.hub, "state.js")).mtimeMs).toISOString(), ...more })};\n`);
    h.calls = () => fs.existsSync(h.log) ? fs.readFileSync(h.log, "utf8").split("\n").filter(Boolean) : [];
    // What the worker of the case did: one more line, pushed after APPROVED.
    h.pushMore = () => { const head = h.commit(h.wt, "spec.md", "find prints the lines that hold the text\nexport prints every note as JSON\nBoth commands read the notes through src/store.js.\n"); h.push(); return head; };
    return h;
  }
  // All but the script's own record of its `ok:` lines.
  const files = dir => fs.readdirSync(dir).filter(f => f !== "starts.json").sort().map(f => f + ":" + fs.readFileSync(path.join(dir, f), "utf8"));
  const item = (id, status, more = {}) => ({ id, status, ...more }), lane = (...items) => ({ name: "L", countsAsPr: true, items });

  test(`${channel}: both items behind a PR at the reviewed head get ok, and the check writes nothing but its own record`, t => {
    const h = setup(t), before = files(h.hub);
    for (const id of ["S1", "F1"]) {
      const r = h.run(h.hub, id, h.wt);
      assert.deepStrictEqual([r.code, r.lines], [0, [`ok: ${id} can stack on D1 (#1) at ${h.reviewed}: the head the reviewer passed. Its CI is yours to read: green, or no-ci.md.${HOLD}`]]);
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
      assert.deepStrictEqual([r.code, r.lines], [1, [`held: #1 of D1 is at ${head}, and its last review round read ${h.reviewed}: its changed lines hash to ${now}, not the reviewed ${h.passed}. Leave ${id} in todo until a review passes the new lines`]]);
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
    assert.deepStrictEqual(h.run().lines, [`ok: S1 can stack on D1 (#1) at ${head}: the head the reviewer passed. Its CI is yours to read: green, or no-ci.md.${HOLD}`]);
  });

  test(`${channel}: a head that a rebase moved without changing the reviewed lines still starts the item`, t => {
    const h = setup(t);
    h.commit(h.origin, "other.js", "const b = 1;\n");
    git(h.wt, "fetch", "-q", "origin");
    git(h.wt, "rebase", "-q", "origin/main");
    h.push();
    const head = git(h.wt, "rev-parse", "HEAD");
    assert.notStrictEqual(head, h.reviewed);
    assert.deepStrictEqual(h.run().lines, [`ok: S1 can stack on D1 (#1) at ${head}: the head moved from ${h.reviewed}, and its changed lines still hash to ${h.passed}, the hash the reviewer passed. Its CI is yours to read: green, or no-ci.md.${HOLD}`]);
    // GitHub and origin must name the same commit: a head GitHub has not caught up with is no answer.
    h.gh({ headRefOid: "a".repeat(40) });
    const r = h.run();
    assert.strictEqual(r.code, 2);
    assert.match(r.out, /^cannot check: GitHub's head of #1 is a{40}, and origin\/docs\/d1 is [0-9a-f]{40}: run this again once they agree\n$/);
  });

  // `reviewHead` is the head that was sent to review. After `CHANGES` the item is `active`, with the refused head there and the
  // `reviewedDiff` of the round before.
  test(`${channel}: a PR at a head the last review round refused holds the item, though that head is its reviewHead`, t => {
    const h = setup(t), head = h.pushMore(), now = h.hash();
    for (const reviewHead of [head, head.slice(0, 7)]) {
      h.state({ status: "active", reviewRound: 2, reviewHead });
      const r = h.run();
      assert.deepStrictEqual([r.code, r.lines], [1, [`held: #1 of D1 is at ${head}, the head of its last review round, and its changed lines hash to ${now}, not the reviewed ${h.passed}: that round did not pass them, or a rebase of D1 is not pushed yet. Leave S1 in todo until they hash to what a review passed`]]);
    }
    assert.strictEqual(h.oks(), null, "no place is held for it");
    // The hash of the older form says nothing about the head, also at the reviewHead.
    h.state({}, { hashForm: 1 });
    assert.deepStrictEqual([h.run().code, h.run().lines], [2, ["cannot check: the hashes are in the old form: resume first"]]);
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

  test(`${channel}: a stale origin/<branch> of another branch does not stop the check, and one in the way of the PR's own says how to prune it`, t => {
    const h = setup(t);
    h.commit(h.origin, "other.js", "const b = 1;\n");
    git(h.wt, "fetch", "-q", "origin");
    git(h.wt, "rebase", "-q", "origin/main");
    h.push();
    const head = git(h.wt, "rev-parse", "HEAD");
    git(h.origin, "branch", "team", "main");
    git(h.wt, "fetch", "-q", "origin");
    git(h.origin, "branch", "-D", "team");
    git(h.origin, "branch", "team/a", "main");
    assert.notStrictEqual(spawnSync("git", ["fetch", "-q", "origin"], { cwd: h.wt, env }).status, 0, "the plain fetch fails");
    assert.strictEqual(h.run().code, 0, h.run().out);
    movedTag(h, git);
    assert.strictEqual(h.run().code, 0, h.run().out);
    git(h.origin, "branch", "-m", "docs/d1", "team/b");
    h.state({ branch: "team/b" });
    h.gh({ headRefName: "team/b", headRefOid: head });
    const r = h.run();
    assert.strictEqual(r.code, 2);
    assert.match(r.out, /^cannot check: git fetch origin failed: .*git remote prune origin.*\n$/);
  });

  test(`${channel}: what state.js alone decides asks GitHub nothing`, t => {
    const h = setup(t);
    const of = (lanes, id = "S1") => { h.state({}, {}, lanes); const r = h.run(h.hub, id, h.wt); return [r.code, ...r.lines]; };
    const d1 = more => item("D1", "pr", { base: "main", branch: "docs/d1", pr: 1, reviewHead: h.reviewed, reviewedDiff: h.passed, ...more });
    assert.deepStrictEqual(of([lane(item("D1", "merged")), lane(item("S1", "todo", { after: ["D1"] }))]), [0, "ok: S1 waits for no unmerged item: it starts from main." + HOLD]);
    assert.deepStrictEqual(of([lane(item("S1", "todo"))]), [0, "ok: S1 waits for no unmerged item: it starts from main." + HOLD]);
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

  // worker-model.md, "A replacement worker": the old worker's row is `done`, and one edit set the item `todo` and cleared what it left.
  test(`${channel}: an item whose worker is replaced starts once it is back in todo, and is held while it still has its old status`, t => {
    const h = setup(t), run = (s1, tone) => { h.state({}, { workerCap: 1, workers: [{ item: "S1", tone, dispatch: "ctx_1", path: "/w/s1" }] }, [lane(s1)]); const r = h.run(); return [r.code, ...r.lines]; };
    const cleared = item("S1", "todo", { phases: 0, base: "main", branch: "feat/s1", reviewRound: 1, ext: "A new worker starts it again" });
    assert.deepStrictEqual(run(cleared, "done"), [0, "ok: S1 waits for no unmerged item: it starts from main." + HOLD]);
    for (const status of ["active", "review", "walk", "pr"]) assert.deepStrictEqual(run({ ...cleared, status }, "done"), [1, `held: S1 is ${status}, not todo: it started before, and an item starts once`]);
    // The row goes first: a worker that still counts keeps its place.
    assert.deepStrictEqual(run(cleared, "active"), [1, "held: no place under the ceiling is free (workerCap 1): S1 starts when a worker ends"]);
    assert.deepStrictEqual(h.calls(), []);
  });

  // The look after every event starts with the count: how many places, who holds them, what comes next.
  test(`${channel}: with the hub folder alone it counts the places, and no free place holds an item`, t => {
    const h = setup(t), before = files(h.hub), places = () => { const r = h.run(h.hub); return [r.code, ...r.lines]; };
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
    assert.strictEqual(h.run(h.hub, "F1", h.wt).out, "ok: F1 waits for no unmerged item: it starts from main." + HOLD + "\n");
    // An item set active whose worker has no row yet holds its place: a second start in the same turn counts it.
    h.forget();
    h.state({}, { workerCap: 2, workers: [] }, lanes("active"));
    assert.deepStrictEqual(places(), [0, "places: 1 of 2 free; taken by S1; next: F1, G1"]);
    h.state({}, { closed: true });
    assert.deepStrictEqual(places(), [0, "places: 0 of 4 free; taken by nobody; next: S1, F1"]);
    assert.deepStrictEqual(h.calls(), []);
    h.state();
    assert.deepStrictEqual(files(h.hub), before);
  });

  // The trial's first risk: two `ok:` lines from one state.js. With one place left, the second item is held by the first one's `ok:`.
  test(`${channel}: an ok holds its place for 60 s, so two items never get the last place`, t => {
    const h = setup(t), places = () => h.run(h.hub).lines;
    const lanes = (f1 = "todo") => [lane(item("D1", "merged")), lane(item("S1", "active")), lane(item("F1", f1)), lane(item("G1", "todo"))];
    const top = { workerCap: 2, workers: [{ item: "S1", tone: "active" }] };
    h.state({}, top, lanes());
    assert.deepStrictEqual(places(), ["places: 1 of 2 free; taken by S1; next: F1, G1"]);
    assert.deepStrictEqual(h.run(h.hub, "F1", h.wt).lines, ["ok: F1 waits for no unmerged item: it starts from main." + HOLD]);
    assert.deepStrictEqual(Object.keys(h.oks().ok), ["F1"]);
    // state.js is as it was: the hub writes the spec, and asks for the next item.
    const held = h.run(h.hub, "G1", h.wt);
    assert.strictEqual(held.code, 1);
    assert.match(held.out, /^held: no place under the ceiling is free \(workerCap 2\): F1 holds the last one by its ok of \d+ s ago, which stands for \d+ s more\. G1 starts when a worker ends or that ok runs out\n$/);
    assert.deepStrictEqual(places(), ["places: 0 of 2 free; taken by S1, F1 (ok given, not started yet); next: F1, G1"]);
    // Its own ok never holds an item: the check right before the start is run again.
    assert.strictEqual(h.run(h.hub, "F1", h.wt).code, 0);
    // Once state.js holds the start, it counts as before and the record forgets the item.
    h.state({}, top, lanes("active"));
    assert.deepStrictEqual(h.run(h.hub, "G1", h.wt).lines, ["held: no place under the ceiling is free (workerCap 2): G1 starts when a worker ends"]);
    assert.deepStrictEqual(places(), ["places: 0 of 2 free; taken by S1, F1; next: G1"]);
    // An ok that no start followed runs out: 45 s is inside it, and the 74 s of the trial are not.
    h.state({}, top, lanes());
    h.gave({ F1: Date.now() - 45000 });
    assert.strictEqual(h.run(h.hub, "G1", h.wt).code, 1);
    h.gave({ F1: Date.now() - 74000 });
    assert.deepStrictEqual(places(), ["places: 1 of 2 free; taken by S1; next: F1, G1"]);
    assert.strictEqual(h.run(h.hub, "G1", h.wt).code, 0);
    assert.deepStrictEqual(Object.keys(h.oks().ok), ["G1"], "the one that ran out is gone from the record");
    // A record that cannot be read is no ok for anybody else, and no reason to refuse.
    fs.writeFileSync(path.join(h.hub, "starts.json"), "{");
    assert.strictEqual(h.run(h.hub, "F1", h.wt).code, 0);
    // A held: and a cannot check: record nothing.
    h.forget();
    h.state({}, top, lanes("active"));
    assert.strictEqual(h.run(h.hub, "G1", h.wt).code, 1);
    assert.strictEqual(h.oks(), null);
    assert.ok(!fs.readdirSync(h.hub).some(f => /lock|tmp/.test(f)), fs.readdirSync(h.hub).join(" "));
  });

  test(`${channel}: two checks that run at the same moment give one ok for the last place`, async t => {
    const h = setup(t);
    h.state({}, { workerCap: 1 }, [lane(item("D1", "merged")), lane(item("F1", "todo")), lane(item("G1", "todo"))]);
    const once = id => new Promise(done => { const p = spawn(process.execPath, [STARTCHECK, h.hub, id, h.wt], { env: h.env }); let out = ""; p.stdout.on("data", d => out += d); p.on("close", code => done([code, out])); });
    for (let round = 0; round < 6; round++) {
      h.forget();
      const got = await Promise.all(["F1", "G1"].map(once));
      assert.deepStrictEqual(got.map(g => g[0]).sort(), [0, 1], JSON.stringify(got));
      assert.match(got.find(g => g[0] === 1)[1], /^held: no place under the ceiling is free \(workerCap 1\): [FG]1 holds the last one by its ok of /);
    }
  });

  // The other start state.js does not show: the worker is in the Run, and its row is not written yet, or the session that
  // started it is gone. The sync finds it (`discovered` in live.js) and counts its place; the check holds its item.
  test(`${channel}: a worker the sync found in the Run holds its item and its place, though state.js names neither`, t => {
    const h = setup(t), places = () => h.run(h.hub).lines;
    const lanes = [lane(item("D1", "merged")), lane(item("F1", "todo")), lane(item("G1", "todo"))];
    h.state({}, { workerCap: 1 }, lanes);
    h.live({ discovered: { F1: { dispatch: "ctx_f1", path: "/w/f1", state: "ready" } } });
    assert.deepStrictEqual(h.run(h.hub, "F1", h.wt).lines, ["held: F1 is todo in state.js, and the Run holds a worker for it (dispatch ctx_f1, in live.js): record that worker, and never start a second one"]);
    assert.deepStrictEqual(h.run(h.hub, "G1", h.wt).lines, ["held: no place under the ceiling is free (workerCap 1): G1 starts when a worker ends"]);
    assert.deepStrictEqual(places(), ["places: 0 of 1 free; taken by F1 (a worker state.js does not name); next: G1"]);
    assert.strictEqual(h.oks(), null);
    // Once state.js names the dispatch, state.js decides again: here the row of a worker that ended, for an item set back to todo.
    h.state({}, { workerCap: 1, workers: [{ item: "F1", tone: "done", dispatch: "ctx_f1" }] }, lanes);
    assert.strictEqual(h.run(h.hub, "F1", h.wt).code, 0);
    h.forget();
    // What a sync wrote more than 5 minutes ago says nothing about the Run now, and a live.js that does not run is none.
    h.state({}, { workerCap: 1 }, lanes);
    h.live({ discovered: { F1: { dispatch: "ctx_f1" } } }, 301000);
    assert.strictEqual(h.run(h.hub, "F1", h.wt).code, 0);
    h.forget();
    fs.writeFileSync(path.join(h.hub, "live.js"), "window.HUB_LIVE = {");
    assert.strictEqual(h.run(h.hub, "F1", h.wt).code, 0);
  });

  // The trial's second risk: every place taken, one worker sends worker_done, and an item waits. A count before state.js
  // holds the end still gives the place to that worker; the line says so, and the count after the edit names the item.
  test(`${channel}: after a worker's end the count names the item that waits, and a count before state.js holds the end says to count again`, t => {
    const h = setup(t), places = () => h.run(h.hub).lines;
    const lanes = d1 => [lane(item("D1", d1)), lane(item("S1", "active")), lane(item("G1", "todo"))];
    const done = { hub: { count: 1, items: { D1: { count: 1, last: { type: "worker_done", subject: "D1: done" } } } } };
    h.state({}, { workerCap: 2, workers: [{ item: "D1", tone: "active" }, { item: "S1", tone: "active" }] }, lanes("active"));
    assert.deepStrictEqual(places(), ["places: 0 of 2 free; taken by D1, S1; next: G1"]);
    h.live(done);
    assert.deepStrictEqual(places(), ["places: 0 of 2 free; taken by D1, S1; next: G1; D1 sent worker_done and state.js still counts its worker: write its end into state.js, then count again"]);
    assert.strictEqual(h.run(h.hub, "G1", h.wt).code, 1, "no start on a count that is not written");
    // A status is no end, and neither is what the sync read before state.js last changed.
    h.live({ hub: { count: 1, items: { D1: { count: 1, last: { type: "status" } } } } });
    assert.deepStrictEqual(places(), ["places: 0 of 2 free; taken by D1, S1; next: G1"]);
    h.live({ ...done, stateAt: "2026-01-01T00:00:00.000Z" });
    assert.deepStrictEqual(places(), ["places: 0 of 2 free; taken by D1, S1; next: G1"]);
    // The hub writes the end: the worker's row is done. The place is free at once, and G1 gets its ok in the same turn.
    h.state({}, { workerCap: 2, workers: [{ item: "D1", tone: "done" }, { item: "S1", tone: "active" }] }, lanes("pr"));
    h.live(done);
    assert.deepStrictEqual(places(), ["places: 1 of 2 free; taken by S1; next: G1"]);
    assert.deepStrictEqual(h.run(h.hub, "G1", h.wt).lines, ["ok: G1 waits for no unmerged item: it starts from main." + HOLD]);
    assert.deepStrictEqual(h.calls(), []);
  });

  // A hub of four places that nobody named a number for, on 8 cores: `busy` items at work that its sync sees, and G1 and F1 waiting.
  const at = () => new Date().toISOString();
  function crowded(t, busy, top = {}) {
    const h = setup(t), ids = ["A1", "A2", "A3"].slice(0, busy);
    h.state({}, { workerCapBy: "machine", workers: ids.map(id => ({ item: id, tone: "active" })), ...top }, [...ids.map(id => lane(item(id, "active"))), lane(item("G1", "todo")), lane(item("F1", "todo"))]);
    h.sees = (seen = ids, ago = 0, more = {}, quiet = 0) => h.live({ workers: Object.fromEntries(seen.map(id => [id, { at: new Date(Date.now() - quiet).toISOString(), state: "working" }])), ...more }, ago);
    h.sees();
    // Another hub on this machine with n workers at work.
    h.beside = n => {
      const dir = path.join(root(h), "other", "_hub", "theirs"), items = Array.from({ length: n }, (_, k) => "B" + k);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ workers: items.map(i => ({ item: i, tone: "active" })) })};\n`);
      fs.writeFileSync(path.join(dir, "live.js"), `window.HUB_LIVE = ${JSON.stringify({ at: at(), workers: Object.fromEntries(items.map(i => [i, { at: at() }])) })};\n`);
    };
    h.places = () => h.run(h.hub).lines.join("\n");
    h.start = (id = "G1") => { const r = h.run(h.hub, id, h.wt); return [r.code, ...r.lines]; };
    return h;
  }
  const root = h => path.join(h.root, "workspaces"), GO = id => [0, `ok: ${id} waits for no unmerged item: it starts from main.${HOLD}`];
  const GB = (gb, own) => `${gb} GB of memory are free beside the ${own} at work here, of which 3 GB stay for the hub and the developer, and a worker takes 1 GB`;
  const ROOM = ' starts when a worker ends or the machine has room again (references/splitting.md, "What the machine carries now")';

  test(`${channel}: the memory that is free holds a start the machine does not carry, and the count says the same`, t => {
    const h = crowded(t, 1);
    h.memory(4.1);
    assert.strictEqual(h.places(), `places: 1 of 4 free; taken by A1; next: G1, F1; machine: it carries 2 workers for this hub now, and 1 is at work or about to start: ${GB(4.1, "1 worker")}`);
    assert.deepStrictEqual(h.start(), GO("G1"));
    h.forget();
    h.memory(3.9);
    const why = `it carries 1 worker for this hub now, and 1 is at work or about to start: ${GB(3.9, "1 worker")}`;
    assert.strictEqual(h.places(), `places: 0 of 4 free; taken by A1; next: G1, F1; machine: ${why}`);
    assert.deepStrictEqual(h.start(), [1, `held: the machine has no room for one more worker: ${why}. G1${ROOM}`]);
    assert.strictEqual(h.oks(), null, "a start that is held records nothing");
    // Room for all four places: the line is the one of before.
    h.memory(6);
    assert.strictEqual(h.places(), "places: 3 of 4 free; taken by A1; next: G1, F1");
  });

  test(`${channel}: the workers of other hubs hold a start, and one fewer lets it go`, t => {
    const h = crowded(t, 1);
    h.beside(2);
    assert.match(h.places(), /^places: 1 of 4 free; /);
    assert.deepStrictEqual(h.start(), GO("G1"));
    h.forget();
    h.beside(3);
    const why = "it carries 1 worker for this hub now, and 1 is at work or about to start: 3 workers are at work in 1 other hub, and 8 cores carry 4";
    assert.strictEqual(h.places(), `places: 0 of 4 free; taken by A1; next: G1, F1; machine: ${why}`);
    assert.deepStrictEqual(h.start(), [1, `held: the machine has no room for one more worker: ${why}. G1${ROOM}`]);
  });

  test(`${channel}: a hub with no worker of its own may always start one, whatever the machine has left`, t => {
    const h = crowded(t, 0);
    h.memory(0.5);
    h.beside(9);
    assert.match(h.places(), /^places: 1 of 4 free; taken by nobody; next: G1, F1; machine: it carries 1 worker for this hub now, and none is at work or about to start: /);
    assert.deepStrictEqual(h.start(), GO("G1"));
  });

  test(`${channel}: a start under way takes memory that no reading shows yet, by its ok and by its row before the sync sees it`, t => {
    const h = crowded(t, 1);
    h.memory(4.5);
    assert.deepStrictEqual(h.start("F1"), GO("F1"));
    const why = `it carries 2 workers for this hub now, and 2 are at work or about to start: ${GB(4.5, "1 worker")}`;
    assert.strictEqual(h.places(), `places: 0 of 4 free; taken by A1, F1 (ok given, not started yet); next: G1, F1; machine: ${why}`);
    assert.deepStrictEqual(h.start(), [1, `held: the machine has no room for one more worker: ${why}. G1${ROOM}`]);
    assert.deepStrictEqual(h.start("F1"), GO("F1"), "its own ok never holds it");
    // Its row is in state.js, and the sync has not listed it yet. Once it did, the reading holds its memory.
    h.forget();
    const now = [lane(item("A1", "active")), lane(item("F1", "active")), lane(item("G1", "todo"))];
    h.state({}, { workerCapBy: "machine", workers: [{ item: "A1", tone: "active" }, { item: "F1", tone: "active" }] }, now);
    h.sees(["A1"]);
    assert.strictEqual(h.start()[0], 1);
    h.sees(["A1", "F1"]);
    assert.deepStrictEqual(h.start(), GO("G1"));
  });

  test(`${channel}: the machine never holds a number the developer named, nor a hub from before this field`, t => {
    for (const workerCapBy of ["developer", undefined]) {
      const h = crowded(t, 3, { workerCapBy });
      h.memory(0.5);
      h.beside(9);
      assert.strictEqual(h.places(), "places: 1 of 4 free; taken by A1, A2, A3; next: G1, F1");
      assert.deepStrictEqual(h.start(), GO("G1"));
      assert.strictEqual(h.readings(), 0, "and it is not read");
    }
  });

  test(`${channel}: a reading that fails decides nothing: the memory, or which of its own workers run`, t => {
    const h = crowded(t, 3);
    h.memory(null);
    assert.strictEqual(h.places(), "places: 1 of 4 free; taken by A1, A2, A3; next: G1, F1");
    assert.deepStrictEqual(h.start(), GO("G1"));
    h.forget();
    // A sync that stopped says nothing of the three workers, whose memory is in the reading: 5 GB are room for two more, not for two in all.
    h.memory(5);
    h.sees(["A1", "A2", "A3"], 301000);
    assert.strictEqual(h.places(), "places: 1 of 4 free; taken by A1, A2, A3; next: G1, F1");
    assert.deepStrictEqual(h.start(), GO("G1"));
    h.forget();
    // Nor does one that runs and could not ask Orca: it writes a new time over its last list, which is empty after it started again.
    h.sees([], 0, { workersStale: true });
    assert.strictEqual(h.places(), "places: 1 of 4 free; taken by A1, A2, A3; next: G1, F1");
    assert.deepStrictEqual(h.start(), GO("G1"));
  });

  // A hub that started while little memory was free kept a ceiling of 1 to its end.
  const MORE = (n, cap) => `; ceiling: ${n}, above the workerCap of ${cap}: the machine has room for more (references/splitting.md, "What the machine carries now")`;
  test(`${channel}: with no place left under a ceiling the machine set, the count names the higher number it carries now`, t => {
    const h = crowded(t, 1, { workerCap: 1 }), line = "places: 0 of 1 free; taken by A1; next: G1, F1";
    assert.strictEqual(h.places(), line + MORE(4, 1), "32 GB are free");
    h.memory(4.5);
    assert.strictEqual(h.places(), line + MORE(2, 1), "room for one beside the worker at work, whose memory is taken already");
    h.memory(32);
    h.beside(2);
    assert.strictEqual(h.places(), line + MORE(2, 1), "the other hubs leave two");
    // Written as the line says, the number holds: the places are free, and the item starts.
    h.state({}, { workerCapBy: "machine", workerCap: 2, workers: [{ item: "A1", tone: "active" }] }, [lane(item("A1", "active")), lane(item("G1", "todo"))]);
    h.sees();
    assert.strictEqual(h.places(), "places: 1 of 2 free; taken by A1; next: G1");
    assert.deepStrictEqual(h.start(), GO("G1"));
  });

  test(`${channel}: the count names no higher number where the machine has no room, nothing waits for a place, or a reading failed`, t => {
    const h = crowded(t, 1, { workerCap: 1 }), line = "places: 0 of 1 free; taken by A1; next: G1, F1";
    h.memory(3.9);
    assert.strictEqual(h.places(), line, "room for the one at work alone");
    h.memory(null);
    assert.strictEqual(h.places(), line, "a memory that could not be read is no room");
    h.memory(32);
    h.sees([], 0, { workersStale: true });
    assert.strictEqual(h.places(), line, "the sync could not tell which workers run");
    h.sees();
    h.beside(3);
    assert.strictEqual(h.places(), line, "the other hubs leave one");
    h.beside(0);
    const top = { workerCapBy: "machine", workerCap: 1, workers: [{ item: "A1", tone: "active" }] };
    h.state({}, top, [lane(item("A1", "active")), lane(item("G1", "todo", { hold: true }))]);
    assert.strictEqual(h.places(), "places: 0 of 1 free; taken by A1; next: none");
    h.state({}, { ...top, closed: true }, [lane(item("A1", "active")), lane(item("G1", "todo"))]);
    assert.strictEqual(h.places(), "places: 0 of 1 free; taken by A1; next: G1", "a closed hub starts nothing");
    // F1 has its ok and no memory yet: 4.5 GB are room for it and for no other.
    const two = crowded(t, 1, { workerCap: 2 });
    two.memory(4.5);
    assert.deepStrictEqual(two.start("F1"), GO("F1"));
    assert.strictEqual(two.places(), "places: 0 of 2 free; taken by A1, F1 (ok given, not started yet); next: G1, F1");
    two.memory(5.5);
    assert.strictEqual(two.places(), "places: 0 of 2 free; taken by A1, F1 (ok given, not started yet); next: G1, F1" + MORE(3, 2));
    const less = crowded(t, 3, { workerCap: 3 });
    less.memory(0.5);
    assert.strictEqual(less.places(), "places: 0 of 3 free; taken by A1, A2, A3; next: G1, F1", "and it never goes down");
  });

  test(`${channel}: the count never names another number for one the developer named, nor for a hub from before this field`, t => {
    for (const workerCapBy of ["developer", undefined]) {
      const h = crowded(t, 1, { workerCap: 1, workerCapBy });
      assert.strictEqual(h.places(), "places: 0 of 1 free; taken by A1; next: G1, F1");
      assert.strictEqual(h.readings(), 0, "and the machine is not read");
    }
  });

  test(`${channel}: a worker of its own that has been quiet for days still has its memory, which is not taken off twice`, t => {
    const h = crowded(t, 1), DAY = 24 * 3600000;
    h.sees(["A1"], 0, {}, 3 * DAY);
    h.memory(4.5);
    assert.match(h.places(), /^places: 1 of 4 free; [^\n]*; machine: it carries 2 workers for this hub now, and 1 is at work or about to start: 4\.5 GB of memory are free beside the 1 worker at work here, /);
    assert.deepStrictEqual(h.start(), GO("G1"));
    h.forget();
    h.memory(3.9);
    assert.strictEqual(h.start()[0], 1, "and no more room than there is");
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
