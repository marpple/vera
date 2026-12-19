#!/usr/bin/env node
// The sandbox check, run by .github/workflows/sandbox.yml on every pull request. A pull request that changes a file
// under skills/ or hooks/ (what users install), a release pull request included, passes only when its body names,
// under "### Sandbox run", a commit whose changes under those folders are the pull request's own (AGENTS.md, "Check";
// tests/AGENTS.md, "Trying a change in a real hub"). The check cannot see the run itself: it holds the merge until the
// body names a commit with the same changes, and the reader of the pull request reads what the part says the hub did.
//
// It reads commits with git and never runs code from the pull request. Its inputs: BASE_SHA (the base branch's commit
// the event names) and HEAD_SHA (the pull request's head) from the environment, and the body from PR_BODY when set,
// else from the event file GitHub names in GITHUB_EVENT_PATH (a body can be too long for an environment variable).
// It prints what it decided; exit 0 passes, exit 1 fails.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const WATCHED = ["skills", "hooks"];
const VERSION_FILE = "skills/hub/VERSION";

function git(args, { input, env } = {}) {
  return execFileSync("git", args, {
    encoding: "utf8", input, env: env ? { ...process.env, ...env } : process.env,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024,
  });
}
const has = (sha) => { try { git(["cat-file", "-e", `${sha}^{commit}`]); return true; } catch { return false; } };
const forkPoint = (base, commit) => { try { return git(["merge-base", base, commit]).trim(); } catch { return ""; } };
// True when the two commits or trees hold the same files under the watched folders.
const sameWatched = (a, b) => {
  try { git(["diff", "--quiet", "--no-ext-diff", "--no-textconv", a, b, "--", ...WATCHED]); return true; }
  catch (e) { if (e.status === 1) return false; throw e; }
};

// Replays what the named commit changed under the watched folders since it left the base branch onto the pull
// request's own fork point, and says why that does not give the head's files there, or "" when it does. A clean rebase
// or a merge of the base branch gives them; any change made after the run (a line moved, a space, a mode) does not.
let indexes = 0;
function replays(base, ran, head) {
  const fromRan = forkPoint(base, ran);
  if (!fromRan) return "it shares no history with the base branch.";
  const fromHead = forkPoint(base, head);
  const patch = git(["diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color",
    "--src-prefix=a/", "--dst-prefix=b/", fromRan, ran, "--", ...WATCHED]);
  const index = path.join(os.tmpdir(), `vera-sandboxcheck-${process.pid}-${indexes++}.index`);
  const env = { GIT_INDEX_FILE: index };
  try {
    git(["read-tree", fromHead], { env });
    if (patch) {
      try { git(["apply", "--cached", "--3way", "--whitespace=nowarn"], { input: patch, env }); }
      catch { return "its changes under skills/ or hooks/ do not apply to this pull request's base without a conflict."; }
    }
    const tree = git(["write-tree"], { env }).trim();
    return sameWatched(tree, head) ? "" : "its changes under skills/ or hooks/ differ from this pull request's.";
  } finally {
    fs.rmSync(index, { force: true });
  }
}

// The lines of the "### Sandbox run" part, up to the next heading of level 1 to 3. HTML comments are taken out first,
// an unclosed one up to the end, as GitHub hides them: the template carries an example of the part inside a comment,
// and a body left as the template is must not pass.
function part(body) {
  const text = String(body || "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?(-->|$)/g, "");
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^###\s+Sandbox run\s*$/.test(l));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,3}\s/.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

function bodyOf(env) {
  if (env.PR_BODY !== undefined) return env.PR_BODY;
  if (!env.GITHUB_EVENT_PATH) return "";
  const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  return (event.pull_request && event.pull_request.body) || "";
}

const RAN = /^\s*Ran on:\s*`?([0-9a-f]+)`?\s*$/i;
const HOW = "Under \"## Verification\", add a \"### Sandbox run\" part: a line `Ran on: <full 40-character hash>` naming the commit of " +
  "this pull request that the sandbox hub ran, then what the hub did and which cases the run did not reach. " +
  "See \"Trying a change in a real hub\" in tests/AGENTS.md. Without access to the sandbox repo, say so in that part: " +
  "a maintainer runs the hub and fills it in.";

function main(env, say) {
  const { BASE_SHA = "", HEAD_SHA = "" } = env;
  if (!BASE_SHA || !HEAD_SHA) return fail(say, "BASE_SHA and HEAD_SHA must name the pull request's base and head.");
  for (const sha of [BASE_SHA, HEAD_SHA]) if (!has(sha)) return fail(say, `${sha} is not in this clone: fetch the pull request's base and head first.`);
  const from = forkPoint(BASE_SHA, HEAD_SHA);
  if (!from) return fail(say, "The pull request's head shares no history with its base.");
  const files = git(["diff", "--name-only", "--no-renames", from, HEAD_SHA, "--", ...WATCHED]).split("\n").filter(Boolean);
  if (!files.length) {
    say("This pull request changes nothing under skills/ or hooks/: no sandbox run is needed.");
    return 0;
  }
  const changed = `This pull request changes ${files.length} file(s) under skills/ or hooks/: ${files.join(", ")}.`;
  const release = files.includes(VERSION_FILE);
  const lines = part(bodyOf(env));
  if (!lines) return fail(say, `${changed} Its body has no "### Sandbox run" part. ${HOW}`);
  const named = lines.map((l) => l.match(RAN)).filter(Boolean).map((m) => m[1].toLowerCase());
  const full = named.filter((s) => /^[0-9a-f]{40}$/.test(s));
  if (!full.length) return fail(say, `${changed} Its "### Sandbox run" part names no commit by its full 40-character hash. ${HOW}`);
  if (!lines.some((l) => l.trim() && !RAN.test(l))) return fail(say, `${changed} Its "### Sandbox run" part names a commit but says nothing of what the hub did. ${HOW}`);
  const notes = [];
  for (const sha of full) {
    if (!has(sha)) { try { git(["fetch", "--no-tags", "--quiet", "origin", sha]); } catch { /* reported below */ } }
    if (!has(sha)) { notes.push(`${sha}: not found. Push the commit the hub ran before you name it.`); continue; }
    // A release runs as it will merge: the named commit must hold the head's files under the watched folders, not
    // only the same version change on an older base.
    const why = release
      ? (sameWatched(sha, HEAD_SHA) ? "" : "a release names a run of the files its head holds under skills/ and hooks/, and these differ.")
      : replays(BASE_SHA, sha, HEAD_SHA);
    if (!why) {
      say(`${changed} The sandbox run named in its body, on ${sha}, holds the same changes there: passed.`);
      return 0;
    }
    notes.push(`${sha}: ${why} A change made after the run needs a new run: run the hub again on the current head and name that commit.`);
  }
  return fail(say, `${changed} No commit named under "### Sandbox run" holds this pull request's changes there.\n${notes.join("\n")}`);
}

function fail(say, text) {
  say(process.env.GITHUB_ACTIONS ? `::error title=sandbox::${text.split("\n")[0]}\n${text}` : text);
  return 1;
}

if (require.main === module) process.exitCode = main(process.env, (t) => console.log(t));
module.exports = { main, part, replays };
