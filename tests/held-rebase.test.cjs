"use strict";
// Keeps true: a stacked child that waits in review or walk, or with a hold, while its parent is rebased, merged, or both reaches
// its merge approval with the approvals it has, when its own lines did not change (references/merging.md, "A held rebase"); it
// compares with its new base from then on; and its push after GitHub's branch moved ahead keeps that update. The
// commands are taken out of the instruction text of each channel and run on real branches: a command whose section does
// not say that a held rebase changes its base runs against `origin/<base>`, as a hub that reads it would run it. Each runs in
// a repo whose trunk is `main`, for a hub without `baseBranch`, and in one that has no `main` at all, whose trunk is `develop`.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawnSync } = require("node:child_process");

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", GIT_EDITOR: "true",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (dir, file, text) => { fs.writeFileSync(path.join(dir, file), text); git(dir, "add", "-A"); git(dir, "commit", "-qm", file); };

for (const [where, folder, trunk] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]].flatMap(c => [[...c, "main"], [...c, "develop"]])) {
  const channel = trunk === "main" ? where : `${where}, in a repo with no main`, ofHub = s => s.replaceAll("<baseBranch>", trunk);
  const skill = path.join(__dirname, "..", folder);
  const part = (file, heading) => (fs.readFileSync(path.join(skill, "references", file), "utf8").split(`\n## ${heading}\n`)[1] || "").split("\n## ")[0];
  const stack = part("merging.md", "Merging the bottom of a stack"), held = part("merging.md", "A held rebase"), arrives = part("dashboard.md", "When an answer arrives");
  // The stack list holds a child's command back for a reason that "A held rebase" gives for every child, before its steps.
  const waits = reason => /\n {3}- Any child with a reason to wait: hold its command \("A held rebase" below\)\.\n/.test(stack) && held.split("\n1. ")[0].includes(`\n- **${reason}**`);
  const [rule9, ...under9] = fs.readFileSync(path.join(skill, "references", "worker-spec.md"), "utf8").match(/^9\. REBASE\.[\s\S]*?(?=^10\. )/m)[0].split("\n");
  const COMMANDS = {
    hash: ["review.md", "Changed-lines hash", /^(node <this skill's folder>\/templates\/diffhash\.cjs .+)$/m],
    brief: ["review.md", "Brief", /`(git -C <path> diff origin\/<base>\.\.\.HEAD)`/],
    walkcheck: ["walkthrough.md", "Check it, then have it reviewed", /`(node <this skill's folder>\/templates\/walkcheck\.cjs [^`]+)`/],
    check: ["code-review.md", "Every commit approved", /`(node <this skill's folder>\/scripts\/codereview\.cjs check [^`]+)`/],
  };

  // `main <- A <- B`: B (the item, in walk, without a pull request) changes `file`; its review passed and its commit was approved.
  function setup(t, file = "b.txt", text = "b\n") {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "held-rebase-")));
    t.after(() => fs.rmSync(top, { recursive: true, force: true }));
    const [origin, main, a, b, hub] = ["origin", "main", "a", "b", "hub"].map(d => path.join(top, d));
    git(top, "init", "-q", "--bare", "-b", trunk, origin);
    fs.mkdirSync(path.join(hub, "walkthroughs"), { recursive: true });
    const clone = (dir, branch, from) => { git(top, "clone", "-q", origin, dir); git(dir, "checkout", "-qB", branch, ...from ? [from] : []); };
    clone(main, trunk);
    commit(main, "app.txt", "1\n2\n3\n4\n5\n");
    git(main, "push", "-q", "origin", trunk);
    clone(a, "feat/a");
    commit(a, "app.txt", "1\n2 of A\n3\n4\n5\n");
    git(a, "push", "-q", "origin", "feat/a");
    clone(b, "feat/b", "origin/feat/a");
    commit(b, file, text);
    const item = { id: "B", title: "Title B", status: "walk", phases: 4, base: "feat/a", branch: "feat/b" };
    const run = name => {
      const [doc, heading, re] = COMMANDS[name], says = part(doc, heading);
      const sha = item.pendingRebase && /holds a `pendingRebase`[^\n]* SHA\b/.test(says) && item.pendingRebase.match(/ ([0-9a-f]{40}) /)[1];
      const slots = { "<this skill's folder>": skill, "<hub>": hub, "<id>-w<n>": "B-w1", "<item-id>": "B", "<dir>": b, "<path>": b, "<worktree path>": b, "<head>": "HEAD", "origin/<base>": sha || `origin/${item.base}` };
      const [cmd, ...args] = Object.entries(slots).reduce((s, [slot, v]) => s.replaceAll(slot, v.replaceAll(" ", "\0")), says.match(re)[1]).split(" ").map(s => s.replaceAll("\0", " "));
      return spawnSync(cmd === "node" ? process.execPath : cmd, args, { env, encoding: "utf8" }).stdout.trim();
    };
    const files = () => [...run("brief").matchAll(/^diff --git a\/(\S+)/gm)].map(m => m[1]).join();
    fs.writeFileSync(path.join(hub, "walkthroughs", "B-w1.js"), `window.HUB_WALK = ${JSON.stringify({ item: "B", round: 1, title: "t", kind: "docs", base: item.base, head: git(b, "rev-parse", "HEAD"),
      files: git(b, "diff", "--numstat", "origin/feat/a...HEAD").split("\n").map(l => l.split("\t")).map(([added, removed, p]) => ({ path: p, added: +added, removed: +removed })) })};\n`);
    execFileSync(process.execPath, [path.join(skill, "scripts", "codereview.cjs"), "accept", hub, "B", b, "origin/feat/a"], { env });
    item.reviewedDiff = run("hash");
    assert.match(item.reviewedDiff, /^[0-9a-f]{40}$/);

    // The hub writes the command into pendingRebase, or into the one it holds already: only its target when the text says so.
    let head = git(a, "rev-parse", "HEAD");
    const hold = (re, fetch = true) => {
      const command = ofHub(stack.match(re)[1]).replace("<parent-branch>", "feat/a").replace(/<old-A>|<parent's previous head>/, head).replace(/<B-branch>|<child-branch>/, "feat/b");
      const keep = item.pendingRebase && /keep that SHA and change only the `--onto` target/.test(held);
      item.pendingRebase = keep ? item.pendingRebase.replace(/--onto \S+/, command.match(/--onto \S+/)[0]) : command;
      head = git(a, "rev-parse", "HEAD");
      if (fetch) git(b, "fetch", "-q", "origin");
    };
    const moves = {
      // main changed the line above A's, so A's rebase stopped on a conflict; `fix` is a review fix in the same push.
      rebased(fix = "3") {
        commit(main, "app.txt", "1 of main\n2\n3\n4\n5\n");
        git(main, "push", "-q", "origin", trunk);
        git(a, "fetch", "-q", "origin");
        assert.throws(() => git(a, "rebase", "-q", `origin/${trunk}`));
        fs.writeFileSync(path.join(a, "app.txt"), `1 of main\n2 of A\n${fix}\n4\n5\n`);
        git(a, "add", "-A");
        git(a, "rebase", "--continue");
        git(a, "push", "-qf", "origin", "feat/a");
        hold(/`(git rebase --onto origin\/<parent-branch> <parent's previous head> <child-branch>)`/);
      },
      merged(fetch) {
        git(main, "fetch", "-q", "origin");
        git(main, "merge", "-q", "--squash", "origin/feat/a");
        git(main, "commit", "-qm", "A (#1)");
        const mergeSha = git(main, "rev-parse", "HEAD");
        commit(main, "later.txt", "x\n");
        git(main, "push", "-q", "origin", trunk);
        hold(/`git fetch origin && (git rebase --onto origin\/\S+ <old-A> <B-branch>)`/, fetch);
        return mergeSha;
      },
    };
    // The answer sends the held command; `base` changes with it only when the text says so for a child without a pull request.
    const send = () => {
      const [cmd, ...args] = item.pendingRebase.split(" ");
      git(b, "fetch", "-q", "origin");
      const clean = spawnSync(cmd, args, { cwd: b, env }).status === 0;
      const base = stack.match(/with or without a PR: set its `base` to `(\S+)` in `state\.js` together with the message that sends its rebase/);
      if (base && item.pendingRebase.includes(` origin/${ofHub(base[1])} `)) item.base = ofHub(base[1]);
      delete item.pendingRebase;
      return clean;
    };
    return { main, b, item, run, files, moves, send };
  }

  for (const order of [["rebased"], ["merged"], ["rebased", "merged"]])
    test(`${channel}: a child that waits while its parent is ${order.join(", then ")} keeps its review and its approvals`, t => {
      const { item, run, files, moves, send } = setup(t);
      for (const move of order) moves[move]();
      // The reviewed hash, a reviewer's diff with the child's file alone, and no commit of the parent called unapproved.
      const passed = { hash: item.reviewedDiff, diff: "b.txt", check: "ok: 1 commit, each approved" };
      assert.deepStrictEqual({ hash: run("hash"), diff: files(), check: run("check"), walkcheck: run("walkcheck") }, { ...passed, walkcheck: "ok" }, "at the answer");
      assert.ok(send(), "the held rebase applies without a conflict");
      assert.deepStrictEqual({ hash: run("hash"), diff: files(), check: run("check") }, passed, "after the held rebase, against the new base");
    });

  // An open pull request that passed its review, held by the developer: a list that holds only for `review` and `walk` sends the command at once.
  test(`${channel}: a child held by a hold while its parent merges gets its rebase when the hold is lifted, and nothing before`, t => {
    const { b, item, run, files, moves, send } = setup(t), head = git(b, "rev-parse", "HEAD"), state = () => ({ hash: run("hash"), diff: files(), check: run("check") });
    const passed = { hash: item.reviewedDiff, diff: "b.txt", check: "ok: 1 commit, each approved" };
    Object.assign(item, { status: "ready", phases: 7, pr: 2, hold: "until the demo" });
    moves.merged();
    if (!waits("A `hold`")) send();
    assert.deepStrictEqual([git(b, "rev-parse", "HEAD"), item.base], [head, "feat/a"], "its worker gets nothing while the developer holds it");
    assert.deepStrictEqual(state(), passed, "while it is held, against the SHA in the command");
    delete item.hold;
    if (/ holds, and gets it when the last one ends:\n[^]*\n4\. \*\*Send it\*\* [^\n]*; otherwise at once, in a message of its own\. /.test(held) && /\n\| They lift a hold \|[^\n]*"A held rebase"/.test(arrives)) send();
    assert.deepStrictEqual([item.pendingRebase, item.base], [undefined, trunk], "once the hold is lifted");
    assert.deepStrictEqual(state(), passed, "after the rebase, against the new base");
  });

  // At very-low its change waits for its commit in that ask, so no rebase runs yet; and what goes through `reply` takes the ask's id with it (dashboard.md, step 4).
  if (trunk === "main") for (const hold of ["until the demo", undefined]) test(`${channel}: a child whose worker waits on an ask when ${hold ? "its hold is lifted" : "its parent merges"} gets its rebase after the reply to that ask, which is not lost`, t => {
    const { b, item, files, moves, send } = setup(t);
    Object.assign(item, { status: "active", askId: "msg_1", hold });
    fs.writeFileSync(path.join(b, "b.txt"), "b2\n");
    moves.merged();
    delete item.hold;
    const later = waits("Another ask of its worker") && waits("Uncommitted changes"), ran = later || send();
    if (!later) delete item.askId;
    assert.deepStrictEqual([ran, item.askId], [true, "msg_1"], "the command ran, and the ask can still be answered");
    git(b, "commit", "-qam", "the reply was COMMIT");
    delete item.askId;
    assert.ok(send(), "the rebase after the reply");
    assert.deepStrictEqual([item.base, files()], [trunk, "b.txt"]);
  });

  // Protocol rule 6a has the worker fix each line until walkcheck prints ok: against its parent's moved branch it would list the parent's files.
  if (trunk === "main") test(`${channel}: a worker that is correcting a walkthrough when its parent moves gets the SHA that its own walkcheck run needs`, t => {
    const { b, item, moves } = setup(t);
    moves.rebased();
    const told = /\n2\. \*\*Until it goes out\*\*[^\n]* At once, `send` that SHA to a worker that is correcting a walkthrough, for its own `walkcheck\.cjs` run\.\n/.test(held), base = told ? item.pendingRebase.match(/ ([0-9a-f]{40}) /)[1] : `origin/${item.base}`;
    assert.strictEqual(spawnSync(process.execPath, [path.join(skill, "templates", "walkcheck.cjs"), path.join(path.dirname(b), "hub", "walkthroughs", "B-w1.js"), ".", base], { cwd: b, env, encoding: "utf8" }).stdout.trim(), "ok");
  });

  // B pushed two review fixes while A waited in GitHub's queue, and C was rebased onto them: the head from before the merge command replays both as C's own.
  if (trunk === "main") test(`${channel}: a grandchild whose parent pushed while the bottom waited in GitHub's queue replays its own commits alone`, t => {
    const { b, moves, send } = setup(t), c = path.join(path.dirname(b), "c"), push = () => git(b, "push", "-qf", "origin", "HEAD"), rebase = old => spawnSync("sh", ["-c", stack.match(/after B's force-push lands: `(git rebase [^`]+)`/)[1].replace("<B-branch>", "feat/b").replace("<old-B>", old).replace("<C-branch>", "feat/c")], { cwd: c, env }).status;
    push();
    git(b, "clone", "-q", "-b", "feat/b", git(b, "remote", "get-url", "origin"), c); git(c, "checkout", "-qb", "feat/c"); commit(c, "c.txt", "c\n");
    let old = git(b, "rev-parse", "HEAD");
    const step1 = old;
    for (const text of ["b2\n", "b3\n"]) commit(b, "b.txt", text);
    push(); git(c, "fetch", "-q");
    assert.strictEqual(rebase(step1), 0, "the rebase for a parent that moved before it merged");
    moves.merged();
    if (/After a wait in GitHub's queue, first read every head of step 1 but `old-A` again/.test(stack)) old = git(b, "rev-parse", "HEAD");
    assert.ok(send()); push(); git(c, "fetch", "-q");
    assert.deepStrictEqual([rebase(old), git(c, "log", "--format=%s", "origin/feat/b..HEAD")], [0, "c.txt"]);
  });

  // GitHub merges a queued pull request whatever state.js says. The fake holds it as GitHub does: with auto-merge still on, one that is taken out goes in again.
  if (trunk === "main") test(`${channel}: a pull request held while it waits in GitHub's queue leaves the queue before the hub says that it is held`, t => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "held-queue-")), pr = path.join(bin, "pr.json"), says = (arrives.split("\n**Stopped in GitHub's queue.** ")[1] || "").split("\n\n**")[0];
    const cell = answer => (part("dashboard.md", "What GitHub says of a merge").match(answer === "waits" ? /\n\| `OPEN`, `waits` \| ([^|]+) \|/ : /\n\| `OPEN`, `over` \| ([^|]+) \|/) || ["", "Only now say that it is held"])[1];
    t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
    fs.writeFileSync(path.join(bin, "gh"), `#!${process.execPath}
const fs = require("fs"), a = process.argv.slice(2), all = a.join(" "), pr = JSON.parse(fs.readFileSync(${JSON.stringify(pr)}, "utf8"));
if (a[0] === "pr") console.log(all === "pr view 7 --json id --jq .id" ? "PR_7" : pr.state);
else if (/^api graphql -f query=query/.test(all)) console.log(pr.state === "OPEN" && (pr.queue || pr.auto) ? "waits" : "over");
else for (const [, field, input] of (a.at(-1) === "id=PR_7" ? all : "").matchAll(/(\\w+)\\(input:\\{(\\w+):\\$id\\}\\)/g)) {
  const k = { "disablePullRequestAutoMerge pullRequestId": "auto", "dequeuePullRequest id": "queue" }[field + " " + input];
  if (pr.state !== "OPEN" || !pr[k]) process.exitCode = 1; else pr[k] = k === "queue" && pr.auto;
}
fs.writeFileSync(${JSON.stringify(pr)}, JSON.stringify(pr));
`, { mode: 0o755 });
    const gh = command => spawnSync("sh", ["-c", command.replace(/<(\w+)>/g, (_, slot) => ({ n: "7", id: "PR_7" })[slot] || "x")], { env: { ...env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, encoding: "utf8" }).stdout.trim();
    const ask = part("merging.md", "After the merge command").match(/`(gh api graphql [^`]*)`/)[1];
    for (const was of [{ queue: true, auto: false }, { queue: false, auto: true }, { queue: true, auto: true }]) {
      fs.writeFileSync(pr, JSON.stringify({ state: "OPEN", ...was }));
      assert.strictEqual(gh(ask), "waits");
      assert.doesNotMatch(cell(gh(ask)) || "", /say that it is held/, "the hub says held, and GitHub still has it");
      for (const [, command] of says.matchAll(/`(gh [^`]+)`/g)) gh(command);
      assert.deepStrictEqual([JSON.parse(fs.readFileSync(pr, "utf8")), gh(ask)], [{ state: "OPEN", queue: false, auto: false }, "over"], `the hub says held, and GitHub had it as ${JSON.stringify(was)}`);
    }
    // A cut between the two must leave the mark of the wait: cleanup.md writes the reason for parking into the `ext` in that same edit.
    assert.match(says, /when the developer stops an item whose `ext` says that it waits, or may wait, in GitHub's queue \(a hold, an approval taken back, a change they want first, parking, dropping\), the edit of step 2 leaves that `ext` as it is, so that a cut leaves the mark below\. For an item you park or drop this holds in place of what \[cleanup\.md\]\(cleanup\.md\) says: the reason goes into the `ext` only once the PR is out\. /);
    assert.match(says, / With a `hold`, the same edit makes an item that the wait had `blocked` `ready` again: the page shows no `hold` of a `blocked` item\. Step 3 starts with these:\n/);
    // The fake exits 1 for the one that was not on, as gh does: almost every time.
    assert.match(says, /`\. It reports an error for the one that was not on, which is no failure: step 2 tells\.\n2\. Read GitHub again, and go on by the column "Stopped" of "What GitHub says of a merge" below\.$/);
    assert.match(cell("waits"), /^It is not held yet: do both steps of "Stopped in GitHub's queue" again\. When a second try changes nothing, tell the developer that GitHub may merge it, say so in the `ext`, beside the wait, and do both steps again on each wake and when the loop of the wait ends$/);
    // The loop asks the same question, so it ends with `over` here too: they hear it once.
    assert.match(cell("over"), /^Both are off\. Only now say that it is held, once, and write the `ext`, which no longer says that it waits$/);
    const table = part("dashboard.md", "What GitHub says of a merge");
    assert.match(table, /\n\| `MERGED` \| It was too late: say so\. Then go on as Sent, but ask before you run a deploy step for it \|/);
    assert.match(table, /\n\| `CLOSED` \| Nothing can merge it now: say that it is held and that its PR is closed, and write both into the `ext`, which no longer says that it waits \|/);
    assert.match(table, /\n\| Nothing, twice a minute apart \| As `waits`: GitHub may still merge it \|/);
  });

  // The hash of protocol rule 6f, as the worker takes it: against the base in its task, until something it was told names another.
  if (trunk === "main") for (const [who, says, re] of [["the message that sends its rebase", stack, /- Direct child with a PR \(B\):[^\n]* The message also says that its base is now `<baseBranch>`, for the hash and the walkthrough check too \(protocol rules 6a and 6f\)\./],
    ["protocol rule 9", rule9, /<branch>`\. From then on that new base is your base, in rules 6a and 6f too, not the one in your task\. /]])
    test(`${channel}: ${who} gives a child its new base, so its own hash stays what it kept`, t => {
      const { b, item, moves, send } = setup(t);
      moves.merged();
      send();
      const hash = spawnSync(process.execPath, [path.join(skill, "templates", "diffhash.cjs"), ".", `origin/${re.test(says) ? trunk : "feat/a"}`, "HEAD"], { cwd: b, env, encoding: "utf8" }).stdout.trim();
      assert.strictEqual(hash, item.reviewedDiff);
    });

  if (trunk === "main") test(`${channel}: a push refused because GitHub's branch moved ahead goes out after the protocol's two commands, and keeps the update`, t => {
    const line = under9.find(l => l.startsWith("   PUSH REFUSED. ")) || "";
    assert.match(line, /^ {3}PUSH REFUSED\. When git refuses a `git push` to a branch you pushed before, as `non-fast-forward` or `fetch first`, and you rewrote no pushed commit since your last push, the hub or <the developer> updated your branch on GitHub: `git fetch origin && git rebase origin\/<your branch>`, re-verify \(rule 5\), then the same push again\. Never `--force-with-lease` for it: that drops the update\. A first push refused that way means that the branch name is taken on GitHub: push nothing, and `ask` the hub for another name \(rule 8\)\.$/, "a line of its own under rule 9");
    const { main, b } = setup(t), push = () => spawnSync("git", ["push"], { cwd: b, env: { ...env, LC_ALL: "C" }, encoding: "utf8" });
    git(b, "push", "-q", "-u", "origin", "HEAD");
    for (const [word, own] of [["fetch first", false], ["non-fast-forward", true]]) {
      // gh pr update-branch: a merge of the base that only the remote has. The hub's own fetch, in the same clone, changes git's word for the refusal.
      commit(main, `${own}.txt`, "x\n"); git(main, "fetch", "-q", "origin"); git(main, "checkout", "-q", "--detach", "origin/feat/b");
      git(main, "merge", "-q", "--no-ff", "-m", "update", trunk); git(main, "push", "-q", "origin", "HEAD:feat/b");
      const update = git(main, "rev-parse", "HEAD"); git(main, "checkout", "-q", trunk);
      if (own) { commit(b, "fix.txt", "fix\n"); git(b, "fetch", "-q", "origin"); }
      const refused = push();
      assert.ok(refused.status !== 0 && refused.stderr.includes(`(${word})`) && line.includes(`\`${word}\``), refused.stderr);
      execFileSync("sh", ["-c", line.match(/`(git fetch [^`]+)`/)[1].replace("<your branch>", "feat/b")], { cwd: b, env, stdio: "ignore" });
      assert.strictEqual(push().status, 0, "the push after them");
      git(main, "fetch", "-q", "origin");
      assert.strictEqual(git(main, "merge-base", update, "origin/feat/b"), update, "GitHub's branch keeps the update");
      assert.strictEqual(git(main, "ls-tree", "--name-only", "origin/feat/b", "fix.txt"), own ? "fix.txt" : "", "and has the worker's commit");
    }
  });

  test(`${channel}: the merge preview and the check that a child ran its rebase answer about the base branch`, t => {
    const { main, b, item, moves, send } = setup(t), doc = part("merging.md", "Preflight before asking for approval") + stack;
    const status = (re, slots) => {
      const found = doc.match(re);
      assert.ok(found, `the text has no command like ${re}`);
      const args = Object.entries(slots).reduce((s, [slot, v]) => s.replaceAll(slot, v), ofHub(found[1])).split(" ");
      return spawnSync("git", args, { env, encoding: "utf8" }).status;
    };
    const preview = () => { git(b, "push", "-qf", "origin", "feat/b"); git(main, "fetch", "-q", "origin"); return status(/^git (-C <repo path> merge-tree --write-tree origin\/\S+ S) /m, { "<repo path>": main, " S": ` ${git(b, "rev-parse", "HEAD")}` }); };
    const ran = () => status(/Once a rebase has gone out[^\n]*`git (-C <worktree path> merge-base --is-ancestor [^`]+ HEAD)` exits 0/, { "<worktree path>": b, "<base>": trunk, "<A's mergeSha>": mergeSha }) === 0;
    assert.strictEqual(preview(), 0, "the item merges without a conflict");
    const mergeSha = moves.merged(false); // the merge is on GitHub, and no command of the text has fetched it here
    assert.ok(!ran(), "the parent merged, and the child has not run its rebase");
    git(b, "fetch", "-q", "origin");
    assert.ok(!ran(), "nor has it once the merge is fetched");
    assert.ok(send(), "the rebase applies without a conflict");
    assert.ok(ran(), "the child ran its rebase");
    commit(main, "other.txt", "x\n"); git(main, "push", "-q", "origin", trunk); git(b, "fetch", "-q", "origin");
    assert.ok(ran(), "and has when another item merged after it");
    assert.strictEqual(item.base, trunk);
    assert.strictEqual(preview(), 0, "the rebased item merges without a conflict");
  });

  test(`${channel}: a child whose own lines changed in the held rebase has another hash`, t => {
    const { b, item, run, files, moves, send } = setup(t, "app.txt", "1\n2 of A\n3 of B\n4\n5\n");
    moves.rebased("3 fixed");
    moves.merged();
    assert.strictEqual(run("hash"), item.reviewedDiff, "at the answer nothing of the child changed yet");
    assert.ok(!send(), "the rebase stops on a conflict");
    fs.writeFileSync(path.join(b, "app.txt"), "1 of main\n2 of A\n3 fixed, of B\n4\n5\n");
    git(b, "add", "-A");
    git(b, "rebase", "--continue");
    assert.strictEqual(files(), "app.txt", "compared with its new base, the diff is the child's own");
    assert.match(run("hash"), /^[0-9a-f]{40}$/);
    assert.notStrictEqual(run("hash"), item.reviewedDiff, "so it gets a new round and a review");
    assert.match(run("check"), /^unapproved: [0-9a-f]{40} app\.txt$/, "and at very-low the resolved commit is read");
  });

  test(`${channel}: the dashboard asks for the merge of a child without a pull request once its parent merged and it is ready`, async t => {
    const { item, moves, send } = setup(t);
    moves.merged();
    assert.strictEqual(item.base, "feat/a", "the base stays while the rebase is held");
    send();
    assert.strictEqual(item.base, trunk, "the base after the rebase");
    const asks = async (base, baseBranch) => /merge B\b/i.test(await page(fs.readFileSync(path.join(skill, "templates", "dashboard.html"), "utf8"), { ...item, base, status: "ready", phases: 7, pr: 2, prUrl: "https://github.com/o/r/pull/2", walkthrough: "B-w1", walkApproved: "B-w1" }, baseBranch));
    // A hub that started before the field has none, and a value that is no text is none: both merge into main.
    for (const field of trunk === "main" ? [undefined, null, "", 7, ["develop"], { name: "develop" }] : [trunk])
      for (const base of ["main", "develop", "feat/a"]) assert.strictEqual(await asks(base, field), base === trunk, `a ready item on ${base}, with baseBranch ${JSON.stringify(field)}`);
  });
}

// What dashboard.html draws for a hub at low with this one item, with baseBranch in its state.js unless that is undefined: its script in node:vm, with no browser.
async function page(html, item, baseBranch) {
  const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  const ctx = { console, queueMicrotask, setInterval() {}, addEventListener() {}, matchMedia: () => ({ matches: true }) };
  const files = { "state.js": ["HUB_STATE", { v: 2, lang: "en", title: "Notify", owner: "Dev", autonomy: "low", updatedAt: "2026-12-24 10:00", baseSha: "a1b2c3d", needs: [], summary: [], refs: [], log: [], decisions: [], workers: [], ask: "", ...baseBranch === undefined ? {} : { baseBranch },
    lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "A", title: "Title A", status: "merged", phases: 8, pr: 1, branch: "feat/a" }, item] }] }],
  "live.js": ["HUB_LIVE", { at: new Date().toISOString(), workers: {}, prs: {} }] };
  ctx.window = ctx;
  ctx.document = { title: "", documentElement: { style: {} }, querySelector: () => null, createElement: () => ({ remove() {} }), addEventListener() {},
    getElementById: id => id === "app" ? app : null,
    head: { appendChild(el) { const f = files[el.src.split("?")[0]]; queueMicrotask(() => { if (!f) return el.onerror(); ctx[f[0]] = structuredClone(f[1]); el.onload(); }); } } };
  vm.createContext(ctx);
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
  return app.innerHTML;
}
