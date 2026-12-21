#!/usr/bin/env node
// Check each changed channel separately. A run proves nothing about the other installed package.
// The check compares commits; a reader still checks what the hub did (tests/AGENTS.md).
//
// It only reads commits with git. Its inputs: BASE_SHA (the base branch's tip, the first parent of GitHub's test
// merge) and HEAD_SHA (the pull request's head) from the environment, and the body from PR_BODY when set, else from
// the event file GitHub names in GITHUB_EVENT_PATH (a body can be too long for an environment variable). It needs
// git 2.40 or newer. It prints what it decided; exit 0 passes, exit 1 fails.
"use strict";
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

// Case-insensitive, as a checkout on macOS or Windows puts Skills/ and skills/ in one folder.
const STABLE = { heading: "Sandbox run", paths: ["skills", "hooks"] };
const CANARY = { heading: "Canary sandbox run", paths: ["canary/skills", "canary/hooks", "canary/.claude-plugin/plugin.json"] };
const watched = (channel) => channel.paths.map((path) => `:(icase)${path}`);
const inWatched = (channel, file) => channel.paths.some((path) => {
  const lower = file.toLowerCase();
  return lower === path || lower.startsWith(path + "/");
});
const MAX_NAMED = 10;

const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const has = (sha) => { try { git(["cat-file", "-e", `${sha}^{commit}`]); return true; } catch { return false; } };
// A commit the clone lacks is fetched from origin: a run on a commit later rebased away, or a head pushed after the
// workflow's own fetch.
const fetched = (sha) => {
  if (!has(sha)) { try { git(["fetch", "--no-tags", "--quiet", "origin", sha]); } catch { /* has() says */ } }
  return has(sha);
};
const forkPoint = (base, commit) => { try { return git(["merge-base", base, commit]).trim(); } catch { return ""; } };
// True when the two commits or trees hold the same files under the watched folders.
const sameWatched = (a, b, channel) => {
  try { git(["diff", "--quiet", "--no-ext-diff", "--no-textconv", a, b, "--", ...watched(channel)]); return true; }
  catch (e) { if (e.status === 1) return false; throw e; }
};

// Replays the named commit's change since it left the base branch onto the pull request's own fork point, with the
// merge git's own rebase uses, and says why that does not give the head's files under the watched folders, or ""
// when it does. A clean rebase or a merge of the base branch gives them; any change made after the run (a line moved,
// a space, a mode, a file renamed) does not. The run's commits are replayed as one change, so a rare rebase that git
// takes commit by commit (a file the run renamed and then added again) fails here and needs a new run.
function replays(base, ran, head, channel = STABLE) {
  const fromRan = forkPoint(base, ran);
  if (!fromRan) return "it shares no history with the base branch.";
  const fromHead = forkPoint(base, head);
  let out;
  try { out = git(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", `--merge-base=${fromRan}`, fromHead, ran]); }
  catch (e) {
    if (e.status !== 1 || !e.stdout) throw new Error(`git merge-tree failed; this check needs git 2.40 or newer. ${String(e.stderr || e.message).trim()}`);
    out = e.stdout;
  }
  const [tree, ...conflicted] = out.split("\0").filter(Boolean);
  if (conflicted.some((file) => inWatched(channel, file))) return "its changes in this channel do not apply to this pull request's base without a conflict.";
  return sameWatched(tree, head, channel) ? "" : "its changes in this channel differ from this pull request's.";
}

// The lines a reader sees, each marked when it sits in a fenced code block. A comment is taken out as GitHub hides it:
// a whole comment anywhere; one that opens a line, up to its end or the end of the body; and one that opens inside a
// line, up to its end or a blank line. The template carries an example of the part inside a comment, and a body left
// as the template is must not pass.
function visible(body) {
  const out = [];
  let fence = null, comment = null;
  for (let text of String(body || "").replace(/\r\n?/g, "\n").split("\n")) {
    if (comment) {
      const end = text.indexOf("-->");
      if (end < 0) { if (comment === "inline" && !text.trim()) comment = null; continue; }
      comment = null;
      text = text.slice(end + 3);
    }
    if (fence) {
      if (fence.test(text)) fence = null;
      else out.push({ text, code: true });
      continue;
    }
    const open = text.match(/^ {0,3}(`{3,}|~{3,})/);
    if (open) { fence = new RegExp(`^ {0,3}${open[1][0] === "`" ? "`" : "~"}{${open[1].length},}\\s*$`); continue; }
    text = text.replace(/<!--[\s\S]*?-->/g, "");
    if (/^ {0,3}<!--/.test(text)) { comment = "block"; continue; }
    const open2 = text.indexOf("<!--");
    if (open2 >= 0) { comment = "inline"; text = text.slice(0, open2); }
    out.push({ text, code: false });
  }
  return out;
}

// The lines of the requested evidence section, up to the next heading of level 1 to 3 outside a code block.
function part(body, channel = STABLE) {
  const lines = visible(body);
  const heading = (l, re) => !l.code && re.test(l.text);
  const title = new RegExp(`^ {0,3}###[ \\t]+${channel.heading}[ \\t]*(#+[ \\t]*)?$`);
  const start = lines.findIndex((l) => heading(l, title));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => heading(l, /^ {0,3}#{1,3}([ \t]|$)/));
  return end < 0 ? rest : rest.slice(0, end);
}

function bodyOf(env) {
  if (env.PR_BODY !== undefined) return env.PR_BODY;
  if (!env.GITHUB_EVENT_PATH) throw new Error("neither PR_BODY nor GITHUB_EVENT_PATH is set.");
  let event;
  try { event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8")); }
  catch (e) { throw new Error(`the event file ${env.GITHUB_EVENT_PATH} cannot be read: ${e.message}`); }
  return (event && event.pull_request && event.pull_request.body) || "";
}

const RAN = /^\s*Ran on:\s*`?([0-9a-f]+)`?\s*$/i;
const how = (section) => `Under "## Verification", add a "${section}" part: a line Ran on: <full 40-character hash> naming the commit of ` +
  "this pull request that the sandbox hub ran, then what the hub did and which cases the run did not reach. " +
  "See \"Trying a change in a real hub\" in tests/AGENTS.md. Without access to the sandbox repo, say so in that part: " +
  "a maintainer runs the hub and fills it in.";

function main(env, say) {
  const { BASE_SHA = "", HEAD_SHA = "" } = env;
  if (!BASE_SHA || !HEAD_SHA) return fail(say, "BASE_SHA and HEAD_SHA must name the pull request's base and head.");
  for (const sha of [BASE_SHA, HEAD_SHA]) if (!fetched(sha)) return fail(say, `${sha} is not in this clone, and origin does not give it.`);
  const from = forkPoint(BASE_SHA, HEAD_SHA);
  if (!from) return fail(say, "The pull request's head shares no history with its base.");
  const changes = [STABLE, CANARY].map((channel) => ({
    channel,
    files: git(["diff", "--name-only", "--no-renames", from, HEAD_SHA, "--", ...watched(channel)]).split("\n").filter(Boolean),
  })).filter(({ files }) => files.length);
  if (!changes.length) {
    say("Neither installed runtime changed: no sandbox run is needed.");
    return 0;
  }
  let body;
  try { body = bodyOf(env); } catch (e) { return fail(say, `The body cannot be read: ${e.message}`); }
  let result = 0;
  for (const { channel, files } of changes) {
    if (checkRun(channel, files, BASE_SHA, HEAD_SHA, body, say)) result = 1;
  }
  return result;
}

function checkRun(channel, files, BASE_SHA, HEAD_SHA, body, say) {
  const section = `### ${channel.heading}`;
  const changed = `This pull request changes ${files.length} file(s): ${files.join(", ")}.`;
  const release = files.some((file) => file.toLowerCase() === channel.paths[0] + "/hub/version");
  const lines = part(body, channel);
  if (!lines) return fail(say, `${changed} Its body has no "${section}" part. ${how(section)}`);
  const said = lines.filter((l) => !l.code);
  const named = said.map((l) => l.text.match(RAN)).filter(Boolean).map((m) => m[1].toLowerCase());
  const unique = [...new Set(named.filter((s) => /^[0-9a-f]{40}$/.test(s)))];
  const full = unique.slice(0, MAX_NAMED);
  if (!full.length) return fail(say, `${changed} Its "${section}" part names no commit by its full 40-character hash. ${how(section)}`);
  if (!lines.some((l) => l.text.trim() && (l.code || !RAN.test(l.text)))) return fail(say, `${changed} Its "${section}" part names a commit but says nothing of what the hub did. ${how(section)}`);
  const notes = [];
  for (const sha of full) {
    if (!fetched(sha)) { notes.push(`${sha}: not found. Push the commit the hub ran before you name it.`); continue; }
    // A release runs as it will merge: the named commit must hold the head's files under the watched folders, not
    // only the same version change on an older base.
    let why;
    try {
      why = release
        ? (sameWatched(sha, HEAD_SHA, channel) ? "" : "a release names a run of the files its head holds in this channel, and these differ.")
        : replays(BASE_SHA, sha, HEAD_SHA, channel);
    } catch (e) { notes.push(`${sha}: git could not compare it: ${e.message.split("\n")[0]}`); continue; }
    if (!why) {
      say(`${changed} The sandbox run named in its body, on ${sha}, holds the same changes there: passed.`);
      return 0;
    }
    notes.push(`${sha}: ${why} A change made after the run needs a new run: run the hub again on the current head and name that commit.`);
  }
  if (unique.length > MAX_NAMED) notes.push(`Only the first ${MAX_NAMED} of the ${unique.length} commits named were judged.`);
  return fail(say, `${changed} No commit named under "${section}" holds this pull request's changes there.\n${notes.join("\n")}`);
}

function fail(say, text) {
  say(process.env.GITHUB_ACTIONS ? `::error title=sandbox::${text.split("\n")[0]}\n${text}` : text);
  return 1;
}

if (require.main === module) {
  const say = (t) => console.log(t);
  try { process.exitCode = main(process.env, say); }
  catch (e) { process.exitCode = fail(say, `The check could not judge this pull request: ${e.message}`); }
}
module.exports = { main, part, replays };
