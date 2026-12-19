#!/usr/bin/env node
// The sandbox check, run by .github/workflows/sandbox.yml on every pull request. A pull request that changes a file
// under skills/ or hooks/ (what users install), a release pull request included, passes only when its body names,
// under "### Sandbox run", a commit that a real hub ran in the sandbox repo and whose changes under those folders are
// the pull request's own (AGENTS.md, "Check"; tests/AGENTS.md, "Trying a change in a real hub").
//
// It reads commits with git and never runs code from the pull request. Its inputs come from the environment, never
// from the workflow's script text: PR_BODY, BASE_SHA (the base branch's commit the event names) and HEAD_SHA (the
// pull request's head). It prints what it decided; exit 0 passes, exit 1 fails.
"use strict";
const { execFileSync } = require("node:child_process");

const WATCHED = ["skills", "hooks"];
const git = (args, input) => execFileSync("git", args, { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
const has = (sha) => { try { git(["cat-file", "-e", `${sha}^{commit}`]); return true; } catch { return false; } };

// What a commit changes under the watched folders since it left the base branch, as a patch id: a clean rebase keeps
// it, and any other change to those lines does not. Without context lines, so a rebase over a nearby edit keeps it too.
// Empty when the commit changes nothing there.
function changeId(base, commit) {
  const from = git(["merge-base", base, commit]).trim();
  const diff = git(["diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U0", from, commit, "--", ...WATCHED]);
  if (!diff.trim()) return "";
  return git(["patch-id", "--stable"], diff).trim().split(/\s+/)[0] || "";
}

// The lines of the "### Sandbox run" part, up to the next heading, with HTML comments taken out first: the template
// carries an example of the part inside a comment, and a body left as the template is must not pass.
function part(body) {
  const lines = body.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const start = lines.findIndex((l) => /^###\s+Sandbox run\s*$/.test(l));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,6}\s/.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

const RAN = /^\s*Ran on:\s*`?([0-9a-f]+)`?\s*$/i;
const HOW = "Under \"## Verification\", add a \"### Sandbox run\" part: a line `Ran on: <full 40-character hash>` naming the commit of " +
  "this pull request that the sandbox hub ran, then what the hub did and which cases the run did not reach. " +
  "See \"Trying a change in a real hub\" in tests/AGENTS.md.";

function main(env, say) {
  const { PR_BODY = "", BASE_SHA = "", HEAD_SHA = "" } = env;
  if (!BASE_SHA || !HEAD_SHA) return fail(say, "BASE_SHA and HEAD_SHA must name the pull request's base and head.");
  for (const sha of [BASE_SHA, HEAD_SHA]) if (!has(sha)) return fail(say, `${sha} is not in this clone: fetch the pull request's base and head first.`);
  const from = git(["merge-base", BASE_SHA, HEAD_SHA]).trim();
  const files = git(["diff", "--name-only", from, HEAD_SHA, "--", ...WATCHED]).split("\n").filter(Boolean);
  if (!files.length) {
    say("This pull request changes nothing under skills/ or hooks/: no sandbox run is needed.");
    return 0;
  }
  const changed = `This pull request changes ${files.length} file(s) under skills/ or hooks/: ${files.join(", ")}.`;
  const lines = part(PR_BODY);
  if (!lines) return fail(say, `${changed} Its body has no "### Sandbox run" part. ${HOW}`);
  const named = lines.map((l) => l.match(RAN)).filter(Boolean).map((m) => m[1].toLowerCase());
  const full = named.filter((s) => /^[0-9a-f]{40}$/.test(s));
  if (!full.length) return fail(say, `${changed} Its "### Sandbox run" part names no commit by its full 40-character hash. ${HOW}`);
  if (!lines.some((l) => l.trim() && !RAN.test(l))) return fail(say, `${changed} Its "### Sandbox run" part names a commit but says nothing of what the hub did. ${HOW}`);
  const want = changeId(BASE_SHA, HEAD_SHA);
  const notes = [];
  for (const sha of full) {
    if (!has(sha)) { try { git(["fetch", "--no-tags", "--quiet", "origin", sha]); } catch { /* reported below */ } }
    if (!has(sha)) { notes.push(`${sha}: not found. Push the commit the hub ran before you name it.`); continue; }
    if (changeId(BASE_SHA, sha) === want) {
      say(`${changed} The sandbox run named in its body, on ${sha}, holds the same changes there: passed.`);
      return 0;
    }
    notes.push(`${sha}: its changes under skills/ or hooks/ differ from this pull request's. A change made after the run needs a new run: run the hub again on the current head and name that commit.`);
  }
  return fail(say, `${changed} No commit named under "### Sandbox run" holds this pull request's changes there.\n${notes.join("\n")}`);
}

function fail(say, text) {
  say(process.env.GITHUB_ACTIONS ? `::error title=sandbox::${text.split("\n")[0]}\n${text}` : text);
  return 1;
}

if (require.main === module) process.exitCode = main(process.env, (t) => console.log(t));
module.exports = { main, part, changeId };
