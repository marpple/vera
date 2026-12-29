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
