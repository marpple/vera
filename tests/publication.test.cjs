"use strict";
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const script = path.resolve(__dirname, "../tools/check-publication.cjs");

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "publication-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[name];
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim();
  const write = (file, data) => fs.writeFileSync(path.join(cwd, file), data);
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.org");
  write("guide", "public");
  const base = commit("Base");
  git("update-ref", "refs/remotes/origin/main", base);
  const marker = "example-" + "restricted";
  write(".git/info/vera-private-terms", marker + "\n");
  function check(expected, input, args = input ? ["--pre-push", "origin", "unused"] : []) {
    const r = spawnSync(process.execPath, [script, ...args], { cwd, env, input, encoding: "utf8" });
    const output = r.stdout + r.stderr;
    assert.ok(!output.toLowerCase().includes(marker), "the check printed a private term");
    assert.equal(r.status, expected, output);
    return output;
  }
  return { git, write, commit, base, marker, check };
}

test("a later cleanup cannot hide an earlier addition in a new branch", (t) => {
  const { write, commit, marker, check } = fixture(t);
  write("guide", marker.toUpperCase());
  const first = commit("Change");
  write("guide", "public");
  const last = commit("Clean up");
  assert.ok(check(1).includes(first.slice(0, 12)));
  check(1, `HEAD ${last} refs/heads/new ${"0".repeat(40)}\n`);
});

test("outgoing references, messages, paths and added lines are checked without printing matches", (t) => {
  const { write, commit, marker, check, base } = fixture(t);
  const zero = "0".repeat(40);
  check(0);
  check(0, `(delete) ${zero} refs/heads/gone ${base}\n`);
  check(1, `HEAD ${base} refs/heads/${marker} ${zero}\n`);
  check(2, "malformed\n");
  check(2, undefined, ["unknown-base"]);
  check(2, undefined, ["origin/main", "HEAD"]);
  let old = base;
  for (const [file, data, msg] of [
    ["guide", "public again", marker], [marker, "clean", "Add file"],
    [".env.local", "fixture", "Add local file"], ["guide", "https://sample." + "slack.com/archives/demo", "Add link"],
    ["guide", "https://github.com/" + "marpple/example-internal", "Add reference"],
  ]) {
    write(file, data);
    const head = commit(msg);
    check(1, `HEAD ${old} refs/heads/ok ${old}\nHEAD ${head} refs/heads/change ${old}\n`);
    old = head;
  }
  write("guide", "https://github.com/marpple/vera/pull/1");
  const clean = commit("Document Vera");
  check(0, `HEAD ${clean} refs/heads/change ${old}\n`);
});

// A page or a manifest holds the address in quotes. Each line is a commit of its own, checked from the commit before it.
const OWNER = "https://github.com/" + "marpple/";
function links(t) {
  const { write, commit, check, base } = fixture(t);
  let old = base;
  return (expected, line) => {
    write("guide", line);
    const head = commit("Add a link"), out = check(expected, undefined, [old]);
    assert.ok(!expected || out.includes("added text") && !out.includes(OWNER), out);
    old = head;
  };
}

for (const [name, quote] of [["double", '"'], ["single", "'"]])
  test(`a link to our own repository passes before a ${name} quote`, t => {
    const add = links(t);
    for (const own of ["vera", "vera.git"]) add(0, `<a href=${quote}${OWNER}${own}${quote}>`);
  });

test("a link to any other repository of the owner is refused before a quote too", t => {
  const add = links(t);
  for (const quote of ['"', "'"]) {
    for (const other of ["example", "vera-internal", "vera.docs", "vera_x", "vera2", "verax", "vera-", "vera.", "vera.git-x"])
      add(1, `<a href=${quote}${OWNER}${other}${quote}>`);
    add(1, `<a href=${quote}${OWNER}vera${quote}> <a href=${quote}${OWNER}example${quote}>`); // ours clears no other link of its line
  }
});

test("a file in a folder and a commit without a parent are read as any other", t => {
  const { git, write, commit, marker, check, base } = fixture(t);
  const push = head => `HEAD ${head} refs/heads/topic ${base}\n`;
  // git names the files of a folder only when asked to.
  fs.mkdirSync(path.join(git("rev-parse", "--show-toplevel"), "deep/er"), { recursive: true });
  write("deep/er/.env", "fixture");
  const nested = commit("Add a nested file");
  const named = check(1, push(nested));
  assert.ok(named.includes("file name") && named.includes(nested.slice(0, 12)), named);
  // A history that starts anew and is merged in: its first commit has no parent to be read against.
  git("checkout", "-q", "--orphan", "other", base);
  git("rm", "-rqf", ".");
  write("else", marker);
  const root = commit("Start elsewhere");
  write("else", "public");
  commit("Clean up");
  git("checkout", "-q", "main");
  git("reset", "-q", "--hard", base);
  git("merge", "-q", "--allow-unrelated-histories", "--no-ff", "-m", "Merge the other history", "other");
  const added = check(1, push(git("rev-parse", "HEAD")));
  assert.ok(added.includes("added text") && added.includes(root.slice(0, 12)), added);
});

test("an annotated tag is checked even when its commit is public", t => {
  const { git, marker, check } = fixture(t);
  git("tag", "-a", "topic", "-m", marker);
  check(1, `refs/tags/topic ${git("rev-parse", "refs/tags/topic")} refs/tags/topic ${"0".repeat(40)}\n`);
});

test("Git runs the trusted hook on a real push and the remote stays unchanged on failure", t => {
  const { git, write, commit, marker, base } = fixture(t);
  const cwd = git("rev-parse", "--show-toplevel");
  const hook = path.join(cwd, ".git/hooks/pre-push");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.copyFileSync(script, hook);
  fs.chmodSync(hook, 0o700);
  git("init", "--bare", "-q", ".git/receiver");
  const push = () => git("push", "-q", ".git/receiver", "HEAD:refs/heads/topic");
  push();
  write("guide", marker);
  commit("Temporary change");
  write("guide", "public");
  commit("Restore guide");
  assert.throws(push, e => e.stderr.includes("review added text") && !e.stderr.includes(marker));
  assert.equal(git("--git-dir=.git/receiver", "rev-parse", "refs/heads/topic"), base);
});

// A branch that is on the remote and was brought onto a newer main: the range from its old head held main's own commits,
// which are public already, and the push stopped on a line one of them added.
function moved(t) {
  const f = fixture(t), { git, write, commit, base } = f;
  git("checkout", "-q", "-b", "topic");
  write("notes", "mine");
  const pushed = commit("Add notes");
  git("checkout", "-q", "-b", "trunk", base);
  write("guide", "https://github.com/" + "marpple/example-internal");
  write(".env.example", "fixture"); // a name that stops a push, which main already holds too
  const trunk = commit("Document the other repository");
  git("update-ref", "refs/remotes/origin/main", trunk);
  git("checkout", "-q", "topic");
  const push = head => `HEAD ${head} refs/heads/topic ${pushed}\n`;
  return { ...f, pushed, trunk, push };
}

test("a branch rebased onto a newer main is checked for its own commits, not for those main already holds", t => {
  const { git, write, commit, marker, check, trunk, push } = moved(t);
  git("rebase", "-q", trunk);
  const rebased = git("rev-parse", "HEAD");
  assert.match(check(0, push(rebased)), /checked 1 commits/, "the commit of the branch, written again by the rebase");
  // The local origin/main says nothing of another remote: a push there is read from the old head, main's commit included.
  assert.ok(check(1, push(rebased), ["--pre-push", "elsewhere", "unused"]).includes(trunk.slice(0, 12)));
  // A commit the rebase wrote again is new, whatever the old head held.
  write("notes", marker);
  git("add", "-A");
  git("commit", "-q", "--amend", "--no-edit");
  const amended = git("rev-parse", "HEAD");
  assert.ok(check(1, push(amended)).includes(amended.slice(0, 12)));
  write("notes", "mine");
  commit("Clean up");
  assert.ok(check(1, push(git("rev-parse", "HEAD"))).includes(amended.slice(0, 12)), "a later cleanup hides nothing");
});

test("a merge of main is checked for the lines no parent holds", t => {
  const { git, write, commit, marker, check, trunk, pushed, push } = moved(t);
  git("merge", "-q", "--no-ff", "-m", "Merge main", trunk);
  const merge = git("rev-parse", "HEAD");
  assert.match(check(0, push(merge)), /checked 1 commits/, "the merge alone: main's commit is public, and the merge added nothing");
  assert.match(check(0), /checked 2 commits/, "a run by hand, from origin/main: the branch's commit and the merge");
  // The merge's own edit, in a file each parent has and in a new one.
  for (const [file, data, reason] of [["guide", marker, "added text"], [marker, "clean", "file name"]]) {
    git("reset", "-q", "--hard", pushed);
    git("merge", "-q", "--no-ff", "--no-commit", trunk);
    write(file, data);
    const own = commit("Merge main");
    const out = check(1, push(own));
    assert.ok(out.includes(reason) && out.includes(own.slice(0, 12)), out);
  }
  // A line that only the branch's own parent holds was read when that parent was pushed.
  git("reset", "-q", "--hard", pushed);
  write("notes", "https://github.com/" + "marpple/example-internal");
  const linked = commit("Add a link");
  git("merge", "-q", "--no-ff", "-m", "Merge main", trunk);
  assert.match(check(0, `HEAD ${git("rev-parse", "HEAD")} refs/heads/topic ${linked}\n`), /checked 1 commits/);
  // Against a parent that holds the file as binary git shows no lines, so that parent clears none of the merge's.
  git("reset", "-q", "--hard", pushed);
  git("checkout", "-q", "trunk");
  write("notes", "\0");
  const binary = commit("Add binary notes");
  git("update-ref", "refs/remotes/origin/main", binary);
  git("checkout", "-q", "topic");
  git("merge", "-q", "-s", "ours", "--no-commit", binary);
  write("notes", "mine\n" + marker);
  const text = commit("Merge main");
  const stopped = check(1, push(text));
  assert.ok(stopped.includes("added text") && stopped.includes(text.slice(0, 12)), stopped);
  // The same with the binary parent first: main merges the branch.
  git("checkout", "-q", "--detach", binary);
  git("merge", "-q", "-s", "ours", "--no-commit", pushed);
  write("notes", "mine\n" + marker);
  const reverse = commit("Merge the branch");
  const first = check(1, push(reverse));
  assert.ok(first.includes("added text") && first.includes(reverse.slice(0, 12)), first);
  // A file that is binary against one parent alone is named for a review by hand: its lines were read against the other.
  git("checkout", "-q", "topic");
  git("reset", "-q", "--hard", pushed);
  git("merge", "-q", "-s", "ours", "--no-commit", binary);
  write("notes", "mine\nand more");
  const half = commit("Merge main");
  const named = check(0, push(half));
  assert.ok(named.includes(`review binary content in ${half.slice(0, 12)} manually`), named);
  // A binary file the merge itself changed is named too.
  git("reset", "-q", "--hard", pushed);
  write("shot", "\0one");
  const shot = commit("Add a shot");
  git("merge", "-q", "-s", "ours", "--no-commit", binary);
  write("shot", "\0two");
  const edited = commit("Merge main");
  const notice = check(0, `HEAD ${edited} refs/heads/topic ${shot}\n`);
  assert.ok(notice.includes(`review binary content in ${edited.slice(0, 12)} manually`), notice);
  git("update-ref", "refs/remotes/origin/main", trunk);
  // A binary file that one parent brought stops no line of the other from being held: main's link is public, beside the branch's shot.
  git("reset", "-q", "--hard", shot);
  git("merge", "-q", "--no-ff", "-m", "Merge main", trunk);
  assert.match(check(0, `HEAD ${git("rev-parse", "HEAD")} refs/heads/topic ${shot}\n`), /checked 1 commits/);
  // A side branch that is not public is still read commit by commit.
  git("reset", "-q", "--hard", pushed);
  git("checkout", "-q", "-b", "side", pushed);
  write("more", marker);
  const side = commit("Add more");
  write("more", "public");
  commit("Clean up");
  git("checkout", "-q", "topic");
  git("merge", "-q", "--no-ff", "-m", "Merge side", "side");
  assert.ok(check(1, push(git("rev-parse", "HEAD"))).includes(side.slice(0, 12)));
});

test("without a local origin/main, a branch on the remote is checked from its old head as before", t => {
  const { git, write, commit, check, trunk, push } = moved(t);
  git("update-ref", "-d", "refs/remotes/origin/main");
  write("notes", "mine too");
  const next = commit("Add to the notes");
  assert.match(check(0, push(next)), /checked 1 commits/);
  git("rebase", "-q", trunk);
  assert.ok(check(1, push(git("rev-parse", "HEAD"))).includes(trunk.slice(0, 12)), "nothing says that main's commit is public");
  check(2, `HEAD ${next} refs/heads/new ${"0".repeat(40)}\n`); // a new branch has no base to start from
});

test("a merge of several branches counts what is new against every parent", t => {
  const { git, write, commit, marker, check, trunk, pushed, push } = moved(t);
  git("checkout", "-q", "-b", "side", pushed);
  write("more", "public");
  commit("Add more");
  git("checkout", "-q", "topic");
  // main is the last of three parents: what it brought is new against the other two, and public.
  git("merge", "-q", "--no-ff", "-m", "Merge both", "side", trunk);
  assert.match(check(0, push(git("rev-parse", "HEAD"))), /checked 2 commits/, "the side branch's commit and the merge");
  git("reset", "-q", "--hard", pushed);
  git("merge", "-q", "--no-ff", "--no-commit", "side", trunk);
  write("more", marker);
  const own = commit("Merge both");
  const out = check(1, push(own));
  assert.ok(out.includes("added text") && out.includes(own.slice(0, 12)), out);
});
